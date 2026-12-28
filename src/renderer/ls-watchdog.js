const {
  LS_WATCHDOG_DEFAULTS,
  matchRendererLsConsoleFreezeMessage,
  extractWsFrameWatchdogProcedure,
  createLsWatchdogController
} = (function () {
  'use strict';

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const LS_WATCHDOG_DEFAULTS = Object.freeze({
    firstProbeMs: 20000,
    confirmThresholdMs: 40000,
    modelWaitStallThresholdMs: 75000,
    probeCooldownMs: 15000,
    wakeGapMs: 15000,
    sendSlaMs: 25000,
    trajectoryLoadStallMs: 12000,
    trajectoryLoadProbeCooldownMs: 15000,
    fleetBgStallMs: 45000,
    fleetBgProbeCooldownMs: 30000,
    dismissSuppressMs: 120000,
    wsInFlightTtlMs: 45000,
    pendingSendMaxAgeMs: 300000,
    ws1006StormWindowMs: 30000,
    ws1006StormThreshold: 3,
    maxTrackedCascades: 64,
    maxPendingSends: 32
  });

  function normalizeCascadeId(raw) {
    const s = String(raw || '').trim().toLowerCase();
    return UUID_RE.test(s) ? s : '';
  }

  function sanitizeExtractedWsProcedure(rawVal, fieldName = '') {
    if (typeof rawVal !== 'string') return '';
    const trimmed = rawVal.trim();
    if (!trimmed || trimmed.length > 256) return '';
    if (fieldName === 'path') {
      if (/\.(?:js|mjs|cjs|ts|tsx|jsx|json|py|rs|md|css|html|txt|log|yml|yaml|toml|sh|ps1|bat)$/i.test(trimmed)) {
        return '';
      }
      const looksRpcPath = /^\/[A-Za-z0-9_.]+\/[A-Za-z][A-Za-z0-9_]*$/.test(trimmed)
        || /^\/?(?:StartCascade|SendUserCascadeMessage|CancelCascadeInvocation|CancelCascade|AbortCascade|DeleteQueued[A-Za-z]*|RemoveQueued[A-Za-z]*)$/.test(trimmed);
      return looksRpcPath ? trimmed : '';
    }
    return trimmed;
  }

  function extractProcedureFromEnvelopeObj(obj) {
    if (!obj || typeof obj !== 'object') return '';
    const topType = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
    if (topType === 'data' || topType === 'end' || topType === 'pong' || topType === 'ping' || topType === 'file_change') {
      return '';
    }
    const candidates = [
      ['procedure', obj.procedure],
      ['method', obj.method],
      ['rpc', obj.rpc],
      ['path', obj.path],
      ['procedure', obj.request?.procedure],
      ['method', obj.request?.method],
      ['procedure', obj.header?.procedure],
      ['procedure', obj.headers?.procedure]
    ];
    for (const [key, val] of candidates) {
      const safe = sanitizeExtractedWsProcedure(val, key);
      if (safe) return safe;
    }
    return '';
  }

  function extractCascadeIdFromEnvelopeObj(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 4) return '';
    const directKeys = ['cascadeId', 'cascade_id', 'conversationId', 'conversation_id', 'sessionId', 'session_id'];
    for (const k of directKeys) {
      if (typeof obj[k] === 'string' && obj[k].trim()) {
        const norm = normalizeCascadeId(obj[k]);
        if (norm) return norm;
      }
    }
    const nestedKeys = ['payload', 'request', 'params', 'data', 'body', 'metadata'];
    for (const nk of nestedKeys) {
      if (obj[nk] && typeof obj[nk] === 'object') {
        const nested = extractCascadeIdFromEnvelopeObj(obj[nk], depth + 1);
        if (nested) return nested;
      }
    }
    return '';
  }

  function decodeBytesToJsonText(bytes, maxBytes = 512 * 1024) {
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > maxBytes || typeof TextDecoder !== 'function') {
      return '';
    }
    if (bytes.byteLength >= 5) {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const flags = view.getUint8(0);
      const declaredLen = view.getUint32(1, false);
      if ((flags & 1) === 0 && (flags === 0 || flags === 2) && declaredLen > 0 && bytes.byteLength === 5 + declaredLen) {
        try {
          return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(5, 5 + declaredLen));
        } catch { }
      }
    }
    let firstNonWs = 0;
    while (firstNonWs < bytes.byteLength && firstNonWs < 32 && (bytes[firstNonWs] === 0x20 || bytes[firstNonWs] === 0x09 || bytes[firstNonWs] === 0x0a || bytes[firstNonWs] === 0x0d)) {
      firstNonWs += 1;
    }
    if (firstNonWs < bytes.byteLength && bytes[firstNonWs] === 0x7b) {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch { }
    }
    return '';
  }

  function extractWsFrameWatchdogProcedure(rawBody, urlFallback = '', unpackFn = null) {
    let procedure = '';
    let cascadeId = '';
    let streamId = '';
    let frameType = '';
    let parsedJsonDone = false;
    const absorbEnvelopeMeta = (obj) => {
      if (!obj || typeof obj !== 'object') return;
      if (!streamId && (typeof obj.streamId === 'string' || typeof obj.streamId === 'number')) {
        const s = String(obj.streamId).trim();
        if (s && s.length <= 128) streamId = s;
      }
      if (!frameType && typeof obj.type === 'string') {
        const ft = obj.type.trim().toLowerCase();
        if (ft === 'start' || ft === 'cancel' || ft === 'data' || ft === 'end') frameType = ft;
      }
    };
    try {
      if (typeof unpackFn === 'function' && rawBody) {
        const unpacked = unpackFn(rawBody, { channel: 'ws_frame', urlOrProcedure: String(urlFallback || '') });
        if (unpacked && typeof unpacked === 'object') {
          const payloadObj = unpacked.payload && typeof unpacked.payload === 'object' ? unpacked.payload : null;
          absorbEnvelopeMeta(unpacked.envelope);
          absorbEnvelopeMeta(unpacked);
          // For json_string / raw_binary_json / connect_envelope (e.g. {streamId, type:"cancel"} or payload-less StartCascade),
          // unpackTransportPayload places the envelope object directly in unpacked.payload with no unpacked.envelope.
          if (!unpacked.envelope && payloadObj) {
            absorbEnvelopeMeta(payloadObj);
          }
          if (typeof unpacked.procedure === 'string' && unpacked.procedure.trim()) {
            procedure = sanitizeExtractedWsProcedure(unpacked.procedure, 'procedure');
          }
          if (!procedure && unpacked.envelope && typeof unpacked.envelope === 'object') {
            procedure = extractProcedureFromEnvelopeObj(unpacked.envelope);
          }
          if (!procedure && payloadObj) {
            procedure = extractProcedureFromEnvelopeObj(payloadObj);
          }
          cascadeId = extractCascadeIdFromEnvelopeObj(payloadObj)
            || extractCascadeIdFromEnvelopeObj(unpacked.envelope)
            || normalizeCascadeId(unpacked.protoMeta?.cascadeId || '');
          if (
            unpacked.format === 'ws_lcc_json'
            || unpacked.format === 'ws_lcc_json_binary'
            || unpacked.format === 'json_string'
            || unpacked.format === 'connect_envelope'
            || unpacked.format === 'raw_binary_json'
          ) {
            parsedJsonDone = true;
          }
        }
      }
    } catch { }

    if (!parsedJsonDone && (!procedure || !cascadeId || !streamId) && rawBody) {
      try {
        const MAX_JSON_PARSE_BYTES = 512 * 1024;
        let text = '';
        let isBinary = false;
        const tryParseJsonText = (candidateText) => {
          if (!candidateText) return false;
          const trimmed = candidateText.trim();
          if (!(trimmed.startsWith('{') && trimmed.endsWith('}'))) return false;
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed && typeof parsed === 'object') {
              absorbEnvelopeMeta(parsed);
              if (!procedure) procedure = extractProcedureFromEnvelopeObj(parsed);
              if (!cascadeId) cascadeId = extractCascadeIdFromEnvelopeObj(parsed);
              parsedJsonDone = true;
              return true;
            }
          } catch { }
          return false;
        };

        if (typeof rawBody === 'string') {
          if (rawBody.length <= MAX_JSON_PARSE_BYTES) {
            tryParseJsonText(rawBody);
          }
          if (!parsedJsonDone) {
            text = rawBody.length > 4096 ? rawBody.slice(0, 4096) : rawBody;
          }
        } else if (rawBody instanceof Uint8Array || rawBody instanceof ArrayBuffer || ArrayBuffer.isView?.(rawBody)) {
          isBinary = true;
          const bytes = rawBody instanceof Uint8Array
            ? rawBody
            : (rawBody instanceof ArrayBuffer ? new Uint8Array(rawBody) : new Uint8Array(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength));
          const decodedJson = decodeBytesToJsonText(bytes, MAX_JSON_PARSE_BYTES);
          if (decodedJson) {
            tryParseJsonText(decodedJson);
          }
          if (!parsedJsonDone) {
            const slice = bytes.byteLength > 4096 ? bytes.subarray(0, 4096) : bytes;
            if (typeof TextDecoder === 'function') {
              text = new TextDecoder('utf-8', { fatal: false }).decode(slice);
            }
          }
        } else if (typeof rawBody === 'object') {
          absorbEnvelopeMeta(rawBody);
          if (!procedure) procedure = extractProcedureFromEnvelopeObj(rawBody);
          if (!cascadeId) cascadeId = extractCascadeIdFromEnvelopeObj(rawBody);
          parsedJsonDone = true;
        }

        if (!parsedJsonDone && text) {
          const trimmed = text.trim();
          const looksJson = trimmed.startsWith('{');
          if (!procedure) {
            if (looksJson) {
              const isDataFrame = /^\{\s*"type"\s*:\s*"data"/i.test(trimmed);
              if (!isDataFrame) {
                const topProcMatch = trimmed.slice(0, 512).match(/^\{\s*(?:"(?:type|id|streamId|jsonrpc)"\s*:\s*"[^"]*"\s*,\s*)*"(procedure|method|rpc|path)"\s*:\s*"([^"]+)"/);
                if (topProcMatch && topProcMatch[2]) {
                  procedure = sanitizeExtractedWsProcedure(topProcMatch[2], topProcMatch[1]);
                }
              }
            } else if (isBinary) {
              const binHeaderMatch = text.slice(0, 1024).match(/(?:(?:\/[A-Za-z0-9_.]+)?\/|[A-Za-z0-9_]+\.)(StartCascade|SendUserCascadeMessage|CancelCascadeInvocation|CancelCascade|AbortCascade|DeleteQueued[A-Za-z]*|RemoveQueued[A-Za-z]*)\b/);
              if (binHeaderMatch && binHeaderMatch[0]) {
                procedure = binHeaderMatch[0];
              }
            }
          }
          if (!cascadeId) {
            const cidMatch = text.match(/"(?:cascadeId|cascade_id|conversationId|sessionId)"\s*:\s*"([^"]+)"/);
            if (cidMatch && cidMatch[1]) {
              cascadeId = normalizeCascadeId(cidMatch[1]);
            } else if (isBinary) {
              // Strictly match protobuf field 1 (0x0a 0x24 <36-byte UUID>) only
              const protoFieldUuid = text.match(/\x0a\$([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
              if (protoFieldUuid && protoFieldUuid[1]) {
                cascadeId = normalizeCascadeId(protoFieldUuid[1]);
              }
            }
          }
        }
      } catch { }
    }

    if (!procedure && typeof urlFallback === 'string' && urlFallback.trim()) {
      procedure = urlFallback.trim();
    }
    return { procedure, cascadeId, streamId, frameType };
  }

  function matchRendererLsConsoleFreezeMessage(rawMessage) {
    const msg = String(rawMessage || '');
    if (!msg) return null;
    if (/conversation_start_confirmation_timed_out/i.test(msg)) {
      return { kind: 'start_confirmation_timed_out', matchedPattern: 'conversation_start_confirmation_timed_out' };
    }
    if (/(?:timed out waiting for conversation start|StartCascade\b[^\n]{0,160}(?:deadline_exceeded|timed?\s*out|unresponsive))/i.test(msg)) {
      return { kind: 'start_confirmation_timed_out', matchedPattern: 'start_cascade_timed_out' };
    }
    if (/executor has not processed the previous input yet/i.test(msg)) {
      return { kind: 'executor_input_stalled', matchedPattern: 'executor_input_stalled' };
    }
    if (/(?:SendUserCascadeMessage\b[^\n]{0,160}(?:failed_precondition|deadline_exceeded|timed?\s*out)|cascade\s+executor[^\n]{0,120}(?:stalled|deadlocked|not accepting input))/i.test(msg)) {
      return { kind: 'executor_input_stalled', matchedPattern: 'send_user_cascade_stalled' };
    }
    if (/(?:LanguageServerService\b[^\n]{0,160}(?:DEADLINE_EXCEEDED|ECONNREFUSED|socket hang up|upstream request timeout)|language[\s_-]*server(?:\.exe)?[^\n]{0,120}(?:heartbeat timed?\s*out|ipc channel closed|exited unexpectedly))/i.test(msg)) {
      return { kind: 'ls_rpc_unresponsive', matchedPattern: 'ls_rpc_console_unresponsive' };
    }
    return null;
  }

  function buildHostSummarySig(info) {
    if (!info || typeof info !== 'object') return '';
    const steps = Number.isFinite(Number(info.stepCount)) ? Number(info.stepCount) : '';
    const modRaw = info.lastModifiedTime || info.updatedAt || '';
    const modMs = modRaw ? (Date.parse(String(modRaw)) || 0) : 0;
    const st = String(info.status ?? '').trim().toUpperCase();
    return `${steps}|${modMs}|${st}`;
  }

  function lookupHostRawSummary(hostLive, cid) {
    const rawSummaries = hostLive?.rawSummaries;
    if (!rawSummaries || typeof rawSummaries !== 'object' || !cid) return null;
    if (Object.hasOwn(rawSummaries, cid)) return rawSummaries[cid];
    const targetLower = String(cid).toLowerCase();
    for (const [k, v] of Object.entries(rawSummaries)) {
      if (String(k).toLowerCase() === targetLower) return v;
    }
    return null;
  }

  function isHostSummaryWaitingAsync(info) {
    if (!info || typeof info !== 'object') return false;
    if (
      info.hasRunningSubagents === true
      || info.has_running_subagents === true
      || info.hasActiveChildren === true
      || info.has_active_children === true
    ) {
      return true;
    }
    const activeSubCount = Number(info.activeSubagentCount ?? info.active_subagent_count ?? 0);
    if (Number.isFinite(activeSubCount) && activeSubCount > 0) return true;
    return false;
  }

  function isHostSummarySubagent(info) {
    if (!info || typeof info !== 'object') return false;
    const tm = info.trajectoryMetadata && typeof info.trajectoryMetadata === 'object'
      ? info.trajectoryMetadata
      : (info.trajectory_metadata && typeof info.trajectory_metadata === 'object' ? info.trajectory_metadata : null);
    if (tm) {
      if (tm.parentConversationId || tm.parentCascadeId || tm.parent_conversation_id || tm.parent_cascade_id) return true;
      const depth = Number(tm.nestingDepth ?? tm.nesting_depth ?? 0);
      if (Number.isFinite(depth) && depth > 0) return true;
      if (tm.subagentSpec || tm.subagent_spec) return true;
    }
    if (info.parentConversationId || info.parentCascadeId || info.parent_conversation_id || info.parent_cascade_id) return true;
    const topDepth = Number(info.nestingDepth ?? info.nesting_depth ?? 0);
    if (Number.isFinite(topDepth) && topDepth > 0) return true;
    return false;
  }

  function parseWsEndStatus(rawStatus, rawErr) {
    const errText = rawErr && typeof rawErr === 'object'
      ? String(rawErr.message || rawErr.code || JSON.stringify(rawErr))
      : String(rawErr || '').trim();
    if (rawStatus === undefined || rawStatus === null || rawStatus === '') {
      const aborted = /cancel|abort/i.test(errText);
      return { ok: !errText, aborted, nonStallRejection: false, codeNum: errText ? -1 : 0, errText };
    }
    const str = String(rawStatus).trim();
    const upper = str.toUpperCase();
    if (upper === 'OK' || upper === '0' || rawStatus === 0) {
      return { ok: !errText, aborted: /cancel|abort/i.test(errText), nonStallRejection: false, codeNum: 0, errText };
    }
    if (upper === 'CANCELLED' || upper === 'CANCELED' || upper === '1' || rawStatus === 1) {
      return { ok: false, aborted: true, nonStallRejection: true, codeNum: 1, errText: errText || 'ws_canceled' };
    }
    const num = Number(str);
    const nonStallGrpcCodes = new Set([3, 5, 6, 7, 8, 9, 12, 16]);
    const isNonStallStr = /INVALID_ARGUMENT|NOT_FOUND|ALREADY_EXISTS|PERMISSION_DENIED|RESOURCE_EXHAUSTED|UNIMPLEMENTED|UNAUTHENTICATED/i.test(`${upper} ${errText}`);
    const nonStallRejection = Boolean((Number.isFinite(num) && nonStallGrpcCodes.has(num)) || isNonStallStr);
    const aborted = /cancel|abort/i.test(`${upper} ${errText}`);
    return { ok: false, aborted, nonStallRejection, codeNum: Number.isFinite(num) ? num : -1, errText: errText || `ws_status_${str}` };
  }

  function isDefinitiveNonStallRejection(opts = {}) {
    if (opts.aborted === true || opts.nonStallRejection === true) return true;
    const httpStatus = Number(opts.httpStatus);
    if (Number.isFinite(httpStatus) && httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408) {
      return true;
    }
    const errText = String(opts.error?.message || opts.error || '');
    if (/abort|cancel|INVALID_ARGUMENT|NOT_FOUND|PERMISSION_DENIED|RESOURCE_EXHAUSTED|UNAUTHENTICATED|HTTP 4(?:0[012345679]|1\d|2\d)\b/i.test(errText)) {
      return true;
    }
    return false;
  }

  function createLsWatchdogController(deps = {}) {
    const cfg = {
      ...LS_WATCHDOG_DEFAULTS,
      ...(deps.config && typeof deps.config === 'object' ? deps.config : {})
    };
    const nowFn = typeof deps.now === 'function' ? deps.now : () => Date.now();
    const monoNowFn = typeof deps.monoNow === 'function'
      ? deps.monoNow
      : () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0);
    const isSuppressed = typeof deps.isSuppressed === 'function' ? deps.isSuppressed : () => false;
    const checkLsHealth = typeof deps.checkLsHealth === 'function' ? deps.checkLsHealth : async () => null;
    const onAlert = typeof deps.onAlert === 'function' ? deps.onAlert : () => {};
    const onProgressConfirmed = typeof deps.onProgressConfirmed === 'function' ? deps.onProgressConfirmed : () => {};

    const cascadeTracks = new Map();
    const pendingSendSlaByCascade = new Map();
    const dismissedAlerts = new Map();
    const wsInFlightByKey = new Map();
    const socketIds = new WeakMap();
    let nextSocketId = 1;
    let ws1006Timestamps = [];
    let ws1006LastProbeAt = 0;
    let lastKnownCascadeIds = [];
    let pendingStartCascade = null;
    let pendingRouteLoad = null;
    let lastTickWallMs = 0;
    let lastTickMonoMs = 0;
    let probeInFlight = false;
    let lastFleetProbeAt = 0;
    let activeProbePromise = null;
    let stateEpoch = 0;

    function resolveSocketId(socketTag) {
      if (!socketTag || (typeof socketTag !== 'object' && typeof socketTag !== 'function')) return 0;
      let id = socketIds.get(socketTag);
      if (!id) {
        id = nextSocketId++;
        socketIds.set(socketTag, id);
      }
      return id;
    }

    function makeWsStreamKey(streamId, socketTag = null) {
      const sid = String(streamId || '').trim();
      if (!sid) return '';
      const sockId = resolveSocketId(socketTag);
      return sockId > 0 ? `${sockId}:${sid}` : sid;
    }

    function normalizeKnownCascadeIdList(rawList) {
      if (!rawList) return [];
      const out = [];
      const seen = new Set();
      for (const raw of rawList) {
        const cid = normalizeCascadeId(raw);
        if (cid && !seen.has(cid)) {
          seen.add(cid);
          out.push(cid);
          if (out.length >= 256) break;
        }
      }
      return out;
    }

    function pruneBoundedMap(map, maxSize, keepKey = '') {
      if (map.size <= maxSize) return;
      const entries = Array.from(map.entries()).sort((a, b) => {
        const va = a[1];
        const vb = b[1];
        const ta = typeof va === 'number' ? va : Number(va?.lastSeenAt || va?.sentAtMs || va?.atMs || 0);
        const tb = typeof vb === 'number' ? vb : Number(vb?.lastSeenAt || vb?.sentAtMs || vb?.atMs || 0);
        return ta - tb;
      });
      for (const [k] of entries) {
        if (map.size <= maxSize) break;
        if (keepKey && k === keepKey) continue;
        map.delete(k);
      }
    }

    function makeAlertDedupeKey(payload) {
      const rawKind = String(payload?.kind || '');
      if (rawKind === 'ls_rpc_unresponsive') {
        return 'ls_rpc_unresponsive';
      }
      if (rawKind === 'trajectory_load_stalled') {
        return 'trajectory_load_stalled';
      }
      const count = Number.isFinite(Number(payload?.stalledCount)) && Number(payload.stalledCount) > 0
        ? Math.floor(Number(payload.stalledCount))
        : (Array.isArray(payload?.stalledCascadeIds) && payload.stalledCascadeIds.length > 0 ? payload.stalledCascadeIds.length : 0);
      const isFleet = rawKind === 'fleet_sessions_stalled'
        || (rawKind === 'silent_turn_stalled' && (payload?.scope === 'multi_session_fleet' || count >= 2));
      if (isFleet) {
        return `fleet_sessions_stalled|${Math.max(2, count)}`;
      }
      const normKind = (rawKind === 'silent_turn_stalled' && payload?.scope === 'background_session')
        ? 'background_session_stalled'
        : rawKind;
      const cid = normalizeCascadeId(payload?.cascadeId || '');
      return `${normKind}|${cid}`;
    }

    function isAlertDismissed(payload) {
      if (!payload || typeof payload !== 'object' || payload.cleared === true) return false;
      const now = nowFn();
      const key = makeAlertDedupeKey(payload);
      const suppressedUntil = Number(dismissedAlerts.get(key) || 0);
      if (suppressedUntil > now) return true;
      if (suppressedUntil > 0 && suppressedUntil <= now) {
        dismissedAlerts.delete(key);
      }
      return false;
    }

    function emitAlertRespectingDismiss(payload) {
      if (!payload || typeof payload !== 'object') return false;
      if (isAlertDismissed(payload)) return false;
      onAlert(payload);
      return true;
    }

    function noteAlertDismissed(payload) {
      if (!payload || typeof payload !== 'object') return;
      const now = nowFn();
      for (const [k, exp] of Array.from(dismissedAlerts.entries())) {
        if (exp <= now) dismissedAlerts.delete(k);
      }
      dismissedAlerts.set(makeAlertDedupeKey(payload), now + cfg.dismissSuppressMs);
      pruneBoundedMap(dismissedAlerts, 32);
    }

    function noteStartCascadeBegin(opts = {}) {
      const now = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : nowFn();
      const preRoute = normalizeCascadeId(opts.previousRouteId || '');
      const explicitKnown = opts.knownCascadeIds ? normalizeKnownCascadeIdList(opts.knownCascadeIds) : null;
      if (pendingStartCascade && (now - pendingStartCascade.startedAtMs) >= 0 && (now - pendingStartCascade.startedAtMs) < 120000) {
        pendingStartCascade.inFlight = opts.inFlight !== false ? true : pendingStartCascade.inFlight;
        if (opts.workspacePath) pendingStartCascade.workspacePath = String(opts.workspacePath);
        if (explicitKnown && explicitKnown.length > 0 && pendingStartCascade.knownCascadeIds.length === 0) {
          pendingStartCascade.knownCascadeIds = explicitKnown;
        }
        return pendingStartCascade;
      }
      pendingStartCascade = {
        startedAtMs: now,
        workspacePath: String(opts.workspacePath || ''),
        previousRouteId: preRoute,
        knownCascadeIds: explicitKnown && explicitKnown.length > 0 ? explicitKnown : lastKnownCascadeIds.slice(),
        inFlight: opts.inFlight !== false,
        lastProbeAt: 0
      };
      return pendingStartCascade;
    }

    function noteStartCascadeSettled(opts = {}) {
      if (!pendingStartCascade) return;
      const settledCid = normalizeCascadeId(opts.cascadeId || '');
      if (opts.ok === true && settledCid) {
        pendingStartCascade = null;
        return;
      }
      if (opts.ok === false) {
        if (isDefinitiveNonStallRejection(opts)) {
          pendingStartCascade = null;
          return;
        }
        pendingStartCascade.inFlight = false;
        const errText = String(opts.error?.message || opts.error || '');
        if (/timeout|timed out|deadline|unresponsive|econnrefused|network/i.test(errText)) {
          pendingStartCascade.lastError = errText.slice(0, 200);
        }
        return;
      }
      pendingStartCascade.inFlight = false;
    }

    function noteSendBegin(opts = {}) {
      const now = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : nowFn();
      const cid = normalizeCascadeId(opts.cascadeId || '');
      if (!cid) {
        noteStartCascadeBegin({
          workspacePath: opts.workspacePath || '',
          nowMs: now,
          inFlight: opts.rpcInFlight !== false
        });
        return null;
      }
      const prev = pendingSendSlaByCascade.get(cid);
      let stage = String(opts.stage || (prev?.stage || 'dispatched')).toLowerCase();
      // Guard against decorator + transport duplicate hooks corrupting a fresh 'dispatched' send into 'queued'.
      if (prev && prev.stage === 'dispatched' && stage === 'queued' && (now - prev.sentAtMs) >= 0 && (now - prev.sentAtMs) < 500) {
        stage = 'dispatched';
      }
      const nextInFlightCount = Math.max(0, Number(prev?.rpcInFlightCount || (prev?.rpcInFlight ? 1 : 0))) + (opts.rpcInFlight === true ? 1 : 0);
      const entry = {
        cascadeId: cid,
        sentAtMs: prev ? Math.min(prev.sentAtMs, now) : now,
        sinceNoProgressMs: prev ? prev.sinceNoProgressMs : now,
        stage,
        rpcInFlightCount: nextInFlightCount,
        rpcInFlight: nextInFlightCount > 0,
        wsAbnormallyClosed: Boolean(prev?.wsAbnormallyClosed),
        sawProgressAfterQueue: Boolean(prev?.sawProgressAfterQueue),
        baselineStepCount: opts.baselineStepCount !== null && opts.baselineStepCount !== undefined && Number.isFinite(Number(opts.baselineStepCount))
          ? Number(opts.baselineStepCount)
          : (prev?.baselineStepCount ?? null),
        baselineSig: typeof opts.baselineSig === 'string' && opts.baselineSig
          ? opts.baselineSig
          : (prev?.baselineSig || ''),
        lastProbeAt: prev ? prev.lastProbeAt : 0,
        lastProbeStalledMs: prev ? Number(prev.lastProbeStalledMs || 0) : 0,
        waitingModelTtft: Boolean(prev?.waitingModelTtft),
        requiredThresholdMs: prev ? Number(prev.requiredThresholdMs || cfg.sendSlaMs) : cfg.sendSlaMs,
        lastSeenAt: now
      };
      pendingSendSlaByCascade.set(cid, entry);
      const existingTrack = cascadeTracks.get(cid);
      if (existingTrack) {
        existingTrack.parkedBgSummarySig = '';
      }
      pruneBoundedMap(pendingSendSlaByCascade, cfg.maxPendingSends, cid);
      return entry;
    }

    function noteSendSettled(opts = {}) {
      const cid = normalizeCascadeId(opts.cascadeId || '');
      if (!cid) return;
      const entry = pendingSendSlaByCascade.get(cid);
      if (!entry) return;
      entry.rpcInFlightCount = Math.max(0, Number(entry.rpcInFlightCount || (entry.rpcInFlight ? 1 : 0)) - 1);
      entry.rpcInFlight = entry.rpcInFlightCount > 0;
      if (opts.wsAbnormallyClosed === true) {
        entry.wsAbnormallyClosed = true;
      }
      if (opts.ok === false && isDefinitiveNonStallRejection(opts)) {
        pendingSendSlaByCascade.delete(cid);
      }
    }

    function noteWsStreamStart(opts = {}) {
      const sid = String(opts.streamId || '').trim();
      const kind = String(opts.kind || '').trim();
      if (!sid || (kind !== 'start_cascade' && kind !== 'send_message')) return null;
      const now = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : nowFn();
      const sockId = resolveSocketId(opts.socketTag);
      const mapKey = sockId > 0 ? `${sockId}:${sid}` : sid;
      const rec = {
        key: mapKey,
        streamId: sid,
        sockId,
        kind,
        cascadeId: normalizeCascadeId(opts.cascadeId || ''),
        resolvedCascadeId: '',
        socketTag: opts.socketTag || null,
        sentAtMs: now,
        lastSeenAt: now
      };
      wsInFlightByKey.set(mapKey, rec);
      pruneBoundedMap(wsInFlightByKey, 64, mapKey);
      return rec;
    }

    function findWsStreamRec(rawStreamId, socketTag = null) {
      const sid = String(rawStreamId || '').trim();
      if (!sid) return null;
      const sockId = resolveSocketId(socketTag);
      if (sockId > 0) {
        const scoped = wsInFlightByKey.get(`${sockId}:${sid}`);
        if (scoped) return scoped;
      }
      const unscoped = wsInFlightByKey.get(sid);
      if (unscoped && (sockId === 0 || unscoped.sockId === 0)) return unscoped;
      if (sockId === 0) {
        for (const rec of wsInFlightByKey.values()) {
          if (rec.streamId === sid) return rec;
        }
      }
      return null;
    }

    function noteWsStreamCancel(rawStreamId = '', socketTag = null) {
      const rec = findWsStreamRec(rawStreamId, socketTag);
      if (!rec) return false;
      wsInFlightByKey.delete(rec.key);
      if (rec.kind === 'start_cascade') {
        noteStartCascadeSettled({ ok: false, aborted: true, error: 'ws_stream_canceled' });
      } else if (rec.kind === 'send_message' && rec.cascadeId) {
        noteSendSettled({ cascadeId: rec.cascadeId, ok: false, aborted: true });
      }
      return true;
    }

    function hasActiveWsStreams() {
      return wsInFlightByKey.size > 0;
    }

    function noteWsInboundFrame(rawFrame, socketTag = null) {
      if (wsInFlightByKey.size === 0 || !rawFrame) return false;
      let parsed = null;
      if (typeof rawFrame === 'string') {
        if (!rawFrame.includes('"streamId"') || !rawFrame.includes('"type"')) return false;
        if (rawFrame.length > 512 * 1024) return false;
        try { parsed = JSON.parse(rawFrame); } catch { return false; }
      } else if (rawFrame instanceof Uint8Array || rawFrame instanceof ArrayBuffer || ArrayBuffer.isView?.(rawFrame)) {
        const bytes = rawFrame instanceof Uint8Array
          ? rawFrame
          : (rawFrame instanceof ArrayBuffer ? new Uint8Array(rawFrame) : new Uint8Array(rawFrame.buffer, rawFrame.byteOffset, rawFrame.byteLength));
        const decoded = decodeBytesToJsonText(bytes, 512 * 1024);
        if (!decoded || !decoded.includes('"streamId"') || !decoded.includes('"type"')) return false;
        try { parsed = JSON.parse(decoded); } catch { return false; }
      } else if (typeof rawFrame === 'object') {
        parsed = rawFrame;
      }
      if (!parsed || typeof parsed !== 'object') return false;
      const rec = findWsStreamRec(parsed.streamId, socketTag);
      if (!rec) return false;
      const fType = String(parsed.type || '').trim().toLowerCase();
      if (fType === 'data') {
        const cid = extractCascadeIdFromEnvelopeObj(parsed.payload) || extractCascadeIdFromEnvelopeObj(parsed);
        if (cid) rec.resolvedCascadeId = cid;
        rec.lastSeenAt = nowFn();
        return true;
      }
      if (fType === 'end') {
        wsInFlightByKey.delete(rec.key);
        const st = parseWsEndStatus(parsed.statusCode, parsed.error);
        if (rec.kind === 'start_cascade') {
          noteStartCascadeSettled({
            ok: st.ok,
            aborted: st.aborted,
            nonStallRejection: st.nonStallRejection,
            cascadeId: rec.resolvedCascadeId || '',
            error: st.errText
          });
        } else if (rec.kind === 'send_message') {
          const targetCid = rec.cascadeId || rec.resolvedCascadeId;
          if (targetCid) {
            noteSendSettled({
              cascadeId: targetCid,
              ok: st.ok,
              aborted: st.aborted,
              nonStallRejection: st.nonStallRejection,
              error: st.errText
            });
          }
        }
        return true;
      }
      return false;
    }

    function noteWsSocketClosed(socketTag = null, closeCode = null) {
      const now = nowFn();
      const rawCode = closeCode && typeof closeCode === 'object' ? closeCode.code : closeCode;
      const numCode = rawCode === null || rawCode === undefined || rawCode === '' ? NaN : Number(rawCode);
      const abnormal = Number.isFinite(numCode) && numCode !== 1000 && numCode !== 1001;
      if (numCode === 1006) {
        ws1006Timestamps.push(now);
        ws1006Timestamps = ws1006Timestamps.filter((t) => (now - t) <= cfg.ws1006StormWindowMs);
      }
      if (wsInFlightByKey.size === 0) return 0;
      const targetSockId = resolveSocketId(socketTag);
      let closedCount = 0;
      for (const [key, rec] of Array.from(wsInFlightByKey.entries())) {
        if (targetSockId > 0 && rec.sockId > 0 && rec.sockId !== targetSockId) continue;
        wsInFlightByKey.delete(key);
        closedCount += 1;
        if (rec.kind === 'start_cascade') {
          noteStartCascadeSettled({ ok: false, error: 'ws_closed' });
        } else if (rec.kind === 'send_message' && rec.cascadeId) {
          noteSendSettled({ cascadeId: rec.cascadeId, ok: false, aborted: false, wsAbnormallyClosed: abnormal });
        }
      }
      return closedCount;
    }

    function expireStaleWsStreams(now) {
      for (const [key, rec] of Array.from(wsInFlightByKey.entries())) {
        if ((now - rec.lastSeenAt) > cfg.wsInFlightTtlMs) {
          wsInFlightByKey.delete(key);
          if (rec.kind === 'start_cascade') {
            noteStartCascadeSettled({ ok: false, error: 'ws_stream_ttl_expired' });
          } else if (rec.kind === 'send_message' && rec.cascadeId) {
            noteSendSettled({ cascadeId: rec.cascadeId, ok: false, aborted: false });
          }
        }
      }
    }

    function noteQueuedCancel(rawCascadeId = '') {
      const cid = normalizeCascadeId(rawCascadeId);
      if (cid) pendingSendSlaByCascade.delete(cid);
    }

    function noteCancel(rawCascadeId = '') {
      const cid = normalizeCascadeId(rawCascadeId);
      if (cid) {
        cascadeTracks.delete(cid);
        pendingSendSlaByCascade.delete(cid);
      } else {
        pendingStartCascade = null;
      }
    }

    function noteRouteNavigation(rawCascadeId = '', opts = {}) {
      const cid = normalizeCascadeId(rawCascadeId);
      const now = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : nowFn();
      if (!cid) {
        pendingRouteLoad = null;
        return null;
      }
      if (pendingRouteLoad && pendingRouteLoad.cascadeId === cid) {
        return pendingRouteLoad;
      }
      pendingRouteLoad = {
        cascadeId: cid,
        startedAtMs: now,
        lastProbeAt: 0,
        resolved: false,
        alerted: false
      };
      return pendingRouteLoad;
    }

    function resetAll() {
      stateEpoch += 1;
      cascadeTracks.clear();
      pendingSendSlaByCascade.clear();
      dismissedAlerts.clear();
      wsInFlightByKey.clear();
      ws1006Timestamps = [];
      ws1006LastProbeAt = 0;
      pendingStartCascade = null;
      pendingRouteLoad = null;
      lastFleetProbeAt = 0;
    }

    function rebaseAllTimersForWakeJump(now) {
      stateEpoch += 1;
      for (const entry of cascadeTracks.values()) {
        entry.sinceMs = now;
        entry.lastProbeAt = 0;
        entry.lastProbeStalledMs = 0;
        entry.initialProbeDone = false;
        entry.waitingModelTtft = false;
        entry.requiredThresholdMs = cfg.confirmThresholdMs;
        entry.lastSeenAt = now;
      }
      if (pendingStartCascade) {
        pendingStartCascade.startedAtMs = now;
        pendingStartCascade.lastProbeAt = 0;
      }
      if (pendingRouteLoad && !pendingRouteLoad.resolved) {
        pendingRouteLoad.startedAtMs = now;
        pendingRouteLoad.lastProbeAt = 0;
      }
      for (const entry of pendingSendSlaByCascade.values()) {
        entry.sentAtMs = now;
        entry.sinceNoProgressMs = now;
        entry.lastProbeAt = 0;
        entry.lastProbeStalledMs = 0;
        entry.waitingModelTtft = false;
        entry.requiredThresholdMs = cfg.sendSlaMs;
        entry.lastSeenAt = now;
      }
      lastFleetProbeAt = 0;
    }

    function launchProbe(probePayload, onResult) {
      if (probeInFlight) return null;
      probeInFlight = true;
      const capturedEpoch = stateEpoch;
      const p = Promise.resolve()
        .then(() => checkLsHealth(probePayload))
        .then((res) => {
          if (isSuppressed() || capturedEpoch !== stateEpoch) return null;
          if (res && typeof res === 'object' && res.ok !== false) {
            onResult(res);
          }
          return res;
        })
        .catch(() => null)
        .finally(() => {
          probeInFlight = false;
          if (activeProbePromise === p) activeProbePromise = null;
        });
      activeProbePromise = p;
      return p;
    }

    function syncHostLiveBackgroundTracks(hostLive, activeCid, now) {
      if (!hostLive || hostLive.hasHostStore !== true) return;
      const toLowerSet = (s) => {
        const out = new Set();
        if (s instanceof Set) {
          for (const raw of s) {
            const norm = normalizeCascadeId(raw);
            if (norm) out.add(norm);
          }
        }
        return out;
      };
      const runningSet = toLowerSet(hostLive.runningIds);
      const waitingSet = toLowerSet(hostLive.waitingIds);
      const asyncWaitingSet = toLowerSet(hostLive.asyncWaitingIds);
      const cancelingSet = toLowerSet(hostLive.cancelingIds);
      const archivedSet = toLowerSet(hostLive.archivedIds);

      for (const cid of runningSet) {
        const info = lookupHostRawSummary(hostLive, cid);
        if (waitingSet.has(cid) || asyncWaitingSet.has(cid) || cancelingSet.has(cid) || archivedSet.has(cid) || isHostSummaryWaitingAsync(info)) {
          cascadeTracks.delete(cid);
          continue;
        }
        const summarySig = buildHostSummarySig(info);
        const stepCount = Number.isFinite(Number(info?.stepCount)) ? Number(info.stepCount) : 0;
        let entry = cascadeTracks.get(cid);
        if (!entry) {
          entry = {
            cid,
            activeSig: '',
            summarySig,
            parkedBgSummarySig: '',
            sinceMs: now,
            lastProgressAt: now,
            lastStepCount: stepCount,
            lastStepSignature: '',
            lastProbeAt: 0,
            lastProbeStalledMs: 0,
            initialProbeDone: false,
            waitingModelTtft: false,
            requiredThresholdMs: cfg.confirmThresholdMs,
            lastSeenAt: now,
            alertedKind: null
          };
          cascadeTracks.set(cid, entry);
        } else {
          if (summarySig && entry.summarySig && entry.summarySig !== summarySig) {
            entry.sinceMs = now;
            entry.lastProgressAt = now;
            entry.initialProbeDone = false;
            entry.lastProbeStalledMs = 0;
            entry.waitingModelTtft = false;
            entry.requiredThresholdMs = cfg.confirmThresholdMs;
            entry.summarySig = summarySig;
            entry.parkedBgSummarySig = '';
            entry.alertedKind = null;
            const pendingSend = pendingSendSlaByCascade.get(cid);
            if (pendingSend) {
              if (pendingSend.stage === 'queued') {
                pendingSend.sinceNoProgressMs = now;
                pendingSend.sawProgressAfterQueue = true;
                pendingSend.baselineStepCount = stepCount;
              } else if (!pendingSend.rpcInFlight) {
                pendingSendSlaByCascade.delete(cid);
              }
            }
          } else if (summarySig && !entry.summarySig) {
            entry.summarySig = summarySig;
          }
          if (stepCount > entry.lastStepCount) entry.lastStepCount = stepCount;
          entry.lastSeenAt = now;
        }
      }

      for (const [cid, entry] of Array.from(cascadeTracks.entries())) {
        if (cid === activeCid) continue;
        const info = lookupHostRawSummary(hostLive, cid);
        if (!runningSet.has(cid) || waitingSet.has(cid) || asyncWaitingSet.has(cid) || cancelingSet.has(cid) || archivedSet.has(cid) || isHostSummaryWaitingAsync(info)) {
          cascadeTracks.delete(cid);
          const pendingSend = pendingSendSlaByCascade.get(cid);
          if (pendingSend && !pendingSend.rpcInFlight && !pendingSend.wsAbnormallyClosed) {
            const modMs = info?.lastModifiedTime ? (Date.parse(String(info.lastModifiedTime)) || 0) : 0;
            const stepsNow = Number.isFinite(Number(info?.stepCount)) ? Number(info.stepCount) : null;
            if (
              (stepsNow !== null && pendingSend.baselineStepCount !== null && stepsNow > pendingSend.baselineStepCount)
              || (modMs > 0 && modMs >= pendingSend.sentAtMs)
            ) {
              pendingSendSlaByCascade.delete(cid);
            }
          }
        } else if (entry.lastSeenAt < now - 3600000) {
          cascadeTracks.delete(cid);
        }
      }
      pruneBoundedMap(cascadeTracks, cfg.maxTrackedCascades, activeCid);
    }

    function maybeProbePendingSend(cid, pendingSend, opts) {
      const { now, isActive, effectiveStepsNow, stepSig, isBlockedByUserOrAsync } = opts;
      if (!pendingSend.rpcInFlight && (now - pendingSend.sentAtMs) > cfg.pendingSendMaxAgeMs) {
        pendingSendSlaByCascade.delete(cid);
        return null;
      }
      if (isBlockedByUserOrAsync && !pendingSend.rpcInFlight && !pendingSend.wsAbnormallyClosed) {
        pendingSend.sinceNoProgressMs = now;
        pendingSend.waitingModelTtft = false;
        pendingSend.lastProbeStalledMs = 0;
        return null;
      }
      const sendStalledMs = pendingSend.rpcInFlight
        ? (now - pendingSend.sentAtMs)
        : (now - pendingSend.sinceNoProgressMs);
      const sendReqThreshold = pendingSend.waitingModelTtft
        ? Math.max(cfg.sendSlaMs, Number(pendingSend.requiredThresholdMs || cfg.modelWaitStallThresholdMs))
        : cfg.sendSlaMs;
      const crossedSendTtftConfirm = Boolean(
        pendingSend.waitingModelTtft
        && sendStalledMs >= sendReqThreshold
        && Number(pendingSend.lastProbeStalledMs || 0) < sendReqThreshold
        && (pendingSend.lastProbeAt === 0 || (now - pendingSend.lastProbeAt) >= 5000)
      );
      const sendCooldownReady = pendingSend.lastProbeAt === 0
        || (now - pendingSend.lastProbeAt) >= cfg.probeCooldownMs
        || crossedSendTtftConfirm;
      if (sendStalledMs < cfg.sendSlaMs || probeInFlight || !sendCooldownReady) {
        return null;
      }
      pendingSend.lastProbeAt = now;
      pendingSend.lastProbeStalledMs = sendStalledMs;
      const activeTrack = cascadeTracks.get(cid);
      if (activeTrack) activeTrack.lastProbeAt = now;
      const reqStage = pendingSend.stage;
      const reqInFlight = pendingSend.rpcInFlight;
      const reqSentAtMs = pendingSend.sentAtMs;
      const probeLastStepCount = effectiveStepsNow !== null
        ? effectiveStepsNow
        : (pendingSend.baselineStepCount !== null ? pendingSend.baselineStepCount : undefined);
      launchProbe({
        probeMode: 'send_sla',
        cascadeId: cid,
        stalledMs: sendStalledMs,
        sentAtMs: reqSentAtMs,
        stage: reqStage,
        rpcInFlight: reqInFlight,
        ...(probeLastStepCount !== undefined ? { lastStepCount: probeLastStepCount } : {}),
        lastStepSignature: stepSig,
        expectedRunning: true
      }, (res) => {
        const cur = pendingSendSlaByCascade.get(cid);
        if (res.state === 'progressing' || res.state === 'active_child_process' || res.state === 'waiting_for_user' || res.state === 'waiting_async_task' || res.state === 'healthy') {
          if (cur) {
            if (res.waitingModelTtft === true) {
              cur.waitingModelTtft = true;
              cur.requiredThresholdMs = Number.isFinite(Number(res.requiredThresholdMs))
                ? Number(res.requiredThresholdMs)
                : cfg.modelWaitStallThresholdMs;
              const tr = cascadeTracks.get(cid);
              if (tr) {
                tr.waitingModelTtft = true;
                tr.requiredThresholdMs = cur.requiredThresholdMs;
                tr.initialProbeDone = true;
                tr.lastProbeAt = nowFn();
              }
            } else {
              cur.waitingModelTtft = false;
              cur.sinceNoProgressMs = nowFn();
              cur.lastProbeStalledMs = 0;
              if (!cur.rpcInFlight && res.settledOnHost === true) {
                if (cur.stage !== 'queued') {
                  try { onProgressConfirmed(cid); } catch {}
                }
                pendingSendSlaByCascade.delete(cid);
              } else if (!cur.rpcInFlight && res.state === 'progressing' && cur.stage !== 'queued') {
                try { onProgressConfirmed(cid); } catch {}
                pendingSendSlaByCascade.delete(cid);
              } else if (res.state === 'progressing' && cur.stage === 'queued') {
                cur.sawProgressAfterQueue = true;
              }
            }
          }
          return;
        }
        if (res.state === 'executor_input_stalled' || res.state === 'ls_rpc_unresponsive') {
          emitAlertRespectingDismiss({
            kind: res.state,
            cascadeId: cid,
            stalledMs: sendStalledMs,
            scope: res.scope,
            stalledCount: res.fleetStalledCount || 1,
            stalledCascadeIds: res.fleetStalledCascadeIds,
            lastStepType: res.lastStepType,
            detectedAt: nowFn(),
            cleared: false
          });
        }
      });
      return { action: isActive ? 'probed_send_sla' : 'probed_bg_send_sla', cascadeId: cid, stalledMs: sendStalledMs, stage: reqStage };
    }

    function tick(snapshot = {}) {
      if (isSuppressed()) return { action: 'suppressed' };
      const now = Number.isFinite(Number(snapshot.nowMs)) ? Number(snapshot.nowMs) : nowFn();
      const monoNow = Number.isFinite(Number(snapshot.monoNowMs)) ? Number(snapshot.monoNowMs) : monoNowFn();
      const wallDelta = lastTickWallMs > 0 ? (now - lastTickWallMs) : 0;
      const hasMono = monoNow > 0 && lastTickMonoMs > 0;
      const monoDelta = hasMono ? (monoNow - lastTickMonoMs) : wallDelta;
      // Distinguish genuine OS sleep / clock jump from window-minimized / typing pause (where wallDelta === monoDelta).
      const wakeJumpDetected = lastTickWallMs > 0 && (
        wallDelta < -5000
        || (hasMono ? Math.abs(wallDelta - monoDelta) > 10000 : wallDelta > cfg.wakeGapMs)
      );
      lastTickWallMs = now;
      lastTickMonoMs = monoNow;

      if (wakeJumpDetected) {
        rebaseAllTimersForWakeJump(now);
        return { action: 'wake_jump_reset' };
      }

      expireStaleWsStreams(now);

      const activeCid = normalizeCascadeId(snapshot.activeRouteId || '');
      const isCompacting = snapshot.isCompacting === true;
      const hostLive = snapshot.hostLive || null;
      if (!pendingStartCascade && hostLive?.hasHostStore && hostLive.knownIds instanceof Set) {
        lastKnownCascadeIds = normalizeKnownCascadeIdList(hostLive.knownIds);
      }

      // WS 1006 storm proactive probe (do not trust potentially frozen Redux store during rapid abnormal disconnects)
      ws1006Timestamps = ws1006Timestamps.filter((t) => (now - t) <= cfg.ws1006StormWindowMs);
      if (
        ws1006Timestamps.length >= cfg.ws1006StormThreshold
        && !probeInFlight
        && (ws1006LastProbeAt === 0 || (now - ws1006LastProbeAt) >= cfg.probeCooldownMs)
      ) {
        ws1006LastProbeAt = now;
        launchProbe({
          cascadeId: activeCid || undefined,
          stalledMs: cfg.sendSlaMs,
          expectedRunning: Boolean(activeCid)
        }, (res) => {
          if (res.state === 'ls_rpc_unresponsive') {
            emitAlertRespectingDismiss({
              kind: 'ls_rpc_unresponsive',
              stalledMs: cfg.sendSlaMs,
              detectedAt: nowFn(),
              cleared: false
            });
          }
        });
        return { action: 'probed_ws1006_storm', count: ws1006Timestamps.length };
      }

      const activeRawSummary = activeCid ? lookupHostRawSummary(hostLive, activeCid) : null;
      const isWaitingForUser = Boolean(
        snapshot.isWaitingForUser === true
        || (activeCid && hostLive?.waitingIds?.has?.(activeCid))
      );
      const isWaitingAsyncTask = Boolean(
        snapshot.isWaitingAsyncTask === true
        || (activeCid && hostLive?.asyncWaitingIds?.has?.(activeCid))
        || isHostSummaryWaitingAsync(activeRawSummary)
      );
      const scanHydrated = snapshot.scanHydrated !== false;
      const hasObservedStepCount = scanHydrated
        && snapshot.stepCount !== null
        && snapshot.stepCount !== undefined
        && Number.isFinite(Number(snapshot.stepCount));
      const observedStepCount = hasObservedStepCount ? Number(snapshot.stepCount) : null;
      const stepSig = scanHydrated ? String(snapshot.stepSig || '') : '';
      const progressSig = scanHydrated ? String(snapshot.progressSig || '') : '';

      if (pendingStartCascade) {
        if (activeCid && activeCid !== pendingStartCascade.previousRouteId) {
          pendingStartCascade = null;
        } else {
          const startStalledMs = now - pendingStartCascade.startedAtMs;
          if (
            startStalledMs >= cfg.sendSlaMs
            && !probeInFlight
            && (pendingStartCascade.lastProbeAt === 0 || (now - pendingStartCascade.lastProbeAt) >= cfg.probeCooldownMs)
          ) {
            pendingStartCascade.lastProbeAt = now;
            const sentAtMs = pendingStartCascade.startedAtMs;
            const wsPath = pendingStartCascade.workspacePath || String(snapshot.workspacePath || '');
            const knownIdsSnapshot = Array.isArray(pendingStartCascade.knownCascadeIds)
              ? pendingStartCascade.knownCascadeIds.slice()
              : [];
            launchProbe({
              probeMode: 'start_cascade_sla',
              stalledMs: startStalledMs,
              sentAtMs,
              workspacePath: wsPath,
              knownCascadeIds: knownIdsSnapshot,
              expectedRunning: true
            }, (res) => {
              if (res.state === 'progressing') {
                pendingStartCascade = null;
                return;
              }
              if (res.state === 'start_confirmation_timed_out' || res.state === 'ls_rpc_unresponsive') {
                emitAlertRespectingDismiss({
                  kind: res.state,
                  stalledMs: startStalledMs,
                  scope: res.scope,
                  stalledCount: res.fleetStalledCount || 1,
                  stalledCascadeIds: res.fleetStalledCascadeIds,
                  detectedAt: nowFn(),
                  cleared: false
                });
              }
            });
            return { action: 'probed_start_cascade_sla', stalledMs: startStalledMs };
          }
        }
      }

      const livePending = snapshot.livePendingRequest && typeof snapshot.livePendingRequest === 'object'
        ? snapshot.livePendingRequest
        : null;
      if (livePending) {
        const pendCid = normalizeCascadeId(livePending.cascadeId || '');
        if (pendCid) {
          const stage = String(livePending.stage || 'dispatched').toLowerCase();
          const refStart = Number(livePending.queuedAtMs || livePending.dispatchedAtMs || livePending.startedAtMs || now);
          const existing = pendingSendSlaByCascade.get(pendCid);
          if (!existing) {
            pendingSendSlaByCascade.set(pendCid, {
              cascadeId: pendCid,
              sentAtMs: refStart,
              sinceNoProgressMs: refStart,
              stage,
              rpcInFlightCount: 0,
              rpcInFlight: false,
              wsAbnormallyClosed: false,
              sawProgressAfterQueue: false,
              baselineStepCount: pendCid === activeCid ? observedStepCount : null,
              baselineSig: pendCid === activeCid ? progressSig : '',
              lastProbeAt: 0,
              lastProbeStalledMs: 0,
              waitingModelTtft: false,
              requiredThresholdMs: cfg.sendSlaMs,
              lastSeenAt: now
            });
            pruneBoundedMap(pendingSendSlaByCascade, cfg.maxPendingSends, pendCid);
          } else {
            if (!(existing.stage === 'dispatched' && stage === 'queued' && (now - existing.sentAtMs) < 500)) {
              existing.stage = stage;
            }
            existing.lastSeenAt = now;
            if (pendCid === activeCid && !existing.baselineSig && progressSig) {
              existing.baselineSig = progressSig;
            }
          }
        }
      }

      syncHostLiveBackgroundTracks(hostLive, activeCid, now);

      // Historical conversation cold-load stall detection (detects LS CascadeManager.LoadTrajectory deadlock)
      if (!activeCid || isCompacting || pendingStartCascade) {
        if (!activeCid) pendingRouteLoad = null;
      } else {
        const hasLoadSignals = snapshot.routeLoadingSpinner !== undefined
          || snapshot.routeHasContent !== undefined
          || snapshot.routeScanReady !== undefined;
        if (hasLoadSignals) {
          const isRouteLoaded = Boolean(
            snapshot.routeHasContent === true
            || (snapshot.routeScanReady === true && snapshot.routeLoadingSpinner !== true)
          );
          const isDocHidden = snapshot.documentHidden === true;
          if (!pendingRouteLoad || pendingRouteLoad.cascadeId !== activeCid) {
            pendingRouteLoad = {
              cascadeId: activeCid,
              startedAtMs: now,
              lastProbeAt: 0,
              resolved: isRouteLoaded,
              alerted: false
            };
          } else if (isRouteLoaded) {
            const wasAlerted = pendingRouteLoad.alerted === true;
            pendingRouteLoad.resolved = true;
            pendingRouteLoad.alerted = false;
            if (wasAlerted) {
              try {
                onAlert({
                  cleared: true,
                  kind: 'trajectory_load_stalled',
                  reason: 'trajectory_load_recovered',
                  cascadeId: activeCid
                });
              } catch { }
            }
          }
          const shouldWatchLoad = Boolean(
            pendingRouteLoad
            && !pendingRouteLoad.resolved
            && !isDocHidden
            && (snapshot.routeLoadingSpinner === true || snapshot.routeHasContent === false)
          );
          if (shouldWatchLoad) {
            const loadStalledMs = now - pendingRouteLoad.startedAtMs;
            const loadCooldownReady = pendingRouteLoad.lastProbeAt === 0
              || (now - pendingRouteLoad.lastProbeAt) >= cfg.trajectoryLoadProbeCooldownMs;
            if (loadStalledMs >= cfg.trajectoryLoadStallMs && !probeInFlight && loadCooldownReady) {
              pendingRouteLoad.lastProbeAt = now;
              const targetLoadCid = activeCid;
              launchProbe({
                probeMode: 'trajectory_load',
                cascadeId: targetLoadCid,
                stalledMs: loadStalledMs,
                expectedRunning: false
              }, (res) => {
                const curLoad = pendingRouteLoad && pendingRouteLoad.cascadeId === targetLoadCid
                  ? pendingRouteLoad
                  : null;
                if (res.state === 'healthy') {
                  if (curLoad && (res.notFound === true || res.inMemory === true)) {
                    curLoad.resolved = true;
                  }
                  return;
                }
                if (res.state === 'trajectory_load_stalled' || res.state === 'ls_rpc_unresponsive') {
                  if (curLoad) curLoad.alerted = true;
                  emitAlertRespectingDismiss({
                    kind: res.state,
                    cascadeId: targetLoadCid,
                    stalledMs: loadStalledMs,
                    scope: res.scope || 'trajectory_loader',
                    detectedAt: nowFn(),
                    cleared: false
                  });
                }
              });
              return { action: 'probed_trajectory_load', cascadeId: activeCid, stalledMs: loadStalledMs };
            }
          }
        }
      }

      if (activeCid && isCompacting) {
        cascadeTracks.delete(activeCid);
      } else if (activeCid && !isCompacting) {
        const isExpectedRunning = Boolean(
          snapshot.isExpectedRunning === true
          || (livePending && normalizeCascadeId(livePending.cascadeId) === activeCid)
          || (hostLive?.hasHostStore && hostLive.runningIds?.has?.(activeCid) && !hostLive.cancelingIds?.has?.(activeCid))
        );
        const livePendingForActive = Boolean(livePending && normalizeCascadeId(livePending.cascadeId) === activeCid);
        const pendingSend = pendingSendSlaByCascade.get(activeCid);
        if (pendingSend) {
          const activeModMs = activeRawSummary?.lastModifiedTime ? (Date.parse(String(activeRawSummary.lastModifiedTime)) || 0) : 0;
          const activeSummarySteps = Number.isFinite(Number(activeRawSummary?.stepCount)) ? Number(activeRawSummary.stepCount) : null;
          const effectiveStepsNow = observedStepCount !== null ? observedStepCount : activeSummarySteps;
          const activeHostRunning = Boolean(hostLive?.hasHostStore && hostLive.runningIds?.has?.(activeCid));
          const settledFastOnHost = Boolean(
            !pendingSend.rpcInFlight
            && !pendingSend.wsAbnormallyClosed
            && hostLive?.hasHostStore
            && !activeHostRunning
            && (
              (activeModMs > 0 && activeModMs >= pendingSend.sentAtMs)
              || (pendingSend.stage === 'queued' && !livePendingForActive && pendingSend.sawProgressAfterQueue)
            )
          );
          const settledQueuedWithoutHostStore = Boolean(
            !pendingSend.rpcInFlight
            && !pendingSend.wsAbnormallyClosed
            && pendingSend.stage === 'queued'
            && !isExpectedRunning
            && !livePendingForActive
            && pendingSend.sawProgressAfterQueue
          );
          const sigAdvanced = Boolean(pendingSend.baselineSig && progressSig && pendingSend.baselineSig !== progressSig);
          const stepsAdvanced = Boolean(
            pendingSend.baselineStepCount !== null
            && effectiveStepsNow !== null
            && effectiveStepsNow > pendingSend.baselineStepCount
          );
          if (settledFastOnHost || settledQueuedWithoutHostStore) {
            if (pendingSend.stage !== 'queued') {
              try { onProgressConfirmed(activeCid); } catch {}
            }
            pendingSendSlaByCascade.delete(activeCid);
          } else if (sigAdvanced || stepsAdvanced) {
            if (pendingSend.stage === 'queued') {
              // NEVER purge pendingSendVault on Turn 1 progress while Turn 2 is still queued in LS RAM!
              pendingSend.sawProgressAfterQueue = true;
              if (progressSig) pendingSend.baselineSig = progressSig;
              if (effectiveStepsNow !== null) pendingSend.baselineStepCount = effectiveStepsNow;
              pendingSend.sinceNoProgressMs = now;
              pendingSend.waitingModelTtft = false;
              pendingSend.lastProbeStalledMs = 0;
            } else {
              try { onProgressConfirmed(activeCid); } catch {}
              pendingSendSlaByCascade.delete(activeCid);
            }
          } else {
            if (!pendingSend.baselineSig && progressSig) pendingSend.baselineSig = progressSig;
            if (pendingSend.baselineStepCount === null && effectiveStepsNow !== null) {
              pendingSend.baselineStepCount = effectiveStepsNow;
            }
            const sendProbeRes = maybeProbePendingSend(activeCid, pendingSend, {
              now,
              isActive: true,
              effectiveStepsNow,
              stepSig,
              isBlockedByUserOrAsync: isWaitingForUser || isWaitingAsyncTask
            });
            if (sendProbeRes) return sendProbeRes;
          }
        }

        if (!isExpectedRunning || isWaitingForUser || isWaitingAsyncTask) {
          cascadeTracks.delete(activeCid);
        } else {
          const activeSummarySteps = Number.isFinite(Number(activeRawSummary?.stepCount))
            ? Number(activeRawSummary.stepCount)
            : 0;
          let entry = cascadeTracks.get(activeCid);
          if (!entry) {
            entry = {
              cid: activeCid,
              activeSig: progressSig,
              summarySig: buildHostSummarySig(activeRawSummary),
              parkedBgSummarySig: '',
              sinceMs: now,
              lastProgressAt: now,
              lastStepCount: observedStepCount !== null ? observedStepCount : activeSummarySteps,
              lastStepSignature: stepSig,
              lastProbeAt: 0,
              lastProbeStalledMs: 0,
              initialProbeDone: false,
              waitingModelTtft: false,
              requiredThresholdMs: cfg.confirmThresholdMs,
              lastSeenAt: now,
              alertedKind: null
            };
            cascadeTracks.set(activeCid, entry);
            pruneBoundedMap(cascadeTracks, cfg.maxTrackedCascades, activeCid);
          } else {
            if (scanHydrated && entry.activeSig && progressSig && entry.activeSig !== progressSig) {
              const curPending = pendingSendSlaByCascade.get(activeCid);
              if (!curPending || curPending.stage !== 'queued') {
                try { onProgressConfirmed(activeCid); } catch {}
              }
              entry.activeSig = progressSig;
              entry.sinceMs = now;
              entry.lastProgressAt = now;
              entry.lastProbeAt = 0;
              entry.lastProbeStalledMs = 0;
              entry.initialProbeDone = false;
              entry.waitingModelTtft = false;
              entry.requiredThresholdMs = cfg.confirmThresholdMs;
              entry.parkedBgSummarySig = '';
              entry.alertedKind = null;
            } else if (scanHydrated && !entry.activeSig && progressSig) {
              entry.activeSig = progressSig;
            }
            const nextSumSig = buildHostSummarySig(activeRawSummary);
            if (nextSumSig) {
              if (entry.summarySig && entry.summarySig !== nextSumSig) {
                entry.parkedBgSummarySig = '';
              }
              entry.summarySig = nextSumSig;
            }
            if (observedStepCount !== null) {
              entry.lastStepCount = observedStepCount;
            } else if (activeSummarySteps > entry.lastStepCount) {
              entry.lastStepCount = activeSummarySteps;
            }
            if (stepSig) entry.lastStepSignature = stepSig;
            entry.lastSeenAt = now;
          }

          const stalledMs = now - entry.sinceMs;
          const activeConfirmThreshold = entry.waitingModelTtft
            ? Math.max(cfg.confirmThresholdMs, Number(entry.requiredThresholdMs || cfg.modelWaitStallThresholdMs))
            : cfg.confirmThresholdMs;
          const activePending = pendingSendSlaByCascade.get(activeCid);
          const sharedLastProbeAt = activePending && activePending.waitingModelTtft
            ? Math.max(entry.lastProbeAt, Number(activePending.lastProbeAt || 0))
            : entry.lastProbeAt;
          const crossedConfirmThreshold = Boolean(
            entry.initialProbeDone === true
            && stalledMs >= activeConfirmThreshold
            && Number(entry.lastProbeStalledMs || 0) < activeConfirmThreshold
            && (sharedLastProbeAt === 0 || (now - sharedLastProbeAt) >= 5000)
          );
          const activeCooldownReady = sharedLastProbeAt === 0
            || (now - sharedLastProbeAt) >= cfg.probeCooldownMs
            || crossedConfirmThreshold;
          const isActiveParkedBg = Boolean(
            entry.parkedBgSummarySig
            && entry.summarySig
            && entry.parkedBgSummarySig === entry.summarySig
            && !activePending
          );
          if (stalledMs >= cfg.firstProbeMs && !probeInFlight && activeCooldownReady && !isActiveParkedBg) {
            const canConfirmSilentStall = entry.initialProbeDone === true && stalledMs >= activeConfirmThreshold;
            const effectiveProbeStalledMs = canConfirmSilentStall
              ? stalledMs
              : Math.min(stalledMs, Math.max(cfg.firstProbeMs, cfg.confirmThresholdMs - 1000));
            const probeStepCount = observedStepCount !== null
              ? observedStepCount
              : (entry.lastStepCount > 0 ? entry.lastStepCount : undefined);
            entry.lastProbeAt = now;
            entry.lastProbeStalledMs = stalledMs;
            if (activePending && activePending.waitingModelTtft) {
              activePending.lastProbeAt = now;
            }
            launchProbe({
              cascadeId: activeCid,
              stalledMs: effectiveProbeStalledMs,
              ...(probeStepCount !== undefined ? { lastStepCount: probeStepCount } : {}),
              lastStepSignature: stepSig || entry.lastStepSignature || '',
              expectedRunning: true
            }, (res) => {
              const cur = cascadeTracks.get(activeCid);
              if (cur && typeof res.observedStepSignature === 'string' && res.observedStepSignature) {
                cur.lastStepSignature = res.observedStepSignature;
              }
              if (
                res.state === 'progressing'
                || res.state === 'active_child_process'
                || res.state === 'waiting_for_user'
                || res.state === 'waiting_async_task'
                || res.state === 'waiting_background_task'
              ) {
                if (cur) {
                  cur.sinceMs = nowFn();
                  cur.initialProbeDone = false;
                  cur.lastProbeStalledMs = 0;
                  cur.waitingModelTtft = false;
                  cur.requiredThresholdMs = cfg.confirmThresholdMs;
                  if (res.state === 'waiting_background_task' && cur.summarySig) {
                    cur.parkedBgSummarySig = cur.summarySig;
                  }
                }
                return;
              }
              if (res.state === 'healthy') {
                if (cur) {
                  cur.initialProbeDone = true;
                  if (res.waitingModelTtft === true) {
                    cur.waitingModelTtft = true;
                    cur.requiredThresholdMs = Number.isFinite(Number(res.requiredThresholdMs))
                      ? Number(res.requiredThresholdMs)
                      : cfg.modelWaitStallThresholdMs;
                  } else if (res.waitingModelTtft === false) {
                    cur.waitingModelTtft = false;
                    cur.requiredThresholdMs = cfg.confirmThresholdMs;
                  }
                }
                return;
              }
              if (res.state === 'ls_rpc_unresponsive' || (res.state === 'silent_turn_stalled' && canConfirmSilentStall)) {
                const effectiveKind = (res.state === 'silent_turn_stalled' && res.scope === 'multi_session_fleet' && Number(res.stalledCount || 0) >= 2)
                  ? 'fleet_sessions_stalled'
                  : res.state;
                if (cur) cur.alertedKind = effectiveKind;
                emitAlertRespectingDismiss({
                  kind: effectiveKind,
                  cascadeId: activeCid,
                  stalledMs,
                  scope: res.scope,
                  stalledCount: res.stalledCount,
                  stalledCascadeIds: res.stalledCascadeIds,
                  lastStepType: res.lastStepType,
                  detectedAt: nowFn(),
                  cleared: false
                });
              }
            });
            return { action: 'probed_active_cascade', cascadeId: activeCid, stalledMs, canConfirmSilentStall };
          }
        }
      }

      for (const [cid, entry] of Array.from(pendingSendSlaByCascade.entries())) {
        if (cid === activeCid) continue;
        if (hostLive?.cancelingIds?.has?.(cid) || hostLive?.archivedIds?.has?.(cid)) continue;
        const bgSummary = lookupHostRawSummary(hostLive, cid);
        const bgBlocked = Boolean(
          hostLive?.waitingIds?.has?.(cid)
          || hostLive?.asyncWaitingIds?.has?.(cid)
          || isHostSummaryWaitingAsync(bgSummary)
        );
        const track = cascadeTracks.get(cid);
        const bgStepCount = track && track.lastStepCount > 0 ? track.lastStepCount : null;
        const bgRes = maybeProbePendingSend(cid, entry, {
          now,
          isActive: false,
          effectiveStepsNow: bgStepCount,
          stepSig: track ? track.lastStepSignature : '',
          isBlockedByUserOrAsync: bgBlocked
        });
        if (bgRes) return bgRes;
      }

      const bgStalled = [];
      for (const [cid, entry] of cascadeTracks.entries()) {
        if (cid === activeCid) continue;
        if (entry.parkedBgSummarySig && entry.summarySig && entry.parkedBgSummarySig === entry.summarySig) {
          continue;
        }
        const bgStalledMs = now - entry.sinceMs;
        if (bgStalledMs >= cfg.fleetBgStallMs) {
          const bgSummary = lookupHostRawSummary(hostLive, cid);
          bgStalled.push({ entry, bgStalledMs, isSubagent: isHostSummarySubagent(bgSummary) });
        }
      }
      if (
        bgStalled.length > 0
        && !probeInFlight
        && (lastFleetProbeAt === 0 || (now - lastFleetProbeAt) >= cfg.fleetBgProbeCooldownMs)
      ) {
        // Prioritize top-level user sessions ahead of subagents so large Swarm fleets cannot starve main chats,
        // then round-robin by oldest lastProbeAt first so errored/skipped candidates cannot starve others.
        bgStalled.sort((a, b) => {
          if (a.isSubagent !== b.isSubagent) return a.isSubagent ? 1 : -1;
          const pa = Number(a.entry.lastProbeAt || 0);
          const pb = Number(b.entry.lastProbeAt || 0);
          if (pa !== pb) return pa - pb;
          return b.bgStalledMs - a.bgStalledMs;
        });
        const top = bgStalled.slice(0, 4);
        const maxBgStalledMs = top.reduce((m, item) => Math.max(m, item.bgStalledMs), 0);
        lastFleetProbeAt = now;
        for (const item of top) item.entry.lastProbeAt = now;
        launchProbe({
          probeMode: 'fleet_stalled',
          activeCascadeId: activeCid || undefined,
          stalledMs: maxBgStalledMs,
          candidates: top.map((item) => ({
            cascadeId: item.entry.cid,
            lastStepCount: item.entry.lastStepCount,
            lastStepSignature: item.entry.lastStepSignature,
            stalledMs: item.bgStalledMs
          })),
          expectedRunning: true
        }, (res) => {
          const observedSigs = res.observedStepSignatures && typeof res.observedStepSignatures === 'object'
            ? res.observedStepSignatures
            : null;
          if (observedSigs) {
            for (const [rawId, sigVal] of Object.entries(observedSigs)) {
              if (typeof sigVal !== 'string' || !sigVal) continue;
              const oCid = normalizeCascadeId(rawId);
              const oEntry = oCid ? cascadeTracks.get(oCid) : null;
              if (oEntry) oEntry.lastStepSignature = sigVal;
            }
          }
          const parkedBgSet = new Set(
            (Array.isArray(res.parkedBackgroundCascadeIds) ? res.parkedBackgroundCascadeIds : [])
              .map((rawId) => normalizeCascadeId(rawId))
              .filter(Boolean)
          );
          const healthyIds = Array.isArray(res.healthyCascadeIds) ? res.healthyCascadeIds : [];
          if (healthyIds.length > 0 || parkedBgSet.size > 0) {
            const resetAt = nowFn();
            const mergedIds = new Set(healthyIds.map((rawId) => normalizeCascadeId(rawId)).filter(Boolean));
            for (const pCid of parkedBgSet) mergedIds.add(pCid);
            for (const hCid of mergedIds) {
              const hEntry = cascadeTracks.get(hCid);
              if (hEntry) {
                hEntry.sinceMs = resetAt;
                hEntry.initialProbeDone = false;
                hEntry.lastProbeStalledMs = 0;
                hEntry.waitingModelTtft = false;
                hEntry.requiredThresholdMs = cfg.confirmThresholdMs;
                if (parkedBgSet.has(hCid) && hEntry.summarySig) {
                  hEntry.parkedBgSummarySig = hEntry.summarySig;
                }
              }
            }
          }
          if (res.state === 'healthy' && res.waitingModelTtft === true && res.cascadeId) {
            const wCid = normalizeCascadeId(res.cascadeId);
            const wEntry = wCid ? cascadeTracks.get(wCid) : null;
            if (wEntry) {
              wEntry.waitingModelTtft = true;
              wEntry.requiredThresholdMs = Number.isFinite(Number(res.requiredThresholdMs))
                ? Number(res.requiredThresholdMs)
                : cfg.modelWaitStallThresholdMs;
            }
          }
          if (
            res.state === 'fleet_sessions_stalled'
            || res.state === 'background_session_stalled'
            || res.state === 'silent_turn_stalled'
            || res.state === 'ls_rpc_unresponsive'
          ) {
            const effectiveKind = (res.state === 'silent_turn_stalled' && res.scope === 'background_session')
              ? 'background_session_stalled'
              : res.state;
            emitAlertRespectingDismiss({
              kind: effectiveKind,
              cascadeId: res.cascadeId || top[0].entry.cid,
              stalledMs: Number.isFinite(Number(res.stalledMs)) ? Number(res.stalledMs) : maxBgStalledMs,
              scope: res.scope || (effectiveKind === 'background_session_stalled' ? 'background_session' : undefined),
              stalledCount: res.stalledCount || (Array.isArray(res.stalledCascadeIds) ? res.stalledCascadeIds.length : 1),
              stalledCascadeIds: res.stalledCascadeIds,
              lastStepType: res.lastStepType,
              detectedAt: nowFn(),
              cleared: false
            });
          }
        });
        return { action: 'probed_fleet_background', candidateCount: top.length, stalledMs: maxBgStalledMs };
      }

      return { action: 'idle' };
    }

    function getSnapshotForTest() {
      return {
        cascadeTrackCount: cascadeTracks.size,
        cascadeTracks: Array.from(cascadeTracks.values()).map((e) => ({ ...e })),
        pendingStartCascade: pendingStartCascade ? { ...pendingStartCascade } : null,
        pendingRouteLoad: pendingRouteLoad ? { ...pendingRouteLoad } : null,
        pendingSendSlaCount: pendingSendSlaByCascade.size,
        pendingSendSla: Array.from(pendingSendSlaByCascade.values()).map((e) => ({ ...e })),
        wsInFlightCount: wsInFlightByKey.size,
        ws1006RecentCount: ws1006Timestamps.length,
        probeInFlight
      };
    }

    function flushActiveProbeForTest() {
      return activeProbePromise || Promise.resolve(null);
    }

    return {
      tick,
      noteRouteNavigation,
      noteStartCascadeBegin,
      noteStartCascadeSettled,
      noteSendBegin,
      noteSendSettled,
      noteWsStreamStart,
      noteWsStreamCancel,
      noteWsInboundFrame,
      noteWsSocketClosed,
      hasActiveWsStreams,
      noteQueuedCancel,
      noteCancel,
      noteAlertDismissed,
      isAlertDismissed,
      resetAll,
      getSnapshotForTest,
      flushActiveProbeForTest
    };
  }

  return {
    LS_WATCHDOG_DEFAULTS,
    matchRendererLsConsoleFreezeMessage,
    extractWsFrameWatchdogProcedure,
    createLsWatchdogController
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    LS_WATCHDOG_DEFAULTS,
    matchRendererLsConsoleFreezeMessage,
    extractWsFrameWatchdogProcedure,
    createLsWatchdogController
  };
}
