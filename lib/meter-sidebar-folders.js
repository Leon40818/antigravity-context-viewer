'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { safeWriteJsonSync, withFileLockSync } = require('./meter-storage');
const { assertSafeWriteTarget } = require('./storage-guard');

const SIDEBAR_FOLDERS_FILENAME = 'sidebar_folders_v1.json';
const SIDEBAR_FOLDERS_SCHEMA_VERSION = 1;
const OUTSIDE_OF_PROJECT_ID = 'outside-of-project';
const DEFAULT_CLI_PROJECT_ID = 'default-cli-project';

const MAX_CUSTOM_FOLDERS = 64;
const MAX_FOLDER_NAME_LEN = 48;
const MAX_PROJECT_NAME_LEN = 80;
const MAX_COLLAPSED_ENTRIES = 512;
const MAX_PINNED_FOLDER_ENTRIES = 64;
const MAX_SESSION_OVERRIDES = 2000;
const MAX_JSON_FILE_BYTES = 1024 * 1024;
const MAX_FOLDER_TOMBSTONES = 128;
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const FOLDER_COLOR_TOKENS = Object.freeze([
  'default',
  'blue',
  'green',
  'amber',
  'violet',
  'rose',
  'cyan'
]);

const CLIENT_ALLOWED_FOLDER_ACTIONS = new Set([
  'load',
  'save_state',
  'upsert_custom_folder',
  'delete_custom_folder',
  'assign_session',
  'unassign_session',
  'prune_sessions',
  'remap_session',
  'restore_from_backup',
  'create_conversation'
]);

const UNTRUSTED_REQUEST_FIELDS = Object.freeze([
  'stateDir',
  'projectsConfigDir',
  'homeDir',
  'profileKey',
  'backendAccountScopeKey',
  'switchInProgress',
  'clientRequest',
  'lsAddress',
  'csrfToken',
  'lsApi',
  'fs',
  'prompt',
  'model',
  'systemPrompt',
  'workspaceUris',
  'environmentId',
  '__proto__',
  'constructor',
  'prototype'
]);

const SAFE_ID_RE = /^[A-Za-z0-9._:@/-]{1,128}$/;
const SAFE_CASCADE_ID_RE = /^[A-Za-z0-9._~-]{4,128}$/;
const SAFE_FOLDER_ID_RE = /^fld_[a-z0-9]{6,32}$/;

function isPlainObject(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val));
}

function stripControlChars(raw) {
  return String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, '');
}

function sanitizeDisplayName(raw, maxLen, fallback = '') {
  const cleaned = stripControlChars(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

function normalizeScopeKey(rawScope) {
  const cleaned = stripControlChars(rawScope)
    .toLowerCase()
    .replace(/[^a-z0-9._:@/-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
  return cleaned || 'default';
}

function deriveScopeKey(context = {}) {
  const profileSeed = stripControlChars(context.profileKey || 'desktop').trim() || 'desktop';
  const accountSeed = stripControlChars(
    context.accountScopeKey || context.backendAccountScopeKey || ''
  ).trim();
  const raw = accountSeed ? `${profileSeed}::${accountSeed}` : `${profileSeed}::default`;
  return normalizeScopeKey(raw);
}

function deriveSharedScopeKey(context = {}) {
  const profileSeed = stripControlChars(context.profileKey || 'desktop').trim() || 'desktop';
  return normalizeScopeKey(`${profileSeed}::shared`);
}

function normalizeProjectId(raw) {
  const s = stripControlChars(raw).trim();
  if (!s) return '';
  if (s === '__proto__' || s === 'constructor' || s === 'prototype') return '';
  return SAFE_ID_RE.test(s) ? s : '';
}

function normalizeCascadeId(raw) {
  const s = stripControlChars(raw).trim();
  if (!s) return '';
  if (s === '__proto__' || s === 'constructor' || s === 'prototype') return '';
  return SAFE_CASCADE_ID_RE.test(s) ? s : '';
}

function normalizeFolderId(raw) {
  const s = stripControlChars(raw).trim();
  return SAFE_FOLDER_ID_RE.test(s) ? s : '';
}

function generateFolderId() {
  return `fld_${crypto.randomBytes(6).toString('hex')}`;
}

function stripUntrustedFolderRequestFields(rawPayload) {
  const src = isPlainObject(rawPayload) ? rawPayload : {};
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (UNTRUSTED_REQUEST_FIELDS.includes(k)) continue;
    out[k] = v;
  }
  return out;
}

function isIsolatedTestPath(targetPath, options = {}) {
  if (!targetPath) return false;
  const resolved = path.resolve(targetPath);
  const env = options.env || process.env;
  const tmpRoots = [os.tmpdir(), env.TEMP, env.TMP, env.TMPDIR]
    .filter((v) => typeof v === 'string' && v.trim())
    .map((v) => {
      try {
        return path.resolve(v.trim());
      } catch {
        return '';
      }
    })
    .filter(Boolean);
  const cmp = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const resolvedCmp = cmp(resolved);
  return tmpRoots.some((root) => {
    const rootCmp = cmp(root);
    return resolvedCmp === rootCmp || resolvedCmp.startsWith(rootCmp + path.sep);
  });
}

function resolveDefaultStateDir(options = {}) {
  if (typeof options.stateDir === 'string' && options.stateDir.trim()) {
    return path.resolve(options.stateDir.trim());
  }
  const env = options.env || process.env;
  const envStateDir =
    typeof env.AG_METER_STATE_DIR === 'string' ? env.AG_METER_STATE_DIR.trim() : '';
  if (envStateDir) {
    return path.resolve(envStateDir);
  }
  const home =
    typeof options.homeDir === 'string' && options.homeDir.trim()
      ? path.resolve(options.homeDir.trim())
      : os.homedir();
  const platform = options.platform || process.platform;
  if (!options.fs) {
    try {
      const asarEngine = require('./asar-engine');
      if (typeof asarEngine?.resolveStateDir === 'function') {
        const unified = asarEngine.resolveStateDir({ env, homeDir: home, platform });
        if (typeof unified === 'string' && unified.trim()) return path.resolve(unified.trim());
      }
    } catch {}
  }
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return path.join(localAppData, 'AntigravityContextMeter');
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'AntigravityContextMeter');
  }
  const xdgBase =
    typeof env.XDG_STATE_HOME === 'string' && env.XDG_STATE_HOME.trim()
      ? env.XDG_STATE_HOME.trim()
      : env.XDG_CONFIG_HOME || path.join(home, '.local', 'state');
  return path.join(xdgBase, 'AntigravityContextMeter');
}

function resolveProjectsConfigDir(options = {}) {
  if (typeof options.projectsConfigDir === 'string' && options.projectsConfigDir.trim()) {
    return path.resolve(options.projectsConfigDir.trim());
  }
  const home =
    typeof options.homeDir === 'string' && options.homeDir.trim()
      ? path.resolve(options.homeDir.trim())
      : os.homedir();
  return path.join(home, '.gemini', 'config', 'projects');
}

function resolveFoldersFilePath(options = {}) {
  const stateDir = resolveDefaultStateDir(options);
  return path.join(stateDir, SIDEBAR_FOLDERS_FILENAME);
}

function resolveFoldersBackupPath(filePath) {
  return `${filePath}.bak`;
}

function resolveRuntimeFolderOptions(rawReq = {}, baseOpts = {}) {
  const opts = isPlainObject(baseOpts) ? { ...baseOpts } : {};
  const isTestMode = (opts.env || process.env).AG_METER_TEST_MODE === '1';
  if (isTestMode && isPlainObject(rawReq)) {
    if (typeof rawReq.stateDir === 'string' && rawReq.stateDir.trim()) {
      const cand = path.resolve(rawReq.stateDir.trim());
      if (isIsolatedTestPath(cand, opts)) {
        opts.stateDir = cand;
      } else {
        opts.invalidTestStateDir = true;
        return opts;
      }
    }
    if (typeof rawReq.projectsConfigDir === 'string' && rawReq.projectsConfigDir.trim()) {
      const candProj = path.resolve(rawReq.projectsConfigDir.trim());
      if (isIsolatedTestPath(candProj, opts)) {
        opts.projectsConfigDir = candProj;
      } else {
        opts.invalidTestProjectsDir = true;
        return opts;
      }
    }
    if (typeof rawReq.profileKey === 'string' && rawReq.profileKey.trim()) {
      opts.profileKey = rawReq.profileKey.trim();
    }
    if (typeof rawReq.backendAccountScopeKey === 'string' && rawReq.backendAccountScopeKey.trim()) {
      opts.backendAccountScopeKey = rawReq.backendAccountScopeKey.trim();
    }
    if (typeof rawReq.switchInProgress === 'boolean') {
      opts.switchInProgress = rawReq.switchInProgress;
    }
  } else {
    if (!opts.backendAccountScopeKey || typeof opts.switchInProgress !== 'boolean') {
      try {
        const accountsMod = require('./meter-accounts');
        if (typeof accountsMod?.getSharedAccountsManager === 'function') {
          const mgr = accountsMod.getSharedAccountsManager();
          const ov = typeof mgr?.getOverviewState === 'function' ? mgr.getOverviewState() : null;
          if (ov && typeof ov === 'object') {
            if (
              !opts.backendAccountScopeKey &&
              typeof ov.activeAccountScopeKey === 'string' &&
              ov.activeAccountScopeKey.trim()
            ) {
              opts.backendAccountScopeKey = ov.activeAccountScopeKey.trim();
            }
            if (
              typeof opts.switchInProgress !== 'boolean' &&
              typeof ov.switchInProgress === 'boolean'
            ) {
              opts.switchInProgress = ov.switchInProgress;
            }
          }
        }
      } catch {}
    }
  }
  if (!opts.profileKey) {
    opts.profileKey = 'desktop';
  }
  return opts;
}

function emptyScopeState() {
  return {
    sectionCollapsed: false,
    hideEmptyProjects: false,
    showUnassignedFolder: false,
    hideFiledFromNativeList: false,
    hideFiledUserConfigured: false,
    collapsedById: {
      [OUTSIDE_OF_PROJECT_ID]: true
    },
    pinnedFolderIds: [],
    customFolders: [],
    sessionFolderOverrides: {},
    deletedFolderTombstones: {},
    updatedAt: 0
  };
}

function normalizeCustomFolder(raw, nowMs = Date.now()) {
  if (!isPlainObject(raw)) return null;
  const id = normalizeFolderId(raw.id) || '';
  if (!id) return null;
  const name = sanitizeDisplayName(raw.name, MAX_FOLDER_NAME_LEN, '');
  if (!name) return null;
  const rawParent = normalizeProjectId(raw.parentProjectId);
  const parentProjectId = rawParent && rawParent !== OUTSIDE_OF_PROJECT_ID ? rawParent : '';
  const color = FOLDER_COLOR_TOKENS.includes(raw.color) ? raw.color : 'default';
  const order = Number.isFinite(Number(raw.order)) ? Math.trunc(Number(raw.order)) : 0;
  const createdAt =
    Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) > 0
      ? Math.trunc(Number(raw.createdAt))
      : nowMs;
  const updatedAt =
    Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
      ? Math.trunc(Number(raw.updatedAt))
      : nowMs;
  return { id, name, parentProjectId, color, order, createdAt, updatedAt };
}

function normalizeScopeState(raw, nowMs = Date.now()) {
  const base = emptyScopeState();
  if (!isPlainObject(raw)) return base;

  base.sectionCollapsed = raw.sectionCollapsed === true;
  base.hideEmptyProjects = raw.hideEmptyProjects === true;
  base.showUnassignedFolder = raw.showUnassignedFolder === true;
  base.hideFiledUserConfigured = raw.hideFiledUserConfigured === true;
  base.hideFiledFromNativeList = base.hideFiledUserConfigured
    ? raw.hideFiledFromNativeList === true
    : false;

  const collapsedById = {};
  if (isPlainObject(raw.collapsedById)) {
    const entries = Object.entries(raw.collapsedById).slice(0, MAX_COLLAPSED_ENTRIES);
    for (const [k, v] of entries) {
      const id = normalizeProjectId(k) || normalizeFolderId(k);
      if (!id) continue;
      if (typeof v === 'boolean') collapsedById[id] = v;
    }
  }
  if (!Object.hasOwn(collapsedById, OUTSIDE_OF_PROJECT_ID)) {
    collapsedById[OUTSIDE_OF_PROJECT_ID] = true;
  }
  base.collapsedById = collapsedById;

  const pinnedSet = new Set();
  if (Array.isArray(raw.pinnedFolderIds)) {
    for (const rawId of raw.pinnedFolderIds) {
      if (pinnedSet.size >= MAX_PINNED_FOLDER_ENTRIES) break;
      const id = normalizeProjectId(rawId) || normalizeFolderId(rawId);
      if (id) pinnedSet.add(id);
    }
  }
  base.pinnedFolderIds = Array.from(pinnedSet);

  const customFolders = [];
  const seenFolderIds = new Set();
  if (Array.isArray(raw.customFolders)) {
    for (const item of raw.customFolders) {
      if (customFolders.length >= MAX_CUSTOM_FOLDERS) break;
      const norm = normalizeCustomFolder(item, nowMs);
      if (!norm || seenFolderIds.has(norm.id)) continue;
      seenFolderIds.add(norm.id);
      customFolders.push(norm);
    }
  }
  base.customFolders = customFolders;

  const sessionFolderOverrides = {};
  if (isPlainObject(raw.sessionFolderOverrides)) {
    const realMappings = [];
    const unfileSentinels = [];
    for (const [rawCid, rawTargetId] of Object.entries(raw.sessionFolderOverrides)) {
      const cid = normalizeCascadeId(rawCid);
      const fldId = normalizeFolderId(rawTargetId);
      const projId = fldId ? '' : normalizeProjectId(rawTargetId);
      if (!cid) continue;
      if (fldId && seenFolderIds.has(fldId)) {
        realMappings.push([cid, fldId]);
      } else if (projId === OUTSIDE_OF_PROJECT_ID) {
        unfileSentinels.push([cid, projId]);
      } else if (projId) {
        realMappings.push([cid, projId]);
      }
    }
    let count = 0;
    for (const [cid, targetId] of realMappings) {
      if (count >= MAX_SESSION_OVERRIDES) break;
      sessionFolderOverrides[cid] = targetId;
      count += 1;
    }
    for (const [cid, targetId] of unfileSentinels) {
      if (count >= MAX_SESSION_OVERRIDES) break;
      sessionFolderOverrides[cid] = targetId;
      count += 1;
    }
  }
  base.sessionFolderOverrides = sessionFolderOverrides;

  const deletedFolderTombstones = {};
  if (isPlainObject(raw.deletedFolderTombstones)) {
    const cutoff = nowMs - TOMBSTONE_TTL_MS;
    const validTombs = [];
    for (const [rawFid, rawTs] of Object.entries(raw.deletedFolderTombstones)) {
      const fid = normalizeFolderId(rawFid);
      const ts = Number.isFinite(Number(rawTs)) ? Math.trunc(Number(rawTs)) : 0;
      if (!fid || ts <= 0 || ts < cutoff || seenFolderIds.has(fid)) continue;
      validTombs.push([fid, ts]);
    }
    validTombs.sort((a, b) => b[1] - a[1]);
    for (const [fid, ts] of validTombs.slice(0, MAX_FOLDER_TOMBSTONES)) {
      deletedFolderTombstones[fid] = ts;
    }
  }
  base.deletedFolderTombstones = deletedFolderTombstones;

  base.updatedAt =
    Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
      ? Math.trunc(Number(raw.updatedAt))
      : 0;
  return base;
}

function emptyRootDocument() {
  return {
    schemaVersion: SIDEBAR_FOLDERS_SCHEMA_VERSION,
    shareAcrossAccounts: true,
    scopes: {},
    updatedAt: 0
  };
}

function isNonEmptyScopeState(scope) {
  if (!isPlainObject(scope)) return false;
  if ((Number(scope.updatedAt) || 0) > 0) return true;
  if (scope.sectionCollapsed === true) return true;
  if (scope.hideEmptyProjects === true) return true;
  if (scope.showUnassignedFolder === true) return true;
  if (scope.hideFiledUserConfigured === true) return true;
  if (Array.isArray(scope.pinnedFolderIds) && scope.pinnedFolderIds.length > 0) return true;
  if (Array.isArray(scope.customFolders) && scope.customFolders.length > 0) return true;
  if (isPlainObject(scope.sessionFolderOverrides) && Object.keys(scope.sessionFolderOverrides).length > 0) {
    return true;
  }
  if (isPlainObject(scope.collapsedById)) {
    for (const [k, v] of Object.entries(scope.collapsedById)) {
      if (k !== OUTSIDE_OF_PROJECT_ID || v === false) return true;
    }
  }
  return false;
}

function hasUserConfiguredScopeData(scope) {
  if (!isPlainObject(scope)) return false;
  if (Array.isArray(scope.customFolders) && scope.customFolders.length > 0) return true;
  if (Array.isArray(scope.pinnedFolderIds) && scope.pinnedFolderIds.length > 0) return true;
  if (isPlainObject(scope.sessionFolderOverrides) && Object.keys(scope.sessionFolderOverrides).length > 0) {
    return true;
  }
  return false;
}

function hasUserConfiguredSidebarFoldersData(options = {}) {
  const fsImpl = options.fs || fs;
  const filePath = resolveFoldersFilePath(options);
  const readRes = readRootDocumentSafe(filePath, fsImpl);
  if (!readRes.ok || !readRes.exists || !isPlainObject(readRes.doc?.scopes)) {
    return false;
  }
  for (const scope of Object.values(readRes.doc.scopes)) {
    if (hasUserConfiguredScopeData(scope)) return true;
  }
  return false;
}

function buildMergedSharedScopeFromAccountScopes(scopesObj, profileKey = 'desktop', opts = {}) {
  const normalizedProfile = normalizeScopeKey(profileKey || 'desktop');
  const prefix = `${normalizedProfile}::`;
  const sharedScopeKey = deriveSharedScopeKey({ profileKey: profileKey || 'desktop' });
  const priorityScopeKey =
    opts && typeof opts.priorityScopeKey === 'string' ? normalizeScopeKey(opts.priorityScopeKey) : '';
  const includeSharedScope = Boolean(opts && opts.includeSharedScope === true);

  if (!isPlainObject(scopesObj)) {
    return emptyScopeState();
  }

  const entries = [];
  for (const [k, v] of Object.entries(scopesObj)) {
    if (!k.startsWith(prefix) || !isPlainObject(v)) continue;
    if (k === sharedScopeKey && !includeSharedScope) continue;
    entries.push([k, normalizeScopeState(v)]);
  }

  if (entries.length === 0) {
    if (opts && opts.fallbackToShared === true && Object.hasOwn(scopesObj, sharedScopeKey)) {
      return normalizeScopeState(scopesObj[sharedScopeKey]);
    }
    return emptyScopeState();
  }

  entries.sort((a, b) => {
    const aPriority = priorityScopeKey && a[0] === priorityScopeKey ? 1 : 0;
    const bPriority = priorityScopeKey && b[0] === priorityScopeKey ? 1 : 0;
    if (aPriority !== bPriority) return aPriority - bPriority;
    const aTime = Number(a[1].updatedAt) || 0;
    const bTime = Number(b[1].updatedAt) || 0;
    if (aTime !== bTime) return aTime - bTime;
    if (a[0] < b[0]) return -1;
    if (a[0] > b[0]) return 1;
    return 0;
  });

  const pinnedSet = new Set();
  const customById = new Map();
  const collapsedById = {};
  const sessionFolderOverrides = {};
  const mergedTombstones = {};
  let scalarSource = entries[entries.length - 1][1];
  let latestNonEmpty = null;

  for (const [, scope] of entries) {
    if (isPlainObject(scope.deletedFolderTombstones)) {
      for (const [fid, ts] of Object.entries(scope.deletedFolderTombstones)) {
        const prevTs = Number(mergedTombstones[fid]) || 0;
        if (Number(ts) > prevTs) mergedTombstones[fid] = Number(ts);
      }
    }
  }

  for (const [scopeKey, scope] of entries) {
    const isPriority = Boolean(priorityScopeKey && scopeKey === priorityScopeKey);
    for (const pinId of scope.pinnedFolderIds) {
      if (pinnedSet.size >= MAX_PINNED_FOLDER_ENTRIES) break;
      if (Object.hasOwn(mergedTombstones, pinId)) continue;
      pinnedSet.add(pinId);
    }
    for (const fld of scope.customFolders) {
      const tombTs = Number(mergedTombstones[fld.id]) || 0;
      if (tombTs > 0 && tombTs >= (Number(fld.updatedAt) || 0)) continue;
      if (customById.has(fld.id)) {
        const prev = customById.get(fld.id);
        if (isPriority || (Number(fld.updatedAt) || 0) >= (Number(prev.updatedAt) || 0)) {
          customById.set(fld.id, { ...fld });
        }
      } else if (customById.size < MAX_CUSTOM_FOLDERS) {
        customById.set(fld.id, { ...fld });
      }
    }
    for (const [k, v] of Object.entries(scope.collapsedById)) {
      if (typeof v === 'boolean' && !Object.hasOwn(mergedTombstones, k)) {
        collapsedById[k] = v;
      }
    }
    for (const [cid, targetId] of Object.entries(scope.sessionFolderOverrides)) {
      if (Object.hasOwn(mergedTombstones, targetId)) continue;
      sessionFolderOverrides[cid] = targetId;
    }
    if (isPriority || isNonEmptyScopeState(scope)) {
      latestNonEmpty = scope;
    }
  }

  if (latestNonEmpty) {
    scalarSource = latestNonEmpty;
  }

  return normalizeScopeState({
    sectionCollapsed: scalarSource.sectionCollapsed === true,
    hideEmptyProjects: scalarSource.hideEmptyProjects === true,
    showUnassignedFolder: scalarSource.showUnassignedFolder === true,
    hideFiledFromNativeList: scalarSource.hideFiledFromNativeList === true,
    hideFiledUserConfigured: scalarSource.hideFiledUserConfigured === true,
    collapsedById,
    pinnedFolderIds: Array.from(pinnedSet),
    customFolders: Array.from(customById.values()),
    sessionFolderOverrides,
    deletedFolderTombstones: mergedTombstones,
    updatedAt: scalarSource.updatedAt
  });
}

function resolveEffectiveScopeStateFromDoc(rootDoc, scopeCtx = {}) {
  const profileKey = scopeCtx.profileKey || 'desktop';
  const sharedScopeKey = scopeCtx.sharedScopeKey || deriveSharedScopeKey({ profileKey });
  const accountScopeKey = scopeCtx.accountScopeKey || deriveScopeKey({ profileKey });
  const shareAcrossAccounts = rootDoc.shareAcrossAccounts !== false;
  if (shareAcrossAccounts) {
    if (Object.hasOwn(rootDoc.scopes, sharedScopeKey)) {
      return {
        scopeKey: sharedScopeKey,
        state: {
          ...normalizeScopeState(rootDoc.scopes[sharedScopeKey]),
          shareAcrossAccounts: true
        }
      };
    }
    return {
      scopeKey: sharedScopeKey,
      state: {
        ...buildMergedSharedScopeFromAccountScopes(rootDoc.scopes, profileKey),
        shareAcrossAccounts: true
      }
    };
  }
  const state = Object.hasOwn(rootDoc.scopes, accountScopeKey)
    ? normalizeScopeState(rootDoc.scopes[accountScopeKey])
    : emptyScopeState();
  return {
    scopeKey: accountScopeKey,
    state: {
      ...state,
      shareAcrossAccounts: false
    }
  };
}

function readRootDocumentSafe(filePath, fsImpl = fs) {
  let exists = false;
  try {
    exists = fsImpl.existsSync(filePath);
  } catch (err) {
    return {
      ok: false,
      exists: false,
      code: 'ERR_FOLDERS_STAT_FAILED',
      error: err?.message || 'stat_failed'
    };
  }
  if (!exists) {
    return { ok: true, exists: false, doc: emptyRootDocument() };
  }
  let stat = null;
  try {
    stat = fsImpl.lstatSync(filePath);
  } catch (err) {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_STAT_FAILED',
      error: err?.message || 'stat_failed'
    };
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_UNSAFE_FILE',
      error: 'Refusing to read non-regular folders file'
    };
  }
  if (stat.size > MAX_JSON_FILE_BYTES) {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_FILE_TOO_LARGE',
      error: 'Folders store exceeds size limit'
    };
  }
  let rawText = '';
  try {
    rawText = fsImpl.readFileSync(filePath, 'utf8');
  } catch (err) {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_READ_FAILED',
      error: err?.message || 'read_failed'
    };
  }
  if (!rawText.trim()) {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_CORRUPT_FILE',
      error: 'Folders store file is empty'
    };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
  } catch {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_CORRUPT_FILE',
      error: 'Folders store JSON is corrupt; refusing to overwrite'
    };
  }
  if (!isPlainObject(parsed) || !isPlainObject(parsed.scopes)) {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_INVALID_SCHEMA',
      error: 'Folders store schema invalid; refusing to overwrite'
    };
  }
  if (
    parsed.schemaVersion !== undefined &&
    Number(parsed.schemaVersion) !== SIDEBAR_FOLDERS_SCHEMA_VERSION
  ) {
    return {
      ok: false,
      exists: true,
      code: 'ERR_FOLDERS_UNSUPPORTED_VERSION',
      error: 'Folders store schema version unsupported; refusing to overwrite'
    };
  }
  const scopes = {};
  for (const [k, v] of Object.entries(parsed.scopes)) {
    const sk = normalizeScopeKey(k);
    if (!sk || sk === '__proto__' || sk === 'constructor' || sk === 'prototype') continue;
    if (!isPlainObject(v)) {
      return {
        ok: false,
        exists: true,
        code: 'ERR_FOLDERS_INVALID_SCHEMA',
        error: 'Folders store scope entry invalid; refusing to overwrite'
      };
    }
    scopes[sk] = normalizeScopeState(v);
  }
  return {
    ok: true,
    exists: true,
    doc: {
      schemaVersion: SIDEBAR_FOLDERS_SCHEMA_VERSION,
      shareAcrossAccounts: parsed.shareAcrossAccounts !== false,
      scopes,
      updatedAt: Number.isFinite(Number(parsed.updatedAt))
        ? Math.trunc(Number(parsed.updatedAt))
        : 0
    }
  };
}

function mutateScopedStateLocked(options, scopeCtxOrKey, mutateFn) {
  const fsImpl = options.fs || fs;
  const filePath = resolveFoldersFilePath(options);
  const stateDir = path.dirname(filePath);
  const isTestMode = (options.env || process.env).AG_METER_TEST_MODE === '1';
  const scopeCtx =
    typeof scopeCtxOrKey === 'string'
      ? { scopeKey: scopeCtxOrKey, accountScopeKey: scopeCtxOrKey, profileKey: options.profileKey || 'desktop' }
      : (scopeCtxOrKey || {});

  try {
    assertSafeWriteTarget(filePath, {
      allowTempOverride: isTestMode,
      stateDir
    });
  } catch (err) {
    return {
      ok: false,
      code: err?.code || 'SANDBOX_VIOLATION',
      error: err?.message || 'Unsafe write target'
    };
  }

  try {
    fsImpl.mkdirSync(stateDir, { recursive: true });
  } catch (err) {
    return { ok: false, code: 'ERR_FOLDERS_MKDIR_FAILED', error: err?.message || 'mkdir_failed' };
  }

  const runInsideLock = () => {
    const readRes = readRootDocumentSafe(filePath, fsImpl);
    if (!readRes.ok) {
      return { ok: false, code: readRes.code, error: readRes.error };
    }
    const rootDoc = readRes.doc;
    const prevDocBackup = readRes.exists ? JSON.parse(JSON.stringify(rootDoc)) : null;
    const nowMs = Date.now();
    const wasShared = rootDoc.shareAcrossAccounts !== false;
    if (scopeCtx.reqForGate) {
      const lockedGate = validateAccountScopeGate(scopeCtx.reqForGate, options, wasShared);
      if (!lockedGate.ok) {
        return lockedGate;
      }
    }
    const profileKey = scopeCtx.profileKey || options.profileKey || 'desktop';
    const sharedScopeKey = scopeCtx.sharedScopeKey || deriveSharedScopeKey({ profileKey });
    const accountScopeKey = scopeCtx.accountScopeKey || scopeCtx.scopeKey || deriveScopeKey({ profileKey });
    let targetScopeKey = scopeCtx.scopeKey || (wasShared ? sharedScopeKey : accountScopeKey);
    let prevScope;

    if (typeof scopeCtx.nextShareAcrossAccounts === 'boolean') {
      const nextShared = scopeCtx.nextShareAcrossAccounts;
      rootDoc.shareAcrossAccounts = nextShared;
      if (!nextShared) {
        targetScopeKey = accountScopeKey;
        if (Object.hasOwn(rootDoc.scopes, targetScopeKey) && isNonEmptyScopeState(rootDoc.scopes[targetScopeKey])) {
          prevScope = normalizeScopeState(rootDoc.scopes[targetScopeKey], nowMs);
        } else if (Object.hasOwn(rootDoc.scopes, sharedScopeKey)) {
          prevScope = normalizeScopeState(rootDoc.scopes[sharedScopeKey], nowMs);
        } else {
          prevScope = buildMergedSharedScopeFromAccountScopes(rootDoc.scopes, profileKey);
        }
      } else {
        targetScopeKey = sharedScopeKey;
        if (!wasShared || !Object.hasOwn(rootDoc.scopes, sharedScopeKey)) {
          prevScope = buildMergedSharedScopeFromAccountScopes(rootDoc.scopes, profileKey, {
            priorityScopeKey: accountScopeKey,
            fallbackToShared: true,
            includeSharedScope: true
          });
        } else {
          prevScope = normalizeScopeState(rootDoc.scopes[sharedScopeKey], nowMs);
        }
      }
    } else if (wasShared) {
      targetScopeKey = sharedScopeKey;
      prevScope = Object.hasOwn(rootDoc.scopes, sharedScopeKey)
        ? normalizeScopeState(rootDoc.scopes[sharedScopeKey], nowMs)
        : buildMergedSharedScopeFromAccountScopes(rootDoc.scopes, profileKey);
    } else {
      targetScopeKey = accountScopeKey;
      prevScope = Object.hasOwn(rootDoc.scopes, accountScopeKey)
        ? normalizeScopeState(rootDoc.scopes[accountScopeKey], nowMs)
        : emptyScopeState();
    }

    const draft = normalizeScopeState(prevScope, nowMs);
    const mutationRes = mutateFn(draft, nowMs);
    if (mutationRes && mutationRes.ok === false) {
      return mutationRes;
    }
    const normalizedNext = normalizeScopeState(draft, nowMs);
    normalizedNext.updatedAt = nowMs;
    rootDoc.schemaVersion = SIDEBAR_FOLDERS_SCHEMA_VERSION;
    rootDoc.shareAcrossAccounts = rootDoc.shareAcrossAccounts !== false;
    rootDoc.scopes[targetScopeKey] = normalizedNext;
    rootDoc.updatedAt = nowMs;
    const serializedBytes = Buffer.byteLength(JSON.stringify(rootDoc, null, 2), 'utf8');
    if (serializedBytes > MAX_JSON_FILE_BYTES) {
      return {
        ok: false,
        code: 'ERR_FOLDERS_FILE_TOO_LARGE',
        error: 'Folders store would exceed size limit'
      };
    }
    if (prevDocBackup && !options.fs) {
      try {
        const backupPath = resolveFoldersBackupPath(filePath);
        assertSafeWriteTarget(backupPath, {
          allowTempOverride: isTestMode,
          stateDir
        });
        safeWriteJsonSync(backupPath, prevDocBackup, { indent: 2 });
      } catch {}
    }
    const wr = safeWriteJsonSync(filePath, rootDoc, { indent: 2 });
    if (wr && wr.ok === false) {
      return {
        ok: false,
        code: wr.code || 'ERR_FOLDERS_WRITE_FAILED',
        error: wr.error || 'write_failed'
      };
    }
    return {
      ok: true,
      scopeKey: targetScopeKey,
      state: {
        ...normalizedNext,
        shareAcrossAccounts: rootDoc.shareAcrossAccounts !== false
      },
      extra: isPlainObject(mutationRes) ? mutationRes : {}
    };
  };

  if (typeof withFileLockSync === 'function' && !options.fs) {
    try {
      return withFileLockSync(`${filePath}.lock`, runInsideLock, {
        timeoutMs: 3000,
        retryDelayMs: 15
      });
    } catch (err) {
      return {
        ok: false,
        code: err?.code || 'ERR_FOLDERS_LOCK_FAILED',
        error: err?.message || 'lock_failed'
      };
    }
  }
  return runInsideLock();
}

function parseVisibleProjectRecord(rawObj) {
  if (!isPlainObject(rawObj)) return null;
  const id = normalizeProjectId(rawObj.id || rawObj.projectId || '');
  if (!id) return null;
  if (
    rawObj.sidecar &&
    isPlainObject(rawObj.sidecar) &&
    String(rawObj.sidecar.sidecarId || '').trim()
  ) {
    return null;
  }
  const resources = Array.isArray(rawObj?.projectResources?.resources)
    ? rawObj.projectResources.resources
    : [];
  const hasLocalFolders = resources.some((res) => {
    const uri = String(res?.folderUri || res?.gitFolder?.folderUri || res?.uri || '').trim();
    return /^file:\/\//i.test(uri) || /^[A-Za-z]:[\\/]/.test(uri) || uri.startsWith('/');
  });
  const isOutsideOfProject = id === OUTSIDE_OF_PROJECT_ID;
  const isCliProject = id === DEFAULT_CLI_PROJECT_ID || rawObj.isCliProject === true;
  const rawName = rawObj.name || rawObj.displayName || '';
  const fallbackName = isOutsideOfProject
    ? 'Outside of project'
    : isCliProject
      ? 'CLI Project'
      : id.slice(0, 8);
  const name = sanitizeDisplayName(rawName, MAX_PROJECT_NAME_LEN, fallbackName);
  return {
    id,
    name,
    isOutsideOfProject,
    isCliProject,
    isWorkspaceOnly: rawObj.isWorkspaceOnly === true,
    hasLocalFolders,
    displayEligible: true,
    rehomeEligible: !isCliProject && !isOutsideOfProject
  };
}

function listVisibleProjectsFromDisk(options = {}) {
  const fsImpl = options.fs || fs;
  const projectsConfigDir = resolveProjectsConfigDir(options);
  const byId = new Map();
  let projectsOk = true;
  let projectsError = '';

  let exists = false;
  try {
    exists = Boolean(projectsConfigDir && fsImpl.existsSync(projectsConfigDir));
  } catch (err) {
    projectsOk = false;
    projectsError = err?.message || 'projects_dir_stat_failed';
  }

  if (exists) {
    let entries = [];
    try {
      entries = fsImpl.readdirSync(projectsConfigDir);
    } catch (err) {
      projectsOk = false;
      projectsError = err?.message || 'projects_dir_read_failed';
    }
    for (const fileName of entries) {
      if (typeof fileName !== 'string' || !fileName.endsWith('.json')) continue;
      const fullPath = path.join(projectsConfigDir, fileName);
      let rawText = '';
      try {
        const st = fsImpl.lstatSync(fullPath);
        if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_JSON_FILE_BYTES) continue;
        rawText = fsImpl.readFileSync(fullPath, 'utf8');
      } catch {
        continue;
      }
      if (!rawText.trim()) continue;
      let parsed = null;
      try {
        parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
      } catch {
        continue;
      }
      const rec = parseVisibleProjectRecord(parsed);
      if (rec) byId.set(rec.id, rec);
    }
  }

  byId.set(OUTSIDE_OF_PROJECT_ID, {
    id: OUTSIDE_OF_PROJECT_ID,
    name: 'Outside of project',
    isOutsideOfProject: true,
    isCliProject: false,
    isWorkspaceOnly: false,
    hasLocalFolders: false,
    displayEligible: true,
    rehomeEligible: true
  });

  const projects = Array.from(byId.values()).sort((a, b) => {
    if (a.isOutsideOfProject !== b.isOutsideOfProject) return a.isOutsideOfProject ? 1 : -1;
    if (a.isCliProject !== b.isCliProject) return a.isCliProject ? 1 : -1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return {
    ok: projectsOk,
    error: projectsError,
    projects
  };
}

function validateAccountScopeGate(req, options = {}, shareAcrossAccounts = true) {
  if (options.switchInProgress === true) {
    return {
      ok: false,
      code: 'ERR_ACCOUNT_SWITCH_IN_PROGRESS',
      error: 'Account switch is in progress; folder write paused'
    };
  }
  const reqScope = stripControlChars(req.accountScopeKey || '').trim();
  const backendScope = stripControlChars(options.backendAccountScopeKey || '').trim();
  const enforceIsolation = shareAcrossAccounts === false || req.shareAcrossAccounts === false;
  if (
    enforceIsolation &&
    reqScope &&
    backendScope &&
    normalizeScopeKey(reqScope) !== normalizeScopeKey(backendScope)
  ) {
    return {
      ok: false,
      code: 'ERR_ACCOUNT_SCOPE_MISMATCH',
      error: 'Account scope changed; refusing stale folder write'
    };
  }
  const profileKey = options.profileKey || 'desktop';
  const accountScopeKey = deriveScopeKey({
    profileKey,
    accountScopeKey: backendScope || reqScope
  });
  const sharedScopeKey = deriveSharedScopeKey({ profileKey });
  const action = String(req.action || 'load')
    .trim()
    .toLowerCase();
  const targetShared =
    action === 'save_state' && typeof req.shareAcrossAccounts === 'boolean'
      ? req.shareAcrossAccounts
      : shareAcrossAccounts !== false;
  return {
    ok: true,
    profileKey,
    scopeKey: targetShared ? sharedScopeKey : accountScopeKey,
    sharedScopeKey,
    accountScopeKey,
    shareAcrossAccounts: targetShared
  };
}

function buildSafeClientError(code, message) {
  return {
    ok: false,
    code: String(code || 'ERR_SIDEBAR_FOLDERS_FAILED'),
    error: stripControlChars(message || 'sidebar_folders_failed').slice(0, 240)
  };
}

function sanitizeFoldersResponseForClient(res, opts = {}) {
  if (!isPlainObject(res)) {
    return buildSafeClientError(
      'ERR_SIDEBAR_FOLDERS_FAILED',
      opts.fallbackError || 'sidebar_folders_failed'
    );
  }
  const out = { ok: res.ok === true };
  if (typeof res.action === 'string') out.action = res.action;
  if (typeof res.scopeKey === 'string') out.scopeKey = res.scopeKey;
  if (res.ok === true) {
    if (isPlainObject(res.state)) out.state = res.state;
    if (Array.isArray(res.projects)) out.projects = res.projects;
    if (typeof res.projectsOk === 'boolean') out.projectsOk = res.projectsOk;
    if (typeof res.projectsError === 'string' && res.projectsError) {
      out.projectsError = stripControlChars(res.projectsError).slice(0, 180);
    }
    if (isPlainObject(res.folder)) out.folder = res.folder;
    if (typeof res.folderId === 'string') out.folderId = res.folderId;
    if (typeof res.conversationId === 'string') out.conversationId = res.conversationId;
    if (typeof res.projectId === 'string') out.projectId = res.projectId;
    if (typeof res.assigned === 'boolean') out.assigned = res.assigned;
    if (typeof res.assignError === 'string' && res.assignError) {
      out.assignError = stripControlChars(res.assignError).slice(0, 180);
    }
    if (typeof res.remapped === 'boolean') out.remapped = res.remapped;
    if (typeof res.prunedCount === 'number') out.prunedCount = res.prunedCount;
    if (typeof res.restoredFromBackup === 'boolean') out.restoredFromBackup = res.restoredFromBackup;
  } else {
    out.code = typeof res.code === 'string' ? res.code : 'ERR_SIDEBAR_FOLDERS_FAILED';
    out.error = stripControlChars(
      res.error || opts.fallbackError || 'sidebar_folders_failed'
    ).slice(0, 240);
    if (res.backupAvailable === true) out.backupAvailable = true;
  }
  return out;
}

function extractWorkspaceUrisFromProjectFile(options, projectId) {
  if (!projectId || projectId === OUTSIDE_OF_PROJECT_ID) return [];
  const fsImpl = options.fs || fs;
  const projectsConfigDir = resolveProjectsConfigDir(options);
  let entries = [];
  try {
    if (!fsImpl.existsSync(projectsConfigDir)) return [];
    entries = fsImpl.readdirSync(projectsConfigDir);
  } catch {
    return [];
  }
  for (const fileName of entries) {
    if (typeof fileName !== 'string' || !fileName.endsWith('.json')) continue;
    const fullPath = path.join(projectsConfigDir, fileName);
    let parsed = null;
    try {
      const st = fsImpl.lstatSync(fullPath);
      if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_JSON_FILE_BYTES) continue;
      const rawText = fsImpl.readFileSync(fullPath, 'utf8');
      if (!rawText.trim()) continue;
      parsed = JSON.parse(rawText.replace(/^\uFEFF/, ''));
    } catch {
      continue;
    }
    if (
      !isPlainObject(parsed) ||
      normalizeProjectId(parsed.id || parsed.projectId || '') !== projectId
    )
      continue;
    const resources = Array.isArray(parsed?.projectResources?.resources)
      ? parsed.projectResources.resources
      : Array.isArray(parsed?.resources)
        ? parsed.resources
        : [];
    const out = [];
    for (const r of resources) {
      const rawUri = String(
        r?.folderUri || r?.gitFolder?.folderUri || r?.uri || r?.path || ''
      ).trim();
      if (!rawUri) continue;
      if (/^file:\/\//i.test(rawUri)) {
        out.push(rawUri);
      } else if (path.isAbsolute(rawUri)) {
        try {
          out.push(pathToFileURL(rawUri).href);
        } catch {}
      }
    }
    return out;
  }
  return [];
}

async function dispatchSidebarFoldersAction(payload = {}, options = {}) {
  if (options.invalidTestStateDir || options.invalidTestProjectsDir) {
    return buildSafeClientError(
      'SANDBOX_VIOLATION',
      'Test override path must be inside temp directory'
    );
  }
  const req =
    options.clientRequest === true
      ? stripUntrustedFolderRequestFields(payload)
      : isPlainObject(payload)
        ? payload
        : {};
  const action = String(req.action || 'load')
    .trim()
    .toLowerCase();

  if (options.clientRequest === true && !CLIENT_ALLOWED_FOLDER_ACTIONS.has(action)) {
    return buildSafeClientError(
      'ERR_UNSUPPORTED_FOLDER_ACTION',
      `Unsupported folder action: ${action}`
    );
  }

  const fsImpl = options.fs || fs;
  const filePath = resolveFoldersFilePath(options);
  const backupPath = resolveFoldersBackupPath(filePath);
  const preReadRes = readRootDocumentSafe(filePath, fsImpl);
  if (action === 'restore_from_backup') {
    const stateDir = path.dirname(filePath);
    const isTestMode = (options.env || process.env).AG_METER_TEST_MODE === '1';
    try {
      assertSafeWriteTarget(filePath, { allowTempOverride: isTestMode, stateDir });
      assertSafeWriteTarget(backupPath, { allowTempOverride: isTestMode, stateDir });
    } catch (err) {
      return {
        ...buildSafeClientError(err?.code || 'SANDBOX_VIOLATION', err?.message || 'Unsafe write target'),
        action
      };
    }
    const runRestore = () => {
      const bakRes = readRootDocumentSafe(backupPath, fsImpl);
      if (!bakRes.ok || !bakRes.exists) {
        return {
          ...buildSafeClientError('ERR_FOLDERS_BACKUP_UNAVAILABLE', 'No valid folders backup available'),
          action
        };
      }
      const gate = validateAccountScopeGate(req, options, bakRes.doc.shareAcrossAccounts !== false);
      if (!gate.ok) return { ...gate, action };
      const curRead = readRootDocumentSafe(filePath, fsImpl);
      if (!curRead.ok && curRead.exists) {
        try {
          const corruptCopyPath = `${filePath}.corrupt.${Date.now()}`;
          assertSafeWriteTarget(corruptCopyPath, { allowTempOverride: isTestMode, stateDir });
          fsImpl.copyFileSync(filePath, corruptCopyPath);
        } catch {}
      }
      const wr = safeWriteJsonSync(filePath, bakRes.doc, { indent: 2 });
      if (wr && wr.ok === false) {
        return {
          ...buildSafeClientError(wr.code || 'ERR_FOLDERS_WRITE_FAILED', wr.error || 'write_failed'),
          action
        };
      }
      const resolved = resolveEffectiveScopeStateFromDoc(bakRes.doc, gate);
      const projRes = listVisibleProjectsFromDisk(options);
      return {
        ok: true,
        action,
        restoredFromBackup: true,
        scopeKey: resolved.scopeKey,
        state: resolved.state,
        projects: projRes.projects,
        projectsOk: projRes.ok
      };
    };
    if (typeof withFileLockSync === 'function' && !options.fs) {
      try {
        return withFileLockSync(`${filePath}.lock`, runRestore, { timeoutMs: 3000, retryDelayMs: 15 });
      } catch (err) {
        return { ...buildSafeClientError(err?.code || 'ERR_FOLDERS_LOCK_FAILED', err?.message || 'lock_failed'), action };
      }
    }
    return runRestore();
  }
  if (!preReadRes.ok && options.switchInProgress !== true) {
    const bakCheck = action === 'load' ? readRootDocumentSafe(backupPath, fsImpl) : null;
    const backupAvailable = Boolean(bakCheck && bakCheck.ok && bakCheck.exists);
    return {
      ok: false,
      action,
      code: preReadRes.code,
      error: preReadRes.error,
      ...(backupAvailable ? { backupAvailable: true } : {})
    };
  }
  const storedShareAcrossAccounts = preReadRes.ok ? preReadRes.doc.shareAcrossAccounts !== false : true;
  const scopeGate = validateAccountScopeGate(req, options, storedShareAcrossAccounts);
  if (!scopeGate.ok) {
    return { ...scopeGate, action };
  }
  const { scopeKey } = scopeGate;
  const scopeCtx = {
    profileKey: scopeGate.profileKey,
    scopeKey: scopeGate.scopeKey,
    sharedScopeKey: scopeGate.sharedScopeKey,
    accountScopeKey: scopeGate.accountScopeKey,
    reqForGate: req,
    ...(action === 'save_state' && typeof req.shareAcrossAccounts === 'boolean'
      ? { nextShareAcrossAccounts: req.shareAcrossAccounts }
      : {})
  };

  if (action === 'load') {
    const projRes = listVisibleProjectsFromDisk(options);
    const resolved = resolveEffectiveScopeStateFromDoc(preReadRes.doc, scopeCtx);
    return {
      ok: true,
      action: 'load',
      scopeKey: resolved.scopeKey,
      state: resolved.state,
      projects: projRes.projects,
      projectsOk: projRes.ok,
      ...(projRes.error ? { projectsError: projRes.error } : {})
    };
  }

  if (action === 'save_state') {
    const mut = mutateScopedStateLocked(options, scopeCtx, (draft) => {
      if (typeof req.sectionCollapsed === 'boolean') {
        draft.sectionCollapsed = req.sectionCollapsed;
      }
      if (typeof req.hideEmptyProjects === 'boolean') {
        draft.hideEmptyProjects = req.hideEmptyProjects;
      }
      if (typeof req.showUnassignedFolder === 'boolean') {
        draft.showUnassignedFolder = req.showUnassignedFolder;
      }
      if (typeof req.hideFiledFromNativeList === 'boolean') {
        draft.hideFiledFromNativeList = req.hideFiledFromNativeList;
        draft.hideFiledUserConfigured = true;
      }
      if (isPlainObject(req.collapsedPatch)) {
        for (const [k, v] of Object.entries(req.collapsedPatch)) {
          const id = normalizeProjectId(k) || normalizeFolderId(k);
          if (!id || typeof v !== 'boolean') continue;
          draft.collapsedById[id] = v;
        }
      }
      if (typeof req.togglePinId === 'string') {
        const pinId = normalizeProjectId(req.togglePinId) || normalizeFolderId(req.togglePinId);
        if (pinId) {
          const idx = draft.pinnedFolderIds.indexOf(pinId);
          if (idx >= 0) draft.pinnedFolderIds.splice(idx, 1);
          else if (draft.pinnedFolderIds.length < MAX_PINNED_FOLDER_ENTRIES) {
            draft.pinnedFolderIds.push(pinId);
          }
        }
      }
      return { ok: true };
    });
    if (!mut.ok) return { ...mut, action, scopeKey };
    return { ok: true, action, scopeKey: mut.scopeKey || scopeKey, state: mut.state };
  }

  if (action === 'upsert_custom_folder') {
    const name = sanitizeDisplayName(req.name, MAX_FOLDER_NAME_LEN, '');
    if (!name) {
      return {
        ...buildSafeClientError('ERR_INVALID_FOLDER_NAME', 'Folder name is required'),
        action,
        scopeKey
      };
    }
    const rawId = req.id ? normalizeFolderId(req.id) : '';
    if (req.id && !rawId) {
      return {
        ...buildSafeClientError('ERR_INVALID_FOLDER_ID', 'Invalid folder id'),
        action,
        scopeKey
      };
    }
    const rawParent = req.parentProjectId ? normalizeProjectId(req.parentProjectId) : '';
    const parentProjectId = rawParent && rawParent !== OUTSIDE_OF_PROJECT_ID ? rawParent : '';
    const color = FOLDER_COLOR_TOKENS.includes(req.color) ? req.color : 'default';

    const mut = mutateScopedStateLocked(options, scopeCtx, (draft, nowMs) => {
      if (rawId) {
        const existing = draft.customFolders.find((f) => f.id === rawId);
        if (!existing) {
          return buildSafeClientError('ERR_FOLDER_NOT_FOUND', 'Custom folder not found');
        }
        existing.name = name;
        existing.color = color;
        if (req.parentProjectId !== undefined) existing.parentProjectId = parentProjectId;
        existing.updatedAt = nowMs;
        return { ok: true, folder: { ...existing } };
      }
      if (draft.customFolders.length >= MAX_CUSTOM_FOLDERS) {
        return buildSafeClientError(
          'ERR_FOLDER_LIMIT_REACHED',
          `Maximum ${MAX_CUSTOM_FOLDERS} custom folders reached`
        );
      }
      const nextFolder = {
        id: generateFolderId(),
        name,
        parentProjectId,
        color,
        order: draft.customFolders.length,
        createdAt: nowMs,
        updatedAt: nowMs
      };
      draft.customFolders.push(nextFolder);
      return { ok: true, folder: nextFolder };
    });
    if (!mut.ok) return { ...mut, action, scopeKey };
    return {
      ok: true,
      action,
      scopeKey: mut.scopeKey || scopeKey,
      state: mut.state,
      folder: mut.extra.folder
    };
  }

  if (action === 'delete_custom_folder') {
    const folderId = normalizeFolderId(req.id || req.folderId);
    if (!folderId) {
      return {
        ...buildSafeClientError('ERR_INVALID_FOLDER_ID', 'Invalid folder id'),
        action,
        scopeKey
      };
    }
    const mut = mutateScopedStateLocked(options, scopeCtx, (draft, nowMs) => {
      const idx = draft.customFolders.findIndex((f) => f.id === folderId);
      if (idx < 0) {
        return buildSafeClientError('ERR_FOLDER_NOT_FOUND', 'Custom folder not found');
      }
      draft.customFolders.splice(idx, 1);
      draft.pinnedFolderIds = draft.pinnedFolderIds.filter((id) => id !== folderId);
      delete draft.collapsedById[folderId];
      for (const [cid, mappedId] of Object.entries(draft.sessionFolderOverrides)) {
        if (mappedId === folderId) delete draft.sessionFolderOverrides[cid];
      }
      if (!isPlainObject(draft.deletedFolderTombstones)) draft.deletedFolderTombstones = {};
      draft.deletedFolderTombstones[folderId] = nowMs;
      return { ok: true, folderId };
    });
    if (!mut.ok) return { ...mut, action, scopeKey };
    return { ok: true, action, scopeKey: mut.scopeKey || scopeKey, state: mut.state, folderId };
  }

  if (action === 'assign_session') {
    const cascadeId = normalizeCascadeId(req.cascadeId || req.sessionId);
    const rawTarget = req.folderId || req.targetId || req.projectId || '';
    const folderId = normalizeFolderId(rawTarget);
    const projectId = folderId ? '' : normalizeProjectId(rawTarget);
    if (!cascadeId) {
      return {
        ...buildSafeClientError('ERR_INVALID_SESSION_ID', 'Invalid conversation id'),
        action,
        scopeKey
      };
    }
    if (!folderId && !projectId) {
      return {
        ...buildSafeClientError('ERR_INVALID_FOLDER_ID', 'Invalid target folder or project id'),
        action,
        scopeKey
      };
    }
    const targetId = folderId || projectId;
    if (projectId && projectId !== OUTSIDE_OF_PROJECT_ID) {
      const projRes = listVisibleProjectsFromDisk(options);
      if (!projRes.projects.some((p) => p.id === projectId && !p.isOutsideOfProject)) {
        return {
          ...buildSafeClientError(
            'ERR_PROJECT_NOT_FOUND',
            'Target project not found or is internal sidecar project'
          ),
          action,
          scopeKey
        };
      }
    }
    const mut = mutateScopedStateLocked(options, scopeCtx, (draft) => {
      if (folderId && !draft.customFolders.some((f) => f.id === folderId)) {
        return buildSafeClientError('ERR_FOLDER_NOT_FOUND', 'Target custom folder does not exist');
      }
      if (
        !Object.hasOwn(draft.sessionFolderOverrides, cascadeId) &&
        Object.keys(draft.sessionFolderOverrides).length >= MAX_SESSION_OVERRIDES
      ) {
        let evicted = false;
        if (targetId !== OUTSIDE_OF_PROJECT_ID) {
          for (const [existingCid, existingTarget] of Object.entries(draft.sessionFolderOverrides)) {
            if (existingTarget === OUTSIDE_OF_PROJECT_ID) {
              delete draft.sessionFolderOverrides[existingCid];
              evicted = true;
              break;
            }
          }
        }
        if (!evicted) {
          return buildSafeClientError('ERR_OVERRIDE_LIMIT_REACHED', 'Too many assigned sessions');
        }
      }
      draft.sessionFolderOverrides[cascadeId] = targetId;
      return { ok: true };
    });
    if (!mut.ok) return { ...mut, action, scopeKey };
    return { ok: true, action, scopeKey: mut.scopeKey || scopeKey, state: mut.state };
  }

  if (action === 'unassign_session') {
    const cascadeId = normalizeCascadeId(req.cascadeId || req.sessionId);
    if (!cascadeId) {
      return {
        ...buildSafeClientError('ERR_INVALID_SESSION_ID', 'Invalid conversation id'),
        action,
        scopeKey
      };
    }
    const mut = mutateScopedStateLocked(options, scopeCtx, (draft) => {
      delete draft.sessionFolderOverrides[cascadeId];
      return { ok: true };
    });
    if (!mut.ok) return { ...mut, action, scopeKey };
    return { ok: true, action, scopeKey: mut.scopeKey || scopeKey, state: mut.state };
  }

  if (action === 'prune_sessions') {
    const rawList = Array.isArray(req.sessionIds) ? req.sessionIds : [];
    const cleanIds = [];
    const seen = new Set();
    for (const item of rawList) {
      const cid = normalizeCascadeId(item);
      if (cid && !seen.has(cid)) {
        seen.add(cid);
        cleanIds.push(cid);
      }
    }
    if (cleanIds.length === 0) {
      const resolved = resolveEffectiveScopeStateFromDoc(preReadRes.doc, scopeCtx);
      return { ok: true, action, scopeKey: resolved.scopeKey, state: resolved.state, prunedCount: 0 };
    }
    const mut = mutateScopedStateLocked(options, scopeCtx, (draft) => {
      let prunedCount = 0;
      for (const cid of cleanIds) {
        if (Object.hasOwn(draft.sessionFolderOverrides, cid)) {
          delete draft.sessionFolderOverrides[cid];
          prunedCount += 1;
        }
      }
      return { ok: true, prunedCount };
    });
    if (!mut.ok) return { ...mut, action, scopeKey };
    return {
      ok: true,
      action,
      scopeKey: mut.scopeKey || scopeKey,
      state: mut.state,
      prunedCount: Number(mut.extra.prunedCount) || 0
    };
  }

  if (action === 'remap_session') {
    const oldId = normalizeCascadeId(req.oldSessionId || req.oldCascadeId);
    const newId = normalizeCascadeId(req.newSessionId || req.newCascadeId);
    if (!oldId || !newId) {
      return {
        ...buildSafeClientError('ERR_INVALID_SESSION_ID', 'Invalid remap conversation ids'),
        action,
        scopeKey
      };
    }
    const virtualOnly = req.virtualOnly === true;
    const mut = mutateScopedStateLocked(options, scopeCtx, (draft) => {
      if (!Object.hasOwn(draft.sessionFolderOverrides, oldId)) {
        return { ok: true, remapped: false };
      }
      const fldId = draft.sessionFolderOverrides[oldId];
      const isVirtualTarget = Boolean(normalizeFolderId(fldId));
      if (virtualOnly && !isVirtualTarget) {
        if (req.keepOld !== true) {
          delete draft.sessionFolderOverrides[oldId];
        }
        return { ok: true, remapped: false };
      }
      if (!Object.hasOwn(draft.sessionFolderOverrides, newId)) {
        draft.sessionFolderOverrides[newId] = fldId;
      }
      if (req.keepOld !== true) {
        delete draft.sessionFolderOverrides[oldId];
      }
      return { ok: true, remapped: true };
    });
    if (!mut.ok) return { ...mut, action, scopeKey };
    return {
      ok: true,
      action,
      scopeKey: mut.scopeKey || scopeKey,
      state: mut.state,
      remapped: mut.extra.remapped === true
    };
  }

  if (action === 'create_conversation') {
    const requestedProjectId = normalizeProjectId(req.projectId || '') || OUTSIDE_OF_PROJECT_ID;
    const requestedFolderId = req.folderId ? normalizeFolderId(req.folderId) : '';
    if (req.folderId && !requestedFolderId) {
      return {
        ...buildSafeClientError('ERR_INVALID_FOLDER_ID', 'Invalid folder id'),
        action,
        scopeKey
      };
    }

    const projRes = listVisibleProjectsFromDisk(options);
    const targetProject = projRes.projects.find((p) => p.id === requestedProjectId);
    if (!targetProject) {
      return {
        ...buildSafeClientError(
          'ERR_PROJECT_NOT_FOUND',
          'Target project not found or is internal sidecar project'
        ),
        action,
        scopeKey
      };
    }

    if (requestedFolderId) {
      const readRes = readRootDocumentSafe(filePath, fsImpl);
      if (!readRes.ok) {
        return { ...buildSafeClientError(readRes.code, readRes.error), action, scopeKey };
      }
      const currentScope = resolveEffectiveScopeStateFromDoc(readRes.doc, scopeCtx).state;
      if (!currentScope.customFolders.some((f) => f.id === requestedFolderId)) {
        return {
          ...buildSafeClientError('ERR_FOLDER_NOT_FOUND', 'Target custom folder does not exist'),
          action,
          scopeKey
        };
      }
    }

    const lsApi = options.lsApi || null;
    if (!lsApi || typeof lsApi.call !== 'function') {
      return {
        ...buildSafeClientError(
          'ERR_LS_UNAVAILABLE',
          'Local Antigravity language server is unavailable'
        ),
        action,
        scopeKey
      };
    }

    let newSessionId = '';
    try {
      const { PureRpcCleanHandoffDriver } = require('./rehome-drivers');
      const wsUris = targetProject.isOutsideOfProject
        ? []
        : extractWorkspaceUrisFromProjectFile(options, targetProject.id);
      const createRes = await PureRpcCleanHandoffDriver.createNativeSession(lsApi, {
        targetProjectId: targetProject.id,
        workspaceUris: wsUris,
        isOutsideOfProject: targetProject.isOutsideOfProject
      });
      newSessionId = normalizeCascadeId(createRes?.newSessionId || '');
      if (!newSessionId) {
        return {
          ...buildSafeClientError(
            'ERR_CREATE_CONVERSATION_FAILED',
            'StartCascade returned empty conversation id'
          ),
          action,
          scopeKey
        };
      }
    } catch (err) {
      return {
        ...buildSafeClientError(
          err?.code || 'ERR_CREATE_CONVERSATION_FAILED',
          err?.message || 'Failed to create conversation'
        ),
        action,
        scopeKey
      };
    }

    let assigned = false;
    let assignError = '';
    let nextState = undefined;
    let effectiveScopeKey = scopeKey;
    if (requestedFolderId) {
      const assignMut = mutateScopedStateLocked(options, scopeCtx, (draft) => {
        if (!draft.customFolders.some((f) => f.id === requestedFolderId)) {
          return buildSafeClientError(
            'ERR_FOLDER_NOT_FOUND',
            'Target folder was removed during creation'
          );
        }
        if (
          !Object.hasOwn(draft.sessionFolderOverrides, newSessionId) &&
          Object.keys(draft.sessionFolderOverrides).length >= MAX_SESSION_OVERRIDES
        ) {
          return buildSafeClientError(
            'ERR_LIMIT_EXCEEDED',
            `Maximum ${MAX_SESSION_OVERRIDES} folder assignments reached`
          );
        }
        draft.sessionFolderOverrides[newSessionId] = requestedFolderId;
        return { ok: true };
      });
      if (assignMut.ok) {
        assigned = true;
        nextState = assignMut.state;
        effectiveScopeKey = assignMut.scopeKey || scopeKey;
      } else {
        assignError = assignMut.error || 'Failed to assign newly created conversation to folder';
      }
    }

    return {
      ok: true,
      action,
      scopeKey: effectiveScopeKey,
      conversationId: newSessionId,
      projectId: targetProject.id,
      ...(requestedFolderId ? { folderId: requestedFolderId, assigned } : { assigned: false }),
      ...(assignError ? { assignError } : {}),
      ...(nextState ? { state: nextState } : {})
    };
  }

  return buildSafeClientError(
    'ERR_UNSUPPORTED_FOLDER_ACTION',
    `Unsupported folder action: ${action}`
  );
}

module.exports = {
  SIDEBAR_FOLDERS_FILENAME,
  SIDEBAR_FOLDERS_SCHEMA_VERSION,
  OUTSIDE_OF_PROJECT_ID,
  DEFAULT_CLI_PROJECT_ID,
  FOLDER_COLOR_TOKENS,
  CLIENT_ALLOWED_FOLDER_ACTIONS,
  stripUntrustedFolderRequestFields,
  resolveRuntimeFolderOptions,
  resolveFoldersFilePath,
  resolveFoldersBackupPath,
  resolveProjectsConfigDir,
  deriveScopeKey,
  deriveSharedScopeKey,
  hasUserConfiguredSidebarFoldersData,
  buildMergedSharedScopeFromAccountScopes,
  normalizeScopeKey,
  normalizeScopeState,
  emptyScopeState,
  listVisibleProjectsFromDisk,
  sanitizeFoldersResponseForClient,
  dispatchSidebarFoldersAction
};
