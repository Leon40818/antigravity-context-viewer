'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const meterMain = require('../lib/meter-main');
const collector = require('../lib/meter-collector');
const lsWatchdog = require('../src/renderer/ls-watchdog');
const uiFeedback = require('../src/renderer/ui-feedback');

const ROOT = path.resolve(__dirname, '..');

test('ProcessTree: classifyLanguageServerProcessTree separates persistent infra and hooks from real transient command children on Windows and POSIX', async () => {
  const winSnap = await meterMain.captureLanguageServerProcessTreeSnapshotAsync({
    platform: 'win32',
    languageServerModule: { getLsProcess: () => ({ pid: 5000, exitCode: null, signalCode: null }) },
    _execFile(_cmd, _args, _opts, cb) {
      cb(
        null,
        JSON.stringify([
          {
            pid: 5000,
            ppid: 1000,
            name: 'language_server.exe',
            ageSec: 3600,
            commandLine: 'language_server.exe --csrf_token=secret123'
          },
          {
            pid: 5001,
            ppid: 5000,
            name: 'conhost.exe',
            ageSec: 3599,
            commandLine: '\\??\\C:\\Windows\\system32\\conhost.exe 0x4'
          },
          {
            pid: 5002,
            ppid: 5000,
            name: 'node.exe',
            ageSec: 3598,
            commandLine: 'node.exe C:\\app\\sidecar_sdk\\register_loader.js'
          },
          {
            pid: 5003,
            ppid: 5000,
            name: 'node.exe',
            ageSec: 3595,
            commandLine:
              'node.exe C:\\Users\\u\\.gemini\\config\\plugins\\agy-fast\\dist\\mcp-server.mjs'
          },
          {
            pid: 5004,
            ppid: 5003,
            name: 'helper.exe',
            ageSec: 10,
            commandLine: 'helper.exe --worker'
          },
          {
            pid: 5005,
            ppid: 5000,
            name: 'python.exe',
            ageSec: 45,
            commandLine:
              'python.exe -X utf8 C:/Users/u/.gemini/config/hooks/rehydrate_after_compact.py'
          },
          { pid: 5006, ppid: 5005, name: 'sleep.exe', ageSec: 44, commandLine: 'sleep.exe 60' },
          {
            pid: 5007,
            ppid: 5000,
            name: 'node.exe',
            ageSec: 3550,
            commandLine: 'node.exe C:\\tools\\custom-lsp-daemon.js --stdio'
          },
          {
            pid: 5008,
            ppid: 5000,
            name: 'powershell.exe',
            ageSec: 18,
            commandLine: 'powershell.exe -Command "npm test"'
          },
          {
            pid: 5009,
            ppid: 5008,
            name: 'node.exe',
            ageSec: 15,
            commandLine: 'node.exe scripts/run-tests.js'
          }
        ])
      );
    }
  });

  assert.equal(winSnap.hostLsPid, 5000);
  assert.equal(winSnap.childCount, 9, 'childCount preserves total non-root descendant count');
  assert.equal(winSnap.infraChildCount, 5, 'conhost + sidecar + mcp + mcp-child + boot-era daemon');
  assert.equal(winSnap.hookChildCount, 2, 'rehydrate hook + its child');
  assert.equal(
    winSnap.transientCommandChildCount,
    2,
    'only powershell + run-tests count as active transient commands'
  );
  assert.deepEqual(
    winSnap.transientCommandChildren.map((c) => c.pid).sort((a, b) => a - b),
    [5008, 5009]
  );
  assert.equal(winSnap.processes[0].commandLine.includes('secret123'), false);

  const posixSnap = await meterMain.captureLanguageServerProcessTreeSnapshotAsync({
    platform: 'linux',
    languageServerModule: { getLsProcess: () => ({ pid: 700, exitCode: null, signalCode: null }) },
    _execFile(_cmd, _args, _opts, cb) {
      cb(
        null,
        [
          '700 100 01:00:00 /opt/language_server --csrf_token=tok1',
          '701 700 00:59:58 node /home/u/.gemini/config/plugins/long-horizon-pilot/dist/mcp-server.mjs',
          '702 700 00:00:12 bash -lc pytest'
        ].join('\n')
      );
    }
  });
  assert.equal(posixSnap.childCount, 2);
  assert.equal(posixSnap.infraChildCount, 1);
  assert.equal(posixSnap.transientCommandChildCount, 1);
  assert.equal(posixSnap.processes.find((p) => p.pid === 700)?.ageSec, 3600);
  assert.equal(posixSnap.processes.find((p) => p.pid === 702)?.ageSec, 12);
});

test('StepProcessVerification: dual step+process verification defeats infra masking, honors real RUN_COMMAND/waiting/progress, and confirms at 40s with fleet scope', async () => {
  const cid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const cid2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const origin = 'http://127.0.0.1:44555';
  const now = 1766800000000;

  const infraOnlySnap = {
    hostLsPid: 5000,
    childCount: 3,
    processes: [
      {
        pid: 5000,
        ppid: 1,
        name: 'language_server.exe',
        ageSec: 2000,
        commandLine: 'language_server.exe'
      },
      { pid: 5001, ppid: 5000, name: 'conhost.exe', ageSec: 1999, commandLine: 'conhost.exe' },
      {
        pid: 5002,
        ppid: 5000,
        name: 'node.exe',
        ageSec: 1998,
        commandLine: 'node.exe sidecar_sdk/register_loader.js'
      },
      {
        pid: 5003,
        ppid: 5000,
        name: 'node.exe',
        ageSec: 1995,
        commandLine: 'node.exe mcp-server.mjs'
      }
    ]
  };

  const snapWithTransientCmd = {
    ...infraOnlySnap,
    childCount: 4,
    processes: [
      ...infraOnlySnap.processes,
      {
        pid: 5099,
        ppid: 5000,
        name: 'powershell.exe',
        ageSec: 22,
        commandLine: 'powershell.exe -Command "npm test"'
      }
    ]
  };

  // 1. Non-command step (USER_INPUT) with infra AND even a transient command from another session MUST still detect silent_turn_stalled at 42s
  meterMain.resetLsWatchdogStateForTest();
  const nonCmdStalled = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 42000, lastStepCount: 3, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => snapWithTransientCmd,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 3 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_USER_INPUT',
                status: 'CORTEX_STEP_STATUS_DONE',
                userInput: { userResponse: 'hello' }
              }
            ]
          };
        }
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cid]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(now - 50000).toISOString()
              },
              [cid2]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(now - 65000).toISOString()
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(nonCmdStalled.state, 'silent_turn_stalled');
  assert.equal(nonCmdStalled.stalled, true);
  assert.equal(nonCmdStalled.scope, 'multi_session_fleet');
  assert.equal(nonCmdStalled.stalledCount, 2);

  // 2. RUN_COMMAND step with ONLY infra children (0 transient commands) MUST detect silent_turn_stalled
  const cmdStepOnlyInfra = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 42000, lastStepCount: 4, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => infraOnlySnap,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 4 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                runCommand: { command: 'npm test' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(cmdStepOnlyInfra.state, 'silent_turn_stalled');
  assert.equal(cmdStepOnlyInfra.infraChildCount, 3);
  assert.equal(cmdStepOnlyInfra.transientCommandChildCount, 0);

  // 3. RUN_COMMAND step with a REAL transient command child MUST return active_child_process (no false alarm)
  const cmdStepRealChild = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 42000, lastStepCount: 4, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => snapWithTransientCmd,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 4 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                runCommand: { command: 'npm test' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(cmdStepRealChild.state, 'active_child_process');
  assert.equal(cmdStepRealChild.transientCommandChildCount, 1);

  // 4. Waiting-for-user approval step MUST return waiting_for_user (no false alarm)
  const waitingStep = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 60000, lastStepCount: 4, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => infraOnlySnap,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 4 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                status: 'CORTEX_STEP_STATUS_WAITING',
                runCommand: { command: 'rm -rf tmp' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(waitingStep.state, 'waiting_for_user');
  assert.equal(waitingStep.waitingForUser, true);

  // 5. Intra-step streaming progress (same numTotalSteps, newer lastStepSignature) MUST return progressing
  const prevStep = {
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    plannerResponse: { response: 'part1' }
  };
  const nextStep = {
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    plannerResponse: { response: 'part1 + part2 streamed' }
  };
  const prevSig = collector.buildLastStepSignature(prevStep);
  const intraProgress = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      cascadeId: cid,
      stalledMs: 50000,
      lastStepCount: 4,
      lastStepSignature: prevSig,
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => infraOnlySnap,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 4 };
        if (method === 'GetCascadeTrajectorySteps') return { steps: [nextStep] };
        return {};
      }
    }
  );
  assert.equal(intraProgress.state, 'progressing');

  // 6a. Hung hook subprocess during RUN_COMMAND (0 transient commands) MUST still trigger silent_turn_stalled at 45s and expose hookChildCount
  let hungHookCaptureCalls = 0;
  const hungHookCmdRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 45000, lastStepCount: 1, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        hungHookCaptureCalls += 1;
        return {
          hostLsPid: 5000,
          childCount: 1,
          processes: [
            {
              pid: 5000,
              ppid: 1,
              name: 'language_server.exe',
              ageSec: 1200,
              commandLine: 'language_server.exe'
            },
            {
              pid: 5111,
              ppid: 5000,
              name: 'python.exe',
              ageSec: 46,
              commandLine: 'python.exe C:/Users/u/.gemini/config/hooks/rehydrate_after_compact.py'
            }
          ]
        };
      },
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 1 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                runCommand: { command: 'npm test' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(hungHookCaptureCalls, 1);
  assert.equal(hungHookCmdRes.state, 'silent_turn_stalled');
  assert.equal(hungHookCmdRes.hookChildCount, 1);

  // 6b. Single-session clean USER_INPUT (DONE) waits 75s for model TTFT with 0 snapshot spawns
  let cleanUserCaptureCalls = 0;
  const userInputRpc = async (method) => {
    if (method === 'GetCascadeTrajectory')
      return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 1 };
    if (method === 'GetCascadeTrajectorySteps') {
      return {
        steps: [
          {
            type: 'CORTEX_STEP_TYPE_USER_INPUT',
            status: 'CORTEX_STEP_STATUS_DONE',
            userInput: { userResponse: 'hi' }
          }
        ]
      };
    }
    return {};
  };
  const userWait45 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 45000, lastStepCount: 1, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        cleanUserCaptureCalls += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: userInputRpc
    }
  );
  assert.equal(userWait45.state, 'healthy');
  assert.equal(userWait45.waitingModelTtft, true);
  assert.equal(cleanUserCaptureCalls, 0);

  const userWait75 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 75000, lastStepCount: 1, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        cleanUserCaptureCalls += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: userInputRpc
    }
  );
  assert.equal(userWait75.state, 'silent_turn_stalled');
  assert.equal(cleanUserCaptureCalls, 0);
});

test('MultiSessionMap: per-cascade bounded Map preserves stall timers across route switches and detects background fleet stalls without false positives', async () => {
  const cidA = '11111111-1111-4111-8111-111111111111';
  const cidB = '22222222-2222-4222-8222-222222222222';
  const cidC = '33333333-3333-4333-8333-333333333333';
  const cidWait = '44444444-4444-4444-8444-444444444444';

  let now = 1_000_000;
  let mono = 10_000;
  const probes = [];
  const alerts = [];

  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => now,
    monoNow: () => mono,
    checkLsHealth: async (payload) => {
      probes.push(payload);
      if (payload.probeMode === 'fleet_stalled') {
        return {
          ok: true,
          state: 'fleet_sessions_stalled',
          scope: 'multi_session_fleet',
          stalledCount: payload.candidates.length,
          stalledCascadeIds: payload.candidates.map((c) => c.cascadeId)
        };
      }
      if (payload.stalledMs >= 40000) {
        return { ok: true, state: 'silent_turn_stalled', scope: 'single_session', stalledCount: 1 };
      }
      return { ok: true, state: 'healthy' };
    },
    onAlert: (ev) => alerts.push(ev),
    config: { maxTrackedCascades: 4 }
  });

  const makeHostLive = (running, waiting = []) => ({
    hasHostStore: true,
    runningIds: new Set(running),
    waitingIds: new Set(waiting),
    cancelingIds: new Set(),
    archivedIds: new Set(),
    rawSummaries: Object.fromEntries(
      running.map((id) => [
        id,
        {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          stepCount: 5,
          lastModifiedTime: new Date(990_000).toISOString()
        }
      ])
    )
  });

  // t=0: A starts running as active route
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeHostLive([cidA])
  });

  // t=15s: Switch to idle route B while A remains running in background
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidB,
    isExpectedRunning: false,
    stepCount: 2,
    progressSig: 'B:2',
    hostLive: makeHostLive([cidA])
  });
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidB,
    isExpectedRunning: false,
    stepCount: 2,
    progressSig: 'B:2',
    hostLive: makeHostLive([cidA])
  });

  // t=25s: Switch BACK to A — A's timer MUST NOT have reset! First probe should fire immediately (>= 20s)
  now += 5000;
  mono += 5000;
  const act1 = ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeHostLive([cidA])
  });
  assert.equal(act1.action, 'probed_active_cascade');
  assert.equal(act1.stalledMs, 25000);
  await ctrl.flushActiveProbeForTest();
  assert.equal(alerts.length, 0, 'first probe at 25s only arms initialProbeDone');

  // t=41s (16s later, past 15s cooldown & 40s confirm): A confirms silent_turn_stalled
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeHostLive([cidA])
  });
  now += 6000;
  mono += 6000;
  const act2 = ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeHostLive([cidA])
  });
  assert.equal(act2.action, 'probed_active_cascade');
  assert.equal(act2.canConfirmSilentStall, true);
  await ctrl.flushActiveProbeForTest();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'silent_turn_stalled');
  assert.equal(alerts[0].cascadeId, cidA);

  // Dismiss alert -> re-trigger for identical (kind, cidA) is suppressed during dismissSuppressMs
  ctrl.noteAlertDismissed(alerts[0]);
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeHostLive([cidA])
  });
  now += 8000;
  mono += 8000;
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeHostLive([cidA])
  });
  await ctrl.flushActiveProbeForTest();
  assert.equal(alerts.length, 1, 'dismissed alert should not immediately re-pop');

  // Now test fleet background stall: user sits on idle C while A and B are both frozen in background, cidWait is waiting_for_user
  ctrl.resetAll();
  alerts.length = 0;
  probes.length = 0;
  const fleetLive = makeHostLive([cidA, cidB, cidWait], [cidWait]);
  ctrl.tick({
    activeRouteId: cidC,
    isExpectedRunning: false,
    stepCount: 1,
    progressSig: 'C:1',
    hostLive: fleetLive
  });
  for (let i = 0; i < 5; i += 1) {
    now += 10000;
    mono += 10000;
    ctrl.tick({
      activeRouteId: cidC,
      isExpectedRunning: false,
      stepCount: 1,
      progressSig: 'C:1',
      hostLive: fleetLive
    });
    await ctrl.flushActiveProbeForTest();
  }
  const fleetProbe = probes.find((p) => p.probeMode === 'fleet_stalled');
  assert.ok(fleetProbe, 'expected fleet_stalled background probe');
  assert.deepEqual(
    fleetProbe.candidates.map((c) => c.cascadeId).sort(),
    [cidA, cidB],
    'waiting session must be excluded from fleet stall candidates'
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'fleet_sessions_stalled');
  assert.equal(alerts[0].stalledCount, 2);

  // Bounded Map check: adding 6 running sessions enforces maxTrackedCascades=4
  const manyIds = Array.from({ length: 6 }, (_, i) => `99999999-9999-4999-8999-99999999990${i}`);
  now += 5000;
  mono += 5000;
  ctrl.tick({
    activeRouteId: cidC,
    isExpectedRunning: false,
    stepCount: 1,
    progressSig: 'C:1',
    hostLive: makeHostLive(manyIds)
  });
  assert.ok(ctrl.getSnapshotForTest().cascadeTrackCount <= 4);
});

test('StartAndSendSLA: StartCascade (new chat) and SendUserCascadeMessage (normal + queued + background) SLA tracking with anti-false-positive guards', async () => {
  const cid = '55555555-5555-4555-8555-555555555555';
  const cidOther = '66666666-6666-4666-8666-666666666666';
  const origin = 'http://127.0.0.1:44556';

  // Main-process start_cascade_sla: returns progressing when a new cascade was created, else start_confirmation_timed_out
  const tBase = 1766900000000;
  const startCreated = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'start_cascade_sla',
      stalledMs: 26000,
      sentAtMs: tBase - 26000,
      workspacePath: '/ws/demo',
      expectedRunning: true
    },
    {
      now: tBase,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cid]: {
                createdTime: new Date(tBase - 20000).toISOString(),
                workspacePath: '/ws/demo'
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(startCreated.state, 'progressing');

  const startTimedOut = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'start_cascade_sla',
      stalledMs: 26000,
      sentAtMs: tBase - 26000,
      workspacePath: '/ws/demo',
      expectedRunning: true
    },
    {
      now: tBase,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async () => ({ trajectorySummaries: {} })
    }
  );
  assert.equal(startTimedOut.state, 'start_confirmation_timed_out');
  assert.equal(startTimedOut.stalled, true);

  // Renderer StartCascade SLA: repeated Send clicks do NOT reset the 25s SLA timer
  let now = 2_000_000;
  let mono = 20_000;
  const alerts = [];
  const probedPayloads = [];
  let nextProbeState = 'start_confirmation_timed_out';

  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => now,
    monoNow: () => mono,
    checkLsHealth: async (payload) => {
      probedPayloads.push(payload);
      return {
        ok: true,
        state: nextProbeState,
        stalled: nextProbeState !== 'progressing' && nextProbeState !== 'active_child_process'
      };
    },
    onAlert: (ev) => alerts.push(ev)
  });

  ctrl.noteStartCascadeBegin({ workspacePath: '/ws/demo' });
  now += 10000;
  mono += 10000;
  ctrl.tick({ activeRouteId: '', isExpectedRunning: false });
  // Frustrated user clicks Send again at t=15s -> must NOT reset startedAtMs!
  now += 5000;
  mono += 5000;
  ctrl.noteStartCascadeBegin({ workspacePath: '/ws/demo' });
  ctrl.tick({ activeRouteId: '', isExpectedRunning: false });
  now += 11000;
  mono += 11000; // total elapsed 26s >= 25s
  const startRes = ctrl.tick({ activeRouteId: '', isExpectedRunning: false });
  assert.equal(startRes.action, 'probed_start_cascade_sla');
  await ctrl.flushActiveProbeForTest();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'start_confirmation_timed_out');

  // Queued mid-turn follow-up behind a HEALTHY streaming turn must NOT false-alarm
  ctrl.resetAll();
  alerts.length = 0;
  probedPayloads.length = 0;
  nextProbeState = 'executor_input_stalled';

  ctrl.noteSendBegin({
    cascadeId: cid,
    stage: 'queued',
    rpcInFlight: false,
    baselineStepCount: 3,
    baselineSig: 'sig-0'
  });
  for (let i = 1; i <= 5; i += 1) {
    now += 8000;
    mono += 8000;
    ctrl.tick({
      activeRouteId: cid,
      isExpectedRunning: true,
      stepCount: 3,
      progressSig: `sig-${i}`,
      livePendingRequest: { cascadeId: cid, stage: 'queued', queuedAtMs: now - i * 8000 }
    });
  }
  await ctrl.flushActiveProbeForTest();
  assert.equal(
    probedPayloads.length,
    0,
    'queued message behind actively streaming turn must not probe/alert'
  );
  assert.equal(alerts.length, 0);

  // Now the prior turn stalls (progressSig stops changing) for 26s -> queued SLA MUST probe and alert executor_input_stalled!
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cid,
    isExpectedRunning: true,
    stepCount: 3,
    progressSig: 'sig-5',
    livePendingRequest: { cascadeId: cid, stage: 'queued' }
  });
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cid,
    isExpectedRunning: true,
    stepCount: 3,
    progressSig: 'sig-5',
    livePendingRequest: { cascadeId: cid, stage: 'queued' }
  });
  await ctrl.flushActiveProbeForTest();
  now += 6000;
  mono += 6000;
  const queuedProbe = ctrl.tick({
    activeRouteId: cid,
    isExpectedRunning: true,
    stepCount: 3,
    progressSig: 'sig-5',
    livePendingRequest: { cascadeId: cid, stage: 'queued' }
  });
  assert.equal(queuedProbe.action, 'probed_send_sla');
  assert.equal(queuedProbe.stage, 'queued');
  await ctrl.flushActiveProbeForTest();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'executor_input_stalled');

  // Background stuck send: send in cid, switch to cidOther -> still fires probed_bg_send_sla after 25s
  ctrl.resetAll();
  alerts.length = 0;
  probedPayloads.length = 0;
  ctrl.noteSendBegin({
    cascadeId: cid,
    stage: 'dispatched',
    rpcInFlight: true,
    baselineStepCount: 2
  });
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidOther,
    isExpectedRunning: false,
    stepCount: 1,
    progressSig: 'O:1'
  });
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidOther,
    isExpectedRunning: false,
    stepCount: 1,
    progressSig: 'O:1'
  });
  now += 6000;
  mono += 6000;
  const bgSendAct = ctrl.tick({
    activeRouteId: cidOther,
    isExpectedRunning: false,
    stepCount: 1,
    progressSig: 'O:1'
  });
  assert.equal(bgSendAct.action, 'probed_bg_send_sla');
  await ctrl.flushActiveProbeForTest();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'executor_input_stalled');

  // Cancel clears pending send SLA cleanly
  ctrl.resetAll();
  ctrl.noteSendBegin({ cascadeId: cid, stage: 'dispatched', rpcInFlight: true });
  assert.equal(ctrl.getSnapshotForTest().pendingSendSlaCount, 1);
  ctrl.noteCancel(cid);
  assert.equal(ctrl.getSnapshotForTest().pendingSendSlaCount, 0);

  // Sleep/wake jump rebases ALL timers so waking laptop never false-alarms
  ctrl.resetAll();
  alerts.length = 0;
  probedPayloads.length = 0;
  ctrl.noteStartCascadeBegin({ workspacePath: '/ws/demo' });
  ctrl.noteSendBegin({ cascadeId: cid, stage: 'queued', rpcInFlight: false, baselineSig: 'S1' });
  ctrl.tick({ activeRouteId: cid, isExpectedRunning: true, stepCount: 1, progressSig: 'S1' });
  now += 60000; // 60s sleep wall jump (mono didn't advance or wallDelta > 15s)
  mono += 200;
  const wakeRes = ctrl.tick({
    activeRouteId: cid,
    isExpectedRunning: true,
    stepCount: 1,
    progressSig: 'S1'
  });
  assert.equal(wakeRes.action, 'wake_jump_reset');
  assert.equal(probedPayloads.length, 0);
  assert.equal(alerts.length, 0);
});

test('ConsoleAndI18n: expanded console freeze patterns, fleet_sessions_stalled banner copy/onDismiss, and 32-locale parity', async () => {
  // Expanded console patterns (main + renderer)
  const samples = [
    ['StartCascade RPC failed: DEADLINE_EXCEEDED after 30s', 'start_confirmation_timed_out'],
    ['SendUserCascadeMessage failed_precondition: queue full', 'executor_input_stalled'],
    ['LanguageServerService returned DEADLINE_EXCEEDED on stream', 'ls_rpc_unresponsive'],
    ['Language server heartbeat timed out', 'ls_rpc_unresponsive']
  ];
  for (const [msg, expectedKind] of samples) {
    assert.equal(
      meterMain.matchLanguageServerFreezeConsoleMessage(msg)?.kind,
      expectedKind,
      `main matcher failed for: ${msg}`
    );
    assert.equal(
      lsWatchdog.matchRendererLsConsoleFreezeMessage(msg)?.kind,
      expectedKind,
      `renderer matcher failed for: ${msg}`
    );
  }
  assert.equal(
    meterMain.matchLanguageServerFreezeConsoleMessage(
      'Regular user build log: webpack compiled with 0 errors'
    ),
    null
  );
  assert.equal(
    lsWatchdog.matchRendererLsConsoleFreezeMessage(
      'Regular user build log: webpack compiled with 0 errors'
    ),
    null
  );

  // UI Banner renders fleet_sessions_stalled with {count} interpolation and invokes onDismiss
  const nodesById = new Map();
  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      hidden: false,
      disabled: false,
      textContent: '',
      className: '',
      isConnected: true,
      style: {},
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => {
        attrs.set(k, String(v));
        if (k === 'id') nodesById.set(String(v), el);
      },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: (k) => attrs.has(k),
      removeAttribute: (k) => attrs.delete(k),
      appendChild: (c) => {
        if (c.id) nodesById.set(c.id, c);
        el.children.push(c);
        return c;
      },
      contains: (t) => t === el || el.children.some((c) => c.contains?.(t)),
      querySelector: (sel) => {
        const stack = [...el.children];
        while (stack.length) {
          const cur = stack.shift();
          if (
            sel.startsWith('.') &&
            String(cur.className || '')
              .split(/\s+/)
              .includes(sel.slice(1))
          )
            return cur;
          const m = /^\[([^=\]]+)="([^"]+)"\]$/.exec(sel);
          if (m && cur.getAttribute?.(m[1]) === m[2]) return cur;
          if (cur.children) stack.push(...cur.children);
        }
        return null;
      },
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      click: async () => {
        for (const fn of listeners.get('click') || []) await fn({ stopPropagation() {} });
      }
    };
    Object.defineProperty(el, 'id', {
      get: () => attrs.get('id') || '',
      set: (v) => {
        attrs.set('id', String(v));
        nodesById.set(String(v), el);
      }
    });
    return el;
  };
  const doc = {
    nodeType: 9,
    head: makeEl('head'),
    body: makeEl('body'),
    documentElement: makeEl('html'),
    activeElement: null,
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => nodesById.get(id) || null,
    addEventListener: () => {}
  };
  doc.defaultView = {
    document: doc,
    addEventListener: () => {},
    requestAnimationFrame: (cb) => cb()
  };

  let dismissedPayload = null;
  const alertEl = uiFeedback.showLsHealthAlertBanner(
    { kind: 'fleet_sessions_stalled', stalledCount: 3, scope: 'multi_session_fleet' },
    {
      document: doc,
      copy: {
        titleFleetStalled: '{count} concurrent chats appear stalled',
        descFleetStalled: '{count} running chats have made no progress.'
      },
      onDismiss: (p) => {
        dismissedPayload = p;
      }
    }
  );
  assert.ok(alertEl);
  assert.equal(alertEl.getAttribute('data-kind'), 'fleet_sessions_stalled');
  assert.equal(
    alertEl.querySelector('.ag-ls-alert-title')?.textContent,
    '3 concurrent chats appear stalled'
  );
  assert.equal(
    alertEl.querySelector('.ag-ls-alert-desc')?.textContent,
    '3 running chats have made no progress.'
  );

  await alertEl.querySelector('[data-testid="ag-ls-health-dismiss-btn"]').click();
  assert.equal(alertEl.hidden, true);
  assert.equal(dismissedPayload?.stalledCount, 3);

  // Verify all 29 locale JSON files carry both new keys with {count}
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'));
  assert.equal(localeFiles.length, 29);
  for (const lf of localeFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    assert.ok(
      typeof data['lsWatchdog.titleFleetStalled'] === 'string' &&
        data['lsWatchdog.titleFleetStalled'].includes('{count}'),
      `missing titleFleetStalled in ${lf}`
    );
    assert.ok(
      typeof data['lsWatchdog.descFleetStalled'] === 'string' &&
        data['lsWatchdog.descFleetStalled'].includes('{count}'),
      `missing descFleetStalled in ${lf}`
    );
  }
});

test('Main probeMode=fleet_stalled and probeMode=send_sla handle multi-session disambiguation, fast-settled turns, and in-flight RPC hangs', async () => {
  const cid1 = '77777777-7777-4777-8777-777777777701';
  const cid2 = '77777777-7777-4777-8777-777777777702';
  const cidCmd = '77777777-7777-4777-8777-777777777703';
  const cidWait = '77777777-7777-4777-8777-777777777704';
  const origin = 'http://127.0.0.1:44557';
  const now = 1766950000000;

  meterMain.resetLsWatchdogStateForTest();
  const fleetRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 50000,
      candidates: [
        { cascadeId: cid1, lastStepCount: 4 },
        { cascadeId: cid2, lastStepCount: 6 },
        { cascadeId: cidCmd, lastStepCount: 2 },
        { cascadeId: cidWait, lastStepCount: 3 }
      ],
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => ({
        hostLsPid: 5000,
        childCount: 2,
        processes: [
          {
            pid: 5000,
            ppid: 1,
            name: 'language_server.exe',
            ageSec: 1000,
            commandLine: 'language_server.exe'
          },
          { pid: 5001, ppid: 5000, name: 'conhost.exe', ageSec: 999, commandLine: 'conhost.exe' },
          {
            pid: 5002,
            ppid: 5000,
            name: 'powershell.exe',
            ageSec: 15,
            commandLine: 'powershell.exe -Command "cargo test"'
          }
        ]
      }),
      _callRpc: async (method, body) => {
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetCascadeTrajectory') {
          return {
            status: 'CASCADE_RUN_STATUS_RUNNING',
            numTotalSteps:
              body.cascadeId === cid1
                ? 4
                : body.cascadeId === cid2
                  ? 6
                  : body.cascadeId === cidCmd
                    ? 2
                    : 3
          };
        }
        if (method === 'GetCascadeTrajectorySteps') {
          if (body.cascadeId === cidCmd) {
            return {
              steps: [
                {
                  type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                  status: 'CORTEX_STEP_STATUS_RUNNING',
                  runCommand: { command: 'cargo test' }
                }
              ]
            };
          }
          if (body.cascadeId === cidWait) {
            return {
              steps: [
                {
                  type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                  status: 'CORTEX_STEP_STATUS_WAITING',
                  runCommand: { command: 'deploy' }
                }
              ]
            };
          }
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                plannerResponse: { response: '' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(fleetRes.state, 'fleet_sessions_stalled');
  assert.equal(fleetRes.stalledCount, 2);
  assert.deepEqual(fleetRes.stalledCascadeIds.slice().sort(), [cid1, cid2]);

  // send_sla fast-settled turn on host returns healthy with settledOnHost=true (no false alarm)
  const settledFast = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'send_sla',
      cascadeId: cid1,
      stalledMs: 26000,
      sentAtMs: now - 26000,
      stage: 'dispatched',
      rpcInFlight: false,
      lastStepCount: 4,
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_COMPLETED', numTotalSteps: 4 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
                status: 'CORTEX_STEP_STATUS_DONE',
                updatedAt: new Date(now - 24000).toISOString()
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(settledFast.state, 'healthy');
  assert.equal(settledFast.settledOnHost, true);

  // send_sla with rpcInFlight=true MUST report executor_input_stalled even if a RUN_COMMAND child exists
  const inFlightHang = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'send_sla',
      cascadeId: cidCmd,
      stalledMs: 26000,
      sentAtMs: now - 26000,
      stage: 'queued',
      rpcInFlight: true,
      lastStepCount: 2,
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => ({
        hostLsPid: 5000,
        childCount: 1,
        processes: [
          {
            pid: 5000,
            ppid: 1,
            name: 'language_server.exe',
            ageSec: 1000,
            commandLine: 'language_server.exe'
          },
          {
            pid: 5002,
            ppid: 5000,
            name: 'powershell.exe',
            ageSec: 15,
            commandLine: 'powershell.exe -Command "sleep 30"'
          }
        ]
      }),
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 2 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                runCommand: { command: 'sleep 30' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(inFlightHang.state, 'executor_input_stalled');
  assert.equal(inFlightHang.stalled, true);
});

test('LifecycleResilience: unhydrated route switch, queued completion cleanup, multi-session StartCascade exclusion, early-boot plugin/context-provider classification, IPC dismiss parity, and rehydrate native upgrade', async () => {
  const cidA = 'aaaaaaaa-1111-4111-8111-111111111111';
  const cidB = 'bbbbbbbb-2222-4222-8222-222222222222';
  const cidNew = 'cccccccc-3333-4333-8333-333333333333';
  const origin = 'http://127.0.0.1:44558';
  const nowBase = 1767000000000;

  // Reg 4: Real-world Windows early-boot LS (age 114s) with cmd.exe context-provider wrapper, generic .gemini/config/plugins, hook under plugins, and watchdog self-probe
  const earlyBootSnap = await meterMain.captureLanguageServerProcessTreeSnapshotAsync({
    platform: 'win32',
    languageServerModule: { getLsProcess: () => ({ pid: 6700, exitCode: null, signalCode: null }) },
    _execFile(_cmd, _args, _opts, cb) {
      cb(
        null,
        JSON.stringify([
          {
            pid: 6700,
            ppid: 15300,
            name: 'language_server.exe',
            ageSec: 114,
            commandLine: 'language_server.exe --standalone'
          },
          {
            pid: 13032,
            ppid: 6700,
            name: 'cmd.exe',
            ageSec: 111.7,
            commandLine:
              'C:\\WINDOWS\\system32\\cmd.exe /c ""C:\\Users\\u\\.gemini\\config\\plugins\\gdrive\\bin\\gdrive-1015343799.exe" context-provider"'
          },
          {
            pid: 22532,
            ppid: 13032,
            name: 'gdrive-1015343799.exe',
            ageSec: 111.7,
            commandLine:
              '"C:\\Users\\u\\.gemini\\config\\plugins\\gdrive\\bin\\gdrive-1015343799.exe" context-provider'
          },
          {
            pid: 31000,
            ppid: 6700,
            name: 'cmd.exe',
            ageSec: 112,
            commandLine: 'C:\\WINDOWS\\system32\\cmd.exe /c "C:\\tools\\custom-daemon.exe --stdio"'
          },
          {
            pid: 31001,
            ppid: 31000,
            name: 'custom-daemon.exe',
            ageSec: 112,
            commandLine: 'C:\\tools\\custom-daemon.exe --stdio'
          },
          {
            pid: 31002,
            ppid: 6700,
            name: 'python.exe',
            ageSec: 12,
            commandLine:
              'python.exe C:\\Users\\u\\.gemini\\config\\plugins\\my-plugin\\hooks\\custom_hook.py'
          },
          {
            pid: 31003,
            ppid: 6700,
            name: 'powershell.exe',
            ageSec: 1.1,
            commandLine:
              'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -Command "$all = @(Get-CimInstance Win32_Process)"'
          },
          {
            pid: 31004,
            ppid: 6700,
            name: 'powershell.exe',
            ageSec: 20,
            commandLine: 'powershell.exe -Command "npm test"'
          }
        ])
      );
    }
  });
  assert.equal(earlyBootSnap.processes.find((p) => p.pid === 13032)?.role, 'infra');
  assert.equal(earlyBootSnap.processes.find((p) => p.pid === 22532)?.role, 'infra');
  assert.equal(earlyBootSnap.processes.find((p) => p.pid === 31000)?.role, 'infra');
  assert.equal(earlyBootSnap.processes.find((p) => p.pid === 31001)?.role, 'infra');
  assert.equal(earlyBootSnap.processes.find((p) => p.pid === 31002)?.role, 'hook');
  assert.equal(earlyBootSnap.processes.find((p) => p.pid === 31003)?.role, 'infra');
  assert.equal(earlyBootSnap.processes.find((p) => p.pid === 31004)?.role, 'transient_command');
  assert.equal(earlyBootSnap.transientCommandChildCount, 1);

  // Reg 3: start_cascade_sla MUST NOT treat an active pre-existing session's lastModifiedTime as a newly created chat
  const startBlockedByOld = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'start_cascade_sla',
      stalledMs: 26000,
      sentAtMs: nowBase - 26000,
      workspacePath: '/ws/demo',
      knownCascadeIds: [cidA],
      expectedRunning: true
    },
    {
      now: nowBase,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidA]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                stepCount: 15,
                lastModifiedTime: new Date(nowBase - 2000).toISOString(),
                workspacePath: '/ws/demo'
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(startBlockedByOld.state, 'start_confirmation_timed_out');

  // Even without knownCascadeIds, a long existing session (stepCount > 2) without createdTime must not mask StartCascade timeout
  const startNoKnownOld = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'start_cascade_sla',
      stalledMs: 26000,
      sentAtMs: nowBase - 26000,
      workspacePath: '/ws/demo',
      expectedRunning: true
    },
    {
      now: nowBase,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidA]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                stepCount: 12,
                lastModifiedTime: new Date(nowBase - 2000).toISOString(),
                workspacePath: '/ws/demo'
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(startNoKnownOld.state, 'start_confirmation_timed_out');

  // When a genuinely NEW cascade (not in knownCascadeIds) appears with recent lastModifiedTime, it returns progressing
  const startNewAppeared = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'start_cascade_sla',
      stalledMs: 26000,
      sentAtMs: nowBase - 26000,
      workspacePath: '/ws/demo',
      knownCascadeIds: [cidA],
      expectedRunning: true
    },
    {
      now: nowBase,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidA]: {
                stepCount: 15,
                lastModifiedTime: new Date(nowBase - 2000).toISOString(),
                workspacePath: '/ws/demo'
              },
              [cidNew]: {
                stepCount: 1,
                lastModifiedTime: new Date(nowBase - 15000).toISOString(),
                workspacePath: '/ws/demo'
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(startNewAppeared.state, 'progressing');
  assert.equal(startNewAppeared.matchedCascadeId, cidNew);

  // Reg 1 & Reg 2 & Reg 5 in ls-watchdog controller
  let now = 5_000_000;
  let mono = 50_000;
  const probes = [];
  const alerts = [];
  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => now,
    monoNow: () => mono,
    checkLsHealth: async (payload) => {
      probes.push(payload);
      if (payload.probeMode === 'send_sla') {
        return { ok: true, state: 'healthy', settledOnHost: true };
      }
      if (payload.stalledMs >= 40000) {
        return {
          ok: true,
          state: 'silent_turn_stalled',
          scope: 'multi_session_fleet',
          stalledCount: 2,
          stalledCascadeIds: [cidA, cidB]
        };
      }
      return { ok: true, state: 'healthy' };
    },
    onAlert: (ev) => alerts.push(ev)
  });

  const makeLive = (running, known = running, modMs = now - 5000) => ({
    hasHostStore: true,
    runningIds: new Set(running),
    knownIds: new Set(known),
    waitingIds: new Set(),
    cancelingIds: new Set(),
    archivedIds: new Set(),
    rawSummaries: Object.fromEntries(
      known.map((id) => [
        id,
        {
          status: running.includes(id) ? 'CASCADE_RUN_STATUS_RUNNING' : 'CASCADE_RUN_STATUS_IDLE',
          stepCount: 5,
          lastModifiedTime: new Date(modMs).toISOString()
        }
      ])
    )
  });

  // Reg 1: Route switch A -> B -> A with unhydrated first tick (scanHydrated=false, stepCount=null, progressSig='') MUST NOT reset timer or pass lastStepCount=0
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    scanHydrated: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeLive([cidA], [cidA, cidB], now - 5000)
  });
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidB,
    isExpectedRunning: false,
    scanHydrated: false,
    stepCount: null,
    progressSig: '',
    hostLive: makeLive([cidA], [cidA, cidB], now - 15000)
  });
  now += 12000;
  mono += 12000;
  // Return to A: first tick is UNHYDRATED (state.scan=null)
  const unhydAct = ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    scanHydrated: false,
    stepCount: null,
    progressSig: '',
    hostLive: makeLive([cidA], [cidA, cidB], now - 27000)
  });
  assert.equal(unhydAct.action, 'probed_active_cascade');
  assert.equal(unhydAct.stalledMs, 22000, 'unhydrated switch back must preserve 22s stall timer');
  await ctrl.flushActiveProbeForTest();
  assert.equal(
    probes[probes.length - 1].lastStepCount,
    5,
    'must preserve prior stepCount instead of sending 0'
  );
  // Next tick: A hydrates back to 'A:5' — still MUST NOT reset sinceMs!
  now += 10000;
  mono += 10000;
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    scanHydrated: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeLive([cidA], [cidA, cidB], now - 37000)
  });
  now += 9000;
  mono += 9000;
  const confirmAct = ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    scanHydrated: true,
    stepCount: 5,
    progressSig: 'A:5',
    hostLive: makeLive([cidA], [cidA, cidB], now - 46000)
  });
  assert.equal(confirmAct.action, 'probed_active_cascade');
  assert.equal(confirmAct.canConfirmSilentStall, true);
  await ctrl.flushActiveProbeForTest();
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].kind, 'fleet_sessions_stalled');

  // Reg 5: Dismissing fleet alert suppresses BOTH fleet_sessions_stalled and main-process silent_turn_stalled(multi_session_fleet)
  ctrl.noteAlertDismissed(alerts[0]);
  assert.equal(ctrl.isAlertDismissed({ kind: 'fleet_sessions_stalled', stalledCount: 2 }), true);
  assert.equal(
    ctrl.isAlertDismissed({
      kind: 'silent_turn_stalled',
      scope: 'multi_session_fleet',
      stalledCount: 2,
      cascadeId: cidA
    }),
    true
  );

  // Reg 2: Queued follow-up completes normally -> MUST be cleaned from pendingSendSlaByCascade with zero post-completion probes or alerts
  ctrl.resetAll();
  probes.length = 0;
  alerts.length = 0;
  ctrl.noteSendBegin({
    cascadeId: cidA,
    stage: 'queued',
    rpcInFlight: false,
    baselineStepCount: 5,
    baselineSig: 'A:5'
  });
  now += 5000;
  mono += 5000;
  // Turn 1 & Turn 2 make progress
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    scanHydrated: true,
    stepCount: 7,
    progressSig: 'A:7',
    livePendingRequest: { cascadeId: cidA, stage: 'queued' },
    hostLive: makeLive([cidA], [cidA], now)
  });
  // Session finishes cleanly and goes IDLE, livePendingRequest clears
  now += 5000;
  mono += 5000;
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: false,
    scanHydrated: true,
    stepCount: 8,
    progressSig: 'A:8',
    livePendingRequest: null,
    hostLive: makeLive([], [cidA], now)
  });
  assert.equal(
    ctrl.getSnapshotForTest().pendingSendSlaCount,
    0,
    'completed queued follow-up must be removed immediately'
  );
  // Idle for 40s -> zero probes, zero false alarms
  for (let i = 0; i < 4; i += 1) {
    now += 10000;
    mono += 10000;
    ctrl.tick({
      activeRouteId: cidA,
      isExpectedRunning: false,
      scanHydrated: true,
      stepCount: 8,
      progressSig: 'A:8',
      livePendingRequest: null,
      hostLive: makeLive([], [cidA], now - 30000)
    });
  }
  assert.equal(
    probes.length,
    0,
    'idle completed session after queued follow-up must not be polled'
  );
  assert.equal(alerts.length, 0);

  // Reg 2b: noteQueuedCancel removes queued send SLA without clearing active Turn 1 cascadeTrack
  ctrl.resetAll();
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    scanHydrated: true,
    stepCount: 5,
    progressSig: 'A:5'
  });
  ctrl.noteSendBegin({ cascadeId: cidA, stage: 'queued', rpcInFlight: false, baselineSig: 'A:5' });
  assert.equal(ctrl.getSnapshotForTest().cascadeTrackCount, 1);
  assert.equal(ctrl.getSnapshotForTest().pendingSendSlaCount, 1);
  ctrl.noteQueuedCancel(cidA);
  assert.equal(ctrl.getSnapshotForTest().pendingSendSlaCount, 0);
  assert.equal(ctrl.getSnapshotForTest().cascadeTrackCount, 1);

  // Reg 2c: send_sla backend fallback to GetAllCascadeTrajectories.lastModifiedTime when step lacks updatedAt
  const settledSummaryFallback = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'send_sla',
      cascadeId: cidA,
      stalledMs: 26000,
      sentAtMs: nowBase - 26000,
      stage: 'queued',
      rpcInFlight: false,
      lastStepCount: 5,
      expectedRunning: true
    },
    {
      now: nowBase,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory') {
          return { status: 'CASCADE_RUN_STATUS_IDLE', numTotalSteps: 5 };
        }
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
                status: 'CORTEX_STEP_STATUS_DONE',
                plannerResponse: { response: 'done' }
              }
            ]
          };
        }
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidA]: {
                status: 'CASCADE_RUN_STATUS_IDLE',
                lastModifiedTime: new Date(nowBase - 15000).toISOString()
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(settledSummaryFallback.state, 'healthy');
  assert.equal(settledSummaryFallback.settledOnHost, true);

  // Reg 5b: Main-process multi_session_fleet alert emits kind=fleet_sessions_stalled so IPC & renderer dedupe keys match
  meterMain.resetLsWatchdogStateForTest();
  const emittedIpc = [];
  const fakeWc = {
    id: 55,
    isDestroyed: () => false,
    send: (ch, p) => emittedIpc.push({ ch, p })
  };
  await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cidA, stalledMs: 45000, lastStepCount: 3, expectedRunning: true },
    {
      now: nowBase,
      probeDelayMs: 0,
      wc: fakeWc,
      captureSnapshot: false,
      _captureSnapshot: async () => ({ childCount: 0, processes: [] }),
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 3 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_USER_INPUT',
                status: 'CORTEX_STEP_STATUS_DONE',
                userInput: { userResponse: 'hi' }
              }
            ]
          };
        }
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidA]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(nowBase - 50000).toISOString()
              },
              [cidB]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(nowBase - 55000).toISOString()
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(emittedIpc.length, 1);
  assert.equal(emittedIpc[0].p.kind, 'fleet_sessions_stalled');

  // Reg 6: main.js wiring assertions for protobuf UUID extraction, scanHydrated, dismiss parity, and baseline isolation
  const rendererMainSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/main.js'), 'utf8');
  assert.match(rendererMainSrc, /resolveSendBaselineStepCount/);
  assert.match(rendererMainSrc, /lsWatchdogCtrl\?\.isAlertDismissed\?\.\(alertPayload\)/);
  assert.match(rendererMainSrc, /scanHydrated/);
  assert.match(rendererMainSrc, /noteQueuedCancel/);
  assert.match(rendererMainSrc, /\\x0a\\\$/);

  // Reg 7: meter-rehydrate managed upgrade automatically promotes python -> native when parity-pinned acv-native becomes ready
  const os = require('node:os');
  const crypto = require('node:crypto');
  const rehydrate = require('../lib/meter-rehydrate');
  const nativeBin = require('../lib/native-bin');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wd-rh-native-upg-'));
  try {
    const configDir = path.join(tmpRoot, 'config');
    const stateDir = path.join(tmpRoot, 'state');
    fs.mkdirSync(path.join(configDir, 'hooks'), { recursive: true });
    fs.mkdirSync(stateDir, { recursive: true });
    const fakeNativeSrc = path.join(tmpRoot, 'acv-native-bin.exe');
    fs.writeFileSync(fakeNativeSrc, 'fake-native-binary-v1218', 'utf8');
    const bundledRehydrateBuf = fs.readFileSync(
      path.join(ROOT, 'rehydrate', rehydrate.SCRIPT_FILENAME)
    );
    const bundledSha = crypto.createHash('sha256').update(bundledRehydrateBuf).digest('hex');
    const withPy = () => ({ ok: true, command: 'python', executable: 'python', version: '3.12' });
    const noNative = () => ({ ok: false, reason: 'not_installed' });
    const readyNativeInfo = {
      name: 'acv-native',
      protocol: 1,
      engineVersion: '1.2.18',
      productVersion: '1.2.18',
      capabilities: [nativeBin.CAP_REHYDRATE],
      parityPins: { [rehydrate.SCRIPT_FILENAME]: bundledSha }
    };
    const withNative = () => ({ ok: true, path: fakeNativeSrc, info: readyNativeInfo });
    const probeDeployed = () => ({ ok: true, info: readyNativeInfo });

    const pyApply = rehydrate.applyRehydrate({
      configDir,
      stateDir,
      _pythonProbe: withPy,
      _nativeProbe: noNative
    });
    assert.equal(pyApply.ok, true);
    assert.equal(
      rehydrate.getRehydrateStatus({
        configDir,
        stateDir,
        _pythonProbe: withPy,
        _nativeProbe: noNative
      }).runtime,
      'python'
    );

    const upgRes = rehydrate.syncManagedRehydrateUpgrade({
      configDir,
      stateDir,
      _pythonProbe: withPy,
      _nativeProbe: withNative,
      _probeDeployedNative: probeDeployed
    });
    assert.equal(upgRes.ok, true);
    assert.equal(upgRes.upgraded, true);
    assert.equal(upgRes.status.runtime, 'native');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('AsyncParentExclusion: async-waiting parents (hasActiveChildren/backgroundTaskCount/async tools) excluded from stall detection, and CORTEX_STEP_TYPE_GENERIC tool names classified accurately', async () => {
  const cidParent1 = '11111111-aaaa-4111-8111-111111111101';
  const cidParent2 = '22222222-aaaa-4222-8222-222222222202';
  const cidParent3 = '33333333-aaaa-4333-8333-333333333303';
  const cidChildFrozen = '44444444-aaaa-4444-8444-444444444404';
  const origin = 'http://127.0.0.1:44561';
  const now = 1767100000000;

  // 1a. summarizeFleetTrajectoriesForWatchdog excludes hasRunningSubagents / hasActiveChildren / has_active_children
  // (while sticky backgroundTaskCount alone is NOT a blind pre-probe veto — verified at tail-step level instead)
  const summary = meterMain.summarizeFleetTrajectoriesForWatchdog(
    {
      trajectorySummaries: {
        [cidParent1]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          hasActiveChildren: true,
          lastModifiedTime: new Date(now - 90000).toISOString()
        },
        [cidParent2]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          has_active_children: true,
          lastModifiedTime: new Date(now - 85000).toISOString()
        },
        [cidParent3]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          hasRunningSubagents: true,
          backgroundTaskCount: 1,
          lastModifiedTime: new Date(now - 80000).toISOString()
        },
        [cidChildFrozen]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          backgroundTaskCount: 1,
          hasActiveChildren: false,
          hasRunningSubagents: false,
          lastModifiedTime: new Date(now - 60000).toISOString()
        }
      }
    },
    now,
    45000
  );
  assert.deepEqual(summary.fleetStalledCascadeIds, [cidChildFrozen]);
  assert.equal(summary.fleetStalledCount, 1);
  assert.deepEqual(
    summary.fleetAsyncWaitingCascadeIds.slice().sort(),
    [cidParent1, cidParent2, cidParent3].sort()
  );

  // 1b. classifyCascadeStepForWatchdog inspects metadata.toolCall.name & plannerResponse.toolCalls
  const genericFastChecks = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    metadata: { toolCall: { name: 'mcp_agy-fast_fast_run_checks' } }
  });
  assert.equal(genericFastChecks.isCommandExecutionStep, true);
  assert.equal(genericFastChecks.isAsyncWaitStep, false);
  assert.equal(genericFastChecks.toolName, 'mcp_agy-fast_fast_run_checks');

  const genericExecPending = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_PENDING',
    metadata: { toolCall: { name: 'execute_command' } }
  });
  assert.equal(genericExecPending.isCommandExecutionStep, true);

  const plannerRunCmd = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    plannerResponse: { toolCalls: [{ name: 'run_command' }] }
  });
  assert.equal(plannerRunCmd.isCommandExecutionStep, true);

  for (const nonCmdTool of [
    'update_focus',
    'update_steps',
    'post_message',
    'edit_file',
    'read_file'
  ]) {
    const info = meterMain.classifyCascadeStepForWatchdog({
      type: 'CORTEX_STEP_TYPE_GENERIC',
      status: 'CORTEX_STEP_STATUS_RUNNING',
      metadata: { toolCall: { name: nonCmdTool } }
    });
    assert.equal(info.isCommandExecutionStep, false, `${nonCmdTool} must NOT be a command step`);
    assert.equal(info.isAsyncWaitStep, false, `${nonCmdTool} must NOT be an async wait step`);
    assert.equal(
      info.isCleanModelWait,
      false,
      `RUNNING ${nonCmdTool} must NOT be clean model wait`
    );
  }

  for (const asyncTool of [
    'invoke_subagent',
    'run_workflow',
    'schedule',
    'sleep',
    'browser_subagent'
  ]) {
    const info = meterMain.classifyCascadeStepForWatchdog({
      type: 'CORTEX_STEP_TYPE_GENERIC',
      status: 'CORTEX_STEP_STATUS_RUNNING',
      metadata: { toolCall: { name: asyncTool } }
    });
    assert.equal(info.isAsyncWaitStep, true, `${asyncTool} must be recognized as async wait`);
    assert.equal(info.isCommandExecutionStep, false);
  }

  const doneFastChecks = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_DONE',
    metadata: { toolCall: { name: 'mcp_agy-fast_fast_run_checks' } }
  });
  assert.equal(doneFastChecks.isCommandExecutionStep, false);
  assert.equal(doneFastChecks.isCleanModelWait, true);

  // 1c. Active generic invoke_subagent returns waiting_async_task with 0 captureFn spawns
  let asyncCaptureCalls = 0;
  const asyncToolRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cidParent1, stalledMs: 90000, lastStepCount: 10, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        asyncCaptureCalls += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 10 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'invoke_subagent' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(asyncToolRes.state, 'waiting_async_task');
  assert.equal(asyncToolRes.waitingAsyncTask, true);
  assert.equal(asyncCaptureCalls, 0);

  // 1d. Active generic mcp_agy-fast_fast_run_checks lazily captures process tree and returns active_child_process
  let fastChecksCaptures = 0;
  const fastChecksRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cidParent2, stalledMs: 60000, lastStepCount: 12, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        fastChecksCaptures += 1;
        return {
          hostLsPid: 5000,
          childCount: 1,
          processes: [
            {
              pid: 5000,
              ppid: 1,
              name: 'language_server.exe',
              ageSec: 1200,
              commandLine: 'language_server.exe'
            },
            {
              pid: 5120,
              ppid: 5000,
              name: 'node.exe',
              ageSec: 18,
              commandLine: 'node.exe scripts/run-tests.js'
            }
          ]
        };
      },
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 12 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'mcp_agy-fast_fast_run_checks' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(fastChecksCaptures, 1);
  assert.equal(fastChecksRes.state, 'active_child_process');

  // 1e. Renderer lsWatchdog controller excludes parent sessions with hasActiveChildren / backgroundTaskCount > 0
  let ctrlNow = 6_000_000;
  let ctrlMono = 60_000;
  const ctrlProbes = [];
  const ctrlAlerts = [];
  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => ctrlNow,
    monoNow: () => ctrlMono,
    checkLsHealth: async (p) => {
      ctrlProbes.push(p);
      return { ok: true, state: 'healthy' };
    },
    onAlert: (ev) => ctrlAlerts.push(ev)
  });
  const hostLiveWithAsyncParents = {
    hasHostStore: true,
    runningIds: new Set([cidParent1, cidParent2, cidParent3]),
    waitingIds: new Set(),
    asyncWaitingIds: new Set([cidParent1, cidParent3]),
    cancelingIds: new Set(),
    archivedIds: new Set(),
    rawSummaries: {
      [cidParent1]: {
        status: 'CASCADE_RUN_STATUS_RUNNING',
        hasActiveChildren: true,
        stepCount: 8,
        lastModifiedTime: new Date(ctrlNow - 80000).toISOString()
      },
      [cidParent2]: {
        status: 'CASCADE_RUN_STATUS_RUNNING',
        hasRunningSubagents: true,
        backgroundTaskCount: 2,
        stepCount: 9,
        lastModifiedTime: new Date(ctrlNow - 80000).toISOString()
      },
      [cidParent3]: {
        status: 'CASCADE_RUN_STATUS_RUNNING',
        has_active_children: true,
        stepCount: 5,
        lastModifiedTime: new Date(ctrlNow - 80000).toISOString()
      }
    }
  };
  for (let i = 0; i < 6; i += 1) {
    ctrlNow += 10000;
    ctrlMono += 10000;
    ctrl.tick({
      activeRouteId: cidParent1,
      isExpectedRunning: true,
      isWaitingAsyncTask: true,
      stepCount: 8,
      progressSig: 'P1:8',
      hostLive: hostLiveWithAsyncParents
    });
    await ctrl.flushActiveProbeForTest();
  }
  assert.equal(
    ctrlProbes.length,
    0,
    'parent sessions waiting on subagents/background tasks must not trigger probes'
  );
  assert.equal(ctrlAlerts.length, 0);

  // Verify main.js wiring for readHostLiveTrajectoryState asyncWaitingIds
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/main.js'), 'utf8');
  assert.match(mainSrc, /asyncWaitingIds/);
  assert.match(mainSrc, /backgroundTaskCount/);
  assert.match(mainSrc, /isWaitingAsyncTask:\s*Boolean/);
});

test('LazyProcessCapture: captureFn is strictly lazy (0 calls on non-command steps across silent_turn_stalled, send_sla, and fleet_stalled; at most 1 cached call across multiple command candidates)', async () => {
  const cid1 = 'aaaaaaaa-2222-4aaa-8aaa-aaaaaaaaaa01';
  const cid2 = 'bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbb02';
  const origin = 'http://127.0.0.1:44562';
  const now = 1767200000000;

  // 2a. silent_turn_stalled on non-command step (GENERIC RUNNING post_message) -> 0 captureFn calls
  let callsSilent = 0;
  const silentRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid1, stalledMs: 42000, lastStepCount: 5, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        callsSilent += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(silentRes.state, 'silent_turn_stalled');
  assert.equal(
    callsSilent,
    0,
    'captureFn MUST NOT run on inspected non-command silent_turn_stalled step'
  );

  // 2b. send_sla on non-command step (GENERIC RUNNING update_steps) -> 0 captureFn calls
  let callsSendSla = 0;
  const sendSlaRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'send_sla',
      cascadeId: cid1,
      stalledMs: 26000,
      sentAtMs: now - 26000,
      stage: 'dispatched',
      rpcInFlight: false,
      lastStepCount: 5,
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        callsSendSla += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'update_steps' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(sendSlaRes.state, 'executor_input_stalled');
  assert.equal(callsSendSla, 0, 'captureFn MUST NOT run on inspected non-command send_sla step');

  // 2c. fleet_stalled with 2 non-command candidates -> 0 captureFn calls
  let callsFleetNonCmd = 0;
  const fleetNonCmd = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 50000,
      candidates: [
        { cascadeId: cid1, lastStepCount: 5 },
        { cascadeId: cid2, lastStepCount: 6 }
      ],
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        callsFleetNonCmd += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: async (method, body) => {
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetCascadeTrajectory')
          return {
            status: 'CASCADE_RUN_STATUS_RUNNING',
            numTotalSteps: body.cascadeId === cid1 ? 5 : 6
          };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(fleetNonCmd.state, 'fleet_sessions_stalled');
  assert.equal(
    callsFleetNonCmd,
    0,
    'captureFn MUST NOT run in fleet_stalled when all candidates are non-command steps'
  );

  // 2d. fleet_stalled with 2 command-executing candidates -> captureFn invoked AT MOST ONCE (cached)
  let callsFleetCmd = 0;
  const fleetCmd = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 50000,
      candidates: [
        { cascadeId: cid1, lastStepCount: 5 },
        { cascadeId: cid2, lastStepCount: 6 }
      ],
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        callsFleetCmd += 1;
        return {
          hostLsPid: 5000,
          childCount: 1,
          processes: [
            {
              pid: 5000,
              ppid: 1,
              name: 'language_server.exe',
              ageSec: 900,
              commandLine: 'language_server.exe'
            },
            {
              pid: 5200,
              ppid: 5000,
              name: 'powershell.exe',
              ageSec: 15,
              commandLine: 'powershell.exe -Command "npm test"'
            }
          ]
        };
      },
      _callRpc: async (method, body) => {
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetCascadeTrajectory')
          return {
            status: 'CASCADE_RUN_STATUS_RUNNING',
            numTotalSteps: body.cascadeId === cid1 ? 5 : 6
          };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'mcp_agy-fast_fast_run_checks' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(callsFleetCmd, 1, 'captureFn MUST be cached across candidates in fleet_stalled');
  assert.equal(fleetCmd.state, 'healthy');
  assert.deepEqual(fleetCmd.healthyCascadeIds.slice().sort(), [cid1, cid2].sort());
});

test('TieredThresholds: step-aware tiered thresholds (75s clean TTFT vs 40s stuck tool / missing tool result vs 25s queued stuck-tool / rpcInFlight)', async () => {
  const cid = 'cccccccc-3333-4ccc-8ccc-cccccccccc01';
  const origin = 'http://127.0.0.1:44563';
  const now = 1767300000000;

  // 3a. Single session cleanly waiting for TTFT after completed tool result (GENERIC DONE read_file)
  const doneToolRpc = async (method) => {
    if (method === 'GetCascadeTrajectory')
      return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 20 };
    if (method === 'GetCascadeTrajectorySteps') {
      return {
        steps: [
          {
            type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
            status: 'CORTEX_STEP_STATUS_DONE',
            plannerResponse: { toolCalls: [{ name: 'read_file' }] }
          },
          {
            type: 'CORTEX_STEP_TYPE_GENERIC',
            status: 'CORTEX_STEP_STATUS_DONE',
            metadata: { toolCall: { name: 'read_file' } }
          }
        ]
      };
    }
    return {};
  };
  const ttft40 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 42000, lastStepCount: 20, expectedRunning: true },
    { now, probeDelayMs: 0, emitAlert: false, _callRpc: doneToolRpc }
  );
  assert.equal(ttft40.state, 'healthy');
  assert.equal(ttft40.waitingModelTtft, true);
  assert.equal(ttft40.requiredThresholdMs, 75000);

  const ttft75 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 75000, lastStepCount: 20, expectedRunning: true },
    { now, probeDelayMs: 0, emitAlert: false, _callRpc: doneToolRpc }
  );
  assert.equal(ttft75.state, 'silent_turn_stalled');
  assert.equal(ttft75.stalled, true);

  // 3b. PLANNER_RESPONSE (DONE) with toolCalls whose tool result step is MISSING (a2de13d8 #2999-#3002 post_message deadlock) -> 40s fast confirm!
  const missingToolResultRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 40000, lastStepCount: 3000, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 3000 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_USER_INPUT',
                status: 'CORTEX_STEP_STATUS_DONE',
                userInput: { userResponse: 'go' }
              },
              {
                type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
                status: 'CORTEX_STEP_STATUS_DONE',
                plannerResponse: { toolCalls: [{ name: 'post_message' }] }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(missingToolResultRes.state, 'silent_turn_stalled');
  assert.equal(missingToolResultRes.stalled, true);

  // 3c. Queued follow-up behind Turn 1 cleanly waiting for model TTFT: no false alarm at 26s/60s, alerts at 75s
  const queuedTtft26 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'send_sla',
      cascadeId: cid,
      stalledMs: 26000,
      sentAtMs: now - 26000,
      stage: 'queued',
      rpcInFlight: false,
      lastStepCount: 20,
      expectedRunning: true
    },
    { now, probeDelayMs: 0, emitAlert: false, _callRpc: doneToolRpc }
  );
  assert.equal(queuedTtft26.state, 'healthy');
  assert.equal(queuedTtft26.waitingModelTtft, true);

  const queuedTtft75 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'send_sla',
      cascadeId: cid,
      stalledMs: 75000,
      sentAtMs: now - 75000,
      stage: 'queued',
      rpcInFlight: false,
      lastStepCount: 20,
      expectedRunning: true
    },
    { now, probeDelayMs: 0, emitAlert: false, _callRpc: doneToolRpc }
  );
  assert.equal(queuedTtft75.state, 'executor_input_stalled');

  // 3d. End-to-end controller + main probe integration: 40s TTFT has 0 alerts, 76s TTFT alerts; queued TTFT preserves timer past 26s and alerts at 76s
  let cNow = 7_000_000;
  let cMono = 70_000;
  const cAlerts = [];
  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => cNow,
    monoNow: () => cMono,
    checkLsHealth: (payload) =>
      meterMain.checkLanguageServerHealthAndSilentHang(origin, payload, {
        now: cNow,
        probeDelayMs: 0,
        emitAlert: false,
        _callRpc: doneToolRpc
      }),
    onAlert: (ev) => cAlerts.push(ev)
  });

  ctrl.tick({ activeRouteId: cid, isExpectedRunning: true, stepCount: 20, progressSig: 'C:20' });
  for (const stepMs of [10000, 10000, 10000, 11000, 10000, 10000]) {
    cNow += stepMs;
    cMono += stepMs;
    ctrl.tick({ activeRouteId: cid, isExpectedRunning: true, stepCount: 20, progressSig: 'C:20' });
    await ctrl.flushActiveProbeForTest();
  }
  assert.equal(cAlerts.length, 0, 'clean model TTFT at 61s must NOT fire false alarm');

  cNow += 10000;
  cMono += 10000;
  ctrl.tick({ activeRouteId: cid, isExpectedRunning: true, stepCount: 20, progressSig: 'C:20' });
  await ctrl.flushActiveProbeForTest();
  cNow += 6000;
  cMono += 6000;
  ctrl.tick({ activeRouteId: cid, isExpectedRunning: true, stepCount: 20, progressSig: 'C:20' });
  await ctrl.flushActiveProbeForTest();
  assert.equal(cAlerts.length, 1, 'clean model TTFT stalled >= 75s MUST alert');
  assert.equal(cAlerts[0].kind, 'silent_turn_stalled');

  // Queued follow-up behind TTFT: must NOT reset sinceNoProgressMs when probe returns healthy+waitingModelTtft at 26s
  ctrl.resetAll();
  cAlerts.length = 0;
  ctrl.noteSendBegin({
    cascadeId: cid,
    stage: 'queued',
    rpcInFlight: false,
    baselineStepCount: 20,
    baselineSig: 'C:20'
  });
  for (let i = 0; i < 6; i += 1) {
    cNow += 10000;
    cMono += 10000;
    ctrl.tick({
      activeRouteId: cid,
      isExpectedRunning: true,
      stepCount: 20,
      progressSig: 'C:20',
      livePendingRequest: { cascadeId: cid, stage: 'queued' }
    });
    await ctrl.flushActiveProbeForTest();
  }
  assert.equal(cAlerts.length, 0, 'queued follow-up behind clean TTFT at 60s must not false-alarm');
  for (let i = 0; i < 3; i += 1) {
    cNow += 10000;
    cMono += 10000;
    ctrl.tick({
      activeRouteId: cid,
      isExpectedRunning: true,
      stepCount: 20,
      progressSig: 'C:20',
      livePendingRequest: { cascadeId: cid, stage: 'queued' }
    });
    await ctrl.flushActiveProbeForTest();
    if (cAlerts.length > 0) break;
  }
  assert.equal(
    cAlerts.length,
    1,
    'queued follow-up stalled >= 75s must fire executor_input_stalled'
  );
  assert.equal(cAlerts[0].kind, 'executor_input_stalled');
});

test('BackgroundStallAlert: background single-session stall emits background_session_stalled with dedicated 32-locale copy and healthyCascadeIds resets background timers', async () => {
  const cidStalled = 'dddddddd-4444-4ddd-8ddd-dddddddddd01';
  const cidProg = 'dddddddd-4444-4ddd-8ddd-dddddddddd02';
  const cidCmd = 'dddddddd-4444-4ddd-8ddd-dddddddddd03';
  const cidAsync = 'dddddddd-4444-4ddd-8ddd-dddddddddd04';
  const cidFg = 'dddddddd-4444-4ddd-8ddd-dddddddddd99';
  const origin = 'http://127.0.0.1:44564';
  const now = 1767400000000;

  // 4a. Main fleet_stalled with 1 stalled background session + 3 healthy sessions returns background_session_stalled + healthyCascadeIds
  const bgRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 50000,
      candidates: [
        { cascadeId: cidStalled, lastStepCount: 4, stalledMs: 50000 },
        { cascadeId: cidProg, lastStepCount: 4, stalledMs: 50000 },
        { cascadeId: cidCmd, lastStepCount: 2, stalledMs: 50000 },
        { cascadeId: cidAsync, lastStepCount: 3, stalledMs: 50000 }
      ],
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => ({
        hostLsPid: 5000,
        childCount: 1,
        processes: [
          {
            pid: 5000,
            ppid: 1,
            name: 'language_server.exe',
            ageSec: 1200,
            commandLine: 'language_server.exe'
          },
          {
            pid: 5300,
            ppid: 5000,
            name: 'powershell.exe',
            ageSec: 12,
            commandLine: 'powershell.exe -Command "pytest"'
          }
        ]
      }),
      _callRpc: async (method, body) => {
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetCascadeTrajectory') {
          if (body.cascadeId === cidProg)
            return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 6 };
          return {
            status: 'CASCADE_RUN_STATUS_RUNNING',
            numTotalSteps: body.cascadeId === cidStalled ? 4 : body.cascadeId === cidCmd ? 2 : 3
          };
        }
        if (method === 'GetCascadeTrajectorySteps') {
          if (body.cascadeId === cidCmd) {
            return {
              steps: [
                {
                  type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                  status: 'CORTEX_STEP_STATUS_RUNNING',
                  runCommand: { command: 'pytest' }
                }
              ]
            };
          }
          if (body.cascadeId === cidAsync) {
            return {
              steps: [
                {
                  type: 'CORTEX_STEP_TYPE_GENERIC',
                  status: 'CORTEX_STEP_STATUS_RUNNING',
                  metadata: { toolCall: { name: 'invoke_subagent' } }
                }
              ]
            };
          }
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(bgRes.state, 'background_session_stalled');
  assert.equal(bgRes.scope, 'background_session');
  assert.equal(bgRes.cascadeId, cidStalled);
  assert.deepEqual(bgRes.healthyCascadeIds.slice().sort(), [cidProg, cidCmd, cidAsync].sort());

  // 4b. UI banner renders background copy (NOT "Current chat appears stalled") and 32 locales all carry new keys
  const nodesById = new Map();
  const makeEl = (tag) => {
    const attrs = new Map();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      hidden: false,
      disabled: false,
      textContent: '',
      className: '',
      isConnected: true,
      style: {},
      classList: { add: () => {}, remove: () => {}, contains: () => false },
      setAttribute: (k, v) => {
        attrs.set(k, String(v));
        if (k === 'id') nodesById.set(String(v), el);
      },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      hasAttribute: (k) => attrs.has(k),
      removeAttribute: (k) => attrs.delete(k),
      appendChild: (c) => {
        if (c.id) nodesById.set(c.id, c);
        el.children.push(c);
        return c;
      },
      contains: (t) => t === el || el.children.some((c) => c.contains?.(t)),
      querySelector: (sel) => {
        const stack = [...el.children];
        while (stack.length) {
          const cur = stack.shift();
          if (
            sel.startsWith('.') &&
            String(cur.className || '')
              .split(/\s+/)
              .includes(sel.slice(1))
          )
            return cur;
          const m = /^\[([^=\]]+)="([^"]+)"\]$/.exec(sel);
          if (m && cur.getAttribute?.(m[1]) === m[2]) return cur;
          if (cur.children) stack.push(...cur.children);
        }
        return null;
      },
      addEventListener: () => {}
    };
    Object.defineProperty(el, 'id', {
      get: () => attrs.get('id') || '',
      set: (v) => {
        attrs.set('id', String(v));
        nodesById.set(String(v), el);
      }
    });
    return el;
  };
  const doc = {
    nodeType: 9,
    head: makeEl('head'),
    body: makeEl('body'),
    documentElement: makeEl('html'),
    activeElement: null,
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => nodesById.get(id) || null,
    addEventListener: () => {}
  };
  doc.defaultView = {
    document: doc,
    addEventListener: () => {},
    requestAnimationFrame: (cb) => cb()
  };

  const bgBanner = uiFeedback.showLsHealthAlertBanner(
    { kind: 'background_session_stalled', scope: 'background_session', cascadeId: cidStalled },
    {
      document: doc,
      copy: {
        titleSilentStalled: 'Current chat appears stalled',
        titleBackgroundStalled: 'A background chat appears stalled',
        descBackgroundStalled: 'Background chat stalled without active child command.'
      }
    }
  );
  assert.equal(
    bgBanner.querySelector('.ag-ls-alert-title')?.textContent,
    'A background chat appears stalled'
  );
  assert.equal(
    bgBanner.querySelector('.ag-ls-alert-desc')?.textContent,
    'Background chat stalled without active child command.'
  );

  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'));
  assert.equal(localeFiles.length, 29);
  for (const lf of localeFiles) {
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    assert.ok(
      typeof data['lsWatchdog.titleBackgroundStalled'] === 'string' &&
        data['lsWatchdog.titleBackgroundStalled'].trim().length > 0,
      `missing titleBackgroundStalled in ${lf}`
    );
    assert.ok(
      typeof data['lsWatchdog.descBackgroundStalled'] === 'string' &&
        data['lsWatchdog.descBackgroundStalled'].trim().length > 0,
      `missing descBackgroundStalled in ${lf}`
    );
  }

  // 4c. Controller resets sinceMs for healthyCascadeIds returned by fleet_stalled, preventing 30s re-probe storms
  let cNow = 8_000_000;
  let cMono = 80_000;
  const fleetProbes = [];
  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => cNow,
    monoNow: () => cMono,
    checkLsHealth: async (payload) => {
      fleetProbes.push({ at: cNow, payload });
      return { ok: true, state: 'healthy', healthyCascadeIds: [cidCmd] };
    },
    onAlert: () => {}
  });
  const bgLive = {
    hasHostStore: true,
    runningIds: new Set([cidCmd]),
    waitingIds: new Set(),
    asyncWaitingIds: new Set(),
    cancelingIds: new Set(),
    archivedIds: new Set(),
    rawSummaries: {
      [cidCmd]: {
        status: 'CASCADE_RUN_STATUS_RUNNING',
        stepCount: 2,
        lastModifiedTime: new Date(cNow - 1000).toISOString()
      }
    }
  };
  ctrl.tick({
    activeRouteId: cidFg,
    isExpectedRunning: false,
    stepCount: 1,
    progressSig: 'FG:1',
    hostLive: bgLive
  });
  // Advance 50s -> first fleet_stalled probe fires at 50s and resets cidCmd's sinceMs to 8_050_000
  for (let i = 0; i < 5; i += 1) {
    cNow += 10000;
    cMono += 10000;
    ctrl.tick({
      activeRouteId: cidFg,
      isExpectedRunning: false,
      stepCount: 1,
      progressSig: 'FG:1',
      hostLive: bgLive
    });
    await ctrl.flushActiveProbeForTest();
  }
  assert.equal(fleetProbes.length, 1);
  // Advance 35s (past 30s fleetBgProbeCooldownMs, but < 45s from reset sinceMs) -> MUST NOT re-probe!
  for (let i = 0; i < 3; i += 1) {
    cNow += 10000;
    cMono += 10000;
    ctrl.tick({
      activeRouteId: cidFg,
      isExpectedRunning: false,
      stepCount: 1,
      progressSig: 'FG:1',
      hostLive: bgLive
    });
    await ctrl.flushActiveProbeForTest();
  }
  cNow += 5000;
  cMono += 5000;
  ctrl.tick({
    activeRouteId: cidFg,
    isExpectedRunning: false,
    stepCount: 1,
    progressSig: 'FG:1',
    hostLive: bgLive
  });
  await ctrl.flushActiveProbeForTest();
  assert.equal(
    fleetProbes.length,
    1,
    'healthyCascadeIds must reset sinceMs and stop 30s re-probe storms'
  );
});

test('WsFrameExtraction: ws_frame interceptor extracts RPC procedure name and cascadeId from frame payload instead of WebSocket URL', () => {
  const budgetEngine = require('../src/renderer/context-budget-engine');
  const cid = 'eeeeeeee-5555-4eee-8eee-eeeeeeeeee01';
  const wsUrl = 'ws://127.0.0.1:54321/ws';

  // 5a. ws_lcc_json string frame for StartCascade
  const startFrame = JSON.stringify({
    type: 'start',
    procedure: '/exa.language_server_pb.LanguageServerService/StartCascade',
    payload: { workspaceUri: 'file:///demo' }
  });
  const startInfo = lsWatchdog.extractWsFrameWatchdogProcedure(
    startFrame,
    wsUrl,
    budgetEngine.unpackTransportPayload
  );
  assert.match(startInfo.procedure, /StartCascade/);

  // 5b. ws_lcc_json_binary frame for SendUserCascadeMessage
  const sendFrameBytes = new TextEncoder().encode(
    JSON.stringify({
      type: 'start',
      procedure: '/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage',
      payload: { cascadeId: cid, items: [{ text: 'hello' }] }
    })
  );
  const sendInfo = lsWatchdog.extractWsFrameWatchdogProcedure(
    sendFrameBytes,
    wsUrl,
    budgetEngine.unpackTransportPayload
  );
  assert.match(sendInfo.procedure, /SendUserCascadeMessage/);
  assert.equal(sendInfo.cascadeId, cid);

  // 5c. Binary non-JSON frame header containing CancelCascadeInvocation + protobuf field 1 UUID
  const binCancel = new TextEncoder().encode(
    `/exa.language_server_pb.LanguageServerService/CancelCascadeInvocation\u0000\x0a$${cid}`
  );
  const cancelInfo = lsWatchdog.extractWsFrameWatchdogProcedure(
    binCancel,
    wsUrl,
    budgetEngine.unpackTransportPayload
  );
  assert.match(cancelInfo.procedure, /CancelCascadeInvocation/);
  assert.equal(cancelInfo.cascadeId, cid);

  // 5d. Anti-false-positive: plain user message JSON frame without procedure field must NOT match words inside message text
  const plainTextFrame = JSON.stringify({
    type: 'data',
    payload: { text: 'Please debug StartCascade and SendUserCascadeMessage timeouts' }
  });
  const plainInfo = lsWatchdog.extractWsFrameWatchdogProcedure(
    plainTextFrame,
    wsUrl,
    budgetEngine.unpackTransportPayload
  );
  assert.equal(plainInfo.procedure, wsUrl);
  assert.equal(/StartCascade|SendUserCascadeMessage/i.test(plainInfo.procedure), false);

  // 5e. Verify main.js processOutgoingBody wires extractWsFrameWatchdogProcedure for ws_frame
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/main.js'), 'utf8');
  assert.match(
    mainSrc,
    /extractWsFrameWatchdogProcedure\(rawBody,\s*effectiveProc,\s*budgetEngine\?\.unpackTransportPayload\)/
  );
  assert.match(mainSrc, /if\s*\(effectiveProc\s*&&\s*\/StartCascade\/i\.test\(effectiveProc\)\)/);
  assert.match(
    mainSrc,
    /if\s*\(effectiveProc\s*&&\s*\/SendUserCascadeMessage\/i\.test\(effectiveProc\)\)/
  );
});

test('FleetDisambiguation: prod emitAlert 0-capture on non-cmd & 1-capture reuse on cmd, case-insensitive UUIDs, activeCascadeId fleet disambiguation, dispatched TTFT landing, snake_case tool_calls, post-async send_sla rebase, exact 75s TTFT confirmation, and large/path ws_frame hardening', async () => {
  const budgetEngine = require('../src/renderer/context-budget-engine');
  const origin = 'http://127.0.0.1:44565';
  const now = 1767500000000;

  // R1a. Production default (emitAlert !== false) on inspected non-command step MUST invoke captureFn 0 times
  meterMain.resetLsWatchdogStateForTest();
  let prodNonCmdCaptures = 0;
  const sentAlerts = [];
  const prodNonCmdRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      cascadeId: '11111111-1111-4111-8111-111111111191',
      stalledMs: 42000,
      lastStepCount: 5,
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      wc: { id: 42, send: (_ch, p) => sentAlerts.push(p) },
      _captureSnapshot: async () => {
        prodNonCmdCaptures += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(prodNonCmdRes.state, 'silent_turn_stalled');
  assert.equal(sentAlerts.length, 1);
  assert.equal(
    prodNonCmdCaptures,
    0,
    'production emitAlert on inspected non-command step must spawn 0 snapshots'
  );

  // R1b. Production default (emitAlert !== false) on RUN_COMMAND step reuses pre-captured snapshot (1 call, NOT 2)
  meterMain.resetLsWatchdogStateForTest();
  let prodCmdCaptures = 0;
  const prodCmdRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      cascadeId: '11111111-1111-4111-8111-111111111192',
      stalledMs: 42000,
      lastStepCount: 5,
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      wc: { id: 42, send: () => {} },
      _captureSnapshot: async () => {
        prodCmdCaptures += 1;
        return { hostLsPid: 5000, childCount: 0, processes: [] };
      },
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                runCommand: { command: 'npm test' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(prodCmdRes.state, 'silent_turn_stalled');
  assert.equal(
    prodCmdCaptures,
    1,
    'production emitAlert on command step must reuse snapshot and capture only once'
  );

  // R2. Case-insensitive UUID dedupe & summary lookup (uppercase summary vs lowercase candidate)
  const lowerCid = 'aaaaaaaa-1111-4111-8111-111111111193';
  const upperCid = lowerCid.toUpperCase();
  const caseDedupeRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 50000,
      candidates: [{ cascadeId: lowerCid, lastStepCount: 5, stalledMs: 50000 }],
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [upperCid]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(now - 55000).toISOString()
              }
            }
          };
        }
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(caseDedupeRes.state, 'background_session_stalled');
  assert.equal(caseDedupeRes.stalledCount, 1);

  const upperAsyncRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: lowerCid, stalledMs: 50000, lastStepCount: 5, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [upperCid]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                hasActiveChildren: true,
                lastModifiedTime: new Date(now - 55000).toISOString()
              }
            }
          };
        }
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(upperAsyncRes.state, 'waiting_async_task');

  // R3. fleet_stalled filters candidates by fleetThresholdMs and disambiguates activeCascadeId (foreground vs background)
  const fgCid = 'abababab-1111-4111-8111-111111111194';
  const bgCid = 'cdcdcdcd-1111-4111-8111-111111111195';
  const freshCid = 'efefefef-1111-4111-8111-111111111196';
  const mixedAgeFleet = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 50000,
      candidates: [
        { cascadeId: bgCid, lastStepCount: 5, stalledMs: 50000 },
        { cascadeId: freshCid, lastStepCount: 5, stalledMs: 10000 }
      ],
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(mixedAgeFleet.state, 'background_session_stalled');
  assert.equal(mixedAgeFleet.stalledCount, 1);
  assert.equal(mixedAgeFleet.cascadeId, bgCid);

  const fgOnlyFleet = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      activeCascadeId: fgCid,
      stalledMs: 50000,
      candidates: [{ cascadeId: bgCid, lastStepCount: 5, stalledMs: 50000 }],
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method, body) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [fgCid]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(now - 50000).toISOString()
              }
            }
          };
        }
        if (method === 'GetCascadeTrajectory') {
          return {
            status: 'CASCADE_RUN_STATUS_RUNNING',
            numTotalSteps: body.cascadeId === bgCid ? 8 : 5
          };
        }
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(fgOnlyFleet.state, 'silent_turn_stalled');
  assert.equal(fgOnlyFleet.scope, 'single_session');
  assert.deepEqual(fgOnlyFleet.healthyCascadeIds, [bgCid]);

  // R4. Dispatched send where USER_INPUT already landed after sentAtMs returns progressing (no 25s TTFT false alarm)
  const dispatchedLanded = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'send_sla',
      cascadeId: fgCid,
      stalledMs: 26000,
      sentAtMs: now - 26000,
      stage: 'dispatched',
      rpcInFlight: false,
      lastStepCount: 11,
      expectedRunning: true
    },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 11 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_USER_INPUT',
                status: 'CORTEX_STEP_STATUS_DONE',
                metadata: { createdAt: new Date(now - 25950).toISOString() },
                userInput: { userResponse: 'long thinking prompt' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(dispatchedLanded.state, 'progressing');

  // R5. snake_case tool_calls, GENERATING status, and schedule CRUD anti-false-positive
  const snakePlanner = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_DONE',
    plannerResponse: { tool_calls: [{ name: 'post_message' }] }
  });
  assert.equal(snakePlanner.isPendingToolCallPlanner, true);
  assert.equal(snakePlanner.isCleanModelWait, false);

  const deleteSchedule = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    metadata: { toolCall: { name: 'delete_schedule' } }
  });
  assert.equal(deleteSchedule.isAsyncWaitStep, false);

  const generatingStuck = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: fgCid, stalledMs: 41000, lastStepCount: 10, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 10 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_GENERATING',
                metadata: { toolCall: { name: 'edit_file' } }
              },
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_DONE',
                metadata: { toolCall: { name: 'read_file' } }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(generatingStuck.state, 'silent_turn_stalled');

  // R6. Post-async send_sla timer rebase + exact 75s queued TTFT confirmation without double-probe storm
  let cNow = 9_500_000;
  let cMono = 95_000;
  const r6Ctrl = lsWatchdog.createLsWatchdogController({
    now: () => cNow,
    monoNow: () => cMono,
    checkLsHealth: async () => ({ ok: true, state: 'healthy' }),
    onAlert: () => {}
  });
  r6Ctrl.noteSendBegin({
    cascadeId: fgCid,
    stage: 'queued',
    rpcInFlight: false,
    baselineStepCount: 5,
    baselineSig: 'S5'
  });
  for (let i = 0; i < 6; i += 1) {
    cNow += 10000;
    cMono += 10000;
    r6Ctrl.tick({
      activeRouteId: fgCid,
      isExpectedRunning: true,
      isWaitingAsyncTask: true,
      stepCount: 5,
      progressSig: 'S5'
    });
  }
  cNow += 100;
  cMono += 100;
  const afterAsync = r6Ctrl.tick({
    activeRouteId: fgCid,
    isExpectedRunning: true,
    isWaitingAsyncTask: false,
    stepCount: 5,
    progressSig: 'S5'
  });
  assert.equal(
    afterAsync.action,
    'idle',
    'waiting_async_task completion must not fire instant send_sla'
  );

  let tNow = 10_000_000;
  let tMono = 100_000;
  const ttftAlerts = [];
  const ttftProbes = [];
  const tCtrl = lsWatchdog.createLsWatchdogController({
    now: () => tNow,
    monoNow: () => tMono,
    checkLsHealth: (p) => {
      ttftProbes.push({ elapsed: tNow - 10_000_000, mode: p.probeMode });
      return meterMain.checkLanguageServerHealthAndSilentHang(origin, p, {
        now: tNow,
        probeDelayMs: 0,
        emitAlert: false,
        _callRpc: async (m) =>
          m === 'GetCascadeTrajectory'
            ? { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 20 }
            : m === 'GetCascadeTrajectorySteps'
              ? {
                  steps: [
                    {
                      type: 'CORTEX_STEP_TYPE_GENERIC',
                      status: 'CORTEX_STEP_STATUS_DONE',
                      metadata: { toolCall: { name: 'read_file' } }
                    }
                  ]
                }
              : {}
      });
    },
    onAlert: (ev) => ttftAlerts.push({ elapsed: tNow - 10_000_000, kind: ev.kind })
  });
  tCtrl.noteSendBegin({
    cascadeId: fgCid,
    stage: 'queued',
    rpcInFlight: false,
    baselineStepCount: 20,
    baselineSig: 'C:20'
  });
  for (let t = 5000; t <= 85000; t += 5000) {
    tNow = 10_000_000 + t;
    tMono = 100_000 + t;
    tCtrl.tick({
      activeRouteId: fgCid,
      isExpectedRunning: true,
      stepCount: 20,
      progressSig: 'C:20',
      livePendingRequest: { cascadeId: fgCid, stage: 'queued' }
    });
    await tCtrl.flushActiveProbeForTest();
    if (ttftAlerts.length > 0) break;
  }
  assert.equal(ttftAlerts.length, 1);
  assert.equal(ttftAlerts[0].elapsed, 75000, 'queued TTFT must confirm right at 75s (not 85s)');
  assert.ok(
    ttftProbes.length <= 5,
    `expected <=5 probes without double-probe storm, got ${ttftProbes.length}`
  );

  // R7. ws_frame >4KB Connect envelope preserves cascadeId; file path & large nested data frames do not false-positive
  const wsUrl = 'ws://127.0.0.1:54321/ws';
  const bigConnectJson = JSON.stringify({
    type: 'start',
    procedure: '/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage',
    payload: { items: [{ text: 'x'.repeat(5000) }], cascadeId: fgCid }
  });
  const enc = new TextEncoder().encode(bigConnectJson);
  const connectFrame = new Uint8Array(5 + enc.length);
  new DataView(connectFrame.buffer).setUint8(0, 0);
  new DataView(connectFrame.buffer).setUint32(1, enc.length, false);
  connectFrame.set(enc, 5);
  const bigInfo = lsWatchdog.extractWsFrameWatchdogProcedure(
    connectFrame,
    wsUrl,
    budgetEngine.unpackTransportPayload
  );
  assert.match(bigInfo.procedure, /SendUserCascadeMessage/);
  assert.equal(bigInfo.cascadeId, fgCid);

  const fileChangeInfo = lsWatchdog.extractWsFrameWatchdogProcedure(
    JSON.stringify({ type: 'file_change', path: '/repo/StartCascade.js' }),
    wsUrl,
    budgetEngine.unpackTransportPayload
  );
  assert.equal(fileChangeInfo.procedure, wsUrl);

  const bigNestedDataInfo = lsWatchdog.extractWsFrameWatchdogProcedure(
    JSON.stringify({
      type: 'data',
      payload: { example: { method: 'SendUserCascadeMessage' }, body: 'x'.repeat(5000) }
    }),
    wsUrl,
    null
  );
  assert.equal(bigNestedDataInfo.procedure, wsUrl);
});

test('Edge-Risk Hardening: background long RUN_COMMAND must not bypass foreground 75s TTFT protection, empty GENERATING PLANNER_RESPONSE stays TTFT-safe, and Antigravity 2.43.1 WebSocket streamId lifecycle settles cleanly', async () => {
  const origin = 'http://127.0.0.1:41299';
  const now = Date.UTC(2026, 11, 28, 16, 45, 0);
  const fgCid = 'cccccccc-1111-4111-8111-cccccccccccc';
  const bgCmdCid = 'dddddddd-2222-4222-8222-dddddddddddd';

  // 1. Edge Risk A: Foreground in clean model TTFT (42s) while a background session runs a real >50s RUN_COMMAND
  // MUST NOT be misclassified as multi_session_fleet and MUST preserve 75s TTFT protection!
  let captureCountA = 0;
  const snapWithBgCmd = {
    hostLsPid: 5000,
    processes: [
      {
        pid: 5000,
        ppid: 1,
        name: 'language_server.exe',
        ageSec: 1200,
        commandLine: 'language_server.exe'
      },
      {
        pid: 5101,
        ppid: 5000,
        name: 'powershell.exe',
        ageSec: 55,
        commandLine: 'powershell.exe -Command "cargo test"'
      }
    ]
  };
  const ttftProtectedRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: fgCid, stalledMs: 42000, lastStepCount: 6, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        captureCountA += 1;
        return snapWithBgCmd;
      },
      _callRpc: async (method, body) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [fgCid]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(now - 46000).toISOString()
              },
              [bgCmdCid]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(now - 55000).toISOString()
              }
            }
          };
        }
        if (method === 'GetCascadeTrajectory') {
          return {
            status: 'CASCADE_RUN_STATUS_RUNNING',
            numTotalSteps: body.cascadeId === fgCid ? 6 : 9
          };
        }
        if (method === 'GetCascadeTrajectorySteps') {
          if (body.cascadeId === fgCid) {
            return {
              steps: [
                {
                  type: 'CORTEX_STEP_TYPE_USER_INPUT',
                  status: 'CORTEX_STEP_STATUS_DONE',
                  userInput: { userResponse: 'heavy reasoning prompt' }
                }
              ]
            };
          }
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                runCommand: { command: 'cargo test' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(ttftProtectedRes.state, 'healthy');
  assert.equal(ttftProtectedRes.waitingModelTtft, true);
  assert.equal(ttftProtectedRes.requiredThresholdMs, 75000);
  assert.equal(
    captureCountA,
    1,
    'should lazily capture once only when inspecting the background RUN_COMMAND candidate'
  );

  // 2. Edge Risk B1: Empty PLANNER_RESPONSE (GENERATING) with no text/thinking/toolCalls MUST be treated as clean TTFT wait (75s),
  // whereas PLANNER_RESPONSE (GENERATING) WITH toolCalls or partial text stays fast-confirm (40s).
  const emptyGenStep = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_GENERATING',
    plannerResponse: { response: '', thinking: '', toolCalls: [] }
  });
  assert.equal(emptyGenStep.isEmptyGeneratingPlanner, true);
  assert.equal(emptyGenStep.isCleanModelWait, true);

  const partialTextGenStep = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_GENERATING',
    plannerResponse: { response: 'Halfway answer...', thinking: '', toolCalls: [] }
  });
  assert.equal(partialTextGenStep.isEmptyGeneratingPlanner, false);
  assert.equal(partialTextGenStep.isCleanModelWait, false);

  let captureCountB = 0;
  const emptyPlaceholderRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: fgCid, stalledMs: 42000, lastStepCount: 7, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        captureCountB += 1;
        return { hostLsPid: 5000, processes: [] };
      },
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [fgCid]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                lastModifiedTime: new Date(now - 42000).toISOString()
              }
            }
          };
        }
        if (method === 'GetCascadeTrajectory')
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 7 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              { type: 'CORTEX_STEP_TYPE_USER_INPUT', status: 'CORTEX_STEP_STATUS_DONE' },
              {
                type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
                status: 'CORTEX_STEP_STATUS_GENERATING',
                plannerResponse: { response: '', thinking: '', toolCalls: [] }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(emptyPlaceholderRes.state, 'healthy');
  assert.equal(emptyPlaceholderRes.waitingModelTtft, true);
  assert.equal(emptyPlaceholderRes.requiredThresholdMs, 75000);
  assert.equal(
    captureCountB,
    0,
    'empty GENERATING PLANNER_RESPONSE must not spawn process snapshot'
  );

  // 3. Edge Risk B2: Real Antigravity 2.43.1 WebSocket JSON streamId lifecycle (start -> data -> end, cancel, socket close)
  let tNow = 100000;
  let tMono = 100000;
  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => tNow,
    monoNow: () => tMono,
    checkLsHealth: async () => ({ ok: true, state: 'healthy' }),
    onAlert: () => {}
  });
  const fakeSocket = { id: 'ws-1' };

  const startFrame = JSON.stringify({
    streamId: 'str-start-1',
    type: 'start',
    procedure: '/exa.language_server_pb.LanguageServerService/StartCascade',
    stream: false,
    headers: {},
    payload: {}
  });
  const startParsed = lsWatchdog.extractWsFrameWatchdogProcedure(
    startFrame,
    'ws://127.0.0.1:9854/ws',
    null
  );
  assert.equal(startParsed.streamId, 'str-start-1');
  assert.equal(startParsed.frameType, 'start');
  assert.match(startParsed.procedure, /StartCascade/);

  ctrl.noteWsStreamStart({ streamId: 'str-start-1', kind: 'start_cascade', socketTag: fakeSocket });
  ctrl.noteStartCascadeBegin({ previousRouteId: '', inFlight: true });
  assert.equal(ctrl.hasActiveWsStreams(), true);
  assert.equal(ctrl.getSnapshotForTest().pendingStartCascade.inFlight, true);

  // Inbound data carries created cascadeId, then end settles and clears pendingStartCascade
  ctrl.noteWsInboundFrame(
    JSON.stringify({ streamId: 'str-start-1', type: 'data', payload: { cascadeId: fgCid } })
  );
  ctrl.noteWsInboundFrame(JSON.stringify({ streamId: 'str-start-1', type: 'end', statusCode: 0 }));
  assert.equal(ctrl.hasActiveWsStreams(), false);
  assert.equal(ctrl.getSnapshotForTest().pendingStartCascade, null);

  // SendUserCascadeMessage over WS with streamId sets rpcInFlight=true and settles cleanly on end / close / cancel
  ctrl.noteWsStreamStart({
    streamId: 'str-send-1',
    kind: 'send_message',
    cascadeId: fgCid,
    socketTag: fakeSocket
  });
  ctrl.noteSendBegin({
    cascadeId: fgCid,
    stage: 'dispatched',
    rpcInFlight: true,
    baselineStepCount: 5
  });
  assert.equal(ctrl.getSnapshotForTest().pendingSendSla[0].rpcInFlight, true);
  ctrl.noteWsInboundFrame(JSON.stringify({ streamId: 'str-send-1', type: 'end', statusCode: 0 }));
  assert.equal(ctrl.getSnapshotForTest().pendingSendSla[0].rpcInFlight, false);
  assert.equal(ctrl.hasActiveWsStreams(), false);

  // Cancel frame clears pending send
  ctrl.noteWsStreamStart({
    streamId: 'str-send-2',
    kind: 'send_message',
    cascadeId: bgCmdCid,
    socketTag: fakeSocket
  });
  ctrl.noteSendBegin({
    cascadeId: bgCmdCid,
    stage: 'dispatched',
    rpcInFlight: true,
    baselineStepCount: 2
  });
  const cancelParsed = lsWatchdog.extractWsFrameWatchdogProcedure(
    JSON.stringify({ streamId: 'str-send-2', type: 'cancel' }),
    'ws://127.0.0.1:9854/ws',
    null
  );
  assert.equal(cancelParsed.streamId, 'str-send-2');
  assert.equal(cancelParsed.frameType, 'cancel');
  assert.equal(ctrl.noteWsStreamCancel(cancelParsed.streamId), true);
  assert.equal(ctrl.hasActiveWsStreams(), false);
  assert.equal(
    ctrl.getSnapshotForTest().pendingSendSla.some((e) => e.cascadeId === bgCmdCid),
    false
  );

  // Socket close releases rpcInFlight without deleting pendingSendSla (so SLA probe still catches dead WS)
  ctrl.noteWsStreamStart({
    streamId: 'str-send-3',
    kind: 'send_message',
    cascadeId: bgCmdCid,
    socketTag: fakeSocket
  });
  ctrl.noteSendBegin({
    cascadeId: bgCmdCid,
    stage: 'dispatched',
    rpcInFlight: true,
    baselineStepCount: 2
  });
  assert.equal(ctrl.noteWsSocketClosed(fakeSocket), 1);
  assert.equal(ctrl.hasActiveWsStreams(), false);
  const bgEntry = ctrl.getSnapshotForTest().pendingSendSla.find((e) => e.cascadeId === bgCmdCid);
  assert.equal(bgEntry.rpcInFlight, false);
});

test('QueuedAndWsLifecycle: queued follow-up never confirms early, real budgetEngine keeps cancel/StartCascade WS envelope, dispatched stage & rpcInFlight refcount resist downgrade, and cross-socket/binary/1006/TTL WS lifecycle works', async () => {
  const budgetEngine = require('../src/renderer/context-budget-engine');
  const cidA = 'aaaaaaaa-1111-4aaa-8aaa-aaaaaaaaaa01';
  const cidB = 'bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbb02';
  const confirmed = [];
  const probes = [];
  let wallNow = 1767400000000;
  let monoNow = 500000;

  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => wallNow,
    monoNow: () => monoNow,
    onProgressConfirmed: (cid) => confirmed.push(cid),
    checkLsHealth: async (payload) => {
      probes.push(payload);
      return { ok: true, state: 'healthy' };
    },
    config: { wsInFlightTtlMs: 45000 }
  });

  // P0-1: queued follow-up MUST NOT call onProgressConfirmed(cid) when Turn 1 advances steps
  ctrl.noteSendBegin({
    cascadeId: cidA,
    stage: 'queued',
    rpcInFlight: false,
    baselineStepCount: 4,
    baselineStepSig: 'sig-4'
  });
  ctrl.tick({
    activeRouteId: cidA,
    isExpectedRunning: true,
    stepCount: 5,
    stepSig: 'sig-5',
    progressSig: 'sig-5',
    hostLive: {
      hasHostStore: true,
      runningIds: new Set([cidA]),
      rawSummaries: { [cidA]: { stepCount: 5, status: 'CASCADE_RUN_STATUS_RUNNING' } }
    }
  });
  assert.deepEqual(confirmed, [], 'Turn 1 progress must NOT purge queued follow-up vault entry');
  assert.equal(
    ctrl.getSnapshotForTest().pendingSendSla.some((e) => e.cascadeId === cidA && e.stage === 'queued'),
    true,
    'queued follow-up must remain tracked until Turn 1 finishes or send dispatches'
  );

  // P0-3: fresh (<500ms) dispatched send MUST NOT be overwritten to queued by duplicate transport hook,
  // and concurrent RPCs use refcount so first end does not clear rpcInFlight prematurely.
  ctrl.noteSendBegin({
    cascadeId: cidB,
    stage: 'dispatched',
    rpcInFlight: true,
    baselineStepCount: 1
  });
  wallNow += 120;
  monoNow += 120;
  ctrl.noteSendBegin({
    cascadeId: cidB,
    stage: 'queued',
    rpcInFlight: true,
    baselineStepCount: 1
  });
  const entryB1 = ctrl.getSnapshotForTest().pendingSendSla.find((e) => e.cascadeId === cidB);
  assert.equal(entryB1.stage, 'dispatched', 'fresh dispatched stage must resist duplicate queued downgrade');
  assert.equal(entryB1.rpcInFlight, true);
  assert.equal(entryB1.rpcInFlightCount, 2, 'concurrent send RPCs must increment refcount');
  ctrl.noteSendSettled({ cascadeId: cidB, ok: true });
  const entryB2 = ctrl.getSnapshotForTest().pendingSendSla.find((e) => e.cascadeId === cidB);
  assert.equal(entryB2.rpcInFlight, true, 'first RPC settle must keep rpcInFlight=true while 2nd is active');
  assert.equal(entryB2.rpcInFlightCount, 1);
  ctrl.noteSendSettled({ cascadeId: cidB, ok: true });
  const entryB3 = ctrl.getSnapshotForTest().pendingSendSla.find((e) => e.cascadeId === cidB);
  assert.equal(entryB3.rpcInFlight, false, 'second RPC settle brings refcount to 0');

  // P0-2: real budgetEngine.unpackTransportPayload preserves streamId & frameType for cancel & payload-less StartCascade
  const cancelParsed = lsWatchdog.extractWsFrameWatchdogProcedure(
    JSON.stringify({ streamId: '17', type: 'cancel' }),
    'ws://127.0.0.1:9854/ws',
    budgetEngine.unpackTransportPayload
  );
  assert.equal(cancelParsed.streamId, '17');
  assert.equal(cancelParsed.frameType, 'cancel');

  const startParsed = lsWatchdog.extractWsFrameWatchdogProcedure(
    JSON.stringify({
      streamId: '18',
      type: 'start',
      procedure: '/exa.language_server_pb.LanguageServerService/StartCascade'
    }),
    'ws://127.0.0.1:9854/ws',
    budgetEngine.unpackTransportPayload
  );
  assert.equal(startParsed.streamId, '18');
  assert.equal(startParsed.frameType, 'start');
  assert.match(startParsed.procedure, /StartCascade$/);

  // P0-7: cross-socket streamId="1" isolation + binary inbound frame + 45s TTL + WS 1006 storm
  const sockA = { id: 'sock-A' };
  const sockB = { id: 'sock-B' };
  ctrl.noteWsStreamStart({ streamId: '1', kind: 'send_message', cascadeId: cidA, socketTag: sockA });
  ctrl.noteSendBegin({ cascadeId: cidA, stage: 'dispatched', rpcInFlight: true, baselineStepCount: 5 });
  ctrl.noteWsStreamStart({ streamId: '1', kind: 'send_message', cascadeId: cidB, socketTag: sockB });
  ctrl.noteSendBegin({ cascadeId: cidB, stage: 'dispatched', rpcInFlight: true, baselineStepCount: 1 });

  // Binary Uint8Array end frame on sockB must settle ONLY sockB's streamId="1", never sockA's
  const endBytesB = new TextEncoder().encode(JSON.stringify({ streamId: '1', type: 'end', statusCode: 'OK' }));
  ctrl.noteWsInboundFrame(endBytesB, sockB);
  assert.equal(ctrl.hasActiveWsStreams(), true, 'sockA streamId=1 must stay active after sockB settles');
  const sendA = ctrl.getSnapshotForTest().pendingSendSla.find((e) => e.cascadeId === cidA);
  const sendB = ctrl.getSnapshotForTest().pendingSendSla.find((e) => e.cascadeId === cidB);
  assert.equal(sendA.rpcInFlight, true, 'sockA rpcInFlight must not be affected by sockB streamId=1');
  assert.equal(sendB.rpcInFlight, false, 'sockB binary end frame must settle sockB rpcInFlight');

  // WS end with string statusCode='CANCELLED' or 'INVALID_ARGUMENT' clears pending send (P1-2)
  ctrl.noteWsStreamStart({ streamId: 'cancel-str', kind: 'send_message', cascadeId: cidB, socketTag: sockB });
  ctrl.noteSendBegin({ cascadeId: cidB, stage: 'dispatched', rpcInFlight: true, baselineStepCount: 1 });
  ctrl.noteWsInboundFrame(
    JSON.stringify({ streamId: 'cancel-str', type: 'end', statusCode: 'CANCELLED', error: 'User canceled' }),
    sockB
  );
  assert.equal(
    ctrl.getSnapshotForTest().pendingSendSla.some((e) => e.cascadeId === cidB),
    false,
    'gRPC CANCELLED end must clear pendingSendSla instead of alerting as stalled'
  );

  // 45s WS stream TTL expires zombie stream on sockA
  wallNow += 50000;
  monoNow += 50000;
  ctrl.tick({ activeRouteId: cidA, isRunning: false });
  await ctrl.flushActiveProbeForTest();
  assert.equal(ctrl.hasActiveWsStreams(), false, 'wsInFlightTtlMs must prune zombie WS streams after 45s');

  // WS close code 1006 storm (3 abnormal closes within 30s) flags abnormal close & triggers proactive probe
  ctrl.noteWsSocketClosed({ id: 'drop-1' }, { code: 1006 });
  wallNow += 1000;
  monoNow += 1000;
  ctrl.noteWsSocketClosed({ id: 'drop-2' }, { code: 1006 });
  wallNow += 1000;
  monoNow += 1000;
  ctrl.noteWsSocketClosed({ id: 'drop-3' }, { code: 1006 });
  const stormTick = ctrl.tick({ activeRouteId: cidA, isRunning: false });
  assert.equal(stormTick.action, 'probed_ws1006_storm', '3 consecutive WS 1006 closes within 30s must trigger proactive health probe');
  await ctrl.flushActiveProbeForTest();
  assert.ok(probes.length >= 1, 'proactive health probe must have been dispatched');
});

test('ProbeBudgetAndWrappers: parallel-tool signature alignment, probeBudgetMs & single-flight, trajectory RPC timeout escalation with 0 WMI captures, temporal child exclusion, and nested wrapper fixpoint', async () => {
  const lsWatchdogProbe = require('../lib/ls-watchdog-probe');
  const origin = 'http://127.0.0.1:45901';
  const cid = 'dddddddd-4444-4ddd-8ddd-dddddddddd04';
  const now = 1767500000000;

  // P0-4: when step[N-2] is stuck RUNNING and step[N-1] is DONE, latestStepSignature MUST match
  // collector.buildLastStepSignature(step[N-1]) so repeated ticks do not falsely look like progress.
  const stuckStep = {
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    metadata: { toolCall: { name: 'edit_file' } },
    generic: { output: 'waiting' }
  };
  const doneStep = {
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_DONE',
    metadata: { toolCall: { name: 'read_file' } },
    generic: { output: 'file contents here' }
  };
  const collectorSig = collector.buildLastStepSignature(doneStep);
  const tailInfo = await lsWatchdogProbe.inspectCascadeTailStepForWatchdog(
    async () => ({ steps: [stuckStep, doneStep] }),
    cid,
    2,
    2000
  );
  assert.equal(tailInfo.lastStepStatus, 'CORTEX_STEP_STATUS_RUNNING', 'focusStep still detects stuck RUNNING step');
  assert.equal(
    tailInfo.latestStepSignature,
    collectorSig,
    'latestStepSignature must be computed on finalStep to match meter-collector.js'
  );

  // P0-6: GetWorkingDirectories succeeds, but GetCascadeTrajectorySteps times out -> MUST escalate to
  // ls_rpc_unresponsive (never return healthy, and NEVER spawn WMI snapshot!)
  meterMain.resetLsWatchdogStateForTest();
  let wmiCaptureCalls = 0;
  const timeoutRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cid, stalledMs: 50000, lastStepCount: 5, expectedRunning: true },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _captureSnapshot: async () => {
        wmiCaptureCalls += 1;
        return { childCount: 1, processes: [] };
      },
      _callRpc: async (method) => {
        if (method === 'GetWorkingDirectories') return { directories: [] };
        if (method === 'GetCascadeTrajectory') return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') throw new Error('RPC timeout after 2500ms');
        return {};
      }
    }
  );
  assert.equal(timeoutRes.state, 'ls_rpc_unresponsive', 'step RPC timeout must escalate to ls_rpc_unresponsive');
  assert.equal(timeoutRes.unresponsive, true);
  assert.equal(wmiCaptureCalls, 0, 'RPC timeout must NEVER spawn WMI process snapshot');

  // P0-5: probeBudgetMs caps wall-clock latency even when RPCs stall
  const t0 = Date.now();
  const budgetedRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 50000,
      candidates: [
        { cascadeId: cid, stalledMs: 50000 },
        { cascadeId: 'dddddddd-4444-4ddd-8ddd-dddddddddd05', stalledMs: 50000 }
      ]
    },
    {
      now,
      probeDelayMs: 0,
      probeTimeoutMs: 4000,
      probeBudgetMs: 2000,
      emitAlert: false,
      _callRpc: async (method, _body, timeoutMs) => {
        if (method === 'GetWorkingDirectories') return { directories: [] };
        await new Promise((r) => setTimeout(r, Math.min(timeoutMs || 500, 1500)));
        throw new Error('RPC timeout');
      }
    }
  );
  const elapsedMs = Date.now() - t0;
  assert.ok(elapsedMs < 3500, `probeBudgetMs=2000 must bound total wall time (took ${elapsedMs}ms)`);
  assert.equal(budgetedRes.state, 'ls_rpc_unresponsive');

  // P0-8: temporal exclusion inequality drops pre-existing caddy/dev-server (ageSec > stepAgeSec + 15)
  // while keeping genuinely new child process started with/after this RUN_COMMAND step.
  const stepStartedAtMs = now - 45000; // step started 45s ago
  const cmdStepInfo = lsWatchdogProbe.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_RUN_COMMAND',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    metadata: { startedAt: new Date(stepStartedAtMs).toISOString() },
    runCommand: { command: 'npm run build' }
  });
  const snapWithPreexistingCaddy = {
    hostLsPid: 5000,
    processes: [
      { pid: 5000, ppid: 1, name: 'language_server.exe', ageSec: 3600, commandLine: 'language_server.exe' },
      { pid: 5100, ppid: 5000, name: 'caddy.exe', ageSec: 600, commandLine: 'caddy.exe run --config Caddyfile' }
    ]
  };
  const excluded = lsWatchdogProbe.resolveEffectiveCommandChildCount(snapWithPreexistingCaddy, cmdStepInfo, now);
  assert.equal(
    excluded.effectiveCommandChildCount,
    0,
    'pre-existing 600s caddy.exe must be excluded for a 45s-old RUN_COMMAND step'
  );

  const snapWithFreshBuild = {
    hostLsPid: 5000,
    processes: [
      { pid: 5000, ppid: 1, name: 'language_server.exe', ageSec: 3600, commandLine: 'language_server.exe' },
      { pid: 5100, ppid: 5000, name: 'caddy.exe', ageSec: 600, commandLine: 'caddy.exe run --config Caddyfile' },
      { pid: 5200, ppid: 5000, name: 'node.exe', ageSec: 40, commandLine: 'node.exe scripts/build.js' }
    ]
  };
  const matchedFresh = lsWatchdogProbe.resolveEffectiveCommandChildCount(snapWithFreshBuild, cmdStepInfo, now);
  assert.equal(
    matchedFresh.effectiveCommandChildCount,
    1,
    'fresh 40s node build child must still count as active for a 45s-old RUN_COMMAND step'
  );

  // Nested thin-wrapper fixpoint propagation (cmd /c -> sh -c -> mcp-server) AND 30m+ user script safety
  const nestedTree = lsWatchdogProbe.classifyLanguageServerProcessTree({
    hostLsPid: 6000,
    processes: [
      { pid: 6000, ppid: 1, name: 'language_server.exe', ageSec: 7200, commandLine: 'language_server.exe' },
      { pid: 6001, ppid: 6000, name: 'cmd.exe', ageSec: 7199, commandLine: 'cmd.exe /c sh -c "npx @org/mcp-server"' },
      { pid: 6002, ppid: 6001, name: 'sh.exe', ageSec: 7199, commandLine: 'sh -c "npx @org/mcp-server"' },
      { pid: 6003, ppid: 6002, name: 'node.exe', ageSec: 7198, commandLine: 'node.exe /opt/mcp-server/index.js --stdio' },
      { pid: 6004, ppid: 6000, name: 'node.exe', ageSec: 2100, commandLine: 'node.exe scripts/long-migration.js' }
    ]
  });
  assert.equal(nestedTree.transientCommandChildCount, 1, 'nested cmd->sh->mcp-server must fold into infra, keeping only long-migration.js');
  assert.equal(nestedTree.transientCommandChildren[0].pid, 6004, '35m user script must NOT be misclassified as infra');

  // start_cascade_sla must NOT disarm on an empty 0-step shell trajectory
  const zeroStepRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { probeMode: 'start_cascade_sla', stalledMs: 25000, sentAtMs: now - 25000 },
    {
      now,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetWorkingDirectories') return { directories: [] };
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cid]: {
                status: 'CASCADE_RUN_STATUS_IDLE',
                stepCount: 0,
                createdTime: new Date(now - 24000).toISOString()
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(
    zeroStepRes.state,
    'start_confirmation_timed_out',
    '0-step shell trajectory must not disarm start_cascade_sla'
  );
});

test('RescueVaultAndSafety: severity-tiered cooldown preemption, 5m alert TTL, 2-phase ls_restart_before broadcast + CSRF clear, sleep-vs-minimize wake filter, stateEpoch race guard, redaction hardening, and executor_input_stalled 32-locale banner', async () => {
  const { redactText } = require('../lib/meter-redaction');

  // P1-1: Higher-severity ls_rpc_unresponsive preempts 15s cooldown after lower-severity alert;
  // lower-severity alert cannot overwrite active high-severity alert; 5m TTL auto-expires alert.
  meterMain.resetLsWatchdogStateForTest();
  const sentEvents = [];
  const fakeWc = {
    id: 501,
    mainFrame: { url: 'http://127.0.0.1:45910/' },
    isDestroyed: () => false,
    getURL: () => 'http://127.0.0.1:45910/',
    send: (ch, payload) => sentEvents.push({ ch, payload })
  };
  const tBase = 1767600000000;
  const lowAlert = meterMain.handleRendererConsoleForLsWatchdog(
    fakeWc,
    'Executor has not processed the previous input yet',
    { level: 3, frame: fakeWc.mainFrame, now: tBase, captureSnapshot: false }
  );
  assert.equal(lowAlert.kind, 'executor_input_stalled');

  const highAlert = meterMain.handleRendererConsoleForLsWatchdog(
    fakeWc,
    'Language server heartbeat timed out',
    { level: 3, frame: fakeWc.mainFrame, now: tBase + 2000, captureSnapshot: false }
  );
  assert.equal(highAlert.throttled, undefined, 'higher-severity ls_rpc_unresponsive must preempt cooldown');
  assert.equal(highAlert.kind, 'ls_rpc_unresponsive');
  assert.equal(meterMain.getActiveLsHealthAlertState({ now: tBase + 3000 })?.kind, 'ls_rpc_unresponsive');
  assert.equal(
    meterMain.getActiveLsHealthAlertState({ now: tBase + 6 * 60 * 1000 }),
    null,
    'activeAlert must expire automatically after 5m TTL'
  );

  // P0-8: 2-phase ls_restart_before + ls_restarted broadcast and capturedCsrfByOrigin clearing
  const restartOrigin = 'http://127.0.0.1:45910';
  meterMain.recordCapturedCsrfToken(restartOrigin, 'secret-csrf-token-before-restart');
  assert.equal(meterMain.getCapturedCsrfToken(restartOrigin), 'secret-csrf-token-before-restart');
  const broadcastReasons = [];
  const restartWc = {
    id: 502,
    isDestroyed: () => false,
    send: (_ch, payload) => {
      if (payload && payload.reason) broadcastReasons.push(payload.reason);
    }
  };
  await meterMain.restartCurrentHostLanguageServer({
    senderOrigin: restartOrigin,
    wc: restartWc,
    restartCooldownMs: 0,
    lsReadyTimeoutMs: 100,
    lsReadyPollMs: 20,
    verifyRpcReady: false,
    languageServerModule: {
      getLsProcess: () => ({ pid: 8801, exitCode: null, signalCode: null }),
      getLsPort: () => 45910,
      setIntentionalTermination: () => {}
    },
    _terminateHostProc: async () => {},
    awaitReadyFn: async () => ({ ready: true, waitedMs: 10, port: 45911 })
  });
  assert.equal(
    meterMain.getCapturedCsrfToken(restartOrigin),
    null,
    'restart must clear stale captured CSRF token for target origin'
  );
  assert.ok(broadcastReasons.includes('ls_restart_before'), 'restart must emit ls_restart_before pre-flush event');
  assert.ok(broadcastReasons.includes('ls_restarted'), 'restart must emit ls_restarted completion event');

  // P1-3 + P2-1: Window minimize (wallDelta === monoDelta === 60s) must NOT reset stall timer,
  // whereas true OS sleep (wallDelta 60s, monoDelta 1s) DOES reset; and stateEpoch discards stale in-flight probe!
  let wNow = 1767600100000;
  let mNow = 900000;
  let resolveStaleProbe = null;
  const staleAlerts = [];
  const cidRace = 'eeeeeeee-5555-4eee-8eee-eeeeeeeeee05';
  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => wNow,
    monoNow: () => mNow,
    config: { firstProbeMs: 25000 },
    onAlert: (a) => staleAlerts.push(a),
    checkLsHealth: () =>
      new Promise((resolve) => {
        resolveStaleProbe = resolve;
      })
  });
  ctrl.tick({
    activeRouteId: cidRace,
    isExpectedRunning: true,
    stepCount: 3,
    stepSig: 'sig-3',
    progressSig: 'sig-3',
    hostLive: { hasHostStore: true, runningIds: new Set([cidRace]) }
  });
  // Simulate 60s window minimize (both clocks advance together by 60s -> NOT sleep!)
  wNow += 60000;
  mNow += 60000;
  const minRes = ctrl.tick({
    activeRouteId: cidRace,
    isExpectedRunning: true,
    stepCount: 3,
    stepSig: 'sig-3',
    progressSig: 'sig-3',
    hostLive: { hasHostStore: true, runningIds: new Set([cidRace]) }
  });
  assert.notEqual(minRes.action, 'wake_jump_reset', '60s minimize (wallDelta===monoDelta) must NOT trigger wake_jump_reset');
  await Promise.resolve();
  assert.equal(typeof resolveStaleProbe, 'function', 'probe should have launched after 60s stalled minimize');

  // Now simulate LS restart incrementing stateEpoch while probe is still in flight
  ctrl.resetAll();
  resolveStaleProbe({ ok: true, state: 'ls_rpc_unresponsive', unresponsive: true, cascadeId: cidRace, stalledMs: 60000 });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(staleAlerts.length, 0, 'in-flight probe from pre-restart stateEpoch MUST be discarded');

  // True OS sleep: wall clock jumps 45s while monotonic clock advances only 1s
  ctrl.tick({
    activeRouteId: cidRace,
    isExpectedRunning: true,
    stepCount: 3,
    stepSig: 'sig-3',
    progressSig: 'sig-3',
    hostLive: { hasHostStore: true, runningIds: new Set([cidRace]) }
  });
  wNow += 45000;
  mNow += 1000;
  const sleepRes = ctrl.tick({
    activeRouteId: cidRace,
    isExpectedRunning: true,
    stepCount: 3,
    stepSig: 'sig-3',
    progressSig: 'sig-3',
    hostLive: { hasHostStore: true, runningIds: new Set([cidRace]) }
  });
  assert.equal(sleepRes.action, 'wake_jump_reset', 'true OS sleep (wallDelta >> monoDelta) must reset stall timers');

  // P1-4: Redaction hardening (URL userinfo, curl -u/--user, PowerShell -EncodedCommand)
  const redactedUrl = redactText('git clone https://alice:SuperSecret99@github.com/org/repo.git');
  assert.equal(redactedUrl.text.includes('SuperSecret99'), false);
  assert.match(redactedUrl.text, /https:\/\/alice:\[REDACTED_SECRET\]@github\.com/);

  const redactedCurl = redactText('curl -u admin:TopSecretPass --user bob:AnotherPass https://api.example.com');
  assert.equal(redactedCurl.text.includes('TopSecretPass'), false);
  assert.equal(redactedCurl.text.includes('AnotherPass'), false);

  const redactedPs = redactText('powershell.exe -NoProfile -EncodedCommand UwBlAGMAcgBlAHQAUABhAHMAcwA=');
  assert.equal(redactedPs.text.includes('UwBlAGMAcgBlAHQAUABhAHMAcwA='), false);

  // P1-5: lsWatchdog.titleExecutorStalled exists across all 32 locales (3 built-in + 29 JSON locales)
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/i18n.js'), 'utf8');
  assert.match(i18nSrc, /"lsWatchdog\.titleExecutorStalled":/);
  const localesDir = path.join(ROOT, 'src/renderer/locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json'));
  assert.equal(localeFiles.length, 29);
  for (const lf of localeFiles) {
    const json = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    assert.ok(
      typeof json['lsWatchdog.titleExecutorStalled'] === 'string' &&
        json['lsWatchdog.titleExecutorStalled'].trim().length > 0,
      `Missing lsWatchdog.titleExecutorStalled in ${lf}`
    );
  }

  // UI Banner renders dedicated titleExecutorStalled for alertKind='executor_input_stalled'
  const nodesById = new Map();
  const makeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeType: 1,
      children: [],
      hidden: false,
      disabled: false,
      textContent: '',
      className: '',
      isConnected: true,
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (n, f) => (f ? classes.add(n) : classes.delete(n)),
        contains: (n) => classes.has(n)
      },
      setAttribute: (k, v) => {
        attrs.set(k, String(v));
        if (k === 'id') nodesById.set(String(v), el);
      },
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      removeAttribute: (k) => attrs.delete(k),
      appendChild: (c) => {
        if (c.id) nodesById.set(c.id, c);
        el.children.push(c);
        return c;
      },
      contains: (t) => t === el || el.children.some((c) => c.contains?.(t)),
      remove: () => {},
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      querySelector: (sel) => {
        const stack = [...el.children];
        while (stack.length) {
          const cur = stack.shift();
          if (
            sel.startsWith('.') &&
            String(cur.className || '')
              .split(/\s+/)
              .includes(sel.slice(1))
          ) {
            return cur;
          }
          if (sel.startsWith('#') && cur.getAttribute?.('id') === sel.slice(1)) {
            return cur;
          }
          if (cur.children) stack.push(...cur.children);
        }
        return null;
      }
    };
    Object.defineProperty(el, 'id', {
      get: () => attrs.get('id') || '',
      set: (v) => {
        attrs.set('id', String(v));
        nodesById.set(String(v), el);
      }
    });
    return el;
  };
  const doc = {
    nodeType: 9,
    head: makeEl('head'),
    body: makeEl('body'),
    documentElement: makeEl('html'),
    activeElement: null,
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => nodesById.get(id) || null,
    addEventListener: () => {}
  };
  doc.defaultView = {
    document: doc,
    addEventListener: () => {},
    requestAnimationFrame: (cb) => cb()
  };
  const alertEl = uiFeedback.showLsHealthAlertBanner(
    { kind: 'executor_input_stalled', stalledMs: 25000 },
    {
      document: doc,
      copy: { titleExecutorStalled: 'EXECUTOR_STALLED_TITLE' },
      onRestart: async () => ({ ok: true })
    }
  );
  assert.ok(alertEl);
  assert.equal(alertEl.getAttribute('data-kind'), 'executor_input_stalled');
  assert.equal(alertEl.querySelector('.ag-ls-alert-title')?.textContent, 'EXECUTOR_STALLED_TITLE');
});

test('TrajectoryLoadStall: probeMode=trajectory_load confirms cold-load deadlock with 0 WMI captures, honors inMem/404/fallback, and renderer auto-recovers banner', async () => {
  meterMain.resetLsWatchdogStateForTest();
  const origin = 'http://127.0.0.1:43199';
  const cidDeadlock = '72d3762a-8eb4-4612-a6dd-21a782d715c9';
  const cidInMem = 'ace884b7-e6f6-4dbf-a812-7fc7f2f4c16d';
  const cidNotFound = '00000000-0000-4000-8000-000000000000';
  let wmiCaptureCalls = 0;
  const captureFn = async () => {
    wmiCaptureCalls += 1;
    return { childCount: 0, processes: [] };
  };

  // 1. In-memory conversation returns healthy (zero false positives) with 0 WMI captures
  const inMemRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { probeMode: 'trajectory_load', cascadeId: cidInMem, stalledMs: 18000 },
    {
      emitAlert: false,
      _captureSnapshot: captureFn,
      _callRpc: async (method) => {
        if (method === 'GetWorkingDirectories') return {};
        if (method === 'GetAllCascadeTrajectories') {
          return { trajectorySummaries: { [cidInMem]: { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 200 } } };
        }
        throw new Error(`unexpected method ${method}`);
      }
    }
  );
  assert.equal(inMemRes.state, 'healthy');
  assert.equal(inMemRes.inMemory, true);
  assert.equal(wmiCaptureCalls, 0);

  // 2. Non-existent conversation returns healthy (notFound=true) with 0 WMI captures
  const notFoundRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { probeMode: 'trajectory_load', cascadeId: cidNotFound, stalledMs: 18000 },
    {
      emitAlert: false,
      _captureSnapshot: captureFn,
      _callRpc: async (method) => {
        if (method === 'GetWorkingDirectories') return {};
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetConversationMetadata') throw new Error('not_found: trajectory not found');
        throw new Error(`unexpected method ${method}`);
      }
    }
  );
  assert.equal(notFoundRes.state, 'healthy');
  assert.equal(notFoundRes.notFound, true);
  assert.equal(wmiCaptureCalls, 0);

  // 3. Cold-load deadlock: base RPC & GetAllCascadeTrajectories succeed, GetConversationMetadata times out -> trajectory_load_stalled
  const alertsEmitted = [];
  const fakeWc = {
    id: 77,
    isDestroyed: () => false,
    mainFrame: { url: `${origin}/` },
    getURL: () => `${origin}/`,
    send: (_ch, p) => alertsEmitted.push(p)
  };
  // First emit a lower-severity executor_input_stalled alert (severity=1) so we verify severity=3 cooldown preemption
  const lowAlert = meterMain.handleRendererConsoleForLsWatchdog(
    fakeWc,
    'Executor has not processed the previous input yet',
    { level: 3, frame: fakeWc.mainFrame, now: 1000000, captureSnapshot: false }
  );
  assert.equal(lowAlert?.kind, 'executor_input_stalled');
  const deadlockRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { probeMode: 'trajectory_load', cascadeId: cidDeadlock, stalledMs: 15000 },
    {
      wc: fakeWc,
      now: 1001000,
      emitAlert: true,
      _captureSnapshot: captureFn,
      _callRpc: async (method) => {
        if (method === 'GetWorkingDirectories') return {};
        if (method === 'GetAllCascadeTrajectories') {
          return { trajectorySummaries: { [cidInMem]: { status: 'CASCADE_RUN_STATUS_IDLE', stepCount: 200 } } };
        }
        if (method === 'GetConversationMetadata') {
          throw new Error('The operation was aborted due to timeout');
        }
        throw new Error(`unexpected method ${method}`);
      }
    }
  );
  assert.equal(deadlockRes.state, 'trajectory_load_stalled');
  assert.equal(deadlockRes.stalled, true);
  assert.equal(deadlockRes.scope, 'trajectory_loader');
  assert.equal(wmiCaptureCalls, 0);
  const activeAlert = meterMain.getActiveLsHealthAlertState({ now: 1001500 });
  assert.equal(activeAlert?.kind, 'trajectory_load_stalled');

  // 4. Older LS without GetConversationMetadata falls back to GetCascadeTrajectory(verbosity=0)
  const fallbackMethods = [];
  const fallbackRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { probeMode: 'trajectory_load', cascadeId: cidDeadlock, stalledMs: 15000 },
    {
      emitAlert: false,
      _captureSnapshot: captureFn,
      _callRpc: async (method, body) => {
        fallbackMethods.push({ method, body });
        if (method === 'GetWorkingDirectories') return {};
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetConversationMetadata') throw new Error('HTTP 404: 404 page not found');
        if (method === 'GetCascadeTrajectory') throw new Error('The operation was aborted due to timeout');
        throw new Error(`unexpected method ${method}`);
      }
    }
  );
  assert.equal(fallbackRes.state, 'trajectory_load_stalled');
  assert.ok(fallbackMethods.some((m) => m.method === 'GetCascadeTrajectory' && m.body?.trajectoryVerbosity === 0));
  assert.equal(wmiCaptureCalls, 0);

  // 5. Renderer state machine: detects prolonged spinner -> probes trajectory_load -> emits alert -> auto-clears on content load
  let clock = 500000;
  const rendererAlerts = [];
  const rendererProbes = [];
  const ctrl = lsWatchdog.createLsWatchdogController({
    now: () => clock,
    monoNow: () => clock,
    checkLsHealth: async (payload) => {
      rendererProbes.push(payload);
      return { ok: true, state: 'trajectory_load_stalled', cascadeId: payload.cascadeId, scope: 'trajectory_loader' };
    },
    onAlert: (p) => rendererAlerts.push(p),
    config: { trajectoryLoadStallMs: 12000, trajectoryLoadProbeCooldownMs: 15000 }
  });

  ctrl.noteRouteNavigation(cidDeadlock, { nowMs: clock });
  // Hidden tab must not probe
  clock += 14000;
  const hiddenTick = ctrl.tick({
    activeRouteId: cidDeadlock,
    routeLoadingSpinner: true,
    routeHasContent: false,
    routeScanReady: false,
    documentHidden: true
  });
  assert.equal(hiddenTick.action, 'idle');
  assert.equal(rendererProbes.length, 0);

  // Visible tab with spinner after >= 12s triggers trajectory_load probe and emits alert
  const probeTick = ctrl.tick({
    activeRouteId: cidDeadlock,
    routeLoadingSpinner: true,
    routeHasContent: false,
    routeScanReady: false,
    documentHidden: false
  });
  assert.equal(probeTick.action, 'probed_trajectory_load');
  await ctrl.flushActiveProbeForTest();
  assert.equal(rendererProbes.length, 1);
  assert.equal(rendererProbes[0].probeMode, 'trajectory_load');
  assert.equal(rendererAlerts.length, 1);
  assert.equal(rendererAlerts[0].kind, 'trajectory_load_stalled');

  // Once content actually loads, pendingRouteLoad resolves and emits cleared=true automatically
  clock += 2000;
  ctrl.tick({
    activeRouteId: cidDeadlock,
    routeLoadingSpinner: false,
    routeHasContent: true,
    routeScanReady: true,
    documentHidden: false
  });
  assert.equal(rendererAlerts.length, 2);
  assert.equal(rendererAlerts[1].cleared, true);
  assert.equal(rendererAlerts[1].reason, 'trajectory_load_recovered');

  // 6. UI banner rendering & 32-locale parity for trajectory_load_stalled
  const localeDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const localeFiles = fs.readdirSync(localeDir).filter((f) => f.endsWith('.json'));
  assert.equal(localeFiles.length, 29);
  for (const lf of localeFiles) {
    const dict = JSON.parse(fs.readFileSync(path.join(localeDir, lf), 'utf8'));
    assert.ok(typeof dict['lsWatchdog.titleTrajectoryLoadStalled'] === 'string' && dict['lsWatchdog.titleTrajectoryLoadStalled'].trim().length > 0, `missing titleTrajectoryLoadStalled in ${lf}`);
    assert.ok(typeof dict['lsWatchdog.descTrajectoryLoadStalled'] === 'string' && dict['lsWatchdog.descTrajectoryLoadStalled'].trim().length > 0, `missing descTrajectoryLoadStalled in ${lf}`);
  }
});

test('StreamingArgsSubtreeLivenessAndSecurity: streaming tool-args signature, cross-tick zero-growth recheck, Derived Subtree Liveness, sticky backgroundTaskCount A/B separation, canary/subagent blast-radius gate, and security boundaries', async () => {
  const collector = require('../lib/meter-collector');
  const probeMod = require('../lib/ls-watchdog-probe');
  const origin = 'http://127.0.0.1:46601';
  const cidParent = '258a69fd-1111-4111-8111-111111111111';
  const cidWorker1 = 'd8c4d582-2222-4222-8222-222222222222';
  const cidWorker2 = 'e9d5e693-3333-4333-8333-333333333333';
  const cidFg = 'a2de13d8-4444-4444-8444-444444444444';
  const cidBgParked = '0233cf42-5555-4555-8555-555555555555';
  const cidBgMain = '77777777-6666-4666-8666-666666666666';

  // 1. buildLastStepSignature: no [object Object] collision on generic.result & tracks streaming toolCalls argumentsJson (bounded at 64 items)
  const genericSigA = collector.buildLastStepSignature({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    generic: { result: { stdout: 'a'.repeat(20), stderr: '' } }
  });
  const genericSigB = collector.buildLastStepSignature({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_RUNNING',
    generic: { result: { stdout: 'a'.repeat(120), stderr: '' } }
  });
  assert.notEqual(genericSigA, genericSigB, 'generic.result object growth must change step signature');

  const streamSig1 = collector.buildLastStepSignature({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_GENERATING',
    plannerResponse: {
      thinking: 'planning edit',
      toolCalls: [{ name: 'edit_file', argumentsJson: '{"path":"a.js","content":"' + 'x'.repeat(200) + '"}' }]
    }
  });
  const streamSig2 = collector.buildLastStepSignature({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_GENERATING',
    plannerResponse: {
      thinking: 'planning edit',
      toolCalls: [{ name: 'edit_file', argumentsJson: '{"path":"a.js","content":"' + 'x'.repeat(21716) + '"}' }]
    }
  });
  assert.notEqual(streamSig1, streamSig2, 'streaming toolCalls[].argumentsJson growth must change step signature');

  const hugeToolCalls = Array.from({ length: 120 }, (_, i) => ({
    name: `t_${i}`,
    argumentsJson: 'x'.repeat(10)
  }));
  const hugeToolCallsMutAfter64 = hugeToolCalls.map((t, i) =>
    i >= 64 ? { ...t, argumentsJson: 'y'.repeat(500) } : t
  );
  assert.equal(
    collector.buildLastStepSignature({
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      status: 'CORTEX_STEP_STATUS_GENERATING',
      plannerResponse: { toolCalls: hugeToolCalls }
    }),
    collector.buildLastStepSignature({
      type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
      status: 'CORTEX_STEP_STATUS_GENERATING',
      plannerResponse: { toolCalls: hugeToolCallsMutAfter64 }
    }),
    'toolCalls signature accumulation must be bounded to first 64 items'
  );

  // 2. Real Swarm worker (PLANNER_RESPONSE / GENERATING with streaming edit_file args):
  //    Probe 1 captures baseline (observingStream, no false alert) -> Probe 2 with growth returns progressing ->
  //    Frozen >= 15s AND >= 120s ceiling confirms stall.
  meterMain.resetLsWatchdogStateForTest();
  let tNow = 1767800000000;
  let currentArgsLen = 4000;
  const makeWorkerStep = () => ({
    type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
    status: 'CORTEX_STEP_STATUS_GENERATING',
    plannerResponse: {
      thinking: 'applying patch',
      toolCalls: [{ name: 'edit_file', argumentsJson: 'z'.repeat(currentArgsLen) }]
    }
  });
  const workerStepClass = meterMain.classifyCascadeStepForWatchdog(makeWorkerStep());
  assert.equal(workerStepClass.isGeneratingPlanner, true);
  assert.equal(workerStepClass.isPendingToolCallPlanner, false, 'non-terminal GENERATING planner with toolCalls must not be classified as pending tool call');
  assert.equal(probeMod.LS_WATCHDOG_GENERATING_CEILING_DEFAULT_MS, 120000);

  const workerRpc = async (method) => {
    if (method === 'GetCascadeTrajectory') {
      return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 14 };
    }
    if (method === 'GetCascadeTrajectorySteps') {
      return { steps: [makeWorkerStep()] };
    }
    if (method === 'GetAllCascadeTrajectories') {
      return {
        trajectorySummaries: {
          [cidWorker1]: {
            status: 'CASCADE_RUN_STATUS_RUNNING',
            stepCount: 14,
            lastModifiedTime: new Date(tNow - 65000).toISOString()
          }
        }
      };
    }
    return {};
  };

  // Probe 1 at 65s: captures baseline -> healthy (observingStream), zero false alert
  const wProbe1 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cidWorker1, stalledMs: 65000, lastStepCount: 14, expectedRunning: true },
    { now: tNow, probeDelayMs: 0, emitAlert: false, _callRpc: workerRpc }
  );
  assert.equal(wProbe1.state, 'healthy');
  assert.equal(wProbe1.observingStream, true);
  assert.equal(wProbe1.requiredThresholdMs, 120000);
  assert.ok(wProbe1.observedStepSignature);

  // Probe 2 at +16s with growing argumentsJson -> progressing
  tNow += 16000;
  currentArgsLen = 19500;
  const wProbe2 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      cascadeId: cidWorker1,
      stalledMs: 81000,
      lastStepCount: 14,
      lastStepSignature: wProbe1.observedStepSignature,
      expectedRunning: true
    },
    { now: tNow, probeDelayMs: 0, emitAlert: false, _callRpc: workerRpc }
  );
  assert.equal(wProbe2.state, 'progressing');
  assert.notEqual(wProbe2.observedStepSignature, wProbe1.observedStepSignature);

  // Probe 3 at +16s with frozen signature (stalledMs=95s < 120s ceiling): records fresh baseline then waits
  tNow += 16000;
  const wProbe3a = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      cascadeId: cidWorker1,
      stalledMs: 95000,
      lastStepCount: 14,
      lastStepSignature: wProbe2.observedStepSignature,
      expectedRunning: true
    },
    { now: tNow, probeDelayMs: 0, emitAlert: false, _callRpc: workerRpc }
  );
  assert.equal(wProbe3a.state, 'healthy');

  // Probe 4 at +20s (>= 15s zero-growth gap) AND stalledMs=125s >= 120s ceiling -> confirmed silent_turn_stalled
  tNow += 20000;
  const wProbe4 = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      cascadeId: cidWorker1,
      stalledMs: 125000,
      lastStepCount: 14,
      lastStepSignature: wProbe2.observedStepSignature,
      expectedRunning: true
    },
    { now: tNow, probeDelayMs: 0, emitAlert: false, _callRpc: workerRpc }
  );
  assert.equal(wProbe4.state, 'silent_turn_stalled');
  assert.equal(wProbe4.stalled, true);

  // 3. Nested trajectoryMetadata lineage extraction (strict UUID, rejects self-ref, zero raw subagentSpec leak)
  const hMetaValid = meterMain.extractTrajectoryHierarchyMeta(
    {
      hasRunningSubagents: true,
      backgroundTaskCount: 3,
      trajectoryMetadata: {
        parentConversationId: cidParent,
        rootConversationId: cidParent,
        nestingDepth: 1,
        subagentSpec: 'CONFIDENTIAL_PROMPT_SECRET'
      }
    },
    cidWorker1
  );
  assert.equal(hMetaValid.parentCascadeId, cidParent);
  assert.equal(hMetaValid.rootCascadeId, cidParent);
  assert.equal(hMetaValid.isSubagent, true);
  assert.equal(hMetaValid.hasRunningSubagents, true);
  assert.equal(hMetaValid.backgroundTaskCount, 3);
  assert.equal(JSON.stringify(hMetaValid).includes('CONFIDENTIAL_PROMPT_SECRET'), false);

  const hMetaSelf = meterMain.extractTrajectoryHierarchyMeta(
    {
      trajectoryMetadata: {
        parentConversationId: cidWorker1,
        rootConversationId: 'not-a-uuid'
      }
    },
    cidWorker1
  );
  assert.equal(hMetaSelf.parentCascadeId, '', 'self-referencing parentConversationId must be rejected');
  assert.equal(hMetaSelf.rootCascadeId, '', 'invalid UUID rootConversationId must be rejected');

  // Also verify collector.findActiveSubagentsForParent reads nested trajectoryMetadata
  const activeSubs = collector.findActiveSubagentsForParent(
    cidParent,
    {
      [cidWorker1]: {
        status: 'CASCADE_RUN_STATUS_RUNNING',
        lastModifiedTime: new Date(tNow - 4000).toISOString(),
        trajectoryMetadata: { parentConversationId: cidParent, rootConversationId: cidParent }
      }
    },
    { nowMs: tNow }
  );
  assert.deepEqual(
    activeSubs.activeRunningChildren.map((c) => c.cascadeId),
    [cidWorker1]
  );

  // 4. Derived Subtree Liveness: parent with active child is exempt; parent whose ALL running children are stalled loses exemption; cyclic parentage never loops
  const fleetLiveSubtree = meterMain.summarizeFleetTrajectoriesForWatchdog(
    {
      trajectorySummaries: {
        [cidParent]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          hasRunningSubagents: true,
          lastModifiedTime: new Date(tNow - 120000).toISOString()
        },
        [cidWorker1]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          trajectoryMetadata: { parentConversationId: cidParent },
          lastModifiedTime: new Date(tNow - 5000).toISOString()
        }
      }
    },
    tNow,
    45000
  );
  assert.equal(fleetLiveSubtree.fleetAsyncWaitingCascadeIds.includes(cidParent), true);
  assert.equal(fleetLiveSubtree.deadlockedParentIds.has(cidParent), false);
  assert.equal(fleetLiveSubtree.fleetActiveProgressCount, 1);

  const fleetDeadlockedSubtree = meterMain.summarizeFleetTrajectoriesForWatchdog(
    {
      trajectorySummaries: {
        [cidParent]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          hasRunningSubagents: true,
          lastModifiedTime: new Date(tNow - 120000).toISOString()
        },
        [cidWorker1]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          trajectoryMetadata: { parentConversationId: cidParent },
          lastModifiedTime: new Date(tNow - 95000).toISOString()
        },
        [cidWorker2]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          trajectoryMetadata: { parentConversationId: cidParent },
          lastModifiedTime: new Date(tNow - 90000).toISOString()
        }
      }
    },
    tNow,
    45000
  );
  assert.equal(fleetDeadlockedSubtree.deadlockedParentIds.has(cidParent), true);
  assert.equal(fleetDeadlockedSubtree.fleetAsyncWaitingCascadeIds.includes(cidParent), false);
  assert.equal(fleetDeadlockedSubtree.fleetStalledCascadeIds.includes(cidParent), true);

  // Cycle immunity (A <-> B)
  const fleetCyclic = meterMain.summarizeFleetTrajectoriesForWatchdog(
    {
      trajectorySummaries: {
        [cidWorker1]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          hasRunningSubagents: true,
          trajectoryMetadata: { parentConversationId: cidWorker2 },
          lastModifiedTime: new Date(tNow - 95000).toISOString()
        },
        [cidWorker2]: {
          status: 'CASCADE_RUN_STATUS_RUNNING',
          hasRunningSubagents: true,
          trajectoryMetadata: { parentConversationId: cidWorker1 },
          lastModifiedTime: new Date(tNow - 95000).toISOString()
        }
      }
    },
    tNow,
    45000
  );
  assert.equal(fleetCyclic.deadlockedParentIds.size, 2);

  // 5. Async-wait tool regex precision: explicit blocking waits allowed, read_board/post_message/CRUD excluded
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('swarm_wait'), true);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('wait_for_swarm'), true);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('wait_for_message'), true);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('invoke_subagent'), true);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('read_board'), false);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('post_message'), false);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('swarm'), false);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('swarm_status'), false);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('cancel_subagent'), false);
  assert.equal(probeMod.isWatchdogAsyncWaitToolName('list_subagents'), false);
  const doneAsyncStep = meterMain.classifyCascadeStepForWatchdog({
    type: 'CORTEX_STEP_TYPE_GENERIC',
    status: 'CORTEX_STEP_STATUS_DONE',
    metadata: { toolCall: { name: 'swarm_wait' } }
  });
  assert.equal(doneAsyncStep.isAsyncWaitStep, false, 'terminal DONE swarm_wait must not be exempted');

  // 6. Sticky backgroundTaskCount Condition A (active stall NOT blinded) vs Condition B (parked DONE turn memoized)
  meterMain.resetLsWatchdogStateForTest();
  const condARes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cidFg, stalledMs: 42000, lastStepCount: 9, expectedRunning: true },
    {
      now: tNow,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory') {
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 9 };
        }
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_GENERIC',
                status: 'CORTEX_STEP_STATUS_RUNNING',
                metadata: { toolCall: { name: 'post_message' } }
              }
            ]
          };
        }
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidFg]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                backgroundTaskCount: 2,
                lastModifiedTime: new Date(tNow - 45000).toISOString()
              }
            }
          };
        }
        return {};
      }
    }
  );
  assert.equal(condARes.state, 'silent_turn_stalled', 'Condition A: sticky backgroundTaskCount must NOT blind genuine active stall');

  // Condition B: parked PLANNER_RESPONSE/DONE with backgroundTaskCount > 0 returns parkedBackgroundCascadeIds & renderer memoizes until summarySig/send changes
  const condBFleetRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      activeCascadeId: cidFg,
      stalledMs: 60000,
      candidates: [{ cascadeId: cidBgParked, lastStepCount: 20, lastStepSignature: '', stalledMs: 60000 }]
    },
    {
      now: tNow,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidBgParked]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                stepCount: 20,
                backgroundTaskCount: 4,
                lastModifiedTime: new Date(tNow - 60000).toISOString()
              }
            }
          };
        }
        if (method === 'GetCascadeTrajectory') {
          return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 20 };
        }
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [
              {
                type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE',
                status: 'CORTEX_STEP_STATUS_DONE',
                plannerResponse: { response: 'Background job started.' }
              }
            ]
          };
        }
        return {};
      }
    }
  );
  assert.equal(condBFleetRes.state, 'healthy');
  assert.deepEqual(condBFleetRes.parkedBackgroundCascadeIds, [cidBgParked]);

  // Renderer memoized parking + top-level priority ahead of 20 Swarm subagents
  let rNow = 9_000_000;
  let rMono = 90_000;
  const rProbes = [];
  const rCtrl = lsWatchdog.createLsWatchdogController({
    now: () => rNow,
    monoNow: () => rMono,
    checkLsHealth: async (p) => {
      rProbes.push(p);
      if (p.probeMode === 'fleet_stalled' && p.candidates.some((c) => c.cascadeId === cidBgParked)) {
        return {
          ok: true,
          state: 'healthy',
          healthyCascadeIds: [cidBgParked],
          parkedBackgroundCascadeIds: [cidBgParked],
          observedStepSignatures: { [cidBgParked]: 'PLANNER_RESPONSE|DONE|23|0|0|0' }
        };
      }
      return { ok: true, state: 'healthy' };
    },
    onAlert: () => {}
  });
  const swarmSubs = Array.from({ length: 20 }, (_, i) => `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
  const rawSums = {
    [cidBgParked]: {
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 20,
      backgroundTaskCount: 4,
      lastModifiedTime: new Date(rNow - 50000).toISOString()
    },
    [cidBgMain]: {
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 11,
      lastModifiedTime: new Date(rNow - 50000).toISOString()
    }
  };
  for (const subId of swarmSubs) {
    rawSums[subId] = {
      status: 'CASCADE_RUN_STATUS_RUNNING',
      stepCount: 3,
      trajectoryMetadata: { parentConversationId: cidParent, nestingDepth: 1 },
      lastModifiedTime: new Date(rNow - 50000).toISOString()
    };
  }
  const hostLiveMany = {
    hasHostStore: true,
    runningIds: new Set([cidBgParked, cidBgMain, ...swarmSubs]),
    waitingIds: new Set(),
    asyncWaitingIds: new Set(),
    cancelingIds: new Set(),
    archivedIds: new Set(),
    rawSummaries: rawSums
  };
  rCtrl.tick({ activeRouteId: cidFg, isExpectedRunning: false, hostLive: hostLiveMany });
  rNow += 50000;
  rMono += 50000;
  rCtrl.tick({ activeRouteId: cidFg, isExpectedRunning: false, hostLive: hostLiveMany });
  await rCtrl.flushActiveProbeForTest();
  assert.equal(rProbes.length, 1);
  const firstBatchIds = rProbes[0].candidates.map((c) => c.cascadeId);
  assert.equal(firstBatchIds.includes(cidBgMain), true, 'top-level background session must take priority over 20 Swarm subagents');
  assert.equal(firstBatchIds.includes(cidBgParked), true);
  // After parking, cidBgParked must NOT be re-probed while summarySig is unchanged
  const parkedTrack = rCtrl.getSnapshotForTest().cascadeTracks.find((t) => t.cid === cidBgParked);
  assert.ok(parkedTrack && parkedTrack.parkedBgSummarySig, 'parkedBgSummarySig must be recorded');
  assert.equal(parkedTrack.lastStepSignature, 'PLANNER_RESPONSE|DONE|23|0|0|0', 'observedStepSignatures must persist into cascadeTracks');
  // Sending a new user message clears parkedBgSummarySig immediately
  rCtrl.noteSendBegin({ cascadeId: cidBgParked, stage: 'dispatched', rpcInFlight: true });
  const unparkedTrack = rCtrl.getSnapshotForTest().cascadeTracks.find((t) => t.cid === cidBgParked);
  assert.equal(unparkedTrack.parkedBgSummarySig, '');

  // 7. Canary & Subagent Blast-Radius Gate: isolated stalled subagent OR active sibling canary suppresses global background_session_stalled alert
  meterMain.resetLsWatchdogStateForTest();
  const canarySuppressed = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      activeCascadeId: cidFg,
      stalledMs: 135000,
      candidates: [{ cascadeId: cidWorker1, lastStepCount: 5, lastStepSignature: '', stalledMs: 135000 }]
    },
    {
      now: tNow,
      probeDelayMs: 0,
      emitAlert: true,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') {
          return {
            trajectorySummaries: {
              [cidWorker1]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                stepCount: 5,
                trajectoryMetadata: { parentConversationId: cidParent, nestingDepth: 1 },
                lastModifiedTime: new Date(tNow - 135000).toISOString()
              },
              [cidBgMain]: {
                status: 'CASCADE_RUN_STATUS_RUNNING',
                stepCount: 18,
                lastModifiedTime: new Date(tNow - 3000).toISOString()
              }
            }
          };
        }
        if (method === 'GetCascadeTrajectory') return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 5 };
        if (method === 'GetCascadeTrajectorySteps') {
          return {
            steps: [{ type: 'CORTEX_STEP_TYPE_GENERIC', status: 'CORTEX_STEP_STATUS_RUNNING', metadata: { toolCall: { name: 'post_message' } } }]
          };
        }
        return {};
      }
    }
  );
  assert.equal(canarySuppressed.state, 'healthy');
  assert.equal(canarySuppressed.suppressedGlobalAlert, true);
  assert.equal(meterMain.getActiveLsHealthAlertState(), null, 'suppressed subagent/canary stall must not populate active global alert');

  // 8. Security boundaries: allowProbeCache single-flight + fleet_stalled sfKey ignores forged cascadeId + untrusted modelWaitStallThresholdMs rejected
  meterMain.resetLsWatchdogStateForTest();
  let cachedRpcHits = 0;
  const cachedRpc = async (method) => {
    if (method === 'GetAllCascadeTrajectories') {
      cachedRpcHits += 1;
      return { trajectorySummaries: {} };
    }
    return {};
  };
  await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { probeMode: 'fleet_stalled', cascadeId: '11111111-1111-4111-8111-111111111111', candidates: [] },
    { now: tNow, probeDelayMs: 0, emitAlert: false, allowProbeCache: true, _callRpc: cachedRpc }
  );
  await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { probeMode: 'fleet_stalled', cascadeId: '22222222-2222-4222-8222-222222222222', candidates: [] },
    { now: tNow, probeDelayMs: 0, emitAlert: false, allowProbeCache: true, _callRpc: cachedRpc }
  );
  assert.equal(cachedRpcHits, 1, 'allowProbeCache + fleet_stalled sfKey must deduplicate probes regardless of untrusted payload.cascadeId');

  // Untrusted payload.modelWaitStallThresholdMs=1 must NOT force premature stall on clean TTFT wait
  meterMain.resetLsWatchdogStateForTest();
  const spoofThresholdRes = await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    { cascadeId: cidFg, stalledMs: 42000, lastStepCount: 3, expectedRunning: true, modelWaitStallThresholdMs: 1 },
    {
      now: tNow,
      probeDelayMs: 0,
      emitAlert: false,
      _callRpc: async (method) => {
        if (method === 'GetCascadeTrajectory') return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 3 };
        if (method === 'GetCascadeTrajectorySteps') {
          return { steps: [{ type: 'CORTEX_STEP_TYPE_USER_INPUT', status: 'CORTEX_STEP_STATUS_DONE' }] };
        }
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        return {};
      }
    }
  );
  assert.equal(spoofThresholdRes.state, 'healthy');
  assert.equal(spoofThresholdRes.requiredThresholdMs, 75000);

  // 9. clearActiveLsHealthAlertForRecovery clears fleet_sessions_stalled & restartLanguageServersWithCliGuard enforces cooldown
  meterMain.resetLsWatchdogStateForTest();
  await meterMain.checkLanguageServerHealthAndSilentHang(
    origin,
    {
      probeMode: 'fleet_stalled',
      stalledMs: 60000,
      candidates: [
        { cascadeId: cidBgMain, lastStepCount: 4, stalledMs: 60000 },
        { cascadeId: cidFg, lastStepCount: 5, stalledMs: 60000 }
      ]
    },
    {
      now: tNow,
      probeDelayMs: 0,
      emitAlert: true,
      _callRpc: async (method) => {
        if (method === 'GetAllCascadeTrajectories') return { trajectorySummaries: {} };
        if (method === 'GetCascadeTrajectory') return { status: 'CASCADE_RUN_STATUS_RUNNING', numTotalSteps: 4 };
        if (method === 'GetCascadeTrajectorySteps') {
          return { steps: [{ type: 'CORTEX_STEP_TYPE_GENERIC', status: 'CORTEX_STEP_STATUS_RUNNING', metadata: { toolCall: { name: 'post_message' } } }] };
        }
        return {};
      }
    }
  );
  assert.equal(meterMain.getActiveLsHealthAlertState({ now: tNow })?.kind, 'fleet_sessions_stalled');
  assert.equal(
    meterMain.clearActiveLsHealthAlertForRecovery({ kind: 'fleet_sessions_stalled', reason: 'fleet_recovered' }),
    true
  );
  assert.equal(meterMain.getActiveLsHealthAlertState({ now: tNow }), null);

  let cliRestartCalls = 0;
  const firstCliRes = await meterMain.restartLanguageServersWithCliGuard({
    ignoreQuittingForTest: true,
    restartCooldownMs: 8000,
    enhanceModule: {
      restartLanguageServersAsync: async () => {
        cliRestartCalls += 1;
        return { ok: true, killed: ['cli#1'] };
      }
    }
  });
  assert.equal(firstCliRes.ok, true);
  assert.equal(cliRestartCalls, 1);
  const secondCliRes = await meterMain.restartLanguageServersWithCliGuard({
    ignoreQuittingForTest: true,
    restartCooldownMs: 8000,
    enhanceModule: {
      restartLanguageServersAsync: async () => {
        cliRestartCalls += 1;
        return { ok: true, killed: ['cli#2'] };
      }
    }
  });
  assert.equal(secondCliRes.ok, false);
  assert.equal(secondCliRes.code, 'LS_RESTART_COOLDOWN');
  assert.equal(cliRestartCalls, 1);

  // 10. Source wiring assertions: live-host allowProbeCache + main.js terminalOrIdleIds guard against activeIdxRef pollution
  const liveHostSrc = fs.readFileSync(path.join(ROOT, 'lib/live-host.js'), 'utf8');
  assert.match(liveHostSrc, /allowProbeCache:\s*true/);
  const rendererMainSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/main.js'), 'utf8');
  assert.match(rendererMainSrc, /terminalOrIdleIds/);
  assert.match(rendererMainSrc, /hasRunningSubagents/);
});
