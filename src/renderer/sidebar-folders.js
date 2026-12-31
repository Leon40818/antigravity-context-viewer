(function (rootScope) {
  'use strict';

  const STYLE_ID = 'ag-sidebar-folders-styles';
  const SECTION_TESTID = 'ag-sidebar-folders-section';
  const FOLDER_ROW_ATTR = 'data-ag-folder-row';
  const CONV_ROW_ATTR = 'data-ag-folder-conv-row';
  const MENU_TESTID = 'ag-sidebar-folders-menu';
  const DIALOG_TESTID = 'ag-sidebar-folders-dialog';
  const GHOST_TESTID = 'ag-sidebar-folders-drag-ghost';
  const OWNED_ATTR = 'data-ag-ws-owned';
  const PLUGIN_I18N_ATTR = 'data-ag-plugin-i18n';
  const FILED_NATIVE_ATTR = 'data-ag-sf-filed';
  const LOCAL_MIRROR_PREFIX = 'ag_sidebar_folders_local_v2::';
  const OUTSIDE_OF_PROJECT_ID = 'outside-of-project';
  const DEFAULT_CLI_PROJECT_ID = 'default-cli-project';
  const UNASSIGNED_DEFAULT_CAP = 12;

  const DRAG_THRESHOLD_PX = 6;
  const HOVER_EXPAND_MS = 600;
  const EDGE_SCROLL_PX = 28;
  const CLICK_SUPPRESS_MS = 350;
  const IME_END_GUARD_MS = 50;
  const REFRESH_SPIN_CYCLE_MS = 560;

  const SIDEBAR_LIST_SELECTOR = '[data-testid="conversation-list-sidebar"]';
  const NATIVE_ROW_SELECTOR = '[data-testid="conversation-row-sidebar"]';
  const FILTER_BAR_SELECTOR = '[data-testid="ag-sidebar-status-filter-bar"]';
  const RECENT_SECTION_SELECTOR = '[data-testid="ag-sidebar-recent-section"]';
  const RECENT_STICKY_SELECTOR = '[data-testid="ag-sidebar-recent-sticky-bar"]';
  const RECENT_SCROLL_SELECTOR = '[data-testid="ag-sidebar-recent-scroll-slot"]';
  const STATUS_RESULTS_SELECTOR = '[data-testid="ag-sidebar-status-filter-results"]';

  const DRAG_EXCLUDE_SELECTOR = [
    'input',
    'textarea',
    'select',
    '[contenteditable="true"]',
    '[role="menu"]',
    '[data-ag-quick-pin="true"]',
    '[data-testid="conversation-kebab"]',
    '[data-testid="conversation-archive-button"]',
    '.ag-sf-icon-btn',
    '.ag-sf-conv-more',
    '.ag-sbm-row-checkbox',
    '[data-ag-batch-checkbox]'
  ].join(', ');

  const FOLDER_COLOR_TOKENS = Object.freeze([
    'default',
    'blue',
    'green',
    'amber',
    'violet',
    'rose',
    'cyan'
  ]);

  const MIRRORED_THEME_VARS = Object.freeze([
    '--ag-panel-popover-bg',
    '--ag-panel-popover-fg',
    '--ag-panel-popover-fg-secondary',
    '--ag-panel-row-bg',
    '--ag-panel-elevated',
    '--ag-panel-inset',
    '--ag-custom-panel-bg',
    '--ag-host-bg',
    '--ag-host-card',
    '--ag-host-surface',
    '--ag-host-surface-elevated',
    '--ag-host-surface-inset',
    '--ag-host-fg',
    '--ag-host-fg-secondary',
    '--ag-host-fg-muted',
    '--ag-host-border',
    '--ag-host-control-border',
    '--ag-host-accent',
    '--ag-host-accent-soft-bg',
    '--ag-host-accent-border',
    '--ag-host-accent-on-soft'
  ]);

  const SIDEBAR_FOLDERS_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      heading: '项目文件夹',
      newFolder: '新建文件夹',
      newSubfolder: '新建子文件夹',
      collapseAll: '折叠全部',
      expandAll: '展开全部',
      refresh: '刷新项目',
      options: '显示选项',
      optHideFiled: '归类后从原列表（运行中/空闲）隐藏',
      optHideEmpty: '隐藏空项目文件夹',
      optShareAccounts: '跨账号共享置顶与文件夹布局',
      unassigned: '未归类',
      cliBadge: 'CLI',
      virtualBadge: '分组',
      newChatInFolder: '在此文件夹新建对话',
      moreActions: '更多操作',
      pinFolder: '置顶文件夹',
      unpinFolder: '取消置顶',
      renameFolder: '重命名文件夹',
      deleteFolder: '删除文件夹',
      collapseFolder: '折叠',
      expandFolder: '展开',
      renameConv: '重命名',
      pinConv: '置顶对话',
      unpinConv: '取消置顶',
      copyTitle: '复制标题',
      splitRight: '右侧分屏打开',
      splitDown: '下方分屏打开',
      archiveConv: '归档对话',
      deleteConv: '删除对话…',
      moveToFolder: '移入虚拟文件夹',
      moveToProjectFolder: '移入项目文件夹',
      removeFromFolder: '移出当前文件夹',
      rehomeToProject: '真实迁移工作区权限…',
      rehomeC1Hint: '无本地目录，真实迁移将新建交接会话（C1）',
      emptyFolder: '暂无对话，拖入对话或点击 + 新建',
      showMore: '展开全部 {count} 条',
      showLess: '收起',
      creating: '正在创建…',
      createdToast: '已创建新对话',
      createdNotAssigned: '已创建新对话，但归类失败：{err}',
      createFailed: '新建对话失败：{err}',
      loadFailed: '项目文件夹读取失败：{err}',
      readOnlyDegradedNotice: '文件夹数据处于只读保护模式（未改动本地文件），请点击刷新或恢复备份',
      restoreBackupBtn: '恢复备份',
      restoredBackupToast: '已从备份恢复文件夹布局',
      saveFailed: '保存失败：{err}',
      actionFailed: '操作失败：{err}',
      actionUnavailable: '当前宿主暂不支持该操作',
      copiedToast: '已复制标题',
      pinnedToast: '已置顶对话',
      unpinnedToast: '已取消置顶',
      archivedToast: '已归档「{title}」',
      deletedToast: '已永久删除「{title}」',
      renamedToast: '已重命名为「{title}」',
      undoBtn: '撤销',
      undoneToast: '已撤销操作',
      dragBanner: '拖到文件夹松开',
      dragPrompt: '拖到目标文件夹松开',
      dropAddVirtual: '＋ 松开添加到「{name}」',
      dropMoveProject: '＋ 松开添加到「{name}」',
      dropRemoveOverride: '↩ 松开移出文件夹，恢复至原列表',
      dropToIdle: '↩ 松开移出文件夹，移至「空闲」',
      dropToIdleUnpin: '↩ 松开移入「空闲」（同时取消固定）',
      dropToPinned: '↩ 松开移出文件夹，恢复至「已固定」',
      dropToPinnedPin: '📌 松开移出文件夹并固定到「已固定」',
      dropNativeProjectHint: '↩ 松开移出文件夹，恢复至原列表',
      dropCliBlocked: 'CLI 项目暂不支持直接拖入',
      assignedToast: '已添加到「{name}」',
      assignedToastHidden: '已添加到「{name}」，已从原列表隐藏',
      removedToast: '已移出当前文件夹，已恢复至原列表',
      dialogCreateTitle: '新建虚拟文件夹',
      dialogRenameTitle: '重命名文件夹',
      dialogNameLabel: '文件夹名称',
      dialogNamePlaceholder: '例如：期末复习 / 论文精读',
      dialogParentLabel: '所属项目（可选）',
      dialogTopLevel: '顶层文件夹',
      dialogColorLabel: '标记色',
      dialogCancel: '取消',
      dialogSave: '保存',
      dialogConfirmDelete: '确定删除虚拟文件夹「{name}」吗？（其中的 {count} 条对话不会被删除，仅回到原位置）',
      dialogConfirmDeleteConvTitle: '永久删除对话',
      dialogConfirmDeleteConvBody: '确定永久删除对话「{title}」吗？此操作不可撤销（若仅想移出文件夹，请点取消并选择「移出当前文件夹」）。',
      dialogConfirmDeleteRunningWarn: '注意：该对话当前正在运行中，删除将立即终止并丢失内容。',
      deleteConfirmBtn: '删除',
      deleteConvConfirmBtn: '永久删除',
      rehomeTargetMissing: '目标项目当前不可迁移（CLI 或已移除）',
      untitled: '未命名对话'
    }),
    'zh-TW': Object.freeze({
      heading: '專案資料夾',
      newFolder: '新增資料夾',
      newSubfolder: '新增子資料夾',
      collapseAll: '摺疊全部',
      expandAll: '展開全部',
      refresh: '重新整理專案',
      options: '顯示選項',
      optHideFiled: '歸類後從原清單（執行中/空閒）隱藏',
      optHideEmpty: '隱藏空專案資料夾',
      optShareAccounts: '跨帳號共用置頂與資料夾版面',
      unassigned: '未歸類',
      cliBadge: 'CLI',
      virtualBadge: '分組',
      newChatInFolder: '在此資料夾新增對話',
      moreActions: '更多操作',
      pinFolder: '置頂資料夾',
      unpinFolder: '取消置頂',
      renameFolder: '重新命名資料夾',
      deleteFolder: '刪除資料夾',
      collapseFolder: '摺疊',
      expandFolder: '展開',
      renameConv: '重新命名',
      pinConv: '置頂對話',
      unpinConv: '取消置頂',
      copyTitle: '複製標題',
      splitRight: '右側分割開啟',
      splitDown: '下方分割開啟',
      archiveConv: '封存對話',
      deleteConv: '刪除對話…',
      moveToFolder: '移入虛擬資料夾',
      moveToProjectFolder: '移入專案資料夾',
      removeFromFolder: '移出目前資料夾',
      rehomeToProject: '真實遷移工作區權限…',
      rehomeC1Hint: '無本地目錄，真實遷移將新建交接會話（C1）',
      emptyFolder: '暫無對話，拖入對話或點擊 + 新增',
      showMore: '展開全部 {count} 條',
      showLess: '收合',
      creating: '建立中…',
      createdToast: '已建立新對話',
      createdNotAssigned: '已建立新對話，但歸類失敗：{err}',
      createFailed: '新增對話失敗：{err}',
      loadFailed: '專案資料夾讀取失敗：{err}',
      readOnlyDegradedNotice: '資料夾資料處於唯讀保護模式（未改動本機檔案），請點擊重新整理或復原備份',
      restoreBackupBtn: '復原備份',
      restoredBackupToast: '已從備份復原資料夾版面',
      saveFailed: '儲存失敗：{err}',
      actionFailed: '操作失敗：{err}',
      actionUnavailable: '目前宿主暫不支援該操作',
      copiedToast: '已複製標題',
      pinnedToast: '已置頂對話',
      unpinnedToast: '已取消置頂',
      archivedToast: '已封存「{title}」',
      deletedToast: '已永久刪除「{title}」',
      renamedToast: '已重新命名為「{title}」',
      undoBtn: '復原',
      undoneToast: '已復原操作',
      dragBanner: '拖到資料夾放開',
      dragPrompt: '拖到目標資料夾放開',
      dropAddVirtual: '＋ 放開新增到「{name}」',
      dropMoveProject: '＋ 放開新增到「{name}」',
      dropRemoveOverride: '↩ 放開移出資料夾，恢復至原清單',
      dropToIdle: '↩ 放開移出資料夾，移至「閒置」',
      dropToIdleUnpin: '↩ 放開移入「閒置」（同時取消釘選）',
      dropToPinned: '↩ 放開移出資料夾，恢復至「已釘選」',
      dropToPinnedPin: '📌 放開移出資料夾並釘選到「已釘選」',
      dropNativeProjectHint: '↩ 放開移出資料夾，恢復至原清單',
      dropCliBlocked: 'CLI 專案暫不支援直接拖入',
      assignedToast: '已新增到「{name}」',
      assignedToastHidden: '已新增到「{name}」，已從原清單隱藏',
      removedToast: '已移出目前資料夾，已恢復至原清單',
      dialogCreateTitle: '新增虛擬資料夾',
      dialogRenameTitle: '重新命名資料夾',
      dialogNameLabel: '資料夾名稱',
      dialogNamePlaceholder: '例如：期末複習 / 論文精讀',
      dialogParentLabel: '所屬專案（可選）',
      dialogTopLevel: '頂層資料夾',
      dialogColorLabel: '標記色',
      dialogCancel: '取消',
      dialogSave: '儲存',
      dialogConfirmDelete: '確定刪除虛擬資料夾「{name}」嗎？（其中的 {count} 條對話不會被刪除，僅回到原位置）',
      dialogConfirmDeleteConvTitle: '永久刪除對話',
      dialogConfirmDeleteConvBody: '確定永久刪除對話「{title}」嗎？此操作不可復原（若僅想移出資料夾，請按取消並選擇「移出目前資料夾」）。',
      dialogConfirmDeleteRunningWarn: '注意：該對話目前正在執行中，刪除將立即終止並遺失內容。',
      deleteConfirmBtn: '刪除',
      deleteConvConfirmBtn: '永久刪除',
      rehomeTargetMissing: '目標專案目前不可遷移（CLI 或已移除）',
      untitled: '未命名對話'
    }),
    en: Object.freeze({
      heading: 'Project Folders',
      newFolder: 'New folder',
      newSubfolder: 'New subfolder',
      collapseAll: 'Collapse all',
      expandAll: 'Expand all',
      refresh: 'Refresh projects',
      options: 'Display options',
      optHideFiled: 'Hide filed chats from Running / Idle',
      optHideEmpty: 'Hide empty project folders',
      optShareAccounts: 'Share pins & folder layout across accounts',
      unassigned: 'Unassigned',
      cliBadge: 'CLI',
      virtualBadge: 'Group',
      newChatInFolder: 'New chat in this folder',
      moreActions: 'More actions',
      pinFolder: 'Pin folder',
      unpinFolder: 'Unpin folder',
      renameFolder: 'Rename folder',
      deleteFolder: 'Delete folder',
      collapseFolder: 'Collapse',
      expandFolder: 'Expand',
      renameConv: 'Rename',
      pinConv: 'Pin chat',
      unpinConv: 'Unpin chat',
      copyTitle: 'Copy title',
      splitRight: 'Open in right split',
      splitDown: 'Open in bottom split',
      archiveConv: 'Archive chat',
      deleteConv: 'Delete chat…',
      moveToFolder: 'Move to virtual folder',
      moveToProjectFolder: 'Move to project folder',
      removeFromFolder: 'Remove from folder',
      rehomeToProject: 'Migrate workspace permissions…',
      rehomeC1Hint: 'No local folder; migration creates a handoff chat (C1)',
      emptyFolder: 'No chats yet. Drag a chat here or click +.',
      showMore: 'Show all {count}',
      showLess: 'Show less',
      creating: 'Creating…',
      createdToast: 'Created new conversation',
      createdNotAssigned: 'Created conversation, but folder assign failed: {err}',
      createFailed: 'Failed to create conversation: {err}',
      loadFailed: 'Failed to load project folders: {err}',
      readOnlyDegradedNotice: 'Folder store is in read-only protection mode (disk file untouched). Click Refresh or Restore backup.',
      restoreBackupBtn: 'Restore backup',
      restoredBackupToast: 'Restored folder layout from backup',
      saveFailed: 'Save failed: {err}',
      actionFailed: 'Action failed: {err}',
      actionUnavailable: 'Action unavailable in current host',
      copiedToast: 'Title copied',
      pinnedToast: 'Conversation pinned',
      unpinnedToast: 'Conversation unpinned',
      archivedToast: 'Archived "{title}"',
      deletedToast: 'Permanently deleted "{title}"',
      renamedToast: 'Renamed to "{title}"',
      undoBtn: 'Undo',
      undoneToast: 'Action undone',
      dragBanner: 'Drop on folder',
      dragPrompt: 'Drop onto target folder',
      dropAddVirtual: '+ Drop to add to "{name}"',
      dropMoveProject: '+ Drop to add to "{name}"',
      dropRemoveOverride: '↩ Drop to remove from folder',
      dropToIdle: '↩ Drop to move to Idle list',
      dropToIdleUnpin: '↩ Drop to move to Idle (unpin)',
      dropToPinned: '↩ Drop to restore to Pinned',
      dropToPinnedPin: '📌 Drop to remove and Pin',
      dropNativeProjectHint: '↩ Drop to remove from folder',
      dropCliBlocked: 'CLI project does not accept drops',
      assignedToast: 'Added to "{name}"',
      assignedToastHidden: 'Added to "{name}" and hidden from native list',
      removedToast: 'Removed from folder and restored to native list',
      dialogCreateTitle: 'New virtual folder',
      dialogRenameTitle: 'Rename folder',
      dialogNameLabel: 'Folder name',
      dialogNamePlaceholder: 'e.g. Exam Prep / Reading Notes',
      dialogParentLabel: 'Parent project (optional)',
      dialogTopLevel: 'Top-level folder',
      dialogColorLabel: 'Color tag',
      dialogCancel: 'Cancel',
      dialogSave: 'Save',
      dialogConfirmDelete: 'Delete virtual folder "{name}"? Its {count} chats will stay intact and return to their original location.',
      dialogConfirmDeleteConvTitle: 'Permanently delete conversation',
      dialogConfirmDeleteConvBody: 'Permanently delete "{title}"? This cannot be undone (to only unfile it, cancel and choose "Remove from folder").',
      dialogConfirmDeleteRunningWarn: 'Warning: this conversation is currently running.',
      deleteConfirmBtn: 'Delete',
      deleteConvConfirmBtn: 'Delete permanently',
      rehomeTargetMissing: 'Target project is not eligible for migration',
      untitled: 'Untitled conversation'
    })
  });

  const SVG_CHEVRON = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5"/></svg>';
  const SVG_FOLDER = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.75 4.25A1.5 1.5 0 0 1 3.25 2.75H6l1.35 1.5h5.4a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-9.5a1.5 1.5 0 0 1-1.5-1.5v-7.5z"/></svg>';
  const SVG_FOLDER_OPEN = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.75 4.25A1.5 1.5 0 0 1 3.25 2.75H6l1.35 1.5h5.15a1.25 1.25 0 0 1 1.25 1.25V7H3.35a1.25 1.25 0 0 0-1.2.9L1.75 11.75V4.25z"/><path d="M2.1 12.25l1.05-4.35a1 1 0 0 1 .97-.75h9.65a.75.75 0 0 1 .72.95l-1.05 4a1 1 0 0 1-.97.75H2.85a.75.75 0 0 1-.75-.6z"/></svg>';
  const SVG_PLUS = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 3.25v9.5M3.25 8h9.5"/></svg>';
  const SVG_MORE = '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.2" cy="8" r="1.25"/><circle cx="8" cy="8" r="1.25"/><circle cx="12.8" cy="8" r="1.25"/></svg>';
  const SVG_PIN = '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><g transform="rotate(45 12 12)"><path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></g></svg>';
  const SVG_REFRESH = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71L13.25 5.75"/><path d="M13.25 2.5v3.25H10"/></svg>';
  const SVG_GEAR = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.25"/><path d="M13.2 9.4l-.85-.5a4.5 4.5 0 0 0 0-1.8l.85-.5a.6.6 0 0 0 .22-.82l-.75-1.3a.6.6 0 0 0-.8-.22l-.86.49a4.6 4.6 0 0 0-1.56-.9V2.85a.6.6 0 0 0-.6-.6h-1.5a.6.6 0 0 0-.6.6v.99a4.6 4.6 0 0 0-1.56.9l-.86-.49a.6.6 0 0 0-.8.22l-.75 1.3a.6.6 0 0 0 .22.82l.85.5a4.5 4.5 0 0 0 0 1.8l-.85.5a.6.6 0 0 0-.22.82l.75 1.3a.6.6 0 0 0 .8.22l.86-.49a4.6 4.6 0 0 0 1.56.9v.99a.6.6 0 0 0 .6.6h1.5a.6.6 0 0 0 .6-.6v-.99a4.6 4.6 0 0 0 1.56-.9l.86.49a.6.6 0 0 0 .8-.22l.75-1.3a.6.6 0 0 0-.22-.82z"/></svg>';
  const SVG_CHAT = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3.75A1.25 1.25 0 0 1 4.25 2.5h7.5A1.25 1.25 0 0 1 13 3.75v5.5a1.25 1.25 0 0 1-1.25 1.25H6.5L3.5 13.25V10.5A1.25 1.25 0 0 1 3 9.25v-5.5z"/></svg>';

  function normalizeLang(raw) {
    const g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    if (g && typeof g.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      const n = g.__AG_NORMALIZE_PANEL_LANG__(raw);
      if (SIDEBAR_FOLDERS_I18N[n]) return n;
    }
    const low = String(raw || 'zh-CN').toLowerCase();
    if (low.startsWith('zh-tw') || low.startsWith('zh-hk')) return 'zh-TW';
    if (low.startsWith('zh')) return 'zh-CN';
    return 'en';
  }

  function getCopy(lang) {
    const key = normalizeLang(lang);
    return SIDEBAR_FOLDERS_I18N[key] || SIDEBAR_FOLDERS_I18N.en;
  }

  function formatCopy(tpl, vars = {}) {
    return String(tpl || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (_, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : ''));
  }

  function resolveNativeRowSessionId(row, hostExtractor = null) {
    if (!row) return '';
    const direct = String(row.getAttribute?.('data-cascade-id') || '').trim();
    if (direct) return direct;
    if (typeof hostExtractor === 'function') {
      try {
        const ext = String(hostExtractor(row) || '').trim();
        if (ext) return ext;
      } catch { }
    }
    const link = row.querySelector?.('a[href*="/c/"]');
    const href = String(link?.getAttribute?.('href') || '');
    const m = href.match(/\/c\/([A-Za-z0-9._~%-]{4,160})/i);
    if (m) {
      try { return decodeURIComponent(m[1]); } catch { return m[1]; }
    }
    return '';
  }

  function shouldIgnoreRenameKey(ev, imeState = {}, nowMs = Date.now()) {
    if (!ev) return true;
    if (ev.isComposing === true || ev.keyCode === 229) return true;
    if (imeState.isComposing === true) return true;
    const endedAt = Number(imeState.lastCompositionEndAt || 0);
    if (endedAt > 0 && (nowMs - endedAt) < IME_END_GUARD_MS) return true;
    return false;
  }

  function resolvePointerDropIntent({ source, target } = {}) {
    if (!source || !source.sessionId || !target) return { type: 'noop' };
    if (target.kind === 'folder') {
      if (target.blocked === true) {
        return { type: 'blocked', targetId: target.id, targetName: target.name || '' };
      }
      if (source.currentFolderId && source.currentFolderId === target.id) {
        return { type: 'noop', targetId: target.id, targetName: target.name || '' };
      }
      return { type: 'assign', targetId: target.id, targetName: target.name || '' };
    }
    if (target.kind === 'native-list') {
      if (source.origin !== 'folder') return { type: 'noop' };
      return {
        type: 'unassign',
        targetSection: target.section || 'any',
        isNativeProject: !source.hasOverride
      };
    }
    return { type: 'noop' };
  }

  function buildConversationMenuItems(session, ctx = {}) {
    const t = ctx.copy || SIDEBAR_FOLDERS_I18N.en;
    const items = [];
    if (ctx.canRename !== false) {
      items.push({ id: 'rename', label: t.renameConv });
    }
    if (ctx.canPin !== false) {
      items.push({ id: 'pin-conv', label: session?.pinned ? t.unpinConv : t.pinConv });
    }
    items.push({ id: 'copy-name', label: t.copyTitle });
    if (ctx.canSplit !== false) {
      items.push({ id: 'split-right', label: t.splitRight });
      items.push({ id: 'split-down', label: t.splitDown });
    }

    const currentTargetId = session?.overrideTargetId || session?.projectId || '';
    const userProjects = (Array.isArray(ctx.projects) ? ctx.projects : [])
      .filter((p) => p && !p.isOutsideOfProject && p.rehomeEligible !== false && p.id !== currentTargetId);
    const virtualFolders = (Array.isArray(ctx.customFolders) ? ctx.customFolders : [])
      .filter((f) => f && f.id && f.id !== currentTargetId);

    const canUnfileFromFolder = Boolean(ctx.hasOverride || (session?.projectId && session.projectId !== OUTSIDE_OF_PROJECT_ID));
    if (userProjects.length > 0 || virtualFolders.length > 0 || canUnfileFromFolder) {
      items.push({ sep: true });
    }
    if (userProjects.length > 0) {
      items.push({ labelOnly: t.moveToProjectFolder });
      for (const p of userProjects) {
        items.push({ id: 'assign', targetId: p.id, targetName: p.name, label: p.name });
      }
    }
    if (virtualFolders.length > 0) {
      items.push({ labelOnly: t.moveToFolder });
      for (const f of virtualFolders) {
        items.push({ id: 'assign', targetId: f.id, targetName: f.name, label: f.name });
      }
    }
    if (canUnfileFromFolder) {
      items.push({ id: 'unassign', label: t.removeFromFolder });
    }
    if (ctx.canRehome) {
      items.push({ sep: true });
      items.push({ id: 'rehome', label: t.rehomeToProject });
    }
    if (ctx.canArchive !== false || ctx.canDelete !== false) {
      items.push({ sep: true });
      if (ctx.canArchive !== false) {
        items.push({ id: 'archive', label: t.archiveConv });
      }
      if (ctx.canDelete !== false) {
        items.push({ id: 'delete', label: t.deleteConv, danger: true });
      }
    }
    return items;
  }

  function buildSidebarFoldersCss() {
    return `
      @keyframes ag-sf-spin {
        from {
          transform: rotate(0deg);
        }
        to {
          transform: rotate(360deg);
        }
      }
      @keyframes ag-sf-pop-in {
        from {
          opacity: 0;
          transform: scale(0.96) translateY(-2px);
        }
        to {
          opacity: 1;
          transform: scale(1) translateY(0);
        }
      }
      .ag-sf-root {
        --ag-sf-row-hover-bg: var(--sidebar-muted, color-mix(in srgb, var(--ag-host-fg) 6.5%, transparent));
        --ag-sf-row-active-bg: var(--sidebar-secondary, color-mix(in srgb, var(--ag-host-fg) 10.5%, transparent));
        --ag-sf-muted-fg: var(--muted-foreground, var(--ag-host-fg-muted, var(--ag-host-fg-secondary, var(--ag-host-fg))));
        --ag-sf-sec-fg: var(--secondary-foreground, var(--ag-host-fg-secondary, var(--ag-host-fg)));
        --ag-sf-guide-line: color-mix(in srgb, var(--ag-host-border) 58%, transparent);
        --ag-sf-scroll-thumb: color-mix(in srgb, var(--ag-host-fg) 16%, transparent);
        display: flex;
        flex-direction: column;
        flex-shrink: 0;
        gap: 2px;
        margin: 4px 0 2px;
        padding: 2px 2px 4px;
        border: 0;
        border-radius: 0;
        background: transparent;
        color: var(--ag-host-fg);
        font-size: 12px;
        line-height: 1.35;
        contain: layout style;
        user-select: none;
        -webkit-app-region: no-drag;
        app-region: no-drag;
      }
      .ag-sf-root[data-theme="light"] {
        --ag-sf-row-hover-bg: var(--sidebar-muted, color-mix(in srgb, var(--ag-host-fg) 5%, transparent));
        --ag-sf-row-active-bg: var(--sidebar-secondary, color-mix(in srgb, var(--ag-host-fg) 8.5%, transparent));
        --ag-sf-scroll-thumb: color-mix(in srgb, var(--ag-host-fg) 20%, transparent);
      }
      .ag-sf-root.is-drag-active {
        border-radius: 8px;
        box-shadow: inset 0 0 0 1px var(--ag-host-accent-border, var(--ag-host-accent));
      }
      .ag-sf-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 4px;
        min-height: 30px;
        padding: 0 4px 0 6px;
      }
      .ag-sf-header-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        flex: 1;
        padding: 2px 2px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--ag-sf-muted-fg);
        font-size: 12px;
        font-weight: 500;
        letter-spacing: 0;
        cursor: pointer;
        text-align: left;
        transition: color 140ms ease;
      }
      .ag-sf-header-toggle:hover {
        color: var(--ag-host-fg);
        background: transparent;
      }
      .ag-sf-header-title {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .ag-sf-header-count {
        font-size: 11px;
        font-weight: 400;
        font-variant-numeric: tabular-nums;
        flex-shrink: 0;
      }
      .ag-sf-header-actions {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        flex-shrink: 0;
        opacity: 0.72;
        transition: opacity 150ms ease;
      }
      .ag-sf-header:hover .ag-sf-header-actions,
      .ag-sf-header:focus-within .ag-sf-header-actions {
        opacity: 1;
      }
      .ag-sf-icon-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 22px;
        height: 22px;
        padding: 0;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--ag-sf-muted-fg);
        cursor: pointer;
        flex-shrink: 0;
        -webkit-app-region: no-drag;
        app-region: no-drag;
        transition: background-color 130ms ease, color 130ms ease, transform 100ms ease;
      }
      .ag-sf-icon-btn:hover:not(:disabled) {
        background: var(--ag-sf-row-hover-bg);
        color: var(--ag-host-fg);
      }
      .ag-sf-icon-btn:active:not(:disabled) {
        transform: scale(0.94);
      }
      .ag-sf-icon-btn:disabled {
        cursor: not-allowed;
        color: var(--ag-sf-muted-fg);
      }
      .ag-sf-icon-btn.is-refreshing {
        color: var(--ag-host-fg);
        background: var(--ag-sf-row-hover-bg);
      }
      .ag-sf-icon-btn.is-refreshing svg {
        animation: ag-sf-spin 560ms cubic-bezier(0.36, 0, 0.24, 1) infinite;
        transform-origin: 50% 50%;
      }
      html[data-ag-page-hidden="true"] .ag-sf-icon-btn.is-refreshing svg {
        animation-play-state: paused !important;
      }
      .ag-sf-header-toggle:focus-visible,
      .ag-sf-icon-btn:focus-visible,
      .ag-sf-folder-btn:focus-visible,
      .ag-sf-conv-btn:focus-visible,
      .ag-sf-menu-item:focus-visible,
      .ag-sf-more-link:focus-visible,
      .ag-sf-btn:focus-visible,
      .ag-sf-color-btn:focus-visible,
      .ag-sf-inline-input:focus-visible,
      .ag-sf-notice-btn:focus-visible {
        outline: 2px solid var(--ag-host-accent-border, var(--ag-host-fg));
        outline-offset: 1px;
      }
      .ag-sf-chev {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        transition: transform 185ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .ag-sf-chev.is-open {
        transform: rotate(90deg);
      }
      .ag-sf-section-drawer {
        display: grid;
        grid-template-rows: 1fr;
        opacity: 1;
        transition: grid-template-rows 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 155ms ease;
      }
      .ag-sf-section-drawer.is-collapsed {
        grid-template-rows: 0fr;
        opacity: 0;
        pointer-events: none;
      }
      .ag-sf-section-drawer-inner {
        min-height: 0;
        overflow: hidden;
      }
      .ag-sf-folder-drawer {
        display: grid;
        grid-template-rows: 1fr;
        opacity: 1;
        transition: grid-template-rows 185ms cubic-bezier(0.22, 1, 0.36, 1), opacity 145ms ease;
      }
      .ag-sf-folder-drawer.is-collapsed {
        grid-template-rows: 0fr;
        opacity: 0;
        pointer-events: none;
      }
      .ag-sf-folder-drawer-inner {
        min-height: 0;
        overflow: hidden;
      }
      .ag-sf-drag-banner {
        display: flex;
        align-items: center;
        gap: 5px;
        margin: 1px 4px 3px;
        padding: 4px 8px;
        border-radius: 6px;
        font-size: 10.5px;
        font-weight: 500;
        background: var(--ag-host-accent-soft-bg);
        color: var(--ag-host-accent-on-soft, var(--ag-host-fg));
        border: 1px dashed var(--ag-host-accent-border, var(--ag-host-accent));
      }
      .ag-sf-tree {
        display: flex;
        flex-direction: column;
        gap: 1px;
        max-height: min(340px, 38vh);
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior-y: contain;
        contain: layout style;
        padding: 0 4px 0 2px;
      }
      [data-testid="ag-sidebar-folders-section"] .ag-sf-tree[data-native-scrollbar="true"]::-webkit-scrollbar {
        width: 4px !important;
        height: 4px !important;
      }
      [data-testid="ag-sidebar-folders-section"] .ag-sf-tree[data-native-scrollbar="true"]::-webkit-scrollbar-track {
        background: transparent !important;
      }
      [data-testid="ag-sidebar-folders-section"] .ag-sf-tree[data-native-scrollbar="true"]::-webkit-scrollbar-thumb {
        background: var(--ag-sf-scroll-thumb) !important;
        border-radius: 999px !important;
      }
      .ag-sf-folder-wrap {
        display: flex;
        flex-direction: column;
        gap: 1px;
        border-radius: 6px;
      }
      .ag-sf-root.is-drag-active .ag-sf-folder-wrap.is-drop-eligible > .ag-sf-folder-row {
        box-shadow: inset 0 0 0 1px var(--ag-host-accent-border, var(--ag-host-border));
      }
      .ag-sf-folder-wrap.is-drop-target > .ag-sf-folder-row {
        background: var(--ag-host-accent-soft-bg);
        box-shadow: inset 0 0 0 1.5px var(--ag-host-accent-border, var(--ag-host-accent));
      }
      .ag-sf-folder-wrap.is-drop-blocked > .ag-sf-folder-row {
        box-shadow: inset 0 0 0 1px var(--ag-host-border);
      }
      .ag-sf-folder-row {
        display: flex;
        align-items: center;
        gap: 2px;
        min-height: 28px;
        padding: 1px 6px 1px 4px;
        border-radius: 6px;
        transition: background-color 130ms ease;
      }
      .ag-sf-folder-row:hover,
      .ag-sf-folder-row:focus-within {
        background: var(--ag-sf-row-hover-bg);
      }
      .ag-sf-folder-btn {
        display: flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        flex: 1;
        padding: 3px 2px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: var(--ag-sf-sec-fg);
        font-size: 12.5px;
        font-weight: 450;
        cursor: pointer;
        text-align: left;
        transition: color 130ms ease, transform 100ms ease;
      }
      .ag-sf-folder-row:hover .ag-sf-folder-btn,
      .ag-sf-folder-row:focus-within .ag-sf-folder-btn,
      .ag-sf-folder-btn[aria-expanded="true"] {
        color: var(--ag-host-fg);
      }
      .ag-sf-folder-btn:active:not(:disabled) {
        transform: scale(0.99);
      }
      .ag-sf-folder-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--ag-sf-muted-fg);
        flex-shrink: 0;
      }
      .ag-sf-folder-icon[data-color="blue"] { color: var(--ag-accent-blue, var(--ag-host-accent)); }
      .ag-sf-folder-icon[data-color="green"] { color: var(--ag-status-completed, var(--ag-host-accent)); }
      .ag-sf-folder-icon[data-color="amber"] { color: var(--ag-status-in_review, var(--ag-host-accent)); }
      .ag-sf-folder-icon[data-color="violet"] { color: var(--ag-status-in_progress, var(--ag-host-accent)); }
      .ag-sf-folder-icon[data-color="rose"] { color: var(--ag-status-blocked, var(--ag-host-accent)); }
      .ag-sf-folder-icon[data-color="cyan"] { color: var(--ag-status-shipped, var(--ag-host-accent)); }
      .ag-sf-folder-name {
        min-width: 0;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .ag-sf-tag {
        font-size: 9px;
        font-weight: 600;
        padding: 1px 4px;
        border-radius: 4px;
        border: 1px solid var(--ag-host-border);
        color: var(--ag-sf-muted-fg);
        flex-shrink: 0;
        line-height: 1.25;
      }
      .ag-sf-pin-mark {
        display: inline-flex;
        color: var(--ag-host-accent, var(--ag-sf-muted-fg));
        flex-shrink: 0;
      }
      .ag-sf-count {
        background: transparent;
        border: 0;
        padding: 0 2px;
        min-width: 12px;
        text-align: right;
        font-size: 11px;
        font-weight: 400;
        font-variant-numeric: tabular-nums;
        color: var(--ag-sf-muted-fg);
        flex-shrink: 0;
      }
      .ag-sf-count.is-zero {
        display: none;
      }
      .ag-sf-row-actions {
        display: inline-flex;
        align-items: center;
        gap: 1px;
        flex-shrink: 0;
      }
      .ag-sf-folder-row:not(:hover):not(:focus-within) .ag-sf-row-actions .ag-sf-act-hover {
        display: none;
      }
      .ag-sf-children {
        display: flex;
        flex-direction: column;
        gap: 1px;
        margin-left: 13px;
        padding-left: 7px;
        border-left: 1px solid var(--ag-sf-guide-line);
      }
      .ag-sf-conv-row {
        display: flex;
        align-items: center;
        gap: 2px;
        min-height: 27px;
        padding: 1px 6px 1px 4px;
        border-radius: 6px;
        color: var(--ag-sf-sec-fg);
        transition: background-color 130ms ease, color 130ms ease;
      }
      .ag-sf-conv-row:hover,
      .ag-sf-conv-row:focus-within {
        background: var(--ag-sf-row-hover-bg);
        color: var(--ag-host-fg);
      }
      .ag-sf-conv-row.is-active {
        background: var(--ag-sf-row-active-bg);
        color: var(--ag-host-fg);
        box-shadow: none;
      }
      .ag-sf-is-drag-source {
        box-shadow: inset 3px 0 0 0 var(--ag-host-accent, var(--ag-host-accent-border)) !important;
      }
      .ag-sf-conv-btn {
        display: flex;
        align-items: center;
        gap: 5px;
        min-width: 0;
        flex: 1;
        padding: 3px 2px;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: inherit;
        font-size: 11.5px;
        font-weight: 400;
        cursor: pointer;
        text-align: left;
      }
      .ag-sf-conv-row.is-active .ag-sf-conv-btn {
        font-weight: 500;
      }
      .ag-sf-conv-title {
        min-width: 0;
        flex: 1;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .ag-sf-inline-input {
        min-width: 0;
        flex: 1;
        height: 22px;
        padding: 0 6px;
        border-radius: 4px;
        border: 1px solid var(--ag-host-accent-border, var(--ag-host-control-border));
        background: var(--ag-panel-inset, var(--ag-panel-popover-bg));
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        font-size: 11.5px;
      }
      .ag-sf-inline-input::placeholder {
        color: var(--ag-host-placeholder, var(--ag-host-fg-secondary));
        opacity: 1;
      }
      .ag-sf-conv-time {
        font-size: 10px;
        font-variant-numeric: tabular-nums;
        color: var(--ag-sf-muted-fg);
        flex-shrink: 0;
      }
      .ag-sf-dot {
        width: 6px;
        height: 6px;
        border-radius: 999px;
        background: var(--ag-host-accent);
        flex-shrink: 0;
      }
      .ag-sf-conv-row:not(:hover):not(:focus-within) .ag-sf-conv-more {
        display: none;
      }
      .ag-sf-empty {
        padding: 3px 6px 4px;
        font-size: 11px;
        color: var(--ag-sf-muted-fg);
      }
      .ag-sf-more-link {
        align-self: flex-start;
        margin: 1px 6px 3px;
        padding: 2px 6px;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: var(--ag-host-accent-on-soft, var(--ag-sf-muted-fg));
        font-size: 10.5px;
        cursor: pointer;
      }
      .ag-sf-more-link:hover {
        background: var(--ag-sf-row-hover-bg);
        color: var(--ag-host-fg);
      }
      .ag-sf-notice {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin: 2px 4px;
        padding: 4px 7px;
        border-radius: 6px;
        font-size: 11px;
        background: var(--ag-panel-popover-bg);
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        border: 1px solid var(--ag-host-control-border, var(--ag-host-border));
      }
      .ag-sf-notice-btn {
        padding: 1px 7px;
        border-radius: 5px;
        border: 1px solid var(--ag-host-accent-border, var(--ag-host-control-border));
        background: var(--ag-host-accent-soft-bg);
        color: var(--ag-host-accent-on-soft, var(--ag-panel-popover-fg));
        font-size: 10.5px;
        font-weight: 600;
        cursor: pointer;
        flex-shrink: 0;
      }
      .ag-sf-drag-ghost,
      .ag-sf-menu,
      .ag-sf-dialog {
        --ag-sf-popover-bg: color-mix(in srgb, var(--ag-sf-sampled-host-bg, var(--ag-host-bg, #18181b)) 64%, var(--ag-panel-popover-bg, #28282b) 36%);
        --ag-sf-popover-border: var(--ag-host-border, rgba(255, 255, 255, 0.08));
        --ag-sf-popover-shadow: 0 24px 60px -8px rgba(0, 0, 0, 0.62), 0 10px 24px -4px rgba(0, 0, 0, 0.42), 0 0 0 1px rgba(0, 0, 0, 0.28);
      }
      .ag-sf-drag-ghost[data-theme="light"],
      .ag-sf-menu[data-theme="light"],
      .ag-sf-dialog-backdrop[data-theme="light"] .ag-sf-dialog {
        --ag-sf-popover-bg: color-mix(in srgb, var(--ag-sf-sampled-host-bg, var(--ag-host-bg, #f8fafc)) 24%, var(--ag-panel-popover-bg, #ffffff) 76%);
        --ag-sf-popover-border: var(--ag-host-border, rgba(15, 23, 42, 0.09));
        --ag-sf-popover-shadow: 0 22px 52px -8px rgba(15, 23, 42, 0.18), 0 8px 20px -4px rgba(15, 23, 42, 0.09);
      }
      .ag-sf-drag-ghost[data-surface-source="custom-panel"],
      .ag-sf-menu[data-surface-source="custom-panel"],
      .ag-sf-dialog-backdrop[data-surface-source="custom-panel"] .ag-sf-dialog {
        --ag-sf-popover-bg: var(--ag-panel-popover-bg, var(--ag-custom-panel-bg));
      }
      .ag-sf-drag-ghost {
        position: fixed;
        top: 0;
        left: 0;
        z-index: 2147483620;
        pointer-events: none;
        max-width: 268px;
        min-width: 164px;
        padding: 6px 9px;
        border-radius: 8px;
        background: var(--ag-sf-popover-bg, var(--ag-panel-popover-bg));
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        border: 1.5px solid var(--ag-host-accent-border, var(--ag-sf-popover-border, var(--ag-host-border)));
        box-shadow: var(--ag-sf-popover-shadow);
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .ag-sf-drag-ghost-title {
        display: flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .ag-sf-drag-ghost-hint {
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 6px;
        border-radius: 5px;
        background: var(--ag-host-accent-soft-bg);
        color: var(--ag-host-accent-on-soft, var(--ag-panel-popover-fg));
        border: 1px solid var(--ag-host-accent-border, var(--ag-host-border));
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .ag-sf-drag-ghost-hint.is-muted {
        background: var(--ag-panel-row-bg, var(--ag-host-surface));
        color: var(--ag-host-fg-secondary, var(--ag-panel-popover-fg));
        border-color: var(--ag-host-border);
        font-weight: 500;
      }
      .ag-sf-menu {
        position: fixed;
        z-index: 2147483600;
        min-width: 196px;
        max-width: 268px;
        max-height: calc(100vh - 20px);
        overflow-y: auto;
        padding: 4px;
        border-radius: 10px;
        background: var(--ag-sf-popover-bg, var(--ag-panel-popover-bg));
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        border: 1px solid var(--ag-sf-popover-border, var(--ag-host-border));
        box-shadow: var(--ag-sf-popover-shadow);
        display: flex;
        flex-direction: column;
        gap: 1px;
        box-sizing: border-box;
        animation: ag-sf-pop-in 135ms cubic-bezier(0.22, 1, 0.36, 1);
        transform-origin: top left;
      }
      .ag-sf-menu.is-options-popover {
        min-width: 316px;
        max-width: min(368px, calc(100vw - 20px));
        width: max-content;
        padding: 6px;
        border-radius: 10px;
        gap: 2px;
      }
      .ag-sf-menu-sep {
        height: 1px;
        margin: 3px 6px;
        background: var(--ag-host-border);
      }
      .ag-sf-menu-label {
        padding: 3px 8px;
        font-size: 10px;
        font-weight: 600;
        color: var(--ag-panel-popover-fg-secondary, var(--ag-host-fg-secondary, var(--ag-host-fg)));
      }
      .ag-sf-menu-caption {
        padding: 4px 8px 3px;
        font-size: 11px;
        font-weight: 500;
        color: var(--ag-panel-popover-fg-secondary, var(--ag-host-fg-secondary, var(--ag-host-fg)));
      }
      .ag-sf-menu-item {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        padding: 6px 8px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        font-size: 12px;
        line-height: 1.35;
        text-align: left;
        cursor: pointer;
        box-sizing: border-box;
        transition: background-color 120ms ease;
      }
      .ag-sf-menu-item:hover {
        background: color-mix(in srgb, var(--ag-host-fg) 8%, transparent);
      }
      .ag-sf-menu[data-surface-source="custom-panel"] .ag-sf-menu-item:hover {
        background: var(--ag-panel-row-bg, var(--ag-host-surface-elevated));
      }
      .ag-sf-menu-item.is-switch-row {
        justify-content: space-between;
        gap: 14px;
        padding: 7px 9px;
        border-radius: 7px;
      }
      .ag-sf-menu-item-label {
        min-width: 0;
        flex: 1 1 auto;
        white-space: nowrap;
      }
      @media (max-width: 339px) {
        .ag-sf-menu.is-options-popover {
          min-width: 0;
          width: calc(100vw - 20px);
        }
        .ag-sf-menu-item.is-switch-row .ag-sf-menu-item-label {
          white-space: normal;
          overflow-wrap: break-word;
        }
      }
      .ag-sf-switch {
        position: relative;
        display: inline-flex;
        align-items: center;
        width: 34px;
        height: 18px;
        flex-shrink: 0;
        border-radius: 999px;
        box-sizing: border-box;
        background: var(--ag-panel-inset, color-mix(in srgb, var(--ag-host-fg) 14%, transparent));
        border: 1px solid var(--ag-host-control-border, var(--ag-host-border));
        transition: background-color 150ms ease, border-color 150ms ease;
      }
      .ag-sf-switch-thumb {
        position: absolute;
        top: 1px;
        left: 1px;
        width: 14px;
        height: 14px;
        border-radius: 999px;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
        transform: translateX(0);
        transition: transform 170ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease;
      }
      .ag-sf-menu-item.is-switch-row[aria-checked="true"] .ag-sf-switch {
        background: var(--ag-host-accent);
        border-color: var(--ag-host-accent);
      }
      .ag-sf-menu-item.is-switch-row[aria-checked="true"] .ag-sf-switch-thumb {
        transform: translateX(16px);
      }
      .ag-sf-menu-item.is-danger {
        color: var(--ag-status-blocked, var(--ag-host-fg));
      }
      .ag-sf-dialog-backdrop {
        position: fixed;
        inset: 0;
        z-index: 2147483610;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: rgba(0, 0, 0, 0.42);
      }
      .ag-sf-dialog {
        width: min(370px, 100%);
        padding: 14px;
        border-radius: 11px;
        background: var(--ag-sf-popover-bg, var(--ag-panel-popover-bg));
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        border: 1px solid var(--ag-sf-popover-border, var(--ag-host-border));
        box-shadow: var(--ag-sf-popover-shadow);
        display: flex;
        flex-direction: column;
        gap: 10px;
        animation: ag-sf-pop-in 135ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .ag-sf-dialog-title {
        font-size: 13.5px;
        font-weight: 600;
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
      }
      .ag-sf-dialog-body {
        font-size: 12px;
        line-height: 1.5;
        color: var(--ag-host-fg-secondary, var(--ag-panel-popover-fg));
      }
      .ag-sf-dialog-warn {
        padding: 6px 8px;
        border-radius: 6px;
        font-size: 11.5px;
        background: var(--ag-panel-row-bg);
        color: var(--ag-status-blocked, var(--ag-panel-popover-fg));
        border: 1px solid var(--ag-status-blocked, var(--ag-host-border));
      }
      .ag-sf-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 11.5px;
        color: var(--ag-host-fg-secondary, var(--ag-host-fg));
      }
      .ag-sf-input,
      .ag-sf-select {
        height: 30px;
        padding: 0 9px;
        border-radius: 7px;
        border: 1px solid var(--ag-host-control-border, var(--ag-host-border));
        background: var(--ag-panel-inset, var(--ag-host-surface-inset, var(--ag-panel-popover-bg)));
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        font-size: 12px;
      }
      .ag-sf-input::placeholder {
        color: var(--ag-host-placeholder, var(--ag-host-fg-secondary));
        opacity: 1;
      }
      .ag-sf-colors {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .ag-sf-color-btn {
        width: 20px;
        height: 20px;
        border-radius: 999px;
        border: 2px solid transparent;
        padding: 0;
        cursor: pointer;
        background: var(--ag-host-fg-secondary);
      }
      .ag-sf-color-btn[data-color="blue"] { background: var(--ag-accent-blue, var(--ag-host-accent)); }
      .ag-sf-color-btn[data-color="green"] { background: var(--ag-status-completed, var(--ag-host-accent)); }
      .ag-sf-color-btn[data-color="amber"] { background: var(--ag-status-in_review, var(--ag-host-accent)); }
      .ag-sf-color-btn[data-color="violet"] { background: var(--ag-status-in_progress, var(--ag-host-accent)); }
      .ag-sf-color-btn[data-color="rose"] { background: var(--ag-status-blocked, var(--ag-host-accent)); }
      .ag-sf-color-btn[data-color="cyan"] { background: var(--ag-status-shipped, var(--ag-host-accent)); }
      .ag-sf-color-btn.is-selected {
        border-color: var(--ag-host-fg);
      }
      .ag-sf-dialog-foot {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        margin-top: 2px;
      }
      .ag-sf-btn {
        height: 28px;
        padding: 0 12px;
        border-radius: 7px;
        border: 1px solid var(--ag-host-control-border, var(--ag-host-border));
        background: transparent;
        color: var(--ag-panel-popover-fg, var(--ag-host-fg));
        font-size: 12px;
        cursor: pointer;
      }
      .ag-sf-btn:hover {
        background: var(--ag-panel-row-bg, var(--ag-host-surface-elevated));
      }
      .ag-sf-btn.is-primary {
        background: var(--ag-host-accent-soft-bg);
        color: var(--ag-host-accent-on-soft, var(--ag-host-fg));
        border-color: var(--ag-host-accent-border, var(--ag-host-accent));
        font-weight: 600;
      }
      .ag-sf-btn.is-danger {
        background: var(--ag-panel-row-bg);
        color: var(--ag-status-blocked, var(--ag-host-fg));
        border-color: var(--ag-status-blocked, var(--ag-host-border));
        font-weight: 600;
      }
      body.ag-sf-dragging,
      body.ag-sf-dragging * {
        cursor: grabbing !important;
        user-select: none !important;
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-sf-root *,
        .ag-sf-menu,
        .ag-sf-menu *,
        .ag-sf-dialog {
          transition: none !important;
          animation: none !important;
        }
      }
      html[data-ag-lite-mode="true"] .ag-sf-root *,
      html[data-ag-lite-mode="true"] .ag-sf-menu,
      html[data-ag-lite-mode="true"] .ag-sf-menu *,
      html[data-ag-lite-mode="true"] .ag-sf-dialog {
        transition: none !important;
        animation: none !important;
      }
      ${NATIVE_ROW_SELECTOR}[${FILED_NATIVE_ATTR}="true"] {
        display: none !important;
      }
      [data-index] ${NATIVE_ROW_SELECTOR}[${FILED_NATIVE_ATTR}="true"] {
        display: flex !important;
        opacity: 0.42 !important;
      }
    `;
  }

  function extractConversationProjectId(rec) {
    if (!rec || typeof rec !== 'object') return OUTSIDE_OF_PROJECT_ID;
    const raw = rec.projectId
      || rec.project_id
      || rec.trajectoryMetadata?.projectId
      || rec.trajectoryMetadata?.project_id
      || rec.trajectory_metadata?.projectId
      || rec.trajectory_metadata?.project_id
      || rec.metadata?.projectId
      || rec.annotations?.projectId
      || rec.projectEnvConfig?.projectId
      || '';
    const cleaned = String(raw).trim();
    return cleaned || OUTSIDE_OF_PROJECT_ID;
  }

  function extractConversationTimestampMs(rec) {
    if (!rec || typeof rec !== 'object') return 0;
    const raw = rec.lastModifiedTime
      || rec.updatedAt
      || rec.lastUserInputTime
      || rec.createdTime
      || rec.state?.updateTime
      || rec.metadata?.createTime
      || 0;
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (raw && typeof raw === 'object' && raw.seconds !== undefined) {
      const sec = Number(raw.seconds);
      if (Number.isFinite(sec)) {
        const nanos = Number(raw.nanos || 0);
        return sec * 1000 + Math.floor((Number.isFinite(nanos) ? nanos : 0) / 1e6);
      }
    }
    const parsed = Date.parse(String(raw || ''));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function formatCompactAge(tsMs, nowMs = Date.now()) {
    if (!tsMs || !Number.isFinite(tsMs)) return '';
    const diffSec = Math.max(0, Math.floor((nowMs - tsMs) / 1000));
    if (diffSec < 60) return 'now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay}d`;
    return `${Math.floor(diffDay / 30)}mo`;
  }

  function toLowerIdSet(input) {
    if (!input) return null;
    if (input instanceof Set) {
      if (input.size === 0) return null;
      const out = new Set();
      for (const v of input) {
        if (v == null) continue;
        const s = String(v).trim();
        if (s) { out.add(s); out.add(s.toLowerCase()); }
      }
      return out.size > 0 ? out : null;
    }
    if (Array.isArray(input)) {
      if (input.length === 0) return null;
      const out = new Set();
      for (const v of input) {
        if (v == null) continue;
        const s = String(v).trim();
        if (s) { out.add(s); out.add(s.toLowerCase()); }
      }
      return out.size > 0 ? out : null;
    }
    return null;
  }

  function isHiddenConversationRecord(rec, id, opts = {}) {
    if (!rec || typeof rec !== 'object') return true;
    const archivedIds = toLowerIdSet(opts.archivedIds);
    const quarantinedIds = toLowerIdSet(opts.quarantinedIds);
    const lowerId = String(id || '').toLowerCase();
    if (archivedIds && (archivedIds.has(id) || archivedIds.has(lowerId))) return true;
    if (quarantinedIds && (quarantinedIds.has(id) || quarantinedIds.has(lowerId))) return true;
    if (rec.archived === true || rec.isArchived === true) return true;
    if (rec.annotations?.archived === true) return true;
    if (
      rec.metadata?.parentConversationId ||
      rec.trajectoryMetadata?.parentConversationId ||
      rec.parentConversationId ||
      rec.parent_conversation_id ||
      rec.parentCascadeId ||
      rec.isSubagent === true ||
      rec.subagent === true ||
      Number(rec.nestingDepth || rec.nesting_depth || 0) > 0
    ) return true;
    if (rec.deleted === true || rec.isDeleted === true) return true;
    return false;
  }

  function groupConversationsForFolders({
    summaries = {},
    projects = [],
    folderState = null,
    archivedIds = null,
    quarantinedIds = null,
    fallbackTitle = 'Untitled'
  } = {}) {
    const state = folderState && typeof folderState === 'object' ? folderState : {};
    const customFolders = Array.isArray(state.customFolders) ? state.customFolders : [];
    const overrides = (state.sessionFolderOverrides && typeof state.sessionFolderOverrides === 'object')
      ? state.sessionFolderOverrides
      : {};
    const pinnedSet = new Set(Array.isArray(state.pinnedFolderIds) ? state.pinnedFolderIds : []);
    const customById = new Map(customFolders.map((f) => [f.id, f]));

    const projMap = new Map();
    for (const p of Array.isArray(projects) ? projects : []) {
      if (!p || !p.id) continue;
      projMap.set(p.id, {
        id: p.id,
        name: String(p.name || p.id.slice(0, 8)),
        isOutsideOfProject: p.isOutsideOfProject === true || p.id === OUTSIDE_OF_PROJECT_ID,
        isCliProject: p.isCliProject === true || p.id === DEFAULT_CLI_PROJECT_ID,
        hasLocalFolders: p.hasLocalFolders === true,
        rehomeEligible: p.rehomeEligible !== false && p.id !== DEFAULT_CLI_PROJECT_ID,
        pinned: pinnedSet.has(p.id),
        directItems: [],
        subfolders: []
      });
    }
    if (!projMap.has(OUTSIDE_OF_PROJECT_ID)) {
      projMap.set(OUTSIDE_OF_PROJECT_ID, {
        id: OUTSIDE_OF_PROJECT_ID,
        name: 'Outside of project',
        isOutsideOfProject: true,
        isCliProject: false,
        hasLocalFolders: false,
        rehomeEligible: true,
        pinned: pinnedSet.has(OUTSIDE_OF_PROJECT_ID),
        directItems: [],
        subfolders: []
      });
    }

    const customNodeMap = new Map();
    for (const f of customFolders) {
      customNodeMap.set(f.id, {
        id: f.id,
        name: f.name,
        color: f.color || 'default',
        parentProjectId: f.parentProjectId || '',
        isVirtual: true,
        pinned: pinnedSet.has(f.id),
        items: []
      });
    }

    const allSessions = [];
    const filedSessionIds = new Set();
    if (summaries && typeof summaries === 'object') {
      for (const [rawKey, rec] of Object.entries(summaries)) {
        const cid = String(rec?.id || rec?.cascadeId || rawKey || '').trim();
        if (!cid || isHiddenConversationRecord(rec, cid, { archivedIds, quarantinedIds })) continue;
        const projectId = extractConversationProjectId(rec);
        const title = String(rec?.annotations?.title || rec?.summary || rec?.state?.summary || rec?.title || '').trim() || fallbackTitle;
        const statusStr = String(rec?.status || rec?.state?.runState || '').toUpperCase();
        const isRunning = statusStr.includes('RUNNING') || statusStr.includes('EXECUTING') || statusStr.includes('STREAMING');
        const pinned = rec?.annotations?.pinned === true || rec?.pinned === true;
        const updatedAtMs = extractConversationTimestampMs(rec);
        const rawOverride = String(overrides[cid] || '').trim();
        const overrideIsUnfiled = rawOverride === OUTSIDE_OF_PROJECT_ID;
        const overrideIsVirtual = Boolean(!overrideIsUnfiled && rawOverride && customById.has(rawOverride));
        const overrideIsProject = Boolean(!overrideIsUnfiled && rawOverride && !overrideIsVirtual && projMap.has(rawOverride) && rawOverride !== OUTSIDE_OF_PROJECT_ID);
        const effectiveOverride = overrideIsVirtual ? rawOverride : (overrideIsProject ? rawOverride : '');
        const effectiveProjectId = overrideIsUnfiled
          ? OUTSIDE_OF_PROJECT_ID
          : (overrideIsProject ? rawOverride : projectId);
        const isFiled = overrideIsUnfiled
          ? false
          : Boolean(effectiveOverride || (effectiveProjectId && effectiveProjectId !== OUTSIDE_OF_PROJECT_ID));
        allSessions.push({
          id: cid,
          title,
          projectId: effectiveProjectId,
          nativeProjectId: projectId,
          isRunning,
          pinned,
          updatedAtMs,
          overrideFolderId: overrideIsVirtual ? rawOverride : '',
          overrideTargetId: effectiveOverride,
          isFiled
        });
      }
    }

    allSessions.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAtMs - a.updatedAtMs;
    });

    for (const s of allSessions) {
      if (s.overrideFolderId && customNodeMap.has(s.overrideFolderId)) {
        customNodeMap.get(s.overrideFolderId).items.push(s);
        if (s.isFiled && !s.pinned) filedSessionIds.add(s.id);
        continue;
      }
      if (!s.projectId || s.projectId === OUTSIDE_OF_PROJECT_ID) {
        if (projMap.has(OUTSIDE_OF_PROJECT_ID)) {
          projMap.get(OUTSIDE_OF_PROJECT_ID).directItems.push(s);
        }
        continue;
      }
      if (!projMap.has(s.projectId)) {
        if (Array.isArray(projects) && projects.length > 0) {
          continue;
        }
        projMap.set(s.projectId, {
          id: s.projectId,
          name: s.projectId.slice(0, 8),
          isOutsideOfProject: false,
          isCliProject: s.projectId === DEFAULT_CLI_PROJECT_ID,
          hasLocalFolders: false,
          rehomeEligible: s.projectId !== DEFAULT_CLI_PROJECT_ID,
          pinned: pinnedSet.has(s.projectId),
          directItems: [],
          subfolders: []
        });
      }
      projMap.get(s.projectId).directItems.push(s);
      if (s.isFiled && !s.pinned) filedSessionIds.add(s.id);
    }

    const topVirtualFolders = [];
    for (const node of customNodeMap.values()) {
      if (node.parentProjectId && projMap.has(node.parentProjectId) && !projMap.get(node.parentProjectId).isOutsideOfProject) {
        projMap.get(node.parentProjectId).subfolders.push(node);
      } else {
        topVirtualFolders.push(node);
      }
    }

    const sortVirtual = (a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    };
    topVirtualFolders.sort(sortVirtual);

    const projectFolders = Array.from(projMap.values()).map((p) => {
      p.subfolders.sort(sortVirtual);
      const subCount = p.subfolders.reduce((sum, sf) => sum + sf.items.length, 0);
      p.totalCount = p.directItems.length + subCount;
      return p;
    });

    projectFolders.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.isOutsideOfProject !== b.isOutsideOfProject) return a.isOutsideOfProject ? 1 : -1;
      if (a.isCliProject !== b.isCliProject) return a.isCliProject ? 1 : -1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    return {
      topVirtualFolders,
      projectFolders,
      totalSessions: allSessions.length,
      filedSessionIds
    };
  }

  function findFoldersAnchor(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    const sidebarList = doc.querySelector(SIDEBAR_LIST_SELECTOR);
    if (sidebarList && sidebarList.parentElement && sidebarList.parentElement !== doc.body) {
      const parent = sidebarList.parentElement;
      const nextSib = sidebarList.nextSibling || null;
      return {
        parent,
        beforeNode: nextSib
      };
    }
    const leftSidebar = doc.querySelector('[data-testid="left-sidebar"]');
    if (leftSidebar) {
      return { parent: leftSidebar, beforeNode: leftSidebar.firstChild || null };
    }
    return null;
  }

  function createSidebarFoldersController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const getTheme = typeof options.getTheme === 'function' ? options.getTheme : () => 'dark';
    const getLang = typeof options.getLang === 'function' ? options.getLang : () => 'zh-CN';
    const getAccountScopeKey = typeof options.getAccountScopeKey === 'function' ? options.getAccountScopeKey : () => '';
    const getCurrentSessionId = typeof options.getCurrentSessionId === 'function' ? options.getCurrentSessionId : () => '';
    const getArchivedSessionIds = typeof options.getArchivedSessionIds === 'function' ? options.getArchivedSessionIds : () => null;
    const getQuarantinedSessionIds = typeof options.getQuarantinedSessionIds === 'function' ? options.getQuarantinedSessionIds : () => null;
    const invokeAction = typeof options.invokeAction === 'function' ? options.invokeAction : null;
    const onOpenRehome = typeof options.onOpenRehome === 'function' ? options.onOpenRehome : null;
    const onNavigateSession = typeof options.onNavigateSession === 'function' ? options.onNavigateSession : null;
    const readSummaries = typeof options.readSummaries === 'function' ? options.readSummaries : null;
    const onConversationAction = typeof options.onConversationAction === 'function' ? options.onConversationAction : null;

    let enabled = options.enabled !== false;
    let disposed = false;
    let mounted = false;
    let runtimeBound = false;
    let dragListenersBound = false;
    let backendDegradedReadOnly = false;
    let rootEl = null;
    let styleEl = null;
    let activeMenuEl = null;
    let activeMenuOpener = null;
    let activeDialogEl = null;
    let openerFocusEl = null;
    let noticeObj = null;
    let noticeTimer = null;
    let creatingFolderKey = '';
    let pendingNav = null;
    let reduxUnsub = null;
    let boundStore = null;
    let mountObserver = null;
    let mountBusUnsub = null;
    let scrollElBound = null;
    let isNativeListScrolling = false;
    let scrollIdleTimer = null;
    let deferredRenderAfterScroll = false;
    let renderTimer = null;
    let visibilitySyncRaf = null;
    let loadInFlight = false;
    let loadedOnce = false;
    let lastFiledSessionIds = new Set();
    let lastReduxSummariesRef = null;
    let lastRenderedCurrentSid = '';
    let lastFullRenderSig = '';
    let lastGroupedSnapshot = null;

    let editingSessionId = '';
    let editingDraft = '';
    let deferredRenderAfterEdit = false;

    let accountScopeOverride = '';
    let scopeEpoch = 0;
    let stateOpSeq = 0;
    let stateInFlightCount = 0;
    const mutationSeqBySid = new Map();
    const inFlightSessionMutations = new Map();
    let confirmedOverrides = {};
    let projects = [];
    let folderState = {
      sectionCollapsed: false,
      hideEmptyProjects: false,
      showUnassignedFolder: false,
      hideFiledFromNativeList: false,
      shareAcrossAccounts: true,
      collapsedById: { [OUTSIDE_OF_PROJECT_ID]: true },
      pinnedFolderIds: [],
      customFolders: [],
      sessionFolderOverrides: {}
    };

    let dragState = null;
    let ghostEl = null;
    let dragBannerEl = null;
    let hoverExpandTimer = null;
    let hoverExpandTargetId = '';
    let edgeScrollRaf = null;
    let suppressedClickSessionId = '';
    let suppressedClickUntil = 0;

    let refreshSpinActive = false;
    let refreshSpinStartMs = 0;
    let refreshSpinTimer = null;

    const g = typeof globalThis !== 'undefined' ? globalThis : (win || {});
    const copy = () => getCopy(getLang());
    const readClockMs = () => (win?.performance && typeof win.performance.now === 'function' ? win.performance.now() : Date.now());

    function markOwned(el) {
      if (!el || typeof el.setAttribute !== 'function') return el;
      el.setAttribute(OWNED_ATTR, 'true');
      el.setAttribute(PLUGIN_I18N_ATTR, 'true');
      return el;
    }

    function resolveEffectiveAccountScopeKey() {
      return String(accountScopeOverride || getAccountScopeKey() || '').trim();
    }

    function getScopedMirrorKey() {
      if (folderState.shareAcrossAccounts !== false) {
        return `${LOCAL_MIRROR_PREFIX}shared`;
      }
      const scope = resolveEffectiveAccountScopeKey().toLowerCase().replace(/[^a-z0-9._:@/-]+/g, '_') || 'default';
      return `${LOCAL_MIRROR_PREFIX}${scope}`;
    }

    function readLocalMirror() {
      try {
        const raw = win?.localStorage?.getItem?.(getScopedMirrorKey());
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return (parsed && typeof parsed === 'object') ? parsed : null;
      } catch {
        return null;
      }
    }

    function writeLocalMirror() {
      if (backendDegradedReadOnly) return;
      try {
        win?.localStorage?.setItem?.(getScopedMirrorKey(), JSON.stringify({
          sectionCollapsed: folderState.sectionCollapsed === true,
          hideFiledFromNativeList: folderState.hideFiledFromNativeList === true,
          hideFiledUserConfigured: folderState.hideFiledUserConfigured === true,
          hideEmptyProjects: folderState.hideEmptyProjects === true,
          shareAcrossAccounts: folderState.shareAcrossAccounts !== false,
          collapsedById: folderState.collapsedById || {},
          pinnedFolderIds: Array.isArray(folderState.pinnedFolderIds) ? folderState.pinnedFolderIds : [],
          customFolders: Array.isArray(folderState.customFolders) ? folderState.customFolders : [],
          sessionFolderOverrides: folderState.sessionFolderOverrides || {}
        }));
      } catch { }
    }

    function ensureStyles() {
      if (!doc || !doc.head) return;
      if (styleEl && styleEl.isConnected) return;
      const existing = doc.getElementById?.(STYLE_ID);
      if (existing) {
        styleEl = existing;
        return;
      }
      styleEl = doc.createElement('style');
      styleEl.id = STYLE_ID;
      styleEl.textContent = buildSidebarFoldersCss();
      doc.head.appendChild(styleEl);
    }

    function showNotice(text, opts = {}) {
      const ttlMs = typeof opts === 'number' ? opts : (Number.isFinite(opts.ttlMs) ? opts.ttlMs : 3600);
      const undoLabel = typeof opts === 'object' && opts.undoLabel ? String(opts.undoLabel) : '';
      const onUndo = typeof opts === 'object' && typeof opts.onUndo === 'function' ? opts.onUndo : null;
      const isAlert = typeof opts === 'object' && opts.alert === true;
      const cleanText = String(text || '').trim();
      noticeObj = cleanText ? { text: cleanText, undoLabel, onUndo, isAlert } : null;
      if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      if (!editingSessionId && !dragState?.active) {
        render();
      } else {
        updateNoticeNodeInPlace();
      }
      if (noticeObj && ttlMs > 0) {
        noticeTimer = setTimeout(() => {
          noticeTimer = null;
          noticeObj = null;
          if (!editingSessionId && !dragState?.active) render();
          else updateNoticeNodeInPlace();
        }, ttlMs);
      }
    }

    function updateNoticeNodeInPlace() {
      if (!rootEl) return;
      const existing = rootEl.querySelector('.ag-sf-notice');
      if (existing) {
        try { existing.remove(); } catch { }
      }
      if (!noticeObj) return;
      const node = buildNoticeElement(noticeObj);
      const header = rootEl.querySelector('.ag-sf-header');
      if (header && header.nextSibling) rootEl.insertBefore(node, header.nextSibling);
      else rootEl.appendChild(node);
    }

    function buildNoticeElement(info) {
      const notice = doc.createElement('div');
      notice.className = 'ag-sf-notice';
      notice.setAttribute('role', info.isAlert ? 'alert' : 'status');
      notice.setAttribute('aria-live', info.isAlert ? 'assertive' : 'polite');
      const txt = doc.createElement('span');
      txt.textContent = info.text;
      notice.appendChild(txt);
      if (info.onUndo) {
        const undoBtn = doc.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'ag-sf-notice-btn';
        undoBtn.textContent = info.undoLabel || copy().undoBtn;
        undoBtn.addEventListener('click', async () => {
          undoBtn.disabled = true;
          const fn = info.onUndo;
          noticeObj = null;
          if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
          try { await fn(); } catch { }
          render();
        });
        notice.appendChild(undoBtn);
      }
      return notice;
    }

    function isBatchModeActive() {
      if (!doc) return false;
      try {
        if (win?.__agSessionBatchCtrl && typeof win.__agSessionBatchCtrl.isSelectionMode === 'function') {
          if (win.__agSessionBatchCtrl.isSelectionMode() === true) return true;
        }
      } catch { }
      if (doc.querySelector?.('[data-ag-batch-mode="true"], [data-testid="ag-batch-action-dock"][data-open="true"], [data-ag-batch-sweeping="true"]')) {
        return true;
      }
      return false;
    }

    function resolveHostServices() {
      const sbr = g?.AGSidebarRecent || win?.AGSidebarRecent || null;
      if (sbr && typeof sbr.resolveRecentHostServices === 'function') {
        try {
          return sbr.resolveRecentHostServices(doc, win);
        } catch { }
      }
      return null;
    }

    function readLiveSummaries() {
      if (readSummaries) {
        try {
          const out = readSummaries();
          if (out && typeof out === 'object') return out;
        } catch { }
      }
      const svc = resolveHostServices();
      const sums = svc?.reduxStore?.getState?.()?.trajectorySummaries?.summaries;
      return (sums && typeof sums === 'object') ? sums : {};
    }

    function navigateSession(sessionId) {
      const sid = String(sessionId || '').trim();
      if (!sid) return false;
      pendingNav = null;
      if (onNavigateSession) {
        try {
          if (onNavigateSession(sid) === true) return true;
        } catch { }
      }
      const statusMod = g?.AGSidebarStatus || win?.AGSidebarStatus || null;
      if (statusMod && typeof statusMod.navigateToConversation === 'function') {
        try {
          return Boolean(statusMod.navigateToConversation(doc, win, sid, resolveHostServices()));
        } catch { }
      }
      return false;
    }

    function parseCssColorAlpha(raw) {
      const s = String(raw || '').trim().toLowerCase();
      if (!s || s === 'transparent' || s === 'none') return 0;
      const rgba = s.match(/^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/);
      if (rgba) return Number(rgba[1]) || 0;
      const slash = s.match(/\/\s*([\d.]+)\s*\)$/);
      if (slash) return Number(slash[1]) || 0;
      return 1;
    }

    function readSampledHostSidebarBg() {
      if (!doc || !win || typeof win.getComputedStyle !== 'function') return '';
      const listEl = doc.querySelector?.(SIDEBAR_LIST_SELECTOR) || null;
      const candidates = [
        rootEl?.closest?.('[data-sidebar="sidebar"], [data-testid="left-sidebar"], aside') || null,
        listEl?.closest?.('[data-sidebar="sidebar"], [data-testid="left-sidebar"], aside') || null,
        listEl?.parentElement || null,
        doc.body || null
      ];
      for (let i = 0; i < candidates.length; i += 1) {
        const node = candidates[i];
        if (!node || node.isConnected === false) continue;
        try {
          const bg = String(win.getComputedStyle(node)?.backgroundColor || '').trim();
          if (parseCssColorAlpha(bg) >= 0.85) return bg;
        } catch { }
      }
      return '';
    }

    function syncFloatingThemeTokens(targetEl) {
      if (!targetEl || !targetEl.style || !doc) return;
      try {
        const htmlEl = doc.documentElement || null;
        const meterEl = doc.getElementById?.('ag-context-meter') || null;
        const htmlCs = (htmlEl && win && typeof win.getComputedStyle === 'function')
          ? win.getComputedStyle(htmlEl)
          : null;
        const meterCs = (meterEl && win && typeof win.getComputedStyle === 'function')
          ? win.getComputedStyle(meterEl)
          : null;
        let customPanelVal = '';
        for (let i = 0; i < MIRRORED_THEME_VARS.length; i += 1) {
          const name = MIRRORED_THEME_VARS[i];
          const val = String(
            htmlCs?.getPropertyValue?.(name)
            || htmlEl?.style?.getPropertyValue?.(name)
            || meterCs?.getPropertyValue?.(name)
            || meterEl?.style?.getPropertyValue?.(name)
            || ''
          ).trim();
          if (val) {
            targetEl.style.setProperty(name, val);
            if (name === '--ag-custom-panel-bg') customPanelVal = val;
          } else {
            targetEl.style.removeProperty(name);
          }
        }
        let effectiveTheme = String(getTheme() || 'dark') === 'light' ? 'light' : 'dark';
        if (customPanelVal) {
          const popTone = String(htmlEl?.getAttribute?.('data-ag-popover-tone') || '').trim().toLowerCase();
          if (popTone === 'light' || popTone === 'dark') effectiveTheme = popTone;
          targetEl.setAttribute('data-surface-source', 'custom-panel');
          targetEl.style.removeProperty('--ag-sf-sampled-host-bg');
        } else {
          targetEl.setAttribute('data-surface-source', 'host-theme');
          const sampledHostBg = readSampledHostSidebarBg();
          if (sampledHostBg) {
            targetEl.style.setProperty('--ag-sf-sampled-host-bg', sampledHostBg);
          } else {
            targetEl.style.removeProperty('--ag-sf-sampled-host-bg');
          }
        }
        targetEl.setAttribute('data-theme', effectiveTheme);
      } catch { }
    }

    function closeMenu(restoreFocus = false) {
      if (activeMenuEl) {
        try { activeMenuEl.remove(); } catch { }
        activeMenuEl = null;
      }
      if (restoreFocus && activeMenuOpener) {
        let focusTarget = activeMenuOpener;
        if (focusTarget.isConnected === false && focusTarget.getAttribute?.('data-ag-sf-options') === 'true') {
          focusTarget = rootEl?.querySelector?.('[data-ag-sf-options="true"]') || focusTarget;
        }
        if (focusTarget && typeof focusTarget.focus === 'function') {
          try { focusTarget.focus(); } catch { }
        }
      }
      activeMenuOpener = null;
    }

    function closeDialog(restoreFocus = true) {
      if (activeDialogEl) {
        try { activeDialogEl.remove(); } catch { }
        activeDialogEl = null;
      }
      if (restoreFocus && openerFocusEl && typeof openerFocusEl.focus === 'function') {
        try { openerFocusEl.focus(); } catch { }
      }
      openerFocusEl = null;
    }

    function onDocKeydown(ev) {
      if (ev.key === 'Escape') {
        if (dragState?.active) {
          ev.preventDefault();
          ev.stopPropagation();
          cancelPointerDrag();
          return;
        }
        if (activeDialogEl) {
          ev.stopPropagation();
          closeDialog(true);
        } else if (activeMenuEl) {
          ev.stopPropagation();
          closeMenu(true);
        }
      }
    }

    function onDocPointerDownMenuClose(ev) {
      if (activeMenuEl && !activeMenuEl.contains(ev.target)) {
        closeMenu(false);
      }
    }

    function onThemePaletteChange() {
      const theme = String(getTheme() || 'dark');
      if (rootEl) rootEl.setAttribute('data-theme', theme);
      if (activeMenuEl) syncFloatingThemeTokens(activeMenuEl);
      if (activeDialogEl) syncFloatingThemeTokens(activeDialogEl);
      if (ghostEl) syncFloatingThemeTokens(ghostEl);
    }

    function syncReduxSubscription() {
      if (disposed || !enabled) return;
      const svc = resolveHostServices();
      const store = svc?.reduxStore || null;
      if (store === boundStore) return;
      if (reduxUnsub) {
        try { reduxUnsub(); } catch { }
        reduxUnsub = null;
      }
      boundStore = store;
      if (store && typeof store.subscribe === 'function') {
        try {
          reduxUnsub = store.subscribe(() => {
            if (disposed || !enabled) return;
            if (doc?.hidden) return;
            const liveSums = readLiveSummaries();
            if (pendingNav) {
              if (liveSums && Object.hasOwn(liveSums, pendingNav.id)) {
                const targetId = pendingNav.id;
                const age = Date.now() - pendingNav.startedAt;
                pendingNav = null;
                if (age < 10000) {
                  navigateSession(targetId);
                }
              }
            }
            if (editingSessionId || dragState?.active) {
              deferredRenderAfterEdit = true;
              return;
            }
            const curSid = String(getCurrentSessionId() || '').trim();
            if (liveSums === lastReduxSummariesRef && curSid === lastRenderedCurrentSid) {
              return;
            }
            if (liveSums === lastReduxSummariesRef && curSid !== lastRenderedCurrentSid && patchActiveRowInPlace(curSid)) {
              lastRenderedCurrentSid = curSid;
              return;
            }
            lastReduxSummariesRef = liveSums;
            scheduleRender(280);
          });
        } catch { }
      }
    }

    function patchActiveRowInPlace(nextSid) {
      if (!rootEl || rootEl.isConnected === false) return false;
      const prevRows = rootEl.querySelectorAll?.('.ag-sf-conv-row.is-active') || [];
      for (const r of prevRows) {
        if (r.getAttribute(CONV_ROW_ATTR) !== nextSid) {
          r.classList.remove('is-active');
        }
      }
      if (nextSid) {
        const rows = rootEl.querySelectorAll?.(`[${CONV_ROW_ATTR}]`) || [];
        for (const r of rows) {
          if (r.getAttribute(CONV_ROW_ATTR) === nextSid) {
            r.classList.add('is-active');
          }
        }
      }
      return true;
    }

    function scheduleRender(delayMs = 90) {
      if (disposed || !enabled) return;
      if (editingSessionId || dragState?.active) {
        deferredRenderAfterEdit = true;
        return;
      }
      if (isNativeListScrolling) {
        deferredRenderAfterScroll = true;
        return;
      }
      if (renderTimer) return;
      renderTimer = setTimeout(() => {
        renderTimer = null;
        if (disposed || !enabled || editingSessionId || dragState?.active) return;
        if (isNativeListScrolling) {
          deferredRenderAfterScroll = true;
          return;
        }
        render();
      }, delayMs);
    }

    function scheduleVisibilitySync() {
      if (disposed || !enabled || visibilitySyncRaf) return;
      if (folderState.sectionCollapsed === true || folderState.hideFiledFromNativeList !== true || lastFiledSessionIds.size === 0) {
        return;
      }
      const raf = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame.bind(win)
        : (fn) => setTimeout(fn, 16);
      visibilitySyncRaf = raf(() => {
        visibilitySyncRaf = null;
        if (!disposed && enabled) {
          syncNativeRowsVisibility(lastFiledSessionIds);
        }
      });
    }

    function isLegacyLocalOnlyOverride(val) {
      const s = String(val || '').trim();
      return Boolean(s && !/^fld_[a-z0-9]{6,32}$/i.test(s));
    }

    function mergeServerStatePreservingInFlight(serverState, opts = {}) {
      if (!serverState || typeof serverState !== 'object') return;
      const isLegacyServerState = !Object.hasOwn(serverState, 'hideFiledFromNativeList');
      const serverOverrides = (serverState.sessionFolderOverrides && typeof serverState.sessionFolderOverrides === 'object')
        ? { ...serverState.sessionFolderOverrides }
        : {};
      const nextConfirmed = { ...serverOverrides };
      if (isLegacyServerState) {
        const clearedSid = String(opts.clearedSid || '').trim();
        for (const [k, v] of Object.entries(confirmedOverrides)) {
          if (k === clearedSid) continue;
          if (!Object.hasOwn(nextConfirmed, k) && isLegacyLocalOnlyOverride(v)) {
            nextConfirmed[k] = v;
          }
        }
        if (opts.legacyMirrorOverrides && typeof opts.legacyMirrorOverrides === 'object') {
          for (const [k, v] of Object.entries(opts.legacyMirrorOverrides)) {
            if (k === clearedSid) continue;
            if (!Object.hasOwn(nextConfirmed, k) && isLegacyLocalOnlyOverride(v)) {
              nextConfirmed[k] = v;
            }
          }
        }
      }
      confirmedOverrides = nextConfirmed;
      const mergedOverrides = { ...nextConfirmed };
      for (const [pendingSid, pendingTarget] of inFlightSessionMutations.entries()) {
        if (pendingTarget) mergedOverrides[pendingSid] = pendingTarget;
        else delete mergedOverrides[pendingSid];
      }
      const preservePrefs = opts.forceApplyServerState === true
        ? false
        : (opts.preserveLocalPrefs === true || stateInFlightCount > 0);
      const nextHideFiled = opts.explicitHideFiled !== undefined
        ? opts.explicitHideFiled === true
        : (preservePrefs
          ? folderState.hideFiledFromNativeList === true
          : (typeof serverState.hideFiledFromNativeList === 'boolean'
            ? serverState.hideFiledFromNativeList === true
            : folderState.hideFiledFromNativeList === true));
      const nextShareAcrossAccounts = opts.explicitShareAcrossAccounts !== undefined
        ? opts.explicitShareAcrossAccounts !== false
        : (preservePrefs
          ? folderState.shareAcrossAccounts !== false
          : (typeof serverState.shareAcrossAccounts === 'boolean'
            ? serverState.shareAcrossAccounts !== false
            : folderState.shareAcrossAccounts !== false));
      folderState = {
        ...folderState,
        ...(preservePrefs ? {} : {
          sectionCollapsed: serverState.sectionCollapsed === true,
          hideEmptyProjects: serverState.hideEmptyProjects === true,
          collapsedById: (serverState.collapsedById && typeof serverState.collapsedById === 'object')
            ? { ...serverState.collapsedById }
            : folderState.collapsedById,
          pinnedFolderIds: Array.isArray(serverState.pinnedFolderIds) ? [...serverState.pinnedFolderIds] : folderState.pinnedFolderIds
        }),
        customFolders: Array.isArray(serverState.customFolders) ? [...serverState.customFolders] : folderState.customFolders,
        sessionFolderOverrides: mergedOverrides,
        showUnassignedFolder: false,
        hideFiledFromNativeList: nextHideFiled,
        shareAcrossAccounts: nextShareAcrossAccounts
      };
    }

    async function callBackend(payload) {
      if (!invokeAction) return { ok: false, error: 'backend_unavailable' };
      const scopeKey = resolveEffectiveAccountScopeKey();
      const req = {
        ...payload,
        ...(scopeKey ? { accountScopeKey: scopeKey } : {})
      };
      try {
        const res = await invokeAction(req);
        return (res && typeof res === 'object') ? res : { ok: false, error: 'invalid_response' };
      } catch (err) {
        return { ok: false, error: err?.message || 'invoke_failed' };
      }
    }

    function syncRefreshButtonDom(targetBtn = null) {
      const btn = targetBtn || rootEl?.querySelector?.('[data-ag-sf-refresh="true"]') || null;
      if (!btn) return;
      const svg = btn.querySelector?.('svg') || null;
      if (refreshSpinActive) {
        btn.classList.add('is-refreshing');
        btn.setAttribute('aria-busy', 'true');
        if (svg && svg.style) {
          const elapsed = Math.max(0, readClockMs() - refreshSpinStartMs);
          const phase = Math.round(elapsed % REFRESH_SPIN_CYCLE_MS);
          svg.style.animationDelay = phase > 0 ? `-${phase}ms` : '';
        }
      } else {
        btn.classList.remove('is-refreshing');
        btn.removeAttribute('aria-busy');
        if (svg && svg.style) {
          svg.style.animationDelay = '';
        }
      }
    }

    function stopRefreshSpinNow() {
      if (refreshSpinTimer) {
        clearTimeout(refreshSpinTimer);
        refreshSpinTimer = null;
      }
      refreshSpinActive = false;
      refreshSpinStartMs = 0;
      syncRefreshButtonDom();
    }

    function scheduleRefreshSpinCheck() {
      if (!refreshSpinActive || disposed) return;
      if (refreshSpinTimer) {
        clearTimeout(refreshSpinTimer);
        refreshSpinTimer = null;
      }
      const elapsed = Math.max(0, readClockMs() - refreshSpinStartMs);
      const completedCycles = Math.floor(elapsed / REFRESH_SPIN_CYCLE_MS);
      if (!loadInFlight && completedCycles >= 1) {
        stopRefreshSpinNow();
        return;
      }
      const nextBoundaryMs = (Math.max(1, completedCycles + (loadInFlight ? 1 : 0))) * REFRESH_SPIN_CYCLE_MS;
      const waitMs = Math.max(4, Math.ceil(nextBoundaryMs - elapsed));
      refreshSpinTimer = setTimeout(() => {
        refreshSpinTimer = null;
        if (disposed || !refreshSpinActive) return;
        scheduleRefreshSpinCheck();
      }, waitMs);
    }

    function triggerHeaderRefresh() {
      if (disposed || !enabled) return;
      if (!refreshSpinActive) {
        refreshSpinActive = true;
        refreshSpinStartMs = readClockMs();
      }
      syncRefreshButtonDom();
      scheduleRefreshSpinCheck();
      void loadFromBackend();
    }

    async function handleRestoreFromBackup() {
      if (disposed || !invokeAction) return false;
      const reqEpoch = scopeEpoch;
      const res = await callBackend({ action: 'restore_from_backup' });
      if (disposed || reqEpoch !== scopeEpoch) return false;
      if (res.ok && res.state) {
        backendDegradedReadOnly = false;
        loadedOnce = true;
        if (Array.isArray(res.projects)) projects = res.projects;
        mergeServerStatePreservingInFlight(res.state, { forceApplyServerState: true });
        writeLocalMirror();
        render({ force: true });
        showNotice(copy().restoredBackupToast, 3000);
        return true;
      }
      showNotice(formatCopy(copy().loadFailed, { err: res.error || res.code || 'unknown' }), { alert: true });
      return false;
    }

    async function loadFromBackend() {
      if (disposed || !enabled || loadInFlight || !invokeAction) {
        if (refreshSpinActive) scheduleRefreshSpinCheck();
        return;
      }
      loadInFlight = true;
      const reqEpoch = scopeEpoch;
      const res = await callBackend({ action: 'load' });
      loadInFlight = false;
      if (disposed || !enabled || reqEpoch !== scopeEpoch) {
        if (refreshSpinActive) stopRefreshSpinNow();
        return;
      }
      if (res.ok) {
        backendDegradedReadOnly = false;
        loadedOnce = true;
        if (Array.isArray(res.projects)) projects = res.projects;
        const mirror = readLocalMirror();
        if (res.state && typeof res.state === 'object') {
          const isLegacyBackend = !Object.hasOwn(res.state, 'hideFiledFromNativeList');
          mergeServerStatePreservingInFlight(res.state, {
            ...(isLegacyBackend ? {
              explicitHideFiled: mirror?.hideFiledFromNativeList === true,
              legacyMirrorOverrides: mirror?.sessionFolderOverrides || null
            } : {})
          });
          writeLocalMirror();
        }
        render({ force: true });
      } else {
        backendDegradedReadOnly = true;
        if (!loadedOnce) {
          const mirror = readLocalMirror();
          if (mirror) {
            const safeCustomFolders = Array.isArray(mirror.customFolders)
              ? mirror.customFolders.filter((f) => f && typeof f.id === 'string' && f.id && typeof f.name === 'string' && f.name)
              : [];
            folderState = {
              ...folderState,
              sectionCollapsed: mirror.sectionCollapsed === true,
              hideFiledFromNativeList: mirror.hideFiledUserConfigured === true ? mirror.hideFiledFromNativeList === true : false,
              hideEmptyProjects: mirror.hideEmptyProjects === true,
              shareAcrossAccounts: mirror.shareAcrossAccounts !== false,
              collapsedById: (mirror.collapsedById && typeof mirror.collapsedById === 'object')
                ? { ...mirror.collapsedById }
                : folderState.collapsedById,
              pinnedFolderIds: Array.isArray(mirror.pinnedFolderIds) ? [...mirror.pinnedFolderIds] : [],
              customFolders: safeCustomFolders,
              sessionFolderOverrides: (mirror.sessionFolderOverrides && typeof mirror.sessionFolderOverrides === 'object')
                ? { ...mirror.sessionFolderOverrides }
                : {}
            };
            render({ force: true });
          }
          showNotice(
            formatCopy(copy().loadFailed, { err: res.error || res.code || 'unknown' }),
            res.backupAvailable === true
              ? { ttlMs: 12000, alert: true, undoLabel: copy().restoreBackupBtn, onUndo: () => handleRestoreFromBackup() }
              : { alert: true }
          );
        }
      }
      if (refreshSpinActive) {
        scheduleRefreshSpinCheck();
      }
    }

    function guardWritableOrNotice() {
      if (!backendDegradedReadOnly) return true;
      showNotice(copy().readOnlyDegradedNotice, { ttlMs: 5000, alert: true });
      return false;
    }

    async function savePartialState(patch, opts = {}) {
      if (!guardWritableOrNotice()) return;
      const skipRender = opts && opts.skipRender === true;
      const isScopeModeToggle = Object.hasOwn(patch, 'shareAcrossAccounts');
      const reqEpoch = scopeEpoch;
      const mySeq = ++stateOpSeq;
      stateInFlightCount += 1;
      const prevValues = {};
      if (Object.hasOwn(patch, 'sectionCollapsed')) {
        prevValues.sectionCollapsed = folderState.sectionCollapsed;
        folderState.sectionCollapsed = patch.sectionCollapsed;
      }
      if (Object.hasOwn(patch, 'hideEmptyProjects')) {
        prevValues.hideEmptyProjects = folderState.hideEmptyProjects;
        folderState.hideEmptyProjects = patch.hideEmptyProjects;
      }
      if (Object.hasOwn(patch, 'hideFiledFromNativeList')) {
        prevValues.hideFiledFromNativeList = folderState.hideFiledFromNativeList;
        folderState.hideFiledFromNativeList = patch.hideFiledFromNativeList;
      }
      if (isScopeModeToggle) {
        prevValues.shareAcrossAccounts = folderState.shareAcrossAccounts;
        folderState.shareAcrossAccounts = patch.shareAcrossAccounts !== false;
      }
      if (patch.collapsedPatch) {
        prevValues.collapsedPatch = {};
        for (const k of Object.keys(patch.collapsedPatch)) {
          prevValues.collapsedPatch[k] = Object.hasOwn(folderState.collapsedById, k)
            ? folderState.collapsedById[k]
            : undefined;
        }
        folderState.collapsedById = { ...folderState.collapsedById, ...patch.collapsedPatch };
      }
      if (typeof patch.togglePinId === 'string') {
        const idx = folderState.pinnedFolderIds.indexOf(patch.togglePinId);
        prevValues.togglePinWasPinned = idx >= 0;
        if (idx >= 0) folderState.pinnedFolderIds.splice(idx, 1);
        else folderState.pinnedFolderIds.push(patch.togglePinId);
      }
      writeLocalMirror();
      if (!skipRender) {
        render();
      }
      if (!invokeAction) {
        stateInFlightCount = Math.max(0, stateInFlightCount - 1);
        return;
      }
      const res = await callBackend({ action: 'save_state', ...patch });
      stateInFlightCount = Math.max(0, stateInFlightCount - 1);
      if (disposed || reqEpoch !== scopeEpoch) return;
      if (res.ok && res.state) {
        mergeServerStatePreservingInFlight(res.state, {
          forceApplyServerState: isScopeModeToggle,
          preserveLocalPrefs: isScopeModeToggle ? false : (mySeq !== stateOpSeq),
          explicitHideFiled: Object.hasOwn(patch, 'hideFiledFromNativeList') ? patch.hideFiledFromNativeList : undefined,
          explicitShareAcrossAccounts: isScopeModeToggle ? patch.shareAcrossAccounts : undefined
        });
        writeLocalMirror();
        if (!skipRender) {
          render();
        }
      } else if (!res.ok) {
        if (mySeq === stateOpSeq) {
          if (Object.hasOwn(prevValues, 'sectionCollapsed')) folderState.sectionCollapsed = prevValues.sectionCollapsed;
          if (Object.hasOwn(prevValues, 'hideEmptyProjects')) folderState.hideEmptyProjects = prevValues.hideEmptyProjects;
          if (Object.hasOwn(prevValues, 'hideFiledFromNativeList')) folderState.hideFiledFromNativeList = prevValues.hideFiledFromNativeList;
          if (Object.hasOwn(prevValues, 'shareAcrossAccounts')) folderState.shareAcrossAccounts = prevValues.shareAcrossAccounts;
          if (prevValues.collapsedPatch) {
            const restored = { ...folderState.collapsedById };
            for (const [k, v] of Object.entries(prevValues.collapsedPatch)) {
              if (v === undefined) delete restored[k];
              else restored[k] = v;
            }
            folderState.collapsedById = restored;
          }
          if (typeof patch.togglePinId === 'string') {
            const curIdx = folderState.pinnedFolderIds.indexOf(patch.togglePinId);
            if (prevValues.togglePinWasPinned && curIdx < 0) folderState.pinnedFolderIds.push(patch.togglePinId);
            else if (!prevValues.togglePinWasPinned && curIdx >= 0) folderState.pinnedFolderIds.splice(curIdx, 1);
          }
        }
        writeLocalMirror();
        render();
        showNotice(formatCopy(copy().saveFailed, { err: res.error || 'error' }), { alert: true });
      }
    }

    async function handleCreateConversation(projectId, folderId, key) {
      if (creatingFolderKey) return;
      const t = copy();
      const reqEpoch = scopeEpoch;
      creatingFolderKey = key;
      render();
      const res = await callBackend({
        action: 'create_conversation',
        projectId: projectId || OUTSIDE_OF_PROJECT_ID,
        ...(folderId ? { folderId } : {})
      });
      creatingFolderKey = '';
      if (disposed || reqEpoch !== scopeEpoch) return;
      if (!res.ok || !res.conversationId) {
        showNotice(formatCopy(t.createFailed, { err: res.error || res.code || 'error' }), { ttlMs: 5000, alert: true });
        render();
        return;
      }
      if (res.state) {
        mergeServerStatePreservingInFlight(res.state, { preserveLocalPrefs: true });
        writeLocalMirror();
      }
      if (folderId && res.assigned === false) {
        showNotice(formatCopy(t.createdNotAssigned, { err: res.assignError || 'error' }), { ttlMs: 5000, alert: true });
      } else {
        showNotice(t.createdToast, 2500);
      }
      const newId = res.conversationId;
      const sums = readLiveSummaries();
      if (sums && Object.hasOwn(sums, newId)) {
        navigateSession(newId);
      } else {
        pendingNav = { id: newId, startedAt: Date.now() };
        navigateSession(newId);
      }
      render();
    }

    async function assignSessionToFolder(sessionId, targetId, targetName = '', opts = {}) {
      if (!guardWritableOrNotice()) return false;
      const sid = String(sessionId || '').trim();
      const tid = String(targetId || '').trim();
      if (!sid || !tid) return false;
      const reqEpoch = scopeEpoch;
      const seq = (mutationSeqBySid.get(sid) || 0) + 1;
      mutationSeqBySid.set(sid, seq);
      inFlightSessionMutations.set(sid, tid);

      const prevOverride = Object.hasOwn(confirmedOverrides, sid)
        ? confirmedOverrides[sid]
        : (Object.hasOwn(folderState.sessionFolderOverrides, sid) ? folderState.sessionFolderOverrides[sid] : '');
      const nativeProjId = extractConversationProjectId(readLiveSummaries()?.[sid]);
      const restoringNativeProject = Boolean(nativeProjId && nativeProjId !== OUTSIDE_OF_PROJECT_ID && tid === nativeProjId);
      const needsExpandPersist = folderState.collapsedById[tid] === true || opts.forceExpand === true;
      if (restoringNativeProject) {
        const cleaned = { ...folderState.sessionFolderOverrides };
        delete cleaned[sid];
        folderState.sessionFolderOverrides = cleaned;
        inFlightSessionMutations.set(sid, null);
      } else {
        folderState.sessionFolderOverrides = { ...folderState.sessionFolderOverrides, [sid]: tid };
      }
      if (needsExpandPersist) {
        folderState.collapsedById = { ...folderState.collapsedById, [tid]: false };
      }

      const resolvedName = targetName
        || folderState.customFolders.find((f) => f.id === tid)?.name
        || projects.find((p) => p.id === tid)?.name
        || '';

      const undoAction = opts.skipUndo ? null : async () => {
        const undoOk = prevOverride
          ? await assignSessionToFolder(sid, prevOverride, '', { skipUndo: true, silent: true })
          : await unassignSession(sid, { announce: false, skipUndo: true });
        if (undoOk) showNotice(copy().undoneToast, 2000);
      };

      if (resolvedName && opts.silent !== true) {
        showNotice(
          formatCopy(folderState.hideFiledFromNativeList === true ? copy().assignedToastHidden : copy().assignedToast, { name: resolvedName }),
          { ttlMs: 4800, undoLabel: copy().undoBtn, onUndo: undoAction }
        );
      } else {
        render();
      }

      if (!invokeAction) {
        inFlightSessionMutations.delete(sid);
        if (restoringNativeProject) delete confirmedOverrides[sid];
        else confirmedOverrides[sid] = tid;
        writeLocalMirror();
        return true;
      }
      const res = restoringNativeProject
        ? await callBackend({ action: 'unassign_session', cascadeId: sid })
        : await callBackend({ action: 'assign_session', cascadeId: sid, folderId: tid });
      if (disposed || reqEpoch !== scopeEpoch) return false;
      if (mutationSeqBySid.get(sid) !== seq) return res.ok === true;
      inFlightSessionMutations.delete(sid);
      if (res.ok && res.state) {
        if (restoringNativeProject) delete confirmedOverrides[sid];
        mergeServerStatePreservingInFlight(res.state, {
          preserveLocalPrefs: true,
          ...(restoringNativeProject ? { clearedSid: sid } : {})
        });
        if (needsExpandPersist) {
          folderState.collapsedById = { ...folderState.collapsedById, [tid]: false };
          void savePartialState({ collapsedPatch: { [tid]: false } });
        }
        writeLocalMirror();
        render();
        return true;
      }
      if (res.code === 'ERR_INVALID_FOLDER_ID' && (tid === OUTSIDE_OF_PROJECT_ID || projects.some((p) => p.id === tid && !p.isOutsideOfProject))) {
        confirmedOverrides[sid] = tid;
        writeLocalMirror();
        return true;
      }
      const reverted = { ...folderState.sessionFolderOverrides };
      if (prevOverride) reverted[sid] = prevOverride;
      else delete reverted[sid];
      folderState.sessionFolderOverrides = reverted;
      writeLocalMirror();
      render();
      showNotice(formatCopy(copy().saveFailed, { err: res.error || res.code || 'error' }), { ttlMs: 4500, alert: true });
      return false;
    }

    async function unassignSession(sessionId, opts = {}) {
      if (!guardWritableOrNotice()) return false;
      const announce = typeof opts === 'boolean' ? opts : opts.announce === true;
      const skipUndo = typeof opts === 'object' && opts.skipUndo === true;
      const sid = String(sessionId || '').trim();
      if (!sid) return false;
      const reqEpoch = scopeEpoch;
      const seq = (mutationSeqBySid.get(sid) || 0) + 1;
      mutationSeqBySid.set(sid, seq);
      inFlightSessionMutations.set(sid, null);

      const prevOverride = Object.hasOwn(confirmedOverrides, sid)
        ? confirmedOverrides[sid]
        : (Object.hasOwn(folderState.sessionFolderOverrides, sid) ? folderState.sessionFolderOverrides[sid] : '');
      const nativeProjId = extractConversationProjectId(readLiveSummaries()?.[sid]);
      const isNativeProjectSession = Boolean(nativeProjId && nativeProjId !== OUTSIDE_OF_PROJECT_ID);
      const nextOverrides = { ...folderState.sessionFolderOverrides };
      if (isNativeProjectSession) {
        nextOverrides[sid] = OUTSIDE_OF_PROJECT_ID;
        inFlightSessionMutations.set(sid, OUTSIDE_OF_PROJECT_ID);
      } else {
        delete nextOverrides[sid];
        inFlightSessionMutations.set(sid, null);
      }
      folderState.sessionFolderOverrides = nextOverrides;

      const undoTargetId = prevOverride || (isNativeProjectSession ? nativeProjId : '');
      if (announce) {
        const undoAction = (!skipUndo && undoTargetId) ? async () => {
          const undoOk = await assignSessionToFolder(sid, undoTargetId, '', { skipUndo: true, silent: true });
          if (undoOk) showNotice(copy().undoneToast, 2000);
        } : null;
        showNotice(copy().removedToast, { ttlMs: 4500, undoLabel: copy().undoBtn, onUndo: undoAction });
      } else {
        render();
      }

      if (!invokeAction) {
        inFlightSessionMutations.delete(sid);
        if (isNativeProjectSession) confirmedOverrides[sid] = OUTSIDE_OF_PROJECT_ID;
        else delete confirmedOverrides[sid];
        writeLocalMirror();
        return true;
      }
      const res = isNativeProjectSession
        ? await callBackend({ action: 'assign_session', cascadeId: sid, folderId: OUTSIDE_OF_PROJECT_ID })
        : await callBackend({ action: 'unassign_session', cascadeId: sid });
      if (disposed || reqEpoch !== scopeEpoch) return false;
      if (mutationSeqBySid.get(sid) !== seq) return res.ok === true;
      inFlightSessionMutations.delete(sid);
      if (res.ok && res.state) {
        if (!isNativeProjectSession) delete confirmedOverrides[sid];
        mergeServerStatePreservingInFlight(res.state, {
          preserveLocalPrefs: true,
          ...(!isNativeProjectSession ? { clearedSid: sid } : {})
        });
        writeLocalMirror();
        render();
        return true;
      }
      if (isNativeProjectSession && res.code === 'ERR_INVALID_FOLDER_ID') {
        confirmedOverrides[sid] = OUTSIDE_OF_PROJECT_ID;
        writeLocalMirror();
        return true;
      }
      const reverted = { ...folderState.sessionFolderOverrides };
      if (prevOverride) reverted[sid] = prevOverride;
      else delete reverted[sid];
      folderState.sessionFolderOverrides = reverted;
      writeLocalMirror();
      render();
      showNotice(formatCopy(copy().saveFailed, { err: res.error || res.code || 'error' }), { ttlMs: 4500, alert: true });
      return false;
    }

    async function purgeDeletedSessionOverrides(rawIds) {
      const list = Array.isArray(rawIds) ? rawIds : [rawIds];
      const targetIds = [];
      const seen = new Set();
      for (const raw of list) {
        const sid = String(raw || '').trim();
        if (!sid || seen.has(sid)) continue;
        seen.add(sid);
        if (
          Object.hasOwn(folderState.sessionFolderOverrides, sid)
          || Object.hasOwn(confirmedOverrides, sid)
          || inFlightSessionMutations.has(sid)
        ) {
          targetIds.push(sid);
        }
      }
      if (targetIds.length === 0) return true;
      const nextOverrides = { ...folderState.sessionFolderOverrides };
      for (const sid of targetIds) {
        delete nextOverrides[sid];
        delete confirmedOverrides[sid];
        inFlightSessionMutations.delete(sid);
      }
      folderState.sessionFolderOverrides = nextOverrides;
      writeLocalMirror();
      if (backendDegradedReadOnly || !invokeAction) return true;
      const reqEpoch = scopeEpoch;
      const res = await callBackend({ action: 'prune_sessions', sessionIds: targetIds });
      if (disposed || reqEpoch !== scopeEpoch) return false;
      if (res.ok && res.state) {
        mergeServerStatePreservingInFlight(res.state, { preserveLocalPrefs: true });
        writeLocalMirror();
        render({ force: true });
        return true;
      }
      if (res.code === 'ERR_UNSUPPORTED_FOLDER_ACTION') {
        for (const sid of targetIds) {
          const singleRes = await callBackend({ action: 'unassign_session', cascadeId: sid });
          if (disposed || reqEpoch !== scopeEpoch) return false;
          if (singleRes.ok && singleRes.state) {
            mergeServerStatePreservingInFlight(singleRes.state, { preserveLocalPrefs: true, clearedSid: sid });
          }
        }
        writeLocalMirror();
        render({ force: true });
        return true;
      }
      return false;
    }

    async function copyTextToClipboard(text) {
      const value = String(text || '');
      if (!value) return false;
      try {
        if (win?.navigator?.clipboard?.writeText) {
          await win.navigator.clipboard.writeText(value);
          return true;
        }
      } catch { }
      try {
        if (!doc || !doc.body) return false;
        const ta = doc.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        doc.body.appendChild(ta);
        ta.select();
        const ok = doc.execCommand?.('copy');
        ta.remove();
        return Boolean(ok);
      } catch {
        return false;
      }
    }

    async function runHostConversationAction(actionKey, session, rowEl = null) {
      const t = copy();
      if (onConversationAction) {
        try {
          const customRes = await onConversationAction(actionKey, session, rowEl);
          if (customRes !== undefined) return customRes;
        } catch (err) {
          showNotice(formatCopy(t.actionFailed, { err: err?.message || 'error' }), { alert: true });
          return { ok: false, error: err?.message || 'error' };
        }
      }
      const sbr = g?.AGSidebarRecent || win?.AGSidebarRecent || null;
      if (!sbr || typeof sbr.executeRecentHostNativeAction !== 'function') {
        showNotice(t.actionUnavailable, { alert: true });
        return { ok: false, error: 'host_action_unavailable' };
      }
      try {
        const res = await sbr.executeRecentHostNativeAction(
          actionKey,
          { sessionId: session.id, row: rowEl || null },
          { document: doc, window: win }
        );
        if (!res || res.ok === false || res.invoked === false) {
          showNotice(formatCopy(t.actionFailed, { err: res?.reason || t.actionUnavailable }), { alert: true });
          return { ok: false, ...(res || {}) };
        }
        return res;
      } catch (err) {
        showNotice(formatCopy(t.actionFailed, { err: err?.message || 'error' }), { alert: true });
        return { ok: false, error: err?.message || 'error' };
      }
    }

    async function commitInlineRename(session, nextTitle) {
      const t = copy();
      const trimmed = String(nextTitle || '').replace(/[\r\n]+/g, ' ').trim();
      if (!trimmed || trimmed === session.title) {
        return { ok: true, skipped: true };
      }
      if (onConversationAction) {
        const customRes = await onConversationAction('rename', session, { title: trimmed });
        if (customRes !== undefined) return customRes;
      }
      const sbr = g?.AGSidebarRecent || win?.AGSidebarRecent || null;
      const services = resolveHostServices();
      if (!sbr || typeof sbr.invokeAgentUpdateConversationAnnotations !== 'function' || !services?.agentService) {
        return { ok: false, error: t.actionUnavailable };
      }
      try {
        const ok = await sbr.invokeAgentUpdateConversationAnnotations(
          services.agentService,
          session.id,
          { title: trimmed }
        );
        if (!ok) return { ok: false, error: t.actionUnavailable };
        if (typeof sbr.applyOptimisticReduxAnnotation === 'function' && services.reduxStore) {
          sbr.applyOptimisticReduxAnnotation(services.reduxStore, session.id, { title: trimmed });
        }
        return { ok: true, title: trimmed };
      } catch (err) {
        return { ok: false, error: err?.message || 'rename_failed' };
      }
    }

    function startInlineRename(session, rowEl) {
      if (!doc || !session) return;
      closeMenu(false);
      let liveRow = (rowEl && rowEl.isConnected !== false) ? rowEl : null;
      if (!liveRow && rootEl) {
        const rows = rootEl.querySelectorAll(`[${CONV_ROW_ATTR}]`);
        for (const r of rows) {
          if (r.getAttribute(CONV_ROW_ATTR) === session.id) { liveRow = r; break; }
        }
      }
      if (!liveRow || liveRow.isConnected === false) return;
      const btn = liveRow.querySelector('.ag-sf-conv-btn');
      const titleSpan = liveRow.querySelector('.ag-sf-conv-title');
      if (!btn || !titleSpan) return;
      editingSessionId = session.id;
      editingDraft = session.title;
      const input = doc.createElement('input');
      input.type = 'text';
      input.className = 'ag-sf-inline-input';
      input.value = session.title;
      input.maxLength = 120;
      input.setAttribute('aria-label', copy().renameConv);

      const imeState = { isComposing: false, lastCompositionEndAt: 0 };
      let settled = false;

      const finish = (shouldRender = true) => {
        editingSessionId = '';
        editingDraft = '';
        if (shouldRender || deferredRenderAfterEdit) {
          deferredRenderAfterEdit = false;
          render();
        }
      };

      const submit = async () => {
        if (settled) return;
        settled = true;
        const val = input.value.replace(/[\r\n]+/g, ' ').trim();
        if (!val || val === session.title) {
          finish(true);
          return;
        }
        input.disabled = true;
        input.setAttribute('aria-busy', 'true');
        const res = await commitInlineRename(session, val);
        if (res && res.ok) {
          finish(true);
          showNotice(formatCopy(copy().renamedToast, { title: val }), 2400);
        } else {
          settled = false;
          input.disabled = false;
          input.removeAttribute('aria-busy');
          showNotice(formatCopy(copy().actionFailed, { err: res?.error || 'error' }), { ttlMs: 4200, alert: true });
          try { input.focus(); } catch { }
        }
      };

      input.addEventListener('compositionstart', () => { imeState.isComposing = true; });
      input.addEventListener('compositionend', () => {
        imeState.isComposing = false;
        imeState.lastCompositionEndAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      });
      input.addEventListener('input', () => { editingDraft = input.value; });
      input.addEventListener('paste', (ev) => {
        try {
          const text = ev.clipboardData?.getData?.('text/plain');
          if (text && /[\r\n]/.test(text)) {
            ev.preventDefault();
            const clean = text.replace(/[\r\n]+/g, ' ');
            const start = input.selectionStart ?? input.value.length;
            const end = input.selectionEnd ?? input.value.length;
            input.value = input.value.slice(0, start) + clean + input.value.slice(end);
            editingDraft = input.value;
          }
        } catch { }
      });
      input.addEventListener('click', (ev) => ev.stopPropagation());
      input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      input.addEventListener('keydown', (ev) => {
        const nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (ev.key === 'Enter') {
          if (shouldIgnoreRenameKey(ev, imeState, nowMs)) return;
          ev.preventDefault();
          ev.stopPropagation();
          void submit();
        } else if (ev.key === 'Escape') {
          if (shouldIgnoreRenameKey(ev, imeState, nowMs)) return;
          ev.preventDefault();
          ev.stopPropagation();
          settled = true;
          finish(true);
        }
      });
      input.addEventListener('blur', () => {
        if (!settled) void submit();
      });

      titleSpan.replaceWith(input);
      try {
        input.focus({ preventScroll: true });
        input.select();
      } catch { }
    }

    function openDeleteConversationConfirm(session, rowEl) {
      closeMenu(false);
      closeDialog(false);
      if (!doc || !doc.body || !session) return;
      const t = copy();
      openerFocusEl = doc.activeElement || null;

      const backdrop = doc.createElement('div');
      markOwned(backdrop);
      backdrop.className = 'ag-sf-dialog-backdrop';
      backdrop.setAttribute('data-testid', DIALOG_TESTID);
      syncFloatingThemeTokens(backdrop);

      const dlg = doc.createElement('div');
      dlg.className = 'ag-sf-dialog';
      dlg.setAttribute('role', 'alertdialog');
      dlg.setAttribute('aria-modal', 'true');

      const title = doc.createElement('div');
      title.className = 'ag-sf-dialog-title';
      title.textContent = t.dialogConfirmDeleteConvTitle;
      dlg.appendChild(title);

      const body = doc.createElement('div');
      body.className = 'ag-sf-dialog-body';
      body.textContent = formatCopy(t.dialogConfirmDeleteConvBody, { title: session.title });
      dlg.appendChild(body);

      if (session.isRunning) {
        const warn = doc.createElement('div');
        warn.className = 'ag-sf-dialog-warn';
        warn.textContent = t.dialogConfirmDeleteRunningWarn;
        dlg.appendChild(warn);
      }

      const foot = doc.createElement('div');
      foot.className = 'ag-sf-dialog-foot';
      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ag-sf-btn';
      cancelBtn.textContent = t.dialogCancel;
      cancelBtn.addEventListener('click', () => closeDialog(true));

      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ag-sf-btn is-danger';
      delBtn.textContent = t.deleteConvConfirmBtn;
      delBtn.addEventListener('click', async () => {
        delBtn.disabled = true;
        delBtn.setAttribute('aria-busy', 'true');
        const res = await runHostConversationAction('delete', session, rowEl);
        if (res && res.ok) {
          closeDialog(false);
          await purgeDeletedSessionOverrides([session.id]);
          try {
            win?.dispatchEvent?.(new CustomEvent('ag-sidebar-batch-mutated', {
              detail: { action: 'delete', mode: 'permanent', sessionIds: [session.id], source: 'sidebar-folders' }
            }));
          } catch { }
          showNotice(formatCopy(t.deletedToast, { title: session.title }), 3000);
          render({ force: true });
        } else {
          delBtn.disabled = false;
          delBtn.removeAttribute('aria-busy');
        }
      });

      dlg.addEventListener('keydown', (ev) => {
        if (ev.key === 'Tab') {
          ev.preventDefault();
          if (doc.activeElement === cancelBtn) delBtn.focus();
          else cancelBtn.focus();
        }
      });

      foot.appendChild(cancelBtn);
      foot.appendChild(delBtn);
      dlg.appendChild(foot);
      backdrop.appendChild(dlg);
      backdrop.addEventListener('click', (ev) => {
        if (ev.target === backdrop) closeDialog(true);
      });
      doc.body.appendChild(backdrop);
      activeDialogEl = backdrop;
      setTimeout(() => { try { cancelBtn.focus(); } catch { } }, 0);
    }

    function openMenuAt(anchorOrPoint, items, openerEl = null, menuOpts = null) {
      closeMenu(false);
      if (!doc || !doc.body) return;
      const isOptionsPopover = Boolean(menuOpts && menuOpts.optionsPopover === true);
      activeMenuOpener = openerEl || (anchorOrPoint && typeof anchorOrPoint.focus === 'function' ? anchorOrPoint : null);
      const menu = doc.createElement('div');
      markOwned(menu);
      menu.className = `ag-sf-menu${isOptionsPopover ? ' is-options-popover' : ''}`;
      menu.setAttribute('data-testid', MENU_TESTID);
      menu.setAttribute('role', 'menu');
      syncFloatingThemeTokens(menu);

      if (menuOpts && menuOpts.caption) {
        const cap = doc.createElement('div');
        cap.className = 'ag-sf-menu-caption';
        cap.textContent = String(menuOpts.caption);
        menu.appendChild(cap);
      }

      const buttons = [];
      for (const item of items) {
        if (item.sep) {
          const sep = doc.createElement('div');
          sep.className = 'ag-sf-menu-sep';
          menu.appendChild(sep);
          continue;
        }
        if (item.labelOnly) {
          const lbl = doc.createElement('div');
          lbl.className = 'ag-sf-menu-label';
          lbl.textContent = item.labelOnly;
          menu.appendChild(lbl);
          continue;
        }
        if (item.type === 'switch') {
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'ag-sf-menu-item is-switch-row';
          btn.setAttribute('role', 'menuitemcheckbox');
          const initialChecked = typeof item.checked === 'function' ? Boolean(item.checked()) : Boolean(item.checked);
          btn.setAttribute('aria-checked', initialChecked ? 'true' : 'false');
          if (item.id) btn.setAttribute('data-ag-sf-option', String(item.id));
          if (item.title) btn.title = item.title;

          const labelSpan = doc.createElement('span');
          labelSpan.className = 'ag-sf-menu-item-label';
          labelSpan.textContent = item.label;

          const switchTrack = doc.createElement('span');
          switchTrack.className = 'ag-sf-switch';
          switchTrack.setAttribute('aria-hidden', 'true');
          const switchThumb = doc.createElement('span');
          switchThumb.className = 'ag-sf-switch-thumb';
          switchTrack.appendChild(switchThumb);

          btn.appendChild(labelSpan);
          btn.appendChild(switchTrack);

          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const curChecked = btn.getAttribute('aria-checked') === 'true';
            const nextChecked = !curChecked;
            btn.setAttribute('aria-checked', nextChecked ? 'true' : 'false');
            if (typeof item.onToggle === 'function') {
              Promise.resolve().then(() => item.onToggle(nextChecked)).then(() => {
                if (btn.isConnected && typeof item.checked === 'function') {
                  btn.setAttribute('aria-checked', item.checked() ? 'true' : 'false');
                }
              }).catch((err) => {
                if (btn.isConnected) {
                  btn.setAttribute('aria-checked', curChecked ? 'true' : 'false');
                }
                showNotice(formatCopy(copy().actionFailed, { err: err?.message || 'error' }), { alert: true });
              });
            }
          });
          menu.appendChild(btn);
          buttons.push(btn);
          continue;
        }
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = `ag-sf-menu-item${item.danger ? ' is-danger' : ''}`;
        btn.setAttribute('role', 'menuitem');
        btn.textContent = item.label;
        if (item.title) btn.title = item.title;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          closeMenu(false);
          if (typeof item.onClick === 'function') {
            Promise.resolve().then(() => item.onClick()).catch((err) => {
              showNotice(formatCopy(copy().actionFailed, { err: err?.message || 'error' }), { alert: true });
            });
          }
        });
        menu.appendChild(btn);
        buttons.push(btn);
      }

      menu.addEventListener('keydown', (ev) => {
        if (buttons.length === 0) return;
        const idx = buttons.indexOf(doc.activeElement);
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          buttons[(idx + 1 + buttons.length) % buttons.length].focus();
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          buttons[(idx - 1 + buttons.length) % buttons.length].focus();
        } else if (ev.key === 'Home') {
          ev.preventDefault();
          buttons[0].focus();
        } else if (ev.key === 'End') {
          ev.preventDefault();
          buttons[buttons.length - 1].focus();
        }
      });

      doc.body.appendChild(menu);
      const rect = typeof anchorOrPoint?.getBoundingClientRect === 'function'
        ? anchorOrPoint.getBoundingClientRect()
        : {
          left: Number(anchorOrPoint?.x) || 120,
          right: Number(anchorOrPoint?.x) || 120,
          top: Number(anchorOrPoint?.y) || 120,
          bottom: Number(anchorOrPoint?.y) || 120
        };
      const vw = win?.innerWidth || 1280;
      const vh = win?.innerHeight || 720;
      const mw = menu.offsetWidth || (isOptionsPopover ? 336 : 210);
      const mh = menu.offsetHeight || 220;
      let left = rect.left;
      let top = rect.bottom + 4;
      if (top + mh > vh - 8 && rect.top - mh - 4 >= 8) {
        top = rect.top - mh - 4;
      }
      if (left + mw > vw - 8 && rect.right - mw >= 8) {
        left = rect.right - mw;
      }
      menu.style.left = `${Math.max(8, Math.min(vw - mw - 8, Math.round(left)))}px`;
      menu.style.top = `${Math.max(8, Math.min(vh - mh - 8, Math.round(top)))}px`;
      activeMenuEl = menu;
      if (buttons[0] && typeof buttons[0].focus === 'function') {
        try { buttons[0].focus(); } catch { }
      }
    }

    function openOptionsPopover(optsBtn) {
      const t = copy();
      openMenuAt(optsBtn, [
        {
          type: 'switch',
          id: 'hide-filed',
          label: t.optHideFiled,
          checked: () => folderState.hideFiledFromNativeList === true,
          onToggle: (nextChecked) => savePartialState({ hideFiledFromNativeList: nextChecked })
        },
        {
          type: 'switch',
          id: 'hide-empty',
          label: t.optHideEmpty,
          checked: () => folderState.hideEmptyProjects === true,
          onToggle: (nextChecked) => savePartialState({ hideEmptyProjects: nextChecked })
        },
        {
          type: 'switch',
          id: 'share-accounts',
          label: t.optShareAccounts,
          checked: () => folderState.shareAcrossAccounts !== false,
          onToggle: (nextChecked) => savePartialState({ shareAcrossAccounts: nextChecked })
        }
      ], optsBtn, { optionsPopover: true, caption: t.options });
    }

    function openFolderDialog({ mode = 'create', folder = null, defaultParentProjectId = '' } = {}) {
      closeMenu(false);
      closeDialog(false);
      if (!doc || !doc.body) return;
      const t = copy();
      openerFocusEl = doc.activeElement || null;

      const backdrop = doc.createElement('div');
      markOwned(backdrop);
      backdrop.className = 'ag-sf-dialog-backdrop';
      backdrop.setAttribute('data-testid', DIALOG_TESTID);
      syncFloatingThemeTokens(backdrop);

      const dlg = doc.createElement('div');
      dlg.className = 'ag-sf-dialog';
      dlg.setAttribute('role', 'dialog');
      dlg.setAttribute('aria-modal', 'true');

      const title = doc.createElement('div');
      title.className = 'ag-sf-dialog-title';
      title.textContent = mode === 'rename' ? t.dialogRenameTitle : t.dialogCreateTitle;
      dlg.appendChild(title);

      const nameField = doc.createElement('label');
      nameField.className = 'ag-sf-field';
      nameField.textContent = t.dialogNameLabel;
      const nameInput = doc.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'ag-sf-input';
      nameInput.maxLength = 48;
      nameInput.placeholder = t.dialogNamePlaceholder;
      nameInput.value = folder?.name || '';
      nameField.appendChild(nameInput);
      dlg.appendChild(nameField);

      const parentField = doc.createElement('label');
      parentField.className = 'ag-sf-field';
      parentField.textContent = t.dialogParentLabel;
      const parentSelect = doc.createElement('select');
      parentSelect.className = 'ag-sf-select';
      const topOpt = doc.createElement('option');
      topOpt.value = '';
      topOpt.textContent = t.dialogTopLevel;
      parentSelect.appendChild(topOpt);
      for (const p of projects) {
        if (p.isOutsideOfProject) continue;
        const opt = doc.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        parentSelect.appendChild(opt);
      }
      parentSelect.value = folder?.parentProjectId || defaultParentProjectId || '';
      parentField.appendChild(parentSelect);
      dlg.appendChild(parentField);

      let selectedColor = folder?.color || 'default';
      const colorField = doc.createElement('div');
      colorField.className = 'ag-sf-field';
      const colorLbl = doc.createElement('span');
      colorLbl.textContent = t.dialogColorLabel;
      colorField.appendChild(colorLbl);
      const colorRow = doc.createElement('div');
      colorRow.className = 'ag-sf-colors';
      for (const c of FOLDER_COLOR_TOKENS) {
        const cBtn = doc.createElement('button');
        cBtn.type = 'button';
        cBtn.className = `ag-sf-color-btn${selectedColor === c ? ' is-selected' : ''}`;
        cBtn.setAttribute('data-color', c);
        cBtn.setAttribute('aria-label', c);
        cBtn.addEventListener('click', () => {
          selectedColor = c;
          colorRow.querySelectorAll('.ag-sf-color-btn').forEach((n) => n.classList.remove('is-selected'));
          cBtn.classList.add('is-selected');
        });
        colorRow.appendChild(cBtn);
      }
      colorField.appendChild(colorRow);
      dlg.appendChild(colorField);

      const foot = doc.createElement('div');
      foot.className = 'ag-sf-dialog-foot';
      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ag-sf-btn';
      cancelBtn.textContent = t.dialogCancel;
      cancelBtn.addEventListener('click', () => closeDialog(true));

      const saveBtn = doc.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className = 'ag-sf-btn is-primary';
      saveBtn.textContent = t.dialogSave;
      const imeState = { isComposing: false, lastCompositionEndAt: 0 };
      nameInput.addEventListener('compositionstart', () => { imeState.isComposing = true; });
      nameInput.addEventListener('compositionend', () => {
        imeState.isComposing = false;
        imeState.lastCompositionEndAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      });

      const submit = async () => {
        if (!guardWritableOrNotice()) return;
        const trimmed = nameInput.value.trim();
        if (!trimmed) {
          nameInput.focus();
          return;
        }
        saveBtn.disabled = true;
        const reqEpoch = scopeEpoch;
        const res = await callBackend({
          action: 'upsert_custom_folder',
          ...(folder?.id ? { id: folder.id } : {}),
          name: trimmed,
          parentProjectId: parentSelect.value || '',
          color: selectedColor
        });
        if (disposed || reqEpoch !== scopeEpoch) return;
        if (res.ok && res.state) {
          mergeServerStatePreservingInFlight(res.state, { preserveLocalPrefs: true });
          writeLocalMirror();
          closeDialog(true);
          render();
        } else {
          saveBtn.disabled = false;
          showNotice(formatCopy(t.saveFailed, { err: res.error || 'error' }), { alert: true });
        }
      };
      saveBtn.addEventListener('click', submit);
      nameInput.addEventListener('keydown', (ev) => {
        const nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (ev.key === 'Enter' && !shouldIgnoreRenameKey(ev, imeState, nowMs)) {
          ev.preventDefault();
          void submit();
        }
      });

      foot.appendChild(cancelBtn);
      foot.appendChild(saveBtn);
      dlg.appendChild(foot);
      backdrop.appendChild(dlg);
      backdrop.addEventListener('click', (ev) => {
        if (ev.target === backdrop) closeDialog(true);
      });
      doc.body.appendChild(backdrop);
      activeDialogEl = backdrop;
      setTimeout(() => { try { nameInput.focus(); nameInput.select(); } catch { } }, 0);
    }

    function openDeleteFolderConfirm(folder) {
      closeMenu(false);
      closeDialog(false);
      if (!doc || !doc.body || !folder) return;
      const t = copy();
      openerFocusEl = doc.activeElement || null;
      const affectedSids = Object.entries(folderState.sessionFolderOverrides)
        .filter(([, fid]) => fid === folder.id)
        .map(([sid]) => sid);

      const backdrop = doc.createElement('div');
      markOwned(backdrop);
      backdrop.className = 'ag-sf-dialog-backdrop';
      backdrop.setAttribute('data-testid', DIALOG_TESTID);
      syncFloatingThemeTokens(backdrop);

      const dlg = doc.createElement('div');
      dlg.className = 'ag-sf-dialog';
      dlg.setAttribute('role', 'alertdialog');
      dlg.setAttribute('aria-modal', 'true');

      const msg = doc.createElement('div');
      msg.className = 'ag-sf-dialog-body';
      msg.textContent = formatCopy(t.dialogConfirmDelete, { name: folder.name, count: affectedSids.length });
      dlg.appendChild(msg);

      const foot = doc.createElement('div');
      foot.className = 'ag-sf-dialog-foot';
      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'ag-sf-btn';
      cancelBtn.textContent = t.dialogCancel;
      cancelBtn.addEventListener('click', () => closeDialog(true));

      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ag-sf-btn is-danger';
      delBtn.textContent = t.deleteConfirmBtn;
      delBtn.addEventListener('click', async () => {
        if (!guardWritableOrNotice()) return;
        delBtn.disabled = true;
        delBtn.setAttribute('aria-busy', 'true');
        const snapshotFolder = { name: folder.name, parentProjectId: folder.parentProjectId || '', color: folder.color || 'default' };
        const reqEpoch = scopeEpoch;
        const res = await callBackend({ action: 'delete_custom_folder', id: folder.id });
        if (disposed || reqEpoch !== scopeEpoch) return;
        if (res.ok && res.state) {
          mergeServerStatePreservingInFlight(res.state, { preserveLocalPrefs: true });
          writeLocalMirror();
          closeDialog(true);
          render();
          showNotice(t.deleteFolder, {
            ttlMs: 5500,
            undoLabel: t.undoBtn,
            onUndo: async () => {
              const recreated = await callBackend({ action: 'upsert_custom_folder', ...snapshotFolder });
              if (disposed || reqEpoch !== scopeEpoch) return;
              if (recreated.ok && recreated.folder?.id) {
                if (recreated.state) mergeServerStatePreservingInFlight(recreated.state, { preserveLocalPrefs: true });
                let allOk = true;
                for (const sid of affectedSids) {
                  const ok = await assignSessionToFolder(sid, recreated.folder.id, recreated.folder.name, { skipUndo: true, silent: true });
                  if (!ok) allOk = false;
                }
                if (allOk) showNotice(t.undoneToast, 2200);
              } else {
                showNotice(formatCopy(t.saveFailed, { err: recreated.error || 'error' }), { alert: true });
              }
            }
          });
        } else {
          delBtn.disabled = false;
          delBtn.removeAttribute('aria-busy');
          showNotice(formatCopy(t.saveFailed, { err: res.error || 'error' }), { alert: true });
        }
      });

      dlg.addEventListener('keydown', (ev) => {
        if (ev.key === 'Tab') {
          ev.preventDefault();
          if (doc.activeElement === cancelBtn) delBtn.focus();
          else cancelBtn.focus();
        }
      });

      foot.appendChild(cancelBtn);
      foot.appendChild(delBtn);
      dlg.appendChild(foot);
      backdrop.appendChild(dlg);
      backdrop.addEventListener('click', (ev) => {
        if (ev.target === backdrop) closeDialog(true);
      });
      doc.body.appendChild(backdrop);
      activeDialogEl = backdrop;
      setTimeout(() => { try { cancelBtn.focus(); } catch { } }, 0);
    }

    function openConversationMenu(anchorOrPoint, session, rowEl, openerEl = null) {
      const t = copy();
      const specs = buildConversationMenuItems(session, {
        copy: t,
        projects,
        customFolders: folderState.customFolders,
        hasOverride: Boolean(session.overrideTargetId),
        canRehome: Boolean(onOpenRehome)
      });
      const menuItems = specs.map((spec) => {
        if (spec.sep || spec.labelOnly) return spec;
        return {
          label: spec.label,
          danger: spec.danger === true,
          onClick: async () => {
            if (spec.id === 'rename') {
              startInlineRename(session, rowEl);
              return;
            }
            if (spec.id === 'pin-conv') {
              const res = await runHostConversationAction('pin-conv', session, rowEl);
              if (res && res.ok) {
                showNotice(res.pinned ? t.pinnedToast : t.unpinnedToast, 2200);
                render();
              }
              return;
            }
            if (spec.id === 'copy-name') {
              const ok = await copyTextToClipboard(session.title);
              if (ok) showNotice(t.copiedToast, 2000);
              return;
            }
            if (spec.id === 'split-right' || spec.id === 'split-down') {
              await runHostConversationAction(spec.id, session, rowEl);
              return;
            }
            if (spec.id === 'assign') {
              await assignSessionToFolder(session.id, spec.targetId, spec.targetName);
              return;
            }
            if (spec.id === 'unassign') {
              await unassignSession(session.id, { announce: true });
              return;
            }
            if (spec.id === 'rehome' && onOpenRehome) {
              onOpenRehome(session.id, session.title);
              return;
            }
            if (spec.id === 'archive') {
              const res = await runHostConversationAction('archive', session, rowEl);
              if (res && res.ok) {
                showNotice(formatCopy(t.archivedToast, { title: session.title }), {
                  ttlMs: 5500,
                  undoLabel: t.undoBtn,
                  onUndo: async () => {
                    const undoRes = await runHostConversationAction('unarchive', session, rowEl);
                    if (undoRes && undoRes.ok) {
                      showNotice(t.undoneToast, 2200);
                    }
                    render();
                  }
                });
                render();
              }
              return;
            }
            if (spec.id === 'delete') {
              openDeleteConversationConfirm(session, rowEl);
            }
          }
        };
      });
      openMenuAt(anchorOrPoint, menuItems, openerEl);
    }

    function renderConversationRow(session, currentSid, folderId) {
      const t = copy();
      const row = doc.createElement('div');
      row.className = `ag-sf-conv-row${currentSid && currentSid === session.id ? ' is-active' : ''}`;
      row.setAttribute(CONV_ROW_ATTR, session.id);
      row.setAttribute('data-ag-folder-parent', folderId || '');
      row.__agSfSession = session;

      row.addEventListener('contextmenu', (ev) => {
        if (ev.target && ev.target.closest?.('input, textarea')) return;
        ev.preventDefault();
        ev.stopPropagation();
        openConversationMenu({ x: ev.clientX, y: ev.clientY }, session, row, row.querySelector('.ag-sf-conv-btn'));
      });

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-sf-conv-btn';
      btn.title = session.title;
      btn.addEventListener('click', (ev) => {
        if (editingSessionId === session.id) return;
        if (isBatchModeActive()) {
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        if (suppressedClickSessionId === session.id && Date.now() < suppressedClickUntil && ev.isTrusted !== false) {
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        navigateSession(session.id);
      });

      if (session.isRunning) {
        const dot = doc.createElement('span');
        dot.className = 'ag-sf-dot';
        btn.appendChild(dot);
      } else {
        const icon = doc.createElement('span');
        icon.className = 'ag-sf-folder-icon';
        icon.innerHTML = SVG_CHAT;
        btn.appendChild(icon);
      }

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'ag-sf-conv-title';
      titleSpan.textContent = session.title;
      btn.appendChild(titleSpan);

      const ageText = formatCompactAge(session.updatedAtMs);
      if (ageText) {
        const timeSpan = doc.createElement('span');
        timeSpan.className = 'ag-sf-conv-time';
        timeSpan.textContent = ageText;
        btn.appendChild(timeSpan);
      }

      if (session.pinned) {
        const pin = doc.createElement('span');
        pin.className = 'ag-sf-pin-mark';
        pin.innerHTML = SVG_PIN;
        btn.appendChild(pin);
      }

      const moreBtn = doc.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ag-sf-icon-btn ag-sf-conv-more';
      moreBtn.title = t.moreActions;
      moreBtn.setAttribute('aria-label', t.moreActions);
      moreBtn.innerHTML = SVG_MORE;
      moreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openConversationMenu(moreBtn, session, row, moreBtn);
      });

      row.appendChild(btn);
      row.appendChild(moreBtn);
      return row;
    }

    function clearHoverExpandTimer() {
      if (hoverExpandTimer) {
        clearTimeout(hoverExpandTimer);
        hoverExpandTimer = null;
      }
      hoverExpandTargetId = '';
    }

    function stopEdgeScroll() {
      if (edgeScrollRaf) {
        try {
          if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(edgeScrollRaf);
          else clearTimeout(edgeScrollRaf);
        } catch { }
        edgeScrollRaf = null;
      }
    }

    function ensureGhostElement(title) {
      if (!doc || !doc.body) return null;
      if (ghostEl && ghostEl.isConnected) return ghostEl;
      const el = doc.createElement('div');
      markOwned(el);
      el.className = 'ag-sf-drag-ghost';
      el.setAttribute('data-testid', GHOST_TESTID);
      syncFloatingThemeTokens(el);
      const tRow = doc.createElement('div');
      tRow.className = 'ag-sf-drag-ghost-title';
      tRow.textContent = title || copy().untitled;
      const hRow = doc.createElement('div');
      hRow.className = 'ag-sf-drag-ghost-hint is-muted';
      hRow.textContent = copy().dragPrompt;
      el.appendChild(tRow);
      el.appendChild(hRow);
      doc.body.appendChild(el);
      ghostEl = el;
      return el;
    }

    function updateGhostPositionAndHint(clientX, clientY, hintText, isMuted = false) {
      if (!ghostEl) return;
      const vw = win?.innerWidth || 1280;
      const vh = win?.innerHeight || 720;
      const x = Math.max(6, Math.min(vw - 274, Math.round(clientX + 14)));
      const y = Math.max(6, Math.min(vh - 64, Math.round(clientY + 14)));
      ghostEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      const hEl = ghostEl.querySelector('.ag-sf-drag-ghost-hint');
      if (hEl) {
        hEl.textContent = hintText || copy().dragPrompt;
        hEl.classList.toggle('is-muted', Boolean(isMuted));
      }
    }

    function ensureDragBanner() {
      if (!rootEl) return;
      rootEl.classList.add('is-drag-active');
      const hdrLabel = rootEl.querySelector('.ag-sf-header-title');
      if (hdrLabel) {
        if (!hdrLabel.dataset.agOrigText) hdrLabel.dataset.agOrigText = hdrLabel.textContent || '';
        hdrLabel.textContent = copy().dragBanner;
      }
    }

    function clearFolderDropClasses() {
      if (!rootEl) return;
      rootEl.querySelectorAll('.is-drop-target, .is-drop-blocked').forEach((n) => {
        n.classList.remove('is-drop-target');
        n.classList.remove('is-drop-blocked');
      });
    }

    function findDropTargetAtPoint(clientX, clientY) {
      if (!doc) return null;
      const stack = typeof doc.elementsFromPoint === 'function'
        ? doc.elementsFromPoint(clientX, clientY)
        : (typeof doc.elementFromPoint === 'function' ? [doc.elementFromPoint(clientX, clientY)] : []);

      if (rootEl) {
        const rootRect = rootEl.getBoundingClientRect?.();
        const withinX = !rootRect || (clientX >= rootRect.left - 8 && clientX <= rootRect.right + 8);
        if (withinX) {
          for (const el of stack) {
            if (!el || el.closest?.(`.${'ag-sf-drag-ghost'}`)) continue;
            const wrap = el.closest?.(`[${FOLDER_ROW_ATTR}]`);
            if (wrap && rootEl.contains(wrap)) {
              if (wrap.parentElement?.closest?.('.ag-sf-folder-drawer.is-collapsed, .ag-sf-section-drawer.is-collapsed')) {
                continue;
              }
              const meta = wrap.__agSfFolderMeta || {};
              return {
                kind: 'folder',
                wrapEl: wrap,
                id: meta.id || wrap.getAttribute(FOLDER_ROW_ATTR) || '',
                name: meta.name || '',
                blocked: meta.blocked === true,
                collapsed: meta.collapsed === true,
                isVirtual: meta.isVirtual === true
              };
            }
          }
          if (rootRect && !folderState.sectionCollapsed && clientY >= rootRect.top && clientY <= rootRect.bottom) {
            const wraps = Array.from(rootEl.querySelectorAll(`[${FOLDER_ROW_ATTR}]`));
            for (let i = wraps.length - 1; i >= 0; i--) {
              const w = wraps[i];
              if (w.parentElement?.closest?.('.ag-sf-folder-drawer.is-collapsed, .ag-sf-section-drawer.is-collapsed')) {
                continue;
              }
              const directRow = Array.from(w.children || []).find((ch) => ch.classList?.contains('ag-sf-folder-row')) || w;
              const rowRect = directRow.getBoundingClientRect?.();
              if (!rowRect || rowRect.height === 0) continue;
              if (clientY >= rowRect.top - 6 && clientY <= rowRect.bottom + 6) {
                const meta = w.__agSfFolderMeta || {};
                return {
                  kind: 'folder',
                  wrapEl: w,
                  id: meta.id || w.getAttribute(FOLDER_ROW_ATTR) || '',
                  name: meta.name || '',
                  blocked: meta.blocked === true,
                  collapsed: meta.collapsed === true,
                  isVirtual: meta.isVirtual === true
                };
              }
            }
          }
        }
      }

      for (const el of stack) {
        if (!el || el.closest?.('.ag-sf-drag-ghost')) continue;
        if (rootEl && rootEl.contains(el)) return null;
        const listEl = el.closest?.(SIDEBAR_LIST_SELECTOR);
        if (listEl || el.closest?.(NATIVE_ROW_SELECTOR)) {
          return { kind: 'native-list', section: detectNativeDropSection(clientY) };
        }
      }
      return null;
    }

    function detectNativeDropSection(clientY) {
      if (!doc) return 'any';
      const listEl = doc.querySelector?.(SIDEBAR_LIST_SELECTOR);
      if (!listEl) return 'any';
      const headers = Array.from(listEl.querySelectorAll?.('[data-testid="section-header"]') || []);
      let pinnedTop = null;
      let idleOrRunningTop = null;
      for (const h of headers) {
        const txt = String(h.textContent || '').trim();
        const r = h.getBoundingClientRect?.();
        if (!r || r.height <= 0) continue;
        if (/\u5df2\u56fa\u5b9a|\u5df2\u91d8\u9078|pinned/i.test(txt)) {
          pinnedTop = r.top;
        } else if (/\u7a7a\u9592|\u7a7a\u95f2|\u9592\u7f6e|idle|\u8fd0\u884c\u4e2d|\u57f7\u884c\u4e2d|running/i.test(txt)) {
          if (idleOrRunningTop === null || r.top < idleOrRunningTop) {
            idleOrRunningTop = r.top;
          }
        }
      }
      if (idleOrRunningTop !== null && clientY >= idleOrRunningTop - 4) return 'idle';
      if (pinnedTop !== null && clientY >= pinnedTop - 4) return 'pinned';
      return 'any';
    }

    function isConversationCurrentlyPinned(sid) {
      const sums = readLiveSummaries();
      const rec = sums && sid ? sums[sid] : null;
      if (rec?.annotations?.pinned === true || rec?.pinned === true || rec?.isPinned === true) return true;
      if (!doc || !sid) return false;
      const statusMod = g?.AGSidebarStatus || win?.AGSidebarStatus || null;
      const rows = Array.from(doc.querySelectorAll?.(NATIVE_ROW_SELECTOR) || []);
      const nativeRow = rows.find((r) => resolveNativeRowSessionId(r, statusMod?.extractRowSessionId) === sid);
      if (!nativeRow) return false;
      const btns = Array.from(nativeRow.querySelectorAll?.('button') || []);
      for (const b of btns) {
        const lbl = String(b.getAttribute?.('aria-label') || b.getAttribute?.('title') || b.textContent || '');
        if (/\u53d6\u6d88\u7f6e\u9876|\u53d6\u6d88\u56fa\u5b9a|\u53d6\u6d88\u91d8\u9078|unpin/i.test(lbl)) return true;
      }
      return false;
    }

    function bindActiveDragListeners() {
      if (dragListenersBound || !win) return;
      dragListenersBound = true;
      win.addEventListener?.('pointermove', onWinPointerMove, true);
      win.addEventListener?.('pointerup', onWinPointerUp, true);
      win.addEventListener?.('pointercancel', onWindowBlurOrHidden, true);
    }

    function unbindActiveDragListeners() {
      if (!dragListenersBound || !win) return;
      dragListenersBound = false;
      win.removeEventListener?.('pointermove', onWinPointerMove, true);
      win.removeEventListener?.('pointerup', onWinPointerUp, true);
      win.removeEventListener?.('pointercancel', onWindowBlurOrHidden, true);
    }

    function maybeStartEdgeScroll(clientX, clientY) {
      stopEdgeScroll();
      if (!dragState?.active || !rootEl) return;
      const tree = rootEl.querySelector('.ag-sf-tree');
      if (!tree) return;
      const rect = tree.getBoundingClientRect?.();
      if (!rect || rect.height <= 0 || tree.scrollHeight <= tree.clientHeight + 2) return;
      if (clientX < rect.left - 8 || clientX > rect.right + 8) return;
      let delta = 0;
      if (clientY >= rect.top && clientY <= rect.top + EDGE_SCROLL_PX) delta = -6;
      else if (clientY <= rect.bottom && clientY >= rect.bottom - EDGE_SCROLL_PX) delta = 6;
      if (!delta) return;
      const tick = () => {
        if (!dragState?.active || disposed) {
          stopEdgeScroll();
          return;
        }
        tree.scrollTop += delta;
        edgeScrollRaf = typeof win?.requestAnimationFrame === 'function'
          ? win.requestAnimationFrame(tick)
          : setTimeout(tick, 16);
      };
      edgeScrollRaf = typeof win?.requestAnimationFrame === 'function'
        ? win.requestAnimationFrame(tick)
        : setTimeout(tick, 16);
    }

    function cleanupPointerDragVisuals({ restoreAutoExpanded = false } = {}) {
      unbindActiveDragListeners();
      clearHoverExpandTimer();
      stopEdgeScroll();
      clearFolderDropClasses();
      if (ghostEl) {
        try { ghostEl.remove(); } catch { }
        ghostEl = null;
      }
      if (dragBannerEl) {
        try { dragBannerEl.remove(); } catch { }
        dragBannerEl = null;
      }
      if (rootEl) {
        rootEl.classList.remove('is-drag-active');
        const hdrLabel = rootEl.querySelector('.ag-sf-header-title');
        if (hdrLabel && hdrLabel.dataset.agOrigText) {
          hdrLabel.textContent = hdrLabel.dataset.agOrigText;
          delete hdrLabel.dataset.agOrigText;
        }
      }
      if (doc?.body) doc.body.classList.remove('ag-sf-dragging');
      if (dragState?.source?.sourceEl) {
        try { dragState.source.sourceEl.classList.remove('ag-sf-is-drag-source'); } catch { }
      }
      if (restoreAutoExpanded && dragState?.autoExpandedIds?.size > 0) {
        const prevMap = dragState.autoExpandedPrevMap;
        for (const fid of dragState.autoExpandedIds) {
          if (prevMap && prevMap.has(fid)) {
            const prevVal = prevMap.get(fid);
            if (prevVal === undefined) delete folderState.collapsedById[fid];
            else folderState.collapsedById[fid] = prevVal;
          } else {
            folderState.collapsedById[fid] = true;
          }
        }
      }
      dragState = null;
      if (deferredRenderAfterEdit && !editingSessionId) {
        deferredRenderAfterEdit = false;
        render();
      }
    }

    function cancelPointerDrag() {
      if (!dragState) return;
      const hadAutoExpanded = dragState.autoExpandedIds && dragState.autoExpandedIds.size > 0;
      cleanupPointerDragVisuals({ restoreAutoExpanded: true });
      if (hadAutoExpanded) render();
    }

    function extractDragSourceFromPointerTarget(target) {
      if (!target || typeof target.closest !== 'function') return null;
      if (target.closest(DRAG_EXCLUDE_SELECTOR)) return null;

      const convRow = target.closest(`[${CONV_ROW_ATTR}]`);
      if (convRow && rootEl && rootEl.contains(convRow)) {
        const sid = String(convRow.getAttribute(CONV_ROW_ATTR) || '').trim();
        if (!sid || editingSessionId === sid) return null;
        const sess = convRow.__agSfSession || {};
        return {
          origin: 'folder',
          sessionId: sid,
          title: sess.title || convRow.querySelector('.ag-sf-conv-title')?.textContent || copy().untitled,
          pinned: Boolean(sess.pinned || isConversationCurrentlyPinned(sid)),
          currentFolderId: String(convRow.getAttribute('data-ag-folder-parent') || '').trim(),
          hasOverride: Boolean(sess.overrideTargetId || Object.hasOwn(folderState.sessionFolderOverrides, sid)),
          sourceEl: convRow,
          session: sess
        };
      }

      const nativeRow = target.closest(NATIVE_ROW_SELECTOR);
      if (nativeRow) {
        const hitBtn = target.closest('button');
        if (hitBtn && nativeRow.contains(hitBtn)) return null;
        const statusMod = g?.AGSidebarStatus || win?.AGSidebarStatus || null;
        const sid = resolveNativeRowSessionId(nativeRow, statusMod?.extractRowSessionId);
        if (!sid) return null;
        const sums = readLiveSummaries();
        const rec = sums[sid] || null;
        const title = String(
          rec?.annotations?.title
          || rec?.summary
          || nativeRow.querySelector('[data-testid="conversation-title"], span.truncate')?.textContent
          || ''
        ).trim() || copy().untitled;
        return {
          origin: 'native',
          sessionId: sid,
          title,
          currentFolderId: '',
          hasOverride: Object.hasOwn(folderState.sessionFolderOverrides, sid),
          sourceEl: nativeRow
        };
      }
      return null;
    }

    function onDocPointerDown(ev) {
      if (disposed || !enabled || !ev) return;
      suppressedClickSessionId = '';
      suppressedClickUntil = 0;
      if (ev.button !== 0 || ev.isPrimary === false) return;
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
      if (isBatchModeActive() || activeMenuEl || activeDialogEl || editingSessionId) return;
      const source = extractDragSourceFromPointerTarget(ev.target);
      if (!source) return;
      dragState = {
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        lastX: ev.clientX,
        lastY: ev.clientY,
        active: false,
        source,
        lastTarget: null,
        autoExpandedIds: new Set(),
        autoExpandedPrevMap: new Map()
      };
      bindActiveDragListeners();
    }

    function onWinPointerMove(ev) {
      if (!dragState || disposed || !enabled) return;
      if (ev.pointerId !== dragState.pointerId) return;
      if (isBatchModeActive() || ev.ctrlKey || ev.metaKey) {
        cancelPointerDrag();
        return;
      }
      dragState.lastX = ev.clientX;
      dragState.lastY = ev.clientY;

      if (!dragState.active) {
        const dx = ev.clientX - dragState.startX;
        const dy = ev.clientY - dragState.startY;
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        dragState.active = true;
        if (doc?.body) doc.body.classList.add('ag-sf-dragging');
        if (dragState.source.sourceEl) dragState.source.sourceEl.classList.add('ag-sf-is-drag-source');
        ensureDragBanner();
        ensureGhostElement(dragState.source.title);
        try { win?.getSelection?.()?.removeAllRanges?.(); } catch { }
      }

      ev.preventDefault?.();
      maybeStartEdgeScroll(ev.clientX, ev.clientY);

      const target = findDropTargetAtPoint(ev.clientX, ev.clientY);
      dragState.lastTarget = target;
      const intent = resolvePointerDropIntent({ source: dragState.source, target });
      clearFolderDropClasses();

      const t = copy();
      if (target && target.kind === 'folder' && target.wrapEl) {
        if (intent.type === 'blocked') {
          target.wrapEl.classList.add('is-drop-blocked');
          clearHoverExpandTimer();
          updateGhostPositionAndHint(ev.clientX, ev.clientY, t.dropCliBlocked, true);
        } else if (intent.type === 'assign') {
          target.wrapEl.classList.add('is-drop-target');
          const hint = formatCopy(target.isVirtual ? t.dropAddVirtual : t.dropMoveProject, { name: target.name });
          updateGhostPositionAndHint(ev.clientX, ev.clientY, hint, false);
          if (target.collapsed && hoverExpandTargetId !== target.id) {
            clearHoverExpandTimer();
            hoverExpandTargetId = target.id;
            const expandId = target.id;
            hoverExpandTimer = setTimeout(() => {
              hoverExpandTimer = null;
              if (!dragState?.active || hoverExpandTargetId !== expandId) return;
              if (!dragState.autoExpandedPrevMap.has(expandId)) {
                dragState.autoExpandedPrevMap.set(
                  expandId,
                  Object.hasOwn(folderState.collapsedById, expandId) ? folderState.collapsedById[expandId] : undefined
                );
              }
              folderState.collapsedById[expandId] = false;
              dragState.autoExpandedIds.add(expandId);
              const liveWrap = rootEl?.querySelector?.(`[${FOLDER_ROW_ATTR}="${expandId}"]`);
              if (liveWrap) {
                applyFolderWrapCollapsedDom(liveWrap, false);
                liveWrap.classList.add('is-drop-target');
              } else {
                render({ allowDuringDrag: true });
                const refreshedWrap = rootEl?.querySelector?.(`[${FOLDER_ROW_ATTR}="${expandId}"]`);
                if (refreshedWrap) refreshedWrap.classList.add('is-drop-target');
              }
            }, HOVER_EXPAND_MS);
          } else if (!target.collapsed) {
            clearHoverExpandTimer();
          }
        } else {
          clearHoverExpandTimer();
          updateGhostPositionAndHint(ev.clientX, ev.clientY, t.dragPrompt, true);
        }
      } else if (intent.type === 'unassign') {
        clearHoverExpandTimer();
        let hint = t.dropRemoveOverride;
        if (intent.targetSection === 'idle') {
          hint = dragState.source.pinned ? t.dropToIdleUnpin : t.dropToIdle;
        } else if (intent.targetSection === 'pinned') {
          hint = dragState.source.pinned ? t.dropToPinned : t.dropToPinnedPin;
        }
        updateGhostPositionAndHint(ev.clientX, ev.clientY, hint, false);
      } else {
        clearHoverExpandTimer();
        updateGhostPositionAndHint(ev.clientX, ev.clientY, t.dragPrompt, true);
      }
    }

    function onWinPointerUp(ev) {
      if (!dragState) return;
      if (ev.pointerId !== dragState.pointerId) return;
      const state = dragState;
      if (!state.active) {
        unbindActiveDragListeners();
        dragState = null;
        return;
      }
      suppressedClickSessionId = state.source.sessionId;
      suppressedClickUntil = Date.now() + CLICK_SUPPRESS_MS;

      const target = findDropTargetAtPoint(ev.clientX, ev.clientY) || state.lastTarget;
      const intent = resolvePointerDropIntent({ source: state.source, target });
      const keepExpandedId = intent.type === 'assign' ? intent.targetId : '';

      const wasAutoExpanded = Boolean(state.autoExpandedIds && keepExpandedId && state.autoExpandedIds.has(keepExpandedId));
      if (state.autoExpandedIds && state.autoExpandedIds.size > 0) {
        for (const fid of state.autoExpandedIds) {
          if (fid === keepExpandedId) continue;
          if (state.autoExpandedPrevMap && state.autoExpandedPrevMap.has(fid)) {
            const prevVal = state.autoExpandedPrevMap.get(fid);
            if (prevVal === undefined) delete folderState.collapsedById[fid];
            else folderState.collapsedById[fid] = prevVal;
          } else {
            folderState.collapsedById[fid] = true;
          }
          const wrapToClose = rootEl?.querySelector?.(`[${FOLDER_ROW_ATTR}="${fid}"]`);
          if (wrapToClose) applyFolderWrapCollapsedDom(wrapToClose, true);
        }
      }
      cleanupPointerDragVisuals({ restoreAutoExpanded: false });

      if (intent.type === 'assign') {
        void assignSessionToFolder(state.source.sessionId, intent.targetId, intent.targetName, { forceExpand: wasAutoExpanded });
      } else if (intent.type === 'unassign') {
        const sid = state.source.sessionId;
        const wasPinned = Boolean(state.source.pinned || isConversationCurrentlyPinned(sid));
        const targetSection = intent.targetSection || 'any';
        const sessObj = state.source.session || { id: sid, title: state.source.title, pinned: wasPinned };
        void (async () => {
          await unassignSession(sid, { announce: true });
          if (targetSection === 'idle' && wasPinned) {
            await runHostConversationAction('pin-conv', sessObj, state.source.sourceEl);
            render();
          } else if (targetSection === 'pinned' && !wasPinned) {
            await runHostConversationAction('pin-conv', sessObj, state.source.sourceEl);
            render();
          }
        })();
      } else if (intent.type === 'blocked') {
        showNotice(copy().dropCliBlocked, 3000);
      } else {
        render();
      }
    }

    function onDocClickCapture(ev) {
      if (!suppressedClickSessionId || Date.now() >= suppressedClickUntil) return;
      if (ev && ev.isTrusted === false) return;
      const statusMod = g?.AGSidebarStatus || win?.AGSidebarStatus || null;
      const nativeRow = ev?.target?.closest?.(NATIVE_ROW_SELECTOR);
      const convRow = ev?.target?.closest?.(`[${CONV_ROW_ATTR}]`);
      const hitSid = convRow
        ? String(convRow.getAttribute(CONV_ROW_ATTR) || '').trim()
        : (nativeRow ? resolveNativeRowSessionId(nativeRow, statusMod?.extractRowSessionId) : '');
      if (hitSid === suppressedClickSessionId) {
        ev.preventDefault();
        ev.stopPropagation();
        suppressedClickSessionId = '';
        suppressedClickUntil = 0;
      }
    }

    function isProjectFolderCollapsed(proj, currentSid) {
      void currentSid;
      if (
        folderState.collapsedById &&
        Object.hasOwn(folderState.collapsedById, proj.id) &&
        typeof folderState.collapsedById[proj.id] === 'boolean'
      ) {
        return folderState.collapsedById[proj.id];
      }
      return (Number(proj?.totalCount) || 0) === 0;
    }

    function applyDrawerCollapsedDom(drawerEl, isCollapsed) {
      if (!drawerEl) return;
      const collapsed = Boolean(isCollapsed);
      drawerEl.classList.toggle('is-collapsed', collapsed);
      drawerEl.inert = collapsed;
      if (collapsed) {
        drawerEl.setAttribute('inert', '');
        drawerEl.setAttribute('aria-hidden', 'true');
      } else {
        drawerEl.removeAttribute('inert');
        drawerEl.removeAttribute('aria-hidden');
      }
    }

    function applyFolderWrapCollapsedDom(wrap, isCollapsed) {
      if (!wrap) return false;
      const collapsed = Boolean(isCollapsed);
      if (!collapsed && typeof wrap.__agSfHydrateChildren === 'function') {
        const hydrate = wrap.__agSfHydrateChildren;
        wrap.__agSfHydrateChildren = null;
        try { hydrate(); } catch { }
      }
      if (wrap.__agSfFolderMeta) {
        wrap.__agSfFolderMeta.collapsed = collapsed;
      }
      const directChildren = Array.from(wrap.children || []);
      const row = directChildren.find((ch) => ch.classList?.contains('ag-sf-folder-row')) || null;
      const drawer = directChildren.find((ch) => ch.classList?.contains('ag-sf-folder-drawer')) || null;
      const mainBtn = row?.querySelector?.('.ag-sf-folder-btn') || null;
      if (mainBtn) {
        mainBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        const chev = mainBtn.querySelector?.('.ag-sf-chev');
        if (chev) chev.classList.toggle('is-open', !collapsed);
        const icon = mainBtn.querySelector?.('.ag-sf-folder-icon');
        if (icon) icon.innerHTML = collapsed ? SVG_FOLDER : SVG_FOLDER_OPEN;
      }
      if (collapsed && drawer && doc?.activeElement && drawer.contains?.(doc.activeElement)) {
        try { mainBtn?.focus?.(); } catch { }
      }
      applyDrawerCollapsedDom(drawer, collapsed);
      return true;
    }

    function toggleFolderWrapCollapsedInPlace(folderId, wrap, fallbackCollapsedFn) {
      const currentCollapsed = wrap?.__agSfFolderMeta
        ? Boolean(wrap.__agSfFolderMeta.collapsed)
        : Boolean(fallbackCollapsedFn());
      const nextCollapsed = !currentCollapsed;
      if (wrap && wrap.isConnected !== false) {
        applyFolderWrapCollapsedDom(wrap, nextCollapsed);
        void savePartialState({ collapsedPatch: { [folderId]: nextCollapsed } }, { skipRender: true });
      } else {
        void savePartialState({ collapsedPatch: { [folderId]: nextCollapsed } });
      }
    }

    function toggleSectionCollapsedInPlace() {
      const nextCollapsed = !folderState.sectionCollapsed;
      if (rootEl && rootEl.isConnected !== false) {
        const toggleBtn = rootEl.querySelector('.ag-sf-header-toggle');
        if (toggleBtn) {
          toggleBtn.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
          const chev = toggleBtn.querySelector('.ag-sf-chev');
          if (chev) chev.classList.toggle('is-open', !nextCollapsed);
        }
        const sectionDrawer = rootEl.querySelector('.ag-sf-section-drawer');
        if (!nextCollapsed && sectionDrawer && typeof sectionDrawer.__agSfHydrateSection === 'function') {
          const hydrateSec = sectionDrawer.__agSfHydrateSection;
          sectionDrawer.__agSfHydrateSection = null;
          try { hydrateSec(); } catch { }
        }
        if (nextCollapsed && sectionDrawer && doc?.activeElement && sectionDrawer.contains?.(doc.activeElement)) {
          try { toggleBtn?.focus?.(); } catch { }
        }
        applyDrawerCollapsedDom(sectionDrawer, nextCollapsed);
        void savePartialState({ sectionCollapsed: nextCollapsed }, { skipRender: true });
        syncNativeRowsVisibility(lastFiledSessionIds);
      } else {
        void savePartialState({ sectionCollapsed: nextCollapsed });
      }
    }

    function buildFolderDrawerElement(childrenEl, collapsed) {
      const drawer = doc.createElement('div');
      drawer.className = 'ag-sf-folder-drawer';
      const inner = doc.createElement('div');
      inner.className = 'ag-sf-folder-drawer-inner';
      if (childrenEl) inner.appendChild(childrenEl);
      drawer.appendChild(inner);
      applyDrawerCollapsedDom(drawer, collapsed);
      return drawer;
    }

    function renderVirtualFolderNode(node, currentSid) {
      const t = copy();
      const collapsed = folderState.collapsedById[node.id] === true;
      const wrap = doc.createElement('div');
      wrap.className = 'ag-sf-folder-wrap is-drop-eligible';
      wrap.setAttribute(FOLDER_ROW_ATTR, node.id);
      wrap.__agSfFolderMeta = { id: node.id, name: node.name, blocked: false, collapsed, isVirtual: true };

      const row = doc.createElement('div');
      row.className = 'ag-sf-folder-row';

      const mainBtn = doc.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'ag-sf-folder-btn';
      mainBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      mainBtn.addEventListener('click', () => {
        toggleFolderWrapCollapsedInPlace(node.id, wrap, () => folderState.collapsedById[node.id] === true);
      });

      const openFolderMenu = (anchor) => {
        const liveCollapsed = wrap.__agSfFolderMeta
          ? Boolean(wrap.__agSfFolderMeta.collapsed)
          : (folderState.collapsedById[node.id] === true);
        openMenuAt(anchor, [
          {
            label: node.pinned ? t.unpinFolder : t.pinFolder,
            onClick: () => savePartialState({ togglePinId: node.id })
          },
          {
            label: t.renameFolder,
            onClick: () => openFolderDialog({ mode: 'rename', folder: node })
          },
          {
            label: liveCollapsed ? t.expandFolder : t.collapseFolder,
            onClick: () => toggleFolderWrapCollapsedInPlace(node.id, wrap, () => liveCollapsed)
          },
          { sep: true },
          {
            label: t.deleteFolder,
            danger: true,
            onClick: () => openDeleteFolderConfirm(node)
          }
        ], mainBtn);
      };

      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openFolderMenu({ x: ev.clientX, y: ev.clientY });
      });

      const chev = doc.createElement('span');
      chev.className = `ag-sf-chev${collapsed ? '' : ' is-open'}`;
      chev.innerHTML = SVG_CHEVRON;
      mainBtn.appendChild(chev);

      const icon = doc.createElement('span');
      icon.className = 'ag-sf-folder-icon';
      icon.setAttribute('data-color', node.color || 'default');
      icon.innerHTML = collapsed ? SVG_FOLDER : SVG_FOLDER_OPEN;
      mainBtn.appendChild(icon);

      const name = doc.createElement('span');
      name.className = 'ag-sf-folder-name';
      name.textContent = node.name;
      mainBtn.appendChild(name);

      if (node.pinned) {
        const pin = doc.createElement('span');
        pin.className = 'ag-sf-pin-mark';
        pin.innerHTML = SVG_PIN;
        mainBtn.appendChild(pin);
      }

      const actions = doc.createElement('div');
      actions.className = 'ag-sf-row-actions';

      const addBtn = doc.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'ag-sf-icon-btn ag-sf-act-hover';
      addBtn.title = t.newChatInFolder;
      addBtn.setAttribute('aria-label', t.newChatInFolder);
      addBtn.disabled = Boolean(creatingFolderKey);
      addBtn.innerHTML = SVG_PLUS;
      addBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const targetPid = node.parentProjectId || OUTSIDE_OF_PROJECT_ID;
        void handleCreateConversation(targetPid, node.id, node.id);
      });

      const moreBtn = doc.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ag-sf-icon-btn ag-sf-act-hover';
      moreBtn.title = t.moreActions;
      moreBtn.setAttribute('aria-label', t.moreActions);
      moreBtn.innerHTML = SVG_MORE;
      moreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openFolderMenu(moreBtn);
      });

      const itemCount = node.items.length;
      const count = doc.createElement('span');
      count.className = itemCount === 0 ? 'ag-sf-count is-zero' : 'ag-sf-count';
      count.textContent = String(itemCount);

      actions.appendChild(addBtn);
      actions.appendChild(moreBtn);
      actions.appendChild(count);

      row.appendChild(mainBtn);
      row.appendChild(actions);
      wrap.appendChild(row);

      const buildChildren = () => {
        const children = doc.createElement('div');
        children.className = 'ag-sf-children';
        if (node.items.length === 0) {
          const empty = doc.createElement('div');
          empty.className = 'ag-sf-empty';
          empty.textContent = t.emptyFolder;
          children.appendChild(empty);
        } else {
          for (const s of node.items) {
            children.appendChild(renderConversationRow(s, currentSid, node.id));
          }
        }
        return children;
      };
      if (collapsed) {
        const drawer = buildFolderDrawerElement(null, true);
        const inner = drawer.firstElementChild;
        wrap.__agSfHydrateChildren = () => {
          if (inner && inner.childElementCount === 0) {
            inner.appendChild(buildChildren());
          }
        };
        wrap.appendChild(drawer);
      } else {
        wrap.appendChild(buildFolderDrawerElement(buildChildren(), false));
      }
      return wrap;
    }

    function renderProjectFolderNode(proj, currentSid) {
      const t = copy();
      const collapsed = isProjectFolderCollapsed(proj, currentSid);
      const blocked = !proj.rehomeEligible;
      const wrap = doc.createElement('div');
      wrap.className = `ag-sf-folder-wrap${blocked ? '' : ' is-drop-eligible'}`;
      wrap.setAttribute(FOLDER_ROW_ATTR, proj.id);
      wrap.__agSfFolderMeta = { id: proj.id, name: proj.name, blocked, collapsed, isVirtual: false };

      const row = doc.createElement('div');
      row.className = 'ag-sf-folder-row';

      const mainBtn = doc.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'ag-sf-folder-btn';
      mainBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      mainBtn.addEventListener('click', () => {
        toggleFolderWrapCollapsedInPlace(proj.id, wrap, () => isProjectFolderCollapsed(proj, currentSid));
      });

      const openProjMenu = (anchor) => {
        const liveCollapsed = wrap.__agSfFolderMeta
          ? Boolean(wrap.__agSfFolderMeta.collapsed)
          : isProjectFolderCollapsed(proj, currentSid);
        openMenuAt(anchor, [
          {
            label: proj.pinned ? t.unpinFolder : t.pinFolder,
            onClick: () => savePartialState({ togglePinId: proj.id })
          },
          {
            label: t.newSubfolder,
            onClick: () => openFolderDialog({ mode: 'create', defaultParentProjectId: proj.id })
          },
          {
            label: liveCollapsed ? t.expandFolder : t.collapseFolder,
            onClick: () => toggleFolderWrapCollapsedInPlace(proj.id, wrap, () => liveCollapsed)
          }
        ], mainBtn);
      };

      row.addEventListener('contextmenu', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openProjMenu({ x: ev.clientX, y: ev.clientY });
      });

      const chev = doc.createElement('span');
      chev.className = `ag-sf-chev${collapsed ? '' : ' is-open'}`;
      chev.innerHTML = SVG_CHEVRON;
      mainBtn.appendChild(chev);

      const icon = doc.createElement('span');
      icon.className = 'ag-sf-folder-icon';
      icon.innerHTML = collapsed ? SVG_FOLDER : SVG_FOLDER_OPEN;
      mainBtn.appendChild(icon);

      const name = doc.createElement('span');
      name.className = 'ag-sf-folder-name';
      name.textContent = proj.name;
      mainBtn.appendChild(name);

      if (proj.isCliProject) {
        const tag = doc.createElement('span');
        tag.className = 'ag-sf-tag';
        tag.textContent = t.cliBadge;
        mainBtn.appendChild(tag);
      }

      if (proj.pinned) {
        const pin = doc.createElement('span');
        pin.className = 'ag-sf-pin-mark';
        pin.innerHTML = SVG_PIN;
        mainBtn.appendChild(pin);
      }

      const actions = doc.createElement('div');
      actions.className = 'ag-sf-row-actions';

      const addBtn = doc.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'ag-sf-icon-btn ag-sf-act-hover';
      addBtn.title = t.newChatInFolder;
      addBtn.setAttribute('aria-label', t.newChatInFolder);
      addBtn.disabled = Boolean(creatingFolderKey);
      addBtn.innerHTML = SVG_PLUS;
      addBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        void handleCreateConversation(proj.id, '', proj.id);
      });

      const moreBtn = doc.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'ag-sf-icon-btn ag-sf-act-hover';
      moreBtn.title = t.moreActions;
      moreBtn.setAttribute('aria-label', t.moreActions);
      moreBtn.innerHTML = SVG_MORE;
      moreBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openProjMenu(moreBtn);
      });

      const totalCount = proj.totalCount;
      const count = doc.createElement('span');
      count.className = totalCount === 0 ? 'ag-sf-count is-zero' : 'ag-sf-count';
      count.textContent = String(totalCount);

      actions.appendChild(addBtn);
      actions.appendChild(moreBtn);
      actions.appendChild(count);

      row.appendChild(mainBtn);
      row.appendChild(actions);
      wrap.appendChild(row);

      const buildChildren = () => {
        const children = doc.createElement('div');
        children.className = 'ag-sf-children';
        for (const sf of proj.subfolders) {
          children.appendChild(renderVirtualFolderNode(sf, currentSid));
        }
        const items = proj.directItems;
        if (items.length === 0 && proj.subfolders.length === 0) {
          const empty = doc.createElement('div');
          empty.className = 'ag-sf-empty';
          empty.textContent = t.emptyFolder;
          children.appendChild(empty);
        } else {
          for (const s of items) {
            children.appendChild(renderConversationRow(s, currentSid, proj.id));
          }
        }
        return children;
      };
      if (collapsed) {
        const drawer = buildFolderDrawerElement(null, true);
        const inner = drawer.firstElementChild;
        wrap.__agSfHydrateChildren = () => {
          if (inner && inner.childElementCount === 0) {
            inner.appendChild(buildChildren());
          }
        };
        wrap.appendChild(drawer);
      } else {
        wrap.appendChild(buildFolderDrawerElement(buildChildren(), false));
      }
      return wrap;
    }

    function ensureMountedPosition() {
      if (!doc || !enabled) return false;
      const anchor = findFoldersAnchor(doc);
      if (!anchor || !anchor.parent) return false;
      ensureStyles();
      if (!rootEl || !rootEl.isConnected) {
        rootEl = doc.createElement('section');
        markOwned(rootEl);
        rootEl.className = 'ag-sf-root';
        rootEl.setAttribute('data-testid', SECTION_TESTID);
        rootEl.setAttribute('aria-label', copy().heading);
        rootEl.setAttribute('data-theme', String(getTheme() || 'dark'));
      }
      if (rootEl.parentElement !== anchor.parent || (anchor.beforeNode && rootEl.nextElementSibling !== anchor.beforeNode)) {
        anchor.parent.insertBefore(rootEl, anchor.beforeNode || null);
      }
      return true;
    }

    function isNativePinnedRow(row, cid, liveSummaries) {
      if (!row) return false;
      if (row.getAttribute?.('data-pinned') === 'true') return true;
      if (row.closest?.('[data-testid="sidebar-pinned-section"], [data-testid="pinned-conversations-section"], [data-section-id="pinned"]')) {
        return true;
      }
      const rec = (liveSummaries && cid) ? liveSummaries[cid] : null;
      if (rec?.annotations?.pinned === true || rec?.pinned === true || rec?.isPinned === true) {
        return true;
      }
      const idxWrap = row.closest?.('[data-index]');
      const listEl = idxWrap ? row.closest?.(SIDEBAR_LIST_SELECTOR) : null;
      if (idxWrap && listEl) {
        const rowIdx = Number.parseInt(String(idxWrap.getAttribute?.('data-index') ?? ''), 10);
        const pinnedHdr = listEl.querySelector?.('[data-testid="pinned-section-header"], [data-testid="section-header"][data-section-id="pinned"], [data-testid="section-header"][data-title="Pinned"]');
        const pinnedWrap = pinnedHdr?.closest?.('[data-index]');
        const pinnedIdx = pinnedWrap ? Number.parseInt(String(pinnedWrap.getAttribute?.('data-index') ?? ''), 10) : NaN;
        if (Number.isInteger(rowIdx) && Number.isInteger(pinnedIdx) && rowIdx > pinnedIdx) {
          const mainHdr = listEl.querySelector?.('[data-testid="main-section-header"], [data-testid="section-header"][data-section-id="main-section-header"], [data-testid="section-header"][data-title="Projects"], [data-testid="spacer-section-pinned"]');
          const mainWrap = mainHdr?.closest?.('[data-index]');
          const mainIdx = mainWrap ? Number.parseInt(String(mainWrap.getAttribute?.('data-index') ?? ''), 10) : NaN;
          if (Number.isInteger(mainIdx) && rowIdx < mainIdx) return true;
        }
      }
      return false;
    }

    function syncNativeRowsVisibility(filedSessionIds) {
      if (!doc) return;
      const shouldHide = enabled
        && folderState.sectionCollapsed !== true
        && folderState.hideFiledFromNativeList === true
        && !isBatchModeActive();
      if (!shouldHide) {
        clearAllNativeHiddenMarks();
        return;
      }
      const statusMod = g?.AGSidebarStatus || win?.AGSidebarStatus || null;
      const liveSummaries = readLiveSummaries();
      const rows = doc.querySelectorAll?.(NATIVE_ROW_SELECTOR) || [];
      for (const row of rows) {
        if (!row) continue;
        const cid = resolveNativeRowSessionId(row, statusMod?.extractRowSessionId);
        const isPinnedNative = isNativePinnedRow(row, cid, liveSummaries);
        const isFiled = Boolean(!isPinnedNative && cid && filedSessionIds && filedSessionIds.has(cid));
        if (isFiled) {
          if (row.getAttribute(FILED_NATIVE_ATTR) !== 'true') {
            row.setAttribute(FILED_NATIVE_ATTR, 'true');
          }
        } else if (row.getAttribute(FILED_NATIVE_ATTR) === 'true') {
          row.removeAttribute(FILED_NATIVE_ATTR);
        }
      }
    }

    function clearAllNativeHiddenMarks() {
      if (!doc) return;
      doc.querySelectorAll?.(`${NATIVE_ROW_SELECTOR}[${FILED_NATIVE_ATTR}="true"]`)?.forEach?.((r) => {
        r.removeAttribute(FILED_NATIVE_ATTR);
      });
    }

    function buildFoldersRenderSignature(grouped, currentSid, themeStr, langStr) {
      const vfSig = grouped.topVirtualFolders.map((vf) => (
        `${vf.id}:${vf.name}:${vf.color}:${vf.pinned ? 1 : 0}:${folderState.collapsedById[vf.id] === true ? 1 : 0}:${vf.items.map((s) => `${s.id}:${s.title}:${s.isRunning ? 1 : 0}:${s.pinned ? 1 : 0}`).join(',')}`
      )).join(';');
      const pfSig = grouped.projectFolders.filter((p) => !p.isOutsideOfProject).map((pf) => (
        `${pf.id}:${pf.name}:${pf.pinned ? 1 : 0}:${isProjectFolderCollapsed(pf, currentSid) ? 1 : 0}:${pf.totalCount}:${pf.subfolders.map((sf) => `${sf.id}:${sf.name}:${sf.items.length}`).join('.')}:${pf.directItems.map((s) => `${s.id}:${s.title}:${s.isRunning ? 1 : 0}:${s.pinned ? 1 : 0}`).join(',')}`
      )).join(';');
      return [
        themeStr,
        langStr,
        currentSid,
        creatingFolderKey,
        noticeObj ? noticeObj.text : '',
        folderState.sectionCollapsed ? 1 : 0,
        folderState.hideEmptyProjects ? 1 : 0,
        folderState.hideFiledFromNativeList ? 1 : 0,
        folderState.shareAcrossAccounts !== false ? 1 : 0,
        dragState?.active ? 1 : 0,
        vfSig,
        pfSig
      ].join('|');
    }

    function render(renderOpts = {}) {
      if (disposed || !enabled || !doc) return;
      if (editingSessionId) {
        const liveInput = rootEl?.querySelector?.('.ag-sf-inline-input');
        if (liveInput && liveInput.isConnected !== false) {
          deferredRenderAfterEdit = true;
          return;
        }
        editingSessionId = '';
        editingDraft = '';
      }
      if (dragState?.active && renderOpts.allowDuringDrag !== true) {
        deferredRenderAfterEdit = true;
        return;
      }
      if (!ensureMountedPosition()) return;
      syncReduxSubscription();
      ensureScrollDeferralBinding();

      const themeStr = String(getTheme() || 'dark');
      const langStr = String(getLang() || 'zh-CN');
      const t = copy();
      const liveSummaries = readLiveSummaries();
      lastReduxSummariesRef = liveSummaries;
      const grouped = groupConversationsForFolders({
        summaries: liveSummaries,
        projects,
        folderState,
        archivedIds: getArchivedSessionIds(),
        quarantinedIds: getQuarantinedSessionIds(),
        fallbackTitle: t.untitled
      });
      lastGroupedSnapshot = grouped;
      lastFiledSessionIds = grouped.filedSessionIds;
      syncNativeRowsVisibility(grouped.filedSessionIds);
      const currentSid = String(getCurrentSessionId() || '').trim();
      lastRenderedCurrentSid = currentSid;

      const nextRenderSig = buildFoldersRenderSignature(grouped, currentSid, themeStr, langStr);
      if (
        renderOpts.force !== true
        && nextRenderSig === lastFullRenderSig
        && rootEl
        && rootEl.isConnected
        && rootEl.childElementCount > 0
      ) {
        return;
      }
      lastFullRenderSig = nextRenderSig;

      const prevTreeScroll = rootEl.querySelector('.ag-sf-tree')?.scrollTop || 0;
      rootEl.setAttribute('data-theme', themeStr);
      rootEl.setAttribute('aria-label', t.heading);

      rootEl.innerHTML = '';

      const header = doc.createElement('div');
      header.className = 'ag-sf-header';

      const toggleBtn = doc.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'ag-sf-header-toggle';
      toggleBtn.setAttribute('aria-expanded', folderState.sectionCollapsed ? 'false' : 'true');
      toggleBtn.addEventListener('click', () => {
        toggleSectionCollapsedInPlace();
      });

      const projectCount = grouped.projectFolders.filter((p) => !p.isOutsideOfProject).length;

      const titleSpan = doc.createElement('span');
      titleSpan.className = 'ag-sf-header-title';
      titleSpan.textContent = t.heading;
      toggleBtn.appendChild(titleSpan);

      const countSpan = doc.createElement('span');
      countSpan.className = 'ag-sf-header-count';
      countSpan.textContent = String(projectCount);
      toggleBtn.appendChild(countSpan);

      const chev = doc.createElement('span');
      chev.className = `ag-sf-chev${folderState.sectionCollapsed ? '' : ' is-open'}`;
      chev.innerHTML = SVG_CHEVRON;
      toggleBtn.appendChild(chev);

      const hActions = doc.createElement('div');
      hActions.className = 'ag-sf-header-actions';

      const newFldBtn = doc.createElement('button');
      newFldBtn.type = 'button';
      newFldBtn.className = 'ag-sf-icon-btn';
      newFldBtn.title = t.newFolder;
      newFldBtn.setAttribute('aria-label', t.newFolder);
      newFldBtn.innerHTML = SVG_PLUS;
      newFldBtn.addEventListener('click', () => openFolderDialog({ mode: 'create' }));

      const refreshBtn = doc.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'ag-sf-icon-btn';
      refreshBtn.setAttribute('data-ag-sf-refresh', 'true');
      refreshBtn.title = t.refresh;
      refreshBtn.setAttribute('aria-label', t.refresh);
      refreshBtn.innerHTML = SVG_REFRESH;
      syncRefreshButtonDom(refreshBtn);
      refreshBtn.addEventListener('click', () => triggerHeaderRefresh());

      const optsBtn = doc.createElement('button');
      optsBtn.type = 'button';
      optsBtn.className = 'ag-sf-icon-btn';
      optsBtn.setAttribute('data-ag-sf-options', 'true');
      optsBtn.title = t.options;
      optsBtn.setAttribute('aria-label', t.options);
      optsBtn.innerHTML = SVG_GEAR;
      optsBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openOptionsPopover(optsBtn);
      });

      hActions.appendChild(newFldBtn);
      hActions.appendChild(refreshBtn);
      hActions.appendChild(optsBtn);

      header.appendChild(toggleBtn);
      header.appendChild(hActions);
      rootEl.appendChild(header);

      if (dragState?.active) {
        dragBannerEl = null;
        ensureDragBanner();
      }

      if (noticeObj) {
        rootEl.appendChild(buildNoticeElement(noticeObj));
      }

      const sectionDrawer = doc.createElement('div');
      sectionDrawer.className = 'ag-sf-section-drawer';
      const sectionDrawerInner = doc.createElement('div');
      sectionDrawerInner.className = 'ag-sf-section-drawer-inner';

      const tree = doc.createElement('div');
      tree.className = 'ag-sf-tree';
      tree.setAttribute('data-native-scrollbar', 'true');

      const populateTreeNodes = () => {
        const snap = lastGroupedSnapshot || grouped;
        for (const vf of snap.topVirtualFolders) {
          tree.appendChild(renderVirtualFolderNode(vf, currentSid));
        }
        for (const pf of snap.projectFolders) {
          if (pf.isOutsideOfProject) continue;
          if (folderState.hideEmptyProjects && pf.totalCount === 0 && !pf.pinned) continue;
          tree.appendChild(renderProjectFolderNode(pf, currentSid));
        }
      };

      if (folderState.sectionCollapsed === true) {
        sectionDrawer.__agSfHydrateSection = () => {
          if (tree.childElementCount === 0) {
            populateTreeNodes();
          }
        };
      } else {
        populateTreeNodes();
      }

      sectionDrawerInner.appendChild(tree);
      sectionDrawer.appendChild(sectionDrawerInner);
      applyDrawerCollapsedDom(sectionDrawer, folderState.sectionCollapsed === true);
      rootEl.appendChild(sectionDrawer);
      if (prevTreeScroll > 0 && !folderState.sectionCollapsed) tree.scrollTop = prevTreeScroll;
    }

    function onRehomeOrMutatedEvent(ev) {
      if (disposed || !enabled) return;
      const detail = ev?.detail || {};
      const act = String(detail.action || '').trim().toLowerCase();
      if (
        (act === 'delete' && detail.mode === 'permanent')
        || act === 'empty_vault'
        || act === 'emptyvault'
      ) {
        if (Array.isArray(detail.sessionIds) && detail.sessionIds.length > 0) {
          void purgeDeletedSessionOverrides(detail.sessionIds);
        }
        scheduleRender(120);
        return;
      }
      if (act === 'rehome_undo' && detail.newSessionId) {
        void purgeDeletedSessionOverrides([detail.newSessionId]);
        scheduleRender(120);
        return;
      }
      const newId = String(detail.newSessionId || '').trim();
      const oldCandidates = [];
      if (detail.oldSessionId) oldCandidates.push(String(detail.oldSessionId).trim());
      if (detail.sessionId) oldCandidates.push(String(detail.sessionId).trim());
      if (Array.isArray(detail.migratedIds)) {
        for (const id of detail.migratedIds) {
          if (id) oldCandidates.push(String(id).trim());
        }
      }
      if (newId && oldCandidates.length > 0 && !backendDegradedReadOnly) {
        const reqEpoch = scopeEpoch;
        for (const oldId of oldCandidates) {
          if (!oldId || oldId === newId) continue;
          callBackend({
            action: 'remap_session',
            oldSessionId: oldId,
            newSessionId: newId,
            keepOld: true,
            virtualOnly: true
          }).then((res) => {
            if (disposed || !enabled || reqEpoch !== scopeEpoch) return;
            if (res.ok && res.state) {
              mergeServerStatePreservingInFlight(res.state, { preserveLocalPrefs: true });
              writeLocalMirror();
              render({ force: true });
            }
          });
        }
      } else {
        scheduleRender(120);
      }
    }

    function onWindowBlurOrHidden() {
      if (dragState) cancelPointerDrag();
    }

    function onNativeListScrollSettled() {
      if (scrollIdleTimer) {
        clearTimeout(scrollIdleTimer);
        scrollIdleTimer = null;
      }
      isNativeListScrolling = false;
      if (deferredRenderAfterScroll && !disposed && enabled && !editingSessionId && !dragState?.active) {
        deferredRenderAfterScroll = false;
        scheduleRender(16);
      }
    }

    function onNativeListScroll() {
      if (disposed || !enabled) return;
      isNativeListScrolling = true;
      if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
      scrollIdleTimer = setTimeout(onNativeListScrollSettled, 140);
    }

    function detachScrollDeferralBinding() {
      if (scrollIdleTimer) {
        clearTimeout(scrollIdleTimer);
        scrollIdleTimer = null;
      }
      isNativeListScrolling = false;
      deferredRenderAfterScroll = false;
      if (scrollElBound) {
        try { scrollElBound.removeEventListener?.('scroll', onNativeListScroll); } catch { }
        try { scrollElBound.removeEventListener?.('scrollend', onNativeListScrollSettled); } catch { }
        scrollElBound = null;
      }
    }

    function ensureScrollDeferralBinding() {
      if (disposed || !enabled || !doc) return;
      const listEl = doc.querySelector?.(SIDEBAR_LIST_SELECTOR) || null;
      if (listEl === scrollElBound) return;
      detachScrollDeferralBinding();
      if (listEl && typeof listEl.addEventListener === 'function') {
        scrollElBound = listEl;
        try { listEl.addEventListener('scroll', onNativeListScroll, { passive: true }); } catch { }
        try { listEl.addEventListener('scrollend', onNativeListScrollSettled, { passive: true }); } catch { }
      }
    }

    function handleObservedMutations(mutations) {
      if (disposed || !enabled) return;
      if (!rootEl || !rootEl.isConnected) {
        scheduleRender(120);
        return;
      }
      const needRowVisibilitySync = folderState.sectionCollapsed !== true
        && folderState.hideFiledFromNativeList === true
        && lastFiledSessionIds.size > 0;
      if (!needRowVisibilitySync) return;
      const isInChat = g?.AGSidebarRecent?.isInsideChatStreamSubtree;
      for (const m of mutations) {
        if (m.type === 'childList' && m.addedNodes && m.addedNodes.length > 0) {
          if (rootEl.contains(m.target)) continue;
          if (typeof isInChat === 'function' && isInChat(m.target)) continue;
          scheduleVisibilitySync();
          break;
        }
      }
    }

    function attachRuntimeBindings() {
      if (runtimeBound || disposed || !doc) return;
      runtimeBound = true;
      doc.addEventListener?.('keydown', onDocKeydown, true);
      doc.addEventListener?.('pointerdown', onDocPointerDownMenuClose, true);
      doc.addEventListener?.('pointerdown', onDocPointerDown, true);
      doc.addEventListener?.('click', onDocClickCapture, true);
      win?.addEventListener?.('blur', onWindowBlurOrHidden);
      doc.addEventListener?.('visibilitychange', onWindowBlurOrHidden);
      win?.addEventListener?.('ag-host-theme-palette-change', onThemePaletteChange);
      win?.addEventListener?.('ag-session-rehomed', onRehomeOrMutatedEvent);
      win?.addEventListener?.('ag-sidebar-batch-mutated', onRehomeOrMutatedEvent);
      ensureScrollDeferralBinding();

      const sharedBus = (doc.defaultView || win)?.__AGHostDomMutationBus;
      if (sharedBus && sharedBus.doc === doc && sharedBus.sidebarDomBus && typeof sharedBus.sidebarDomBus.subscribe === 'function') {
        mountBusUnsub = sharedBus.sidebarDomBus.subscribe(handleObservedMutations);
      } else if (typeof MutationObserver === 'function') {
        const scopeRoot = doc.querySelector?.('[data-testid="left-sidebar"]')
          || doc.querySelector?.(SIDEBAR_LIST_SELECTOR)?.parentElement
          || doc.body;
        if (scopeRoot) {
          mountObserver = new MutationObserver(handleObservedMutations);
          mountObserver.observe(scopeRoot, { childList: true, subtree: true });
        }
      }
    }

    function detachRuntimeBindings() {
      if (!runtimeBound) return;
      runtimeBound = false;
      unbindActiveDragListeners();
      detachScrollDeferralBinding();
      if (renderTimer) { clearTimeout(renderTimer); renderTimer = null; }
      if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
      if (visibilitySyncRaf) {
        try {
          if (typeof win?.cancelAnimationFrame === 'function') win.cancelAnimationFrame(visibilitySyncRaf);
          else clearTimeout(visibilitySyncRaf);
        } catch { }
        visibilitySyncRaf = null;
      }
      if (mountBusUnsub) { try { mountBusUnsub(); } catch { } mountBusUnsub = null; }
      if (mountObserver) { try { mountObserver.disconnect(); } catch { } mountObserver = null; }
      if (reduxUnsub) { try { reduxUnsub(); } catch { } reduxUnsub = null; }
      boundStore = null;
      lastReduxSummariesRef = null;
      lastFullRenderSig = '';

      doc?.removeEventListener?.('keydown', onDocKeydown, true);
      doc?.removeEventListener?.('pointerdown', onDocPointerDownMenuClose, true);
      doc?.removeEventListener?.('pointerdown', onDocPointerDown, true);
      doc?.removeEventListener?.('click', onDocClickCapture, true);
      win?.removeEventListener?.('blur', onWindowBlurOrHidden);
      doc?.removeEventListener?.('visibilitychange', onWindowBlurOrHidden);
      win?.removeEventListener?.('ag-host-theme-palette-change', onThemePaletteChange);
      win?.removeEventListener?.('ag-session-rehomed', onRehomeOrMutatedEvent);
      win?.removeEventListener?.('ag-sidebar-batch-mutated', onRehomeOrMutatedEvent);
    }

    function mount() {
      if (disposed || mounted || !doc) return;
      mounted = true;
      doc.querySelectorAll?.('[data-ag-sf-set-draggable="true"], [data-ag-sf-drag-bound="true"]')?.forEach?.((r) => {
        if (r.getAttribute('data-ag-sf-set-draggable') === 'true') {
          r.removeAttribute('draggable');
          r.removeAttribute('data-ag-sf-set-draggable');
        }
        r.removeAttribute('data-ag-sf-drag-bound');
      });

      if (enabled) {
        attachRuntimeBindings();
        render({ force: true });
        void loadFromBackend();
      }
    }

    function setEnabled(next) {
      const nextBool = Boolean(next);
      if (nextBool === enabled) return;
      enabled = nextBool;
      if (!enabled) {
        stopRefreshSpinNow();
        cancelPointerDrag();
        editingSessionId = '';
        editingDraft = '';
        clearAllNativeHiddenMarks();
        closeMenu(false);
        closeDialog(false);
        detachRuntimeBindings();
        if (rootEl) {
          try { rootEl.remove(); } catch { }
          rootEl = null;
        }
        if (styleEl) {
          try { styleEl.remove(); } catch { }
          styleEl = null;
        }
      } else if (mounted && !disposed) {
        attachRuntimeBindings();
        render({ force: true });
        if (!loadedOnce) void loadFromBackend();
      }
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      mounted = false;
      pendingNav = null;
      editingSessionId = '';
      editingDraft = '';
      stopRefreshSpinNow();
      cancelPointerDrag();
      detachRuntimeBindings();
      clearAllNativeHiddenMarks();
      closeMenu(false);
      closeDialog(false);
      if (rootEl) { try { rootEl.remove(); } catch { } rootEl = null; }
      if (styleEl) { try { styleEl.remove(); } catch { } styleEl = null; }
    }

    function setAccountScopeKey(nextScopeKey) {
      const normalized = String(nextScopeKey || '').trim();
      if (normalized === accountScopeOverride && loadedOnce) return;
      accountScopeOverride = normalized;
      if (folderState.shareAcrossAccounts !== false && loadedOnce) {
        if (mounted && enabled) {
          void loadFromBackend();
        }
        return;
      }
      stopRefreshSpinNow();
      scopeEpoch += 1;
      loadInFlight = false;
      loadedOnce = false;
      mutationSeqBySid.clear();
      inFlightSessionMutations.clear();
      confirmedOverrides = {};
      folderState = {
        sectionCollapsed: false,
        hideEmptyProjects: false,
        showUnassignedFolder: false,
        hideFiledFromNativeList: false,
        shareAcrossAccounts: folderState.shareAcrossAccounts !== false,
        collapsedById: { [OUTSIDE_OF_PROJECT_ID]: true },
        pinnedFolderIds: [],
        customFolders: [],
        sessionFolderOverrides: {}
      };
      clearAllNativeHiddenMarks();
      render();
      if (mounted && enabled) {
        void loadFromBackend();
      }
    }

    return {
      mount,
      render,
      refresh: loadFromBackend,
      setAccountScopeKey,
      setEnabled,
      dispose,
      isBatchModeActive,
      getState: () => ({ projects: [...projects], folderState: { ...folderState }, enabled, mounted })
    };
  }

  const exported = {
    STYLE_ID,
    SECTION_TESTID,
    GHOST_TESTID,
    SIDEBAR_FOLDERS_I18N,
    FOLDER_COLOR_TOKENS,
    OUTSIDE_OF_PROJECT_ID,
    DEFAULT_CLI_PROJECT_ID,
    buildSidebarFoldersCss,
    extractConversationProjectId,
    extractConversationTimestampMs,
    isHiddenConversationRecord,
    resolveNativeRowSessionId,
    shouldIgnoreRenameKey,
    resolvePointerDropIntent,
    buildConversationMenuItems,
    groupConversationsForFolders,
    findFoldersAnchor,
    createSidebarFoldersController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSidebarFolders = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
