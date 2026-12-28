const AG_MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;

function isUiFeedbackHiddenOrMinimized(docObj) {
  try {
    const d = docObj || (typeof document !== 'undefined' ? document : null);
    if (d && (d.hidden === true || d.visibilityState === 'hidden')) return true;
    const w = d?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (w && (Number(w.screenX) <= AG_MINIMIZED_SCREEN_COORD_THRESHOLD || Number(w.screenY) <= AG_MINIMIZED_SCREEN_COORD_THRESHOLD)) {
      return true;
    }
  } catch { }
  return false;
}

function supportsUiFeedbackPointerEvents(winObj) {
  const w = winObj !== undefined ? winObj : (typeof window !== 'undefined' ? window : null);
  return Boolean(w && typeof w.PointerEvent === 'function');
}

const AG_REFRESH_SPIN_SELECTOR = [
  '[data-ag-ci-action="refresh"]',
  '[data-ag-ph-action="refresh"]',
  '#ag-ns-btn-rehydrate-refresh',
  '.ag-ns-refresh-btn',
  '[data-gemini-reset-action="refresh"]',
  '#ag-cp-btn-refresh',
  '#ag-ac-btn-refresh',
  '#ag-ac-btn-refresh-all',
  '[data-ac-row-action="refresh"]',
  '[data-ac-op="refresh"]',
  '[data-cl-action="sync"]',
  '[data-cl-action="refresh-thread"]',
  '#ag-cbs-btn-refresh',
  '#ag-cbs-btn-refresh-snapshots',
  '[data-cbs-action="refresh"]',
  '[data-ssu-action="refresh"]',
  '#ag-ssu-refresh-btn',
  '[data-ub-action="refresh"]',
  '.ub-refresh-btn',
  '.qb-refresh-btn',
  '[data-qb-action="refresh"]',
  '[data-fsp-action="refresh"]',
  '#btn-refresh-unlock',
  '#ag-sa-act-refresh',
  '[data-testid="ag-compact-quota-refresh"]',
  '[data-rt-action="refresh"]',
  '#btn-quota-refresh',
  '.csb-daily-refresh-btn',
  '[data-ag-refresh-spin]'
].join(',');

const {
  AG_UI_FEEDBACK_STYLE_ID,
  AG_UI_FEEDBACK_CSS,
  ensureUiFeedbackStyles,
  syncUiFeedbackVisibilityState,
  showFeedbackToast,
  dismissFeedbackToast,
  showLsHealthAlertBanner,
  dismissLsHealthAlertBanner,
  showSessionErrorAlertBanner,
  dismissSessionErrorAlertBanner,
  getTopAlertStackState,
  runWithFeedback,
  computeRangeSliderPercent,
  syncRangeSliderPercent,
  enhanceRangeSliders
} = (function () {
  'use strict';

  const AG_UI_FEEDBACK_STYLE_ID = 'ag-ui-feedback-common-style';
  const GLOBAL_TOAST_ID = 'ag-global-feedback-toast';
  const TOP_ALERT_STACK_ID = 'ag-top-alert-stack';
  const LS_ALERT_REGION_ID = 'ag-ls-health-alert-region';
  const LS_ALERT_ID = 'ag-ls-health-alert';
  const SESSION_ERROR_ALERT_ID = 'ag-session-error-alert';

  const SWITCH_NOT_CLAUSE = ':where(:not([role="switch"]):not(.ag-ns-switch):not(.ctx-ext-switch):not(.ctx-switch):not(.toggle-switch):not(.ag-action-switch):not(#ag-overview-mode-toggle-btn):not([data-ag-overview-mode-toggle="true"]))';

  const SWITCH_EXPLICIT_SELS = [
    '[role="switch"]',
    '.ag-ns-switch',
    '.ctx-ext-switch',
    '.ctx-switch',
    '.toggle-switch',
    '.ag-action-switch'
  ];

  const INTERACTIVE_BASE_SEL = [
    `button${SWITCH_NOT_CLAUSE}`,
    'a[href]',
    'summary',
    '[role="button"]:not(.ag-cp-row):not(.ag-cp-seg):not(#ag-overview-mode-toggle-btn):not([data-ag-overview-mode-toggle="true"])',
    '[role="tab"]',
    '[role="menuitem"]',
    '[role="option"]',
    '[role="combobox"]',
    'select',
    'input[type="radio"]',
    '[data-ag-interactive="true"]',
    '.ag-dropdown-trigger',
    '.ag-dropdown-item',
    '.ag-ns-dd-trigger',
    '.ag-ns-dd-item',
    '.ag-ph-select-trigger',
    '.ag-ci-select-trigger',
    '.ag-ts-opt',
    '.ag-ci-menu-option',
    '.ag-ci-heat-cell',
    '.ag-ci-tally-row',
    '.ag-ci-session-card',
    '.ag-ci-filter-chip',
    '.ag-ci-group-chip',
    '.ag-ci-pager-btn',
    '.ag-ph-heat-cell',
    '.ag-ph-tab',
    '.ag-ph-btn',
    '.ag-ph-pill',
    '.rt-btn',
    '.rt-seg-btn',
    '.rt-pill',
    '.rt-sort-th',
    '.rt-row',
    'tr.r',
    '.wb-t',
    '.sgd.fsp-seg',
    'canvas.overlay',
    '.rsd-trigger',
    '.rsd-option',
    '.om-st-tab',
    '.om-st-more-btn',
    '.om-st-more-item',
    '.plan-summary-price-badge',
    '.quota-help-btn',
    '#heat-legend-scale',
    '.dial-wrapper',
    '.ctx-trend-quick-row',
    '.ctx-widget-drag-handle',
    '.ag-widget-drag-handle',
    '.ctx-widget-resize-handle',
    '.ag-widget-resize-handle',
    '.ctx-widget-resize-edge',
    '.ag-widget-resize-edge',
    'svg rect[style*="cursor"]',
    'svg circle[style*="cursor"]',
    'rect[data-step-idx]',
    'circle[data-step-idx]',
    '.om-trace-bar',
    'svg rect:not(.om-qa-hit-rect):not([data-qa-inspect])',
    'svg circle',
    '.heat-cell',
    '.heat-dot',
    '.heat-day-cell',
    '.color-swatch',
    '.color-pill',
    '.swatch-btn',
    '.ag-ns-row.is-switch-row',
    '.ag-ac-icon-btn',
    '.ag-ac-id-email-btn',
    '.ag-ns-btn',
    '.ag-ns-seg-btn',
    '.ag-ns-theme-orb',
    '.ag-ns-color-item',
    '.ag-ns-cand-chip',
    '.ag-cm-host-nav-item',
    '.ctx-tab-btn',
    '.switch-pill-btn',
    '.save-default-btn',
    '.panel-icon-btn',
    '.ctx-action-pill',
    '.ctx-seg-btn',
    '.tl-filter-chip',
    '.ctx-widget-ctrl-btn',
    '.tfl-action-link',
    '[data-ag-turn-footer-btn]'
  ];

  const TEXT_INPUT_BASE_SEL = [
    'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="color"])',
    'textarea'
  ];

  function prefixSelectors(sels, suffix, scopePrefix = '') {
    if (scopePrefix && scopePrefix.startsWith(':where(') && scopePrefix.endsWith(' ') && Array.isArray(sels) && sels.length > 1) {
      return `${scopePrefix}:is(${sels.join(', ')})${suffix}`;
    }
    return sels.map((s) => `${scopePrefix}${s}${suffix}`).join(',\n');
  }

  function buildFeedbackCss(scopePrefix = '') {
    const hoverTargets = prefixSelectors(
      INTERACTIVE_BASE_SEL.filter((s) => !s.includes('ag-ns-row.is-switch-row')),
      ':hover:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const activeTargets = prefixSelectors(
      INTERACTIVE_BASE_SEL.filter((s) => !s.includes('resize') && !s.includes('ag-ns-row.is-switch-row') && !s.startsWith('svg ') && s !== '.rt-row' && s !== 'tr.r' && s !== '.wb-t' && s !== '.sgd.fsp-seg' && s !== 'canvas.overlay'),
      ':active:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const activeSubtleTargets = [
      `${scopePrefix}.ctx-widget-resize-edge:active`,
      `${scopePrefix}.ag-widget-resize-edge:active`,
      `${scopePrefix}.ctx-widget-resize-handle:active`,
      `${scopePrefix}.ag-widget-resize-handle:active`,
      `${scopePrefix}.rt-row:active`,
      `${scopePrefix}tr.r:active`,
      `${scopePrefix}.wb-t:active`,
      `${scopePrefix}.sgd.fsp-seg:active`,
      `${scopePrefix}canvas.overlay:active`,
      `${scopePrefix}svg rect:not(.om-qa-hit-rect):not([data-qa-inspect]):active`,
      `${scopePrefix}svg circle:active`
    ].join(',\n');
    const switchRowHoverTargets = [
      `${scopePrefix}.ag-ns-row.is-switch-row:hover:not([data-switch-disabled="true"])`,
      `${scopePrefix}.ag-ns-shortcut-row.is-switch-row:hover:not([data-switch-disabled="true"])`
    ].join(',\n');
    const switchRowActiveTargets = [
      `${scopePrefix}.ag-ns-row.is-switch-row:active:not([data-switch-disabled="true"])`,
      `${scopePrefix}.ag-ns-shortcut-row.is-switch-row:active:not([data-switch-disabled="true"])`
    ].join(',\n');
    const switchAllSels = [...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'];
    const switchCursorTargets = prefixSelectors(
      switchAllSels,
      ':not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const switchHoverTargets = prefixSelectors(
      switchAllSels,
      ':hover:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const switchActiveTargets = prefixSelectors(
      switchAllSels,
      ':active:not(:disabled):not([aria-disabled="true"])',
      scopePrefix
    );
    const focusTargets = prefixSelectors(
      [...INTERACTIVE_BASE_SEL, ...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'],
      ':focus-visible',
      scopePrefix
    );
    const textInputFocusTargets = [
      prefixSelectors(TEXT_INPUT_BASE_SEL, ':focus', scopePrefix),
      prefixSelectors(TEXT_INPUT_BASE_SEL, ':focus-visible', scopePrefix)
    ].join(',\n');
    const disabledTargets = prefixSelectors([...INTERACTIVE_BASE_SEL, ...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'], ':disabled', scopePrefix)
      + ',\n' + prefixSelectors([...INTERACTIVE_BASE_SEL, ...SWITCH_EXPLICIT_SELS, 'input[type="checkbox"]'], '[aria-disabled="true"]', scopePrefix);

    const hiddenPauseSelectors = scopePrefix
      ? [
          `html[data-ag-page-hidden="true"] ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before`,
          `html[data-ag-page-hidden="true"] ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before`,
          `.ag-page-hidden ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before`,
          `.ag-page-hidden ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before`
        ].join(',\n')
      : [
          ':host([data-ag-page-hidden="true"]) .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          ':host([data-ag-page-hidden="true"]) [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before',
          '.ag-page-hidden .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          '.ag-page-hidden [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before'
        ].join(',\n');

    const liteLoadingBeforeSelectors = scopePrefix
      ? [
          `html[data-ag-lite-mode="true"] ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before`,
          `html[data-ag-lite-mode="true"] ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before`,
          `body[data-ag-lite-mode="true"] ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before`,
          `body[data-ag-lite-mode="true"] ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before`
        ].join(',\n')
      : [
          ':host([data-ag-lite-mode="true"]) .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          ':host([data-ag-lite-mode="true"]) [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before',
          ':host-context(html[data-ag-lite-mode="true"]) .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          ':host-context(html[data-ag-lite-mode="true"]) [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before',
          ':host-context(body[data-ag-lite-mode="true"]) .ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before',
          ':host-context(body[data-ag-lite-mode="true"]) [data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before'
        ].join(',\n');

    return `
${hoverTargets} {
  cursor: pointer;
  filter: brightness(1.06);
  transition: transform 80ms cubic-bezier(0.2, 0, 0, 1), filter 110ms ease, background-color 110ms ease, border-color 110ms ease, opacity 110ms ease;
}
${switchRowHoverTargets} {
  cursor: pointer;
  transition: background-color 110ms ease;
}
${switchRowActiveTargets} {
  background-color: color-mix(in srgb, var(--ag-ns-bg-card-subtle, rgba(128, 128, 128, 0.08)) 145%, rgba(128, 128, 128, 0.06));
  transition: background-color 80ms ease;
}
${switchCursorTargets} {
  cursor: pointer;
}
${switchHoverTargets} {
  cursor: pointer;
}
${switchActiveTargets} {
  cursor: pointer;
}
${scopePrefix}.ctx-widget-drag-handle:hover,
${scopePrefix}.ag-widget-drag-handle:hover {
  cursor: grab;
}
${scopePrefix}.ctx-widget-drag-handle:active,
${scopePrefix}.ag-widget-drag-handle:active,
${scopePrefix}.sgd.fsp-seg:active {
  cursor: grabbing;
}
${activeTargets} {
  transform: translate3d(0, 0, 0) scale(0.97);
  filter: brightness(0.92);
  transition: transform 65ms cubic-bezier(0.2, 0, 0, 1), filter 65ms ease, opacity 65ms ease;
}
${activeSubtleTargets} {
  filter: brightness(0.92);
  transition: filter 65ms ease, opacity 65ms ease;
}
${scopePrefix}#quota-basis-help {
  cursor: pointer !important;
}
${focusTargets} {
  outline: 2px solid var(--ag-host-accent, var(--primary, #4f8cff));
  outline-offset: 2px;
}
${textInputFocusTargets} {
  outline: none !important;
  outline-offset: 0 !important;
  box-shadow: none !important;
}
${disabledTargets} {
  opacity: 0.45 !important;
  cursor: not-allowed !important;
  filter: grayscale(0.25);
}
${scopePrefix}.ag-fb-loading,
${scopePrefix}[data-ag-fb-loading="true"] {
  cursor: progress !important;
  pointer-events: none;
  opacity: 0.78;
}
${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before,
${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before {
  content: "";
  display: inline-block;
  width: 11px;
  height: 11px;
  margin-right: 5px;
  border-radius: 50%;
  border: 1.6px solid currentColor;
  border-right-color: transparent;
  vertical-align: -1.5px;
  will-change: transform;
  animation: agFbSpin 0.65s linear infinite;
  box-sizing: border-box;
  flex-shrink: 0;
}
${scopePrefix}.ag-refresh-btn::before,
${scopePrefix}[data-ag-refresh-spin]::before,
${scopePrefix}.is-spin-once::before {
  content: none !important;
  display: none !important;
}
${scopePrefix}.is-ag-refresh-done {
  position: relative;
  color: var(--ag-viz-status-ok, #22c55e) !important;
  border-color: color-mix(in srgb, var(--ag-viz-status-ok, #22c55e) 42%, transparent) !important;
  animation: agRefreshDonePulse 380ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
}
${scopePrefix}.is-ag-refresh-done::after {
  content: "";
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 9px;
  height: 9px;
  border-radius: 999px;
  pointer-events: none;
  background-color: var(--ag-viz-status-ok, #22c55e);
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23ffffff' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.4 5 8.8 9.6 3.5'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 7px 7px;
  animation: agRefreshDoneCheckPop 400ms cubic-bezier(0.22, 1, 0.36, 1) 1 both;
}
${scopePrefix}[data-ag-dragging="true"],
${scopePrefix}.is-dragging,
${scopePrefix}.dragging,
${scopePrefix}[data-resize-active="true"] {
  opacity: 0.78 !important;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38) !important;
}
${hiddenPauseSelectors} {
  animation-play-state: paused !important;
}
${liteLoadingBeforeSelectors} {
  animation: none !important;
  will-change: auto !important;
  transform: none !important;
}
${scopePrefix}input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  height: 6px;
  border-radius: 999px;
  outline: none;
  cursor: pointer;
  background: linear-gradient(
    to right,
    var(--ag-range-accent, var(--ag-ns-accent, var(--ag-host-accent, var(--primary, #3274f6)))) 0%,
    var(--ag-range-accent, var(--ag-ns-accent, var(--ag-host-accent, var(--primary, #3274f6)))) var(--ag-range-pct, 50%),
    var(--ag-range-track-bg, var(--ag-ns-bg-seg-track, rgba(128, 136, 152, 0.24))) var(--ag-range-pct, 50%),
    var(--ag-range-track-bg, var(--ag-ns-bg-seg-track, rgba(128, 136, 152, 0.24))) 100%
  );
}
${scopePrefix}input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--ag-range-thumb-bg, var(--ag-range-accent, var(--ag-ns-accent, var(--ag-host-accent, var(--primary, #3274f6)))));
  border: 2px solid var(--ag-range-thumb-border, var(--ag-ns-bg-content, #ffffff));
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.32);
  cursor: pointer;
  will-change: transform, box-shadow;
  transform: scale(1);
  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease;
}
${scopePrefix}input[type="range"]:not(:disabled):hover::-webkit-slider-thumb,
${scopePrefix}input[type="range"]:not(:disabled):focus-visible::-webkit-slider-thumb {
  transform: scale(1.18);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--ag-host-accent, var(--primary, #3274f6)))) 26%, transparent), 0 2px 6px rgba(0, 0, 0, 0.35);
}
${scopePrefix}input[type="range"]:not(:disabled):active::-webkit-slider-thumb {
  transform: scale(1.08);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--ag-host-accent, var(--primary, #3274f6)))) 34%, transparent), 0 1px 4px rgba(0, 0, 0, 0.38);
}
${scopePrefix}input[type="range"]:focus-visible {
  outline: none;
}
${scopePrefix}input[type="range"]:disabled {
  opacity: 0.45 !important;
  cursor: not-allowed !important;
  filter: grayscale(0.35);
}
:where(${scopePrefix}input[type="checkbox"]:not([role="switch"]):not(.ctx-toggle-input):not(.ag-ws-check):not(.ag-ac-autoswitch-toggle)),
:where(${scopePrefix}input[type="radio"]) {
  appearance: none;
  -webkit-appearance: none;
  width: 15px;
  height: 15px;
  min-width: 15px;
  min-height: 15px;
  margin: 0;
  padding: 0;
  border: 1px solid rgba(161, 161, 170, 0.36);
  background-color: rgba(128, 128, 128, 0.06);
  display: inline-grid;
  place-content: center;
  flex-shrink: 0;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  box-sizing: border-box;
  vertical-align: middle;
  transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}
:where(${scopePrefix}input[type="checkbox"]:not([role="switch"]):not(.ctx-toggle-input):not(.ag-ws-check):not(.ag-ac-autoswitch-toggle)) {
  border-radius: 4px;
}
:where(${scopePrefix}input[type="radio"]) {
  border-radius: 50%;
}
:where(${scopePrefix}input[type="checkbox"]:not([role="switch"]):not(.ctx-toggle-input):not(.ag-ws-check):not(.ag-ac-autoswitch-toggle):checked) {
  background-color: var(--ag-host-accent, var(--primary, #3274f6));
  border-color: var(--ag-host-accent, var(--primary, #3274f6));
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.2 5 8.7 9.6 3.5'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 10.5px 10.5px;
}
:where(${scopePrefix}input[type="radio"])::after {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ag-host-accent, var(--primary, #3274f6));
  transform: scale(0);
  transition: transform 140ms ease;
}
:where(${scopePrefix}input[type="radio"]:checked) {
  border-color: var(--ag-host-accent, var(--primary, #3274f6));
}
:where(${scopePrefix}input[type="radio"]:checked)::after {
  transform: scale(1);
}
@media (prefers-reduced-motion: reduce) {
  ${hoverTargets},
  ${activeTargets},
  ${activeSubtleTargets},
  ${switchRowHoverTargets},
  ${switchRowActiveTargets} {
    transition: none !important;
  }
  ${activeTargets} {
    transform: none !important;
  }
  ${scopePrefix}input[type="range"]::-webkit-slider-thumb {
    transition: none !important;
    transform: none !important;
  }
  ${scopePrefix}.ag-fb-loading:not([data-ag-fb-has-spinner="true"])::before,
  ${scopePrefix}[data-ag-fb-loading="true"]:not([data-ag-fb-has-spinner="true"])::before {
    animation: none !important;
  }
  ${scopePrefix}.is-ag-refresh-done,
  ${scopePrefix}.is-ag-refresh-done::after {
    animation: none !important;
    transition: none !important;
  }
}
`.trim();
  }

  function buildGlobalUiFeedbackCss() {
    const segItemTags = ['button', '[role="tab"]', '[role="radio"]'];
    const segItemBase = segItemTags.map((t) => `[data-ag-magnetic-seg="true"] > ${t}:not(.ag-cm-host-nav-item)`).join(',\n');
    const segItemHover = segItemTags.map((t) => `[data-ag-magnetic-seg="true"] > ${t}:not(.ag-cm-host-nav-item):hover:not(:disabled):not([aria-disabled="true"])`).join(',\n');
    const segItemActivePress = segItemTags.map((t) => `[data-ag-magnetic-seg="true"] > ${t}:not(.ag-cm-host-nav-item):active:not(:disabled):not([aria-disabled="true"])`).join(',\n');
    const inactiveNot = ':not([aria-pressed="true"]):not([aria-selected="true"]):not([aria-checked="true"]):not([data-active="true"]):not(.is-active):not(.active):not(.fsp-on):not(.ag-cm-host-nav-item)';
    const inactiveSel = segItemTags.map((t) => `[data-ag-magnetic-seg="true"] > ${t}${inactiveNot}`).join(',\n');
    const inactiveHoverSel = segItemTags.map((t) => `[data-ag-magnetic-seg="true"] > ${t}${inactiveNot}:hover:not(:disabled):not([aria-disabled="true"])`).join(',\n');
    const activeChildParts = [
      'button[aria-pressed="true"]:not(.ag-cm-host-nav-item)',
      'button[aria-selected="true"]:not(.ag-cm-host-nav-item)',
      'button[aria-checked="true"]:not(.ag-cm-host-nav-item)',
      'button[data-active="true"]:not(.ag-cm-host-nav-item)',
      'button.is-active:not(.ag-cm-host-nav-item)',
      'button.active:not(.ag-cm-host-nav-item)',
      'button.fsp-on:not(.ag-cm-host-nav-item)',
      '[role="tab"][aria-selected="true"]:not(.ag-cm-host-nav-item)',
      '[role="tab"].is-active:not(.ag-cm-host-nav-item)',
      '[role="radio"][aria-checked="true"]:not(.ag-cm-host-nav-item)'
    ];
    const activeSel = activeChildParts.map((c) => `[data-ag-magnetic-seg="true"] > ${c}`).join(',\n');
    const activeReadySel = activeChildParts.map((c) => `[data-ag-magnetic-active="true"][data-glider-ready="true"] > ${c}`).join(',\n');
    const activeFallbackSel = activeChildParts.map((c) => `[data-ag-magnetic-active="true"]:not([data-glider-ready="true"]) > ${c}`).join(',\n');
    const lightScopes = [
      ':host([data-theme="light"]:not([data-panel-tone="dark"]))',
      ':host([data-panel-tone="light"])',
      '[data-theme="light"]:not([data-panel-tone="dark"])',
      '[data-ag-page-theme="light"]'
    ];
    const scopeJoin = (list) => lightScopes.flatMap((sc) => list.map((s) => `${sc} ${s}`)).join(',\n');
    const lightInactiveSel = scopeJoin(segItemTags.map((t) => `[data-ag-magnetic-seg="true"] > ${t}${inactiveNot}`));
    const lightInactiveHoverSel = scopeJoin(segItemTags.map((t) => `[data-ag-magnetic-seg="true"] > ${t}${inactiveNot}:hover:not(:disabled):not([aria-disabled="true"])`));
    const lightActiveSel = scopeJoin(activeChildParts.map((c) => `[data-ag-magnetic-seg="true"] > ${c}`));
    const lightActiveFallbackSel = scopeJoin(activeChildParts.map((c) => `[data-ag-magnetic-active="true"]:not([data-glider-ready="true"]) > ${c}`));
    const lightHoverPillSel = lightScopes.map((sc) => `${sc} [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill`).join(',\n');
    const lightActivePillSel = lightScopes.map((sc) => `${sc} [data-ag-magnetic-active="true"] > .ag-seg-active-pill`).join(',\n');

    return `
@keyframes agFbSpin {
  from { transform: translate3d(0, 0, 0) rotate(0deg); }
  to { transform: translate3d(0, 0, 0) rotate(360deg); }
}
@keyframes agRefreshDonePulse {
  0% { transform: translate3d(0, 0, 0) scale(0.96); opacity: 0.92; }
  50% { transform: translate3d(0, 0, 0) scale(1.04); opacity: 1; }
  100% { transform: translate3d(0, 0, 0) scale(1); opacity: 1; }
}
@keyframes agRefreshDoneCheckPop {
  0% { opacity: 0; transform: translate3d(0, 2px, 0) scale(0.72); }
  35% { opacity: 1; transform: translate3d(0, 0, 0) scale(1.05); }
  80% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
  100% { opacity: 0; transform: translate3d(0, -1px, 0) scale(0.92); }
}
[data-ag-magnetic-seg="true"] {
  position: relative;
  isolation: isolate;
}
${segItemBase} {
  position: relative !important;
  z-index: 2 !important;
  appearance: none !important;
  -webkit-appearance: none !important;
  transition: transform 110ms cubic-bezier(0.22, 1, 0.36, 1), color 140ms ease, filter 120ms ease, opacity 120ms ease;
}
[data-ag-magnetic-seg="true"] .ag-cm-host-nav-item {
  position: relative;
  z-index: 2;
  transition: transform 110ms cubic-bezier(0.22, 1, 0.36, 1), color 140ms ease, filter 120ms ease, opacity 120ms ease;
}
${segItemHover} {
  filter: brightness(1.08);
}
${segItemActivePress} {
  transform: translate3d(0, 0, 0) scale(0.965);
}
${inactiveSel} {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
  color: var(--ag-seg-inactive-fg, rgba(228, 228, 235, 0.78)) !important;
}
${inactiveHoverSel} {
  color: var(--ag-seg-active-fg, #f4f4f6) !important;
}
${lightInactiveSel} {
  color: var(--ag-seg-inactive-fg-light, rgba(24, 24, 27, 0.74)) !important;
}
${lightInactiveHoverSel} {
  color: var(--ag-seg-active-fg-light, #111827) !important;
}
${activeSel} {
  color: var(--ag-seg-active-fg, #ffffff) !important;
}
${lightActiveSel} {
  color: var(--ag-seg-active-fg-light, #111827) !important;
}
${activeFallbackSel} {
  background: var(--ag-seg-active-bg, rgba(255, 255, 255, 0.14)) !important;
  background-color: var(--ag-seg-active-bg, rgba(255, 255, 255, 0.14)) !important;
  background-image: none !important;
  border-color: var(--ag-seg-active-border, rgba(255, 255, 255, 0.14)) !important;
  box-shadow: var(--ag-seg-active-shadow, 0 1px 3px rgba(0, 0, 0, 0.28)) !important;
}
${lightActiveFallbackSel} {
  background: var(--ag-seg-active-bg-light, #ffffff) !important;
  background-color: var(--ag-seg-active-bg-light, #ffffff) !important;
  background-image: none !important;
  border-color: var(--ag-seg-active-border-light, rgba(15, 23, 42, 0.12)) !important;
  box-shadow: var(--ag-seg-active-shadow-light, 0 1px 3px rgba(15, 23, 42, 0.08)) !important;
}
[data-ag-magnetic-seg="true"] > .ag-seg-hover-pill,
[data-ag-magnetic-active="true"] > .ag-seg-active-pill {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  border-radius: inherit;
  pointer-events: none;
  box-sizing: border-box;
  opacity: 0;
  transform: translate3d(0, 0, 0);
  will-change: transform, opacity;
}
[data-ag-magnetic-seg="true"] > .ag-seg-hover-pill {
  z-index: 0;
  background: var(--ag-seg-hover-bg, rgba(255, 255, 255, 0.08));
  transition: transform 135ms cubic-bezier(0.22, 1, 0.36, 1), opacity 135ms cubic-bezier(0.22, 1, 0.36, 1);
}
[data-ag-magnetic-seg="true"] > .ag-seg-hover-pill[data-hover-active="false"] {
  width: 0 !important;
  height: 0 !important;
  opacity: 0 !important;
  transform: translate3d(0, 0, 0) !important;
}
[data-ag-hs-nav-group-section="true"] > .ag-seg-hover-pill,
[data-ag-hs-nav-group-list="true"] > .ag-seg-hover-pill {
  border-radius: var(--ag-hs-nav-radius, 6px);
  background: var(--ag-seg-hover-bg, var(--sidebar-muted, rgba(128, 128, 128, 0.12)));
}
[data-ag-magnetic-active="true"] > .ag-seg-active-pill {
  z-index: 1;
  background: var(--ag-seg-active-bg, rgba(255, 255, 255, 0.14)) !important;
  border: 1px solid var(--ag-seg-active-border, rgba(255, 255, 255, 0.14)) !important;
  box-shadow: var(--ag-seg-active-shadow, 0 1px 3px rgba(0, 0, 0, 0.28)) !important;
  transition: transform 185ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms cubic-bezier(0.22, 1, 0.36, 1);
}
${lightHoverPillSel} {
  background: var(--ag-seg-hover-bg-light, rgba(15, 23, 42, 0.06));
}
${lightActivePillSel} {
  background: var(--ag-seg-active-bg-light, #ffffff) !important;
  border-color: var(--ag-seg-active-border-light, rgba(15, 23, 42, 0.12)) !important;
  box-shadow: var(--ag-seg-active-shadow-light, 0 1px 3px rgba(15, 23, 42, 0.08)) !important;
}
${activeReadySel} {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
@media (prefers-reduced-motion: reduce) {
  [data-ag-magnetic-seg="true"] > .ag-seg-hover-pill,
  [data-ag-magnetic-active="true"] > .ag-seg-active-pill,
  [data-ag-magnetic-seg="true"] > button,
  [data-ag-magnetic-seg="true"] > [role="tab"],
  [data-ag-magnetic-seg="true"] > [role="radio"] {
    transition: none !important;
  }
  [data-ag-magnetic-seg="true"] > button:active:not(:disabled):not([aria-disabled="true"]),
  [data-ag-magnetic-seg="true"] > [role="tab"]:active:not(:disabled):not([aria-disabled="true"]),
  [data-ag-magnetic-seg="true"] > [role="radio"]:active:not(:disabled):not([aria-disabled="true"]) {
    transform: none !important;
  }
}
#${GLOBAL_TOAST_ID},
.ag-fb-toast {
  position: fixed;
  left: 50%;
  bottom: var(--ag-fb-toast-bottom, 52px);
  transform: translate3d(-50%, 8px, 0) scale(0.96);
  opacity: 0;
  z-index: 2147483645;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: min(460px, calc(100vw - 32px));
  padding: 9px 10px 9px 14px;
  border-radius: 10px;
  border: 1px solid var(--ag-host-control-border, rgba(255, 255, 255, 0.16));
  background: var(--ag-panel-popover-bg, rgba(24, 24, 28, 0.95));
  color: var(--ag-panel-popover-fg, var(--ag-host-fg, #f4f4f6));
  font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
  font-size: 12px;
  line-height: 1.45;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
  pointer-events: auto;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  will-change: transform, opacity;
  transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1), opacity 180ms cubic-bezier(0.23, 1, 0.32, 1);
}
#${GLOBAL_TOAST_ID}.is-visible,
.ag-fb-toast.is-visible {
  opacity: 1;
  transform: translate3d(-50%, 0, 0) scale(1);
}
#${GLOBAL_TOAST_ID}[data-tone="ok"],
.ag-fb-toast[data-tone="ok"] {
  border-color: rgba(34, 197, 94, 0.44);
}
#${GLOBAL_TOAST_ID}[data-tone="info"],
.ag-fb-toast[data-tone="info"] {
  border-color: rgba(96, 165, 250, 0.42);
}
#${GLOBAL_TOAST_ID}[data-tone="warn"],
.ag-fb-toast[data-tone="warn"] {
  border-color: rgba(245, 158, 11, 0.52);
  color: #fde68a;
}
#${GLOBAL_TOAST_ID}[data-tone="err"],
.ag-fb-toast[data-tone="err"] {
  border-color: rgba(239, 68, 68, 0.56);
  color: #fecaca;
}
html[data-ag-popover-tone="light"] #${GLOBAL_TOAST_ID}[data-tone="warn"],
html[data-ag-popover-tone="light"] .ag-fb-toast[data-tone="warn"],
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="warn"],
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="warn"],
[data-ag-page-theme="light"]:not([data-ag-popover-tone="dark"]) .ag-fb-toast[data-tone="warn"],
#${GLOBAL_TOAST_ID}[data-theme="light"][data-tone="warn"],
.ag-fb-toast[data-theme="light"][data-tone="warn"] {
  border-color: rgba(180, 83, 9, 0.44);
  color: #92400e;
}
html[data-ag-popover-tone="light"] #${GLOBAL_TOAST_ID}[data-tone="err"],
html[data-ag-popover-tone="light"] .ag-fb-toast[data-tone="err"],
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="err"],
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${GLOBAL_TOAST_ID}[data-tone="err"],
[data-ag-page-theme="light"]:not([data-ag-popover-tone="dark"]) .ag-fb-toast[data-tone="err"],
#${GLOBAL_TOAST_ID}[data-theme="light"][data-tone="err"],
.ag-fb-toast[data-theme="light"][data-tone="err"] {
  border-color: rgba(185, 28, 28, 0.45);
  color: #b91c1c;
}
#${GLOBAL_TOAST_ID}.is-leaving,
.ag-fb-toast.is-leaving {
  opacity: 0;
  transform: translate3d(-50%, 8px, 0) scale(0.96);
  pointer-events: none;
}
#${GLOBAL_TOAST_ID}[hidden],
.ag-fb-toast[hidden] {
  display: none !important;
}
.ag-fb-toast-text {
  min-width: 0;
  flex: 1 1 auto;
  overflow-wrap: anywhere;
}
.ag-fb-toast-action {
  flex: 0 0 auto;
  padding: 2px 8px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, currentColor 28%, transparent);
  background: color-mix(in srgb, currentColor 12%, transparent);
  color: inherit;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  -webkit-app-region: no-drag;
  app-region: no-drag;
}
.ag-fb-toast-action:hover {
  background: color-mix(in srgb, currentColor 22%, transparent);
}
.ag-fb-toast-action[hidden] {
  display: none !important;
}
.ag-fb-toast-close {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  margin: -2px -2px -2px 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  opacity: 0.72;
  cursor: pointer;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  transition: background-color 120ms ease, opacity 120ms ease, transform 100ms cubic-bezier(0.23, 1, 0.32, 1);
}
@media (hover: hover) and (pointer: fine) {
  .ag-fb-toast-close:hover {
    opacity: 1;
    background: color-mix(in srgb, var(--ag-host-fg, #f4f4f6) 14%, transparent);
  }
}
.ag-fb-toast-close:active {
  opacity: 1;
  transform: scale(0.94);
  background: color-mix(in srgb, var(--ag-host-fg, #f4f4f6) 20%, transparent);
}
.ag-fb-toast-close:focus-visible {
  opacity: 1;
  outline: 2px solid var(--ag-host-accent, var(--primary, #4f8cff));
  outline-offset: 1px;
}
@media (prefers-reduced-motion: reduce) {
  #${GLOBAL_TOAST_ID},
  .ag-fb-toast {
    transform: translate3d(-50%, 0, 0) !important;
    transition: opacity 160ms ease !important;
  }
  #${GLOBAL_TOAST_ID}.is-visible,
  .ag-fb-toast.is-visible {
    transform: translate3d(-50%, 0, 0) !important;
  }
  #${GLOBAL_TOAST_ID}.is-leaving,
  .ag-fb-toast.is-leaving {
    transform: translate3d(-50%, 0, 0) !important;
  }
  .ag-fb-toast-close:active {
    transform: none !important;
  }
}
/* @ag-ide-exclude-start:ls-health-watchdog-css */
#${TOP_ALERT_STACK_ID} {
  position: fixed;
  inset: auto;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 2147483646;
  width: min(680px, calc(100vw - 24px));
  max-width: calc(100vw - 24px);
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  overflow: visible;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
  box-sizing: border-box;
}
#${TOP_ALERT_STACK_ID}[hidden] {
  display: none !important;
}
#${TOP_ALERT_STACK_ID}[popover]:not(:popover-open) {
  display: none !important;
}
#${LS_ALERT_REGION_ID} {
  order: 1;
  width: 100%;
  pointer-events: none;
}
#${LS_ALERT_ID},
#${SESSION_ERROR_ALERT_ID} {
  margin: 0;
  width: 100%;
  max-width: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  padding: 10px 12px 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--ag-host-control-border, rgba(245, 158, 11, 0.52));
  background: var(--ag-panel-popover-bg, rgba(24, 24, 28, 0.96));
  color: var(--ag-panel-popover-fg, var(--ag-host-fg, #f4f4f6));
  font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
  font-size: 12px;
  line-height: 1.45;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
  pointer-events: auto;
  box-sizing: border-box;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  opacity: 0;
  transform: translateY(-8px);
  transition: opacity 180ms ease, transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
  transition-behavior: allow-discrete;
}
#${LS_ALERT_ID} {
  border-color: color-mix(in srgb, var(--ag-viz-status-warn, #f59e0b) 54%, var(--ag-host-control-border, transparent));
}
#${SESSION_ERROR_ALERT_ID} {
  order: 2;
  border-color: color-mix(in srgb, var(--ag-viz-status-error, #ef4444) 56%, var(--ag-host-control-border, transparent));
}
#${SESSION_ERROR_ALERT_ID}[data-tone="warn"] {
  border-color: color-mix(in srgb, var(--ag-viz-status-warn, #f59e0b) 54%, var(--ag-host-control-border, transparent));
}
#${LS_ALERT_ID}.is-visible,
#${SESSION_ERROR_ALERT_ID}.is-visible {
  opacity: 1;
  transform: translateY(0);
}
#${LS_ALERT_ID}[hidden],
#${SESSION_ERROR_ALERT_ID}[hidden] {
  display: none !important;
}
html[data-ag-popover-tone="light"] #${LS_ALERT_ID},
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${LS_ALERT_ID},
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${LS_ALERT_ID},
#${LS_ALERT_ID}[data-theme="light"],
html[data-ag-popover-tone="light"] #${SESSION_ERROR_ALERT_ID},
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${SESSION_ERROR_ALERT_ID},
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${SESSION_ERROR_ALERT_ID},
#${SESSION_ERROR_ALERT_ID}[data-theme="light"] {
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.16);
}
html[data-ag-popover-tone="light"] #${LS_ALERT_ID},
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${LS_ALERT_ID},
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${LS_ALERT_ID},
#${LS_ALERT_ID}[data-theme="light"],
html[data-ag-popover-tone="light"] #${SESSION_ERROR_ALERT_ID}[data-tone="warn"],
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${SESSION_ERROR_ALERT_ID}[data-tone="warn"],
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${SESSION_ERROR_ALERT_ID}[data-tone="warn"],
#${SESSION_ERROR_ALERT_ID}[data-theme="light"][data-tone="warn"] {
  border-color: color-mix(in srgb, #b45309 48%, var(--ag-host-control-border, transparent));
}
html[data-ag-popover-tone="light"] #${SESSION_ERROR_ALERT_ID},
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${SESSION_ERROR_ALERT_ID},
:root[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${SESSION_ERROR_ALERT_ID},
#${SESSION_ERROR_ALERT_ID}[data-theme="light"] {
  border-color: color-mix(in srgb, #b91c1c 48%, var(--ag-host-control-border, transparent));
}
.ag-ls-alert-body,
.ag-se-alert-body {
  min-width: 0;
  flex: 1 1 260px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ag-ls-alert-title,
.ag-se-alert-title {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.ag-ls-alert-title,
#${SESSION_ERROR_ALERT_ID}[data-tone="warn"] .ag-se-alert-title {
  color: color-mix(in srgb, var(--ag-viz-status-warn, #fde68a) 78%, var(--ag-panel-popover-fg, var(--ag-host-fg, #f4f4f6)));
}
.ag-se-alert-title {
  color: color-mix(in srgb, var(--ag-viz-status-error, #fecaca) 78%, var(--ag-panel-popover-fg, var(--ag-host-fg, #f4f4f6)));
}
html[data-ag-popover-tone="light"] .ag-ls-alert-title,
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) .ag-ls-alert-title,
#${LS_ALERT_ID}[data-theme="light"] .ag-ls-alert-title,
html[data-ag-popover-tone="light"] #${SESSION_ERROR_ALERT_ID}[data-tone="warn"] .ag-se-alert-title,
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) #${SESSION_ERROR_ALERT_ID}[data-tone="warn"] .ag-se-alert-title,
#${SESSION_ERROR_ALERT_ID}[data-theme="light"][data-tone="warn"] .ag-se-alert-title {
  color: color-mix(in srgb, #92400e 84%, var(--ag-panel-popover-fg, var(--ag-host-fg, #18181b)));
}
html[data-ag-popover-tone="light"] .ag-se-alert-title,
html[data-theme="light"]:not([data-ag-popover-tone="dark"]) .ag-se-alert-title,
#${SESSION_ERROR_ALERT_ID}[data-theme="light"] .ag-se-alert-title {
  color: color-mix(in srgb, #b91c1c 84%, var(--ag-panel-popover-fg, var(--ag-host-fg, #18181b)));
}
.ag-ls-alert-desc,
.ag-se-alert-desc {
  color: var(--ag-panel-popover-fg-secondary, var(--ag-host-fg-secondary, rgba(244, 244, 246, 0.84)));
  overflow-wrap: anywhere;
}
.ag-ls-alert-actions,
.ag-se-alert-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  flex-wrap: wrap;
}
.ag-ls-alert-btn,
.ag-se-alert-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-block-size: 28px;
  min-inline-size: 28px;
  padding: 4px 11px;
  border-radius: 8px;
  border: 1px solid var(--ag-host-control-border, rgba(255, 255, 255, 0.18));
  background: var(--ag-panel-row-bg, transparent);
  color: var(--ag-panel-popover-fg, var(--ag-host-fg, inherit));
  font: inherit;
  font-weight: 500;
  cursor: pointer;
  -webkit-app-region: no-drag;
  app-region: no-drag;
  transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
}
.ag-ls-alert-btn-primary,
.ag-se-alert-btn-primary {
  border-color: var(--ag-host-accent-border, rgba(245, 158, 11, 0.56));
  background: var(--ag-host-accent-soft-bg, rgba(245, 158, 11, 0.18));
  color: var(--ag-host-accent-on-soft, var(--ag-panel-popover-fg, var(--ag-host-fg, #fef3c7)));
}
.ag-ls-alert-btn[hidden],
.ag-se-alert-btn[hidden] {
  display: none !important;
}
.ag-ls-alert-btn:disabled:not([aria-busy="true"]),
.ag-se-alert-btn:disabled:not([aria-busy="true"]) {
  opacity: 0.6;
  cursor: default;
}
.ag-ls-alert-btn[aria-busy="true"] {
  opacity: 1;
  cursor: progress;
}
.ag-se-alert-btn[aria-busy="true"] {
  opacity: 1;
  cursor: progress;
}
.ag-ls-alert-btn:focus-visible,
.ag-se-alert-btn:focus-visible {
  outline: 2px solid var(--ag-host-accent-border, var(--ag-host-accent, #4f8cff));
  outline-offset: 2px;
}
@media (hover: hover) and (pointer: fine) {
  .ag-ls-alert-btn:not(:disabled):hover,
  .ag-se-alert-btn:not(:disabled):hover {
    background: color-mix(in srgb, var(--ag-panel-popover-fg, var(--ag-host-fg, #f4f4f6)) 12%, var(--ag-panel-row-bg, transparent));
  }
  .ag-ls-alert-btn-primary:not(:disabled):hover,
  .ag-se-alert-btn-primary:not(:disabled):hover {
    filter: brightness(1.06);
  }
}
@media (prefers-reduced-motion: reduce) {
  #${LS_ALERT_ID},
  #${LS_ALERT_ID}.is-visible,
  #${SESSION_ERROR_ALERT_ID},
  #${SESSION_ERROR_ALERT_ID}.is-visible {
    transform: none !important;
    transition: opacity 140ms ease !important;
  }
}
/* @ag-ide-exclude-end:ls-health-watchdog-css */
`.trim();
  }

  const LIGHT_SCOPES = [
    '#acv-quick-submit-modal ',
    '#ag-context-insights-page ',
    '#ag-profile-home-page ',
    '#ag-themed-select-menu ',
    '#ag-ci-archive-menu ',
    '#ag-direct-api-guard-modal ',
    '#ag-om-session-tabs-host ',
    '#ag-topbar-ws-controls ',
    '#composer-status-bar ',
    '[data-om-session-views-stage="true"] ',
    '[data-om-session-view] ',
    '[data-ag-turn-footer="true"] ',
    '#ag-compact-right-pane-root ',
    '#ag-se-modal ',
    '.ag-spd-floating-menu ',
    '.ag-ws-pinned-browser ',
    '.ag-personal-instructions '
  ];

  const AG_UI_FEEDBACK_CSS = buildGlobalUiFeedbackCss() + '\n' + buildFeedbackCss('');
  const LIGHT_SCOPE_GROUP_PREFIX = `:where(${LIGHT_SCOPES.map((s) => s.trim()).join(', ')}) `;
  let _cachedLightDomFeedbackCss = '';

  function buildLightDomFeedbackCss() {
    if (_cachedLightDomFeedbackCss) return _cachedLightDomFeedbackCss;
    const parts = [buildGlobalUiFeedbackCss(), buildFeedbackCss(LIGHT_SCOPE_GROUP_PREFIX)];
    parts.push(`
.ag-cm-host-nav-item:hover:not(:disabled) { cursor: pointer; filter: brightness(1.06); transition: transform 80ms cubic-bezier(0.2, 0, 0, 1), filter 110ms ease, opacity 110ms ease; }
.ag-cm-host-nav-item:active:not(:disabled) { transform: translate3d(0, 0, 0) scale(0.97); filter: brightness(0.92); transition: transform 65ms cubic-bezier(0.2, 0, 0, 1), filter 65ms ease, opacity 65ms ease; }
.ag-cm-host-nav-item:focus-visible { outline: 2px solid var(--ag-host-accent, var(--primary, #4f8cff)); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .ag-cm-host-nav-item:hover:not(:disabled),
  .ag-cm-host-nav-item:active:not(:disabled) {
    transition: none !important;
    transform: none !important;
  }
}
    `.trim());
    _cachedLightDomFeedbackCss = parts.join('\n');
    return _cachedLightDomFeedbackCss;
  }

  const trackedShadowHostsByDoc = new WeakMap();

  function syncUiFeedbackVisibilityState(docObj) {
    try {
      const d = docObj || (typeof document !== 'undefined' ? document : null);
      if (!d) return false;
      const hidden = isUiFeedbackHiddenOrMinimized(d);
      const attrVal = hidden ? 'true' : 'false';
      const rootEl = d.documentElement;
      if (rootEl && typeof rootEl.getAttribute === 'function' && rootEl.getAttribute('data-ag-page-hidden') !== attrVal) {
        rootEl.setAttribute('data-ag-page-hidden', attrVal);
        rootEl.classList?.toggle?.('ag-page-hidden', hidden);
      }
      const hosts = trackedShadowHostsByDoc.get(d);
      if (hosts) {
        for (const h of Array.from(hosts)) {
          if (!h || h.isConnected === false) {
            hosts.delete(h);
            continue;
          }
          if (typeof h.getAttribute === 'function' && h.getAttribute('data-ag-page-hidden') !== attrVal) {
            h.setAttribute('data-ag-page-hidden', attrVal);
          }
        }
      }
      if (!d.__agUiFeedbackVisibilityBound && typeof d.addEventListener === 'function') {
        d.__agUiFeedbackVisibilityBound = true;
        const onVis = () => { syncUiFeedbackVisibilityState(d); };
        try {
          d.addEventListener('visibilitychange', onVis, { passive: true });
        } catch {
          d.addEventListener('visibilitychange', onVis);
        }
        const winObj = d.defaultView || (typeof window !== 'undefined' ? window : null);
        if (winObj && typeof winObj.addEventListener === 'function' && !winObj.__agUiFeedbackWakeBound) {
          winObj.__agUiFeedbackWakeBound = true;
          for (const evtName of ['focus', 'resize', 'blur']) {
            try {
              winObj.addEventListener(evtName, onVis, { passive: true });
            } catch {
              winObj.addEventListener(evtName, onVis);
            }
          }
        }
      }
      return hidden;
    } catch {
      return false;
    }
  }

  function registerShadowHostForVisibility(rootOrDoc) {
    try {
      if (!rootOrDoc || rootOrDoc.nodeType === 9) return;
      const hostEl = rootOrDoc.host || null;
      const docObj = rootOrDoc.ownerDocument || hostEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!docObj) return;
      if (hostEl) {
        let set = trackedShadowHostsByDoc.get(docObj);
        if (!set) {
          set = new Set();
          trackedShadowHostsByDoc.set(docObj, set);
        }
        set.add(hostEl);
      }
      syncUiFeedbackVisibilityState(docObj);
    } catch { }
  }

  function isRangeSliderElement(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = String(node.tagName || '').toUpperCase();
    if (tag && tag !== 'INPUT') return false;
    const typeVal = node.type !== undefined && node.type !== ''
      ? String(node.type)
      : String(node.getAttribute?.('type') || '');
    return typeVal.toLowerCase() === 'range';
  }

  function computeRangeSliderPercent(input) {
    if (!input) return 0;
    const rawMin = input.min !== undefined && input.min !== '' ? input.min : input.getAttribute?.('min');
    const rawMax = input.max !== undefined && input.max !== '' ? input.max : input.getAttribute?.('max');
    const rawVal = input.value !== undefined && input.value !== '' ? input.value : input.getAttribute?.('value');
    const min = (rawMin !== null && rawMin !== undefined && String(rawMin).trim() !== '' && Number.isFinite(Number(rawMin)))
      ? Number(rawMin)
      : 0;
    const max = (rawMax !== null && rawMax !== undefined && String(rawMax).trim() !== '' && Number.isFinite(Number(rawMax)))
      ? Number(rawMax)
      : 100;
    const val = (rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== '' && Number.isFinite(Number(rawVal)))
      ? Number(rawVal)
      : min;
    const span = max - min;
    if (!(span > 0)) return 0;
    const pct = Math.max(0, Math.min(100, ((val - min) / span) * 100));
    return Number(pct.toFixed(3));
  }

  function syncRangeSliderPercent(input) {
    if (!isRangeSliderElement(input)) return '';
    const pct = computeRangeSliderPercent(input);
    const pctCss = `${pct}%`;
    if (input.style && typeof input.style.setProperty === 'function') {
      input.style.setProperty('--ag-range-pct', pctCss);
    }
    input.setAttribute?.('data-ag-range-enhanced', 'true');
    return pctCss;
  }

  function bindSingleRangeSlider(input) {
    if (!isRangeSliderElement(input)) return false;
    syncRangeSliderPercent(input);
    if (!input.__agRangeSliderBound && typeof input.addEventListener === 'function') {
      input.__agRangeSliderBound = true;
      const onRangeUpdate = () => { syncRangeSliderPercent(input); };
      input.addEventListener('input', onRangeUpdate);
      input.addEventListener('change', onRangeUpdate);
    }
    return true;
  }

  function enhanceRangeSliders(root) {
    const target = root || (typeof document !== 'undefined' ? document : null);
    if (!target) return { root: null, count: 0, sync: () => 0 };

    const syncAll = () => {
      const list = [];
      if (isRangeSliderElement(target)) list.push(target);
      if (typeof target.querySelectorAll === 'function') {
        const found = target.querySelectorAll('input[type="range"]');
        if (found) {
          for (const node of Array.from(found)) {
            if (isRangeSliderElement(node) && !list.includes(node)) list.push(node);
          }
        }
      }
      for (const inp of list) {
        bindSingleRangeSlider(inp);
      }
      return list.length;
    };

    if (!target.__agRangeDelegateBound && typeof target.addEventListener === 'function') {
      target.__agRangeDelegateBound = true;
      const onDelegateInput = (ev) => {
        try {
          const path = typeof ev?.composedPath === 'function' ? ev.composedPath() : null;
          const candidate = Array.isArray(path)
            ? path.find((n) => isRangeSliderElement(n))
            : (isRangeSliderElement(ev?.target) ? ev.target : null);
          if (candidate) bindSingleRangeSlider(candidate);
        } catch { }
      };
      target.addEventListener('input', onDelegateInput, true);
      target.addEventListener('change', onDelegateInput, true);
    }

    const count = syncAll();
    return {
      root: target,
      count,
      sync: syncAll
    };
  }

  function ensureUiFeedbackStyles(rootOrDoc) {
    try {
      const target = rootOrDoc || (typeof document !== 'undefined' ? document : null);
      if (!target) return null;
      const isDoc = target.nodeType === 9;
      if (isDoc) syncUiFeedbackVisibilityState(target);
      else registerShadowHostForVisibility(target);
      installMagneticSegmentedGliderDelegate(target);
      enhanceRangeSliders(target);
      const parent = isDoc ? (target.head || target.documentElement) : target;
      if (!parent || typeof parent.appendChild !== 'function') return null;
      if (isDoc) {
        const existingDoc = typeof target.getElementById === 'function' ? target.getElementById(AG_UI_FEEDBACK_STYLE_ID) : null;
        if (existingDoc) {
          existingDoc.disabled = false;
          if (existingDoc.getAttribute?.('data-ag-fb-ready') === '1') return existingDoc;
          const nextCssDoc = buildLightDomFeedbackCss();
          if (typeof existingDoc.textContent === 'string' && existingDoc.textContent !== nextCssDoc) existingDoc.textContent = nextCssDoc;
          try { existingDoc.setAttribute?.('data-ag-fb-ready', '1'); } catch { }
          return existingDoc;
        }
        if (typeof target.createElement !== 'function') return null;
        const stDoc = target.createElement('style');
        stDoc.id = AG_UI_FEEDBACK_STYLE_ID;
        stDoc.textContent = buildLightDomFeedbackCss();
        try { stDoc.setAttribute?.('data-ag-fb-ready', '1'); } catch { }
        parent.appendChild(stDoc);
        return stDoc;
      }
      const existing = typeof target.querySelector === 'function' ? target.querySelector(`#${AG_UI_FEEDBACK_STYLE_ID}`) : null;
      if (existing) {
        if (existing.getAttribute?.('data-ag-fb-ready') === '1') return existing;
        const nextCss = AG_UI_FEEDBACK_CSS;
        if (typeof existing.textContent === 'string' && existing.textContent !== nextCss) {
          existing.textContent = nextCss;
        }
        try { existing.setAttribute?.('data-ag-fb-ready', '1'); } catch { }
        return existing;
      }
      if (typeof target.querySelector === 'function') {
        const baseStyle = target.querySelector('style');
        if (baseStyle && typeof baseStyle.textContent === 'string' && baseStyle.getAttribute?.('data-ag-ui-feedback-appended') !== 'true' && !baseStyle.textContent.includes('@keyframes agFbSpin')) {
          baseStyle.textContent += '\n' + AG_UI_FEEDBACK_CSS;
          try { baseStyle.setAttribute?.('data-ag-ui-feedback-appended', 'true'); } catch { }
          return baseStyle;
        }
      }
      const docObj = target.ownerDocument || (typeof document !== 'undefined' ? document : null);
      if (!docObj || typeof docObj.createElement !== 'function') return null;
      if (typeof target.querySelector !== 'function') return null;
      const st = docObj.createElement('style');
      st.id = AG_UI_FEEDBACK_STYLE_ID;
      st.textContent = AG_UI_FEEDBACK_CSS;
      parent.appendChild(st);
      return st;
    } catch {
      return null;
    }
  }

  const TOAST_EXIT_MS = 210;

  function resolveToastDurationMs(tone, opts) {
    if (opts && opts.persistent === true) return 0;
    const explicit = Number(opts?.durationMs);
    if (Number.isFinite(explicit) && explicit > 0) return explicit;
    if (tone === 'warn' || tone === 'err' || tone === 'error') return 7000;
    return 3500;
  }

  function clearToastTimers(toastEl) {
    if (!toastEl) return;
    if (toastEl._agFbLeaveTimer) {
      clearTimeout(toastEl._agFbLeaveTimer);
      toastEl._agFbLeaveTimer = null;
    }
    if (toastEl._agFbHideTimer) {
      clearTimeout(toastEl._agFbHideTimer);
      toastEl._agFbHideTimer = null;
    }
    if (toastEl._agFbEnterFrame != null && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(toastEl._agFbEnterFrame); } catch { }
      toastEl._agFbEnterFrame = null;
    }
  }

  function beginToastLeave(toastEl) {
    if (!toastEl || toastEl.hidden) return false;
    clearToastTimers(toastEl);
    toastEl._agFbPaused = false;
    toastEl._agFbRemainingMs = 0;
    toastEl.classList?.remove?.('is-visible');
    toastEl.classList?.add?.('is-leaving');
    toastEl._agFbHideTimer = setTimeout(() => {
      toastEl._agFbHideTimer = null;
      toastEl.hidden = true;
      toastEl.classList?.remove?.('is-leaving');
      toastEl.classList?.remove?.('is-visible');
      toastEl.removeAttribute?.('data-toast-key');
      toastEl.removeAttribute?.('data-persistent');
    }, TOAST_EXIT_MS);
    return true;
  }

  function scheduleToastAutoClose(toastEl, delayMs) {
    clearToastTimers(toastEl);
    if (!toastEl || !Number.isFinite(delayMs) || delayMs <= 0) {
      toastEl._agFbRemainingMs = 0;
      return;
    }
    const safeMs = Math.max(400, Math.round(delayMs));
    toastEl._agFbDeadlineAt = Date.now() + safeMs;
    toastEl._agFbRemainingMs = safeMs;
    toastEl._agFbLeaveTimer = setTimeout(() => {
      toastEl._agFbLeaveTimer = null;
      beginToastLeave(toastEl);
    }, safeMs);
  }

  function computeToastBottomPx(docObj) {
    let bottomPx = 52;
    try {
      const winObj = docObj?.defaultView || (typeof window !== 'undefined' ? window : null);
      const vh = Number(winObj?.innerHeight || 0);
      if (!vh || typeof docObj?.querySelectorAll !== 'function') return bottomPx;
      const bars = docObj.querySelectorAll('#composer-status-bar, #ag-composer-status-bar, [data-ag-bottom-bar]');
      for (const bar of bars || []) {
        if (!bar || bar.hidden || bar.getAttribute?.('aria-hidden') === 'true') continue;
        const r = typeof bar.getBoundingClientRect === 'function' ? bar.getBoundingClientRect() : null;
        if (!r || r.height <= 0 || r.height > 120) continue;
        if (r.bottom >= vh - 8 && r.top < vh) {
          bottomPx = Math.max(bottomPx, Math.round(vh - r.top + 12));
        }
      }
    } catch { }
    return Math.min(bottomPx, 160);
  }

  function ensureToastParts(docObj, toastEl) {
    let textEl = toastEl.querySelector?.('.ag-fb-toast-text') || null;
    let actionBtn = toastEl.querySelector?.('.ag-fb-toast-action') || null;
    let closeBtn = toastEl.querySelector?.('.ag-fb-toast-close') || null;
    if (!textEl) {
      textEl = docObj.createElement('span');
      textEl.className = 'ag-fb-toast-text';
      toastEl.appendChild(textEl);
    }
    if (!actionBtn) {
      actionBtn = docObj.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'ag-fb-toast-action';
      actionBtn.setAttribute('data-testid', 'ag-fb-toast-action');
      actionBtn.hidden = true;
      actionBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        const handler = toastEl._agFbActionHandler;
        toastEl._agFbActionHandler = null;
        actionBtn.hidden = true;
        beginToastLeave(toastEl);
        if (typeof handler === 'function') {
          try { handler(); } catch { }
        }
      });
      toastEl.appendChild(actionBtn);
    }
    if (!closeBtn) {
      closeBtn = docObj.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'ag-fb-toast-close';
      closeBtn.setAttribute('aria-label', 'Close');
      closeBtn.setAttribute('data-testid', 'ag-fb-toast-close');
      closeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"/></svg>';
      closeBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        beginToastLeave(toastEl);
      });
      toastEl.appendChild(closeBtn);
    }
    if (!toastEl._agFbEventsBound && typeof toastEl.addEventListener === 'function') {
      toastEl._agFbEventsBound = true;
      const pause = () => {
        if (toastEl.hidden || toastEl.classList?.contains?.('is-leaving') || toastEl._agFbPersistent) return;
        if (!toastEl._agFbLeaveTimer) return;
        toastEl._agFbPaused = true;
        toastEl._agFbRemainingMs = Math.max(1200, (toastEl._agFbDeadlineAt || Date.now()) - Date.now());
        clearToastTimers(toastEl);
      };
      const resume = () => {
        if (!toastEl._agFbPaused || toastEl.hidden || toastEl.classList?.contains?.('is-leaving') || toastEl._agFbPersistent) return;
        toastEl._agFbPaused = false;
        scheduleToastAutoClose(toastEl, Math.max(1200, toastEl._agFbRemainingMs || 1500));
      };
      toastEl.addEventListener('mouseenter', pause);
      toastEl.addEventListener('mouseleave', resume);
      toastEl.addEventListener('focusin', pause);
      toastEl.addEventListener('focusout', resume);
    }
    if (docObj && !docObj.__agFbToastEscBound && typeof docObj.addEventListener === 'function') {
      docObj.__agFbToastEscBound = true;
      docObj.addEventListener('keydown', (ev) => {
        if (ev?.isComposing || ev?.keyCode === 229 || ev?.key !== 'Escape') return;
        const activeToast = typeof docObj.getElementById === 'function' ? docObj.getElementById(GLOBAL_TOAST_ID) : null;
        if (activeToast && !activeToast.hidden && !activeToast.classList?.contains?.('is-leaving')) {
          beginToastLeave(activeToast);
        }
      }, true);
    }
    return { textEl, actionBtn, closeBtn };
  }

  function dismissFeedbackToast(docOrOpts = null, opts = {}) {
    try {
      const hasDocNode = docOrOpts && typeof docOrOpts === 'object' && (docOrOpts.nodeType === 9 || typeof docOrOpts.getElementById === 'function');
      const cfg = hasDocNode ? (opts || {}) : (docOrOpts || {});
      const docObj = hasDocNode
        ? docOrOpts
        : (cfg.document || cfg.root?.ownerDocument || (typeof document !== 'undefined' ? document : null));
      if (!docObj || typeof docObj.getElementById !== 'function') return false;
      const toastEl = docObj.getElementById(GLOBAL_TOAST_ID);
      if (!toastEl || toastEl.hidden) return false;
      if (cfg.key && toastEl.getAttribute?.('data-toast-key') !== String(cfg.key)) return false;
      return beginToastLeave(toastEl);
    } catch {
      return false;
    }
  }

  function applyPluginOverlayOwnershipAttrs(el) {
    if (!el || typeof el.setAttribute !== 'function') return;
    if (typeof markPluginOwnedNode === 'function') markPluginOwnedNode(el);
    else if (typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') globalThis.__AG_MARK_PLUGIN_NODE__(el);
    try { el.setAttribute('data-ag-ws-owned', 'true'); } catch { }
    try { el.setAttribute('data-ag-meter-ui', 'true'); } catch { }
    try { el.setAttribute('data-ag-plugin-i18n', 'true'); } catch { }
    try { el.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
  }

  function showFeedbackToast(message, optsOrTone = {}, legacyDurationMs = undefined) {
    try {
      const msg = String(message || '').trim();
      if (!msg) return null;
      const opts = (typeof optsOrTone === 'string')
        ? { tone: optsOrTone, ...(Number(legacyDurationMs) > 0 ? { durationMs: Number(legacyDurationMs) } : {}) }
        : (optsOrTone || {});
      const rawTone = String(opts.tone || 'ok').toLowerCase();
      const tone = rawTone === 'error' ? 'err' : rawTone;
      const persistent = opts.persistent === true;
      const durationMs = resolveToastDurationMs(tone, opts);
      const docObj = opts.document || (opts.root?.ownerDocument) || (typeof document !== 'undefined' ? document : null);
      if (!docObj || typeof docObj.createElement !== 'function') return null;
      ensureUiFeedbackStyles(docObj);
      let toastEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(GLOBAL_TOAST_ID) : null;
      if (!toastEl) {
        toastEl = docObj.createElement('div');
        toastEl.id = GLOBAL_TOAST_ID;
        toastEl.className = 'ag-fb-toast';
        applyPluginOverlayOwnershipAttrs(toastEl);
        toastEl.setAttribute('role', 'status');
        toastEl.setAttribute('aria-live', 'polite');
        toastEl.setAttribute('data-ag-no-drag-surface', 'true');
        (docObj.body || docObj.documentElement)?.appendChild?.(toastEl);
      } else {
        applyPluginOverlayOwnershipAttrs(toastEl);
      }
      const { textEl, actionBtn } = ensureToastParts(docObj, toastEl);
      textEl.textContent = msg;
      if (actionBtn) {
        if (typeof opts.onAction === 'function' && opts.actionLabel) {
          toastEl._agFbActionHandler = opts.onAction;
          actionBtn.textContent = String(opts.actionLabel);
          actionBtn.hidden = false;
        } else {
          toastEl._agFbActionHandler = null;
          actionBtn.textContent = '';
          actionBtn.hidden = true;
        }
      }
      const docEl = docObj.documentElement;
      const resolvedTheme = docEl?.getAttribute?.('data-ag-popover-tone')
        || docEl?.getAttribute?.('data-panel-tone')
        || docEl?.getAttribute?.('data-theme');
      if (resolvedTheme === 'light' || resolvedTheme === 'dark') {
        toastEl.setAttribute('data-theme', resolvedTheme);
      } else {
        toastEl.removeAttribute?.('data-theme');
      }
      toastEl.setAttribute('data-tone', tone);
      toastEl.setAttribute('role', tone === 'err' || tone === 'warn' ? 'alert' : 'status');
      toastEl.setAttribute('aria-live', tone === 'err' ? 'assertive' : 'polite');
      if (opts.key) toastEl.setAttribute('data-toast-key', String(opts.key));
      else toastEl.removeAttribute?.('data-toast-key');
      if (persistent) toastEl.setAttribute('data-persistent', 'true');
      else toastEl.removeAttribute?.('data-persistent');
      toastEl.style?.setProperty?.('--ag-fb-toast-bottom', computeToastBottomPx(docObj) + 'px');
      clearToastTimers(toastEl);
      toastEl._agFbPersistent = persistent;
      toastEl._agFbPaused = false;
      toastEl.classList?.remove?.('is-leaving');
      const wasHidden = toastEl.hidden !== false;
      toastEl.hidden = false;
      const winObj = docObj.defaultView || (typeof window !== 'undefined' ? window : null);
      if (wasHidden && typeof winObj?.requestAnimationFrame === 'function') {
        toastEl.classList?.remove?.('is-visible');
        try { void toastEl.offsetWidth; } catch { }
        toastEl._agFbEnterFrame = winObj.requestAnimationFrame(() => {
          toastEl._agFbEnterFrame = null;
          if (!toastEl.hidden && !toastEl.classList?.contains?.('is-leaving')) {
            toastEl.classList?.add?.('is-visible');
          }
        });
      } else {
        toastEl.classList?.add?.('is-visible');
      }
      if (!persistent && durationMs > 0) {
        scheduleToastAutoClose(toastEl, durationMs);
      }
      return toastEl;
    } catch {
      return null;
    }
  }

  // @ag-ide-exclude-start:ls-health-watchdog-ui
  function resolveDocArg(docOrOpts) {
    const hasDocNode = docOrOpts && typeof docOrOpts === 'object' && (docOrOpts.nodeType === 9 || typeof docOrOpts.getElementById === 'function');
    return hasDocNode
      ? docOrOpts
      : (docOrOpts?.document || (typeof document !== 'undefined' ? document : null));
  }

  function supportsManualPopover(docObj) {
    try {
      const winObj = docObj?.defaultView || (typeof window !== 'undefined' ? window : null);
      const proto = winObj?.HTMLElement?.prototype || (typeof HTMLElement !== 'undefined' ? HTMLElement.prototype : null);
      return Boolean(proto && Object.hasOwn(proto, 'popover'));
    } catch {
      return false;
    }
  }

  function syncTopAlertStackTheme(docObj) {
    try {
      const d = docObj || (typeof document !== 'undefined' ? document : null);
      if (!d || typeof d.getElementById !== 'function') return;
      const dEl = d.documentElement;
      const nextTheme = dEl?.getAttribute?.('data-ag-popover-tone')
        || dEl?.getAttribute?.('data-panel-tone')
        || dEl?.getAttribute?.('data-theme');
      const targets = [
        d.getElementById(TOP_ALERT_STACK_ID),
        d.getElementById(LS_ALERT_ID),
        d.getElementById(SESSION_ERROR_ALERT_ID)
      ];
      for (const el of targets) {
        if (!el) continue;
        if (nextTheme === 'light' || nextTheme === 'dark') {
          el.setAttribute('data-theme', nextTheme);
        } else {
          el.removeAttribute?.('data-theme');
        }
      }
    } catch { }
  }

  function ensureTopAlertStack(docObj) {
    if (!docObj || typeof docObj.createElement !== 'function') return null;
    const canUsePopover = supportsManualPopover(docObj);
    let stackEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(TOP_ALERT_STACK_ID) : null;
    if (!stackEl) {
      stackEl = docObj.createElement('div');
      stackEl.id = TOP_ALERT_STACK_ID;
      stackEl.hidden = true;
      stackEl.setAttribute('role', 'region');
      stackEl.setAttribute('aria-label', 'Alerts and notifications');
      stackEl.setAttribute('data-testid', 'ag-top-alert-stack');
      stackEl.setAttribute('data-ag-no-drag-surface', 'true');
      if (canUsePopover) {
        stackEl.setAttribute('popover', 'manual');
      }
      applyPluginOverlayOwnershipAttrs(stackEl);
      (docObj.body || docObj.documentElement)?.appendChild?.(stackEl);
    } else {
      applyPluginOverlayOwnershipAttrs(stackEl);
    }

    if (docObj && !docObj.__agTopAlertEscBound && typeof docObj.addEventListener === 'function') {
      docObj.__agTopAlertEscBound = true;
      docObj.__agLsAlertEscBound = true;
      const isNodeVisibleForEscYield = (node, winObj) => {
        if (!node || node.hidden === true || node.isConnected === false) return false;
        if (node.getAttribute?.('aria-hidden') === 'true') return false;
        if (String(node.tagName || '').toUpperCase() === 'DIALOG' && node.open === false && !node.hasAttribute?.('open')) {
          return false;
        }
        try {
          if (node.classList?.contains?.('ag-ns-dd-menu')) {
            const wrap = node.closest?.('.ag-ns-dd-wrap');
            if (wrap && !wrap.classList?.contains?.('is-open')) return false;
          }
          const style = typeof winObj?.getComputedStyle === 'function' ? winObj.getComputedStyle(node) : node.style;
          if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
            return false;
          }
        } catch { }
        return true;
      };
      const isExternalEditableFocused = (activeNode, stackNode) => {
        if (!activeNode || activeNode.isConnected === false) return false;
        if (stackNode && typeof stackNode.contains === 'function' && stackNode.contains(activeNode)) return false;
        const tag = String(activeNode.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (activeNode.isContentEditable === true) return true;
        if (activeNode.hasAttribute?.('contenteditable')) {
          const ce = String(activeNode.getAttribute?.('contenteditable') || '').trim().toLowerCase();
          if (ce !== 'false') return true;
        }
        const role = String(activeNode.getAttribute?.('role') || '').trim().toLowerCase();
        if (role === 'textbox' || role === 'combobox' || role === 'searchbox') return true;
        return false;
      };
      const hasBlockingHigherLayer = (dObj, stackNode, winObj) => {
        if (typeof dObj.querySelectorAll !== 'function') return false;
        const sel = 'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [role="listbox"], .monaco-quick-input-widget, .ag-ns-dd-menu';
        try {
          const candidates = Array.from(dObj.querySelectorAll(sel) || []);
          for (const node of candidates) {
            if (!node) continue;
            if (stackNode && typeof stackNode.contains === 'function' && stackNode.contains(node)) continue;
            if (isNodeVisibleForEscYield(node, winObj)) return true;
          }
        } catch { }
        return false;
      };
      docObj.addEventListener('keydown', (ev) => {
        if (ev?.isComposing || ev?.keyCode === 229 || ev?.key !== 'Escape') return;
        const lsEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(LS_ALERT_ID) : null;
        const seEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(SESSION_ERROR_ALERT_ID) : null;
        const lsVisible = Boolean(lsEl && !lsEl.hidden);
        const seVisible = Boolean(seEl && !seEl.hidden);
        if (!lsVisible && !seVisible) return;
        const curStack = typeof docObj.getElementById === 'function' ? docObj.getElementById(TOP_ALERT_STACK_ID) : null;
        const activeEl = docObj.activeElement || null;
        const focusInStack = Boolean(curStack && activeEl && typeof curStack.contains === 'function' && curStack.contains(activeEl));
        const winForEsc = docObj.defaultView || (typeof window !== 'undefined' ? window : null);
        if (!focusInStack) {
          if (isExternalEditableFocused(activeEl, curStack) || hasBlockingHigherLayer(docObj, curStack, winForEsc)) {
            return;
          }
        }
        if (seVisible && activeEl && typeof seEl.contains === 'function' && seEl.contains(activeEl)) {
          if (dismissSessionErrorAlertBanner(docObj)) {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
          }
          return;
        }
        if (lsVisible) {
          if (dismissLsHealthAlertBanner(docObj)) {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
          }
          return;
        }
        if (seVisible) {
          if (dismissSessionErrorAlertBanner(docObj)) {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
          }
        }
      }, true);
    }

    const winForTheme = docObj.defaultView || (typeof window !== 'undefined' ? window : null);
    if (winForTheme && !docObj.__agTopAlertThemeSyncBound && typeof winForTheme.addEventListener === 'function') {
      docObj.__agTopAlertThemeSyncBound = true;
      docObj.__agLsAlertThemeSyncBound = true;
      winForTheme.addEventListener('ag-host-theme-palette-change', () => {
        syncTopAlertStackTheme(docObj);
      });
    }
    return stackEl;
  }

  function syncTopAlertStackVisibility(docObj) {
    try {
      if (!docObj || typeof docObj.getElementById !== 'function') return;
      const stackEl = docObj.getElementById(TOP_ALERT_STACK_ID);
      if (!stackEl) return;
      const lsEl = docObj.getElementById(LS_ALERT_ID);
      const seEl = docObj.getElementById(SESSION_ERROR_ALERT_ID);
      const hasVisible = Boolean((lsEl && !lsEl.hidden) || (seEl && !seEl.hidden));
      const canUsePopover = supportsManualPopover(docObj) && stackEl.hasAttribute?.('popover');
      if (hasVisible) {
        stackEl.hidden = false;
        if (canUsePopover && typeof stackEl.showPopover === 'function') {
          try {
            if (!stackEl.matches?.(':popover-open')) stackEl.showPopover();
          } catch { }
        }
      } else {
        if (canUsePopover && typeof stackEl.hidePopover === 'function') {
          try { stackEl.hidePopover(); } catch { }
        }
        stackEl.hidden = true;
      }
    } catch { }
  }
  // @ag-ide-exclude-end:ls-health-watchdog-ui

  function getTopAlertStackState(docOrOpts = null) {
    // @ag-ide-exclude-start:ls-health-watchdog-ui
    const docObj = resolveDocArg(docOrOpts);
    if (!docObj || typeof docObj.getElementById !== 'function') {
      return { lsAlertActive: false, sessionErrorActive: false, activeCount: 0, topPriorityKind: null };
    }
    const lsEl = docObj.getElementById(LS_ALERT_ID);
    const seEl = docObj.getElementById(SESSION_ERROR_ALERT_ID);
    const lsAlertActive = Boolean(lsEl && !lsEl.hidden);
    const sessionErrorActive = Boolean(seEl && !seEl.hidden);
    const activeCount = (lsAlertActive ? 1 : 0) + (sessionErrorActive ? 1 : 0);
    const topPriorityKind = lsAlertActive ? 'ls_watchdog' : (sessionErrorActive ? 'session_error' : null);
    return { lsAlertActive, sessionErrorActive, activeCount, topPriorityKind };
    // @ag-ide-exclude-end:ls-health-watchdog-ui
    return { lsAlertActive: false, sessionErrorActive: false, activeCount: 0, topPriorityKind: null };
  }

  function dismissLsHealthAlertBanner(docOrOpts = null) {
    // @ag-ide-exclude-start:ls-health-watchdog-ui
    try {
      const docObj = resolveDocArg(docOrOpts);
      if (!docObj || typeof docObj.getElementById !== 'function') return false;
      const alertEl = docObj.getElementById(LS_ALERT_ID);
      if (!alertEl || alertEl.hidden) return false;
      const activeEl = docObj.activeElement || null;
      const focusInside = Boolean(activeEl && typeof alertEl.contains === 'function' && alertEl.contains(activeEl));
      const prevFocus = alertEl._agLsPrevFocus || null;
      alertEl._agLsPrevFocus = null;
      alertEl.classList?.remove?.('is-visible');
      alertEl.hidden = true;
      syncTopAlertStackVisibility(docObj);
      if (focusInside && prevFocus && prevFocus.isConnected !== false && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus(); } catch { }
      }
      return true;
    } catch {
      return false;
    }
    // @ag-ide-exclude-end:ls-health-watchdog-ui
    return false;
  }

  function dismissSessionErrorAlertBanner(docOrOpts = null) {
    // @ag-ide-exclude-start:session-error-recovery-ui
    try {
      const docObj = resolveDocArg(docOrOpts);
      if (!docObj || typeof docObj.getElementById !== 'function') return false;
      const alertEl = docObj.getElementById(SESSION_ERROR_ALERT_ID);
      if (!alertEl || alertEl.hidden) return false;
      const activeEl = docObj.activeElement || null;
      const focusInside = Boolean(activeEl && typeof alertEl.contains === 'function' && alertEl.contains(activeEl));
      const prevFocus = alertEl._agSePrevFocus || null;
      const onDismiss = alertEl._agSeOnDismiss || null;
      alertEl._agSePrevFocus = null;
      alertEl.setAttribute('role', 'alert');
      alertEl.setAttribute('aria-live', 'assertive');
      alertEl.classList?.remove?.('is-visible');
      alertEl.hidden = true;
      syncTopAlertStackVisibility(docObj);
      if (focusInside && prevFocus && prevFocus.isConnected !== false && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus(); } catch { }
      }
      if (typeof onDismiss === 'function' && docOrOpts?.invokeCallback !== false) {
        try { onDismiss(); } catch { }
      }
      return true;
    } catch {
      return false;
    }
    // @ag-ide-exclude-end:session-error-recovery-ui
    return false;
  }

  function showLsHealthAlertBanner(payload = {}, opts = {}) {
    // @ag-ide-exclude-start:ls-health-watchdog-ui
    try {
      const docObj = opts.document || (typeof document !== 'undefined' ? document : null);
      if (!docObj || typeof docObj.createElement !== 'function') return null;
      if (payload && payload.cleared === true) {
        dismissLsHealthAlertBanner(docObj);
        return null;
      }
      ensureUiFeedbackStyles(docObj);
      const stackEl = ensureTopAlertStack(docObj);
      const copy = (opts.copy && typeof opts.copy === 'object') ? opts.copy : {};
      const alertKind = String(payload?.kind || 'start_confirmation_timed_out');
      const stalledCount = Number.isFinite(Number(payload?.stalledCount)) && Number(payload.stalledCount) > 0
        ? Math.floor(Number(payload.stalledCount))
        : (Array.isArray(payload?.stalledCascadeIds) && payload.stalledCascadeIds.length > 0 ? payload.stalledCascadeIds.length : 1);
      const isFleetStalled = alertKind === 'fleet_sessions_stalled'
        || (alertKind === 'silent_turn_stalled' && (payload?.scope === 'multi_session_fleet' || stalledCount >= 2));
      const isBackgroundStalled = !isFleetStalled && (
        alertKind === 'background_session_stalled'
        || (alertKind === 'silent_turn_stalled' && payload?.scope === 'background_session')
      );
      const formatCountCopy = (tmpl) => String(tmpl || '').replace(/\{count\}/g, String(Math.max(2, stalledCount)));
      const regionLabel = String(copy.regionLabel || 'Language server health alert');
      const titleText = String(
        alertKind === 'ls_rpc_unresponsive'
          ? (copy.titleRpcUnresponsive || copy.title || 'Language server is unresponsive')
          : (alertKind === 'trajectory_load_stalled'
            ? (copy.titleTrajectoryLoadStalled || copy.title || 'Chat history failed to load (language server stalled)')
            : (isFleetStalled
              ? formatCountCopy(copy.titleFleetStalled || 'Multiple chats appear stalled ({count})')
              : (isBackgroundStalled
                ? (copy.titleBackgroundStalled || 'A background chat appears stalled')
                : (alertKind === 'executor_input_stalled'
                  ? (copy.titleExecutorStalled || copy.title || 'Chat executor is not processing input')
                  : (alertKind === 'silent_turn_stalled'
                    ? (copy.titleSilentStalled || copy.title || 'Current chat appears stalled')
                    : (copy.title || 'Language server startup channel is unresponsive'))))))
      );
      const descText = String(
        alertKind === 'executor_input_stalled'
          ? (copy.descExecutorStalled || 'Executor did not process the previous input; this chat may be stalled. Click to hot-restart the language server without closing the app.')
          : (alertKind === 'ls_rpc_unresponsive'
            ? (copy.descRpcUnresponsive || 'Language server did not respond to consecutive health probes. Click to hot-restart the language server without closing the app.')
            : (alertKind === 'trajectory_load_stalled'
              ? (copy.descTrajectoryLoadStalled || 'Opening this conversation timed out while the language server trajectory loader is unresponsive. Click to hot-restart the language server without closing the app; drafts and pending sends are protected.')
              : (isFleetStalled
                ? formatCountCopy(copy.descFleetStalled || '{count} running chats have made no progress and may be deadlocked in the language server. Click to hot-restart the language server without closing the app.')
                : (isBackgroundStalled
                  ? (copy.descBackgroundStalled || 'A background chat has made no progress with no active child command running and may be silently stalled. Click to hot-restart the language server without closing the app.')
                  : (alertKind === 'silent_turn_stalled'
                    ? (copy.descSilentStalled || 'The current turn has made no progress with no active command running. Click to hot-restart the language server without closing the app.')
                    : (copy.descStartTimeout || 'New chat or subagent startup timed out. Auto-restart was skipped to protect active chats; click to hot-restart the language server without closing the app.'))))))
      );
      const restartLabel = String(copy.btnRestart || 'Hot Restart Server');
      const restartingLabel = String(copy.restarting || 'Restarting...');
      const dismissLabel = String(copy.btnDismiss || 'Dismiss');

      let regionEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(LS_ALERT_REGION_ID) : null;
      if (!regionEl) {
        regionEl = docObj.createElement('div');
        regionEl.id = LS_ALERT_REGION_ID;
        regionEl.setAttribute('role', 'region');
        regionEl.setAttribute('aria-label', regionLabel);
        regionEl.setAttribute('data-ag-no-drag-surface', 'true');
        regionEl.setAttribute('data-alert-priority', '100');
        applyPluginOverlayOwnershipAttrs(regionEl);
        const hostParent = stackEl || docObj.body || docObj.documentElement;
        if (hostParent && hostParent.firstChild && typeof hostParent.insertBefore === 'function') {
          hostParent.insertBefore(regionEl, hostParent.firstChild);
        } else {
          hostParent?.appendChild?.(regionEl);
        }
      } else {
        regionEl.setAttribute('aria-label', regionLabel);
        applyPluginOverlayOwnershipAttrs(regionEl);
      }

      let alertEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(LS_ALERT_ID) : null;
      if (!alertEl) {
        alertEl = docObj.createElement('div');
        alertEl.id = LS_ALERT_ID;
        alertEl.hidden = true;
        alertEl.setAttribute('role', 'alert');
        alertEl.setAttribute('aria-live', 'assertive');
        alertEl.setAttribute('aria-atomic', 'true');
        alertEl.setAttribute('data-testid', 'ag-ls-health-alert');
        alertEl.setAttribute('data-alert-priority', '100');
        alertEl.setAttribute('data-ag-no-drag-surface', 'true');
        applyPluginOverlayOwnershipAttrs(alertEl);

        const bodyEl = docObj.createElement('div');
        bodyEl.className = 'ag-ls-alert-body';
        const titleEl = docObj.createElement('div');
        titleEl.className = 'ag-ls-alert-title';
        const descEl = docObj.createElement('div');
        descEl.className = 'ag-ls-alert-desc';
        bodyEl.appendChild(titleEl);
        bodyEl.appendChild(descEl);

        const actionsEl = docObj.createElement('div');
        actionsEl.className = 'ag-ls-alert-actions';
        const restartBtn = docObj.createElement('button');
        restartBtn.type = 'button';
        restartBtn.className = 'ag-ls-alert-btn ag-ls-alert-btn-primary';
        restartBtn.setAttribute('data-testid', 'ag-ls-health-restart-btn');
        const dismissBtn = docObj.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'ag-ls-alert-btn';
        dismissBtn.setAttribute('data-testid', 'ag-ls-health-dismiss-btn');
        actionsEl.appendChild(restartBtn);
        actionsEl.appendChild(dismissBtn);

        alertEl.appendChild(bodyEl);
        alertEl.appendChild(actionsEl);
        regionEl.appendChild(alertEl);

        dismissBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          const onDismissFn = alertEl._agLsOnDismiss;
          const lastPayload = alertEl._agLsLastPayload;
          dismissLsHealthAlertBanner(docObj);
          if (typeof onDismissFn === 'function') {
            try { onDismissFn(lastPayload); } catch { }
          }
        });
        restartBtn.addEventListener('click', async (ev) => {
          ev?.stopPropagation?.();
          if (restartBtn.disabled || alertEl._agLsRestartBusy) return;
          const handler = alertEl._agLsOnRestart;
          if (typeof handler !== 'function') return;
          alertEl._agLsRestartBusy = true;
          restartBtn.disabled = true;
          restartBtn.setAttribute('aria-busy', 'true');
          restartBtn.textContent = alertEl._agLsRestartingLabel || 'Restarting...';
          try {
            const res = await handler();
            if (res && res.ok !== false && res.lsReady !== false) {
              dismissLsHealthAlertBanner(docObj);
              if (alertEl._agLsRestartOkText) {
                showFeedbackToast(alertEl._agLsRestartOkText, { tone: 'ok', document: docObj, durationMs: 5000 });
              }
            } else {
              const rawReason = res?.error || (res?.lsReady === false ? 'ls_not_ready' : '');
              const reason = rawReason ? ` (${String(rawReason).slice(0, 80)})` : '';
              if (alertEl._agLsRestartFailText) {
                showFeedbackToast(`${alertEl._agLsRestartFailText}${reason}`, { tone: 'err', document: docObj, durationMs: 7000 });
              }
            }
          } catch (err) {
            const reason = err?.message ? ` (${String(err.message).slice(0, 80)})` : '';
            if (alertEl._agLsRestartFailText) {
              showFeedbackToast(`${alertEl._agLsRestartFailText}${reason}`, { tone: 'err', document: docObj, durationMs: 7000 });
            }
          } finally {
            alertEl._agLsRestartBusy = false;
            restartBtn.disabled = false;
            restartBtn.removeAttribute('aria-busy');
            restartBtn.textContent = alertEl._agLsRestartLabel || 'Hot Restart Server';
          }
        });
      }

      const titleNode = alertEl.querySelector?.('.ag-ls-alert-title');
      const descNode = alertEl.querySelector?.('.ag-ls-alert-desc');
      const restartBtn = alertEl.querySelector?.('[data-testid="ag-ls-health-restart-btn"]');
      const dismissBtn = alertEl.querySelector?.('[data-testid="ag-ls-health-dismiss-btn"]');
      if (titleNode) titleNode.textContent = titleText;
      if (descNode) descNode.textContent = descText;
      if (restartBtn && !alertEl._agLsRestartBusy) restartBtn.textContent = restartLabel;
      if (dismissBtn) dismissBtn.textContent = dismissLabel;

      alertEl._agLsOnRestart = typeof opts.onRestart === 'function' ? opts.onRestart : null;
      alertEl._agLsOnDismiss = typeof opts.onDismiss === 'function' ? opts.onDismiss : null;
      alertEl._agLsLastPayload = payload;
      alertEl._agLsRestartLabel = restartLabel;
      alertEl._agLsRestartingLabel = restartingLabel;
      alertEl._agLsRestartOkText = String(copy.restartOk || 'Language server restarted. Retry sending or start a new chat.');
      alertEl._agLsRestartFailText = String(copy.restartFail || 'Failed to hot-restart language server. Retry or restart the app manually.');
      if (alertEl.hidden) {
        alertEl._agLsPrevFocus = docObj.activeElement || null;
      }

      syncTopAlertStackTheme(docObj);
      alertEl.setAttribute('data-kind', alertKind);
      alertEl.hidden = false;
      syncTopAlertStackVisibility(docObj);
      const winObj = docObj.defaultView || (typeof window !== 'undefined' ? window : null);
      if (typeof winObj?.requestAnimationFrame === 'function') {
        winObj.requestAnimationFrame(() => {
          if (!alertEl.hidden) alertEl.classList?.add?.('is-visible');
        });
      } else {
        alertEl.classList?.add?.('is-visible');
      }
      try {
        if (typeof docObj.ariaNotify === 'function') {
          docObj.ariaNotify(`${titleText}. ${descText} Actions available.`, { priority: 'high' });
        }
      } catch { }
      return alertEl;
    } catch {
      return null;
    }
    // @ag-ide-exclude-end:ls-health-watchdog-ui
    return null;
  }

  function showSessionErrorAlertBanner(payload = {}, opts = {}) {
    // @ag-ide-exclude-start:session-error-recovery-ui
    try {
      const docObj = opts.document || (typeof document !== 'undefined' ? document : null);
      if (!docObj || typeof docObj.createElement !== 'function') return null;
      if (payload && payload.cleared === true) {
        dismissSessionErrorAlertBanner({ document: docObj, invokeCallback: false });
        return null;
      }
      ensureUiFeedbackStyles(docObj);
      const stackEl = ensureTopAlertStack(docObj);
      const copy = (opts.copy && typeof opts.copy === 'object') ? opts.copy : {};
      const errorKind = String(payload.errorKind || 'unknown');
      const titleText = String(payload.title || copy.title || 'Request interrupted');
      const descText = String(payload.detail || copy.desc || 'The current request stopped unexpectedly.');
      const retryLabel = String(copy.btnRetryNow || 'Retry Now');
      const cancelLabel = String(copy.btnCancelRetry || 'Cancel');
      const focusLabel = String(copy.btnFocusSession || 'Open Chat');
      const dismissLabel = String(copy.btnDismiss || 'Dismiss');
      const isRetryingCountdown = Number(payload.retryCountdownSec || 0) > 0;
      const tone = isRetryingCountdown ? 'warn' : 'err';

      let alertEl = typeof docObj.getElementById === 'function' ? docObj.getElementById(SESSION_ERROR_ALERT_ID) : null;
      if (!alertEl) {
        alertEl = docObj.createElement('div');
        alertEl.id = SESSION_ERROR_ALERT_ID;
        alertEl.hidden = true;
        alertEl.setAttribute('role', 'alert');
        alertEl.setAttribute('aria-live', 'assertive');
        alertEl.setAttribute('aria-atomic', 'true');
        alertEl.setAttribute('data-testid', 'ag-session-error-alert');
        alertEl.setAttribute('data-alert-priority', '50');
        alertEl.setAttribute('data-ag-no-drag-surface', 'true');
        applyPluginOverlayOwnershipAttrs(alertEl);

        const bodyEl = docObj.createElement('div');
        bodyEl.className = 'ag-se-alert-body';
        const titleEl = docObj.createElement('div');
        titleEl.className = 'ag-se-alert-title';
        const descEl = docObj.createElement('div');
        descEl.className = 'ag-se-alert-desc';
        bodyEl.appendChild(titleEl);
        bodyEl.appendChild(descEl);

        const actionsEl = docObj.createElement('div');
        actionsEl.className = 'ag-se-alert-actions';

        const retryBtn = docObj.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'ag-se-alert-btn ag-se-alert-btn-primary';
        retryBtn.setAttribute('data-testid', 'ag-session-error-retry-btn');

        const cancelBtn = docObj.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'ag-se-alert-btn';
        cancelBtn.setAttribute('data-testid', 'ag-session-error-cancel-btn');

        const focusBtn = docObj.createElement('button');
        focusBtn.type = 'button';
        focusBtn.className = 'ag-se-alert-btn ag-se-alert-btn-primary';
        focusBtn.setAttribute('data-testid', 'ag-session-error-focus-btn');

        const dismissBtn = docObj.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'ag-se-alert-btn';
        dismissBtn.setAttribute('data-testid', 'ag-session-error-dismiss-btn');

        actionsEl.appendChild(retryBtn);
        actionsEl.appendChild(cancelBtn);
        actionsEl.appendChild(focusBtn);
        actionsEl.appendChild(dismissBtn);

        alertEl.appendChild(bodyEl);
        alertEl.appendChild(actionsEl);
        (stackEl || docObj.body || docObj.documentElement)?.appendChild?.(alertEl);

        retryBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          if (retryBtn.disabled) return;
          const fn = alertEl._agSeOnRetryNow;
          if (typeof fn === 'function') {
            try { fn(); } catch { }
          }
        });
        cancelBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          const fn = alertEl._agSeOnCancelRetry;
          if (typeof fn === 'function') {
            try { fn(); } catch { }
          }
        });
        focusBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          const fn = alertEl._agSeOnFocusSession;
          if (typeof fn === 'function') {
            try { fn(); } catch { }
          }
        });
        dismissBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          dismissSessionErrorAlertBanner(docObj);
        });
      }

      const titleNode = alertEl.querySelector?.('.ag-se-alert-title');
      const descNode = alertEl.querySelector?.('.ag-se-alert-desc');
      const retryBtn = alertEl.querySelector?.('[data-testid="ag-session-error-retry-btn"]');
      const cancelBtn = alertEl.querySelector?.('[data-testid="ag-session-error-cancel-btn"]');
      const focusBtn = alertEl.querySelector?.('[data-testid="ag-session-error-focus-btn"]');
      const dismissBtn = alertEl.querySelector?.('[data-testid="ag-session-error-dismiss-btn"]');

      const wasVisible = !alertEl.hidden;
      const prevCascadeId = String(alertEl.getAttribute?.('data-cascade-id') || '');
      const prevTone = String(alertEl.getAttribute?.('data-tone') || '');
      const prevErrorKind = String(alertEl.getAttribute?.('data-kind') || '');
      const prevAttempt = String(alertEl.getAttribute?.('data-retry-attempt') || '');
      const prevIsBg = String(alertEl.getAttribute?.('data-bg') || '');
      const nextCascadeId = String(payload.cascadeId || '');
      const nextAttempt = String(Math.max(0, Number(payload.retryAttempt || 0)));
      const nextIsBg = payload.isBackground === true ? '1' : '0';
      const isCountdownTickUpdate = Boolean(
        wasVisible
        && isRetryingCountdown
        && prevTone === 'warn'
        && prevCascadeId === nextCascadeId
        && prevErrorKind === errorKind
        && prevAttempt === nextAttempt
        && prevIsBg === nextIsBg
      );
      if (isCountdownTickUpdate) {
        alertEl.setAttribute('aria-live', 'off');
        alertEl.setAttribute('role', 'region');
      } else {
        alertEl.setAttribute('role', 'alert');
        alertEl.setAttribute('aria-live', 'assertive');
      }

      if (titleNode) titleNode.textContent = titleText;
      if (descNode) descNode.textContent = descText;

      alertEl._agSeOnRetryNow = typeof opts.onRetryNow === 'function' ? opts.onRetryNow : null;
      alertEl._agSeOnCancelRetry = typeof opts.onCancelRetry === 'function' ? opts.onCancelRetry : null;
      alertEl._agSeOnFocusSession = typeof opts.onFocusSession === 'function' ? opts.onFocusSession : null;
      alertEl._agSeOnDismiss = typeof opts.onDismiss === 'function' ? opts.onDismiss : null;

      if (retryBtn) {
        const showRetry = Boolean(payload.canRetry !== false && !payload.isBackground && alertEl._agSeOnRetryNow);
        retryBtn.textContent = retryLabel;
        retryBtn.hidden = !showRetry;
      }
      if (cancelBtn) {
        const showCancel = Boolean(isRetryingCountdown && alertEl._agSeOnCancelRetry);
        cancelBtn.textContent = cancelLabel;
        cancelBtn.hidden = !showCancel;
      }
      if (focusBtn) {
        const showFocus = Boolean(payload.isBackground === true && alertEl._agSeOnFocusSession);
        focusBtn.textContent = focusLabel;
        focusBtn.hidden = !showFocus;
      }
      if (dismissBtn) {
        dismissBtn.textContent = dismissLabel;
      }

      if (alertEl.hidden) {
        alertEl._agSePrevFocus = docObj.activeElement || null;
      }

      syncTopAlertStackTheme(docObj);
      alertEl.setAttribute('data-kind', errorKind);
      alertEl.setAttribute('data-tone', tone);
      alertEl.setAttribute('data-retry-attempt', nextAttempt);
      alertEl.setAttribute('data-bg', nextIsBg);
      if (nextCascadeId) alertEl.setAttribute('data-cascade-id', nextCascadeId);
      else alertEl.removeAttribute?.('data-cascade-id');
      alertEl.hidden = false;
      syncTopAlertStackVisibility(docObj);
      const winObj = docObj.defaultView || (typeof window !== 'undefined' ? window : null);
      if (typeof winObj?.requestAnimationFrame === 'function') {
        winObj.requestAnimationFrame(() => {
          if (!alertEl.hidden) alertEl.classList?.add?.('is-visible');
        });
      } else {
        alertEl.classList?.add?.('is-visible');
      }
      return alertEl;
    } catch {
      return null;
    }
    // @ag-ide-exclude-end:session-error-recovery-ui
    return null;
  }

  async function runWithFeedback(button, asyncFn, opts = {}) {
    if (typeof asyncFn !== 'function') return { ok: false, error: 'missing_async_fn' };
    if (button && (button.dataset?.agFbBusy === '1' || button.getAttribute?.('data-ag-fb-loading') === 'true')) {
      return { ok: false, busy: true };
    }
    const prevDisabled = button ? Boolean(button.disabled) : false;
    const prevText = button ? String(button.textContent || '') : '';
    const hasCustomLoadingText = typeof opts.loadingText === 'string' && opts.loadingText.length > 0;
    const preserveChildren = opts.preserveChildren === true || (button && button.children && button.children.length > 0 && !hasCustomLoadingText);
    const toastFn = typeof opts.showToast === 'function'
      ? opts.showToast
      : (msg, tone) => showFeedbackToast(msg, {
        tone,
        ...(Number(opts.toastDurationMs) > 0 ? { durationMs: Number(opts.toastDurationMs) } : {}),
        root: opts.toastRoot || button
      });

    if (button) {
      try {
        if (button.dataset) button.dataset.agFbBusy = '1';
        button.disabled = true;
        button.setAttribute?.('aria-busy', 'true');
        button.setAttribute?.('data-ag-fb-loading', 'true');
        button.classList?.add?.('ag-fb-loading');
        if (
          button.querySelector?.('.is-spinning, svg')
          || button.classList?.contains?.('ag-refresh-btn')
          || button.classList?.contains?.('is-spin-once')
          || (typeof button.matches === 'function' && button.matches(AG_REFRESH_SPIN_SELECTOR))
        ) {
          button.setAttribute?.('data-ag-fb-has-spinner', 'true');
        }
        if (hasCustomLoadingText && !preserveChildren) {
          button.textContent = opts.loadingText;
        }
      } catch { }
    }

    try {
      const res = await asyncFn();
      const fbT = (key, fb) => (typeof t === 'function' ? t(key) : fb);
      const fbTrBackend = (msg) => (typeof translateBackendText === 'function' ? translateBackendText(msg) : String(msg || ''));
      if (res && res.ok === false) {
        const rawReason = String(res.error || res.message || '').trim();
        const reason = rawReason ? fbTrBackend(rawReason) : fbT('common.actionIncomplete', 'Action not completed');
        const sep = (opts.errorPrefix && /[\u4e00-\u9fff]/.test(opts.errorPrefix)) ? '：' : ': ';
        const errMsg = opts.errorPrefix ? `${opts.errorPrefix}${sep}${reason}` : reason;
        if (!opts.silent) toastFn(errMsg, 'err');
        if (typeof opts.onError === 'function') {
          try { opts.onError(res); } catch { }
        }
        return res;
      }
      if (!opts.silent) {
        let msg = '';
        if (typeof opts.successText === 'function') {
          msg = String(opts.successText(res) || '').trim();
        } else if (res && res.unchanged && opts.unchangedText) {
          msg = String(opts.unchangedText);
        } else if (typeof opts.successText === 'string' && opts.successText) {
          msg = opts.successText;
        } else if (res && typeof res.message === 'string' && res.message.trim()) {
          msg = fbTrBackend(res.message.trim());
        } else {
          msg = fbT('common.done', 'Done');
        }
        if (msg) toastFn(msg, 'ok');
      }
      if (typeof opts.onSuccess === 'function') {
        try { opts.onSuccess(res); } catch { }
      }
      return res === undefined ? { ok: true } : res;
    } catch (err) {
      const rawReason = String(err?.message || err || '').trim();
      const reason = rawReason ? fbTrBackend(rawReason) : fbT('common.unknownError', 'Unknown error');
      const sep = (opts.errorPrefix && /[\u4e00-\u9fff]/.test(opts.errorPrefix)) ? '：' : ': ';
      const errMsg = opts.errorPrefix ? `${opts.errorPrefix}${sep}${reason}` : reason;
      if (!opts.silent) toastFn(errMsg, 'err');
      if (typeof opts.onError === 'function') {
        try { opts.onError(err); } catch { }
      }
      return { ok: false, error: reason };
    } finally {
      if (button) {
        try {
          if (button.dataset) delete button.dataset.agFbBusy;
          button.disabled = opts.keepDisabledOnFinish === true ? true : prevDisabled;
          button.removeAttribute?.('aria-busy');
          button.removeAttribute?.('data-ag-fb-loading');
          button.removeAttribute?.('data-ag-fb-has-spinner');
          button.classList?.remove?.('ag-fb-loading');
          if (hasCustomLoadingText && !preserveChildren) {
            button.textContent = prevText;
          }
        } catch { }
      }
    }
  }

  return {
    AG_UI_FEEDBACK_STYLE_ID,
    AG_UI_FEEDBACK_CSS,
    ensureUiFeedbackStyles,
    syncUiFeedbackVisibilityState,
    showFeedbackToast,
    dismissFeedbackToast,
    showLsHealthAlertBanner,
    dismissLsHealthAlertBanner,
    showSessionErrorAlertBanner,
    dismissSessionErrorAlertBanner,
    getTopAlertStackState,
    runWithFeedback,
    computeRangeSliderPercent,
    syncRangeSliderPercent,
    enhanceRangeSliders
  };
})();

function isUiFeedbackReducedMotion(winObj) {
  try {
    const w = winObj !== undefined ? winObj : (typeof window !== 'undefined' ? window : null);
    if (w && typeof w.matchMedia === 'function') {
      return Boolean(w.matchMedia('(prefers-reduced-motion: reduce)')?.matches);
    }
    if (typeof matchMedia === 'function') {
      return Boolean(matchMedia('(prefers-reduced-motion: reduce)')?.matches);
    }
  } catch { }
  return false;
}

function clearAgRefreshDoneState(button) {
  if (!button) return;
  if (button.__agRefreshDoneTimer) {
    try { clearTimeout(button.__agRefreshDoneTimer); } catch { }
    button.__agRefreshDoneTimer = null;
  }
  try { button.classList?.remove?.('is-ag-refresh-done'); } catch { }
  try { button.removeAttribute?.('data-ag-refresh-done'); } catch { }
}

function hasAgRefreshErrorState(button) {
  if (!button) return false;
  return Boolean(
    button.getAttribute?.('data-refresh-error') === 'true'
    || button.dataset?.refreshError === 'true'
  );
}

function agFlashRefreshSuccessCheck(button, opts = {}) {
  if (!button || isOverviewModeToggleExcludedNode(button)) return Promise.resolve(false);
  const ownerDoc = button.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const ownerWin = ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
  if (hasAgRefreshErrorState(button) || isUiFeedbackReducedMotion(ownerWin) || isUiFeedbackHiddenOrMinimized(ownerDoc)) {
    clearAgRefreshDoneState(button);
    return Promise.resolve(false);
  }
  clearAgRefreshDoneState(button);
  const durationMs = Number.isFinite(Number(opts?.durationMs))
    ? Math.max(120, Math.min(1200, Math.round(Number(opts.durationMs))))
    : 400;
  try { button.classList?.add?.('is-ag-refresh-done'); } catch { }
  try { button.setAttribute?.('data-ag-refresh-done', 'true'); } catch { }
  return new Promise((resolve) => {
    button.__agRefreshDoneTimer = setTimeout(() => {
      button.__agRefreshDoneTimer = null;
      clearAgRefreshDoneState(button);
      resolve(true);
    }, durationMs);
  });
}

function agSpinRefreshIcon(button, pending, opts = {}) {
  if (!button || isOverviewModeToggleExcludedNode(button)) return Promise.resolve();
  if (button.__agSpinActive) {
    if (typeof button.__agSpinAttach === 'function') {
      button.__agSpinAttach(pending, opts);
    }
    return button.__agSpinActive;
  }
  const svg = button.querySelector?.('svg');
  const ownerDoc = button.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const ownerWin = ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
  const isDocHidden = () => isUiFeedbackHiddenOrMinimized(ownerDoc);
  const reduce = isUiFeedbackReducedMotion(ownerWin);
  const firstTurnMs = Number.isFinite(Number(opts?.firstTurnMs))
    ? Math.max(450, Math.min(600, Math.round(Number(opts.firstTurnMs))))
    : 540;
  const nextTurnMs = Number.isFinite(Number(opts?.nextTurnMs))
    ? Math.max(450, Math.round(Number(opts.nextTurnMs)))
    : 640;
  const firstEasing = typeof opts?.easing === 'string' && opts.easing.trim()
    ? opts.easing.trim()
    : 'cubic-bezier(0.22, 1, 0.36, 1)';

  let showDoneCheck = opts?.showDoneCheck !== false;
  let doneDurationMs = opts?.doneDurationMs;
  const busyFns = [];
  let pendingPromises = 0;
  let failed = false;

  const attachPending = (nextPending, nextOpts = {}) => {
    if (nextOpts && nextOpts.showDoneCheck === false) showDoneCheck = false;
    if (nextOpts && Number.isFinite(Number(nextOpts.doneDurationMs))) {
      doneDurationMs = Number(nextOpts.doneDurationMs);
    }
    if (!nextPending) return;
    if (typeof nextPending === 'function') {
      busyFns.push(nextPending);
      return;
    }
    pendingPromises += 1;
    Promise.resolve(nextPending).then((res) => {
      if (res && res.ok === false) failed = true;
      pendingPromises = Math.max(0, pendingPromises - 1);
    }, () => {
      failed = true;
      pendingPromises = Math.max(0, pendingPromises - 1);
    });
  };

  attachPending(pending, opts);

  const isBusy = () => {
    if (pendingPromises > 0) return true;
    for (let i = 0; i < busyFns.length; i += 1) {
      try {
        if (busyFns[i]()) return true;
      } catch { }
    }
    return false;
  };

  clearAgRefreshDoneState(button);

  const cancelCssSpins = () => {
    try {
      for (const anim of button.getAnimations?.({ subtree: true }) || []) {
        if (typeof CSSAnimation !== 'undefined' && anim instanceof CSSAnimation && /spin|rotat/i.test(anim.animationName || '')) anim.cancel();
      }
    } catch { }
  };

  const skipMotion = reduce || isDocHidden();
  if (!skipMotion) {
    try { button.classList?.add?.('is-spin-once'); } catch { }
  }

  const promise = new Promise((resolve) => {
    let finished = false;
    let guard = null;
    let fallbackTimer = null;
    let currentAnim = null;
    const onVisibilityChange = () => {
      if (finished || !currentAnim) return;
      try {
        if (isDocHidden()) currentAnim.pause?.();
        else currentAnim.play?.();
      } catch { }
    };
    const finish = (cancelled = false) => {
      if (finished) return;
      finished = true;
      if (guard) clearInterval(guard);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (ownerDoc && typeof ownerDoc.removeEventListener === 'function') {
        try { ownerDoc.removeEventListener('visibilitychange', onVisibilityChange); } catch { }
      }
      if (ownerWin && typeof ownerWin.removeEventListener === 'function') {
        for (const evtName of ['focus', 'resize', 'blur']) {
          try { ownerWin.removeEventListener(evtName, onVisibilityChange); } catch { }
        }
      }
      currentAnim = null;
      try { button.classList?.remove?.('is-spin-once'); } catch { }
      try {
        if (svg?.style && svg.style.willChange) svg.style.willChange = '';
      } catch { }
      button.__agSpinActive = null;
      button.__agSpinAttach = null;
      const shouldShowDone = !cancelled
        && !skipMotion
        && !failed
        && !hasAgRefreshErrorState(button)
        && showDoneCheck
        && !isUiFeedbackReducedMotion(ownerWin)
        && !isDocHidden();
      if (shouldShowDone) {
        void agFlashRefreshSuccessCheck(button, doneDurationMs !== undefined ? { durationMs: doneDurationMs } : {});
      }
      resolve();
    };

    if (skipMotion) {
      const waitQuiet = () => {
        if (isBusy()) {
          fallbackTimer = setTimeout(waitQuiet, 40);
        } else {
          finish(false);
        }
      };
      if (isBusy()) fallbackTimer = setTimeout(waitQuiet, 0);
      else finish(false);
      return;
    }

    if (!svg || typeof svg.animate !== 'function') {
      const startedAt = Date.now();
      const waitFallback = () => {
        const remain = firstTurnMs - (Date.now() - startedAt);
        if (remain > 0) {
          fallbackTimer = setTimeout(waitFallback, remain);
          return;
        }
        if (isBusy()) {
          fallbackTimer = setTimeout(waitFallback, 120);
          return;
        }
        finish(false);
      };
      fallbackTimer = setTimeout(waitFallback, firstTurnMs);
      return;
    }

    if (ownerDoc && typeof ownerDoc.addEventListener === 'function') {
      try {
        ownerDoc.addEventListener('visibilitychange', onVisibilityChange, { passive: true });
      } catch {
        ownerDoc.addEventListener('visibilitychange', onVisibilityChange);
      }
    }
    if (ownerWin && typeof ownerWin.addEventListener === 'function') {
      for (const evtName of ['focus', 'resize', 'blur']) {
        try {
          ownerWin.addEventListener(evtName, onVisibilityChange, { passive: true });
        } catch {
          ownerWin.addEventListener(evtName, onVisibilityChange);
        }
      }
    }
    guard = setInterval(cancelCssSpins, 90);
    let turns = 0;
    const turn = () => {
      cancelCssSpins();
      const anim = svg.animate(
        [{ transform: 'translate3d(0, 0, 0) rotate(0deg)' }, { transform: 'translate3d(0, 0, 0) rotate(360deg)' }],
        {
          duration: turns ? nextTurnMs : firstTurnMs,
          easing: turns ? (isBusy() ? 'linear' : firstEasing) : firstEasing
        }
      );
      currentAnim = anim;
      if (isDocHidden()) {
        try { anim.pause?.(); } catch { }
      }
      turns += 1;
      anim.onfinish = () => (isBusy() && turns < 40 && svg.isConnected !== false ? turn() : finish(false));
      anim.oncancel = () => finish(true);
    };
    turn();
  });
  button.__agSpinActive = promise;
  button.__agSpinAttach = attachPending;
  return promise;
}

function isAgRefreshButtonBusy(btn) {
  if (!btn || !btn.isConnected) return false;
  return Boolean(btn.classList?.contains?.('is-spinning')
    || btn.querySelector?.('.is-spinning')
    || btn.getAttribute?.('aria-busy') === 'true'
    || btn.getAttribute?.('data-ag-fb-loading') === 'true'
    || /^(loading|refreshing|busy)$/i.test(btn.dataset?.refreshState || ''));
}

function isOverviewModeToggleExcludedNode(node) {
  if (!node || node.nodeType !== 1) return false;
  if (node.id === 'ag-overview-mode-toggle-btn') return true;
  if (node.getAttribute?.('data-ag-overview-mode-toggle') === 'true') return true;
  if (typeof node.closest === 'function' && node.closest('#ag-overview-mode-toggle-btn, [data-ag-overview-mode-toggle="true"]')) return true;
  return false;
}

function installRefreshSpinDelegate(doc) {
  if (!doc || typeof doc.addEventListener !== 'function' || doc.__agRefreshSpinDelegate) return false;
  doc.__agRefreshSpinDelegate = true;
  doc.addEventListener('click', (event) => {
    try {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
      if (path.some((node) => isOverviewModeToggleExcludedNode(node))) return;
      const btn = path.find((node) => node && node.nodeType === 1 && typeof node.matches === 'function' && node.matches(AG_REFRESH_SPIN_SELECTOR));
      if (!btn || btn.disabled) return;
      void agSpinRefreshIcon(btn, () => isAgRefreshButtonBusy(btn));
    } catch { }
  }, true);
  return true;
}

const AG_MAGNETIC_SEG_CONTAINER_SELECTOR = [
  '.om-st-tablist',
  '[data-om-ph-subtabs="true"]',
  '[data-om-ph-source-seg="true"]',
  '.ag-ph-seg',
  '.ag-ph-plan-mode',
  '.ag-ci-seg',
  '.ag-ci-top-tabs',
  '.om-hm-ranges',
  '.ag-hm-seg',
  '.om-v-subbar-pills',
  '.ub .seg',
  '.ag-ns-seg',
  '.ag-ns-flat-tabs',
  '[data-ag-hs-nav-group-list="true"]',
  '[data-ag-hs-nav-group-section="true"]',
  '.ctx-segmented',
  '.ctx-seg-wrap',
  '.ag-dbg-pv-group',
  '.ctx-ext-provider-tabs',
  '.fsp-vseg',
  '.fsp-tabs',
  '.ag-spd-seg',
  '.ag-msc-h2h-seg',
  '.ag-msc-race-ttft-seg',
  '.rt-seg',
  '.ag-plan-prefs-seg',
  '.om-ctx-seg-group'
].join(',');

const AG_MAGNETIC_CUSTOM_ACTIVE_CONTAINERS = '.ag-ns-seg, .ag-ns-flat-tabs, [data-ag-hs-nav-group-list="true"], [data-ag-hs-nav-group-section="true"], .fsp-vseg, .ag-spd-seg';
const AG_MAGNETIC_CUSTOM_ACTIVE_CHILD_SEL = '.ub-seg-thumb, .ag-ns-glass-pill, .ag-ns-seg-indicator, .fsp-vseg-ind, .ag-spd-seg-indicator';

const __agMagneticGliderMap = typeof WeakMap === 'function' ? new WeakMap() : null;

function isAgSegButtonActive(btn) {
  if (!btn) return false;
  if (btn.getAttribute?.('aria-pressed') === 'true') return true;
  if (btn.getAttribute?.('aria-selected') === 'true') return true;
  if (btn.getAttribute?.('aria-checked') === 'true') return true;
  if (btn.getAttribute?.('data-active') === 'true') return true;
  if (btn.classList?.contains?.('is-active')) return true;
  if (btn.classList?.contains?.('active')) return true;
  if (btn.classList?.contains?.('fsp-on')) return true;
  return false;
}

const AG_GENERIC_SEG_BUTTON_SELECTOR = 'button, [role="tab"], [role="radio"]';

function resolveDefaultSegButtonSelector(containerEl) {
  if (containerEl && containerEl.classList?.contains?.('om-st-tablist')) {
    return '.om-st-tab[data-om-tab], .om-st-tab[data-om-view]';
  }
  return AG_GENERIC_SEG_BUTTON_SELECTOR;
}

function isOwnedOmSessionTabNode(containerEl, node) {
  if (!containerEl || !containerEl.classList?.contains?.('om-st-tablist')) return true;
  if (!node || node.nodeType !== 1) return false;
  if (!node.classList?.contains?.('om-st-tab')) return false;
  return Boolean(
    typeof node.hasAttribute === 'function'
      ? (node.hasAttribute('data-om-tab') || node.hasAttribute('data-om-view'))
      : (node.getAttribute?.('data-om-tab') || node.getAttribute?.('data-om-view'))
  );
}

function attachMagneticSegmentedGlider(containerEl, btnSelector = 'button', opts = {}) {
  if (!containerEl || containerEl.nodeType !== 1) return null;
  const normalizedArgSel = typeof btnSelector === 'string' && btnSelector.trim() ? btnSelector.trim() : '';
  const defaultSel = resolveDefaultSegButtonSelector(containerEl);
  const requestedSel = (!normalizedArgSel || normalizedArgSel === 'button' || normalizedArgSel === AG_GENERIC_SEG_BUTTON_SELECTOR)
    && containerEl.classList?.contains?.('om-st-tablist')
    ? defaultSel
    : (normalizedArgSel || defaultSel);
  const existing = (__agMagneticGliderMap && __agMagneticGliderMap.get(containerEl)) || containerEl.__agMagneticGlider || null;
  if (existing) {
    if (
      requestedSel
      && requestedSel !== 'button'
      && requestedSel !== AG_GENERIC_SEG_BUTTON_SELECTOR
      && typeof existing.setButtonSelector === 'function'
    ) {
      existing.setButtonSelector(requestedSel);
    }
    existing.sync(opts);
    return existing;
  }
  const ownerDoc = containerEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!ownerDoc || typeof ownerDoc.createElement !== 'function') return null;

  let effBtnSel = requestedSel;
  const hasCustomActive = opts.activePill === false
    || Boolean(containerEl.matches?.(AG_MAGNETIC_CUSTOM_ACTIVE_CONTAINERS))
    || Boolean(containerEl.querySelector?.(AG_MAGNETIC_CUSTOM_ACTIVE_CHILD_SEL));
  const useActivePill = !hasCustomActive;

  containerEl.setAttribute?.('data-ag-magnetic-seg', 'true');
  if (useActivePill) {
    containerEl.setAttribute?.('data-ag-magnetic-active', 'true');
  }

  let hoverPill = containerEl.querySelector?.('.ag-seg-hover-pill') || null;
  if (!hoverPill) {
    hoverPill = ownerDoc.createElement('span');
    hoverPill.className = 'ag-seg-hover-pill';
    hoverPill.setAttribute('aria-hidden', 'true');
    hoverPill.setAttribute('data-hover-active', 'false');
    hoverPill.style.width = '0px';
    hoverPill.style.height = '0px';
    hoverPill.style.transform = 'translate3d(0px, 0px, 0px)';
    hoverPill.style.opacity = '0';
    const firstNode = containerEl.children?.[0] || containerEl.firstChild || null;
    if (opts.prependPill && firstNode && typeof containerEl.insertBefore === 'function') {
      containerEl.insertBefore(hoverPill, firstNode);
    } else {
      containerEl.appendChild(hoverPill);
    }
  }

  let activePill = null;
  if (useActivePill) {
    activePill = containerEl.querySelector?.('.ag-seg-active-pill') || null;
    if (!activePill) {
      activePill = ownerDoc.createElement('span');
      activePill.className = 'ag-seg-active-pill';
      activePill.setAttribute('aria-hidden', 'true');
      activePill.style.width = '0px';
      activePill.style.height = '0px';
      activePill.style.transform = 'translate3d(0px, 0px, 0px)';
      activePill.style.opacity = '0';
      containerEl.appendChild(activePill);
    }
  }

  let lastActiveW = -1;
  let lastActiveH = -1;
  let lastActiveRadius = '';
  let lastHoverW = -1;
  let lastHoverH = -1;
  let lastHoverRadius = '';
  let deferredRafId = null;
  let deferredRetryCount = 0;
  let immediateRestoreRaf1 = null;
  let immediateRestoreRaf2 = null;
  let destroyed = false;
  const rafWin = ownerDoc.defaultView || (typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null));
  const scheduleRaf = typeof rafWin?.requestAnimationFrame === 'function'
    ? (cb) => rafWin.requestAnimationFrame(cb)
    : null;
  const cancelRaf = typeof rafWin?.cancelAnimationFrame === 'function'
    ? (id) => rafWin.cancelAnimationFrame(id)
    : null;

  function readButtonRadius(btn) {
    if (!btn) return '';
    try {
      const winObj = ownerDoc.defaultView || (typeof window !== 'undefined' ? window : null);
      if (winObj && typeof winObj.getComputedStyle === 'function') {
        const br = winObj.getComputedStyle(btn)?.borderRadius || '';
        if (br && br !== '0px') return br;
      }
    } catch { }
    return '';
  }

  function collectButtons() {
    const raw = Array.from(containerEl.querySelectorAll?.(effBtnSel) || []);
    return raw.filter((b) => (
      b
      && b.nodeType === 1
      && !b.hidden
      && !isOverviewModeToggleExcludedNode(b)
      && !b.classList?.contains?.('ag-seg-hover-pill')
      && !b.classList?.contains?.('ag-seg-active-pill')
      && isOwnedOmSessionTabNode(containerEl, b)
      && (b.parentElement === containerEl || !b.closest?.('[data-ag-magnetic-seg="true"]') || b.closest?.('[data-ag-magnetic-seg="true"]') === containerEl)
    ));
  }

  function resolveButtonFromTarget(target) {
    let cur = target;
    while (cur && cur !== containerEl) {
      if (isOverviewModeToggleExcludedNode(cur)) return null;
      if (
        cur.nodeType === 1
        && !cur.classList?.contains?.('ag-seg-hover-pill')
        && !cur.classList?.contains?.('ag-seg-active-pill')
        && isOwnedOmSessionTabNode(containerEl, cur)
        && (typeof cur.matches === 'function' ? cur.matches(effBtnSel) : cur.tagName === 'BUTTON')
      ) {
        return cur;
      }
      cur = cur.parentElement || null;
    }
    return null;
  }

  function measureButtonOffset(btn, fallbackIdx) {
    if (!btn) return { x: 0, y: 0, w: 0, h: 0 };
    const w = Number(btn.offsetWidth) || 0;
    const h = Number(btn.offsetHeight) || 0;
    let x = typeof btn.offsetLeft === 'number' ? btn.offsetLeft : NaN;
    let y = Number(btn.offsetTop) || 0;
    let cur = btn.offsetParent || btn.parentElement || null;
    let depth = 0;
    while (cur && cur !== containerEl && containerEl.contains?.(cur) && depth < 4) {
      if (typeof cur.offsetLeft === 'number') {
        x = (Number.isFinite(x) ? x : 0) + cur.offsetLeft;
      }
      if (typeof cur.offsetTop === 'number') {
        y += cur.offsetTop;
      }
      cur = cur.offsetParent || cur.parentElement || null;
      depth += 1;
    }
    return {
      x: Number.isFinite(x) ? x : (fallbackIdx >= 0 ? fallbackIdx * 68 : 0),
      y,
      w,
      h
    };
  }

  function sync(syncOpts = {}) {
    if (!useActivePill || !activePill || destroyed) return;
    const buttons = collectButtons();
    let activeIdx = -1;
    let activeBtn = null;
    for (let i = 0; i < buttons.length; i++) {
      if (isAgSegButtonActive(buttons[i])) {
        activeIdx = i;
        activeBtn = buttons[i];
        break;
      }
    }
    const isConnected = containerEl.isConnected !== false;
    const geom = activeBtn ? measureButtonOffset(activeBtn, activeIdx) : { x: 0, y: 0, w: 0, h: 0 };
    const { x, y, w, h } = geom;
    const btnRadius = (activeBtn && w > 0 && h > 0) ? readButtonRadius(activeBtn) : '';

    if (!activeBtn) {
      containerEl.removeAttribute?.('data-glider-ready');
      activePill.setAttribute('data-active-index', '-1');
      activePill.style.opacity = '0';
      activePill.style.width = '0px';
      activePill.style.height = '0px';
      activePill.style.transform = 'translate3d(0px, 0px, 0px)';
      lastActiveW = 0;
      lastActiveH = 0;
      return;
    }
    activePill.setAttribute('data-active-index', String(activeIdx));
    if (isConnected && w > 0 && h > 0) {
      deferredRetryCount = 0;
      if (deferredRafId != null && cancelRaf) {
        try { cancelRaf(deferredRafId); } catch { }
        deferredRafId = null;
      }
      if (immediateRestoreRaf1 != null && cancelRaf) {
        try { cancelRaf(immediateRestoreRaf1); } catch { }
        immediateRestoreRaf1 = null;
      }
      if (immediateRestoreRaf2 != null && cancelRaf) {
        try { cancelRaf(immediateRestoreRaf2); } catch { }
        immediateRestoreRaf2 = null;
      }
      containerEl.setAttribute?.('data-glider-ready', 'true');
      if (w !== lastActiveW) {
        activePill.style.width = `${w}px`;
        lastActiveW = w;
      }
      if (h !== lastActiveH) {
        activePill.style.height = `${h}px`;
        lastActiveH = h;
      }
      if (btnRadius && btnRadius !== lastActiveRadius) {
        activePill.style.borderRadius = btnRadius;
        lastActiveRadius = btnRadius;
      }
      if (syncOpts && syncOpts.immediate) {
        if (immediateRestoreRaf1 != null && cancelRaf) { try { cancelRaf(immediateRestoreRaf1); } catch { } immediateRestoreRaf1 = null; }
        if (immediateRestoreRaf2 != null && cancelRaf) { try { cancelRaf(immediateRestoreRaf2); } catch { } immediateRestoreRaf2 = null; }
        activePill.style.transition = 'none';
        activePill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        activePill.style.opacity = '1';
        if (scheduleRaf) {
          immediateRestoreRaf1 = scheduleRaf(() => {
            immediateRestoreRaf1 = null;
            immediateRestoreRaf2 = scheduleRaf(() => {
              immediateRestoreRaf2 = null;
              if (!destroyed && activePill) activePill.style.transition = '';
            });
          });
        } else {
          queueMicrotask(() => {
            if (!destroyed && activePill) activePill.style.transition = '';
          });
        }
      } else {
        if (immediateRestoreRaf1 != null && cancelRaf) { try { cancelRaf(immediateRestoreRaf1); } catch { } immediateRestoreRaf1 = null; }
        if (immediateRestoreRaf2 != null && cancelRaf) { try { cancelRaf(immediateRestoreRaf2); } catch { } immediateRestoreRaf2 = null; }
        activePill.style.transition = '';
        activePill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        activePill.style.opacity = '1';
      }
    } else {
      containerEl.removeAttribute?.('data-glider-ready');
      activePill.style.opacity = '0';
      activePill.style.width = '0px';
      activePill.style.height = '0px';
      activePill.style.transform = 'translate3d(0px, 0px, 0px)';
      lastActiveW = 0;
      lastActiveH = 0;
      if (scheduleRaf && deferredRetryCount < 3 && deferredRafId == null) {
        deferredRetryCount += 1;
        deferredRafId = scheduleRaf(() => {
          deferredRafId = null;
          if (!destroyed) sync({ immediate: true });
        });
      }
    }
  }

  function handleHoverButton(btn) {
    if (!btn || btn.disabled || btn.getAttribute?.('aria-disabled') === 'true') {
      hideHover();
      return;
    }
    const buttons = collectButtons();
    const hoverIdx = buttons.indexOf(btn);
    if (hoverIdx < 0) {
      hideHover();
      return;
    }
    const { x, y, w, h } = measureButtonOffset(btn, hoverIdx);
    const btnRadius = (w > 0 && h > 0) ? readButtonRadius(btn) : '';

    hoverPill.setAttribute('data-hover-active', 'true');
    hoverPill.setAttribute('data-hover-index', String(hoverIdx));
    if (w > 0 && w !== lastHoverW) {
      hoverPill.style.width = `${w}px`;
      lastHoverW = w;
    }
    if (h > 0 && h !== lastHoverH) {
      hoverPill.style.height = `${h}px`;
      lastHoverH = h;
    }
    if (btnRadius && btnRadius !== lastHoverRadius) {
      hoverPill.style.borderRadius = btnRadius;
      lastHoverRadius = btnRadius;
    }
    hoverPill.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    hoverPill.style.opacity = '1';
  }

  function hideHover() {
    hoverPill.setAttribute('data-hover-active', 'false');
    hoverPill.style.opacity = '0';
    hoverPill.style.width = '0px';
    hoverPill.style.height = '0px';
    hoverPill.style.transform = 'translate3d(0px, 0px, 0px)';
    lastHoverW = 0;
    lastHoverH = 0;
  }

  const onOver = (ev) => {
    const btn = resolveButtonFromTarget(ev?.target);
    if (btn) handleHoverButton(btn);
    else if (hoverPill.getAttribute('data-hover-active') === 'true') hideHover();
  };
  const onLeave = () => {
    hideHover();
  };
  const onClick = () => {
    queueMicrotask(() => sync());
  };

  const usePointerEvents = supportsUiFeedbackPointerEvents(ownerDoc.defaultView || (typeof window !== 'undefined' ? window : null));
  const overEventName = usePointerEvents ? 'pointerover' : 'mouseover';
  const leaveEventName = usePointerEvents ? 'pointerleave' : 'mouseleave';

  containerEl.addEventListener?.(overEventName, onOver);
  containerEl.addEventListener?.(leaveEventName, onLeave);
  containerEl.addEventListener?.('click', onClick);

  let resizeObserver = null;
  const ResizeObserverCtor = rafWin?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
  if (useActivePill && typeof ResizeObserverCtor === 'function') {
    try {
      resizeObserver = new ResizeObserverCtor((entries) => {
        if (destroyed || isUiFeedbackHiddenOrMinimized(ownerDoc)) return;
        const entry = entries && entries[0];
        const cr = entry?.contentRect;
        const boxW = cr ? Number(cr.width) : Number(containerEl.offsetWidth || 0);
        const boxH = cr ? Number(cr.height) : Number(containerEl.offsetHeight || 0);
        if (boxW > 0 && boxH > 0) {
          const wasReady = Boolean(containerEl.hasAttribute?.('data-glider-ready'));
          sync({ immediate: !wasReady });
        }
      });
      resizeObserver.observe(containerEl);
    } catch {
      resizeObserver = null;
    }
  }

  const ctrl = {
    containerEl,
    hoverPill,
    activePill,
    sync,
    hoverButton: handleHoverButton,
    hideHover,
    resolveButton: resolveButtonFromTarget,
    setButtonSelector(nextSel) {
      if (typeof nextSel === 'string' && nextSel.trim()) {
        effBtnSel = nextSel.trim();
      }
    },
    destroy() {
      destroyed = true;
      if (deferredRafId != null && cancelRaf) {
        try { cancelRaf(deferredRafId); } catch { }
        deferredRafId = null;
      }
      if (immediateRestoreRaf1 != null && cancelRaf) {
        try { cancelRaf(immediateRestoreRaf1); } catch { }
        immediateRestoreRaf1 = null;
      }
      if (immediateRestoreRaf2 != null && cancelRaf) {
        try { cancelRaf(immediateRestoreRaf2); } catch { }
        immediateRestoreRaf2 = null;
      }
      if (resizeObserver) {
        try { resizeObserver.disconnect(); } catch { }
        resizeObserver = null;
      }
      containerEl.removeEventListener?.(overEventName, onOver);
      containerEl.removeEventListener?.(leaveEventName, onLeave);
      containerEl.removeEventListener?.('click', onClick);
      if (__agMagneticGliderMap) __agMagneticGliderMap.delete(containerEl);
      delete containerEl.__agMagneticGlider;
    }
  };
  if (__agMagneticGliderMap) __agMagneticGliderMap.set(containerEl, ctrl);
  else containerEl.__agMagneticGlider = ctrl;

  sync({ immediate: opts.immediate !== false });
  return ctrl;
}

function findSegmentedContainerFromEvent(event) {
  const path = typeof event?.composedPath === 'function' ? event.composedPath() : null;
  if (Array.isArray(path)) {
    if (path.some((node) => isOverviewModeToggleExcludedNode(node))) return null;
    for (const node of path) {
      if (node && node.nodeType === 1 && typeof node.matches === 'function' && node.matches(AG_MAGNETIC_SEG_CONTAINER_SELECTOR)) {
        return node;
      }
    }
  }
  let cur = event?.target || null;
  while (cur) {
    if (isOverviewModeToggleExcludedNode(cur)) return null;
    if (cur.nodeType === 1 && typeof cur.matches === 'function' && cur.matches(AG_MAGNETIC_SEG_CONTAINER_SELECTOR)) {
      return cur;
    }
    cur = cur.parentElement || null;
  }
  return null;
}

function installMagneticSegmentedGliderDelegate(rootOrDoc) {
  if (!rootOrDoc || typeof rootOrDoc.addEventListener !== 'function' || rootOrDoc.__agMagneticGliderDelegate) return false;
  rootOrDoc.__agMagneticGliderDelegate = true;
  const onOverDelegate = (event) => {
    try {
      const seg = findSegmentedContainerFromEvent(event);
      if (!seg) return;
      const ctrl = attachMagneticSegmentedGlider(seg, resolveDefaultSegButtonSelector(seg));
      if (ctrl) {
        const btn = typeof ctrl.resolveButton === 'function' ? ctrl.resolveButton(event?.target) : null;
        if (btn) ctrl.hoverButton(btn);
        else if (ctrl.hoverPill?.getAttribute?.('data-hover-active') === 'true') ctrl.hideHover();
      }
    } catch { }
  };
  const onClickDelegate = (event) => {
    try {
      const seg = findSegmentedContainerFromEvent(event);
      if (!seg) return;
      const ctrl = attachMagneticSegmentedGlider(seg, resolveDefaultSegButtonSelector(seg));
      if (ctrl) queueMicrotask(() => ctrl.sync({ immediate: false }));
    } catch { }
  };
  const ownerDoc = rootOrDoc.nodeType === 9
    ? rootOrDoc
    : (rootOrDoc.ownerDocument || (typeof document !== 'undefined' ? document : null));
  const winObj = ownerDoc?.defaultView || (typeof window !== 'undefined' ? window : null);
  const delegateOverEvent = supportsUiFeedbackPointerEvents(winObj) ? 'pointerover' : 'mouseover';
  rootOrDoc.addEventListener(delegateOverEvent, onOverDelegate, true);
  rootOrDoc.addEventListener('click', onClickDelegate, true);
  return true;
}

try {
  if (typeof globalThis !== 'undefined') {
    globalThis.__agSpinRefreshIcon = agSpinRefreshIcon;
    globalThis.__agFlashRefreshSuccessCheck = agFlashRefreshSuccessCheck;
    globalThis.__agInstallRefreshSpinDelegate = installRefreshSpinDelegate;
    globalThis.attachMagneticSegmentedGlider = attachMagneticSegmentedGlider;
    globalThis.__agAttachMagneticSegmentedGlider = attachMagneticSegmentedGlider;
    globalThis.__agInstallMagneticSegmentedGliderDelegate = installMagneticSegmentedGliderDelegate;
    globalThis.enhanceRangeSliders = enhanceRangeSliders;
    globalThis.__agEnhanceRangeSliders = enhanceRangeSliders;
    globalThis.computeRangeSliderPercent = computeRangeSliderPercent;
    globalThis.syncRangeSliderPercent = syncRangeSliderPercent;
  }
} catch { }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    AG_MINIMIZED_SCREEN_COORD_THRESHOLD,
    AG_UI_FEEDBACK_STYLE_ID,
    AG_UI_FEEDBACK_CSS,
    isUiFeedbackHiddenOrMinimized,
    ensureUiFeedbackStyles,
    syncUiFeedbackVisibilityState,
    showFeedbackToast,
    dismissFeedbackToast,
    showLsHealthAlertBanner,
    dismissLsHealthAlertBanner,
    showSessionErrorAlertBanner,
    dismissSessionErrorAlertBanner,
    getTopAlertStackState,
    runWithFeedback,
    computeRangeSliderPercent,
    syncRangeSliderPercent,
    enhanceRangeSliders,
    AG_REFRESH_SPIN_SELECTOR,
    agSpinRefreshIcon,
    agFlashRefreshSuccessCheck,
    installRefreshSpinDelegate,
    AG_MAGNETIC_SEG_CONTAINER_SELECTOR,
    attachMagneticSegmentedGlider,
    installMagneticSegmentedGliderDelegate
  };
}
