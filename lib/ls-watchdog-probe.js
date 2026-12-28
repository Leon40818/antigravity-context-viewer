'use strict';

const path = require('path');
const { execFile } = require('child_process');

const LS_WATCHDOG_SNAPSHOT_TIMEOUT_MS = 3500;
const LS_WATCHDOG_MAX_SNAPSHOT_PROCS = 60;
const LS_WATCHDOG_SILENT_STALL_DEFAULT_MS = 40000;
const LS_WATCHDOG_MODEL_WAIT_DEFAULT_MS = 75000;
const LS_WATCHDOG_MODEL_WAIT_MAX_MS = 300000;
const LS_WATCHDOG_GENERATING_CEILING_DEFAULT_MS = 120000;
const LS_WATCHDOG_STREAM_CONFIRM_GAP_DEFAULT_MS = 15000;
const LS_WATCHDOG_FLEET_STALL_DEFAULT_MS = 45000;
const LS_WATCHDOG_CANARY_RECENCY_MS = 25000;
const LS_WATCHDOG_SUBAGENT_ORPHAN_GRACE_MS = 180000;
const LS_WATCHDOG_SEND_SLA_DEFAULT_MS = 25000;
const LS_WATCHDOG_TRAJECTORY_LOAD_DEFAULT_MS = 12000;
const LS_WATCHDOG_PROBE_BUDGET_DEFAULT_MS = 7000;
const LS_WATCHDOG_SNAPSHOT_CACHE_TTL_MS = 2500;
const LS_WATCHDOG_FLEET_CACHE_TTL_MS = 5000;
const LS_WATCHDOG_PROBE_CACHE_TTL_MS = 3000;
const LS_WATCHDOG_BASELINE_CACHE_MAX = 64;
const LS_WATCHDOG_BASELINE_CACHE_TTL_MS = 10 * 60 * 1000;

const LS_PTY_INFRA_NAME_RE = /^(?:conhost|openconsole|winpty-agent|ptyspawn|conpty)(?:\.exe)?$/i;
const LS_HOOK_CMD_RE =
  /(?:[/\\]hooks[/\\]|rehydrate_after_compact|empty_response_guard|silent_turn_nudge|auto_guard_hook|acv-(?:native|rehydrate)[^\s]*\s+hook\b)/i;
const LS_INFRA_CMD_RE =
  /(?:sidecar_sdk|register_loader|[/\\]sidecars[/\\]|AntigravityContextMeter|live-runtime[/\\]cli\.js|cli\.js\s+watch|mcp[-_]?server|mcp_config|[/\\]mcp[/\\]|@modelcontextprotocol|chrome-devtools-mcp|fastmcp|playwright-mcp|[/\\]\.gemini[/\\]config[/\\]plugins[/\\]|\bcontext-provider\b|Get-CimInstance\s+Win32_Process)/i;
const LS_BOOT_DAEMON_RE =
  /(?:--stdio\b|--server\b|\b(?:daemon|sidecar|lsp|mcp|context-provider)\b)/i;
const LS_BOOT_RUNTIME_DAEMON_RE =
  /(?:(?:^|\s|[/\\])(?:node|python\d*|deno|bun|java|go|ruby|dotnet|electron|npx|uvx|uv)(?:\.exe)?(?:\s|$)|--stdio\b|--server\b|\b(?:daemon|sidecar|lsp|mcp|context-provider)\b)/i;
const LS_INTERACTIVE_SHELL_CMD_RE =
  /(?:^|[/\\])(?:powershell|pwsh|bash|zsh|sh)(?:\.exe)?\b[^\n]*(?:-Command\b|-EncodedCommand\b|-c\b|-lc\b)/i;
const LS_THIN_WRAPPER_CMD_RE = /^(?:.*[/\\])?(?:cmd(?:\.exe)?|sh|bash)\b[^\n]*\s(?:\/c|-c)\s/i;

const WATCHDOG_COMMAND_TOOL_RE =
  /(?:^|[_.:/-])(?:run_command|execute_command|exec_command|command_status|send_command_input|fast_run_checks|run_checks|run_shell|execute_shell|shell_exec|shell_command|run_terminal_command|terminal_exec|terminal_command|run_powershell|bash_exec|bash)(?:$|[_.:/-])|(?:^|[^a-z])(?:runCommand|executeCommand|commandStatus)(?:$|[^a-z])/i;
const WATCHDOG_ASYNC_WAIT_TOOL_RE =
  /(?:^|[_.:/-])(?:invoke_subagent|run_workflow|sleep|browser_subagent|subagent|spawn_subagent|wait_for_subagent|wait_for_task|swarm_wait|wait_for_swarm|await_swarm|wait_for_message|await_message)(?:$|[_.:/-])|(?:^|[^a-z])(?:invokeSubagent|runWorkflow|browserSubagent|swarmWait)(?:$|[^a-z])/i;
const WATCHDOG_ASYNC_CRUD_EXCLUDE_RE =
  /(?:^|[_.:/-])(?:get|list|delete|cancel|remove|read|update|edit|describe|show|check|manage|kill|stop|status|post|send|create)_?(?:subagent|swarm|board|message)s?(?:$|[_.:/-])|(?:^|[_.:/-])(?:subagent|swarm)_?(?:status|list|get|cancel|kill|create|delete|manage|post|read)(?:$|[_.:/-])/i;
const WATCHDOG_SCHEDULE_WAIT_TOOL_RE =
  /^(?:schedule|mcp_[a-z0-9_-]+_schedule|create_schedule|schedule_(?:timer|wait|task|job|cron)|set_timer)$/i;
const WATCHDOG_SCHEDULE_CRUD_RE =
  /(?:^|[_.:/-])(?:get|list|delete|cancel|remove|read|update|edit|describe|show|check|manage)_?schedule(?:s)?(?:$|[_.:/-])/i;

const UUID_RE = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;

const _snapshotSingleFlight = new Map();
const _snapshotCache = new Map();
const _fleetCache = new Map();
const _probeSingleFlight = new Map();
const _probeResultCache = new Map();
const _stepBaselineByCascade = new Map();

function resetWatchdogProbeCachesForTest() {
  _snapshotSingleFlight.clear();
  _snapshotCache.clear();
  _fleetCache.clear();
  _probeSingleFlight.clear();
  _probeResultCache.clear();
  _stepBaselineByCascade.clear();
}

function isWatchdogAsyncWaitToolName(rawName) {
  const name = String(rawName || '').trim().slice(0, 128);
  if (!name) return false;
  if (WATCHDOG_SCHEDULE_CRUD_RE.test(name)) return false;
  if (WATCHDOG_ASYNC_CRUD_EXCLUDE_RE.test(name)) return false;
  return WATCHDOG_ASYNC_WAIT_TOOL_RE.test(name) || WATCHDOG_SCHEDULE_WAIT_TOOL_RE.test(name);
}

function matchLanguageServerFreezeConsoleMessage(rawMessage, sanitizeFn) {
  const msg = String(rawMessage || '');
  if (!msg) return null;
  const clean = (s) =>
    (typeof sanitizeFn === 'function' ? sanitizeFn(s, { redactPii: true }) : String(s)).slice(
      0,
      240
    );
  if (/conversation_start_confirmation_timed_out/i.test(msg)) {
    return {
      kind: 'start_confirmation_timed_out',
      matchedPattern: 'conversation_start_confirmation_timed_out',
      excerpt: clean(msg)
    };
  }
  if (
    /(?:timed out waiting for conversation start|StartCascade\b[^\n]{0,160}(?:deadline_exceeded|timed?\s*out|unresponsive))/i.test(
      msg
    )
  ) {
    return {
      kind: 'start_confirmation_timed_out',
      matchedPattern: 'start_cascade_timed_out',
      excerpt: clean(msg)
    };
  }
  if (/executor has not processed the previous input yet/i.test(msg)) {
    return {
      kind: 'executor_input_stalled',
      matchedPattern: 'executor_input_stalled',
      excerpt: clean(msg)
    };
  }
  if (
    /(?:SendUserCascadeMessage\b[^\n]{0,160}(?:failed_precondition|deadline_exceeded|timed?\s*out)|cascade\s+executor[^\n]{0,120}(?:stalled|deadlocked|not accepting input))/i.test(
      msg
    )
  ) {
    return {
      kind: 'executor_input_stalled',
      matchedPattern: 'send_user_cascade_stalled',
      excerpt: clean(msg)
    };
  }
  if (
    /(?:LanguageServerService\b[^\n]{0,160}(?:DEADLINE_EXCEEDED|ECONNREFUSED|socket hang up|upstream request timeout)|language[\s_-]*server(?:\.exe)?[^\n]{0,120}(?:heartbeat timed?\s*out|ipc channel closed|exited unexpectedly))/i.test(
      msg
    )
  ) {
    return {
      kind: 'ls_rpc_unresponsive',
      matchedPattern: 'ls_rpc_console_unresponsive',
      excerpt: clean(msg)
    };
  }
  return null;
}

function parsePosixEtimeToSec(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = /^(?:(\d+)-)?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const days = m[1] ? Number(m[1]) : 0;
  const hours = m[2] ? Number(m[2]) : 0;
  const mins = Number(m[3]);
  const secs = Number(m[4]);
  if (![days, hours, mins, secs].every(Number.isFinite)) return null;
  return days * 86400 + hours * 3600 + mins * 60 + secs;
}

function classifyLanguageServerChildProcess(proc, context = {}) {
  if (!proc || typeof proc !== 'object') return 'infra';
  const pid = Number(proc.pid) || 0;
  const name = String(proc.name || '').trim();
  const cmd = String(proc.commandLine || '').trim();
  const rootSet = context.rootSet instanceof Set ? context.rootSet : new Set();
  if (rootSet.has(pid) || /^language_server/i.test(name)) {
    return 'root';
  }
  if (LS_PTY_INFRA_NAME_RE.test(name)) {
    return 'infra';
  }
  if (LS_HOOK_CMD_RE.test(cmd)) {
    return 'hook';
  }
  if (LS_INFRA_CMD_RE.test(cmd)) {
    return 'infra';
  }
  const ageSec = Number.isFinite(Number(proc.ageSec)) ? Number(proc.ageSec) : null;
  const rootAgeSec = Number.isFinite(Number(context.rootAgeSec))
    ? Number(context.rootAgeSec)
    : null;
  const nameCmd = `${name} ${cmd}`;
  const isInteractiveShell = LS_INTERACTIVE_SHELL_CMD_RE.test(cmd);
  if (
    ageSec !== null &&
    rootAgeSec !== null &&
    rootAgeSec >= 20 &&
    ageSec >= 10 &&
    Math.abs(rootAgeSec - ageSec) <= 15 &&
    !isInteractiveShell &&
    LS_BOOT_RUNTIME_DAEMON_RE.test(nameCmd)
  ) {
    return 'infra';
  }
  if (ageSec !== null && ageSec >= 300 && !isInteractiveShell) {
    if (rootAgeSec !== null) {
      const startedWithLsBoot = rootAgeSec >= 120 && ageSec >= Math.max(300, rootAgeSec - 90);
      if (startedWithLsBoot && LS_BOOT_RUNTIME_DAEMON_RE.test(nameCmd)) {
        return 'infra';
      }
    } else if (ageSec >= 1800 && LS_BOOT_DAEMON_RE.test(nameCmd)) {
      return 'infra';
    }
  }
  return 'transient_command';
}

function classifyLanguageServerProcessTree(snapshot = {}) {
  const rawList = Array.isArray(snapshot?.processes) ? snapshot.processes : [];
  const hostLsPid =
    Number.isInteger(Number(snapshot?.hostLsPid)) && Number(snapshot.hostLsPid) > 0
      ? Number(snapshot.hostLsPid)
      : null;
  const rootSet = new Set(
    hostLsPid
      ? [hostLsPid]
      : rawList
          .filter((p) => /^language_server/i.test(String(p?.name || '')))
          .map((p) => Number(p.pid))
  );
  for (const p of rawList) {
    if (/^language_server/i.test(String(p?.name || '')) && Number(p?.pid) > 0) {
      rootSet.add(Number(p.pid));
    }
  }
  let rootAgeSec = null;
  for (const p of rawList) {
    if (rootSet.has(Number(p?.pid)) && Number.isFinite(Number(p?.ageSec))) {
      const a = Number(p.ageSec);
      if (rootAgeSec === null || a > rootAgeSec) rootAgeSec = a;
    }
  }

  const byPid = new Map();
  const childrenByPid = new Map();
  for (const p of rawList) {
    const pid = Number(p?.pid) || 0;
    const ppid = Number(p?.ppid) || 0;
    if (pid > 0) {
      byPid.set(pid, p);
      if (ppid > 0) {
        if (!childrenByPid.has(ppid)) childrenByPid.set(ppid, []);
        childrenByPid.get(ppid).push(pid);
      }
    }
  }

  const directRoleByPid = new Map();
  for (const p of rawList) {
    const pid = Number(p?.pid) || 0;
    if (pid <= 0) continue;
    directRoleByPid.set(pid, classifyLanguageServerChildProcess(p, { rootSet, rootAgeSec }));
  }

  const resolvedRoleByPid = new Map();
  const resolveRole = (pid) => {
    if (resolvedRoleByPid.has(pid)) return resolvedRoleByPid.get(pid);
    const direct = directRoleByPid.get(pid) || 'transient_command';
    if (direct === 'root' || direct === 'infra' || direct === 'hook') {
      resolvedRoleByPid.set(pid, direct);
      return direct;
    }
    const visited = new Set([pid]);
    let cur = byPid.get(pid);
    while (cur && Number(cur.ppid) > 0) {
      const ppid = Number(cur.ppid);
      if (visited.has(ppid) || rootSet.has(ppid)) break;
      visited.add(ppid);
      const pRole = directRoleByPid.get(ppid);
      if (pRole === 'infra' || pRole === 'hook') {
        resolvedRoleByPid.set(pid, pRole);
        return pRole;
      }
      cur = byPid.get(ppid);
    }
    resolvedRoleByPid.set(pid, direct);
    return direct;
  };

  for (const p of rawList) {
    const pid = Number(p?.pid) || 0;
    if (pid > 0) resolveRole(pid);
  }

  // Fixpoint bottom-up propagation for nested thin shell wrappers (e.g. cmd /c -> sh -c -> mcp-server)
  for (let pass = 0; pass < 6; pass += 1) {
    let changed = false;
    for (let i = rawList.length - 1; i >= 0; i -= 1) {
      const p = rawList[i];
      const pid = Number(p?.pid) || 0;
      if (pid <= 0 || resolvedRoleByPid.get(pid) !== 'transient_command') continue;
      const cmdLine = String(p?.commandLine || '').trim();
      if (!LS_THIN_WRAPPER_CMD_RE.test(cmdLine)) continue;
      const kids = childrenByPid.get(pid) || [];
      if (kids.length === 0) continue;
      const kidRoles = kids.map((kid) => resolvedRoleByPid.get(kid) || 'transient_command');
      if (kidRoles.every((r) => r === 'infra' || r === 'hook')) {
        resolvedRoleByPid.set(pid, kidRoles.includes('hook') ? 'hook' : 'infra');
        changed = true;
      }
    }
    if (!changed) break;
  }

  let childCount = 0;
  let transientCommandChildCount = 0;
  let infraChildCount = 0;
  let hookChildCount = 0;
  const transientCommandChildren = [];
  const classifiedProcesses = rawList.map((p) => {
    const pid = Number(p?.pid) || 0;
    const role = pid > 0 ? resolveRole(pid) : 'infra';
    if (role !== 'root') {
      childCount += 1;
      if (role === 'transient_command') {
        transientCommandChildCount += 1;
        // Preserve full commandLine here; caller redacts BEFORE truncating to prevent secret-split leakage.
        transientCommandChildren.push({
          pid,
          ppid: Number(p?.ppid) || 0,
          name: String(p?.name || '').slice(0, 80),
          ageSec: Number.isFinite(Number(p?.ageSec)) ? Number(p.ageSec) : null,
          cpuTime: Number.isFinite(Number(p?.cpuTime)) ? Number(p.cpuTime) : null,
          ioBytes: Number.isFinite(Number(p?.ioBytes)) ? Number(p.ioBytes) : null,
          commandLine: String(p?.commandLine || '')
        });
      } else if (role === 'hook') {
        hookChildCount += 1;
      } else {
        infraChildCount += 1;
      }
    }
    return { ...p, role };
  });

  return {
    childCount,
    transientCommandChildCount,
    infraChildCount,
    hookChildCount,
    transientCommandChildren,
    processes: classifiedProcesses
  };
}

function captureLanguageServerProcessTreeSnapshotAsync(options = {}, deps = {}) {
  const detectHostLsFn =
    typeof deps.detectCurrentHostLanguageServer === 'function'
      ? deps.detectCurrentHostLanguageServer
      : () => null;
  const sanitizeCmdFn =
    typeof deps.sanitizeProcessCommandLineForDiagnostic === 'function'
      ? deps.sanitizeProcessCommandLineForDiagnostic
      : (s) => String(s || '').slice(0, 220);

  const hostLs = detectHostLsFn(options);
  const hostLsPid = hostLs && Number.isInteger(hostLs.pid) && hostLs.pid > 0 ? hostLs.pid : null;
  const isCustomExec = typeof options._execFile === 'function';
  const cacheKey = `${options.platform || process.platform}:${hostLsPid || 'any'}`;
  const nowMs = Date.now();

  if (!isCustomExec && options.bypassSnapshotCache !== true) {
    const cached = _snapshotCache.get(cacheKey);
    if (cached && nowMs - cached.atMs < LS_WATCHDOG_SNAPSHOT_CACHE_TTL_MS) {
      return Promise.resolve(cached.value);
    }
    const inflight = _snapshotSingleFlight.get(cacheKey);
    if (inflight) return inflight;
  }

  const capturedAt = new Date().toISOString();
  const execFileFn = isCustomExec ? options._execFile : execFile;
  const platform = options.platform || process.platform;
  const timeoutMs = Number.isFinite(Number(options.timeoutMs))
    ? Math.max(500, Math.min(10000, Number(options.timeoutMs)))
    : LS_WATCHDOG_SNAPSHOT_TIMEOUT_MS;

  const finishWithProcesses = (rawProcesses) => {
    const classified = classifyLanguageServerProcessTree({ hostLsPid, processes: rawProcesses });
    const safeProcesses = classified.processes.map((p) => ({
      ...p,
      commandLine: sanitizeCmdFn(p.commandLine)
    }));
    const safeTransientChildren = classified.transientCommandChildren.map((p) => ({
      ...p,
      commandLine: sanitizeCmdFn(p.commandLine)
    }));
    return {
      capturedAt,
      platform,
      hostLsPid,
      processes: safeProcesses,
      childCount: classified.childCount,
      transientCommandChildCount: classified.transientCommandChildCount,
      infraChildCount: classified.infraChildCount,
      hookChildCount: classified.hookChildCount,
      transientCommandChildren: safeTransientChildren
    };
  };

  const emptyResult = (error) => ({
    capturedAt,
    platform,
    hostLsPid,
    processes: [],
    childCount: 0,
    transientCommandChildCount: 0,
    infraChildCount: 0,
    hookChildCount: 0,
    transientCommandChildren: [],
    ...(error ? { error } : {})
  });

  const runPromise =
    platform === 'win32'
      ? new Promise((resolve) => {
          const psScript = [
            '$ErrorActionPreference = "SilentlyContinue"',
            '$all = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CreationDate, CommandLine, KernelModeTime, UserModeTime, ReadTransferCount, WriteTransferCount)',
            '$byParent = @{}',
            'foreach ($p in $all) { $pp = [int]$p.ParentProcessId; if (-not $byParent.ContainsKey($pp)) { $byParent[$pp] = New-Object System.Collections.ArrayList }; [void]$byParent[$pp].Add($p) }',
            `$rootPids = @(${hostLsPid ? hostLsPid : ''})`,
            'if ($rootPids.Count -eq 0) { $rootPids = @($all | Where-Object { $_.Name -like "language_server*" } | ForEach-Object { [int]$_.ProcessId }) }',
            '$byId = @{}',
            'foreach ($p in $all) { $byId[[int]$p.ProcessId] = $p }',
            '$queue = New-Object System.Collections.Queue',
            '$seen = @{}',
            'foreach ($rp in $rootPids) { if ($rp -gt 0 -and -not $seen.ContainsKey($rp)) { $seen[$rp] = $true; $queue.Enqueue($rp) } }',
            '$out = New-Object System.Collections.ArrayList',
            '$now = Get-Date',
            `while ($queue.Count -gt 0 -and $out.Count -lt ${LS_WATCHDOG_MAX_SNAPSHOT_PROCS}) {`,
            '  $cur = $queue.Dequeue()',
            '  if ($byId.ContainsKey($cur)) {',
            '    $proc = $byId[$cur]',
            '    $ageSec = $null',
            '    if ($proc.CreationDate) { try { $ageSec = [math]::Round(($now - $proc.CreationDate).TotalSeconds, 1) } catch {} }',
            '    $cpuTime = $null; $ioBytes = $null',
            '    try { $cpuTime = [double]$proc.KernelModeTime + [double]$proc.UserModeTime } catch {}',
            '    try { $ioBytes = [double]$proc.ReadTransferCount + [double]$proc.WriteTransferCount } catch {}',
            '    [void]$out.Add([pscustomobject]@{ pid = [int]$proc.ProcessId; ppid = [int]$proc.ParentProcessId; name = [string]$proc.Name; ageSec = $ageSec; cpuTime = $cpuTime; ioBytes = $ioBytes; commandLine = [string]$proc.CommandLine })',
            '  }',
            '  if ($byParent.ContainsKey($cur)) {',
            '    foreach ($ch in $byParent[$cur]) { $cp = [int]$ch.ProcessId; if (-not $seen.ContainsKey($cp)) { $seen[$cp] = $true; $queue.Enqueue($cp) } }',
            '  }',
            '}',
            'ConvertTo-Json -InputObject @($out) -Compress -Depth 3'
          ].join('; ');
          try {
            execFileFn(
              'powershell.exe',
              ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', psScript],
              {
                encoding: 'utf8',
                timeout: timeoutMs,
                windowsHide: true,
                maxBuffer: 512 * 1024
              },
              (err, stdout) => {
                if (err && !stdout) {
                  resolve(emptyResult(err?.message || 'ps_snapshot_failed'));
                  return;
                }
                try {
                  const raw = String(stdout || '').trim();
                  const parsed = raw ? JSON.parse(raw) : [];
                  const arr = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
                  const rawProcesses = arr
                    .slice(0, LS_WATCHDOG_MAX_SNAPSHOT_PROCS)
                    .map((item) => ({
                      pid: Number(item?.pid) || 0,
                      ppid: Number(item?.ppid) || 0,
                      name: String(item?.name || '').slice(0, 80),
                      ageSec: Number.isFinite(Number(item?.ageSec)) ? Number(item.ageSec) : null,
                      cpuTime: Number.isFinite(Number(item?.cpuTime)) ? Number(item.cpuTime) : null,
                      ioBytes: Number.isFinite(Number(item?.ioBytes)) ? Number(item.ioBytes) : null,
                      commandLine: String(item?.commandLine || '')
                    }))
                    .filter((item) => item.pid > 0);
                  resolve(finishWithProcesses(rawProcesses));
                } catch (parseErr) {
                  resolve(emptyResult(parseErr?.message || 'ps_snapshot_parse_failed'));
                }
              }
            );
          } catch (spawnErr) {
            resolve(emptyResult(spawnErr?.message || 'ps_snapshot_spawn_failed'));
          }
        })
      : new Promise((resolve) => {
          try {
            execFileFn(
              'ps',
              ['-eo', 'pid=,ppid=,etime=,args='],
              {
                encoding: 'utf8',
                timeout: timeoutMs,
                maxBuffer: 512 * 1024
              },
              (err, stdout) => {
                if (err && !stdout) {
                  resolve(emptyResult(err?.message || 'ps_snapshot_failed'));
                  return;
                }
                const byId = new Map();
                const byParent = new Map();
                const rootPids = [];
                if (hostLsPid) rootPids.push(hostLsPid);
                for (const line of String(stdout || '').split(/\r?\n/)) {
                  const m = line
                    .trim()
                    .match(/^(\d+)\s+(\d+)\s+(?:((?:\d+-)?(?:\d{1,2}:)?\d{1,2}:\d{2})\s+)?(.+)$/);
                  if (!m) continue;
                  const pid = Number(m[1]);
                  const ppid = Number(m[2]);
                  const ageSec = m[3] ? parsePosixEtimeToSec(m[3]) : null;
                  const rest = String(m[4] || '').trim();
                  const firstTok = rest.split(/\s+/)[0] || '';
                  const name = path.posix.basename(firstTok.replace(/\\/g, '/')).slice(0, 80);
                  const rec = { pid, ppid, name, ageSec, commandLine: rest };
                  byId.set(pid, rec);
                  if (!byParent.has(ppid)) byParent.set(ppid, []);
                  byParent.get(ppid).push(rec);
                  if (!hostLsPid && /^language_server/i.test(name)) rootPids.push(pid);
                }
                const seen = new Set();
                const queue = [];
                for (const rp of rootPids) {
                  if (rp > 0 && !seen.has(rp)) {
                    seen.add(rp);
                    queue.push(rp);
                  }
                }
                const rawProcesses = [];
                while (queue.length > 0 && rawProcesses.length < LS_WATCHDOG_MAX_SNAPSHOT_PROCS) {
                  const cur = queue.shift();
                  const rec = byId.get(cur);
                  if (rec) rawProcesses.push(rec);
                  for (const ch of byParent.get(cur) || []) {
                    if (!seen.has(ch.pid)) {
                      seen.add(ch.pid);
                      queue.push(ch.pid);
                    }
                  }
                }
                resolve(finishWithProcesses(rawProcesses));
              }
            );
          } catch (spawnErr) {
            resolve(emptyResult(spawnErr?.message || 'ps_snapshot_spawn_failed'));
          }
        });

  if (!isCustomExec) {
    _snapshotSingleFlight.set(cacheKey, runPromise);
    runPromise
      .then((res) => {
        if (!res?.error) {
          _snapshotCache.set(cacheKey, { atMs: Date.now(), value: res });
          if (_snapshotCache.size > 16) {
            const oldestKey = _snapshotCache.keys().next().value;
            if (oldestKey !== undefined) _snapshotCache.delete(oldestKey);
          }
        }
      })
      .finally(() => {
        if (_snapshotSingleFlight.get(cacheKey) === runPromise) {
          _snapshotSingleFlight.delete(cacheKey);
        }
      });
  }

  return runPromise;
}

function buildWatchdogStepSignatureSafe(step) {
  if (!step || typeof step !== 'object') return '';
  try {
    const collectorMod = require('./meter-collector');
    if (typeof collectorMod?.buildLastStepSignature === 'function') {
      return collectorMod.buildLastStepSignature(step);
    }
  } catch {}
  return '';
}

function extractWatchdogStepToolNames(step) {
  if (!step || typeof step !== 'object') return [];
  const names = [];
  const seen = new Set();
  const pushName = (raw) => {
    const s = String(raw || '').trim().slice(0, 128);
    if (s && !seen.has(s) && names.length < 64) {
      seen.add(s);
      names.push(s);
    }
  };
  pushName(step.metadata?.toolCall?.name);
  pushName(step.metadata?.toolCall?.toolName);
  pushName(step.metadata?.toolCall?.functionName);
  pushName(step.metadata?.tool_call?.name);
  pushName(step.metadata?.tool_call?.tool_name);
  pushName(step.metadata?.toolName);
  pushName(step.toolCall?.name);
  pushName(step.toolCall?.toolName);
  pushName(step.toolCall?.functionName);
  pushName(step.tool_call?.name);
  pushName(step.generic?.toolCall?.name);
  pushName(step.generic?.toolName);
  pushName(step.generic?.name);
  pushName(step.genericToolCall?.name);
  pushName(step.mcpTool?.toolName);
  pushName(step.mcpTool?.name);
  pushName(step.mcpToolCall?.name);
  const plannerCallLists = [
    step.plannerResponse?.toolCalls,
    step.plannerResponse?.tool_calls,
    step.toolCalls,
    step.tool_calls
  ];
  for (const list of plannerCallLists) {
    if (!Array.isArray(list)) continue;
    const cap = Math.min(list.length, 64);
    for (let i = 0; i < cap; i += 1) {
      const tc = list[i];
      if (!tc || typeof tc !== 'object') continue;
      pushName(tc.name || tc.function?.name || tc.functionName || tc.toolName);
      if (names.length >= 64) break;
    }
    if (names.length >= 64) break;
  }
  return names;
}

function classifyCascadeStepForWatchdog(step) {
  if (!step || typeof step !== 'object') {
    return {
      inspected: false,
      lastStepType: '',
      lastStepStatus: '',
      toolName: '',
      toolNames: [],
      isTerminalStep: false,
      isWaitingForUser: false,
      isAsyncWaitStep: false,
      isCommandExecutionStep: false,
      isPendingToolCallPlanner: false,
      isGeneratingPlanner: false,
      isTerminalPlannerDone: false,
      isEmptyGeneratingPlanner: false,
      isCleanModelWait: false,
      latestStepSignature: '',
      stepStartedAtMs: null,
      lastStepUpdatedAtMs: null
    };
  }
  const stepType = String(
    step.type || step.stepType || step.metadata?.stepType || ''
  ).toUpperCase();
  const stepStatus = String(step.status || step.metadata?.status || '').toUpperCase();
  const isPlannerStep = /PLANNER_RESPONSE/i.test(stepType);
  const toolNames = extractWatchdogStepToolNames(step);
  const isWaitingForUser = Boolean(
    /WAITING|PENDING_CONFIRMATION|AWAITING_USER|APPROVAL/i.test(stepStatus) ||
      step.waitingForUser === true ||
      step.waiting_for_user === true
  );
  const isTerminalStep = /DONE|COMPLETED|ERROR|FAILED|CANCELED|CANCELLED/i.test(stepStatus);
  const hasPlannerToolCalls = Boolean(
    (Array.isArray(step.plannerResponse?.toolCalls) && step.plannerResponse.toolCalls.length > 0) ||
      (Array.isArray(step.plannerResponse?.tool_calls) &&
        step.plannerResponse.tool_calls.length > 0) ||
      (Array.isArray(step.toolCalls) && step.toolCalls.length > 0) ||
      (Array.isArray(step.tool_calls) && step.tool_calls.length > 0)
  );
  // Requesting a tool inside DONE/GENERATING PLANNER_RESPONSE is NOT an executing tool step;
  // only an explicitly RUNNING PLANNER_RESPONSE carrying toolCalls counts as active tool execution.
  const allowPlannerToolExec = Boolean(
    isPlannerStep && hasPlannerToolCalls && /^(?:CORTEX_STEP_STATUS_)?RUNNING$/i.test(stepStatus)
  );
  const allowStepToolInspect = !isPlannerStep || allowPlannerToolExec;
  const isAsyncWaitType = Boolean(
    allowStepToolInspect &&
      (/SUBAGENT|INVOKE_SUBAGENT|RUN_WORKFLOW|SCHEDULE|SWARM_WAIT/i.test(stepType) ||
        (step.browserSubagent && typeof step.browserSubagent === 'object') ||
        (step.subagent && typeof step.subagent === 'object') ||
        toolNames.some((n) => isWatchdogAsyncWaitToolName(n)))
  );
  const isAsyncWaitStep = Boolean(isAsyncWaitType && !isTerminalStep && !isWaitingForUser);
  const isCommandType = Boolean(
    allowStepToolInspect &&
      (/RUN_COMMAND|COMMAND_STATUS|SHELL|EXECUTE_COMMAND/i.test(stepType) ||
        (step.runCommand && typeof step.runCommand === 'object') ||
        (step.commandStatus && typeof step.commandStatus === 'object') ||
        toolNames.some((n) => WATCHDOG_COMMAND_TOOL_RE.test(n)))
  );
  const isCommandExecutionStep = Boolean(
    isCommandType && !isTerminalStep && !isWaitingForUser && !isAsyncWaitStep
  );
  const isPendingToolCallPlanner = Boolean(isPlannerStep && isTerminalStep && hasPlannerToolCalls);
  const isTerminalPlannerDone = Boolean(
    isPlannerStep && isTerminalStep && !hasPlannerToolCalls && !isWaitingForUser
  );
  const prObj =
    step.plannerResponse && typeof step.plannerResponse === 'object' ? step.plannerResponse : null;
  const hasPlannerOutput = Boolean(
    String(
      prObj?.modifiedResponse || prObj?.modified_response || prObj?.response || step.response || ''
    ).trim() || String(prObj?.thinking || step.thinking || '').trim()
  );
  const isEmptyGeneratingPlanner = Boolean(
    isPlannerStep &&
      !isTerminalStep &&
      !isWaitingForUser &&
      !hasPlannerToolCalls &&
      !hasPlannerOutput
  );
  const isGeneratingPlanner = Boolean(
    isPlannerStep &&
      !isTerminalStep &&
      !isWaitingForUser &&
      /GENERATING|STREAMING/i.test(stepStatus) &&
      !isEmptyGeneratingPlanner
  );
  const isCleanModelWait = Boolean(
    (isTerminalStep || isEmptyGeneratingPlanner) &&
      !isPendingToolCallPlanner &&
      !isWaitingForUser &&
      !isAsyncWaitStep &&
      !isCommandExecutionStep
  );
  const startedRaw =
    step.metadata?.startedAt || step.metadata?.createdAt || step.startedAt || step.createdAt || '';
  const parsedStarted = startedRaw ? Date.parse(String(startedRaw)) : NaN;
  const updatedRaw =
    step.metadata?.completedAt ||
    step.metadata?.updatedAt ||
    step.metadata?.createdAt ||
    step.updatedAt ||
    step.createdAt ||
    '';
  const parsedUpdated = updatedRaw ? Date.parse(String(updatedRaw)) : NaN;
  return {
    inspected: true,
    lastStepType: stepType,
    lastStepStatus: stepStatus,
    toolName: toolNames[0] || '',
    toolNames,
    isTerminalStep,
    isWaitingForUser,
    isAsyncWaitStep,
    isCommandExecutionStep,
    isPendingToolCallPlanner,
    isGeneratingPlanner,
    isTerminalPlannerDone,
    isEmptyGeneratingPlanner,
    isCleanModelWait,
    latestStepSignature: buildWatchdogStepSignatureSafe(step),
    stepStartedAtMs: Number.isFinite(parsedStarted) ? parsedStarted : null,
    lastStepUpdatedAtMs: Number.isFinite(parsedUpdated) ? parsedUpdated : null
  };
}

function isRpcTimeoutOrTransportError(err) {
  if (!err) return false;
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '');
  return /timeout|timed?\s*out|deadline_exceeded|econnrefused|econnreset|etimedout|epipe|socket hang up|network|aborted|HTTP 50[234]\b/i.test(
    `${code} ${msg}`
  );
}

async function inspectCascadeTailStepForWatchdog(
  callRpcFn,
  cascadeId,
  numTotalSteps,
  probeTimeoutMs
) {
  if (!cascadeId || !UUID_RE.test(cascadeId)) {
    return { inspected: false, timedOut: false };
  }
  const numericSteps =
    Number.isFinite(Number(numTotalSteps)) && Number(numTotalSteps) > 0
      ? Number(numTotalSteps)
      : null;
  if (numericSteps === null) {
    return { inspected: false, timedOut: false };
  }
  const stepOffset = Math.max(0, numericSteps - 8);
  try {
    const page = await callRpcFn(
      'GetCascadeTrajectorySteps',
      {
        cascadeId,
        stepOffset,
        trajectoryVerbosity: 1
      },
      probeTimeoutMs
    );
    const steps = Array.isArray(page?.steps) ? page.steps : [];
    if (steps.length === 0) {
      return { inspected: false, timedOut: false };
    }
    const finalStep = steps[steps.length - 1];
    let focusStep = finalStep;
    let hasActiveStep = false;
    for (let i = steps.length - 1; i >= 0; i -= 1) {
      const st = steps[i];
      const stStatus = String(st?.status || st?.metadata?.status || '').toUpperCase();
      if (
        /RUNNING|PENDING|GENERATING|QUEUED|WAITING|EXECUTING|STREAMING|IN_PROGRESS|STARTED/i.test(
          stStatus
        )
      ) {
        focusStep = st;
        hasActiveStep = true;
        break;
      }
    }
    const info = classifyCascadeStepForWatchdog(focusStep);
    const finalStepSignature = buildWatchdogStepSignatureSafe(finalStep);
    const isLastStepFocus = focusStep === finalStep;
    const hasMissingToolResult = Boolean(
      !hasActiveStep && isLastStepFocus && info.isPendingToolCallPlanner
    );
    const hasOtherActiveStep = Boolean(
      hasActiveStep &&
        steps.some((st) => {
          if (st === focusStep) return false;
          const stStatus = String(st?.status || st?.metadata?.status || '').toUpperCase();
          return /RUNNING|PENDING|GENERATING|QUEUED|WAITING|EXECUTING|STREAMING|IN_PROGRESS|STARTED/i.test(
            stStatus
          );
        })
    );
    const isCleanModelWait = Boolean(
      ((!hasActiveStep && info.isTerminalStep) ||
        (hasActiveStep && info.isEmptyGeneratingPlanner && !hasOtherActiveStep)) &&
        !hasMissingToolResult &&
        !info.isWaitingForUser &&
        !info.isAsyncWaitStep &&
        !info.isCommandExecutionStep
    );
    return {
      ...info,
      // Always compute latestStepSignature on finalStep so it matches meter-collector.js (fixes parallel-tool mismatch).
      latestStepSignature: finalStepSignature || info.latestStepSignature,
      hasMissingToolResult,
      isCleanModelWait,
      timedOut: false,
      stepCountObserved: Math.max(numericSteps, stepOffset + steps.length)
    };
  } catch (err) {
    return {
      inspected: false,
      timedOut: isRpcTimeoutOrTransportError(err),
      error: String(err?.message || '')
    };
  }
}

function extractTrajectoryHierarchyMeta(info, selfCidLower = '') {
  if (!info || typeof info !== 'object') {
    return {
      parentCascadeId: '',
      rootCascadeId: '',
      nestingDepth: 0,
      isSubagent: false,
      hasRunningSubagents: false,
      backgroundTaskCount: 0,
      notFullyIdle: false
    };
  }
  const meta =
    info.trajectoryMetadata && typeof info.trajectoryMetadata === 'object'
      ? info.trajectoryMetadata
      : null;
  const pickValidUuid = (...vals) => {
    for (const v of vals) {
      const s = typeof v === 'string' ? v.trim() : '';
      if (s && UUID_RE.test(s)) return s.toLowerCase();
    }
    return '';
  };
  let parentCascadeId = pickValidUuid(
    meta?.parentConversationId,
    meta?.parentCascadeId,
    meta?.parent_conversation_id,
    meta?.parent_cascade_id,
    info.parentConversationId,
    info.parentCascadeId,
    info.parent_conversation_id,
    info.parent_cascade_id
  );
  if (selfCidLower && parentCascadeId === selfCidLower) parentCascadeId = '';
  let rootCascadeId = pickValidUuid(
    meta?.rootConversationId,
    meta?.rootCascadeId,
    meta?.root_conversation_id,
    meta?.root_cascade_id,
    info.rootConversationId,
    info.rootCascadeId,
    info.root_conversation_id,
    info.root_cascade_id
  );
  if (selfCidLower && rootCascadeId === selfCidLower) rootCascadeId = '';
  const rawDepth = Number(meta?.nestingDepth ?? meta?.nesting_depth ?? info.nestingDepth ?? info.nesting_depth ?? 0);
  const nestingDepth = Number.isFinite(rawDepth) && rawDepth > 0 ? Math.min(16, Math.floor(rawDepth)) : 0;
  const hasSubagentSpec = Boolean(
    (meta?.subagentSpec && typeof meta.subagentSpec === 'object') ||
      (info.subagentSpec && typeof info.subagentSpec === 'object')
  );
  const isSubagent = Boolean(parentCascadeId || nestingDepth > 0 || hasSubagentSpec);
  const activeSub = Number(info.activeSubagentCount ?? info.active_subagent_count ?? 0);
  const hasRunningSubagents = Boolean(
    info.hasRunningSubagents === true ||
      info.has_running_subagents === true ||
      info.hasActiveChildren === true ||
      info.has_active_children === true ||
      (Number.isFinite(activeSub) && activeSub > 0)
  );
  const bgRaw = Number(info.backgroundTaskCount ?? info.background_task_count ?? 0);
  const backgroundTaskCount = Number.isFinite(bgRaw) && bgRaw > 0 ? Math.floor(bgRaw) : 0;
  const notFullyIdle = Boolean(info.notFullyIdle === true || info.not_fully_idle === true);
  return {
    parentCascadeId,
    rootCascadeId,
    nestingDepth,
    isSubagent,
    hasRunningSubagents,
    backgroundTaskCount,
    notFullyIdle
  };
}

function isTrajectorySummaryWaitingOnAsyncChildren(info, ctx = null) {
  if (!info || typeof info !== 'object') return false;
  const meta = extractTrajectoryHierarchyMeta(info);
  if (meta.hasRunningSubagents) return true;
  if (ctx && ctx.ignoreStickyBackgroundTaskCount === true) return false;
  if (meta.backgroundTaskCount > 0) return true;
  return false;
}

function summarizeFleetTrajectoriesForWatchdog(allRes, nowMs, stallThresholdMs) {
  const summaries =
    allRes?.trajectorySummaries && typeof allRes.trajectorySummaries === 'object'
      ? allRes.trajectorySummaries
      : null;
  if (!summaries) {
    return {
      inspected: false,
      fleetRunningCount: 0,
      fleetActiveProgressCount: 0,
      fleetStalledCascadeIds: [],
      fleetStalledCount: 0,
      fleetAsyncWaitingCascadeIds: [],
      deadlockedParentIds: new Set(),
      hierarchyByLower: new Map(),
      summaries: null,
      summariesByLower: null
    };
  }
  const summariesByLower = Object.create(null);
  const hierarchyByLower = new Map();
  const childrenByParent = new Map();
  const runningStateByLower = new Map();

  for (const [cid, info] of Object.entries(summaries)) {
    if (!UUID_RE.test(cid) || !info || typeof info !== 'object') continue;
    const cidLower = cid.toLowerCase();
    summariesByLower[cidLower] = info;
    const hMeta = extractTrajectoryHierarchyMeta(info, cidLower);
    hierarchyByLower.set(cidLower, hMeta);
    if (info.annotations?.archived === true) continue;

    const stVal = info.status;
    const stStr = typeof stVal === 'string' ? stVal.trim().toUpperCase() : '';
    const waitingArr = Array.isArray(info.waitingSteps)
      ? info.waitingSteps
      : Array.isArray(info.waiting_steps)
        ? info.waiting_steps
        : null;
    const isWaitingOrCanceling = Boolean(
      (waitingArr && waitingArr.length > 0) || /WAITING|CANCELING/i.test(stStr) || stVal === 3
    );
    const isRunning =
      !isWaitingOrCanceling &&
      Boolean(
        stVal === 2 ||
          stVal === 4 ||
          stStr.includes('RUNNING') ||
          stStr.includes('BUSY') ||
          stStr.includes('EXECUTING') ||
          stStr.includes('STREAMING')
      );
    const modMs =
      Date.parse(info.lastModifiedTime || info.updatedAt || info.createdTime || '') || 0;
    const isStale = Boolean(modMs > 0 && nowMs - modMs >= stallThresholdMs);
    runningStateByLower.set(cidLower, { cid, info, hMeta, isRunning, modMs, isStale });

    if (hMeta.parentCascadeId && hMeta.parentCascadeId !== cidLower) {
      let arr = childrenByParent.get(hMeta.parentCascadeId);
      if (!arr) {
        arr = [];
        childrenByParent.set(hMeta.parentCascadeId, arr);
      }
      arr.push(cidLower);
    } else if (hMeta.rootCascadeId && hMeta.rootCascadeId !== cidLower) {
      let arr = childrenByParent.get(hMeta.rootCascadeId);
      if (!arr) {
        arr = [];
        childrenByParent.set(hMeta.rootCascadeId, arr);
      }
      arr.push(cidLower);
    }
  }

  // Derived Subtree Liveness: cycle-safe BFS (depth <= 8) checking running descendants.
  const evaluateSubtreeChildren = (rootLower) => {
    const visited = new Set([rootLower]);
    let frontier = childrenByParent.get(rootLower) || [];
    let runningChildren = 0;
    let liveProgressChildren = 0;
    let depth = 0;
    while (frontier.length > 0 && depth < 8) {
      const nextFrontier = [];
      for (const chLower of frontier) {
        if (visited.has(chLower)) continue;
        visited.add(chLower);
        const st = runningStateByLower.get(chLower);
        if (st && st.isRunning) {
          runningChildren += 1;
          if (!st.isStale) liveProgressChildren += 1;
        }
        const grand = childrenByParent.get(chLower);
        if (grand && grand.length > 0) {
          for (const g of grand) {
            if (!visited.has(g)) nextFrontier.push(g);
          }
        }
      }
      frontier = nextFrontier;
      depth += 1;
    }
    return { runningChildren, liveProgressChildren };
  };

  let fleetRunningCount = 0;
  let fleetActiveProgressCount = 0;
  const fleetStalledCascadeIds = [];
  const fleetAsyncWaitingCascadeIds = [];
  const deadlockedParentIds = new Set();

  for (const [cidLower, rec] of runningStateByLower.entries()) {
    if (!rec.isRunning) continue;
    fleetRunningCount += 1;
    const { cid, hMeta, modMs, isStale } = rec;
    if (modMs > 0 && nowMs - modMs < LS_WATCHDOG_CANARY_RECENCY_MS) {
      fleetActiveProgressCount += 1;
    }
    const subtree = evaluateSubtreeChildren(cidLower);
    if (subtree.runningChildren > 0) {
      if (subtree.liveProgressChildren > 0) {
        fleetAsyncWaitingCascadeIds.push(cid);
        continue;
      }
      // All running children in this subtree are stale: revoke parent exemption to prevent Swarm/Boost blindspot.
      deadlockedParentIds.add(cidLower);
    } else if (hMeta.hasRunningSubagents) {
      const orphanGraceMs = Math.max(LS_WATCHDOG_SUBAGENT_ORPHAN_GRACE_MS, stallThresholdMs * 2);
      if (modMs === 0 || nowMs - modMs < orphanGraceMs) {
        fleetAsyncWaitingCascadeIds.push(cid);
        continue;
      }
    }
    if (isStale) {
      fleetStalledCascadeIds.push(cid);
    }
  }
  return {
    inspected: true,
    fleetRunningCount,
    fleetActiveProgressCount,
    fleetStalledCascadeIds,
    fleetStalledCount: fleetStalledCascadeIds.length,
    fleetAsyncWaitingCascadeIds,
    deadlockedParentIds,
    hierarchyByLower,
    summaries,
    summariesByLower
  };
}

function lookupFleetSummary(fleet, cid) {
  if (!fleet || !cid) return null;
  const key = String(cid).trim();
  if (fleet.summaries && Object.hasOwn(fleet.summaries, key)) {
    return fleet.summaries[key];
  }
  const lower = key.toLowerCase();
  if (fleet.summariesByLower && Object.hasOwn(fleet.summariesByLower, lower)) {
    return fleet.summariesByLower[lower];
  }
  return null;
}

function resolveEffectiveCommandChildCount(snap, stepInfo, nowMs = Date.now()) {
  const getClassifiedOnce = () => {
    if (Number.isFinite(Number(snap?.transientCommandChildCount))) {
      return {
        transientCommandChildCount: Number(snap.transientCommandChildCount),
        infraChildCount: Number(snap?.infraChildCount || 0),
        hookChildCount: Number(snap?.hookChildCount || 0),
        transientCommandChildren: Array.isArray(snap?.transientCommandChildren)
          ? snap.transientCommandChildren
          : null
      };
    }
    if (Array.isArray(snap?.processes) && snap.processes.length > 0) {
      const c = classifyLanguageServerProcessTree(snap);
      return {
        transientCommandChildCount: c.transientCommandChildCount,
        infraChildCount: c.infraChildCount,
        hookChildCount: c.hookChildCount,
        transientCommandChildren: c.transientCommandChildren
      };
    }
    const legacy = Number(snap?.childCount || 0);
    return {
      transientCommandChildCount: legacy,
      infraChildCount: 0,
      hookChildCount: 0,
      transientCommandChildren: null
    };
  };

  const base = getClassifiedOnce();
  if (stepInfo?.inspected && !stepInfo.isCommandExecutionStep) {
    return {
      effectiveCommandChildCount: 0,
      transientCommandChildCount: base.transientCommandChildCount,
      infraChildCount: base.infraChildCount,
      hookChildCount: base.hookChildCount
    };
  }

  let effectiveCount = base.transientCommandChildCount;
  // Temporal exclusion inequality: a child started >15s before this RUN_COMMAND step existed
  // (e.g. long-lived caddy/cloudflared/dev server from another chat) cannot belong to this step.
  if (
    effectiveCount > 0 &&
    stepInfo?.inspected &&
    stepInfo.isCommandExecutionStep &&
    Number.isFinite(Number(stepInfo.stepStartedAtMs)) &&
    Array.isArray(base.transientCommandChildren) &&
    base.transientCommandChildren.length > 0
  ) {
    const stepAgeSec = Math.max(0, (nowMs - Number(stepInfo.stepStartedAtMs)) / 1000);
    const matchingChildren = base.transientCommandChildren.filter((ch) => {
      if (ch.ageSec === null || !Number.isFinite(Number(ch.ageSec))) return true;
      return Number(ch.ageSec) <= stepAgeSec + 15;
    });
    effectiveCount = matchingChildren.length;
  }

  return {
    effectiveCommandChildCount: effectiveCount,
    transientCommandChildCount: base.transientCommandChildCount,
    infraChildCount: base.infraChildCount,
    hookChildCount: base.hookChildCount
  };
}

function createWatchdogProbeRunner(deps = {}) {
  const {
    normalizeLoopbackOrigin,
    createLsOriginRpcCaller,
    isProbeAuthOrEndpointMismatchError,
    sanitizeDiagnosticString,
    emitVerifiedLsHealthAlert,
    clearActiveLsHealthAlertForRecovery,
    normalizeWorkspacePathForMatch,
    extractSummaryWorkspacePaths,
    captureSnapshotAsync
  } = deps;

  function checkOrUpdateGeneratingStreamBaseline(
    safeOrigin,
    cidLower,
    stepInfo,
    cand,
    nowMs,
    streamConfirmGapMs
  ) {
    const curSig = String(stepInfo?.latestStepSignature || '');
    const curSteps = Number.isFinite(Number(stepInfo?.stepCountObserved))
      ? Number(stepInfo.stepCountObserved)
      : null;
    if (!curSig) {
      return { state: 'confirmed_zero_growth', observedStepSignature: '', elapsedSinceBaselineMs: 0 };
    }
    const cacheKey = `${safeOrigin}|${cidLower}`;
    if (_stepBaselineByCascade.size >= LS_WATCHDOG_BASELINE_CACHE_MAX) {
      for (const [k, v] of _stepBaselineByCascade.entries()) {
        if (!v || nowMs - v.lastSeenAtMs > LS_WATCHDOG_BASELINE_CACHE_TTL_MS) {
          _stepBaselineByCascade.delete(k);
        }
      }
      while (_stepBaselineByCascade.size >= LS_WATCHDOG_BASELINE_CACHE_MAX) {
        const oldestKey = _stepBaselineByCascade.keys().next().value;
        if (oldestKey === undefined) break;
        _stepBaselineByCascade.delete(oldestKey);
      }
    }
    if (cand?.lastStepSignature && cand.lastStepSignature !== curSig) {
      _stepBaselineByCascade.set(cacheKey, {
        sig: curSig,
        stepCount: curSteps,
        firstSeenAtMs: nowMs,
        lastSeenAtMs: nowMs
      });
      return { state: 'progressing', observedStepSignature: curSig, elapsedSinceBaselineMs: 0 };
    }
    const prev = _stepBaselineByCascade.get(cacheKey);
    const expired = Boolean(prev && nowMs - prev.lastSeenAtMs > LS_WATCHDOG_BASELINE_CACHE_TTL_MS);
    const advanced = Boolean(
      prev &&
        !expired &&
        (prev.sig !== curSig ||
          (curSteps !== null && prev.stepCount !== null && curSteps > prev.stepCount))
    );
    if (!prev || expired || advanced) {
      _stepBaselineByCascade.set(cacheKey, {
        sig: curSig,
        stepCount: curSteps,
        firstSeenAtMs: nowMs,
        lastSeenAtMs: nowMs
      });
      return {
        state: advanced ? 'progressing' : 'observing_stream',
        observedStepSignature: curSig,
        elapsedSinceBaselineMs: 0
      };
    }
    prev.lastSeenAtMs = nowMs;
    const elapsedSinceBaselineMs = Math.max(0, nowMs - prev.firstSeenAtMs);
    if (elapsedSinceBaselineMs < streamConfirmGapMs) {
      return {
        state: 'observing_stream',
        observedStepSignature: curSig,
        elapsedSinceBaselineMs
      };
    }
    return {
      state: 'confirmed_zero_growth',
      observedStepSignature: curSig,
      elapsedSinceBaselineMs
    };
  }

  async function verifyCandidateState(callRpcFn, cand, ctx) {
    const {
      safeOrigin,
      nowMs,
      probeTimeoutMs,
      getBudgetTimeout,
      getLazySnap,
      fleet,
      stalledMsFallback,
      streamConfirmGapMs,
      isCustomRpc
    } = ctx;
    const cidLower = cand.cascadeId.toLowerCase();
    const sumInfo = lookupFleetSummary(fleet, cand.cascadeId);
    const hMeta =
      fleet?.hierarchyByLower?.get(cidLower) || extractTrajectoryHierarchyMeta(sumInfo, cidLower);
    const isFleetAsyncExempt = Boolean(
      Array.isArray(fleet?.fleetAsyncWaitingCascadeIds) &&
        fleet.fleetAsyncWaitingCascadeIds.some((id) => String(id || '').toLowerCase() === cidLower)
    );
    if (
      isFleetAsyncExempt ||
      (hMeta.hasRunningSubagents && !fleet?.deadlockedParentIds?.has(cidLower))
    ) {
      return { outcome: 'healthy', reason: 'waiting_async_task', cascadeId: cand.cascadeId };
    }
    let head = null;
    let cStatus = '';
    let cSteps = null;
    const canSkipHeadRpc = Boolean(
      !isCustomRpc &&
        sumInfo &&
        typeof sumInfo.status === 'string' &&
        sumInfo.status.trim() &&
        Number.isFinite(Number(sumInfo.stepCount)) &&
        Number(sumInfo.stepCount) > 0
    );
    if (canSkipHeadRpc) {
      cStatus = String(sumInfo.status).toUpperCase();
      cSteps = Number(sumInfo.stepCount);
    } else {
      const headTimeout = getBudgetTimeout(probeTimeoutMs);
      if (headTimeout < 350) {
        return { outcome: 'budget_exhausted', cascadeId: cand.cascadeId };
      }
      try {
        head = await callRpcFn(
          'GetCascadeTrajectory',
          { cascadeId: cand.cascadeId, trajectoryVerbosity: 0 },
          headTimeout
        );
        cStatus = String(head?.status || '').toUpperCase();
        if (Number.isFinite(Number(head?.numTotalSteps))) cSteps = Number(head.numTotalSteps);
      } catch (err) {
        return {
          outcome: isRpcTimeoutOrTransportError(err) ? 'rpc_timeout' : 'head_error',
          cascadeId: cand.cascadeId,
          error: String(err?.message || '')
        };
      }
      if (
        isTrajectorySummaryWaitingOnAsyncChildren(head, { ignoreStickyBackgroundTaskCount: true }) &&
        !fleet?.deadlockedParentIds?.has(cidLower)
      ) {
        return { outcome: 'healthy', reason: 'waiting_async_task', cascadeId: cand.cascadeId };
      }
    }
    const runningNow = Boolean(
      cStatus &&
        (cStatus.includes('RUNNING') ||
          cStatus.includes('EXECUTING') ||
          cStatus.includes('STREAMING') ||
          cStatus.includes('ACTIVE'))
    );
    if (cStatus && !runningNow) {
      return {
        outcome: 'healthy',
        reason: 'not_running',
        cascadeId: cand.cascadeId,
        status: cStatus,
        numTotalSteps: cSteps
      };
    }
    if (cand.lastStepCount !== null && cSteps !== null && cSteps > cand.lastStepCount) {
      return {
        outcome: 'healthy',
        reason: 'progressing',
        cascadeId: cand.cascadeId,
        status: cStatus,
        numTotalSteps: cSteps
      };
    }
    const stepTimeout = getBudgetTimeout(probeTimeoutMs);
    const stepInfo =
      stepTimeout >= 350
        ? await inspectCascadeTailStepForWatchdog(
            callRpcFn,
            cand.cascadeId,
            cSteps ?? cand.lastStepCount,
            stepTimeout
          )
        : { inspected: false, timedOut: true };
    if (stepInfo.timedOut) {
      return {
        outcome: 'rpc_timeout',
        cascadeId: cand.cascadeId,
        error: stepInfo.error || 'step_rpc_timeout'
      };
    }
    const observedStepSignature = stepInfo.latestStepSignature || '';
    if (stepInfo.isWaitingForUser) {
      return {
        outcome: 'healthy',
        reason: 'waiting_for_user',
        cascadeId: cand.cascadeId,
        observedStepSignature,
        stepInfo
      };
    }
    if (stepInfo.isAsyncWaitStep) {
      return {
        outcome: 'healthy',
        reason: 'waiting_async_task',
        cascadeId: cand.cascadeId,
        observedStepSignature,
        stepInfo
      };
    }
    if (hMeta.backgroundTaskCount > 0 && stepInfo.inspected && stepInfo.isTerminalPlannerDone) {
      return {
        outcome: 'healthy',
        reason: 'waiting_background_task',
        parkedBackgroundTask: true,
        cascadeId: cand.cascadeId,
        observedStepSignature,
        stepInfo
      };
    }
    if (
      cand.lastStepSignature &&
      observedStepSignature &&
      observedStepSignature !== cand.lastStepSignature
    ) {
      if (stepInfo.isGeneratingPlanner) {
        checkOrUpdateGeneratingStreamBaseline(
          safeOrigin,
          cidLower,
          stepInfo,
          cand,
          nowMs,
          streamConfirmGapMs
        );
      } else {
        _stepBaselineByCascade.delete(`${safeOrigin}|${cidLower}`);
      }
      return {
        outcome: 'healthy',
        reason: 'progressing',
        cascadeId: cand.cascadeId,
        observedStepSignature,
        stepInfo
      };
    }
    if (stepInfo.isGeneratingPlanner) {
      const baseRes = checkOrUpdateGeneratingStreamBaseline(
        safeOrigin,
        cidLower,
        stepInfo,
        cand,
        nowMs,
        streamConfirmGapMs
      );
      if (baseRes.state === 'progressing') {
        return {
          outcome: 'healthy',
          reason: 'progressing',
          cascadeId: cand.cascadeId,
          observedStepSignature: baseRes.observedStepSignature,
          stepInfo
        };
      }
      if (baseRes.state === 'observing_stream') {
        return {
          outcome: 'observing_stream',
          reason: 'observing_stream',
          observingStream: true,
          cascadeId: cand.cascadeId,
          observedStepSignature: baseRes.observedStepSignature,
          stepInfo
        };
      }
    }
    let hookChildCount = 0;
    // Only spawn OS process snapshot when tail step is a command step or steps were cleanly unavailable (never on RPC failure!).
    if (
      !stepInfo.timedOut &&
      !stepInfo.error &&
      (!stepInfo.inspected || stepInfo.isCommandExecutionStep)
    ) {
      const snap = await getLazySnap();
      const childInfo = resolveEffectiveCommandChildCount(snap, stepInfo, nowMs);
      hookChildCount = childInfo.hookChildCount;
      if (childInfo.effectiveCommandChildCount > 0) {
        return {
          outcome: 'healthy',
          reason: 'active_child_process',
          cascadeId: cand.cascadeId,
          observedStepSignature,
          stepInfo,
          childInfo
        };
      }
    }
    const sumModMs = sumInfo?.lastModifiedTime
      ? Date.parse(String(sumInfo.lastModifiedTime)) || 0
      : 0;
    const serverStalledMs = sumModMs > 0 ? Math.max(0, nowMs - sumModMs) : null;
    let candStalledMs = stalledMsFallback;
    if (cand.stalledMs !== null && Number.isFinite(cand.stalledMs)) {
      candStalledMs =
        serverStalledMs !== null
          ? Math.min(cand.stalledMs, serverStalledMs + 5000)
          : cand.stalledMs;
    } else if (serverStalledMs !== null) {
      candStalledMs = serverStalledMs;
    }
    return {
      outcome: 'stalled',
      cascadeId: cand.cascadeId,
      isCleanModelWait: Boolean(stepInfo.isCleanModelWait),
      isGeneratingPlanner: Boolean(stepInfo.isGeneratingPlanner),
      isSubagent: hMeta.isSubagent,
      observedStepSignature,
      stalledMs: candStalledMs,
      lastStepType: stepInfo.lastStepType || '',
      stepInfo,
      hookChildCount
    };
  }

  async function runCheckInternal(origin, payload = {}, options = {}) {
    const safeOrigin = normalizeLoopbackOrigin(origin);
    if (!safeOrigin) {
      return { ok: false, state: 'invalid_origin', unresponsive: false };
    }
    const nowMs = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
    const cascadeId = typeof payload.cascadeId === 'string' ? payload.cascadeId.trim() : '';
    const hasValidCid = UUID_RE.test(cascadeId);
    const probeMode = String(payload.probeMode || '')
      .trim()
      .toLowerCase();
    const rawStalledMs = Number.isFinite(Number(payload.stalledMs))
      ? Math.max(0, Number(payload.stalledMs))
      : 0;
    const stalledMs = Math.min(rawStalledMs, 24 * 3600 * 1000);
    const expectedRunning = payload.expectedRunning === true;
    const probeTimeoutMs = Number.isFinite(Number(options.probeTimeoutMs))
      ? Math.max(200, Math.min(8000, Number(options.probeTimeoutMs)))
      : 2500;
    const probeDelayMs = Number.isFinite(Number(options.probeDelayMs))
      ? Math.max(0, Math.min(3000, Number(options.probeDelayMs)))
      : 600;
    const silentThresholdMs = Number.isFinite(Number(options.silentStallThresholdMs))
      ? Math.max(10000, Number(options.silentStallThresholdMs))
      : LS_WATCHDOG_SILENT_STALL_DEFAULT_MS;
    const rawModelWaitMs = Number.isFinite(Number(options.modelWaitStallThresholdMs))
      ? Number(options.modelWaitStallThresholdMs)
      : options.allowPayloadThresholdOverride === true &&
          Number.isFinite(Number(payload.modelWaitStallThresholdMs))
        ? Number(payload.modelWaitStallThresholdMs)
        : LS_WATCHDOG_MODEL_WAIT_DEFAULT_MS;
    const modelWaitThresholdMs = Math.max(
      silentThresholdMs,
      Math.min(LS_WATCHDOG_MODEL_WAIT_MAX_MS, rawModelWaitMs)
    );
    const generatingCeilingMs = Number.isFinite(Number(options.generatingCeilingMs))
      ? Math.max(modelWaitThresholdMs, Math.min(LS_WATCHDOG_MODEL_WAIT_MAX_MS, Number(options.generatingCeilingMs)))
      : Math.max(modelWaitThresholdMs, LS_WATCHDOG_GENERATING_CEILING_DEFAULT_MS);
    const streamConfirmGapMs = Number.isFinite(Number(options.streamConfirmGapMs))
      ? Math.max(0, Math.min(60000, Number(options.streamConfirmGapMs)))
      : LS_WATCHDOG_STREAM_CONFIRM_GAP_DEFAULT_MS;
    const fleetThresholdMs = Number.isFinite(Number(options.fleetStallThresholdMs))
      ? Math.max(10000, Number(options.fleetStallThresholdMs))
      : LS_WATCHDOG_FLEET_STALL_DEFAULT_MS;
    const sendSlaThresholdMs = Number.isFinite(Number(options.sendSlaThresholdMs))
      ? Math.max(5000, Number(options.sendSlaThresholdMs))
      : LS_WATCHDOG_SEND_SLA_DEFAULT_MS;
    const trajectoryLoadThresholdMs = Number.isFinite(Number(options.trajectoryLoadThresholdMs))
      ? Math.max(4000, Number(options.trajectoryLoadThresholdMs))
      : LS_WATCHDOG_TRAJECTORY_LOAD_DEFAULT_MS;
    const totalBudgetMs = Number.isFinite(Number(options.probeBudgetMs))
      ? Math.max(2000, Math.min(14000, Number(options.probeBudgetMs)))
      : LS_WATCHDOG_PROBE_BUDGET_DEFAULT_MS;
    const wallStartMs = Date.now();
    const getBudgetTimeout = (desiredMs = probeTimeoutMs) => {
      const elapsed = Date.now() - wallStartMs;
      const remaining = totalBudgetMs - elapsed;
      if (remaining <= 0) return 0;
      return Math.max(200, Math.min(desiredMs, remaining));
    };

    const callRpcFn = createLsOriginRpcCaller(safeOrigin, options);
    const isCustomRpc =
      typeof options._callRpc === 'function' && options.allowProbeCache !== true;

    let probe1Ok = false;
    let probe2Ok = false;
    let lastProbeError = '';
    let authOrEndpointMismatchCount = 0;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const tOut = getBudgetTimeout(probeTimeoutMs);
      if (tOut < 200) break;
      try {
        await callRpcFn('GetWorkingDirectories', {}, tOut);
        if (attempt === 0) {
          probe1Ok = true;
          break;
        }
        probe2Ok = true;
      } catch (err) {
        lastProbeError = String(err?.message || 'rpc_probe_failed');
        if (isProbeAuthOrEndpointMismatchError(err)) {
          authOrEndpointMismatchCount += 1;
        }
        if (
          attempt === 0 &&
          probeDelayMs > 0 &&
          getBudgetTimeout(probeTimeoutMs) > probeDelayMs + 300
        ) {
          await new Promise((r) => setTimeout(r, probeDelayMs));
        }
      }
    }

    if (!probe1Ok && !probe2Ok) {
      if (authOrEndpointMismatchCount === 2) {
        return {
          ok: true,
          state: 'probe_unavailable',
          unresponsive: false,
          probesFailed: 2,
          error: sanitizeDiagnosticString(lastProbeError, { redactPii: true })
        };
      }
      if (options.emitAlert !== false) {
        emitVerifiedLsHealthAlert(
          options.wc || null,
          {
            kind: 'ls_rpc_unresponsive',
            matchedPattern: 'ls_rpc_2probe_timeout',
            excerpt: lastProbeError || 'Language server loopback RPC failed 2 consecutive probes',
            cascadeId: cascadeId || undefined,
            stalledMs
          },
          options
        );
      }
      return {
        ok: true,
        state: 'ls_rpc_unresponsive',
        unresponsive: true,
        probesFailed: 2,
        error: sanitizeDiagnosticString(lastProbeError, { redactPii: true })
      };
    }

    // GetWorkingDirectories succeeded -> clear any stale ls_rpc_unresponsive alert in main.
    if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
      clearActiveLsHealthAlertForRecovery({ kind: 'ls_rpc_unresponsive' });
    }

    const captureFn =
      typeof options._captureSnapshot === 'function'
        ? options._captureSnapshot
        : captureSnapshotAsync;
    let sharedSnap = null;
    let sharedSnapPromise = null;
    let sharedSnapCaptured = false;
    const getLazySnap = () => {
      if (!sharedSnapPromise) {
        sharedSnapPromise = Promise.resolve(captureFn(options))
          .catch(() => ({ childCount: 0, processes: [] }))
          .then((res) => {
            sharedSnap = res;
            sharedSnapCaptured = true;
            return res;
          });
      }
      return sharedSnapPromise;
    };
    const buildAlertOptions = () =>
      sharedSnapCaptured
        ? { ...options, preCapturedSnapshot: sharedSnap, captureSnapshot: false }
        : { ...options, captureSnapshot: false };

    let cachedFleetInProbe = null;
    const fetchFleetSummary = async (thresholdMs = fleetThresholdMs, forceFresh = false) => {
      if (cachedFleetInProbe && cachedFleetInProbe.thresholdMs === thresholdMs && !forceFresh) {
        return cachedFleetInProbe.result;
      }
      if (!isCustomRpc && !forceFresh) {
        const cached = _fleetCache.get(safeOrigin);
        if (cached && Date.now() - cached.atMs < LS_WATCHDOG_FLEET_CACHE_TTL_MS) {
          const summarized = summarizeFleetTrajectoriesForWatchdog(cached.raw, nowMs, thresholdMs);
          cachedFleetInProbe = { thresholdMs, result: summarized };
          return summarized;
        }
      }
      const tOut = getBudgetTimeout(probeTimeoutMs);
      if (tOut < 350) {
        return {
          inspected: false,
          timedOut: true,
          fleetRunningCount: 0,
          fleetStalledCascadeIds: [],
          fleetStalledCount: 0,
          fleetAsyncWaitingCascadeIds: [],
          summaries: null,
          summariesByLower: null
        };
      }
      try {
        const allRes = await callRpcFn('GetAllCascadeTrajectories', {}, tOut);
        if (!isCustomRpc && allRes && typeof allRes === 'object') {
          _fleetCache.set(safeOrigin, { atMs: Date.now(), raw: allRes });
          if (_fleetCache.size > 16) {
            const oldestKey = _fleetCache.keys().next().value;
            if (oldestKey !== undefined) _fleetCache.delete(oldestKey);
          }
        }
        const summarized = summarizeFleetTrajectoriesForWatchdog(allRes, nowMs, thresholdMs);
        cachedFleetInProbe = { thresholdMs, result: summarized };
        return summarized;
      } catch (err) {
        return {
          inspected: false,
          timedOut: isRpcTimeoutOrTransportError(err),
          error: String(err?.message || ''),
          fleetRunningCount: 0,
          fleetStalledCascadeIds: [],
          fleetStalledCount: 0,
          fleetAsyncWaitingCascadeIds: [],
          summaries: null,
          summariesByLower: null
        };
      }
    };

    const emitTrajectoryTimeoutUnresponsive = (reasonText) => {
      if (options.emitAlert !== false) {
        emitVerifiedLsHealthAlert(
          options.wc || null,
          {
            kind: 'ls_rpc_unresponsive',
            matchedPattern: 'ls_trajectory_rpc_timeout',
            excerpt:
              reasonText ||
              'Language server trajectory RPC timed out while health endpoint responded',
            cascadeId: hasValidCid ? cascadeId : undefined,
            stalledMs
          },
          { ...options, captureSnapshot: false }
        );
      }
      return {
        ok: true,
        state: 'ls_rpc_unresponsive',
        unresponsive: true,
        rpcResponsive: false,
        stalledMs,
        error: sanitizeDiagnosticString(reasonText || 'ls_trajectory_rpc_timeout', {
          redactPii: true
        })
      };
    };

    // --- Mode 0: trajectory_load (cold-load deadlock on historical conversation open) ---
    if (probeMode === 'trajectory_load') {
      if (!hasValidCid) {
        return {
          ok: true,
          state: 'healthy',
          unresponsive: false,
          rpcResponsive: true,
          stalledMs
        };
      }
      const fleet = await fetchFleetSummary(fleetThresholdMs, true);
      if (fleet.timedOut) {
        return emitTrajectoryTimeoutUnresponsive(
          fleet.error || 'GetAllCascadeTrajectories timed out during conversation load check'
        );
      }
      if (lookupFleetSummary(fleet, cascadeId)) {
        if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
          clearActiveLsHealthAlertForRecovery({ kind: 'trajectory_load_stalled', cascadeId });
        }
        return {
          ok: true,
          state: 'healthy',
          inMemory: true,
          unresponsive: false,
          rpcResponsive: true,
          cascadeId,
          stalledMs
        };
      }
      const loadProbeTimeoutMs = getBudgetTimeout(Math.min(4500, Math.max(probeTimeoutMs, 3000)));
      if (loadProbeTimeoutMs < 350) {
        return {
          ok: true,
          state: 'healthy',
          loadPending: true,
          unresponsive: false,
          rpcResponsive: true,
          cascadeId,
          stalledMs
        };
      }
      const isNotFoundErr = (err) => {
        const msg = String(err?.message || err || '');
        return /(?:^|\b)(?:not_found|trajectory not found|conversation[^\n]{0,40}not found)(?:\b|$)/i.test(
          msg
        );
      };
      const isMethodUnavailableErr = (err) => {
        const msg = String(err?.message || err || '');
        return /(?:unimplemented|404 page not found|method not found|unknown method|HTTP 404)/i.test(
          msg
        ) && !isNotFoundErr(err);
      };
      let loadTimedOut = false;
      let loadNotFound = false;
      let loadErrMsg = '';
      try {
        await callRpcFn(
          'GetConversationMetadata',
          { conversationId: cascadeId, cascadeId },
          loadProbeTimeoutMs
        );
      } catch (metaErr) {
        if (isNotFoundErr(metaErr)) {
          loadNotFound = true;
        } else if (isMethodUnavailableErr(metaErr)) {
          const fallbackTimeoutMs = getBudgetTimeout(Math.min(4500, Math.max(probeTimeoutMs, 3000)));
          if (fallbackTimeoutMs >= 350) {
            try {
              await callRpcFn(
                'GetCascadeTrajectory',
                { cascadeId, trajectoryVerbosity: 0 },
                fallbackTimeoutMs
              );
            } catch (trajErr) {
              if (isNotFoundErr(trajErr)) {
                loadNotFound = true;
              } else if (isRpcTimeoutOrTransportError(trajErr)) {
                loadTimedOut = true;
                loadErrMsg = String(trajErr?.message || 'GetCascadeTrajectory timed out');
              } else if (isProbeAuthOrEndpointMismatchError(trajErr)) {
                return {
                  ok: true,
                  state: 'probe_unavailable',
                  unresponsive: false,
                  rpcResponsive: true,
                  cascadeId,
                  stalledMs
                };
              }
            }
          }
        } else if (isRpcTimeoutOrTransportError(metaErr)) {
          loadTimedOut = true;
          loadErrMsg = String(metaErr?.message || 'GetConversationMetadata timed out');
        } else if (isProbeAuthOrEndpointMismatchError(metaErr)) {
          return {
            ok: true,
            state: 'probe_unavailable',
            unresponsive: false,
            rpcResponsive: true,
            cascadeId,
            stalledMs
          };
        }
      }
      if (loadTimedOut && stalledMs >= trajectoryLoadThresholdMs) {
        const excerpt = `Historical conversation cold-load timed out after ${Math.round(stalledMs / 1000)}s while base LS RPC responded (${loadErrMsg || 'load_timeout'})`;
        if (options.emitAlert !== false) {
          emitVerifiedLsHealthAlert(
            options.wc || null,
            {
              kind: 'trajectory_load_stalled',
              matchedPattern: 'ls_trajectory_load_timeout',
              excerpt,
              cascadeId,
              stalledMs,
              scope: 'trajectory_loader'
            },
            { ...options, captureSnapshot: false }
          );
        }
        return {
          ok: true,
          state: 'trajectory_load_stalled',
          stalled: true,
          unresponsive: false,
          rpcResponsive: true,
          cascadeId,
          stalledMs,
          scope: 'trajectory_loader',
          error: sanitizeDiagnosticString(loadErrMsg || 'ls_trajectory_load_timeout', {
            redactPii: true
          })
        };
      }
      if (!loadTimedOut && typeof clearActiveLsHealthAlertForRecovery === 'function') {
        clearActiveLsHealthAlertForRecovery({ kind: 'trajectory_load_stalled', cascadeId });
      }
      return {
        ok: true,
        state: 'healthy',
        ...(loadNotFound ? { notFound: true } : {}),
        ...(loadTimedOut ? { loadPending: true } : {}),
        unresponsive: false,
        rpcResponsive: true,
        cascadeId,
        stalledMs
      };
    }

    // --- Mode 1: start_cascade_sla ---
    if (probeMode === 'start_cascade_sla') {
      const sentAtMs = Number.isFinite(Number(payload.sentAtMs))
        ? Number(payload.sentAtMs)
        : nowMs - stalledMs;
      const reqWorkspace = normalizeWorkspacePathForMatch(payload.workspacePath || '');
      const knownSet = new Set(
        Array.isArray(payload.knownCascadeIds)
          ? payload.knownCascadeIds
              .slice(0, 512)
              .map((id) =>
                String(id || '')
                  .trim()
                  .toLowerCase()
              )
              .filter((id) => UUID_RE.test(id))
          : []
      );
      const fleet = await fetchFleetSummary(fleetThresholdMs, true);
      if (fleet.timedOut && stalledMs >= sendSlaThresholdMs) {
        return emitTrajectoryTimeoutUnresponsive(
          fleet.error || 'GetAllCascadeTrajectories timed out during new chat start'
        );
      }
      if (fleet.summaries && sentAtMs > 0) {
        for (const [cid, info] of Object.entries(fleet.summaries)) {
          if (!UUID_RE.test(cid) || !info || typeof info !== 'object') continue;
          if (knownSet.has(cid.toLowerCase())) continue;
          const hasExplicitCreatedTime = Boolean(
            info.createdTime && String(info.createdTime).trim()
          );
          const stepCountVal = Number.isFinite(Number(info.stepCount))
            ? Number(info.stepCount)
            : null;
          if (
            !hasExplicitCreatedTime &&
            knownSet.size === 0 &&
            stepCountVal !== null &&
            stepCountVal > 2
          ) {
            continue;
          }
          // Do not disarm start_cascade_sla on an empty 0-step shell row that never materialized a step.
          if (stepCountVal !== null && stepCountVal === 0) {
            continue;
          }
          const createdMs =
            Date.parse(hasExplicitCreatedTime ? info.createdTime : info.lastModifiedTime || '') ||
            0;
          if (createdMs >= sentAtMs - 5000 && createdMs <= nowMs + 60000) {
            const workspaces = extractSummaryWorkspacePaths(info);
            if (!reqWorkspace || workspaces.length === 0 || workspaces.includes(reqWorkspace)) {
              return {
                ok: true,
                state: 'progressing',
                unresponsive: false,
                rpcResponsive: true,
                matchedCascadeId: cid
              };
            }
          }
        }
      }
      if (stalledMs >= sendSlaThresholdMs) {
        const scope = fleet.fleetStalledCount >= 2 ? 'multi_session_fleet' : 'single_session';
        if (options.emitAlert !== false) {
          emitVerifiedLsHealthAlert(
            options.wc || null,
            {
              kind: 'start_confirmation_timed_out',
              matchedPattern: 'start_cascade_sla_timeout',
              excerpt: `New chat creation timed out after ${Math.round(stalledMs / 1000)}s without cascade confirmation`,
              stalledMs,
              scope,
              stalledCount: fleet.fleetStalledCount || 1,
              stalledCascadeIds: fleet.fleetStalledCascadeIds
            },
            buildAlertOptions()
          );
        }
        return {
          ok: true,
          state: 'start_confirmation_timed_out',
          unresponsive: false,
          stalled: true,
          rpcResponsive: true,
          stalledMs,
          scope,
          fleetRunningCount: fleet.fleetRunningCount,
          fleetStalledCount: fleet.fleetStalledCount,
          fleetStalledCascadeIds: fleet.fleetStalledCascadeIds
        };
      }
      return { ok: true, state: 'healthy', unresponsive: false, rpcResponsive: true, stalledMs };
    }

    // --- Mode 2: fleet_stalled ---
    if (probeMode === 'fleet_stalled') {
      const activeCidRaw =
        typeof payload.activeCascadeId === 'string' ? payload.activeCascadeId.trim() : '';
      const activeCidLower = UUID_RE.test(activeCidRaw) ? activeCidRaw.toLowerCase() : '';
      const fleet = await fetchFleetSummary(fleetThresholdMs);
      if (
        fleet.timedOut &&
        (!Array.isArray(payload.candidates) || payload.candidates.length === 0)
      ) {
        return emitTrajectoryTimeoutUnresponsive(
          fleet.error || 'GetAllCascadeTrajectories timed out during fleet check'
        );
      }
      const rawCandidates = Array.isArray(payload.candidates) ? payload.candidates.slice(0, 16) : [];
      const candidateIds = [];
      const seenCand = new Set();
      for (const item of rawCandidates) {
        const cid = typeof item === 'string' ? item.trim() : String(item?.cascadeId || '').trim();
        const cidLower = cid.toLowerCase();
        if (UUID_RE.test(cid) && !seenCand.has(cidLower)) {
          seenCand.add(cidLower);
          candidateIds.push({
            cascadeId: cid,
            lastStepCount: Number.isFinite(Number(item?.lastStepCount))
              ? Number(item.lastStepCount)
              : null,
            lastStepSignature:
              typeof item?.lastStepSignature === 'string' ? item.lastStepSignature : '',
            stalledMs: Number.isFinite(Number(item?.stalledMs))
              ? Math.max(0, Number(item.stalledMs))
              : null
          });
        }
      }
      for (const cid of fleet.fleetStalledCascadeIds) {
        const cidLower = String(cid || '')
          .trim()
          .toLowerCase();
        if (cidLower && !seenCand.has(cidLower)) {
          seenCand.add(cidLower);
          candidateIds.push({
            cascadeId: cid,
            lastStepCount: null,
            lastStepSignature: '',
            stalledMs: null
          });
        }
      }
      // Prioritize top-level user sessions ahead of Swarm/Boost subagents so 20+ workers cannot starve user chats.
      const topLevelCands = [];
      const subagentCands = [];
      for (const cand of candidateIds) {
        const hMeta = fleet.hierarchyByLower?.get(cand.cascadeId.toLowerCase());
        if (hMeta && hMeta.isSubagent) subagentCands.push(cand);
        else topLevelCands.push(cand);
      }
      const inspectList = [...topLevelCands, ...subagentCands].slice(0, 4);
      if (inspectList.length === 0) {
        return {
          ok: true,
          state: 'healthy',
          unresponsive: false,
          rpcResponsive: true,
          fleetRunningCount: fleet.fleetRunningCount,
          fleetActiveProgressCount: fleet.fleetActiveProgressCount,
          stalledCount: 0,
          healthyCascadeIds: []
        };
      }
      const verifyResults = await Promise.all(
        inspectList.map((cand) =>
          verifyCandidateState(callRpcFn, cand, {
            safeOrigin,
            nowMs,
            probeTimeoutMs,
            getBudgetTimeout,
            getLazySnap,
            fleet,
            stalledMsFallback: stalledMs,
            streamConfirmGapMs,
            isCustomRpc
          })
        )
      );
      const stalledCandidates = [];
      const healthyCascadeIds = [];
      const parkedBackgroundCascadeIds = [];
      const observedStepSignatures = Object.create(null);
      let rpcTimeoutCount = 0;
      let lastTimeoutError = '';
      let lastObservedStepType = '';
      let lastHookChildCount = 0;
      for (const vr of verifyResults) {
        if (vr.observedStepSignature && vr.cascadeId) {
          observedStepSignatures[vr.cascadeId] = vr.observedStepSignature;
        }
        if (vr.outcome === 'healthy') {
          healthyCascadeIds.push(vr.cascadeId);
          if (vr.parkedBackgroundTask === true) {
            parkedBackgroundCascadeIds.push(vr.cascadeId);
          }
          if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
            clearActiveLsHealthAlertForRecovery({ cascadeId: vr.cascadeId });
          }
        } else if (vr.outcome === 'rpc_timeout') {
          rpcTimeoutCount += 1;
          if (vr.error) lastTimeoutError = vr.error;
        } else if (vr.outcome === 'stalled') {
          if (vr.lastStepType) lastObservedStepType = vr.lastStepType;
          lastHookChildCount = Math.max(lastHookChildCount, Number(vr.hookChildCount || 0));
          stalledCandidates.push(vr);
        }
      }
      if (
        rpcTimeoutCount >= 2 ||
        (rpcTimeoutCount >= 1 && inspectList.length === 1 && fleet.timedOut)
      ) {
        return emitTrajectoryTimeoutUnresponsive(
          lastTimeoutError || `${rpcTimeoutCount} trajectory probes timed out`
        );
      }
      const getCandidateFleetThresholdMs = (item) => {
        const base = item.isGeneratingPlanner ? generatingCeilingMs : fleetThresholdMs;
        return item.isSubagent ? Math.max(base, generatingCeilingMs) : base;
      };
      const fleetAlertOptions = buildAlertOptions();
      const fleetQualified = stalledCandidates.filter(
        (item) => item.stalledMs >= getCandidateFleetThresholdMs(item)
      );
      const confirmedStalled = fleetQualified.map((item) => item.cascadeId);
      if (confirmedStalled.length >= 2) {
        const maxFleetStalledMs = fleetQualified.reduce(
          (acc, item) => Math.max(acc, item.stalledMs),
          stalledMs
        );
        if (options.emitAlert !== false) {
          emitVerifiedLsHealthAlert(
            options.wc || null,
            {
              kind: 'fleet_sessions_stalled',
              matchedPattern: 'fleet_sessions_stalled_confirmed',
              excerpt: `${confirmedStalled.length} concurrent sessions stalled with no step progress`,
              cascadeId: confirmedStalled[0],
              stalledMs: maxFleetStalledMs,
              scope: 'multi_session_fleet',
              stalledCount: confirmedStalled.length,
              stalledCascadeIds: confirmedStalled,
              lastStepType: lastObservedStepType || undefined,
              hookChildCount: lastHookChildCount
            },
            fleetAlertOptions
          );
        }
        return {
          ok: true,
          state: 'fleet_sessions_stalled',
          unresponsive: false,
          stalled: true,
          rpcResponsive: true,
          scope: 'multi_session_fleet',
          cascadeId: confirmedStalled[0],
          stalledMs: maxFleetStalledMs,
          stalledCount: confirmedStalled.length,
          stalledCascadeIds: confirmedStalled,
          healthyCascadeIds,
          parkedBackgroundCascadeIds,
          observedStepSignatures,
          lastStepType: lastObservedStepType || undefined,
          fleetRunningCount: Math.max(fleet.fleetRunningCount, confirmedStalled.length),
          fleetActiveProgressCount: fleet.fleetActiveProgressCount,
          hookChildCount: lastHookChildCount
        };
      }
      if (stalledCandidates.length >= 1) {
        const only = stalledCandidates.slice().sort((a, b) => b.stalledMs - a.stalledMs)[0];
        const isForegroundSession = Boolean(
          activeCidLower && only.cascadeId.toLowerCase() === activeCidLower
        );
        const requiredBgThresholdMs = only.isGeneratingPlanner
          ? generatingCeilingMs
          : only.isCleanModelWait
            ? modelWaitThresholdMs
            : only.isSubagent
              ? generatingCeilingMs
              : silentThresholdMs;
        const effectiveBgStalledMs = Math.max(only.stalledMs, 0);
        // Canary & Subagent Blast-Radius Gate: never pop a destructive global Hot Restart banner
        // for a single isolated background subagent or while healthy sibling sessions are actively progressing.
        if (
          !isForegroundSession &&
          effectiveBgStalledMs >= requiredBgThresholdMs &&
          (only.isSubagent || fleet.fleetActiveProgressCount > 0)
        ) {
          return {
            ok: true,
            state: 'healthy',
            backgroundWorkerDegraded: true,
            suppressedGlobalAlert: true,
            unresponsive: false,
            rpcResponsive: true,
            stalledCascadeIds: [only.cascadeId],
            healthyCascadeIds,
            parkedBackgroundCascadeIds,
            observedStepSignatures,
            fleetRunningCount: Math.max(fleet.fleetRunningCount, 1),
            fleetActiveProgressCount: fleet.fleetActiveProgressCount,
            stalledCount: 0
          };
        }
        if (effectiveBgStalledMs >= requiredBgThresholdMs) {
          const emittedKind = isForegroundSession
            ? 'silent_turn_stalled'
            : 'background_session_stalled';
          const emittedScope = isForegroundSession ? 'single_session' : 'background_session';
          if (options.emitAlert !== false) {
            emitVerifiedLsHealthAlert(
              options.wc || null,
              {
                kind: emittedKind,
                matchedPattern: isForegroundSession
                  ? 'silent_turn_stalled_no_child_no_progress'
                  : 'background_session_silent_stalled',
                excerpt: isForegroundSession
                  ? `Turn stalled for ${Math.round(effectiveBgStalledMs / 1000)}s with no step progress`
                  : `Background session stalled for ${Math.round(effectiveBgStalledMs / 1000)}s with no step progress`,
                cascadeId: only.cascadeId,
                stalledMs: effectiveBgStalledMs,
                scope: emittedScope,
                stalledCount: 1,
                stalledCascadeIds: [only.cascadeId],
                lastStepType: only.lastStepType || lastObservedStepType || undefined,
                hookChildCount: lastHookChildCount
              },
              fleetAlertOptions
            );
          }
          return {
            ok: true,
            state: emittedKind,
            unresponsive: false,
            stalled: true,
            rpcResponsive: true,
            scope: emittedScope,
            cascadeId: only.cascadeId,
            stalledMs: effectiveBgStalledMs,
            stalledCount: 1,
            stalledCascadeIds: [only.cascadeId],
            healthyCascadeIds,
            parkedBackgroundCascadeIds,
            observedStepSignatures,
            lastStepType: only.lastStepType || lastObservedStepType || undefined,
            fleetRunningCount: Math.max(fleet.fleetRunningCount, 1),
            fleetActiveProgressCount: fleet.fleetActiveProgressCount,
            hookChildCount: lastHookChildCount
          };
        }
        return {
          ok: true,
          state: 'healthy',
          cascadeId: only.cascadeId,
          ...(only.isCleanModelWait || only.isGeneratingPlanner
            ? { waitingModelTtft: true, requiredThresholdMs: requiredBgThresholdMs }
            : {}),
          unresponsive: false,
          rpcResponsive: true,
          healthyCascadeIds,
          parkedBackgroundCascadeIds,
          observedStepSignatures,
          fleetRunningCount: Math.max(fleet.fleetRunningCount, 1),
          fleetActiveProgressCount: fleet.fleetActiveProgressCount,
          stalledCount: 0
        };
      }
      if (healthyCascadeIds.length > 0 && typeof clearActiveLsHealthAlertForRecovery === 'function') {
        clearActiveLsHealthAlertForRecovery({
          kind: 'fleet_sessions_stalled',
          reason: 'fleet_recovered'
        });
      }
      return {
        ok: true,
        state: 'healthy',
        unresponsive: false,
        rpcResponsive: true,
        healthyCascadeIds,
        parkedBackgroundCascadeIds,
        observedStepSignatures,
        fleetRunningCount: fleet.fleetRunningCount,
        fleetActiveProgressCount: fleet.fleetActiveProgressCount,
        stalledCount: 0
      };
    }

    // --- Mode 3: send_sla ---
    if (probeMode === 'send_sla') {
      const rpcInFlight = payload.rpcInFlight === true;
      const stageNorm = String(payload.stage || '').toLowerCase();
      const sentAtMs = Number.isFinite(Number(payload.sentAtMs)) ? Number(payload.sentAtMs) : 0;
      const prevStepCount = Number.isFinite(Number(payload.lastStepCount))
        ? Number(payload.lastStepCount)
        : null;
      const prevStepSig =
        typeof payload.lastStepSignature === 'string' ? payload.lastStepSignature : '';
      let trajStatus = '';
      let numTotalSteps = null;
      let stepInfo = { inspected: false, timedOut: false };
      let headTimedOut = false;
      let headMissing = false;
      if (hasValidCid) {
        try {
          const head = await callRpcFn(
            'GetCascadeTrajectory',
            { cascadeId, trajectoryVerbosity: 0 },
            getBudgetTimeout(probeTimeoutMs)
          );
          trajStatus = String(head?.status || '').toUpperCase();
          if (Number.isFinite(Number(head?.numTotalSteps)))
            numTotalSteps = Number(head.numTotalSteps);
          if (
            !rpcInFlight &&
            isTrajectorySummaryWaitingOnAsyncChildren(head, { ignoreStickyBackgroundTaskCount: true })
          ) {
            return {
              ok: true,
              state: 'waiting_async_task',
              waitingAsyncTask: true,
              unresponsive: false,
              rpcResponsive: true,
              trajectoryStatus: trajStatus,
              numTotalSteps
            };
          }
        } catch (err) {
          if (isRpcTimeoutOrTransportError(err)) headTimedOut = true;
          else headMissing = true;
        }
        if (headTimedOut && stalledMs >= sendSlaThresholdMs) {
          return emitTrajectoryTimeoutUnresponsive(
            'GetCascadeTrajectory timed out during send SLA check'
          );
        }
        if (headMissing && !rpcInFlight) {
          return {
            ok: true,
            state: 'healthy',
            headUnavailable: true,
            unresponsive: false,
            rpcResponsive: true
          };
        }
        if (prevStepCount !== null && numTotalSteps !== null && numTotalSteps > prevStepCount) {
          return {
            ok: true,
            state: 'progressing',
            unresponsive: false,
            rpcResponsive: true,
            trajectoryStatus: trajStatus,
            numTotalSteps
          };
        }
        stepInfo = await inspectCascadeTailStepForWatchdog(
          callRpcFn,
          cascadeId,
          numTotalSteps ?? prevStepCount,
          getBudgetTimeout(probeTimeoutMs)
        );
        if (stepInfo.timedOut && stalledMs >= sendSlaThresholdMs) {
          return emitTrajectoryTimeoutUnresponsive(
            stepInfo.error || 'GetCascadeTrajectorySteps timed out during send SLA check'
          );
        }
        if (!rpcInFlight && stepInfo.isWaitingForUser) {
          return {
            ok: true,
            state: 'waiting_for_user',
            unresponsive: false,
            rpcResponsive: true,
            waitingForUser: true,
            trajectoryStatus: trajStatus,
            numTotalSteps,
            lastStepType: stepInfo.lastStepType
          };
        }
        if (!rpcInFlight && stepInfo.isAsyncWaitStep) {
          return {
            ok: true,
            state: 'waiting_async_task',
            waitingAsyncTask: true,
            unresponsive: false,
            rpcResponsive: true,
            trajectoryStatus: trajStatus,
            numTotalSteps,
            lastStepType: stepInfo.lastStepType
          };
        }
        if (
          prevStepSig &&
          stepInfo.latestStepSignature &&
          stepInfo.latestStepSignature !== prevStepSig
        ) {
          return {
            ok: true,
            state: 'progressing',
            unresponsive: false,
            rpcResponsive: true,
            trajectoryStatus: trajStatus,
            numTotalSteps,
            lastStepType: stepInfo.lastStepType
          };
        }
        const isTerminalCascade = Boolean(
          trajStatus && /COMPLETED|IDLE|CANCELED|CANCELLED|ERROR|FAILED/i.test(trajStatus)
        );
        // If a non-queued send already landed a new step strictly after sentAtMs (no backward grace window that overlaps prior turn), hand off to TTFT watchdog.
        if (
          !rpcInFlight &&
          !isTerminalCascade &&
          stageNorm !== 'queued' &&
          sentAtMs > 0 &&
          stepInfo.inspected &&
          stepInfo.isCleanModelWait &&
          stepInfo.lastStepUpdatedAtMs &&
          stepInfo.lastStepUpdatedAtMs >= sentAtMs
        ) {
          return {
            ok: true,
            state: 'progressing',
            unresponsive: false,
            rpcResponsive: true,
            trajectoryStatus: trajStatus,
            numTotalSteps,
            lastStepType: stepInfo.lastStepType
          };
        }
        if (!rpcInFlight && isTerminalCascade && sentAtMs > 0) {
          let settledRecent = Boolean(
            stepInfo.lastStepUpdatedAtMs && stepInfo.lastStepUpdatedAtMs >= sentAtMs
          );
          if (!settledRecent && !stepInfo.lastStepUpdatedAtMs) {
            const summaryFleet = await fetchFleetSummary(fleetThresholdMs);
            const sInfo = lookupFleetSummary(summaryFleet, cascadeId);
            const sModMs = sInfo?.lastModifiedTime
              ? Date.parse(String(sInfo.lastModifiedTime)) || 0
              : 0;
            if (sModMs >= sentAtMs) settledRecent = true;
          }
          if (settledRecent) {
            return {
              ok: true,
              state: 'healthy',
              settledOnHost: true,
              unresponsive: false,
              rpcResponsive: true,
              trajectoryStatus: trajStatus,
              numTotalSteps,
              lastStepType: stepInfo.lastStepType
            };
          }
        }
      }
      if (!rpcInFlight && hasValidCid && stepInfo.inspected && stepInfo.isCommandExecutionStep) {
        const snap = await getLazySnap();
        const childInfo = resolveEffectiveCommandChildCount(snap, stepInfo, nowMs);
        if (childInfo.effectiveCommandChildCount > 0) {
          return {
            ok: true,
            state: 'active_child_process',
            unresponsive: false,
            rpcResponsive: true,
            childCount: Number(snap?.childCount || 0),
            transientCommandChildCount: childInfo.transientCommandChildCount,
            infraChildCount: childInfo.infraChildCount,
            hookChildCount: childInfo.hookChildCount,
            trajectoryStatus: trajStatus,
            numTotalSteps,
            lastStepType: stepInfo.lastStepType || undefined
          };
        }
      }
      const fleet =
        stalledMs >= sendSlaThresholdMs ? await fetchFleetSummary(fleetThresholdMs) : null;
      const selfSummary = fleet ? lookupFleetSummary(fleet, cascadeId) : null;
      const selfLowerSend = hasValidCid ? cascadeId.toLowerCase() : '';
      if (
        !rpcInFlight &&
        isTrajectorySummaryWaitingOnAsyncChildren(selfSummary, {
          ignoreStickyBackgroundTaskCount: true
        }) &&
        (!fleet || !fleet.deadlockedParentIds?.has(selfLowerSend))
      ) {
        return {
          ok: true,
          state: 'waiting_async_task',
          waitingAsyncTask: true,
          unresponsive: false,
          rpcResponsive: true,
          trajectoryStatus: trajStatus,
          numTotalSteps,
          lastStepType: stepInfo.lastStepType || undefined
        };
      }
      const isCleanModelWaitSend = Boolean(
        !rpcInFlight &&
          hasValidCid &&
          stepInfo.inspected &&
          stepInfo.isCleanModelWait &&
          (!trajStatus || /RUNNING|EXECUTING|STREAMING|ACTIVE/i.test(trajStatus)) &&
          (!fleet || fleet.fleetStalledCount < 2)
      );
      const effectiveSendThresholdMs = isCleanModelWaitSend
        ? modelWaitThresholdMs
        : sendSlaThresholdMs;
      if (stalledMs >= sendSlaThresholdMs && stalledMs < effectiveSendThresholdMs) {
        return {
          ok: true,
          state: 'healthy',
          waitingModelTtft: true,
          requiredThresholdMs: effectiveSendThresholdMs,
          unresponsive: false,
          rpcResponsive: true,
          stalledMs,
          trajectoryStatus: trajStatus,
          numTotalSteps,
          lastStepType: stepInfo.lastStepType || undefined
        };
      }
      if (stalledMs >= effectiveSendThresholdMs) {
        const fleetInfo = fleet || (await fetchFleetSummary(fleetThresholdMs));
        const scope = fleetInfo.fleetStalledCount >= 2 ? 'multi_session_fleet' : 'single_session';
        const stageTag = stageNorm === 'queued' ? 'queued follow-up' : 'message send';
        if (options.emitAlert !== false) {
          emitVerifiedLsHealthAlert(
            options.wc || null,
            {
              kind: 'executor_input_stalled',
              matchedPattern: rpcInFlight ? 'send_rpc_sla_timeout' : 'send_queue_sla_timeout',
              excerpt: `${stageTag} stalled for ${Math.round(stalledMs / 1000)}s without executor progress`,
              cascadeId: hasValidCid ? cascadeId : undefined,
              stalledMs,
              scope,
              stalledCount: fleetInfo.fleetStalledCount || 1,
              stalledCascadeIds: fleetInfo.fleetStalledCascadeIds,
              lastStepType: stepInfo.lastStepType || undefined
            },
            buildAlertOptions()
          );
        }
        return {
          ok: true,
          state: 'executor_input_stalled',
          unresponsive: false,
          stalled: true,
          rpcResponsive: true,
          stalledMs,
          scope,
          trajectoryStatus: trajStatus,
          numTotalSteps,
          lastStepType: stepInfo.lastStepType || undefined,
          fleetRunningCount: fleetInfo.fleetRunningCount,
          fleetStalledCount: fleetInfo.fleetStalledCount,
          fleetStalledCascadeIds: fleetInfo.fleetStalledCascadeIds
        };
      }
      return {
        ok: true,
        state: 'healthy',
        unresponsive: false,
        rpcResponsive: true,
        stalledMs,
        trajectoryStatus: trajStatus,
        numTotalSteps
      };
    }

    // --- Mode 4: active single-session silent stall ---
    if (!expectedRunning || !hasValidCid) {
      return { ok: true, state: 'healthy', unresponsive: false, rpcResponsive: true };
    }

    let trajStatus = '';
    let numTotalSteps = null;
    let headOk = false;
    let headTimedOut = false;
    try {
      const head = await callRpcFn(
        'GetCascadeTrajectory',
        { cascadeId, trajectoryVerbosity: 0 },
        getBudgetTimeout(probeTimeoutMs)
      );
      headOk = true;
      trajStatus = String(head?.status || '').toUpperCase();
      if (Number.isFinite(Number(head?.numTotalSteps))) numTotalSteps = Number(head.numTotalSteps);
      if (
        isTrajectorySummaryWaitingOnAsyncChildren(head, { ignoreStickyBackgroundTaskCount: true })
      ) {
        if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
          clearActiveLsHealthAlertForRecovery({ cascadeId });
        }
        return {
          ok: true,
          state: 'waiting_async_task',
          waitingAsyncTask: true,
          unresponsive: false,
          rpcResponsive: true,
          trajectoryStatus: trajStatus,
          numTotalSteps
        };
      }
    } catch (err) {
      if (isRpcTimeoutOrTransportError(err)) headTimedOut = true;
    }

    if (!headOk) {
      if (headTimedOut && stalledMs >= silentThresholdMs) {
        return emitTrajectoryTimeoutUnresponsive(
          'GetCascadeTrajectory timed out during silent stall check'
        );
      }
      return {
        ok: true,
        state: 'healthy',
        headUnavailable: true,
        unresponsive: false,
        rpcResponsive: true
      };
    }

    const isStillRunning =
      !trajStatus ||
      trajStatus.includes('RUNNING') ||
      trajStatus.includes('EXECUTING') ||
      trajStatus.includes('STREAMING') ||
      trajStatus.includes('ACTIVE');

    if (!isStillRunning) {
      if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
        clearActiveLsHealthAlertForRecovery({ cascadeId });
      }
      return {
        ok: true,
        state: 'healthy',
        unresponsive: false,
        rpcResponsive: true,
        trajectoryStatus: trajStatus,
        numTotalSteps
      };
    }

    const prevStepCount = Number.isFinite(Number(payload.lastStepCount))
      ? Number(payload.lastStepCount)
      : null;
    if (prevStepCount !== null && numTotalSteps !== null && numTotalSteps > prevStepCount) {
      if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
        clearActiveLsHealthAlertForRecovery({ cascadeId });
      }
      return {
        ok: true,
        state: 'progressing',
        unresponsive: false,
        rpcResponsive: true,
        trajectoryStatus: trajStatus,
        numTotalSteps
      };
    }

    const stepInfo = await inspectCascadeTailStepForWatchdog(
      callRpcFn,
      cascadeId,
      numTotalSteps ?? prevStepCount,
      getBudgetTimeout(probeTimeoutMs)
    );
    if (stepInfo.timedOut && stalledMs >= silentThresholdMs) {
      return emitTrajectoryTimeoutUnresponsive(
        stepInfo.error || 'GetCascadeTrajectorySteps timed out during silent stall check'
      );
    }
    if (stepInfo.isWaitingForUser) {
      if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
        clearActiveLsHealthAlertForRecovery({ cascadeId });
      }
      return {
        ok: true,
        state: 'waiting_for_user',
        unresponsive: false,
        rpcResponsive: true,
        waitingForUser: true,
        trajectoryStatus: trajStatus,
        numTotalSteps,
        lastStepType: stepInfo.lastStepType
      };
    }
    if (stepInfo.isAsyncWaitStep) {
      if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
        clearActiveLsHealthAlertForRecovery({ cascadeId });
      }
      return {
        ok: true,
        state: 'waiting_async_task',
        waitingAsyncTask: true,
        unresponsive: false,
        rpcResponsive: true,
        trajectoryStatus: trajStatus,
        numTotalSteps,
        lastStepType: stepInfo.lastStepType
      };
    }
    const prevStepSig =
      typeof payload.lastStepSignature === 'string' ? payload.lastStepSignature : '';
    const observedStepSignature = stepInfo.latestStepSignature || '';
    if (prevStepSig && observedStepSignature && observedStepSignature !== prevStepSig) {
      if (stepInfo.isGeneratingPlanner) {
        checkOrUpdateGeneratingStreamBaseline(
          safeOrigin,
          cascadeId.toLowerCase(),
          stepInfo,
          { lastStepSignature: prevStepSig },
          nowMs,
          streamConfirmGapMs
        );
      } else {
        _stepBaselineByCascade.delete(`${safeOrigin}|${cascadeId.toLowerCase()}`);
      }
      if (typeof clearActiveLsHealthAlertForRecovery === 'function') {
        clearActiveLsHealthAlertForRecovery({ cascadeId });
      }
      return {
        ok: true,
        state: 'progressing',
        unresponsive: false,
        rpcResponsive: true,
        trajectoryStatus: trajStatus,
        numTotalSteps,
        observedStepSignature,
        lastStepType: stepInfo.lastStepType
      };
    }

    if (stepInfo.isGeneratingPlanner) {
      const baseRes = checkOrUpdateGeneratingStreamBaseline(
        safeOrigin,
        cascadeId.toLowerCase(),
        stepInfo,
        { lastStepSignature: prevStepSig },
        nowMs,
        streamConfirmGapMs
      );
      if (baseRes.state === 'progressing' || baseRes.state === 'observing_stream') {
        if (baseRes.state === 'progressing' && typeof clearActiveLsHealthAlertForRecovery === 'function') {
          clearActiveLsHealthAlertForRecovery({ cascadeId });
        }
        return {
          ok: true,
          state: baseRes.state === 'progressing' ? 'progressing' : 'healthy',
          observingStream: baseRes.state === 'observing_stream',
          waitingModelTtft: true,
          requiredThresholdMs: Math.max(modelWaitThresholdMs, generatingCeilingMs),
          unresponsive: false,
          rpcResponsive: true,
          trajectoryStatus: trajStatus,
          numTotalSteps,
          observedStepSignature: baseRes.observedStepSignature,
          lastStepType: stepInfo.lastStepType
        };
      }
    }

    let childCount = 0;
    let childInfo = {
      effectiveCommandChildCount: 0,
      transientCommandChildCount: 0,
      infraChildCount: 0,
      hookChildCount: 0
    };
    // Strictly lazy: only capture OS process tree when confirmed as a command step (or when RPC cleanly returned empty steps).
    if (
      !stepInfo.timedOut &&
      !stepInfo.error &&
      (!stepInfo.inspected || stepInfo.isCommandExecutionStep)
    ) {
      const snap = await getLazySnap();
      childCount = Number(snap?.childCount || 0);
      childInfo = resolveEffectiveCommandChildCount(snap, stepInfo, nowMs);
    }
    if (childInfo.effectiveCommandChildCount > 0) {
      return {
        ok: true,
        state: 'active_child_process',
        unresponsive: false,
        rpcResponsive: true,
        childCount,
        transientCommandChildCount: childInfo.transientCommandChildCount,
        infraChildCount: childInfo.infraChildCount,
        hookChildCount: childInfo.hookChildCount,
        trajectoryStatus: trajStatus,
        numTotalSteps,
        lastStepType: stepInfo.lastStepType || undefined
      };
    }

    if (stalledMs >= silentThresholdMs) {
      const fleet = await fetchFleetSummary(fleetThresholdMs);
      const selfLower = cascadeId.toLowerCase();
      const selfSummary = lookupFleetSummary(fleet, cascadeId);
      const selfMeta =
        fleet.hierarchyByLower?.get(selfLower) ||
        extractTrajectoryHierarchyMeta(selfSummary, selfLower);
      const isSelfAsyncExempt = Boolean(
        Array.isArray(fleet.fleetAsyncWaitingCascadeIds) &&
          fleet.fleetAsyncWaitingCascadeIds.some((id) => String(id || '').toLowerCase() === selfLower)
      );
      if (
        isSelfAsyncExempt ||
        (selfMeta.hasRunningSubagents && !fleet.deadlockedParentIds?.has(selfLower))
      ) {
        return {
          ok: true,
          state: 'waiting_async_task',
          waitingAsyncTask: true,
          unresponsive: false,
          rpcResponsive: true,
          trajectoryStatus: trajStatus,
          numTotalSteps,
          observedStepSignature,
          lastStepType: stepInfo.lastStepType || undefined
        };
      }
      if (selfMeta.backgroundTaskCount > 0 && stepInfo.inspected && stepInfo.isTerminalPlannerDone) {
        return {
          ok: true,
          state: 'waiting_background_task',
          parkedBackgroundTask: true,
          unresponsive: false,
          rpcResponsive: true,
          trajectoryStatus: trajStatus,
          numTotalSteps,
          observedStepSignature,
          lastStepType: stepInfo.lastStepType || undefined
        };
      }
      const confirmedOtherStalled = [];
      let otherTimeoutCount = 0;
      if (fleet.fleetStalledCount >= 2) {
        const otherCandidates = [];
        const seenOther = new Set([selfLower]);
        for (const fCid of fleet.fleetStalledCascadeIds) {
          const k = String(fCid || '')
            .trim()
            .toLowerCase();
          if (k && !seenOther.has(k)) {
            seenOther.add(k);
            otherCandidates.push({
              cascadeId: fCid,
              lastStepCount: null,
              lastStepSignature: '',
              stalledMs: null
            });
            if (otherCandidates.length >= 2) break;
          }
        }
        const otherResults = await Promise.all(
          otherCandidates.map((cand) =>
            verifyCandidateState(callRpcFn, cand, {
              safeOrigin,
              nowMs,
              probeTimeoutMs,
              getBudgetTimeout,
              getLazySnap,
              fleet,
              stalledMsFallback: stalledMs,
              streamConfirmGapMs,
              isCustomRpc
            })
          )
        );
        for (const vr of otherResults) {
          if (vr.outcome === 'stalled') {
            const sibReqMs = vr.isGeneratingPlanner
              ? generatingCeilingMs
              : vr.isSubagent
                ? generatingCeilingMs
                : fleetThresholdMs;
            if (vr.stalledMs >= sibReqMs) {
              confirmedOtherStalled.push(vr.cascadeId);
            }
          } else if (vr.outcome === 'rpc_timeout') {
            otherTimeoutCount += 1;
          }
        }
      }
      if (otherTimeoutCount >= 2) {
        return emitTrajectoryTimeoutUnresponsive('Multiple sibling trajectory probes timed out');
      }
      const isFleetScope = confirmedOtherStalled.length >= 1;
      const requiredStallThresholdMs = stepInfo.isGeneratingPlanner
        ? generatingCeilingMs
        : !isFleetScope && stepInfo.isCleanModelWait
          ? modelWaitThresholdMs
          : silentThresholdMs;
      if (stalledMs < requiredStallThresholdMs) {
        return {
          ok: true,
          state: 'healthy',
          waitingModelTtft: true,
          requiredThresholdMs: requiredStallThresholdMs,
          unresponsive: false,
          rpcResponsive: true,
          childCount,
          transientCommandChildCount: childInfo.transientCommandChildCount,
          infraChildCount: childInfo.infraChildCount,
          hookChildCount: childInfo.hookChildCount,
          stalledMs,
          trajectoryStatus: trajStatus,
          numTotalSteps,
          observedStepSignature,
          lastStepType: stepInfo.lastStepType || undefined
        };
      }
      const stalledByLower = new Map();
      stalledByLower.set(selfLower, cascadeId);
      for (const fCid of confirmedOtherStalled) {
        const k = String(fCid || '')
          .trim()
          .toLowerCase();
        if (k && !stalledByLower.has(k)) stalledByLower.set(k, fCid);
      }
      const stalledCascadeIds = Array.from(stalledByLower.values());
      const scope = isFleetScope ? 'multi_session_fleet' : 'single_session';
      const stalledCount = scope === 'multi_session_fleet' ? stalledCascadeIds.length : 1;
      const excerptDetail =
        childInfo.hookChildCount > 0
          ? `Turn stalled for ${Math.round(stalledMs / 1000)}s (${childInfo.hookChildCount} hook proc(s), 0 active commands)`
          : `Turn stalled for ${Math.round(stalledMs / 1000)}s with 0 active command processes (${childInfo.infraChildCount} infra ignored)`;
      if (options.emitAlert !== false) {
        const emittedKind =
          scope === 'multi_session_fleet' && stalledCount >= 2
            ? 'fleet_sessions_stalled'
            : 'silent_turn_stalled';
        emitVerifiedLsHealthAlert(
          options.wc || null,
          {
            kind: emittedKind,
            matchedPattern:
              scope === 'multi_session_fleet'
                ? 'silent_turn_stalled_multi_session_fleet'
                : 'silent_turn_stalled_no_child_no_progress',
            excerpt: excerptDetail,
            cascadeId,
            stalledMs,
            scope,
            stalledCount,
            stalledCascadeIds,
            lastStepType: stepInfo.lastStepType || undefined,
            hookChildCount: childInfo.hookChildCount
          },
          buildAlertOptions()
        );
      }
      return {
        ok: true,
        state: 'silent_turn_stalled',
        waitingModelTtft: false,
        unresponsive: false,
        stalled: true,
        rpcResponsive: true,
        childCount,
        transientCommandChildCount: childInfo.transientCommandChildCount,
        infraChildCount: childInfo.infraChildCount,
        hookChildCount: childInfo.hookChildCount,
        stalledMs,
        scope,
        stalledCount,
        stalledCascadeIds,
        fleetRunningCount: fleet.fleetRunningCount,
        fleetStalledCount: fleet.fleetStalledCount,
        trajectoryStatus: trajStatus,
        numTotalSteps,
        lastStepType: stepInfo.lastStepType || undefined
      };
    }

    return {
      ok: true,
      state: 'healthy',
      unresponsive: false,
      rpcResponsive: true,
      childCount,
      transientCommandChildCount: childInfo.transientCommandChildCount,
      infraChildCount: childInfo.infraChildCount,
      hookChildCount: childInfo.hookChildCount,
      stalledMs,
      trajectoryStatus: trajStatus,
      numTotalSteps,
      observedStepSignature,
      lastStepType: stepInfo.lastStepType || undefined
    };
  }

  async function checkLanguageServerHealthAndSilentHang(origin, payload = {}, options = {}) {
    const safeOrigin = normalizeLoopbackOrigin(origin);
    if (!safeOrigin) {
      return { ok: false, state: 'invalid_origin', unresponsive: false };
    }
    const bypassCoalesce =
      options.bypassProbeCache === true ||
      ((typeof options._callRpc === 'function' || typeof options._captureSnapshot === 'function') &&
        options.allowProbeCache !== true);
    if (bypassCoalesce) {
      return runCheckInternal(safeOrigin, payload, options);
    }
    const modeKey = String(payload?.probeMode || 'active').toLowerCase();
    let scopeKey = '';
    if (modeKey === 'fleet_stalled') {
      const rawCands = Array.isArray(payload?.candidates) ? payload.candidates.slice(0, 4) : [];
      scopeKey = rawCands
        .map((c) => (typeof c === 'string' ? c.trim() : String(c?.cascadeId || '').trim()).toLowerCase())
        .filter((id) => UUID_RE.test(id))
        .sort()
        .join(',');
    } else {
      const rawCid = String(payload?.cascadeId || '').trim();
      scopeKey = UUID_RE.test(rawCid) ? rawCid.toLowerCase() : '';
    }
    const sfKey = `${safeOrigin}|${modeKey}|${scopeKey}`;
    const cached = _probeResultCache.get(sfKey);
    if (cached && Date.now() - cached.atMs < LS_WATCHDOG_PROBE_CACHE_TTL_MS) {
      return cached.value;
    }
    const inflight = _probeSingleFlight.get(sfKey);
    if (inflight) {
      return inflight;
    }
    const p = runCheckInternal(safeOrigin, payload, options)
      .then((res) => {
        if (res && res.ok !== false) {
          _probeResultCache.set(sfKey, { atMs: Date.now(), value: res });
          if (_probeResultCache.size > 32) {
            const oldest = _probeResultCache.keys().next().value;
            if (oldest !== undefined) _probeResultCache.delete(oldest);
          }
        }
        return res;
      })
      .finally(() => {
        if (_probeSingleFlight.get(sfKey) === p) {
          _probeSingleFlight.delete(sfKey);
        }
      });
    _probeSingleFlight.set(sfKey, p);
    return p;
  }

  return { checkLanguageServerHealthAndSilentHang };
}

module.exports = {
  LS_WATCHDOG_SNAPSHOT_TIMEOUT_MS,
  LS_WATCHDOG_MAX_SNAPSHOT_PROCS,
  LS_WATCHDOG_SILENT_STALL_DEFAULT_MS,
  LS_WATCHDOG_MODEL_WAIT_DEFAULT_MS,
  LS_WATCHDOG_GENERATING_CEILING_DEFAULT_MS,
  LS_WATCHDOG_FLEET_STALL_DEFAULT_MS,
  LS_WATCHDOG_SEND_SLA_DEFAULT_MS,
  LS_WATCHDOG_TRAJECTORY_LOAD_DEFAULT_MS,
  LS_WATCHDOG_PROBE_BUDGET_DEFAULT_MS,
  resetWatchdogProbeCachesForTest,
  isWatchdogAsyncWaitToolName,
  matchLanguageServerFreezeConsoleMessage,
  parsePosixEtimeToSec,
  classifyLanguageServerChildProcess,
  classifyLanguageServerProcessTree,
  captureLanguageServerProcessTreeSnapshotAsync,
  classifyCascadeStepForWatchdog,
  inspectCascadeTailStepForWatchdog,
  extractTrajectoryHierarchyMeta,
  isTrajectorySummaryWaitingOnAsyncChildren,
  summarizeFleetTrajectoriesForWatchdog,
  resolveEffectiveCommandChildCount,
  createWatchdogProbeRunner
};
