'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..');
const SIDEBAR_FOLDERS_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'sidebar-folders.js');
const SIDEBAR_RECENT_PATH = path.join(REPO_ROOT, 'src', 'renderer', 'sidebar-recent.js');
const THIS_TEST_PATH = __filename;

const foldersUi = require(SIDEBAR_FOLDERS_PATH);
const recentUi = require(SIDEBAR_RECENT_PATH);
const { auditUiThemeTokens, auditUiThemeDiff } = require(
  path.join(REPO_ROOT, 'scripts', 'check-ui-theme-tokens.js')
);

function findJsComments(source) {
  const hits = [];
  let state = 'code';
  let line = 1;
  let quote = '';
  let regexClass = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1] || '';
    if (ch === '\n') {
      line += 1;
      if (state === 'lineComment') state = 'code';
      continue;
    }
    if (state === 'lineComment') continue;
    if (state === 'blockComment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        i += 1;
      }
      continue;
    }
    if (state === 'string') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) state = 'code';
      continue;
    }
    if (state === 'template') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '`') state = 'code';
      continue;
    }
    if (state === 'regex') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === '[') regexClass = true;
      else if (ch === ']') regexClass = false;
      else if (ch === '/' && !regexClass) state = 'code';
      continue;
    }
    if (ch === "'" || ch === '"') {
      state = 'string';
      quote = ch;
      continue;
    }
    if (ch === '`') {
      state = 'template';
      continue;
    }
    if (ch === '/' && next === '/') {
      hits.push({ kind: 'line', line });
      state = 'lineComment';
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      hits.push({ kind: 'block', line });
      state = 'blockComment';
      i += 1;
      continue;
    }
    if (ch === '/') {
      let k = i - 1;
      while (k >= 0 && /\s/.test(source[k])) k -= 1;
      const prev = k >= 0 ? source[k] : '';
      if (!prev || '=(,:;[!&|?{}~+-*%^<>'.includes(prev)) {
        state = 'regex';
        regexClass = false;
      }
    }
  }
  return hits;
}

function parseRgbChannels(cssColor) {
  const m = String(cssColor || '').match(
    /rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i
  );
  if (m) {
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4])
    };
  }
  const sm = String(cssColor || '').match(
    /color\(\s*srgb\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)(?:\s*\/\s*([-+\d.eE]+))?\s*\)/i
  );
  if (sm) {
    return {
      r: Math.round(Number(sm[1]) * 255),
      g: Math.round(Number(sm[2]) * 255),
      b: Math.round(Number(sm[3]) * 255),
      a: sm[4] === undefined ? 1 : Number(sm[4])
    };
  }
  return null;
}

function resolveChromiumBinary() {
  const localAppData = process.env.LOCALAPPDATA || '';
  const dynamicPlaywrightBins = [];
  if (localAppData) {
    const pwRoot = path.join(localAppData, 'ms-playwright');
    if (fs.existsSync(pwRoot)) {
      for (const entry of fs.readdirSync(pwRoot)) {
        if (entry.startsWith('chromium_headless_shell-')) {
          dynamicPlaywrightBins.push(
            path.join(pwRoot, entry, 'chrome-headless-shell.exe'),
            path.join(pwRoot, entry, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
          );
        }
      }
    }
  }
  const candidates = [
    'C:\\Users\\elvis\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1260\\chrome-headless-shell.exe',
    'C:\\Users\\elvis\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1260\\chrome-headless-shell-win64\\chrome-headless-shell.exe',
    ...dynamicPlaywrightBins,
    process.env.CHROME_PATH,
    process.env.AG_TEST_BROWSER_PATH,
    process.env.EDGE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome'
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

async function waitForDevToolsWsUrl(port, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  const endpoint = ['http:', '', `127.0.0.1:${port}`, 'json', 'list'].join('/');
  while (Date.now() < deadline) {
    try {
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(1500) });
      if (res.ok) {
        const targets = await res.json();
        const pageTarget = Array.isArray(targets)
          ? targets.find((item) => item && item.type === 'page' && item.webSocketDebuggerUrl)
          : null;
        if (pageTarget) return pageTarget.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Timed out waiting for headless Chromium CDP target');
}

async function launchHeadlessChromium() {
  const bin = resolveChromiumBinary();
  assert.ok(bin, 'Chromium binary is required for W97 headless E2E verification');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
    res.end('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  const startUrl = `http://127.0.0.1:${httpPort}/`;
  const isHeadlessShell = path.basename(bin).toLowerCase().includes('headless-shell');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-w97-chrome-'));
  const args = [
    isHeadlessShell ? '--headless' : '--headless=new',
    '--disable-gpu',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=1280,900',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    startUrl
  ];
  const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

  let stderrBuf = '';
  let port = 0;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out reading Chromium DevTools port: ${stderrBuf}`));
    }, 12000);
    const onData = (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        port = Number(m[1]);
        clearTimeout(timer);
        resolve();
      }
    };
    proc.stderr.on('data', onData);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      if (!port) reject(new Error(`Chromium exited early (${code}): ${stderrBuf}`));
    });
  });

  const wsUrl = await waitForDevToolsWsUrl(port);
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve(), { once: true });
    ws.addEventListener('error', (err) => reject(err), { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data || '{}'));
    if (Object.hasOwn(msg, 'id') && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
    }
  });

  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res && res.exceptionDetails) {
      const text =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        JSON.stringify(res.exceptionDetails);
      throw new Error(`Chromium eval failed: ${text}`);
    }
    return res?.result?.value;
  }

  async function close() {
    try {
      await send('Browser.close').catch(() => {});
    } catch {}
    try {
      ws.close();
    } catch {}
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) {
      try {
        proc.kill();
      } catch {}
      if (process.platform === 'win32') {
        try {
          spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true
          });
        } catch {}
      }
    }
    await new Promise((resolve) => {
      if (proc.exitCode !== null || proc.signalCode !== null) {
        resolve();
        return;
      }
      const t = setTimeout(resolve, 1200);
      proc.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
    try {
      server.closeAllConnections?.();
    } catch {}
    await new Promise((resolve) => server.close(resolve));
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 });
    } catch {}
  }

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false
  });
  for (let i = 0; i < 30; i += 1) {
    const ready = await evaluate(
      `document.readyState === 'complete' && location.origin.startsWith('http://127.0.0.1:')`
    );
    if (ready) break;
    await new Promise((r) => setTimeout(r, 40));
  }

  return { bin, send, evaluate, close };
}

test('W97-1: strict hygiene (zero comments, Object.hasOwn, zero will-change, zero scrollbar-width: thin) and UI theme token gates', () => {
  const foldersSrc = fs.readFileSync(SIDEBAR_FOLDERS_PATH, 'utf8');
  const recentSrc = fs.readFileSync(SIDEBAR_RECENT_PATH, 'utf8');
  const testSrc = fs.readFileSync(THIS_TEST_PATH, 'utf8');

  assert.deepEqual(findJsComments(foldersSrc), [], 'sidebar-folders.js must have zero JS comments');
  assert.deepEqual(findJsComments(recentSrc), [], 'sidebar-recent.js must have zero JS comments');
  assert.deepEqual(findJsComments(testSrc), [], 'W97 test file must have zero JS comments');

  const forbiddenHasOwn = ['.hasOwn', 'Property('].join('');
  assert.equal(
    foldersSrc.includes(forbiddenHasOwn),
    false,
    'sidebar-folders.js must use Object.hasOwn'
  );
  assert.equal(
    recentSrc.includes(forbiddenHasOwn),
    false,
    'sidebar-recent.js must use Object.hasOwn'
  );
  assert.equal(testSrc.includes(forbiddenHasOwn), false, 'W97 test file must use Object.hasOwn');

  assert.equal(
    /will-change/i.test(foldersSrc),
    false,
    'sidebar-folders.js must not add will-change'
  );
  assert.equal(
    /scrollbar-width\s*:\s*thin/i.test(foldersSrc),
    false,
    'sidebar-folders.js must not set scrollbar-width: thin'
  );
  assert.equal(
    /scrollbar-width\s*:\s*thin/i.test(recentSrc),
    false,
    'sidebar-recent.js must not set scrollbar-width: thin'
  );

  const foldersCss = foldersUi.buildSidebarFoldersCss();
  assert.match(foldersCss, /\.ag-sf-tree\s*\{[^}]*overscroll-behavior-y\s*:\s*contain/);
  assert.match(foldersCss, /\.ag-sf-menu\.is-options-popover\s*\{[^}]*min-width\s*:\s*316px/);
  assert.match(foldersCss, /\.ag-sf-switch\s*\{[^}]*width\s*:\s*34px[^}]*height\s*:\s*18px/);

  const recentCss = recentUi.buildSidebarRecentCss();
  assert.match(
    recentCss,
    /\.ag-sbr-sticky-slot:not\(\[data-active="true"\]\)\s*\{[^}]*transition\s*:\s*none\s*!important/
  );
  assert.match(
    recentCss,
    /\.ag-sbr-section\[data-sticky-suppressed="true"\]\s+\[data-testid="ag-sidebar-recent-header"\]\s*\{[^}]*opacity\s*:\s*0\s*!important/
  );

  const themeReport = auditUiThemeTokens({ rootDir: REPO_ROOT, checkDocs: true });
  assert.equal(
    themeReport.ok,
    true,
    `UI theme token audit failed: ${JSON.stringify(themeReport.violations)}`
  );

  const diffReport = auditUiThemeDiff({ rootDir: REPO_ROOT, diffBase: 'HEAD' });
  assert.equal(
    diffReport.ok,
    true,
    `UI theme diff audit failed: ${JSON.stringify(diffReport.violations)}`
  );
});

test(
  'W97-2: Headless Chromium verifies unified Project Folders options popover (host/custom theme sync, switch rows, single-line label, in-place toggle)',
  { timeout: 45000 },
  async (t) => {
    const browser = await launchHeadlessChromium();
    t.after(async () => {
      await browser.close();
    });

    await browser.evaluate(fs.readFileSync(SIDEBAR_FOLDERS_PATH, 'utf8'));

    const res = await browser.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const hostStyle = document.createElement('style');
      hostStyle.textContent = [
        ':root {',
        '  --ag-host-bg: #18181b;',
        '  --ag-host-fg: #f4f4f5;',
        '  --ag-host-fg-secondary: #a1a1aa;',
        '  --ag-host-fg-muted: #71717a;',
        '  --ag-host-border: rgba(255, 255, 255, 0.09);',
        '  --ag-host-control-border: #8b8b8b;',
        '  --ag-host-accent: #10b981;',
        '  --ag-host-accent-border: #34d399;',
        '  --ag-host-accent-soft-bg: rgba(16, 185, 129, 0.16);',
        '  --ag-host-accent-on-soft: #d1fae5;',
        '  --ag-panel-popover-bg: #323232;',
        '  --ag-panel-popover-fg: #f4f4f5;',
        '  --ag-panel-popover-fg-secondary: #b8bcc6;',
        '  --ag-panel-row-bg: #26262a;',
        '  --ag-panel-inset: #1f1f23;',
        '}',
        ':root[data-host-theme="light"] {',
        '  --ag-host-bg: #f8fafc;',
        '  --ag-host-fg: #18181b;',
        '  --ag-host-fg-secondary: #52525b;',
        '  --ag-host-fg-muted: #71717a;',
        '  --ag-host-border: rgba(15, 23, 42, 0.10);',
        '  --ag-host-control-border: #94a3b8;',
        '  --ag-panel-popover-bg: #ffffff;',
        '  --ag-panel-popover-fg: #18181b;',
        '  --ag-panel-popover-fg-secondary: #52525b;',
        '  --ag-panel-row-bg: #f1f5f9;',
        '  --ag-panel-inset: #e2e8f0;',
        '}',
        'body { margin: 0; background: var(--ag-host-bg); color: var(--ag-host-fg); font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; }',
        '.sidebar-shell { width: 268px; height: 760px; padding: 8px 6px; background: var(--ag-host-bg); display: flex; flex-direction: column; box-sizing: border-box; }'
      ].join('\\n');
      document.head.appendChild(hostStyle);

      const shell = document.createElement('aside');
      shell.className = 'sidebar-shell';
      shell.setAttribute('data-testid', 'left-sidebar');
      const nativeList = document.createElement('div');
      nativeList.setAttribute('data-testid', 'conversation-list-sidebar');
      shell.appendChild(nativeList);
      document.body.appendChild(shell);

      let currentTheme = 'dark';
      const savedPatches = [];
      let persistedState = {
        sectionCollapsed: false,
        hideEmptyProjects: false,
        hideFiledFromNativeList: true,
        collapsedById: { 'outside-of-project': true },
        pinnedFolderIds: [],
        customFolders: [],
        sessionFolderOverrides: {}
      };

      const ctrl = window.AGSidebarFolders.createSidebarFoldersController({
        document,
        window,
        getTheme: () => currentTheme,
        getLang: () => 'zh-CN',
        getAccountScopeKey: () => 'w97-user',
        readSummaries: () => ({}),
        invokeAction: async (req) => {
          if (req.action === 'load') {
            return {
              ok: true,
              projects: [
                { id: 'proj-1', name: '项目一', isOutsideOfProject: false, isCliProject: false, rehomeEligible: true }
              ],
              state: JSON.parse(JSON.stringify(persistedState))
            };
          }
          if (req.action === 'save_state') {
            savedPatches.push(JSON.parse(JSON.stringify(req)));
            if (typeof req.hideFiledFromNativeList === 'boolean') {
              persistedState.hideFiledFromNativeList = req.hideFiledFromNativeList;
            }
            if (typeof req.hideEmptyProjects === 'boolean') {
              persistedState.hideEmptyProjects = req.hideEmptyProjects;
            }
            return { ok: true, state: JSON.parse(JSON.stringify(persistedState)) };
          }
          return { ok: true, state: JSON.parse(JSON.stringify(persistedState)) };
        }
      });

      ctrl.mount();
      await sleep(40);

      const optsBtn = document.querySelector('[data-ag-sf-options="true"]');
      optsBtn.click();
      await sleep(180);

      const menu = document.querySelector('[data-testid="ag-sidebar-folders-menu"]');
      const menuCs = getComputedStyle(menu);
      const rows = Array.from(menu.querySelectorAll('[role="menuitemcheckbox"]'));
      const firstLabel = rows[0]?.querySelector('.ag-sf-menu-item-label');
      const thirdLabel = rows[2]?.querySelector('.ag-sf-menu-item-label');
      const firstSwitch = rows[0]?.querySelector('.ag-sf-switch');
      const firstThumb = rows[0]?.querySelector('.ag-sf-switch-thumb');

      const countLabelLines = (el) => {
        if (!el || !el.firstChild) return 0;
        const range = document.createRange();
        range.selectNodeContents(el.firstChild);
        const textRects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
        const distinctLines = [];
        for (const r of textRects) {
          if (!distinctLines.some((y) => Math.abs(y - r.top) < 4)) distinctLines.push(r.top);
        }
        return distinctLines.length;
      };

      const darkSnapshot = {
        hasOptionsClass: menu.classList.contains('is-options-popover'),
        surfaceSource: menu.getAttribute('data-surface-source'),
        dataTheme: menu.getAttribute('data-theme'),
        backgroundColor: menuCs.backgroundColor,
        borderColor: menuCs.borderTopColor,
        boxShadow: menuCs.boxShadow,
        menuWidth: Math.round(menu.getBoundingClientRect().width),
        menuOverflowX: menu.scrollWidth > menu.clientWidth + 1,
        switchRowCount: rows.length,
        captionText: menu.querySelector('.ag-sf-menu-caption')?.textContent || '',
        firstLabelText: firstLabel.textContent,
        secondLabelText: rows[1]?.querySelector('.ag-sf-menu-item-label')?.textContent || '',
        thirdLabelText: thirdLabel?.textContent || '',
        firstLineCount: countLabelLines(firstLabel),
        thirdLineCount: countLabelLines(thirdLabel),
        firstLabelOverflow: firstLabel.scrollWidth > firstLabel.clientWidth + 1,
        thirdLabelOverflow: thirdLabel ? thirdLabel.scrollWidth > thirdLabel.clientWidth + 1 : true,
        switchTrackW: Math.round(firstSwitch.getBoundingClientRect().width),
        switchTrackH: Math.round(firstSwitch.getBoundingClientRect().height),
        initialChecked0: rows[0].getAttribute('aria-checked'),
        initialChecked1: rows[1].getAttribute('aria-checked'),
        initialChecked2: rows[2]?.getAttribute('aria-checked') || '',
        initialThumbTransform0: getComputedStyle(firstThumb).transform
      };

      rows[0].click();
      await sleep(30);
      const afterToggle0 = {
        menuStillOpen: menu.isConnected === true,
        checked0: rows[0].getAttribute('aria-checked'),
        checked1: rows[1].getAttribute('aria-checked')
      };

      rows[1].click();
      await sleep(30);
      const afterToggle1 = {
        menuStillOpen: menu.isConnected === true,
        checked0: rows[0].getAttribute('aria-checked'),
        checked1: rows[1].getAttribute('aria-checked'),
        savedPatches: savedPatches.map((p) => ({
          hideFiledFromNativeList: p.hideFiledFromNativeList,
          hideEmptyProjects: p.hideEmptyProjects
        }))
      };

      currentTheme = 'light';
      document.documentElement.setAttribute('data-host-theme', 'light');
      window.dispatchEvent(new Event('ag-host-theme-palette-change'));
      await sleep(10);
      const lightSnapshot = {
        dataTheme: menu.getAttribute('data-theme'),
        surfaceSource: menu.getAttribute('data-surface-source'),
        backgroundColor: getComputedStyle(menu).backgroundColor,
        borderColor: getComputedStyle(menu).borderTopColor
      };

      currentTheme = 'dark';
      document.documentElement.removeAttribute('data-host-theme');
      document.documentElement.style.setProperty('--ag-custom-panel-bg', '#231942');
      document.documentElement.style.setProperty('--ag-panel-popover-bg', '#2d2054');
      window.dispatchEvent(new Event('ag-host-theme-palette-change'));
      await sleep(10);
      const customSnapshot = {
        dataTheme: menu.getAttribute('data-theme'),
        surfaceSource: menu.getAttribute('data-surface-source'),
        backgroundColor: getComputedStyle(menu).backgroundColor
      };

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await sleep(15);
      const afterEsc = {
        menuRemoved: document.querySelector('[data-testid="ag-sidebar-folders-menu"]') === null,
        focusedOnOptionsBtn: document.activeElement?.getAttribute?.('data-ag-sf-options') === 'true'
      };

      ctrl.dispose();
      return { darkSnapshot, afterToggle0, afterToggle1, lightSnapshot, customSnapshot, afterEsc };
    })()`);

    const d = res.darkSnapshot;
    assert.equal(d.hasOptionsClass, true);
    assert.equal(d.surfaceSource, 'host-theme');
    assert.equal(d.dataTheme, 'dark');
    assert.equal(d.switchRowCount, 3);
    assert.equal(d.captionText, '显示选项');
    assert.equal(d.firstLabelText, '归类后从原列表（运行中/空闲）隐藏');
    assert.equal(d.secondLabelText, '隐藏空项目文件夹');
    assert.equal(d.thirdLabelText, '跨账号共享置顶与文件夹布局');
    assert.equal(
      d.firstLineCount,
      1,
      `Expected single-line label with zero orphan wrap, got ${d.firstLineCount} lines`
    );
    assert.equal(
      d.thirdLineCount,
      1,
      `Expected single-line 3rd label with zero orphan wrap, got ${d.thirdLineCount} lines`
    );
    assert.equal(d.firstLabelOverflow, false);
    assert.equal(d.thirdLabelOverflow, false);
    assert.equal(d.menuOverflowX, false);
    assert.equal(d.switchTrackW, 34);
    assert.equal(d.switchTrackH, 18);
    assert.equal(d.initialChecked0, 'true');
    assert.equal(d.initialChecked1, 'false');
    assert.equal(d.initialChecked2, 'true');

    const darkBg = parseRgbChannels(d.backgroundColor);
    assert.ok(
      darkBg &&
        darkBg.r >= 24 &&
        darkBg.r <= 42 &&
        darkBg.g >= 24 &&
        darkBg.g <= 42 &&
        darkBg.b >= 26 &&
        darkBg.b <= 44,
      `Expected host-blended dark popover surface, got ${d.backgroundColor}`
    );
    assert.equal(
      d.borderColor.includes('rgb(139, 139, 139)'),
      false,
      `Popover border must not use harsh #8b8b8b control border, got ${d.borderColor}`
    );

    assert.equal(res.afterToggle0.menuStillOpen, true);
    assert.equal(res.afterToggle0.checked0, 'false');
    assert.equal(res.afterToggle0.checked1, 'false');
    assert.equal(res.afterToggle1.menuStillOpen, true);
    assert.equal(res.afterToggle1.checked0, 'false');
    assert.equal(res.afterToggle1.checked1, 'true');
    assert.equal(res.afterToggle1.savedPatches.length, 2);
    assert.equal(res.afterToggle1.savedPatches[0].hideFiledFromNativeList, false);
    assert.equal(res.afterToggle1.savedPatches[1].hideEmptyProjects, true);

    assert.equal(res.lightSnapshot.dataTheme, 'light');
    const lightBg = parseRgbChannels(res.lightSnapshot.backgroundColor);
    assert.ok(
      lightBg && lightBg.r >= 245 && lightBg.g >= 245 && lightBg.b >= 245,
      `Expected crisp light popover surface, got ${res.lightSnapshot.backgroundColor}`
    );

    assert.equal(res.customSnapshot.surfaceSource, 'custom-panel');
    assert.equal(res.customSnapshot.backgroundColor, 'rgb(45, 32, 84)');

    assert.equal(res.afterEsc.menuRemoved, true);
    assert.equal(res.afterEsc.focusedOnOptionsBtn, true);

    t.diagnostic(
      JSON.stringify({
        darkBg: d.backgroundColor,
        darkBorder: d.borderColor,
        menuWidthPx: d.menuWidth,
        switchRowCount: d.switchRowCount,
        firstLineCount: d.firstLineCount,
        lightBg: res.lightSnapshot.backgroundColor,
        customBg: res.customSnapshot.backgroundColor
      })
    );
  }
);

test(
  'W97-3: Headless Chromium verifies wheel ownership in expanded Project Folders, non-overflow scroll guard, and zero dual-header frames on upward scroll sweep',
  { timeout: 60000 },
  async (t) => {
    const browser = await launchHeadlessChromium();
    t.after(async () => {
      await browser.close();
    });

    await browser.evaluate(fs.readFileSync(SIDEBAR_FOLDERS_PATH, 'utf8'));
    await browser.evaluate(fs.readFileSync(SIDEBAR_RECENT_PATH, 'utf8'));

    const setup = await browser.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const style = document.createElement('style');
      style.textContent = [
        ':root { --sidebar: #18181b; --foreground: #f4f4f5; --muted-foreground: #a1a1aa; --ag-host-bg: #18181b; --ag-host-fg: #f4f4f5; --ag-host-fg-secondary: #a1a1aa; --ag-host-border: rgba(255,255,255,0.08); --ag-panel-popover-bg: #26262a; --ag-panel-popover-fg: #f4f4f5; --ag-host-accent: #10b981; }',
        'html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #18181b; color: #f4f4f5; font-family: "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; overflow: hidden; }',
        '#sidebar-aside { width: 268px; height: 700px; display: flex; flex-direction: column; background: #18181b; border-right: 1px solid rgba(255,255,255,0.08); box-sizing: border-box; }',
        '#list-host { flex: 1 1 0%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }',
        '[data-testid="conversation-list-sidebar"] { flex: 1 1 0%; min-height: 0; overflow-y: auto; overflow-x: hidden; position: relative; }',
        '.native-inner { display: flex; flex-direction: column; gap: 2px; padding: 4px 8px; box-sizing: border-box; }',
        '.native-hdr { height: 28px; display: flex; align-items: center; font-size: 12px; color: #a1a1aa; flex-shrink: 0; }',
        '.native-row { height: 34px; display: flex; align-items: center; padding: 0 8px; border-radius: 6px; font-size: 12.5px; color: #e4e4e7; flex-shrink: 0; box-sizing: border-box; }'
      ].join('\\n');
      document.head.appendChild(style);

      const aside = document.createElement('aside');
      aside.id = 'sidebar-aside';
      aside.setAttribute('data-sidebar', 'sidebar');
      const listHost = document.createElement('div');
      listHost.id = 'list-host';
      const convList = document.createElement('div');
      convList.setAttribute('data-testid', 'conversation-list-sidebar');
      const nativeInner = document.createElement('div');
      nativeInner.className = 'native-inner';
      convList.appendChild(nativeInner);
      listHost.appendChild(convList);
      aside.appendChild(listHost);
      document.body.appendChild(aside);

      const buildNativeRows = (count) => {
        nativeInner.innerHTML = '';
        let vIdx = 0;
        const projHdr = document.createElement('div');
        projHdr.className = 'native-hdr';
        projHdr.setAttribute('data-index', String(vIdx++));
        projHdr.setAttribute('data-testid', 'section-header');
        projHdr.setAttribute('data-section-id', 'main-section-header');
        projHdr.textContent = '项目';
        nativeInner.appendChild(projHdr);

        const convHdr = document.createElement('div');
        convHdr.className = 'native-hdr';
        convHdr.setAttribute('data-index', String(vIdx++));
        convHdr.setAttribute('data-testid', 'section-header');
        convHdr.textContent = '对话';
        nativeInner.appendChild(convHdr);

        for (let i = 0; i < count; i += 1) {
          const row = document.createElement('div');
          row.className = 'native-row';
          row.setAttribute('data-index', String(vIdx++));
          row.setAttribute('data-testid', 'conversation-row-sidebar');
          row.setAttribute('data-cascade-id', 'native-' + i);
          row.textContent = i === 0 ? '提示词' : (i === 1 ? '赞盛' : ('会话 ' + i));
          nativeInner.appendChild(row);
        }
      };
      buildNativeRows(24);

      const diskProjects = [];
      for (let i = 1; i <= 16; i += 1) {
        diskProjects.push({
          id: 'proj-' + i,
          name: '项目目录-' + i,
          isOutsideOfProject: false,
          isCliProject: false,
          rehomeEligible: true
        });
      }

      const now = Date.now();
      const summaries = {
        'r1': { id: 'r1', projectId: 'proj-1', annotations: { title: 'Replying With OK Only' }, lastModifiedTime: now - 60000 },
        'r2': { id: 'r2', projectId: 'proj-2', annotations: { title: 'Steam Controller Setup' }, lastModifiedTime: now - 120000 },
        'r3': { id: 'r3', projectId: 'proj-3', annotations: { title: 'Weekend Stargazing Notes' }, lastModifiedTime: now - 180000 }
      };

      const folderState = {
        sectionCollapsed: false,
        hideEmptyProjects: false,
        hideFiledFromNativeList: false,
        collapsedById: { 'outside-of-project': true },
        pinnedFolderIds: [],
        customFolders: [],
        sessionFolderOverrides: {}
      };

      const foldersCtrl = window.AGSidebarFolders.createSidebarFoldersController({
        document,
        window,
        getTheme: () => 'dark',
        getLang: () => 'zh-CN',
        getAccountScopeKey: () => 'w97-harmony',
        readSummaries: () => summaries,
        invokeAction: async (req) => {
          if (req.action === 'load') {
            return { ok: true, projects: diskProjects, state: JSON.parse(JSON.stringify(folderState)) };
          }
          if (req.action === 'save_state') {
            if (typeof req.sectionCollapsed === 'boolean') folderState.sectionCollapsed = req.sectionCollapsed;
            return { ok: true, state: JSON.parse(JSON.stringify(folderState)) };
          }
          return { ok: true, state: JSON.parse(JSON.stringify(folderState)) };
        }
      });

      const recentCtrl = window.AGSidebarRecent.createSidebarRecentController({
        document,
        window,
        theme: 'dark',
        lang: 'zh-CN',
        enabled: true,
        limit: 3,
        readSummaries: () => summaries
      });

      recentCtrl.start();
      recentCtrl.refresh();
      foldersCtrl.mount();
      await sleep(60);
      recentCtrl.refresh();
      await sleep(60);

      const treeEl = document.querySelector('.ag-sf-tree');
      const treeRect = treeEl.getBoundingClientRect();
      const convRect = convList.getBoundingClientRect();

      window.__W97__ = {
        foldersCtrl,
        recentCtrl,
        convList,
        listHost,
        buildNativeRows
      };

      return {
        mountMode: recentCtrl.getState().mountMode,
        treeScrollHeight: treeEl.scrollHeight,
        treeClientHeight: treeEl.clientHeight,
        treeCenterX: Math.round(treeRect.left + treeRect.width / 2),
        treeCenterY: Math.round(treeRect.top + treeRect.height / 2),
        convCenterX: Math.round(convRect.left + convRect.width / 2),
        convCenterY: Math.round(convRect.top + convRect.height / 2)
      };
    })()`);

    assert.equal(setup.mountMode, 'fallback-scroll-away');
    assert.ok(
      setup.treeScrollHeight > setup.treeClientHeight + 40,
      `Expected overflowing .ag-sf-tree, got ${setup.treeScrollHeight}/${setup.treeClientHeight}`
    );

    for (let i = 0; i < 4; i += 1) {
      await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: setup.treeCenterX,
        y: setup.treeCenterY,
        deltaX: 0,
        deltaY: 90
      });
      await new Promise((r) => setTimeout(r, 25));
    }

    const afterTreeWheel = await browser.evaluate(`(() => {
      const tree = document.querySelector('.ag-sf-tree');
      const st = window.__W97__.recentCtrl.getState();
      return {
        treeScrollTop: Math.round(tree.scrollTop),
        treeMax: Math.round(tree.scrollHeight - tree.clientHeight),
        scrollAwayOffset: st.scrollAwayOffset,
        stickyBarActive: st.stickyBarActive,
        convScrollTop: Math.round(window.__W97__.convList.scrollTop)
      };
    })()`);

    assert.ok(
      afterTreeWheel.treeScrollTop > 0,
      `Wheel inside expanded .ag-sf-tree must scroll tree (got scrollTop=${afterTreeWheel.treeScrollTop})`
    );
    assert.equal(
      afterTreeWheel.scrollAwayOffset,
      0,
      'Wheel inside expanded .ag-sf-tree must NOT pull Recent Sessions scrollAwayOffset'
    );
    assert.equal(
      afterTreeWheel.stickyBarActive,
      false,
      'Wheel inside expanded .ag-sf-tree must NOT activate sticky bar'
    );
    assert.equal(afterTreeWheel.convScrollTop, 0);

    for (let i = 0; i < 10; i += 1) {
      await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: setup.treeCenterX,
        y: setup.treeCenterY,
        deltaX: 0,
        deltaY: 120
      });
      await new Promise((r) => setTimeout(r, 15));
    }

    const afterTreeBottomBoundary = await browser.evaluate(`(() => {
      const st = window.__W97__.recentCtrl.getState();
      return {
        scrollAwayOffset: st.scrollAwayOffset,
        stickyBarActive: st.stickyBarActive,
        convScrollTop: Math.round(window.__W97__.convList.scrollTop)
      };
    })()`);
    assert.equal(
      afterTreeBottomBoundary.scrollAwayOffset,
      0,
      'Wheeling past .ag-sf-tree bottom boundary must stay contained and NOT collapse Recent Sessions'
    );
    assert.equal(afterTreeBottomBoundary.stickyBarActive, false);
    assert.equal(afterTreeBottomBoundary.convScrollTop, 0);

    const nonOverflowSetup = await browser.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector('.ag-sf-header-toggle').click();
      window.__W97__.buildNativeRows(2);
      await sleep(240);
      window.__W97__.recentCtrl.refresh();
      await sleep(40);
      const conv = window.__W97__.convList;
      const r = conv.getBoundingClientRect();
      return {
        convScrollHeight: Math.round(conv.scrollHeight),
        convClientHeight: Math.round(conv.clientHeight),
        x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2)
      };
    })()`);

    assert.ok(
      nonOverflowSetup.convScrollHeight <= nonOverflowSetup.convClientHeight + 2,
      `Expected non-overflowing native list, got ${nonOverflowSetup.convScrollHeight}/${nonOverflowSetup.convClientHeight}`
    );

    for (let i = 0; i < 6; i += 1) {
      await browser.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: nonOverflowSetup.x,
        y: nonOverflowSetup.y,
        deltaX: 0,
        deltaY: 120
      });
      await new Promise((r) => setTimeout(r, 20));
    }

    const afterNonOverflowWheel = await browser.evaluate(`(() => {
      const st = window.__W97__.recentCtrl.getState();
      return {
        scrollAwayOffset: st.scrollAwayOffset,
        stickyBarActive: st.stickyBarActive,
        convScrollTop: Math.round(window.__W97__.convList.scrollTop)
      };
    })()`);

    assert.equal(
      afterNonOverflowWheel.scrollAwayOffset,
      0,
      'Scrolling when Project Folders is collapsed and native list does NOT overflow must keep scrollAwayOffset=0'
    );
    assert.equal(
      afterNonOverflowWheel.stickyBarActive,
      false,
      'Scrolling non-overflowing sidebar must NOT activate sticky bar'
    );

    const overflowSweep = await browser.evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const { recentCtrl, convList, listHost, buildNativeRows } = window.__W97__;
      buildNativeRows(28);
      await sleep(30);
      recentCtrl.refresh();
      await sleep(30);

      const stickyBar = document.querySelector('[data-testid="ag-sidebar-recent-sticky-bar"]');
      const scrollSlot = document.querySelector('[data-testid="ag-sidebar-recent-scroll-slot"]');
      const secEl = recentCtrl.getSectionEl();
      const inlineHdr = secEl.querySelector('[data-testid="ag-sidebar-recent-header"]');
      const naturalH = Math.round(secEl.getBoundingClientRect().height);

      for (let step = 0; step < 8; step += 1) {
        listHost.dispatchEvent(new WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true }));
      }
      await sleep(20);
      const deepState = {
        naturalH,
        offset: recentCtrl.getState().scrollAwayOffset,
        stickyActive: recentCtrl.getState().stickyBarActive,
        stickyAttr: stickyBar.getAttribute('data-active'),
        suppressedAttr: secEl.getAttribute('data-sticky-suppressed')
      };

      const countVisibleHeaders = () => {
        const sCs = getComputedStyle(stickyBar);
        const sRect = stickyBar.getBoundingClientRect();
        const stickyVisible =
          parseFloat(sCs.opacity || '0') > 0.01 &&
          sCs.visibility !== 'hidden' &&
          sCs.display !== 'none' &&
          sRect.height > 1;

        const iCs = getComputedStyle(inlineHdr);
        const iRect = inlineHdr.getBoundingClientRect();
        const slotRect = scrollSlot.getBoundingClientRect();
        const clippedHeight = Math.max(0, Math.min(iRect.bottom, slotRect.bottom) - Math.max(iRect.top, slotRect.top));
        const inlineVisible =
          parseFloat(iCs.opacity || '0') > 0.01 &&
          iCs.visibility !== 'hidden' &&
          iCs.display !== 'none' &&
          clippedHeight > 1;

        return {
          stickyVisible,
          inlineVisible,
          visibleCount: (stickyVisible ? 1 : 0) + (inlineVisible ? 1 : 0),
          stickyTransition: sCs.transitionDuration
        };
      };

      let dualHeaderFrames = 0;
      let maxVisibleHeaders = 0;
      let stepsChecked = 0;
      let transitionDurations = new Set();

      while (recentCtrl.getState().scrollAwayOffset > 0) {
        listHost.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, bubbles: true, cancelable: true }));
        const snap = countVisibleHeaders();
        stepsChecked += 1;
        if (snap.visibleCount > maxVisibleHeaders) maxVisibleHeaders = snap.visibleCount;
        if (snap.visibleCount > 1) dualHeaderFrames += 1;
        transitionDurations.add(snap.stickyTransition);
      }

      const topSnap = countVisibleHeaders();
      stepsChecked += 1;
      if (topSnap.visibleCount > maxVisibleHeaders) maxVisibleHeaders = topSnap.visibleCount;
      if (topSnap.visibleCount > 1) dualHeaderFrames += 1;

      for (let step = 0; step < 6; step += 1) {
        listHost.dispatchEvent(new WheelEvent('wheel', { deltaY: 80, bubbles: true, cancelable: true }));
      }
      await sleep(16);
      const offsetBeforeShrink = recentCtrl.getState().scrollAwayOffset;
      convList.scrollTop = 0;
      buildNativeRows(2);
      await sleep(20);
      recentCtrl.refresh();
      await sleep(20);
      const afterShrinkReset = {
        offsetBeforeShrink,
        offsetAfterShrink: recentCtrl.getState().scrollAwayOffset,
        stickyAfterShrink: recentCtrl.getState().stickyBarActive
      };

      window.__W97__.foldersCtrl.dispose();
      recentCtrl.dispose();

      return {
        deepState,
        stepsChecked,
        maxVisibleHeaders,
        dualHeaderFrames,
        transitionDurations: Array.from(transitionDurations),
        topSnap,
        afterShrinkReset
      };
    })()`);

    assert.ok(
      overflowSweep.deepState.offset >= overflowSweep.deepState.naturalH - 1,
      `Expected deep scrollAwayOffset >= naturalH, got ${JSON.stringify(overflowSweep.deepState)}`
    );
    assert.equal(overflowSweep.deepState.stickyActive, true);
    assert.equal(overflowSweep.deepState.suppressedAttr, 'true');

    assert.ok(
      overflowSweep.stepsChecked >= overflowSweep.deepState.naturalH,
      `Expected pixel-by-pixel sweep >= ${overflowSweep.deepState.naturalH} steps, got ${overflowSweep.stepsChecked}`
    );
    assert.equal(
      overflowSweep.dualHeaderFrames,
      0,
      `Expected 0 dual-header frames across full upward pixel sweep, got ${overflowSweep.dualHeaderFrames}`
    );
    assert.ok(
      overflowSweep.maxVisibleHeaders <= 1,
      `Expected max visible Recent Sessions headers <= 1, got ${overflowSweep.maxVisibleHeaders}`
    );
    assert.equal(overflowSweep.topSnap.stickyVisible, false);
    assert.equal(overflowSweep.topSnap.inlineVisible, true);

    assert.ok(overflowSweep.afterShrinkReset.offsetBeforeShrink > 0);
    assert.equal(
      overflowSweep.afterShrinkReset.offsetAfterShrink,
      0,
      'Shrinking native list to non-overflowing count must auto-reset scrollAwayOffset to 0'
    );
    assert.equal(overflowSweep.afterShrinkReset.stickyAfterShrink, false);

    t.diagnostic(
      JSON.stringify({
        treeScrollTopAfterWheel: afterTreeWheel.treeScrollTop,
        treeWheelScrollAwayOffset: afterTreeWheel.scrollAwayOffset,
        nonOverflowScrollAwayOffset: afterNonOverflowWheel.scrollAwayOffset,
        nonOverflowStickyActive: afterNonOverflowWheel.stickyBarActive,
        upwardSweepSteps: overflowSweep.stepsChecked,
        maxVisibleHeaders: overflowSweep.maxVisibleHeaders,
        dualHeaderFrames: overflowSweep.dualHeaderFrames,
        afterShrinkReset: overflowSweep.afterShrinkReset
      })
    );
  }
);
