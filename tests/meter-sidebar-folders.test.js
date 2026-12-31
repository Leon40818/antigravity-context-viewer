'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const foldersBackend = require('../lib/meter-sidebar-folders');
const foldersUi = require('../src/renderer/sidebar-folders');

function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-sidebar-folders-test-'));
  const stateDir = path.join(root, 'state');
  const projectsDir = path.join(root, 'projects');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(projectsDir, { recursive: true });
  const env = { ...process.env, AG_METER_TEST_MODE: '1' };
  const cleanup = () => {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {}
  };
  return { root, stateDir, projectsDir, env, cleanup };
}

test('listVisibleProjectsFromDisk filters sidecar projects, handles BOM/corrupt JSON, separates display vs rehome eligibility', () => {
  const tmp = makeTempEnv();
  try {
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'proj-english.json'),
      '\uFEFF' + JSON.stringify({ id: 'proj-eng-1', name: '  英语学习  ', projectResources: {} }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'proj-local.json'),
      JSON.stringify({
        id: 'proj-local-1',
        name: 'My Repo',
        projectResources: { resources: [{ folderUri: 'file:///C:/repo' }] }
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'default-cli-project.json'),
      JSON.stringify({ id: 'default-cli-project', name: 'CLI Project', projectResources: {} }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'sidecar-swarm.json'),
      JSON.stringify({ id: 'sidecar-1', name: '66', sidecar: { sidecarId: 'swarm/swarm_board' } }),
      'utf8'
    );
    fs.writeFileSync(path.join(tmp.projectsDir, 'corrupt.json'), '{ not valid json', 'utf8');

    const res = foldersBackend.listVisibleProjectsFromDisk({ projectsConfigDir: tmp.projectsDir });
    assert.equal(res.ok, true);
    const ids = res.projects.map((p) => p.id);
    assert.equal(
      ids.includes('sidecar-1'),
      false,
      'sidecar project must be filtered by sidecarId, not name'
    );
    assert.equal(ids.includes('proj-eng-1'), true);
    assert.equal(ids.includes('proj-local-1'), true);
    assert.equal(ids.includes('default-cli-project'), true);
    assert.equal(ids.includes('outside-of-project'), true);

    const eng = res.projects.find((p) => p.id === 'proj-eng-1');
    assert.equal(eng.name, '英语学习');
    assert.equal(eng.hasLocalFolders, false);
    assert.equal(eng.rehomeEligible, true);

    const local = res.projects.find((p) => p.id === 'proj-local-1');
    assert.equal(local.hasLocalFolders, true);
    assert.equal(local.rehomeEligible, true);

    const cli = res.projects.find((p) => p.id === 'default-cli-project');
    assert.equal(cli.isCliProject, true);
    assert.equal(cli.displayEligible, true);
    assert.equal(cli.rehomeEligible, false);
  } finally {
    tmp.cleanup();
  }
});

test('dispatchSidebarFoldersAction shares layout across accounts by default, enforces per-account isolation when toggled off, guards switches, and refuses corrupt overwrite', async () => {
  const tmp = makeTempEnv();
  try {
    const optsA = {
      stateDir: tmp.stateDir,
      projectsConfigDir: tmp.projectsDir,
      env: tmp.env,
      profileKey: 'desktop',
      backendAccountScopeKey: 'acct-a'
    };
    const optsB = {
      stateDir: tmp.stateDir,
      projectsConfigDir: tmp.projectsDir,
      env: tmp.env,
      profileKey: 'desktop',
      backendAccountScopeKey: 'acct-b'
    };

    const createdA = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'upsert_custom_folder', name: 'Exam Prep', color: 'green' },
      optsA
    );
    assert.equal(createdA.ok, true);
    assert.equal(createdA.state.shareAcrossAccounts, true);
    assert.equal(createdA.state.customFolders.length, 1);
    const fldId = createdA.folder.id;

    const assignA = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'assign_session',
        cascadeId: '11111111-2222-3333-4444-555555555555',
        folderId: fldId
      },
      optsA
    );
    assert.equal(assignA.ok, true);
    assert.equal(assignA.state.hideFiledFromNativeList, false);
    assert.equal(assignA.state.showUnassignedFolder, false);

    const toggleHideOn = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', hideFiledFromNativeList: true, togglePinId: fldId },
      optsA
    );
    assert.equal(toggleHideOn.ok, true);
    assert.equal(toggleHideOn.state.hideFiledFromNativeList, true);
    assert.equal(toggleHideOn.state.hideFiledUserConfigured, true);
    assert.deepEqual(toggleHideOn.state.pinnedFolderIds, [fldId]);

    const toggleHideOff = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', hideFiledFromNativeList: false },
      optsA
    );
    assert.equal(toggleHideOff.ok, true);
    assert.equal(toggleHideOff.state.hideFiledFromNativeList, false);

    const loadBShared = await foldersBackend.dispatchSidebarFoldersAction({ action: 'load' }, optsB);
    assert.equal(loadBShared.ok, true);
    assert.equal(loadBShared.state.shareAcrossAccounts, true);
    assert.equal(loadBShared.state.customFolders.length, 1, 'account B shares custom folders by default');
    assert.deepEqual(loadBShared.state.pinnedFolderIds, [fldId]);
    assert.equal(
      loadBShared.state.sessionFolderOverrides['11111111-2222-3333-4444-555555555555'],
      fldId
    );

    const switchBlockedShared = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', sectionCollapsed: true },
      { ...optsA, switchInProgress: true }
    );
    assert.equal(switchBlockedShared.ok, false);
    assert.equal(switchBlockedShared.code, 'ERR_ACCOUNT_SWITCH_IN_PROGRESS');

    const disableShare = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', shareAcrossAccounts: false },
      optsA
    );
    assert.equal(disableShare.ok, true);
    assert.equal(disableShare.state.shareAcrossAccounts, false);
    assert.equal(disableShare.state.customFolders.length, 1);

    const loadBIsolated = await foldersBackend.dispatchSidebarFoldersAction({ action: 'load' }, optsB);
    assert.equal(loadBIsolated.ok, true);
    assert.equal(loadBIsolated.state.shareAcrossAccounts, false);
    assert.equal(
      loadBIsolated.state.customFolders.length,
      0,
      'account B must not see account A folders when shareAcrossAccounts is false'
    );

    const switchBlockedIsolated = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', sectionCollapsed: true },
      { ...optsA, switchInProgress: true }
    );
    assert.equal(switchBlockedIsolated.ok, false);
    assert.equal(switchBlockedIsolated.code, 'ERR_ACCOUNT_SWITCH_IN_PROGRESS');

    const mismatch = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', accountScopeKey: 'acct-b', sectionCollapsed: true },
      optsA
    );
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.code, 'ERR_ACCOUNT_SCOPE_MISMATCH');

    const remap = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'remap_session',
        oldSessionId: '11111111-2222-3333-4444-555555555555',
        newSessionId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
      },
      optsA
    );
    assert.equal(remap.ok, true);
    assert.equal(remap.remapped, true);
    assert.equal(remap.state.sessionFolderOverrides['aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'], fldId);
    assert.equal(
      remap.state.sessionFolderOverrides['11111111-2222-3333-4444-555555555555'],
      undefined
    );

    const del = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'delete_custom_folder', id: fldId },
      optsA
    );
    assert.equal(del.ok, true);
    assert.equal(del.state.customFolders.length, 0);
    assert.deepEqual(del.state.sessionFolderOverrides, {});

    const storePath = foldersBackend.resolveFoldersFilePath(optsA);
    fs.writeFileSync(storePath, '{corrupt', 'utf8');
    const writeOnCorrupt = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', sectionCollapsed: true },
      optsA
    );
    assert.equal(writeOnCorrupt.ok, false);
    assert.equal(writeOnCorrupt.code, 'ERR_FOLDERS_CORRUPT_FILE');
    assert.equal(
      fs.readFileSync(storePath, 'utf8'),
      '{corrupt',
      'corrupt store must never be overwritten'
    );
  } finally {
    tmp.cleanup();
  }
});

test('dispatchSidebarFoldersAction strips untrusted request fields and separates create vs assign results', async () => {
  const tmp = makeTempEnv();
  try {
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'p1.json'),
      JSON.stringify({ id: 'proj-eng', name: '英语学习', projectResources: {} }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'sc.json'),
      JSON.stringify({
        id: 'sidecar-x',
        name: 'Internal',
        sidecar: { sidecarId: 'context-viewer/panel' }
      }),
      'utf8'
    );

    const stripped = foldersBackend.stripUntrustedFolderRequestFields({
      action: 'create_conversation',
      projectId: 'proj-eng',
      projectsConfigDir: '/evil',
      stateDir: '/evil',
      lsAddress: '127.0.0.1:9999',
      csrfToken: 'secret',
      prompt: 'hacked',
      model: 'expensive'
    });
    assert.equal(stripped.projectsConfigDir, undefined);
    assert.equal(stripped.stateDir, undefined);
    assert.equal(stripped.lsAddress, undefined);
    assert.equal(stripped.csrfToken, undefined);
    assert.equal(stripped.prompt, undefined);
    assert.equal(stripped.model, undefined);

    const sidecarReject = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'create_conversation', projectId: 'sidecar-x' },
      {
        stateDir: tmp.stateDir,
        projectsConfigDir: tmp.projectsDir,
        env: tmp.env,
        lsApi: { call: async () => ({ cascadeId: 'never' }) }
      }
    );
    assert.equal(sidecarReject.ok, false);
    assert.equal(sidecarReject.code, 'ERR_PROJECT_NOT_FOUND');

    const createdFld = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'upsert_custom_folder', name: 'Listening', parentProjectId: 'proj-eng' },
      { stateDir: tmp.stateDir, projectsConfigDir: tmp.projectsDir, env: tmp.env }
    );
    assert.equal(createdFld.ok, true);

    const calls = [];
    const lsApi = {
      async call(method, body) {
        calls.push({ method, body });
        return { cascadeId: '99999999-8888-7777-6666-555555555555' };
      }
    };
    const createOk = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'create_conversation',
        projectId: 'proj-eng',
        folderId: createdFld.folder.id,
        prompt: 'ignored',
        model: 'ignored'
      },
      {
        stateDir: tmp.stateDir,
        projectsConfigDir: tmp.projectsDir,
        env: tmp.env,
        clientRequest: true,
        lsApi
      }
    );
    assert.equal(createOk.ok, true);
    assert.equal(createOk.conversationId, '99999999-8888-7777-6666-555555555555');
    assert.equal(createOk.projectId, 'proj-eng');
    assert.equal(createOk.assigned, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, 'StartCascade');
    assert.equal(calls[0].body.projectEnvConfig.projectId, 'proj-eng');
    assert.equal(calls[0].body.prompt, undefined);
    assert.equal(calls[0].body.model, undefined);
  } finally {
    tmp.cleanup();
  }
});

test('groupConversationsForFolders supports Redux projectId variants, hides archived/subagents, and nests custom folders', () => {
  const grouped = foldersUi.groupConversationsForFolders({
    projects: [
      {
        id: 'proj-eng',
        name: '英语学习',
        isOutsideOfProject: false,
        isCliProject: false,
        hasLocalFolders: false,
        rehomeEligible: true
      },
      {
        id: 'default-cli-project',
        name: 'CLI Project',
        isOutsideOfProject: false,
        isCliProject: true,
        hasLocalFolders: false,
        rehomeEligible: false
      }
    ],
    folderState: {
      pinnedFolderIds: ['proj-eng'],
      customFolders: [
        { id: 'fld_abc123', name: 'YouTube 精读', parentProjectId: 'proj-eng', color: 'green' },
        { id: 'fld_top456', name: '随手整理', parentProjectId: '', color: 'blue' }
      ],
      sessionFolderOverrides: {
        c2: 'fld_abc123',
        c4: 'fld_top456'
      }
    },
    summaries: {
      c1: {
        trajectoryMetadata: { projectId: 'proj-eng' },
        annotations: { title: 'Daily Reading' },
        lastModifiedTime: { seconds: 3000 }
      },
      c2: {
        project_id: 'proj-eng',
        annotations: { title: 'TED Shadowing' },
        lastModifiedTime: 2000
      },
      c3: { annotations: { projectId: 'proj-eng', title: 'Grammar' }, lastModifiedTime: 1000 },
      c4: {
        projectId: 'outside-of-project',
        annotations: { title: 'Temp note' },
        lastModifiedTime: 4000
      },
      c5: {
        projectId: 'proj-eng',
        annotations: { title: 'Archived', archived: true },
        lastModifiedTime: 5000
      },
      c6: {
        projectId: 'proj-eng',
        parentConversationId: 'c1',
        annotations: { title: 'Child agent' },
        lastModifiedTime: 6000
      },
      c7: {
        projectId: 'outside-of-project',
        annotations: { title: 'Quarantined' },
        lastModifiedTime: 7000
      }
    },
    quarantinedIds: new Set(['c7'])
  });

  assert.equal(grouped.totalSessions, 4);
  assert.equal(grouped.filedSessionIds.has('c1'), true);
  assert.equal(grouped.filedSessionIds.has('c2'), true);
  assert.equal(grouped.filedSessionIds.has('c4'), true);
  assert.equal(grouped.topVirtualFolders.length, 1);
  assert.equal(grouped.topVirtualFolders[0].items.map((x) => x.id).join(','), 'c4');

  const eng = grouped.projectFolders[0];
  assert.equal(eng.id, 'proj-eng');
  assert.equal(eng.pinned, true);
  assert.equal(eng.directItems.map((x) => x.id).join(','), 'c1,c3');
  assert.equal(eng.subfolders.length, 1);
  assert.equal(eng.subfolders[0].items.map((x) => x.id).join(','), 'c2');
  assert.equal(eng.totalCount, 3);
});

test('assign_session accepts direct real project id and rejects sidecar project id', async () => {
  const tmp = makeTempEnv();
  try {
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'p-eng.json'),
      JSON.stringify({ id: 'proj-eng', name: '英语学习', projectResources: {} }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'p-sidecar.json'),
      JSON.stringify({
        id: 'proj-sc',
        name: 'Internal',
        sidecar: { sidecarId: 'swarm/swarm_board' }
      }),
      'utf8'
    );
    const opts = {
      stateDir: tmp.stateDir,
      projectsConfigDir: tmp.projectsDir,
      env: tmp.env,
      profileKey: 'desktop',
      backendAccountScopeKey: 'u1'
    };
    const okRes = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'assign_session',
        cascadeId: '22222222-3333-4444-5555-666666666666',
        folderId: 'proj-eng'
      },
      opts
    );
    assert.equal(okRes.ok, true);
    assert.equal(
      okRes.state.sessionFolderOverrides['22222222-3333-4444-5555-666666666666'],
      'proj-eng'
    );

    const badRes = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'assign_session',
        cascadeId: '22222222-3333-4444-5555-666666666666',
        folderId: 'proj-sc'
      },
      opts
    );
    assert.equal(badRes.ok, false);
    assert.equal(badRes.code, 'ERR_PROJECT_NOT_FOUND');
  } finally {
    tmp.cleanup();
  }
});

test('resolveNativeRowSessionId extracts cascade id from attribute, host extractor, or link href', () => {
  assert.equal(
    foldersUi.resolveNativeRowSessionId({
      getAttribute: (k) => (k === 'data-cascade-id' ? 'abc-1234' : '')
    }),
    'abc-1234'
  );
  assert.equal(
    foldersUi.resolveNativeRowSessionId(
      { getAttribute: () => '', querySelector: () => null },
      () => 'from-host-5678'
    ),
    'from-host-5678'
  );
  assert.equal(
    foldersUi.resolveNativeRowSessionId({
      getAttribute: () => '',
      querySelector: () => ({ getAttribute: () => '/c/f2cb6ee1-b257-4afc-aa2b-6d628f11d2cf?tab=1' })
    }),
    'f2cb6ee1-b257-4afc-aa2b-6d628f11d2cf'
  );
  assert.equal(
    foldersUi.resolveNativeRowSessionId({ getAttribute: () => '', querySelector: () => null }),
    ''
  );
});

test('resolvePointerDropIntent covers Area 1->2, Area 2->2, Area 2->1 unassign, blocked CLI, and noop', () => {
  const fromNative = { origin: 'native', sessionId: 's1', currentFolderId: '', hasOverride: false };
  const fromFolderOverride = {
    origin: 'folder',
    sessionId: 's2',
    currentFolderId: 'p1',
    hasOverride: true
  };
  const fromFolderNativeProj = {
    origin: 'folder',
    sessionId: 's3',
    currentFolderId: 'p1',
    hasOverride: false
  };

  assert.deepEqual(
    foldersUi.resolvePointerDropIntent({
      source: fromNative,
      target: { kind: 'folder', id: 'p1', name: '英语学习', blocked: false }
    }),
    { type: 'assign', targetId: 'p1', targetName: '英语学习' }
  );
  assert.deepEqual(
    foldersUi.resolvePointerDropIntent({
      source: fromNative,
      target: { kind: 'folder', id: 'default-cli-project', name: 'CLI', blocked: true }
    }),
    { type: 'blocked', targetId: 'default-cli-project', targetName: 'CLI' }
  );
  assert.deepEqual(
    foldersUi.resolvePointerDropIntent({
      source: fromFolderOverride,
      target: { kind: 'folder', id: 'p1', name: '英语学习', blocked: false }
    }),
    { type: 'noop', targetId: 'p1', targetName: '英语学习' }
  );
  assert.deepEqual(
    foldersUi.resolvePointerDropIntent({
      source: fromFolderOverride,
      target: { kind: 'folder', id: 'fld_1', name: '精读', blocked: false }
    }),
    { type: 'assign', targetId: 'fld_1', targetName: '精读' }
  );
  assert.deepEqual(
    foldersUi.resolvePointerDropIntent({
      source: fromFolderOverride,
      target: { kind: 'native-list', section: 'idle' }
    }),
    { type: 'unassign', targetSection: 'idle', isNativeProject: false }
  );
  assert.deepEqual(
    foldersUi.resolvePointerDropIntent({
      source: fromFolderNativeProj,
      target: { kind: 'native-list', section: 'idle' }
    }),
    { type: 'unassign', targetSection: 'idle', isNativeProject: true }
  );
  assert.deepEqual(
    foldersUi.resolvePointerDropIntent({ source: fromNative, target: { kind: 'native-list' } }),
    { type: 'noop' }
  );
});

test('shouldIgnoreRenameKey guards IME composition and post-compositionend window', () => {
  assert.equal(foldersUi.shouldIgnoreRenameKey({ isComposing: true }, {}, 1000), true);
  assert.equal(foldersUi.shouldIgnoreRenameKey({ keyCode: 229 }, {}, 1000), true);
  assert.equal(foldersUi.shouldIgnoreRenameKey({}, { isComposing: true }, 1000), true);
  assert.equal(
    foldersUi.shouldIgnoreRenameKey({}, { isComposing: false, lastCompositionEndAt: 970 }, 1000),
    true
  );
  assert.equal(
    foldersUi.shouldIgnoreRenameKey({}, { isComposing: false, lastCompositionEndAt: 900 }, 1000),
    false
  );
});

test('buildConversationMenuItems exposes full native actions and SIDEBAR_FOLDERS_I18N has 3-locale key & placeholder parity', () => {
  const items = foldersUi.buildConversationMenuItems(
    { id: 's1', title: 'Chat A', pinned: false, projectId: 'p1', overrideTargetId: 'p1' },
    {
      copy: foldersUi.SIDEBAR_FOLDERS_I18N['zh-CN'],
      projects: [
        { id: 'p1', name: '英语学习', isOutsideOfProject: false, rehomeEligible: true },
        { id: 'p2', name: '科研', isOutsideOfProject: false, rehomeEligible: true },
        { id: 'default-cli-project', name: 'CLI', isOutsideOfProject: false, rehomeEligible: false }
      ],
      customFolders: [{ id: 'fld_1', name: '精读' }],
      hasOverride: true,
      canRehome: true
    }
  );
  const ids = items.filter((i) => i.id).map((i) => i.id);
  for (const req of [
    'rename',
    'pin-conv',
    'copy-name',
    'split-right',
    'split-down',
    'assign',
    'unassign',
    'rehome',
    'archive',
    'delete'
  ]) {
    assert.equal(ids.includes(req), true, `missing menu action: ${req}`);
  }
  const assignTargets = items.filter((i) => i.id === 'assign').map((i) => i.targetId);
  assert.deepEqual(
    assignTargets,
    ['p2', 'fld_1'],
    'current folder and CLI project must be excluded from move targets'
  );

  const zhKeys = Object.keys(foldersUi.SIDEBAR_FOLDERS_I18N['zh-CN']).sort();
  const twKeys = Object.keys(foldersUi.SIDEBAR_FOLDERS_I18N['zh-TW']).sort();
  const enKeys = Object.keys(foldersUi.SIDEBAR_FOLDERS_I18N.en).sort();
  assert.deepEqual(twKeys, zhKeys);
  assert.deepEqual(enKeys, zhKeys);
  const extractVars = (s) =>
    Array.from(String(s).matchAll(/\{([a-zA-Z0-9_]+)\}/g))
      .map((m) => m[1])
      .sort();
  for (const k of zhKeys) {
    assert.deepEqual(
      extractVars(foldersUi.SIDEBAR_FOLDERS_I18N['zh-TW'][k]),
      extractVars(foldersUi.SIDEBAR_FOLDERS_I18N['zh-CN'][k]),
      `placeholder mismatch zh-TW.${k}`
    );
    assert.deepEqual(
      extractVars(foldersUi.SIDEBAR_FOLDERS_I18N.en[k]),
      extractVars(foldersUi.SIDEBAR_FOLDERS_I18N['zh-CN'][k]),
      `placeholder mismatch en.${k}`
    );
  }
});

test('isHiddenConversationRecord accepts Arrays for archived/quarantined ids and full subagent fields', () => {
  assert.equal(
    foldersUi.isHiddenConversationRecord({ annotations: { title: 'A' } }, 's-arch', {
      archivedIds: ['s-arch']
    }),
    true
  );
  assert.equal(
    foldersUi.isHiddenConversationRecord({ annotations: { title: 'B' } }, 'S-QUAR', {
      quarantinedIds: ['s-quar']
    }),
    true
  );
  assert.equal(
    foldersUi.isHiddenConversationRecord({ parent_conversation_id: 'p1' }, 's-sub1'),
    true
  );
  assert.equal(foldersUi.isHiddenConversationRecord({ nestingDepth: 1 }, 's-sub2'), true);
  assert.equal(foldersUi.isHiddenConversationRecord({ nesting_depth: 2 }, 's-sub3'), true);
  assert.equal(foldersUi.isHiddenConversationRecord({ isSubagent: true }, 's-sub4'), true);
  assert.equal(
    foldersUi.isHiddenConversationRecord({ annotations: { title: 'Normal' } }, 's-ok', {
      archivedIds: [],
      quarantinedIds: []
    }),
    false
  );
});

test('groupConversationsForFolders never fabricates excluded/sidecar projects when disk projects are loaded', () => {
  const grouped = foldersUi.groupConversationsForFolders({
    projects: [
      { id: 'proj-eng', name: '英语学习', isOutsideOfProject: false, rehomeEligible: true },
      {
        id: 'outside-of-project',
        name: 'Outside of project',
        isOutsideOfProject: true,
        rehomeEligible: true
      }
    ],
    folderState: { customFolders: [], sessionFolderOverrides: {} },
    summaries: {
      c1: { trajectoryMetadata: { projectId: 'proj-eng' }, annotations: { title: 'Keep' } },
      c2: {
        trajectoryMetadata: { projectId: 'sidecar-hidden-proj' },
        annotations: { title: 'Internal' }
      }
    }
  });
  assert.equal(
    grouped.projectFolders.some((p) => p.id === 'sidecar-hidden-proj'),
    false
  );
  assert.deepEqual(
    grouped.projectFolders.filter((p) => !p.isOutsideOfProject).map((p) => p.id),
    ['proj-eng']
  );
});

test('outside-of-project override explicitly unfiles native project sessions in backend and frontend', async () => {
  const tmp = makeTempEnv();
  try {
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'p-eng.json'),
      JSON.stringify({ id: 'proj-eng', name: '英语学习', projectResources: {} }),
      'utf8'
    );
    const opts = {
      stateDir: tmp.stateDir,
      projectsConfigDir: tmp.projectsDir,
      env: tmp.env,
      profileKey: 'desktop',
      backendAccountScopeKey: 'u1'
    };
    const sid = '33333333-4444-5555-6666-777777777777';
    const res = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'assign_session',
        cascadeId: sid,
        folderId: 'outside-of-project'
      },
      opts
    );
    assert.equal(res.ok, true);
    assert.equal(res.state.sessionFolderOverrides[sid], 'outside-of-project');

    const grouped = foldersUi.groupConversationsForFolders({
      projects: [
        { id: 'proj-eng', name: '英语学习', isOutsideOfProject: false, rehomeEligible: true },
        {
          id: 'outside-of-project',
          name: 'Outside of project',
          isOutsideOfProject: true,
          rehomeEligible: true
        }
      ],
      folderState: res.state,
      summaries: {
        [sid]: {
          trajectoryMetadata: { projectId: 'proj-eng' },
          annotations: { title: 'Extracted Chat' }
        }
      }
    });
    assert.equal(grouped.filedSessionIds.has(sid), false);
    assert.equal(grouped.projectFolders.find((p) => p.id === 'proj-eng').totalCount, 0);
  } finally {
    tmp.cleanup();
  }
});

test('backend resolves AG_METER_STATE_DIR, handles corrupt project json during create_conversation, and preserves keepOld on remap', async () => {
  const tmp = makeTempEnv();
  try {
    const envDir = path.join(tmp.root, 'custom-env-state');
    const resolvedPath = foldersBackend.resolveFoldersFilePath({
      env: { ...process.env, AG_METER_STATE_DIR: envDir }
    });
    assert.equal(path.dirname(resolvedPath), path.resolve(envDir));

    fs.writeFileSync(path.join(tmp.projectsDir, '00-corrupt.json'), '{broken json', 'utf8');
    fs.writeFileSync(
      path.join(tmp.projectsDir, '01-valid.json'),
      JSON.stringify({
        id: 'proj-work',
        name: 'Work',
        resources: [{ folderUri: 'file:///C:/workspace/demo' }]
      }),
      'utf8'
    );
    let capturedWsUris = null;
    const fakeLsApi = {
      async call(method, body) {
        if (method === 'StartCascade') {
          capturedWsUris = body.workspaceUris;
          return { cascadeId: 'aaaa1111-2222-3333-4444-555566667777' };
        }
        return {};
      }
    };
    const opts = {
      stateDir: tmp.stateDir,
      projectsConfigDir: tmp.projectsDir,
      env: tmp.env,
      profileKey: 'desktop',
      backendAccountScopeKey: 'u1',
      lsApi: fakeLsApi
    };
    const created = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'create_conversation', projectId: 'proj-work' },
      opts
    );
    assert.equal(created.ok, true);
    assert.deepEqual(capturedWsUris, ['file:///C:/workspace/demo']);

    const oldSid = '11111111-2222-3333-4444-555566667777';
    const newSid = '99999999-2222-3333-4444-555566667777';
    await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'assign_session', cascadeId: oldSid, folderId: 'proj-work' },
      opts
    );
    const remapped = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'remap_session',
        oldSessionId: oldSid,
        newSessionId: newSid,
        keepOld: true
      },
      opts
    );
    assert.equal(remapped.ok, true);
    assert.equal(remapped.state.sessionFolderOverrides[oldSid], 'proj-work');
    assert.equal(remapped.state.sessionFolderOverrides[newSid], 'proj-work');

    const fp = foldersBackend.resolveFoldersFilePath(opts);
    fs.writeFileSync(fp, JSON.stringify({ schemaVersion: 99, scopes: {} }), 'utf8');
    const badLoad = await foldersBackend.dispatchSidebarFoldersAction({ action: 'load' }, opts);
    assert.equal(badLoad.ok, false);
    assert.equal(badLoad.code, 'ERR_FOLDERS_UNSUPPORTED_VERSION');
  } finally {
    tmp.cleanup();
  }
});

test('sandbox guards reject out-of-temp overrides, path traversal project ids, and main.js routes via invokePluginBackendRoute', async () => {
  const tmp = makeTempEnv();
  try {
    const outOfTempOpts = foldersBackend.resolveRuntimeFolderOptions(
      { stateDir: path.resolve(path.sep, 'non-temp-acv-dir') },
      { env: tmp.env }
    );
    assert.equal(outOfTempOpts.invalidTestStateDir, true);
    const sandboxErr = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'load' },
      outOfTempOpts
    );
    assert.equal(sandboxErr.ok, false);
    assert.equal(sandboxErr.code, 'SANDBOX_VIOLATION');

    const traversalAssign = await foldersBackend.dispatchSidebarFoldersAction(
      {
        action: 'assign_session',
        cascadeId: '44444444-5555-6666-7777-888888888888',
        folderId: '../../../etc/passwd'
      },
      {
        stateDir: tmp.stateDir,
        projectsConfigDir: tmp.projectsDir,
        env: tmp.env,
        clientRequest: true
      }
    );
    assert.equal(traversalAssign.ok, false);
    assert.equal(traversalAssign.code, 'ERR_PROJECT_NOT_FOUND');

    const mainSrc = fs.readFileSync(
      path.resolve(__dirname, '..', 'src', 'renderer', 'main.js'),
      'utf8'
    );
    const dispatchIdx = mainSrc.indexOf('const invokeFoldersSingleDispatch');
    assert.notEqual(dispatchIdx, -1, 'invokeFoldersSingleDispatch must exist in main.js');
    const dispatchBlock = mainSrc.slice(dispatchIdx, dispatchIdx + 900);
    assert.match(
      dispatchBlock,
      /typeof invokePluginBackendRoute === 'function'[\s\S]*invokePluginBackendRoute\('\/sidebar-folders-action'/,
      'invokeFoldersSingleDispatch must prioritize invokePluginBackendRoute'
    );
  } finally {
    tmp.cleanup();
  }
});

test('EGM data safety: shared-to-isolated-to-shared preserves shared folders, respects deleted tombstones, backs up and restores corrupt store, and prunes/remaps safely', async () => {
  const tmp = makeTempEnv();
  try {
    fs.writeFileSync(
      path.join(tmp.projectsDir, 'proj-1.json'),
      JSON.stringify({ id: 'proj-1', name: 'Proj One', projectResources: {} }),
      'utf8'
    );
    const optsA = {
      stateDir: tmp.stateDir,
      projectsConfigDir: tmp.projectsDir,
      env: tmp.env,
      profileKey: 'desktop',
      backendAccountScopeKey: 'acct-a'
    };

    const seedIsoA = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', shareAcrossAccounts: false },
      optsA
    );
    assert.equal(seedIsoA.ok, true);
    const fldIso = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'upsert_custom_folder', name: 'Iso Folder', color: 'blue' },
      optsA
    );
    assert.equal(fldIso.ok, true);

    const toShared = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', shareAcrossAccounts: true },
      optsA
    );
    assert.equal(toShared.ok, true);
    const fldSharedKeep = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'upsert_custom_folder', name: 'Shared Keep', color: 'green' },
      optsA
    );
    const fldSharedDrop = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'upsert_custom_folder', name: 'Shared Drop', color: 'rose' },
      optsA
    );
    assert.equal(fldSharedKeep.ok, true);
    assert.equal(fldSharedDrop.ok, true);

    const delDrop = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'delete_custom_folder', id: fldSharedDrop.folder.id },
      optsA
    );
    assert.equal(delDrop.ok, true);

    const backToIso = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', shareAcrossAccounts: false },
      optsA
    );
    assert.equal(backToIso.ok, true);
    const backToShared = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'save_state', shareAcrossAccounts: true },
      optsA
    );
    assert.equal(backToShared.ok, true);
    const finalIds = backToShared.state.customFolders.map((f) => f.id);
    assert.equal(finalIds.includes(fldSharedKeep.folder.id), true, 'shared folder must survive true -> false -> true');
    assert.equal(finalIds.includes(fldIso.folder.id), true, 'isolated folder must be preserved in union');
    assert.equal(finalIds.includes(fldSharedDrop.folder.id), false, 'deleted folder tombstone must prevent zombie resurrection');

    await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'assign_session', cascadeId: 'sess-unfile-001', folderId: 'outside-of-project' },
      optsA
    );
    await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'assign_session', cascadeId: 'sess-virt-002', folderId: fldSharedKeep.folder.id },
      optsA
    );

    const remapUnfile = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'remap_session', oldSessionId: 'sess-unfile-001', newSessionId: 'sess-rehomed-001', virtualOnly: true, keepOld: true },
      optsA
    );
    assert.equal(remapUnfile.ok, true);
    assert.equal(remapUnfile.remapped, false);
    assert.equal(Object.hasOwn(remapUnfile.state.sessionFolderOverrides, 'sess-rehomed-001'), false);

    const remapVirt = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'remap_session', oldSessionId: 'sess-virt-002', newSessionId: 'sess-rehomed-002', virtualOnly: true, keepOld: true },
      optsA
    );
    assert.equal(remapVirt.ok, true);
    assert.equal(remapVirt.remapped, true);
    assert.equal(remapVirt.state.sessionFolderOverrides['sess-rehomed-002'], fldSharedKeep.folder.id);

    const pruned = await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'prune_sessions', sessionIds: ['sess-unfile-001', 'sess-virt-002'] },
      optsA
    );
    assert.equal(pruned.ok, true);
    assert.equal(pruned.prunedCount, 2);
    assert.equal(Object.hasOwn(pruned.state.sessionFolderOverrides, 'sess-unfile-001'), false);
    assert.equal(Object.hasOwn(pruned.state.sessionFolderOverrides, 'sess-virt-002'), false);

    const storePath = foldersBackend.resolveFoldersFilePath(optsA);
    const bakPath = foldersBackend.resolveFoldersBackupPath(storePath);
    assert.equal(fs.existsSync(bakPath), true, 'rolling .bak snapshot must exist after writes');

    fs.writeFileSync(storePath, '{corrupt json', 'utf8');
    const corruptLoad = await foldersBackend.dispatchSidebarFoldersAction({ action: 'load' }, optsA);
    assert.equal(corruptLoad.ok, false);
    assert.equal(corruptLoad.code, 'ERR_FOLDERS_CORRUPT_FILE');
    assert.equal(corruptLoad.backupAvailable, true);
    assert.equal(fs.readFileSync(storePath, 'utf8'), '{corrupt json');

    const restored = await foldersBackend.dispatchSidebarFoldersAction({ action: 'restore_from_backup' }, optsA);
    assert.equal(restored.ok, true);
    assert.equal(restored.restoredFromBackup, true);
    assert.equal(restored.state.customFolders.some((f) => f.id === fldSharedKeep.folder.id), true);
  } finally {
    tmp.cleanup();
  }
});

test('EGM opt-in toggle & pinned immunity: sidebarFoldersEnabled defaults off even if collapsed, auto-enables for real folder data, and never hides pinned rows or binds passive-false wheel', async () => {
  const tmp = makeTempEnv();
  const collector = require(path.resolve(__dirname, '..', 'lib', 'meter-collector.js'));
  try {
    const emptySettings = collector.getPluginSettings({ targetDir: tmp.stateDir, stateDir: tmp.stateDir });
    assert.equal(emptySettings.sidebarFoldersEnabled, false);
    assert.equal(emptySettings.sidebarFoldersEnabledExplicit, false);

    const opts = { stateDir: tmp.stateDir, projectsConfigDir: tmp.projectsDir, env: tmp.env, profileKey: 'desktop' };
    await foldersBackend.dispatchSidebarFoldersAction({ action: 'save_state', sectionCollapsed: true }, opts);
    assert.equal(foldersBackend.hasUserConfiguredSidebarFoldersData({ stateDir: tmp.stateDir }), false);
    const collapsedOnlySettings = collector.getPluginSettings({ targetDir: tmp.stateDir, stateDir: tmp.stateDir });
    assert.equal(collapsedOnlySettings.sidebarFoldersEnabled, false);

    await foldersBackend.dispatchSidebarFoldersAction(
      { action: 'upsert_custom_folder', name: 'My Real Group', color: 'cyan' },
      opts
    );
    assert.equal(foldersBackend.hasUserConfiguredSidebarFoldersData({ stateDir: tmp.stateDir }), true);
    const migratedSettings = collector.getPluginSettings({ targetDir: tmp.stateDir, stateDir: tmp.stateDir });
    assert.equal(migratedSettings.sidebarFoldersEnabled, true);

    collector.savePluginSettings({ sidebarFoldersEnabled: false }, tmp.stateDir);
    const explicitOff = collector.getPluginSettings({ targetDir: tmp.stateDir, stateDir: tmp.stateDir });
    assert.equal(explicitOff.sidebarFoldersEnabled, false);
    assert.equal(explicitOff.sidebarFoldersEnabledExplicit, true);

    const grouped = foldersUi.groupConversationsForFolders({
      summaries: {
        'pinned-chat-1': { id: 'pinned-chat-1', projectId: 'proj-a', annotations: { title: 'Pinned', pinned: true } },
        'normal-chat-2': { id: 'normal-chat-2', projectId: 'proj-a', annotations: { title: 'Normal', pinned: false } }
      },
      projects: [{ id: 'proj-a', name: 'Proj A', isOutsideOfProject: false, isCliProject: false, rehomeEligible: true }],
      folderState: { customFolders: [], sessionFolderOverrides: {}, pinnedFolderIds: [] }
    });
    assert.equal(grouped.filedSessionIds.has('pinned-chat-1'), false, 'pinned conversations must never be added to filedSessionIds');
    assert.equal(grouped.filedSessionIds.has('normal-chat-2'), true);

    const sfSrc = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'renderer', 'sidebar-folders.js'), 'utf8');
    assert.equal(/addEventListener\?\.\(\s*['"]wheel['"]/.test(sfSrc), false, 'sidebar-folders must not register passive:false document wheel listeners');
    assert.equal(/overscroll-behavior-y:\s*auto\s*!important/.test(sfSrc), false, 'sidebar-folders must not override native sidebar overscroll-behavior');
  } finally {
    tmp.cleanup();
  }
});
