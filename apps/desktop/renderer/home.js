const $ = (id) => document.getElementById(id);

const STORAGE_KEYS = {
  analysis: 'xuanwo-local-analysis-sessions-v1',
  debugEvents: 'xuanwo-local-debug-events-v1',
};

const ACTIVE_ANALYSIS_STATUSES = new Set([
  'submitting',
  'queued',
  'reading_chat',
  'reading_source',
  'reading_context',
  'retrieving_memory',
  'analyzing',
  'generating',
  'streaming',
  'reconnecting',
  'repairing',
  'personality',
  'running',
  'processing',
]);

const ANALYSIS_STAGE_DETAILS = {
  submitting: { label: '正在提交分析任务', progress: 8 },
  queued: { label: '分析任务正在排队', progress: 14 },
  reading_chat: { label: '正在读取聊天记录', progress: 20 },
  reading_source: { label: '正在读取聊天记录', progress: 20 },
  reading_context: { label: '正在读取分析快照', progress: 24 },
  retrieving_memory: { label: '正在检索相关记忆', progress: 38 },
  analyzing: { label: '正在分析情绪和关系', progress: 56 },
  running: { label: '正在分析情绪和关系', progress: 56 },
  generating: { label: '正在整理分析结论', progress: 74 },
  streaming: { label: '正在生成分析报告', progress: 84 },
  reconnecting: { label: '正在重新连接', progress: 0 },
  repairing: { label: '正在补全报告', progress: 84 },
  personality: { label: '正在补充 MBTI 解读', progress: 94 },
};

const ANALYSIS_STREAM_SECTION_ORDER = [
  'hero_summary',
  'conversation',
  'summary',
  'contribution_analysis',
  'timeline',
  'topic_summary',
  'metrics',
  'interaction_patterns',
  'risks',
  'actions',
  'communication_profile',
];

const STREAMING_REPORT_BLOCKS = [
  { key: 'hero_summary', label: '摘要与关系概览' },
  { key: 'conversation', label: '这次看了哪些消息' },
  { key: 'summary', label: '分析摘要' },
  { key: 'contribution_analysis', label: '双方投入' },
  { key: 'timeline', label: '时间线与情绪阶段' },
  { key: 'topic_summary', label: '聊天主题' },
  { key: 'metrics', label: '统计与节奏' },
  { key: 'interaction_patterns', label: '互动模式' },
  { key: 'risks', label: '风险与安全' },
  { key: 'actions', label: '后续建议' },
  { key: 'communication_profile', label: '沟通风格' },
  { key: 'growth_review', label: '成长复盘' },
];

const ANALYSIS_SECTION_LABELS = {
  summary: '分析摘要',
  facts: '事实',
  user_feelings: '用户感受',
  emotions: '用户感受',
  inferences: '合理推测',
  reasonable_inferences: '合理推测',
  unknowns: '未知信息',
  uncertainties: '未知信息',
  risks: '风险提示',
  risk: '风险提示',
  advice: '建议',
  reply_draft: '回复草稿',
  citations: '证据引用',
  live: '实时分析',
};

const CHAT_STATUS_LABELS = {
  cancelling: '正在请求AI 服务停止回复',
  idle: '准备连接聊天',
  connecting: '正在连接聊天',
  connected: '已连接，可以直接输入',
  sending: '正在读取上下文',
  streaming: '正在生成回复',
  recovering: '连接中断，正在恢复之前的进度',
  completed: '本轮回复已完成',
  cancelled: '已停止接收本轮回复',
  error: '上次回复未完成，可以重试',
};

// 只显示本机分类，不把接口原始错误、私聊内容或凭据带到提示里。
function chatProblem(problem) {
  const code=problem?.code;
  const text={
    AI_NETWORK_ERROR:'连接不上 AI 服务，请检查网络和服务地址',
    AI_STREAM_INTERRUPTED:'回复中途断开，重试会重新获取完整回复',
    AI_STREAM_INVALID:'收到的回复格式有误，请重试或检查接口设置',
    AI_EMPTY_RESPONSE:'AI 没有返回正文，可以重试',
    AI_PROVIDER_TIMEOUT:'等待回复超时，请稍后重试',
    AI_UPSTREAM_TIMEOUT:'AI 服务响应超时，请稍后重试',
    AI_UPSTREAM_BUSY:'AI 服务暂时繁忙，请稍后重试',
    AI_PROVIDER_ERROR:'AI 服务返回错误，请稍后重试',
    AI_RESPONSE_INCOMPLETE:'模型未完成文字回复，请重试或更换模型',
    AI_RESPONSE_TRUNCATED:'回复达到长度上限，重试会请 AI 精简回答',
    AI_RESPONSE_TOO_LARGE:'回复过长，请让 AI 分段回答',
    AI_CONTEXT_LIMIT:'上下文过长，请减少引用或换用支持更长对话的模型',
    AI_CONTENT_FILTER:'AI 服务因内容限制停止了回复',
    AI_BILLING:'AI 服务额度不足，请检查服务商账户',
    AI_HTTP_401:'密钥无效或过期，请在设置中检查',
    AI_HTTP_403:'当前账号没有使用权限，请检查模型权限',
    AI_HTTP_404:'找不到模型或接口，请检查设置',
    AI_HTTP_429:'请求过于频繁，请稍后重试',
    AI_NOT_CONFIGURED:'请先在设置里配置 AI 服务',
    AI_CONFIG_INVALID:'请在设置里检查 AI 服务配置',
    CHAT_BUSY:'上一条还在回复，请稍后再试',
    CHAT_CONTEXT_MISSING:'报告已变化，请重新打开聊聊',
    CHAT_SESSION_INVALID:'找不到这次聊天，请从报告重新打开',
    CHAT_QUOTE_INVALID:'引用已失效，请重新选择原话',
    CHAT_FAILED:'本机处理回复失败，请检查可用磁盘空间后重试',
    LOCAL_STORAGE_UNAVAILABLE:'无法读取聊天资料，请检查本机存储',
    LOCAL_SECURE_STORAGE_UNAVAILABLE:'本机安全存储不可用，无法保存聊天',
  }[code];
  if (problem?.retryAt>Date.now()) return '服务暂时限制了请求，请在 '+new Date(problem.retryAt).toLocaleTimeString('zh-CN',{hour12:false})+' 后重试';
  if (text) return text;
  if (/^AI_HTTP_[45]\d\d$/.test(code)) return 'AI 服务'+(code.startsWith('AI_HTTP_5')?'暂时不可用':'拒绝了请求')+'（'+code.slice(-3)+'）';
  return CHAT_STATUS_LABELS.error;
}

function chatFailure(data={}) {
  const code=/^(AI|CHAT|LOCAL)_[A-Z0-9_]{1,56}$/.test(data.code)?data.code:'CHAT_UNFINISHED';
  const seconds=Number(data.retryAfterSeconds);
  return {code,nonStream:data.nonStream===true,
    ...(seconds>0 && seconds<=86400?{retryAt:Date.now()+seconds*1000}:{})};
}

const TEXT_MESSAGE_TYPES = new Set(['', 'text', 'plain', 'plain_text', 'text_message', 'message']);
const TRANSFER_MESSAGE_TYPES = new Set(['transfer', 'wechat_transfer', 'transaction', 'payment']);
const NON_TEXT_MESSAGE_LABELS = {
  transfer: '微信转账消息',
  wechat_transfer: '微信转账消息',
  transaction: '交易消息',
  payment: '支付消息',
};

const ECHO_PURPOSE_LABELS = {
  closure: '走出这段感情',
  reconnect: '重新认识',
  apology_review: '道歉与复盘',
  custom: '自定义目标',
};

const ECHO_CONTINUITY_LABELS = {
  from_start: '从初识开始',
  from_current: '从当前状态开始',
};

const ECHO_STATUS_LABELS = {
  connecting: '连接中…',
  sending: '发送中…',
  recovering: '正在重新连接…',
  cancelled: '已停止回复',
  error: '回复失败，请重试',
};

const state = {
  user: null,
  sourceStoreAvailable: false,
  view: 'dashboard',
  selectedSessionId: null,
  investmentEvidenceOpen: false,
  timelineView: 'line',
  importReturnView: 'dashboard',
  sessions: [],
  deleteSessionId: null,
  deleteTimer: null,
  toastTimer: null,
  analysisEventKeys: new Set(),
  analysisFailureNoticeKeys: new Set(),
  aiRequestSequence: 0,
  analysisOperationId: '',
  avatarRefreshRequestId: '',
  avatarRefreshSequence: 0,
  avatarRefreshInFlight: false,
  debugEvents: [],
  debugEventKeys: [],
  evidenceRequestId: 0,
  evidenceReturnFocus: null,
  previewRequestBodies: new Map(),
  resumingTaskIds: new Set(),
  chat: {
    activeMessageId: '',
    cancelRequested: false,
    cancelRequestInFlight: false,
    sessionRecordId: '',
    chatSessionId: '',
    streamId: '',
    lastEventId: '',
    connectionState: 'idle',
    streamStatus: 'idle',
    summary: null,
    turnSummary: null,
    safety: null,
    memoryProposal: null,
    suggestions: [],
    messages: [],
    assistantMessageId: '',
    assistantSequence: -1,
    deltaBuffer: {},
    seenEventIds: new Set(),
    awaitingReply: false,
    lastSentMessage: '',
    lastSuggestionId: '',
    operationToken: 0,
    contextReady: false,
  },
  echo: {
    sessionRecordId: '',
    simulationSessionId: '',
    sourceSessionId: '',
    step: 'purpose',
    purpose: '',
    customGoal: '',
    continuity: '',
    consentConfirmed: false,
    settings: { proactiveEnabled: false, quietHours: { start: '22:00', end: '08:00' } },
    disclosure: '',
    summary: null,
    safety: null,
    suggestions: [],
    messages: [],
    streamId: '',
    lastEventId: '',
    connectionState: 'idle',
    streamStatus: 'idle',
    activeMessageId: '',
    assistantMessageId: '',
    assistantSequence: -1,
    deltaBuffer: {},
    seenEventIds: new Set(),
    awaitingReply: false,
    cancelRequested: false,
    cancelRequestInFlight: false,
    lastSentMessage: '',
    lastSuggestionId: '',
    currentMessageProactive: false,
    operationToken: 0,
    contextReady: false,
  },
};

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function clearLegacyClientAiSettings() {
  // 旧版本曾把 AI 接口配置放在这个独立的 localStorage 项中，升级时一并清理。
  localStorage.removeItem('xuanwo-local-settings-v1');
}

function getSessionStore() {
  const store = readJson(STORAGE_KEYS.analysis, {});
  return store && typeof store === 'object' ? store : {};
}

function getUserSessions() {
  const store = getSessionStore();
  const sessions = store[state.user?.email];
  return Array.isArray(sessions) ? sessions : [];
}

function saveUserSessions() {
  const store = getSessionStore();
  store[state.user.email] = state.sessions.map((session) => {
    const persisted = { ...session };
    delete persisted.chatText;
    return persisted;
  });
  writeJson(STORAGE_KEYS.analysis, store);
}

function getDebugEventFingerprint(payload) {
  return [
    payload?.type || 'unknown',
    payload?.createdAt || '',
    payload?.server?.jobId || '',
    payload?.error?.code || '',
    payload?.requestId || '',
  ].join('|');
}

function loadUserDebugEvents() {
  const store = readJson(STORAGE_KEYS.debugEvents, {});
  const events = Array.isArray(store?.[state.user?.email]) ? store[state.user.email] : [];
  state.debugEvents = events
    .filter((event) => event?.type !== 'xuanwo.session.avatar.refresh')
    .slice(0, 20);
  state.debugEventKeys = state.debugEvents.map((event) => getDebugEventFingerprint(event.payload));
}

function saveUserDebugEvents() {
  if (!state.user?.email) return;
  const store = readJson(STORAGE_KEYS.debugEvents, {});
  const events = state.debugEvents.slice(0, 5).map((event) => {
    let payload;
    try {
      payload = JSON.parse(JSON.stringify(event.payload));
    } catch {
      payload = { value: String(event.payload) };
    }
    if (payload?.package?.encryptedPackage) {
      payload.package = { ...payload.package, encryptedPackage: '[加密内容未写入调试历史]' };
    }
    return { ...event, payload };
  });
  store[state.user.email] = events;
  try {
    writeJson(STORAGE_KEYS.debugEvents, store);
  } catch {
    // Debug history is optional; it must never interrupt analysis.
  }
}

function showToast(message) {
  $('toastText').textContent = message;
  $('toast').classList.remove('hidden');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => $('toast').classList.add('hidden'), 3400);
}

function showApp() {
  $('appView').classList.remove('hidden');
  state.sessions = getUserSessions();
  const migratedSessions = state.sessions.some((session) => hydrateHistoricalSession(session));
  if (migratedSessions) saveUserSessions();
  loadUserDebugEvents();
  updateUserIdentity();
  fillSettingsForm();
  setView('dashboard');
  void resumeActiveAnalysisTasks();
}

function updateUserIdentity() {
  const nickname = state.user?.nickname || '漩涡用户';
  const email = '本地档案';
  const initial = Array.from(nickname)[0]?.toUpperCase() || '漩';
  ['sidebarNickname', 'accountNickname'].forEach((id) => { if ($(id)) $(id).textContent = nickname; });
  ['sidebarEmail', 'accountEmail'].forEach((id) => { if ($(id)) $(id).textContent = email; });
  ['userMenuPanelName', 'userMenuAccountName'].forEach((id) => { if ($(id)) $(id).textContent = nickname; });
  if ($('userMenuPanelEmail')) $('userMenuPanelEmail').textContent = email;
  if ($('accountAvatar')) $('accountAvatar').textContent = initial;
}

function closeUserMenu() {
  const panel = $('userMenuPanel');
  const button = $('userMenuButton');
  if (!panel) return;
  panel.classList.add('hidden');
  button?.setAttribute('aria-expanded', 'false');
}

function toggleUserMenu() {
  const panel = $('userMenuPanel');
  const button = $('userMenuButton');
  if (!panel) return;
  const shouldOpen = panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !shouldOpen);
  button?.setAttribute('aria-expanded', String(shouldOpen));
}

function handleUserMenuAction(action) {
  closeUserMenu();
  if (action === 'settings') {
    setView('settings');
    return;
  }

}

let careUi,careReturn='dashboard';
function setView(view, leftImport = false) {
  const allowedViews = ['dashboard', 'sessions', 'import', 'report', 'chat', 'echo', 'settings', 'care'];
  if (!allowedViews.includes(view)) return;
  if (view==='settings' && typeof window.dispatchEvent==='function') window.dispatchEvent(new Event('settings-open-api'));
  const viewChanged = state.view !== view;
  if (viewChanged && state.view === 'import' && !leftImport && window.xuanwoApp?.hideEmbeddedExport) {
    return window.xuanwoApp.hideEmbeddedExport().then(result => {
      if (!result?.canceled && state.view === 'import') setView(view, true);
    }).catch(() => showToast('离开失败，请重试'));
  }
  if (viewChanged && state.view === 'report') ReportReader.remember();
  if (viewChanged && state.view === 'settings') { maskSettingsKey(); resetModelLookup(); }
  if (state.view === 'chat' && view !== 'chat') {
    if (typeof ChatQuotes!=='undefined') ChatQuotes.close();
    if (typeof ChatCharts!=='undefined') ChatCharts.close();
    stopChatStreamForUi();
  }
  if (state.view === 'echo' && view !== 'echo') {
    leaveEchoFullscreen();
    stopEchoStreamForUi();
  }
  closeUserMenu();
  state.view = view;
  document.querySelectorAll('.content-view').forEach((panel) => panel.classList.toggle('active', panel.dataset.viewPanel === view));
  document.querySelectorAll('.nav-item').forEach((item) => {
    const active = item.dataset.view === view
      || (item.dataset.view === 'sessions' && ['report', 'chat', 'echo'].includes(view))
      || (item.dataset.action === 'new-analysis' && view === 'import');
    item.classList.toggle('active', active);
    item.setAttribute('aria-current', active ? 'page' : 'false');
  });

  $('pageTitle').textContent = {
    dashboard: '首页', sessions: '分析会话', import: '导入聊天文本',
    care:'AI 心理援助', report: '分析报告', chat: '漩涡聊聊', echo: '前任回声', settings: '设置',
  }[view];
  renderCurrentView({ preserveScroll: !viewChanged });
  careUi?.onView(view);
  if (viewChanged) {
    const viewStack = document.querySelector('.view-stack');
    if (viewStack) viewStack.scrollTop = view === 'report' ? ReportReader.offset() : 0;
  }
  if (view === 'sessions' || view === 'report') requestAnimationFrame(() => { void refreshSessionAvatarsInBackground(); });
  requestAnimationFrame(() => {
    if (state.view === 'import') syncEmbeddedExportBounds();
  });
}

function renderCurrentView({ preserveScroll = state.view === 'report' || state.view === 'chat' || state.view === 'echo' } = {}) {
  const viewStack = document.querySelector('.view-stack');
  const scrollTop = preserveScroll && viewStack ? viewStack.scrollTop : null;
  const wasPending = state.view === 'report' && !$('reportView').classList.contains('is-ready');
  renderDashboard();
  renderSessions();
  if (state.view === 'report') renderReport();
  renderChat();
  renderEcho();
  updateUserIdentity();
  if (scrollTop !== null && viewStack) viewStack.scrollTop = wasPending && $('reportView').classList.contains('is-ready') ? 0 : scrollTop;
}

function normalizeChatMessage(value = {}, fallback = {}) {
  const source = isPlainObject(value) ? value : { text: value };
  const firstPresent = (...values) => values.find((value) => value != null && String(value).trim()) || '';
  const typeValue = firstPresent(source.type, source.messageType, source.message_type, fallback.type, fallback.messageType, fallback.message_type);
  const subtypeValue = firstPresent(source.subtype, source.messageSubtype, source.message_subtype, fallback.subtype, fallback.messageSubtype, fallback.message_subtype);
  const type = String(typeValue == null ? '' : typeValue).trim().toLowerCase();
  const subtype = String(subtypeValue == null ? '' : subtypeValue).trim().toLowerCase();
  const isTransfer = TRANSFER_MESSAGE_TYPES.has(type) || TRANSFER_MESSAGE_TYPES.has(subtype);
  const isNonText = isTransfer || !TEXT_MESSAGE_TYPES.has(type);
  const explicitDisplayText = typeof source.displayText === 'string'
    ? source.displayText
    : typeof source.display_text === 'string' ? source.display_text : '';
  const textFallback = typeof source.text === 'string'
    ? source.text
    : typeof source.content === 'string' ? source.content : '';
  let displayText = explicitDisplayText.trim();
  if (!isNonText) displayText ||= textFallback.trim();
  else if (isTransfer) displayText ||= NON_TEXT_MESSAGE_LABELS[type] || NON_TEXT_MESSAGE_LABELS[subtype];
  else {
    const mediaType = MessageDisplay.kind(type === 'message_event' ? source.message_type || subtype : type);
    if (mediaType === 'sticker' || (mediaType === 'voice' && source.transcription) || !displayText) {
      displayText = MessageDisplay.describe(mediaType === 'unknown' ? subtype : mediaType,
        mediaType==='voip' ? source.call_text || textFallback : source.transcription);
    }
  }
  const role = fallback.role === 'user' || source.role === 'user' ? 'user' : 'assistant';
  if (role==='assistant' && !isNonText) displayText=MessageDisplay.chatBody(displayText).trimEnd();
  const status = String(fallback.status || source.status || 'completed');
  const id = String(fallback.id || source.id || source.message_id || source.messageId || '').trim();
  return {
    id,
    timestamp: source.timestamp || fallback.timestamp || null,
    role,
    text: displayText,
    displayText,
    type,
    subtype,
    messageType: type,
    messageSubtype: subtype,
    isNonText,
    isTransfer,
    status,
    ...(role==='assistant' && Array.isArray(source.charts) && typeof SessionCharts!=='undefined'
      ? {charts:source.charts.slice(0,2).map(SessionCharts.normalize).filter(Boolean)} : {}),
    ...(role==='user' && Array.isArray(source.quotes) ? {quotes:source.quotes.filter(q=>/^m[1-9]\d*$/.test(q?.ref) && q.chatSessionId).slice(0,MessageDisplay.selectionLimit)} : {}),
  };
}

function createChatStateForSession(session) {
  const messages = Array.isArray(session?.chatMessages)
    ? session.chatMessages
      .filter((item) => item && (item.role === 'user' || item.role === 'assistant'))
      .slice(-80)
      .map((item, index) => normalizeChatMessage(item, {
        id: String(item.id || `message-${index}`),
        role: item.role,
        status: item.status==='streaming'?'interrupted':String(item.status || 'completed'),
      })).filter(item=>item.status!=='interrupted' || item.text)
    : [];
  // 旧版只存了问题和未完成的气泡。升级后仍让用户手动重试，打开页面不会发请求。
  const lastUser=messages.findLast(item=>item.role==='user');
  const last=messages.at(-1);
  const unfinished=session?.chatSessionId && lastUser && (last===lastUser || last?.status==='interrupted') &&
    (lastUser.text===session.chatLastMessage || (!lastUser.text && lastUser.quotes?.length));
  const problem=unfinished ? (session.chatFailure || {code:'CHAT_UNFINISHED'}) : null;
  return {
    activeMessageId: '',
    cancelRequested: false,
    cancelRequestInFlight: false,
    sessionRecordId: String(session?.id || ''),
    analysisSnapshotId: session?.analysisSnapshotId || session?.report?.analysisSnapshotId || '',
    chatSessionId: String(session?.chatSessionId || '').trim(),
    streamId: '',
    lastEventId: String(session?.chatLastEventId || '').trim(),
    connectionState: 'idle',
    streamStatus: problem ? 'error' : 'idle',
    problem,
    summary: isPlainObject(session?.chatSummary) ? session.chatSummary : null,
    turnSummary: null,
    safety: null,
    memoryProposal: null,
    pendingSummary: null,
    pendingTurnSummary: null,
    pendingSuggestions: null,
    pendingMemoryProposal: null,
    hasPendingMemoryProposal: false,
    lastMessageCompleted: true,
    suggestions: Array.isArray(session?.chatSuggestions) ? session.chatSuggestions.slice(0, 4) : [],
    messages,
    assistantMessageId: '',
    assistantSequence: -1,
    deltaBuffer: {},
    seenEventIds: new Set(),
    awaitingReply: false,
    quoteDraft: [],
    lastQuotes: lastUser?.quotes || [],
    lastSentMessage: String(session?.chatLastMessage || '').trim(),
    lastSuggestionId: '',
    operationToken: 0,
    contextReady: Boolean(session?.chatSessionId),
  };
}

function saveChatState(session) {
  if (!session || state.chat.sessionRecordId !== session.id) return;
  session.chatSessionId = state.chat.chatSessionId;
  session.chatLastEventId = state.chat.lastEventId;
  session.chatSummary = isPlainObject(state.chat.summary) ? state.chat.summary : null;
  session.chatSuggestions = Array.isArray(state.chat.suggestions) ? state.chat.suggestions.slice(0, 4) : [];
  session.chatLastMessage = state.chat.lastSentMessage;
  if (state.chat.problem) session.chatFailure=state.chat.problem;
  else delete session.chatFailure;
  session.chatMessages = state.chat.messages.slice(-80).map((message) => ({
    id: String(message.id || ''),
    timestamp: message.timestamp || null,
    role: message.role === 'user' ? 'user' : 'assistant',
    text: String(message.text || ''),
    displayText: String(message.displayText || message.text || ''),
    type: String(message.type || message.messageType || ''),
    subtype: String(message.subtype || message.messageSubtype || ''),
    status: String(message.status || 'completed'),
    ...(message.charts?.length?{charts:message.charts}:{}),
    ...(message.quotes?.length?{quotes:message.quotes.map(({ref,chatSessionId,recordVersion})=>({ref,chatSessionId,...(recordVersion?{recordVersion}:{})}))}:{}),
  }));
  saveUserSessions();
}

const chatDrafts = new WeakMap();
function ensureChatStateForSession(session) {
  if (!session) return;
  const snapshotId = session.analysisSnapshotId || session.report?.analysisSnapshotId || '';
  if (state.chat.sessionRecordId === session.id && ((state.chat.analysisSnapshotId || '') === snapshotId ||
      state.chat.awaitingReply && state.chat.nextReport===snapshotId)) return;
  const previous = state.sessions.find(item => item.id === state.chat.sessionRecordId);
  const input = $('chatInput');
  if (previous && input) chatDrafts.set(previous, { id:state.chat.analysisSnapshotId, text:input.value, quotes:state.chat.quoteDraft });
  const draft = chatDrafts.get(session);
  const switching=previous===session && state.chat.nextReport===snapshotId;
  if (input) input.value = switching || draft?.id === snapshotId ? draft?.text || '' : '';
  const carry=switching && (state.chat.sameRecords || state.chat.nextRecords && draft?.quotes?.every(q=>q.recordVersion===state.chat.nextRecords)) && draft?.quotes
    ? draft.quotes.map(({recordVersion,chatSessionId,...row})=>row) : [];
  state.chat = createChatStateForSession(session);
  if (draft && draft.id===snapshotId) state.chat.quoteDraft=draft.quotes || [];
  if (carry.length) {
    state.chat.quoteDraft=carry;
    state.chat.carryDraft=true;
  }
}

function getChatFallbackSummary(session) {
  const report = session?.report || {};
  const analysis = mergeLocalStatsIntoAnalysis(normalizeLegacyAnalysisResult(getStoredAnalysisResult(report)), session?.localStats);
  const hero = isPlainObject(analysis?.hero_summary) ? analysis.hero_summary : {};
  const conversation = isPlainObject(analysis?.conversation) ? analysis.conversation : {};
  const keyFindings = Array.isArray(hero.key_findings) ? hero.key_findings : [];
  return {
    headline: String(hero.headline || '先从已经发生的事实开始看这段关系').trim(),
    text: String(hero.overview || report.summary || '还没有足够的聊天内容来判断。').trim(),
    facts: keyFindings.filter((item) => String(item?.type || '').toLowerCase() === 'fact').slice(0, 3),
    user_feelings: [],
    reasonable_inferences: keyFindings.filter((item) => String(item?.type || '').toLowerCase() !== 'fact').slice(0, 3),
    unknowns: Array.isArray(analysis?.topic_summary?.unresolved_questions) ? analysis.topic_summary.unresolved_questions.slice(0, 3) : [],
    limitations: Array.isArray(conversation?.data_quality?.limitations) ? conversation.data_quality.limitations.slice(0, 3) : [],
  };
}

function chatItemText(item) {
  if (typeof item === 'string' || typeof item === 'number') return String(item).trim();
  if (!item || typeof item !== 'object') return '';
  return String(item.text || item.content || item.description || item.detail || item.value || '').trim();
}

function renderChatSummaryGroup(target, label, items) {
  const values = Array.isArray(items) ? items.map(chatItemText).filter(Boolean).slice(0, 4) : [];
  if (!values.length) return;
  const group = document.createElement('div');
  group.className = 'chat-summary-group';
  const heading = document.createElement('strong');
  heading.textContent = label;
  group.appendChild(heading);
  const list = document.createElement('ul');
  values.forEach((value) => {
    const item = document.createElement('li');
    item.textContent = value;
    list.appendChild(item);
  });
  group.appendChild(list);
  target.appendChild(group);
}

function renderChatSummary(session) {
  const summary = isPlainObject(state.chat.summary) ? state.chat.summary : getChatFallbackSummary(session);
  const headline = $('chatSummaryHeadline');
  const text = $('chatSummaryText');
  const details = $('chatSummaryDetails');
  if (!headline || !text || !details) return;
  headline.textContent = String(summary.headline || '关系概览').trim() || '关系概览';
  text.textContent = String(summary.text || summary.overview || '暂未形成摘要').trim() || '暂未形成摘要';
  details.replaceChildren();
  renderChatSummaryGroup(details, '已经确认的事实', summary.facts);
  renderChatSummaryGroup(details, '你可能正在感受', summary.user_feelings);
  renderChatSummaryGroup(details, '可能的原因', summary.reasonable_inferences);
  renderChatSummaryGroup(details, '目前仍未知', summary.unknowns);
  renderChatSummaryGroup(details, '还缺哪些信息', summary.limitations);
  const turn = isPlainObject(state.chat.turnSummary) ? state.chat.turnSummary : null;
  if (turn) {
    renderChatSummaryGroup(details, '本次聊天总结：关键事实', turn.key_facts);
    renderChatSummaryGroup(details, '本次聊天总结：当前诉求', turn.current_user_needs);
    renderChatSummaryGroup(details, '本次聊天总结：未解决问题', turn.unresolved_questions);
    renderChatSummaryGroup(details, '本次聊天总结：行动约定', turn.action_agreements);
    renderChatSummaryGroup(details, '本次聊天总结：不确定性', turn.uncertainties);
  }
}

function renderChatSuggestions() {
  const target = $('chatSuggestions');
  if (!target) return;
  target.replaceChildren();
  const items = Array.isArray(state.chat.suggestions) ? state.chat.suggestions.slice(0, 4) : [];
  items.forEach((suggestion) => {
    if (!suggestion || typeof suggestion !== 'object') return;
    const title = String(suggestion.title || suggestion.prompt || '').trim();
    const prompt = String(suggestion.prompt || suggestion.title || '').trim();
    if (!title || !prompt) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chat-suggestion';
    button.dataset.tip = prompt;
    button.dataset.chatSuggestion = prompt;
    button.dataset.chatSuggestionId = String(suggestion.suggestion_id || suggestion.suggestionId || '').trim();
    button.textContent = title;
    target.appendChild(button);
  });
  target.classList.toggle('hidden', !target.children.length);
}

function renderChatSafety() {
  const target = $('chatSafety');
  if (!target) return;
  const safety = isPlainObject(state.chat.safety) ? state.chat.safety : null;
  target.replaceChildren();
  if (!safety) {
    target.classList.add('hidden');
    return;
  }
  const level = String(safety.level || 'none').trim().toLowerCase();
  const message = String(safety.message || '').trim();
  const nextStep = String(safety.next_step || safety.nextStep || '').trim();
  if (!message && !nextStep && level === 'none') {
    target.classList.add('hidden');
    return;
  }
  target.classList.remove('hidden');
  target.dataset.level = level;
  const text = document.createElement('p');
  text.textContent = [message, nextStep].filter(Boolean).join(' ');
  target.appendChild(text);
  const flags = Array.isArray(safety.flags) ? safety.flags.map(chatItemText).filter(Boolean).slice(0, 4) : [];
  if (flags.length) {
    const list = document.createElement('small');
    list.textContent = flags.join('、');
    target.appendChild(list);
  }
}

function renderChatMessages(session = state.sessions.find(item => item.id === state.selectedSessionId)) {
  const target = $('chatMessages');
  if (!target || !session) return;
  if (!state.chat.messages.length) {
    renderThreadEmpty(target, '想聊聊这段关系里，哪件事最让你在意？');
    return;
  }
  ConversationUI.render(target, state.chat.messages, session, 'chat');
}

function renderThreadEmpty(target, text) {
  const empty = document.createElement('p');
  empty.className = 'thread-empty';
  empty.textContent = text;
  target.replaceChildren(empty);
}

function renderChat() {
  const target = $('chatView');
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  if (!target || !session) return;
  ensureChatStateForSession(session);
  const source = getSessionSourceReference(session);
  const meta = $('chatContextMeta');
  const status = $('chatStreamStatus');
  const summaryStatus = $('chatSummaryStatus');
  const hint = $('chatComposerHint');
  const send = $('chatSendButton');
  const cancel = $('chatCancelButton');
  const retry = $('chatRetryButton');
  if (meta) meta.textContent = `${session.accountDisplayName || '你'} 和 ${session.remarkName || session.displayName || '对方'}${source?.sourceVersionId ? '' : ' · 暂未找到聊天记录'}`;
  if (typeof ChatQuotes!=='undefined') ChatQuotes.render(state.chat,session);
  if (summaryStatus) summaryStatus.textContent = state.chat.summary ? '聊天摘要' : '来自分析报告';
  if (status) {
    status.dataset.state = state.chat.streamStatus;
    const alert=['error','recovering','cancelled'].includes(state.chat.streamStatus);
    status.hidden=!alert;
    status.textContent=!alert ? '' : state.chat.streamStatus==='error' ? chatProblem(state.chat.problem)
      : state.chat.streamStatus==='recovering' ? state.chat.recoveryText || CHAT_STATUS_LABELS.recovering
      : CHAT_STATUS_LABELS[state.chat.streamStatus];
  }
  if (hint) {
    hint.textContent = state.chat.memoryProposal
      ? '本轮有一条待确认的记忆建议，尚未写入。'
      : '';
  }
  if (send) send.disabled = state.chat.awaitingReply || !state.chat.contextReady || state.chat.connectionState === 'connecting';
  if (cancel) {
    cancel.classList.toggle('hidden', !state.chat.awaitingReply);
    cancel.disabled = state.chat.cancelRequested || state.chat.cancelRequestInFlight;
    cancel.textContent = state.chat.cancelRequested ? '正在停止...' : '停止回复';
  }
  if (retry) retry.classList.toggle('hidden', (!state.chat.lastSentMessage && !state.chat.lastQuotes?.length) || state.chat.awaitingReply || !['error', 'cancelled'].includes(state.chat.streamStatus));
  renderChatSummary(session);
  renderChatSafety();
  renderChatSuggestions();
  renderChatMessages(session);
}

function finishChatBubble() {
  const last=state.chat.messages?.at(-1);
  if (last?.role!=='assistant' || last.status!=='streaming') return;
  if (last.text) last.status='interrupted';
  else state.chat.messages.pop();
}

function persistCurrentChatState() {
  const session = state.sessions.find((item) => item.id === state.chat.sessionRecordId);
  saveChatState(session);
}

function isChatCancelFallbackError(error) {
  const status = Number(error?.status || 0);
  return status === 404
    || error?.code === 'HTTP_404'
    || error?.code === 'APP_NETWORK_ERROR'
    || error?.code === 'APP_SERVER_ERROR'
    || /^HTTP_5\d\d$/.test(String(error?.code || ''));
}

function abortChatStreamForUi(status = 'cancelled') {
  const streamId = String(state.chat.streamId || '').trim();
  const stopStream = window.xuanwoApp?.stopChatStream;
  if (streamId && typeof stopStream === 'function') {
    void stopStream({ streamId, chatSessionId: state.chat.chatSessionId }).catch(() => null);
  }
  finishChatBubble();
  state.chat.operationToken += 1;
  state.chat.streamId = '';
  state.chat.activeMessageId = '';
  state.chat.connectionState = status;
  state.chat.streamStatus = status;
  state.chat.awaitingReply = false;
  state.chat.cancelRequested = false;
  state.chat.cancelRequestInFlight = false;
  persistCurrentChatState();
  renderChat();
}

async function requestChatCancellation(context = {}) {
  const isCurrent = () => state.chat.sessionRecordId === context.sessionRecordId
    && state.chat.operationToken === context.operationToken
    && String(state.chat.streamId || '') === String(context.streamId || '');
  if (!isCurrent() || !context.messageId || state.chat.cancelRequestInFlight) return false;
  const cancelMessage = window.xuanwoApp?.cancelChatMessage;
  if (typeof cancelMessage !== 'function') {
    abortChatStreamForUi('cancelled');
    return false;
  }
  state.chat.cancelRequestInFlight = true;
  renderChat();
  try {
    await cancelMessage({
      chatSessionId: context.chatSessionId,
      messageId: context.messageId,
    });
    if (!isCurrent()) return false;
    state.chat.cancelRequestInFlight = false;
    state.chat.connectionState = 'cancelling';
    state.chat.streamStatus = 'cancelling';
    persistCurrentChatState();
    renderChat();
    return true;
  } catch (error) {
    if (!isCurrent()) return false;
    if (isChatCancelFallbackError(error)) {
      abortChatStreamForUi('cancelled');
    } else {
      abortChatStreamForUi('error');
    }
    return false;
  }
}

function stopChatStreamForUi(markCancelled = false) {
  const streamId = String(state.chat.streamId || '').trim();
  const stopStream = window.xuanwoApp?.stopChatStream;
  if (streamId && typeof stopStream === 'function') void stopStream({ streamId, chatSessionId: state.chat.chatSessionId }).catch(() => null);
  finishChatBubble();
  state.chat.operationToken += 1;
  state.chat.streamId = '';
  state.chat.activeMessageId = '';
  state.chat.connectionState = markCancelled ? 'cancelled' : 'idle';
  state.chat.streamStatus = markCancelled ? 'cancelled' : 'idle';
  state.chat.awaitingReply = false;
  state.chat.cancelRequested = false;
  state.chat.cancelRequestInFlight = false;
  persistCurrentChatState();
}

async function ensureChatConnection(session) {
  if (!session || state.chat.sessionRecordId !== session.id) return false;
  if (!window.xuanwoApp?.createChatSession || !window.xuanwoApp?.startChatStream) {
    state.chat.connectionState = 'error';
    state.chat.streamStatus = 'error';
    renderChat();
    showToast('当前版本暂不支持漩涡聊聊');
    return false;
  }
  if (state.chat.streamId) return true;
  const source = getSessionSourceReference(session);
  const analysisSnapshotId = String(session.analysisSnapshotId || session.report?.analysisSnapshotId || '').trim();
  if (!analysisSnapshotId || !source?.sourceVersionId) {
    state.chat.connectionState = 'error';
    state.chat.streamStatus = 'error';
    state.chat.contextReady = false;
    showToast('当前分析缺少可用的上下文版本，请重新完成分析');
    state.chat.problem={code:'CHAT_CONTEXT_MISSING'};
    renderChat();
    return false;
  }
  const token = ++state.chat.operationToken;
  const opening = state.chat;
  state.chat.connectionState = 'connecting';
  state.chat.streamStatus = 'connecting';
  renderChat();
  try {
    if (!state.chat.chatSessionId) {
      const created = await window.xuanwoApp.createChatSession({
        analysisSnapshotId,
        sourceSessionId: source.sessionId,
        sourceVersionId: source.sourceVersionId,
        mode: 'objective',
        clientRequestId: `chat-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      });
      if (opening !== state.chat || token !== state.chat.operationToken || state.chat.sessionRecordId !== session.id) return false;
      state.chat.chatSessionId = String(created?.chatSessionId || '').trim();
      if (!state.chat.chatSessionId) throw new Error('AI 服务没有返回聊天会话编号');
      state.chat.contextReady = true;
      persistCurrentChatState();
    }
    const stream = await window.xuanwoApp.startChatStream({
      chatSessionId: state.chat.chatSessionId,
      sourceSessionId: source.sessionId, sourceVersionId: source.sourceVersionId, analysisSnapshotId,
      streamId: `chat-stream-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      afterEventId: state.chat.lastEventId,
    });
    if (opening !== state.chat || token !== state.chat.operationToken || state.chat.sessionRecordId !== session.id) {
      if (stream?.streamId && typeof window.xuanwoApp.stopChatStream === 'function') {
        void window.xuanwoApp.stopChatStream({ streamId: stream.streamId }).catch(() => null);
      }
      return false;
    }
    if (stream?.chatSessionId && stream.chatSessionId !== state.chat.chatSessionId) {
      Object.assign(state.chat, {
        chatSessionId: stream.chatSessionId, summary: null, turnSummary: null, suggestions: [], problem:null,
        safety: null, lastSentMessage: '', lastQuotes:[], lastSuggestionId: '', lastEventId: '', seenEventIds: new Set(),
        quoteDraft:state.chat.carryDraft ? state.chat.quoteDraft : [],carryDraft:false,
      });
      persistCurrentChatState();
      showToast('已切换到新报告，旧聊天仅供回看');
    }
    state.chat.streamId = String(stream?.streamId || '').trim();
    state.chat.connectionState = 'connected';
    state.chat.streamStatus = state.chat.awaitingReply ? 'sending' : state.chat.problem ? 'error' : 'connected';
    renderChat();
    return Boolean(state.chat.streamId);
  } catch (error) {
    if (opening !== state.chat || token !== state.chat.operationToken || state.chat.sessionRecordId !== session.id) return false;
    state.chat.problem=chatFailure(error);
    if (isAiConfigurationError(error)) showAiSettings();
    state.chat.connectionState = 'error';
    state.chat.streamStatus = 'error';
    renderChat();
    showToast(error?.message || '聊天连接失败，请稍后重试');
    return false;
  }
}

async function openChatForSelectedSession() {
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  if (!session) return;
  if (session.analysisStatus !== 'completed') {
    showToast('请等待当前分析完成后再开始聊天');
    return;
  }
  if (state.chat.sessionRecordId && state.chat.sessionRecordId !== session.id) stopChatStreamForUi();
  ensureChatStateForSession(session);
  setView('chat');
  await ensureChatConnection(session);
}

function addChatMessage(role, text, status = 'completed', id = '') {
  const message = normalizeChatMessage(text, {
    timestamp: Date.now(),
    id: String(id || `${role}-${Date.now()}-${Math.random().toString(16).slice(2)}`),
    role: role === 'user' ? 'user' : 'assistant',
    status,
  });
  state.chat.messages.push(message);
  state.chat.messages = state.chat.messages.slice(-80);
  return message;
}

function findChatMessage(id) {
  return state.chat.messages.find((message) => message.id === id);
}

function applyChatFinalMetadata(metadata) {
  if (!isPlainObject(metadata)) return;
  if (isPlainObject(metadata.safety)) state.chat.safety = metadata.safety;
  if (isPlainObject(metadata.chat_summary)) state.chat.turnSummary = metadata.chat_summary;
  if (Array.isArray(metadata.suggestions)) state.chat.suggestions = metadata.suggestions.slice(0, 4);
}

function clearPendingChatMetadata() {
  state.chat.pendingSummary = null;
  state.chat.pendingTurnSummary = null;
  state.chat.pendingSuggestions = null;
  state.chat.pendingMemoryProposal = null;
  state.chat.hasPendingMemoryProposal = false;
}

function applyPendingChatMetadata() {
  if (state.chat.pendingSummary) state.chat.summary = state.chat.pendingSummary;
  if (state.chat.pendingTurnSummary) state.chat.turnSummary = state.chat.pendingTurnSummary;
  if (Array.isArray(state.chat.pendingSuggestions)) state.chat.suggestions = state.chat.pendingSuggestions.slice(0, 4);
  if (state.chat.hasPendingMemoryProposal) state.chat.memoryProposal = state.chat.pendingMemoryProposal;
  clearPendingChatMetadata();
}

function appendChatDelta(data) {
  const assistantId = String(data.assistant_message_id || data.assistantMessageId || state.chat.assistantMessageId || '').trim();
  const delta = typeof data.delta === 'string' ? data.delta : '';
  if (!assistantId || !delta) return;
  state.chat.assistantMessageId = assistantId;
  let message = findChatMessage(assistantId);
  if (!message) message = addChatMessage('assistant', '', 'streaming', assistantId);
  message.status = 'streaming';
  message.type = 'text';
  message.subtype = '';
  message.messageType = 'text';
  message.messageSubtype = '';
  message.isNonText = false;
  message.isTransfer = false;
  const sequence = Number(data.sequence);
  if (!Number.isInteger(sequence)) {
    message.text += delta;
    message.displayText = message.text;
    return;
  }
  if (sequence <= state.chat.assistantSequence) return;
  if (state.chat.assistantSequence === -1 && sequence > 0) state.chat.assistantSequence = sequence - 1;
  state.chat.deltaBuffer[sequence] = delta;
  while (Object.prototype.hasOwnProperty.call(state.chat.deltaBuffer, state.chat.assistantSequence + 1)) {
    const nextSequence = state.chat.assistantSequence + 1;
    message.text += state.chat.deltaBuffer[nextSequence];
    message.displayText = message.text;
    delete state.chat.deltaBuffer[nextSequence];
    state.chat.assistantSequence = nextSequence;
  }
}

const pendingChatFrames = new WeakSet();
function handleChatEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (!state.chat.streamId || String(payload.streamId || '') !== state.chat.streamId) return;
  if (String(payload.chatSessionId || '') !== state.chat.chatSessionId) return;
  const eventId = String(payload.eventId || '').trim();
  if (eventId) {
    if (state.chat.seenEventIds.has(eventId)) return;
    state.chat.seenEventIds.add(eventId);
    state.chat.lastEventId = eventId;
  }
  const event = String(payload.event || payload.eventType || '').trim();
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  if (state.chat.cancelRequested && !['cancelling', 'cancelled', 'done', 'error'].includes(event)) {
    persistCurrentChatState();
    return;
  }
  if (event === 'message.started') {
    const startedMessage = isPlainObject(data.message) ? data.message : data;
    const id = String(startedMessage.assistant_message_id || startedMessage.assistantMessageId || startedMessage.message_id || startedMessage.messageId || startedMessage.id || data.assistant_message_id || data.assistantMessageId || '').trim();
    state.chat.assistantMessageId = id;
    state.chat.assistantSequence = -1;
    state.chat.deltaBuffer = {};
    clearPendingChatMetadata();
    state.chat.lastMessageCompleted = false;
    if (id && !findChatMessage(id)) addChatMessage('assistant', { ...startedMessage, id }, 'streaming', id);
    state.chat.awaitingReply = true;
    state.chat.connectionState = 'streaming';
    state.chat.streamStatus = 'streaming';
  } else if (event === 'retrying') {
    state.chat.recoveryText=data.code==='AI_CONTEXT_LIMIT'?'正在精简上下文并重试…':
      data.nonStream?'正在换用完整回复模式…':data.code==='AI_HTTP_429'?'请求较多，稍后自动重试…':'正在重连 AI 服务…';
    state.chat.streamStatus='recovering';
    state.chat.connectionState='recovering';
  } else if (event === 'cancelling') {
    state.chat.connectionState = 'cancelling';
    state.chat.streamStatus = 'cancelling';
    state.chat.awaitingReply = true;
  } else if (event === 'summary') {
    const summary = isPlainObject(data.summary)
      ? data.summary
      : typeof data.summary === 'string' ? { text: data.summary } : null;
    if (summary) {
      if (state.chat.awaitingReply) state.chat.pendingSummary = summary;
      else state.chat.summary = summary;
    }
    if (isPlainObject(data.chat_summary)) {
      if (state.chat.awaitingReply) state.chat.pendingTurnSummary = data.chat_summary;
      else state.chat.turnSummary = data.chat_summary;
    }
    state.chat.connectionState = 'connected';
    if (!state.chat.awaitingReply && !state.chat.problem) state.chat.streamStatus = 'connected';
  } else if (event === 'suggestions') {
    const suggestions = Array.isArray(data.items) ? data.items.slice(0, 4) : [];
    if (state.chat.awaitingReply) state.chat.pendingSuggestions = suggestions;
    else state.chat.suggestions = suggestions;
  } else if (event === 'message.delta') {
    appendChatDelta(data);
    state.chat.awaitingReply = true;
    state.chat.connectionState = 'streaming';
    state.chat.streamStatus = 'streaming';
    // 一帧内的多个片段合并排版，避免每个字都重绘侧栏并保存整个会话库。
    if ($('chatStreamStatus').dataset.state === 'streaming') {
      const chat = state.chat;
      if (!pendingChatFrames.has(chat)) {
        pendingChatFrames.add(chat);
        requestAnimationFrame(() => {
          pendingChatFrames.delete(chat);
          if (chat === state.chat && chat.streamStatus === 'streaming') renderChatMessages();
        });
      }
      return;
    }
  } else if (event === 'message.completed') {
    const message = isPlainObject(data.message) ? data.message : {};
    const id = String(message.assistant_message_id || message.assistantMessageId || message.message_id || message.messageId || message.id || data.assistant_message_id || data.assistantMessageId || state.chat.assistantMessageId || '').trim();
    const completed = normalizeChatMessage(message, { id, role: 'assistant', status: 'completed' });
    const target = id ? findChatMessage(id) : null;
    if (target) {
      if (completed.displayText) {
        target.text = completed.displayText;
        target.displayText = completed.displayText;
      }
      if (completed.charts?.length) target.charts=completed.charts;
      target.type = completed.type;
      target.subtype = completed.subtype;
      target.messageType = completed.messageType;
      target.messageSubtype = completed.messageSubtype;
      target.isNonText = completed.isNonText;
      target.isTransfer = completed.isTransfer;
      target.status = 'completed';
    } else if (completed.displayText) addChatMessage('assistant', completed, 'completed', id);
    // 手动重试时先保留上次半句，等本轮成功再清掉同一问题下的残段。
    if (state.chat.retrying) {
      const userIndex=state.chat.messages.findLastIndex(item=>item.role==='user');
      if (userIndex>=0) state.chat.messages=state.chat.messages.filter((item,i)=>i<=userIndex || item.status!=='interrupted');
    }
    state.chat.retrying=false;
    state.chat.problem=null;
    if (isPlainObject(data.safety)) state.chat.safety = data.safety;
    // 首次连接的建议可能在发送之后才到达。当前回复提供的新追问优先，包括明确的空列表。
    applyPendingChatMetadata();
    applyChatFinalMetadata(data.FINAL_METADATA || data.final_metadata || data.finalMetadata);
    state.chat.lastMessageCompleted = true;
    state.chat.awaitingReply = false;
    state.chat.connectionState = 'connected';
    state.chat.streamStatus = 'completed';
  } else if (event === 'cancelled') {
    clearPendingChatMetadata();
    state.chat.connectionState = 'cancelled';
    state.chat.streamStatus = 'cancelled';
    state.chat.activeMessageId = '';
    state.chat.awaitingReply = true;
    state.chat.cancelRequestInFlight = false;
  } else if (event === 'memory.proposal') {
    const proposal = isPlainObject(data.proposal) ? data.proposal : null;
    if (state.chat.awaitingReply) {
      state.chat.pendingMemoryProposal = proposal;
      state.chat.hasPendingMemoryProposal = true;
    } else {
      state.chat.memoryProposal = proposal;
    }
  } else if (event === 'error') {
    const recoverable = data.code === 'SSE_RECONNECTING';
    if (!recoverable) {
      state.chat.problem=chatFailure(data);
      clearPendingChatMetadata();
      state.chat.activeMessageId='';
      state.chat.cancelRequestInFlight=false;
      state.chat.cancelRequested=false;
    }
    state.chat.connectionState = recoverable ? 'recovering' : 'error';
    state.chat.streamStatus = recoverable ? 'recovering' : 'error';
    if (!recoverable) {
      state.chat.awaitingReply = false;
      state.chat.streamId = '';
    }
  } else if (event === 'done') {
    const lastEventId = String(data.last_event_id || data.lastEventId || '').trim();
    if (lastEventId) state.chat.lastEventId = lastEventId;
    state.chat.awaitingReply = false;
    state.chat.cancelRequestInFlight = false;
    if (state.chat.cancelRequested) {
      clearPendingChatMetadata();
      state.chat.connectionState = 'cancelled';
      state.chat.streamStatus = 'cancelled';
      state.chat.cancelRequested = false;
    } else {
      state.chat.connectionState = 'connected';
      if (state.chat.streamStatus !== 'error') state.chat.streamStatus = 'completed';
    }
    state.chat.activeMessageId = '';
    state.chat.streamId = '';
    state.chat.lastMessageCompleted = state.chat.streamStatus === 'completed';
  } else {
    return;
  }
  if (!state.chat.awaitingReply || event==='cancelled') finishChatBubble();
  persistCurrentChatState();
  const reconnect=state.chat.nextReport && !state.chat.awaitingReply;
  renderChat();
  if (reconnect && state.view==='chat') {
    const session=state.sessions.find(s=>s.id===state.selectedSessionId);
    if (session) void ensureChatConnection(session);
  }
}

async function sendChatMessage(text, suggestionId = '', options = {}) {
  const session = state.sessions.find((item) => item.id === state.chat.sessionRecordId);
  const input = normalizeChatMessage(text, { role: 'user', status: 'completed' });
  if (input.isNonText) {
    showToast('转账等非文本消息不能作为聊天输入');
    return;
  }
  const messageText = input.displayText.trim();
  const quotes=(options.reuseLast?state.chat.lastQuotes:state.chat.quoteDraft) || [];
  if (!session || (!messageText && !quotes.length) || state.chat.awaitingReply) return;
  const sending = state.chat;
  const owner = sending.chatSessionId;
  const problem=sending.problem;
  const connected = await ensureChatConnection(session);
  if (sending !== state.chat || !connected || !state.chat.chatSessionId || state.chat.awaitingReply) return;
  if ((options.reuseLast && owner!==sending.chatSessionId) || (quotes.length && (owner!==sending.chatSessionId || quotes.some(q=>q.chatSessionId && q.chatSessionId!==owner)))) {
    showToast('报告已变化，请重新选择引用');
    return;
  }
  if (options.composer?.value === text) options.composer.value = '';
  const token = state.chat.operationToken;
  state.chat.retrying=!!options.reuseLast;
  state.chat.problem=null;
  state.chat.recoveryText='';
  state.chat.lastSentMessage = messageText;
  state.chat.lastSuggestionId = String(suggestionId || '');
  state.chat.activeMessageId = '';
  state.chat.cancelRequested = false;
  state.chat.cancelRequestInFlight = false;
  if (!options.reuseLast) {
    const outgoing=addChatMessage('user',messageText);
    state.chat.lastQuotes=quotes.map(q=>({...q,chatSessionId:state.chat.chatSessionId}));
    if (quotes.length) outgoing.quotes=state.chat.lastQuotes;
    state.chat.quoteDraft=[];
  }
  state.chat.awaitingReply = true;
  state.chat.connectionState = 'sending';
  state.chat.streamStatus = 'sending';
  renderChat();
  persistCurrentChatState();
  try {
    const response = await window.xuanwoApp.sendChatMessage({
      chatSessionId: state.chat.chatSessionId,
      userSupplement: session.userSupplement || '',
      message: messageText,
      ...(quotes.length?{quoteRefs:quotes.map(q=>q.ref),...(quotes[0].recordVersion?{recordVersion:quotes[0].recordVersion}:{})}:{}),
      ...(options.reuseLast?{retry:true,retryCode:problem?.code,previousNonStream:problem?.nonStream}:{}),
      suggestionId: suggestionId || undefined,
      clientRequestId: `message-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    });
    if (token !== state.chat.operationToken || state.chat.sessionRecordId !== session.id) return;
    state.chat.activeMessageId = String(response?.messageId || response?.message_id || '').trim();
    if (state.chat.cancelRequested && !state.chat.activeMessageId) {
      abortChatStreamForUi('cancelled');
      return;
    }
    if (state.chat.cancelRequested) {
      void requestChatCancellation({
        sessionRecordId: session.id,
        chatSessionId: state.chat.chatSessionId,
        messageId: state.chat.activeMessageId,
        streamId: state.chat.streamId,
        operationToken: token,
      });
      return;
    }
    if (!state.chat.awaitingReply || state.chat.streamStatus==='streaming') return;
    state.chat.connectionState = 'connected';
    state.chat.streamStatus = 'sending';
    renderChat();
  } catch (error) {
    if (token !== state.chat.operationToken || state.chat.sessionRecordId !== session.id) return;
    if (state.chat.cancelRequested) {
      abortChatStreamForUi('cancelled');
      return;
    }
    state.chat.problem=chatFailure(error);
    if (isAiConfigurationError(error)) showAiSettings();
    state.chat.awaitingReply = false;
    state.chat.connectionState = 'error';
    state.chat.streamStatus = 'error';
    renderChat();
    showToast(error?.message || '消息发送失败，请稍后重试');
  }
}

function cancelChatReply() {
  if (!state.chat.awaitingReply || state.chat.cancelRequested) return;
  const sessionRecordId = state.chat.sessionRecordId;
  const chatSessionId = state.chat.chatSessionId;
  const streamId = String(state.chat.streamId || '').trim();
  const operationToken = state.chat.operationToken;
  const waitingForMessageId = state.chat.streamStatus === 'sending';
  state.chat.cancelRequested = true;
  state.chat.cancelRequestInFlight = false;
  state.chat.connectionState = 'cancelling';
  state.chat.streamStatus = 'cancelling';
  renderChat();
  if (!state.chat.activeMessageId) {
    if (!waitingForMessageId) abortChatStreamForUi('cancelled');
    return;
  }
  void requestChatCancellation({
    sessionRecordId,
    chatSessionId,
    messageId: state.chat.activeMessageId,
    streamId,
    operationToken,
  });
}

function retryChatReply() {
  if ((!state.chat.lastSentMessage && !state.chat.lastQuotes?.length) || state.chat.awaitingReply ||
      !['error','cancelled'].includes(state.chat.streamStatus)) return;
  if (state.chat.problem?.retryAt>Date.now()) return showToast(chatProblem(state.chat.problem));
  void sendChatMessage(state.chat.lastSentMessage, state.chat.lastSuggestionId, { reuseLast: true });
}

function normalizeEchoSettings(value = {}) {
  const source = isPlainObject(value) ? value : {};
  const quiet = isPlainObject(source.quietHours) ? source.quietHours : isPlainObject(source.quiet_hours) ? source.quiet_hours : {};
  const normalizeTime = (value, fallback) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || '')) ? String(value) : fallback;
  return {
    proactiveEnabled: source.proactiveEnabled === true || source.proactive_enabled === true,
    quietHours: {
      start: normalizeTime(quiet.start, '22:00'),
      end: normalizeTime(quiet.end, '08:00'),
    },
  };
}

function sanitizeEchoSummary(value) {
  if (!isPlainObject(value)) return null;
  return {
    headline: String(value.headline || '').trim(),
    text: String(value.text || value.overview || '').trim(),
  };
}

// 草稿只在当前应用进程里保留。关闭应用或删除分析后，不把未发送的内容写入会话记录。
const echoDrafts = new WeakMap();

function getEchoRecords(session) {
  return [session.echoSimulation, ...(Array.isArray(session.echoHistory) ? session.echoHistory : [])]
    .filter(record => record?.simulationSessionId);
}

function clearEchoPreview() {
  $('echoResumePreview').textContent = '';
  $('echoResumeTitle').dataset.tip = $('echoResumeTitle').textContent = '';
  $('echoResumeMeta').textContent = '';
  $('echoHistorySelect').replaceChildren();
  $('echoCustomGoal').value = '';
  $('echoSetupName').textContent = '';
  $('echoSetupAvatar').replaceChildren();
}

function getEchoSource(session) {
  return {
    sourceSessionId: String(session.serverSessionId || '').trim(),
    sourceVersionId: String(session.sourceVersionId || '').trim(),
    analysisSnapshotId: String(session.analysisSnapshotId || session.report?.analysisSnapshotId || '').trim(),
  };
}

function echoSourceChanged(record, session) {
  const current = getEchoSource(session);
  return record.readOnly === true || Object.entries(current).some(([key, value]) =>
    record[key] && record[key] !== value);
}

function matchingEchoRecord(session) {
  const { purpose, continuity, customGoal } = state.echo;
  return getEchoRecords(session).find(record => !echoSourceChanged(record, session)
    && (record.sessionPurpose || record.purpose) === purpose
    && (record.sessionContinuity || record.continuity) === continuity
    && (purpose !== 'custom' || (record.sessionCustomGoal || record.customGoal || '').trim() === customGoal.trim()));
}

function createEchoStateForSession(session, record = session?.echoSimulation) {
  const stored = isPlainObject(record) ? record : {};
  const messages = Array.isArray(stored.messages)
    ? stored.messages
      .filter((item) => item && (item.role === 'user' || item.role === 'assistant'))
      .filter(item => item.text || item.status !== 'streaming')
      .slice(-80)
      .map((item) => ({
        id: String(item.id || `echo-message-${Date.now()}`),
        timestamp: item.timestamp || null,
        role: item.role,
        text: String(item.text || ''),
        status: ['streaming', 'interrupted'].includes(item.status) ? 'interrupted' : 'completed',
        isProactive: item.isProactive === true,
      }))
    : [];
  return {
    sessionRecordId: String(session?.id || ''),
    simulationSessionId: String(stored.simulationSessionId || '').trim(),
    sourceSessionId: String(stored.sourceSessionId || session?.serverSessionId || '').trim(),
    sourceVersionId: String(stored.sourceVersionId || ''),
    analysisSnapshotId: String(stored.analysisSnapshotId || ''),
    readOnly: stored.readOnly === true,
    busy: false,
    launchError: '',
    step: stored.simulationSessionId ? 'resume' : 'purpose',
    purpose: ['closure', 'reconnect', 'apology_review', 'custom'].includes(String(stored.purpose || '')) ? String(stored.purpose) : '',
    customGoal: String(stored.customGoal || '').trim().slice(0, 1000),
    continuity: ['from_start', 'from_current'].includes(String(stored.continuity || '')) ? String(stored.continuity) : 'from_start',
    sessionPurpose: ['closure', 'reconnect', 'apology_review', 'custom'].includes(String(stored.sessionPurpose || stored.purpose || '')) ? String(stored.sessionPurpose || stored.purpose) : '',
    sessionCustomGoal: String(stored.sessionCustomGoal || (stored.simulationSessionId && stored.purpose === 'custom' ? stored.customGoal : '') || '').trim().slice(0, 1000),
    sessionContinuity: ['from_start', 'from_current'].includes(String(stored.sessionContinuity || stored.continuity || '')) ? String(stored.sessionContinuity || stored.continuity) : '',
    consentConfirmed: false,
    settings: normalizeEchoSettings(stored.settings),
    disclosure: String(stored.disclosure || '').trim(),
    summary: sanitizeEchoSummary(stored.summary),
    safety: null,
    suggestions: Array.isArray(stored.suggestions) ? stored.suggestions.slice(0, 4) : [],
    messages,
    streamId: '',
    lastEventId: String(stored.lastEventId || '').trim(),
    connectionState: 'idle',
    streamStatus: 'idle',
    activeMessageId: '',
    assistantMessageId: '',
    assistantSequence: -1,
    deltaBuffer: {},
    seenEventIds: new Set(),
    awaitingReply: false,
    cancelRequested: false,
    cancelRequestInFlight: false,
    lastSentMessage: '',
    lastSuggestionId: '',
    currentMessageProactive: false,
    operationToken: 0,
    contextReady: false,
  };
}

function saveEchoState(session) {
  if (!session || state.echo.sessionRecordId !== session.id) return;
  if (!state.echo.simulationSessionId) return;
  // 表单中的新目标尚未确认；历史练习只能保存创建时的目标和起点。
  session.echoHistory = getEchoRecords(session).filter(item => item.simulationSessionId !== state.echo.simulationSessionId);
  session.echoSimulation = {
    simulationSessionId: state.echo.simulationSessionId,
    sourceSessionId: state.echo.sourceSessionId,
    sourceVersionId: state.echo.sourceVersionId,
    analysisSnapshotId: state.echo.analysisSnapshotId,
    readOnly: state.echo.readOnly,
    purpose: state.echo.sessionPurpose,
    customGoal: state.echo.sessionCustomGoal,
    continuity: state.echo.sessionContinuity,
    sessionPurpose: state.echo.sessionPurpose,
    sessionCustomGoal: state.echo.sessionCustomGoal,
    sessionContinuity: state.echo.sessionContinuity,
    settings: normalizeEchoSettings(state.echo.settings),
    disclosure: state.echo.disclosure,
    summary: sanitizeEchoSummary(state.echo.summary),
    suggestions: Array.isArray(state.echo.suggestions) ? state.echo.suggestions.slice(0, 4) : [],
    lastEventId: state.echo.lastEventId,
    messages: state.echo.messages.slice(-80).map((message) => ({
      id: String(message.id || ''),
      timestamp: message.timestamp || null,
      role: message.role === 'user' ? 'user' : 'assistant',
      text: String(message.text || ''),
      status: ['streaming', 'interrupted'].includes(message.status) ? message.status : 'completed',
      isProactive: message.isProactive === true,
    })),
  };
  try {
    saveUserSessions();
  } catch {
    showToast('本地存储空间不足，本次练习的更改可能无法保留。');
  }
}

function ensureEchoStateForSession(session) {
  if (!session) return;
  if (state.echo.sessionRecordId !== session.id) {
    state.echo = createEchoStateForSession(session);
    $('echoInput').value = '';
    clearEchoPreview();
  }
}

function getEchoFallbackSummary() {
  const continuity = ECHO_CONTINUITY_LABELS[state.echo.continuity] || '本次模拟起点';
  const purpose = ECHO_PURPOSE_LABELS[state.echo.purpose] || '情感练习';
  return {
    headline: `${purpose} · ${continuity}`,
    text: state.echo.continuity === 'from_start'
      ? '这次只练习可观察的表达风格和互动习惯，不带入关系事实、历史争执或对方当前状态。'
      : '会参考最近的聊天和这份报告，接着上次的话题聊。',
  };
}

function renderEchoSummary() {
  const summary = state.echo.summary || getEchoFallbackSummary();
  const headline = $('echoSummaryHeadline');
  const text = $('echoSummaryText');
  const status = $('echoSummaryStatus');
  if (headline) headline.textContent = summary.headline || '模拟边界';
  if (text) text.textContent = summary.text || '这是 AI 模拟，不是对方本人。';
  if (status) status.textContent = state.echo.readOnly ? '旧报告' : state.echo.contextReady ? '模拟范围已确认' : '';
}

function renderEchoSuggestions() {
  const target = $('echoSuggestions');
  if (!target) return;
  target.replaceChildren();
  (Array.isArray(state.echo.suggestions) ? state.echo.suggestions.slice(0, 4) : []).forEach((suggestion) => {
    if (!suggestion || typeof suggestion !== 'object') return;
    const title = String(suggestion.title || suggestion.prompt || '').trim();
    const prompt = String(suggestion.prompt || suggestion.title || '').trim();
    if (!title || !prompt) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chat-suggestion';
    button.dataset.echoSuggestion = prompt;
    button.dataset.echoSuggestionId = String(suggestion.suggestion_id || suggestion.suggestionId || '').trim();
    button.textContent = title;
    target.appendChild(button);
  });
  target.classList.toggle('hidden', !target.children.length);
}

function renderEchoMessages(session) {
  const target = $('echoMessages');
  if (!target) return;
  const messages = state.echo.messages.filter(message => message.role !== 'assistant' || (message.text && message.status !== 'streaming'));
  if (!messages.length) {
    target.replaceChildren();
    return;
  }
  ConversationUI.render(target, messages, session, 'echo');
}

function echoPracticeName(record) {
  const purpose = record.sessionPurpose || record.purpose;
  return purpose === 'custom' && (record.sessionCustomGoal || record.customGoal)
    || ECHO_PURPOSE_LABELS[purpose] || '模拟练习';
}

function renderEchoLaunch(session) {
  const echo = state.echo;
  const resume = echo.step === 'resume';
  const name = session.remarkName || session.displayName || '对方';
  if (echo.avatar !== session.avatar || $('echoSetupName').textContent !== name) {
    $('echoSetupName').textContent = name;
    $('echoSetupAvatar').replaceChildren(ConversationUI.echoAvatar(session));
    echo.avatar = session.avatar;
  }
  $('echoPracticeView').classList.toggle('hidden', resume);
  $('echoResumeView').classList.toggle('hidden', !resume);
  $('echoDeleteSessionButton').classList.toggle('hidden', !resume);
  $('echoBackToPurposeButton').classList.toggle('hidden', !echo.simulationSessionId);
  $('echoLaunchError').textContent = echo.launchError || '';
  $('echoSetupView').setAttribute('aria-busy', String(echo.busy));
  document.querySelectorAll('#echoSetupView button:not([data-view]), #echoSetupView input, #echoSetupView select, #echoCustomGoal')
    .forEach(control => { control.disabled = echo.busy; });
  if (resume) {
    const history = getEchoRecords(session);
    const select = $('echoHistorySelect');
    select.replaceChildren(...history.map(record => {
      const option = document.createElement('option');
      option.value = record.simulationSessionId;
      option.textContent = (echoSourceChanged(record, session) ? '旧报告 · ' : '') + echoPracticeName(record).slice(0, 28)
        + ' · ' + ECHO_CONTINUITY_LABELS[record.sessionContinuity || record.continuity];
      return option;
    }));
    select.value = echo.simulationSessionId;
    select.classList.toggle('hidden', history.length < 2);
    const previous = echoSourceChanged(echo, session);
    const last = echo.messages.at(-1);
    $('echoResumeTitle').dataset.tip = $('echoResumeTitle').textContent = echoPracticeName(echo);
    $('echoResumeMeta').textContent = [ECHO_CONTINUITY_LABELS[echo.sessionContinuity], (echo.messages.length === 80 ? '最近 ' : '') + echo.messages.length + ' 条消息',
      last?.timestamp ? formatDate(last.timestamp) : ''].filter(Boolean).join(' · ');
    $('echoResumePreview').textContent = last ? (last.role === 'user' ? '我：' : 'AI 模拟：') + last.text.slice(0, 240) : '';
    $('echoResumeNote').textContent = previous ? '基于旧报告，仅可查看记录。' : '换个练习会保留这段对话。';
    $('echoResumeLabel').textContent = echo.busy ? '请稍候…' : previous ? '查看记录' : '继续练习';
    return;
  }

  const custom = echo.purpose === 'custom';
  $('echoCustomGoalWrap').classList.toggle('hidden', !custom);
  if ($('echoCustomGoal').value !== echo.customGoal) $('echoCustomGoal').value = echo.customGoal;
  for (const [key, value] of [['purpose', echo.purpose], ['continuity', echo.continuity]]) {
    document.querySelectorAll('[data-echo-' + key + ']').forEach(button => {
      const selected = button.getAttribute('data-echo-' + key) === value;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }
  const match = matchingEchoRecord(session);
  $('echoConsentCheckbox').checked = echo.consentConfirmed;
  $('echoConsentWrap').classList.toggle('hidden', !!match);
  $('echoMatchNote').classList.toggle('hidden', !match);
  $('echoConfirmLabel').textContent = echo.busy ? (match ? '连接中…' : '准备练习中…') : match ? '继续练习' : '开始练习';
  $('echoConfirmButton').disabled = echo.busy || !echo.purpose || !echo.continuity
    || (custom && !echo.customGoal.trim()) || (!match && !echo.consentConfirmed);
}

function renderEcho() {
  const target = $('echoView');
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  if (!target || !session) return;
  ensureEchoStateForSession(session);
  const chatting = state.echo.step === 'chat';
  $('echoSetupView').classList.toggle('hidden', chatting);
  $('echoChatView').classList.toggle('hidden', !chatting);
  $('echoPanelDelete').classList.toggle('hidden', !state.echo.simulationSessionId);
  if (!chatting) {
    if (state.view === 'echo') renderEchoLaunch(session);
    return;
  }
  const title = $('echoChatTitle');
  const meta = $('echoChatMeta');
  const badge = $('echoContinuityBadge');
  const contact = $('echoContactName');
  if (contact) contact.dataset.tip = contact.textContent = session.remarkName || session.displayName || '对方';
  const typing = state.echo.awaitingReply && ['sending', 'streaming'].includes(state.echo.streamStatus);
  const label = $('echoTypingLabel');
  if (label.dataset.typing !== String(typing)) {
    label.dataset.typing = String(typing);
    label.textContent = typing ? '对方正在输入...' : 'AI 模拟';
  }
  if (title) title.dataset.tip = title.textContent = echoPracticeName(state.echo);
  const readOnly = state.echo.readOnly;
  $('echoComposer').classList.toggle('hidden', readOnly);
  $('echoSettingsDetails').classList.toggle('hidden', readOnly);
  $('echoChangePracticeButton').disabled = state.echo.busy || state.echo.awaitingReply;
  $('echoPanelDelete').disabled = state.echo.busy;
  $('echoInput').disabled = !state.echo.contextReady || state.echo.busy;
  if (meta) meta.textContent = '模拟内容不代表对方当前真实想法。';
  if (badge) {
    badge.textContent = ECHO_CONTINUITY_LABELS[state.echo.continuity] || '模拟起点未选择';
    badge.classList.toggle('hidden', state.echo.summary?.headline === badge.textContent);
  }
  if (meta && state.echo.disclosure) meta.textContent = state.echo.disclosure;
  const connection = $('echoConnectionState');
  const status = $('echoStreamStatus');
  if (connection) {
    connection.dataset.state = state.echo.connectionState;
    connection.textContent = state.echo.connectionState === 'streaming' ? '生成中' : state.echo.connectionState === 'connected' ? '已连接' : state.echo.connectionState === 'recovering' ? '恢复中' : state.echo.connectionState === 'cancelling' ? '正在停止' : state.echo.connectionState === 'error' ? '需要重试' : '未连接';
  }
  if (status) {
    status.dataset.state = state.echo.streamStatus;
    status.textContent = typing ? '' : readOnly ? '旧练习仅供查看，可在会话设置中换个练习。'
      : state.echo.streamStatus === 'error' && state.echo.replyError || ECHO_STATUS_LABELS[state.echo.streamStatus] || '';
  }
  if (readOnly && connection) connection.textContent = '仅查看';
  const send = $('echoSendButton');
  const cancel = $('echoCancelButton');
  const retry = $('echoRetryButton');
  if (send) send.disabled = state.echo.busy || state.echo.awaitingReply || !state.echo.contextReady;
  if (cancel) {
    cancel.classList.toggle('hidden', !state.echo.awaitingReply);
    cancel.disabled = state.echo.cancelRequested || state.echo.cancelRequestInFlight;
    cancel.textContent = state.echo.cancelRequested ? '正在停止...' : '停止回复';
  }
  if (retry) {
    retry.classList.toggle('hidden', !state.echo.lastSentMessage || state.echo.awaitingReply || !['error', 'cancelled'].includes(state.echo.streamStatus));
    retry.textContent = state.echo.streamId ? '重试' : '重新连接';
  }
  const proactive = $('echoProactiveEnabled');
  const quietStart = $('echoQuietStart');
  const quietEnd = $('echoQuietEnd');
  const settings = state.echo.pendingSettings || state.echo.settings;
  if (proactive) proactive.checked = false;
  if (quietStart && quietStart.value !== settings.quietHours.start) quietStart.value = settings.quietHours.start;
  if (quietEnd && quietEnd.value !== settings.quietHours.end) quietEnd.value = settings.quietHours.end;
  const hint = $('echoComposerHint');
  const safetyMessage = state.echo.safety?.message || state.echo.safety?.next_step || '';
  if (hint) hint.textContent = safetyMessage;
  renderEchoSummary();
  renderEchoSuggestions();
  if (readOnly) $('echoSuggestions').classList.add('hidden');
  renderEchoMessages(session);
}

function persistCurrentEchoState() {
  const session = state.sessions.find((item) => item.id === state.echo.sessionRecordId);
  saveEchoState(session);
}

function addEchoMessage(role, text, status = 'completed', id = '', isProactive = false) {
  const message = {
    timestamp: Date.now(),
    id: String(id || `echo-${role}-${Date.now()}-${Math.random().toString(16).slice(2)}`),
    role: role === 'user' ? 'user' : 'assistant',
    text: String(text || ''),
    status,
    isProactive: isProactive === true,
  };
  state.echo.messages.push(message);
  state.echo.messages = state.echo.messages.slice(-80);
  return message;
}

function findEchoMessage(id) {
  return state.echo.messages.find((message) => message.id === id);
}

function appendEchoDelta(data, isProactive = state.echo.currentMessageProactive) {
  const assistantId = String(data.assistant_message_id || data.assistantMessageId || state.echo.assistantMessageId || '').trim();
  const delta = typeof data.delta === 'string' ? data.delta : '';
  if (!assistantId || !delta) return;
  state.echo.assistantMessageId = assistantId;
  let message = findEchoMessage(assistantId);
  if (!message) message = addEchoMessage('assistant', '', 'streaming', assistantId, isProactive);
  message.status = 'streaming';
  if (isProactive) message.isProactive = true;
  const sequence = Number(data.sequence);
  if (!Number.isInteger(sequence)) {
    message.text += delta;
    return;
  }
  if (sequence <= state.echo.assistantSequence) return;
  if (state.echo.assistantSequence === -1 && sequence > 0) state.echo.assistantSequence = sequence - 1;
  state.echo.deltaBuffer[sequence] = delta;
  while (Object.prototype.hasOwnProperty.call(state.echo.deltaBuffer, state.echo.assistantSequence + 1)) {
    const nextSequence = state.echo.assistantSequence + 1;
    message.text += state.echo.deltaBuffer[nextSequence];
    delete state.echo.deltaBuffer[nextSequence];
    state.echo.assistantSequence = nextSequence;
  }
}

function isEchoCancelFallbackError(error) {
  const status = Number(error?.status || 0);
  return status === 404 || error?.code === 'HTTP_404' || error?.code === 'APP_NETWORK_ERROR' || error?.code === 'APP_SERVER_ERROR' || /^HTTP_5\d\d$/.test(String(error?.code || ''));
}

function markEchoInterrupted() {
  const last = state.echo.messages.at(-1);
  if (last?.status === 'streaming') {
    if (last.text) last.status = 'interrupted';
    else state.echo.messages.pop();
  }
  const user = state.echo.messages.at(-1);
  if (user?.role === 'user') user.status = 'interrupted';
}

function stopEchoStreamForUi(status = 'idle') {
  const echo = state.echo;
  const streamId = String(echo.streamId || '').trim();
  const session = state.sessions.find(item => item.id === echo.sessionRecordId);
  if (session && echo.step === 'chat' && echo.simulationSessionId && !echo.readOnly) {
    if (!echoDrafts.has(session)) echoDrafts.set(session, new Map());
    const draft = $('echoInput').value;
    if (draft) echoDrafts.get(session).set(echo.simulationSessionId, draft);
    else echoDrafts.get(session).delete(echo.simulationSessionId);
  }
  if (streamId && typeof window.xuanwoApp?.stopEchoStream === 'function') {
    void window.xuanwoApp.stopEchoStream({ streamId }).catch(() => null);
  }
  if (echo.awaitingReply) markEchoInterrupted();
  echo.operationToken += 1;
  Object.assign(echo, { streamId: '', activeMessageId: '', awaitingReply: false, cancelRequested: false,
    cancelRequestInFlight: false, contextReady: false, busy: false, connectionState: status, streamStatus: status });
  if (echo.step === 'chat') persistCurrentEchoState();
  renderEcho();
}
async function requestEchoCancellation(context = {}) {
  const isCurrent = () => state.echo.sessionRecordId === context.sessionRecordId
    && state.echo.operationToken === context.operationToken
    && state.echo.cancelRequested && state.echo.awaitingReply
    && String(state.echo.streamId || '') === String(context.streamId || '');
  if (!isCurrent() || !context.messageId || state.echo.cancelRequestInFlight) return false;
  const cancel = window.xuanwoApp?.cancelEchoMessage;
  if (typeof cancel !== 'function') {
    stopEchoStreamForUi('cancelled');
    return false;
  }
  state.echo.cancelRequestInFlight = true;
  renderEcho();
  try {
    await cancel({ simulationSessionId: context.simulationSessionId, messageId: context.messageId });
    if (!isCurrent()) return false;
    state.echo.cancelRequestInFlight = false;
    state.echo.connectionState = 'cancelling';
    state.echo.streamStatus = 'cancelling';
    renderEcho();
    return true;
  } catch (error) {
    if (!isCurrent()) return false;
    stopEchoStreamForUi(isEchoCancelFallbackError(error) ? 'cancelled' : 'error');
    return false;
  }
}

function handleEchoEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (!state.echo.streamId || String(payload.streamId || '') !== state.echo.streamId) return;
  if (String(payload.chatSessionId || '') !== state.echo.simulationSessionId) return;
  const eventId = String(payload.eventId || '').trim();
  if (eventId) {
    if (state.echo.seenEventIds.has(eventId)) return;
    state.echo.seenEventIds.add(eventId);
    state.echo.lastEventId = eventId;
  }
  const event = String(payload.event || payload.eventType || '').trim();
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  if (state.echo.cancelRequested && !['cancelling', 'cancelled', 'done', 'error'].includes(event)) {
    persistCurrentEchoState();
    return;
  }
  if (event === 'simulation.started') {
    const disclosure = isPlainObject(data.disclosure) ? data.disclosure : {};
    const boundary = isPlainObject(data.boundary) ? data.boundary : {};
    const opening = isPlainObject(data.opening) ? data.opening : {};
    const disclosureText = String(disclosure.text || '').trim();
    const boundaryItems = Array.isArray(boundary.items)
      ? boundary.items.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 3)
      : [];
    state.echo.disclosure = disclosureText || state.echo.disclosure;
    state.echo.summary = sanitizeEchoSummary({
      headline: boundary.headline || opening.text || 'AI 模拟范围',
      text: disclosureText || boundaryItems.join('；') || opening.text || '',
    });
    if (isPlainObject(data.safety)) state.echo.safety = data.safety;
    if (Array.isArray(data.suggestions)) state.echo.suggestions = data.suggestions.slice(0, 4);
    state.echo.connectionState = 'connected';
    if (!state.echo.awaitingReply && !['cancelled', 'error'].includes(state.echo.streamStatus)) state.echo.streamStatus = 'connected';
  } else if (event === 'message.started') {
    const id = String(data.assistant_message_id || data.assistantMessageId || '').trim();
    state.echo.assistantMessageId = id;
    state.echo.assistantSequence = -1;
    state.echo.deltaBuffer = {};
    state.echo.currentMessageProactive = data.proactive === true || data.message_kind === 'proactive' || data.kind === 'proactive';
    if (id && !findEchoMessage(id)) addEchoMessage('assistant', '', 'streaming', id, state.echo.currentMessageProactive);
    state.echo.awaitingReply = true;
    state.echo.connectionState = 'streaming';
    state.echo.streamStatus = 'streaming';
  } else if (event === 'proactive.message') {
    if (!state.echo.settings.proactiveEnabled) return;
    const message = isPlainObject(data.message) ? data.message : {};
    const id = String(message.assistant_message_id || message.assistantMessageId || data.assistant_message_id || '').trim();
    const text = typeof message.text === 'string' ? message.text : typeof message.content === 'string' ? message.content : '';
    if (text) {
      const target = id ? findEchoMessage(id) : null;
      if (target) { target.text = text; target.status = 'completed'; target.isProactive = true; }
      else addEchoMessage('assistant', text, 'completed', id, true);
    } else if (id && !findEchoMessage(id)) {
      addEchoMessage('assistant', '', 'streaming', id, true);
    }
    state.echo.connectionState = 'connected';
    state.echo.streamStatus = 'proactive';
  } else if (event === 'summary') {
    if (isPlainObject(data.summary)) state.echo.summary = sanitizeEchoSummary(data.summary);
    else if (typeof data.summary === 'string') state.echo.summary = { headline: '模拟范围', text: data.summary };
    state.echo.connectionState = 'connected';
    if (!state.echo.awaitingReply && !['cancelled', 'error'].includes(state.echo.streamStatus)) state.echo.streamStatus = 'connected';
  } else if (event === 'suggestions') {
    state.echo.suggestions = Array.isArray(data.items) ? data.items.slice(0, 4) : [];
  } else if (event === 'message.delta') {
    const proactive = data.proactive === true || data.message_kind === 'proactive' || data.kind === 'proactive';
    if (proactive) state.echo.currentMessageProactive = true;
    appendEchoDelta(data, proactive || state.echo.currentMessageProactive);
    state.echo.awaitingReply = true;
    state.echo.connectionState = 'streaming';
    state.echo.streamStatus = 'streaming';
  } else if (event === 'message.completed') {
    const message = isPlainObject(data.message) ? data.message : {};
    const id = String(message.assistant_message_id || message.assistantMessageId || data.assistant_message_id || state.echo.assistantMessageId || message.id || '').trim();
    const text = typeof message.text === 'string' ? message.text : typeof message.content === 'string' ? message.content : '';
    const target = id ? findEchoMessage(id) : null;
    if (target) { if (text) target.text = text; target.status = 'completed'; }
    else if (text) addEchoMessage('assistant', text, 'completed', id, state.echo.currentMessageProactive);
    if (isPlainObject(data.disclosure)) state.echo.disclosure = String(data.disclosure.text || '').trim() || state.echo.disclosure;
    if (isPlainObject(data.safety)) state.echo.safety = data.safety;
    const metadata = data.FINAL_METADATA || data.final_metadata || data.finalMetadata;
    if (isPlainObject(metadata)) {
      if (Array.isArray(metadata.suggestions)) state.echo.suggestions = metadata.suggestions.slice(0, 4);
      if (isPlainObject(metadata.safety)) state.echo.safety = metadata.safety;
    }
    state.echo.awaitingReply = false;
    state.echo.connectionState = 'connected';
    state.echo.streamStatus = 'completed';
  } else if (event === 'cancelling') {
    state.echo.connectionState = 'cancelling';
    state.echo.streamStatus = 'cancelling';
  } else if (event === 'cancelled') {
    markEchoInterrupted();
    state.echo.connectionState = 'cancelled';
    state.echo.streamStatus = 'cancelled';
    state.echo.awaitingReply = false;
    state.echo.cancelRequested = false;
    state.echo.cancelRequestInFlight = false;
    state.echo.activeMessageId = '';
  } else if (event === 'memory.proposal') {
    return;
  } else if (event === 'error') {
    if (data.code === 'SSE_RECONNECTING') {
      state.echo.connectionState = state.echo.streamStatus = 'recovering';
    } else {
      markEchoInterrupted();
      state.echo.replyError = String(data.message || '').trim().slice(0, 300);
      state.echo.connectionState = state.echo.streamStatus = 'error';
      state.echo.awaitingReply = state.echo.cancelRequested = state.echo.cancelRequestInFlight = false;
      state.echo.activeMessageId = '';
    }
  } else if (event === 'done') {
    // done 只结束这一轮，后续消息和用户手动重试仍走同一条订阅。
    const lastEventId = String(data.last_event_id || data.lastEventId || '').trim();
    if (lastEventId) state.echo.lastEventId = lastEventId;
    state.echo.awaitingReply = false;
    state.echo.cancelRequestInFlight = false;
    if (state.echo.cancelRequested) {
      markEchoInterrupted();
      state.echo.connectionState = state.echo.streamStatus = 'cancelled';
      state.echo.cancelRequested = false;
    } else if (!['cancelled', 'error'].includes(state.echo.streamStatus)) {
      state.echo.connectionState = 'connected';
      state.echo.streamStatus = 'completed';
    }
    state.echo.activeMessageId = '';
  } else {
    return;
  }
  // 回声的增量只在内存中拼接，完成时再显示整条消息。
  if (event === 'message.delta' && $('echoStreamStatus').dataset.state === 'streaming') {
    return;
  }
  if (!['message.started', 'message.delta'].includes(event)) persistCurrentEchoState();
  renderEcho();
}

function addEchoClientMessage(text, suggestionId = '', options = {}) {
  const session = state.sessions.find((item) => item.id === state.echo.sessionRecordId);
  const messageText = String(text || '').trim();
  if (!session || !messageText || state.echo.busy || state.echo.awaitingReply || !state.echo.contextReady || !state.echo.streamId) return;
  const echo = state.echo;
  const token = ++echo.operationToken;
  const isCurrent = () => state.echo === echo && token === echo.operationToken && echo.awaitingReply;
  echo.replyError = '';
  echo.assistantMessageId = '';
  echo.currentMessageProactive = false;
  state.echo.lastSentMessage = messageText;
  state.echo.lastSuggestionId = String(suggestionId || '');
  state.echo.activeMessageId = '';
  state.echo.cancelRequested = false;
  state.echo.cancelRequestInFlight = false;
  if (options.reuseLast) {
    const user = echo.messages.findLast(message => message.role === 'user');
    if (user) user.status = 'completed';
  } else {
    addEchoMessage('user', messageText);
  }
  state.echo.awaitingReply = true;
  state.echo.connectionState = 'sending';
  state.echo.streamStatus = 'sending';
  renderEcho();
  jumpToLatestEcho();
  persistCurrentEchoState();
  void window.xuanwoApp.sendEchoMessage({
    simulationSessionId: state.echo.simulationSessionId,
    message: messageText,
    suggestionId: suggestionId || undefined,
    clientRequestId: `echo-message-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  }).then((response) => {
    if (!isCurrent()) return;
    state.echo.activeMessageId = String(response?.messageId || response?.message_id || '').trim();
    if (state.echo.cancelRequested) {
      state.echo.connectionState = 'cancelling';
      state.echo.streamStatus = 'cancelling';
      renderEcho();
      void requestEchoCancellation({
        sessionRecordId: session.id,
        simulationSessionId: state.echo.simulationSessionId,
        messageId: state.echo.activeMessageId,
        streamId: state.echo.streamId,
        operationToken: token,
      });
      return;
    }
    if (state.echo.streamStatus === 'streaming') return;
    state.echo.connectionState = 'connected';
    state.echo.streamStatus = 'sending';
    renderEcho();
  }).catch((error) => {
    if (!isCurrent()) return;
    state.echo.awaitingReply = false;
    state.echo.connectionState = state.echo.cancelRequested ? 'cancelled' : 'error';
    state.echo.streamStatus = state.echo.cancelRequested ? 'cancelled' : 'error';
    state.echo.cancelRequested = false;
    state.echo.replyError = error?.message || '发送失败，请重试。';
    markEchoInterrupted();
    persistCurrentEchoState();
    renderEcho();
  });
  return true;
}

function cancelEchoReply() {
  if (!state.echo.awaitingReply || state.echo.cancelRequested) return;
  const streamId = String(state.echo.streamId || '').trim();
  const operationToken = state.echo.operationToken;
  state.echo.cancelRequested = true;
  state.echo.connectionState = 'cancelling';
  state.echo.streamStatus = 'cancelling';
  renderEcho();
  if (!state.echo.activeMessageId) {
    // The message POST may still be in flight. Keep the operation alive so its
    // returned message id can be cancelled on the server before aborting SSE.
    return;
  }
  void requestEchoCancellation({
    sessionRecordId: state.echo.sessionRecordId,
    simulationSessionId: state.echo.simulationSessionId,
    messageId: state.echo.activeMessageId,
    streamId,
    operationToken,
  });
}

function retryEchoReply() {
  const echo = state.echo;
  if (!echo.lastSentMessage || echo.awaitingReply || !['error', 'cancelled'].includes(echo.streamStatus)) return;
  if (!echo.streamId) {
    // 旧版取消接口失效时订阅已被关闭。先恢复连接，再由用户决定是否重新发送。
    const session = state.sessions.find(item => item.id === echo.sessionRecordId);
    if (!session) return;
    state.echo = createEchoStateForSession(session);
    void resumeEchoSession().then(() => {
      if (!state.echo.contextReady || state.echo.simulationSessionId !== echo.simulationSessionId || state.echo.awaitingReply) return;
      state.echo.lastSentMessage = echo.lastSentMessage;
      state.echo.lastSuggestionId = echo.lastSuggestionId;
      state.echo.streamStatus = echo.streamStatus;
      renderEcho();
    });
    return;
  }
  addEchoClientMessage(echo.lastSentMessage, echo.lastSuggestionId, { reuseLast: true });
  $('echoInput').focus?.({ preventScroll: true });
}

async function saveEchoSettings() {
  if (!state.echo.simulationSessionId) {
    showToast('开始一次模拟后才能保存设置');
    return;
  }
  const echo = state.echo;
  if (echo.savingSettings || echo.readOnly) return;
  echo.savingSettings = true;
  $('echoSaveSettingsButton').disabled = true;
  const settings = {
    proactiveEnabled: false,
    quietHours: { start: String($('echoQuietStart')?.value || '22:00'), end: String($('echoQuietEnd')?.value || '08:00') },
  };
  try {
    const result = await window.xuanwoApp.updateEchoSettings({ simulationSessionId: echo.simulationSessionId, settings });
    if (state.echo !== echo) return;
    state.echo.settings = normalizeEchoSettings(result?.settings || settings);
    state.echo.pendingSettings = null;
    persistCurrentEchoState();
    renderEcho();
    showToast('模拟设置已保存');
  } catch (error) {
    if (state.echo !== echo) return;
    renderEcho();
    showToast(error?.message || '模拟设置保存失败');
  } finally {
    echo.savingSettings = false;
    $('echoSaveSettingsButton').disabled = !!state.echo.savingSettings;
  }
}

async function deleteEchoSession() {
  const session = state.sessions.find(item => item.id === state.echo.sessionRecordId);
  const echo = state.echo;
  const id = echo.simulationSessionId;
  if (!session || !id || echo.busy) return;
  const remove=await window.askDecision({
    title:'删除这段模拟会话？',icon:'ico-delete',danger:true,
    detail:'这段练习和其中的消息将被删除，无法恢复。原始分析报告和其他练习会保留。',
    action:'删除会话',
  });
  if (!remove || state.echo!==echo || echo.simulationSessionId!==id || echo.busy || !state.sessions.includes(session)) return;
  echo.busy = true;
  renderEcho();
  try {
    await window.xuanwoApp.deleteEchoSession({ simulationSessionId: id });
    if (!state.sessions.includes(session)) return;
    const [latest, ...history] = getEchoRecords(session).filter(record => record.simulationSessionId !== id);
    if (latest) session.echoSimulation = latest;
    else delete session.echoSimulation;
    session.echoHistory = history;
    echoDrafts.get(session)?.delete(id);
    if (state.echo === echo || (state.echo.sessionRecordId === session.id && state.echo.simulationSessionId === id)) {
      leaveEchoFullscreen();
      $('echoInput').value = '';
      $('echoMessages').replaceChildren();
      clearEchoPreview();
      state.echo = createEchoStateForSession(session);
      renderEcho();
    }
    saveUserSessions();
    showToast('模拟会话已删除');
  } catch (error) {
    if (state.echo !== echo) return;
    echo.busy = false;
    renderEcho();
    showToast(error?.message || '模拟会话删除失败');
  }
}

function showEchoChat(session, echo) {
  state.echo = echo;
  echo.step = 'chat';
  echo.busy = false;
  echo.launchError = '';
  setEchoPanel(false);
  $('echoSettingsDetails').open = false;
  $('echoContextPanel').scrollTop = 0;
  $('echoJumpLatest').classList.add('hidden');
  $('echoInput').value = echoDrafts.get(session)?.get(echo.simulationSessionId) || '';
  renderEcho();
  const focusTarget = echo.contextReady ? $('echoInput') : $('echoMessages');
  focusTarget.focus?.({ preventScroll: true });
}

async function resumeEchoSession() {
  const echo = state.echo;
  if (echo.busy || !echo.simulationSessionId || echo.step !== 'resume') return;
  const session = state.sessions.find(item => item.id === echo.sessionRecordId);
  if (!session) return;
  if (echoSourceChanged(echo, session)) {
    echo.readOnly = true;
    echo.contextReady = false;
    showEchoChat(session, echo);
    return;
  }
  echo.purpose = echo.sessionPurpose;
  echo.continuity = echo.sessionContinuity;
  echo.customGoal = echo.sessionCustomGoal;
  return startEchoSession();
}

async function startEchoSession() {
  const session = state.sessions.find(item => item.id === state.selectedSessionId);
  let echo = state.echo;
  if (!session || echo.sessionRecordId !== session.id || echo.busy || echo.awaitingReply) return;
  const { purpose, continuity } = echo;
  const customGoal = purpose === 'custom' ? echo.customGoal.trim() : '';
  if (!purpose || !continuity || (purpose === 'custom' && !customGoal)) return;
  const source = getEchoSource(session);
  const record = matchingEchoRecord(session);
  if (!record && !echo.consentConfirmed) return;
  if (echo.streamId) stopEchoStreamForUi();
  echo.busy = true;
  echo.launchError = '';
  const token = ++echo.operationToken;
  const isCurrent = () => echo === state.echo && token === echo.operationToken && state.selectedSessionId === session.id;
  renderEcho();
  try {
    let stored = record;
    if (!record) {
      if (!source.sourceSessionId) throw new Error('当前会话没有可用的本地聊天资料');
      const created = await window.xuanwoApp.createEchoSession({
        ...source, purpose, continuity, customGoal, settings: echo.settings,
        clientRequestId: 'echo-' + Date.now() + '-' + Math.random().toString(16).slice(2),
      });
      const simulationSessionId = String(created?.simulationSessionId || '').trim();
      if (!simulationSessionId) throw new Error('AI 服务没有返回模拟会话编号');
      stored = { ...source, simulationSessionId, purpose, continuity, customGoal,
        settings: created.settings || echo.settings, summary: created.summary,
        disclosure: created.disclosure, suggestions: created.suggestions };
      if (!isCurrent()) {
        // 用户在模型提取风格时已离开。保留创建结果，下次可直接继续，不自动打开聊天。
        if (state.sessions.includes(session)) {
          if (session.echoSimulation?.simulationSessionId) session.echoHistory = [...(session.echoHistory || []), stored];
          else session.echoSimulation = stored;
          saveUserSessions();
        }
        return;
      }
    }
    // 先保存已经创建的练习。连接失败后只重连，不再调用模型提取风格。
    const next = createEchoStateForSession(session, stored);
    next.busy = true;
    next.operationToken = token;
    echo = next;
    state.echo = next;
    persistCurrentEchoState();
    const stream = await window.xuanwoApp.startEchoStream({
      ...source, simulationSessionId: echo.simulationSessionId,
      streamId: 'echo-stream-' + Date.now() + '-' + Math.random().toString(16).slice(2),
      afterEventId: echo.lastEventId,
    });
    if (!isCurrent()) {
      if (stream?.streamId) void window.xuanwoApp.stopEchoStream?.({ streamId: stream.streamId }).catch(() => null);
      return;
    }
    echo.streamId = String(stream?.streamId || '').trim();
    if (!echo.streamId) throw new Error('未能连接练习，请重试。');
    Object.assign(echo, source);
    echo.contextReady = true;
    echo.connectionState = 'connected';
    echo.streamStatus = 'connected';
    persistCurrentEchoState();
    showEchoChat(session, echo);
  } catch (error) {
    if (!isCurrent()) return;
    echo.busy = false;
    if (echo.step === 'resume' && ['SIMULATION_CONTEXT_CHANGED', 'CHAT_SESSION_INVALID'].includes(error?.code)) {
      echo.readOnly = true;
      persistCurrentEchoState();
    }
    echo.launchError = error?.message || '前任回声连接失败，请稍后重试';
    renderEcho();
  }
}

function openEchoForSelectedSession() {
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  if (!session || session.analysisStatus !== 'completed') {
    showToast('完成一次分析后才能使用前任回声');
    return;
  }
  if (state.echo.streamId) stopEchoStreamForUi();
  state.echo = createEchoStateForSession(session);
  setView('echo');
}

function setEchoPanel(open) {
  $('echoContextPanel').classList.toggle('hidden', !open);
  $('toggleEchoPanel').setAttribute('aria-expanded', String(open));
}

// 缩小窗口或展开设置时，只有正在看最新消息的用户需要跟随到底部。
function jumpToLatestEcho() {
  const messages = $('echoMessages');
  messages.scrollTop = messages.scrollHeight;
  $('echoJumpLatest').classList.add('hidden');
}

function watchEchoViewport() {
  const messages = $('echoMessages');
  let atEnd = true;
  messages.addEventListener('scroll', () => {
    atEnd = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 72;
    $('echoJumpLatest').classList.toggle('hidden', atEnd);
  }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(() => {
    if (atEnd && messages.clientHeight) jumpToLatestEcho();
  }).observe(messages);
}
function leaveEchoFullscreen() {
  if (document.fullscreenElement) {
    void document.exitFullscreen().catch(() => showToast('无法退出全屏，请按 Esc'));
  }
}

async function toggleEchoFullscreen() {
  if (document.fullscreenElement) return leaveEchoFullscreen();
  if (state.view !== 'echo' || state.echo.step !== 'chat') return;
  try {
    await document.documentElement.requestFullscreen();
    if (state.view !== 'echo' || state.echo.step !== 'chat') leaveEchoFullscreen();
  } catch {
    showToast('无法进入全屏，可使用窗口最大化');
  }
}

function changeEchoPractice() {
  if (state.echo.busy || state.echo.awaitingReply) return;
  if (state.echo.step === 'chat') {
    leaveEchoFullscreen();
    stopEchoStreamForUi();
    setEchoPanel(false);
  }
  Object.assign(state.echo, { step: 'purpose', purpose: '', customGoal: '', continuity: 'from_start',
    consentConfirmed: false, launchError: '', contextReady: false });
  renderEcho();
  document.querySelector('[data-echo-purpose]')?.focus?.({ preventScroll: true });
}

function selectEchoRecord(id) {
  if (state.echo.busy) return;
  const session = state.sessions.find(item => item.id === state.echo.sessionRecordId);
  const record = session && getEchoRecords(session).find(item => item.simulationSessionId === id);
  if (!record) return;
  state.echo = createEchoStateForSession(session, record);
  renderEcho();
}

function handleEchoPurposeSelection(button) {
  state.echo.purpose = String(button?.dataset?.echoPurpose || '').trim();
  state.echo.launchError = '';
  renderEcho();
  if (state.echo.purpose === 'custom') $('echoCustomGoal').focus?.();
}

function handleEchoContinuitySelection(button) {
  state.echo.continuity = String(button?.dataset?.echoContinuity || '').trim();
  state.echo.launchError = '';
  renderEcho();
}

function handleEchoSuggestionClick(button) {
  const input = $('echoInput');
  if (!input || state.echo.readOnly) return;
  const suggestion = button.dataset.echoSuggestion || button.textContent || '';
  state.echo.draftSuggestionId = input.value ? '' : String(button?.dataset?.echoSuggestionId || '').trim();
  input.value = [input.value, suggestion].filter(Boolean).join('\n').slice(0, 12000);
  input.focus();
}

async function copyEchoDraft(button) {
  const message = findEchoMessage(String(button?.dataset?.echoCopyId || '').trim());
  const text = String(message?.text || '').trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showToast('模拟草稿已复制');
  } catch {
    showToast('当前环境无法自动复制，请手动选择内容');
  }
}

function handleAnyChatEvent(payload) {
  handleChatEvent(payload);
  handleEchoEvent(payload);
}

function refreshSessionAvatarsInBackground() {
  if (state.avatarRefreshInFlight || !window.xuanwoApp?.requestSessionAvatarRefresh) return;
  const sessions = state.sessions
    .map((session) => ({
      username: String(session.sourceUsername || session.conversationUsername || '').trim(),
      accountWxid: String(session.accountWxid || '').trim(),
    }))
    .filter((session) => session.username);
  const usernames = [...new Set(sessions.map((session) => session.username))];
  if (!usernames.length) return;

  const requestId = `avatar-${Date.now()}-${++state.avatarRefreshSequence}`;
  state.avatarRefreshRequestId = requestId;
  state.avatarRefreshInFlight = true;
  window.xuanwoApp.requestSessionAvatarRefresh({ requestId, usernames, sessions })
    .catch(() => null)
    .finally(() => {
      if (state.avatarRefreshRequestId === requestId) state.avatarRefreshInFlight = false;
    });
}

function applySessionAvatarRefresh(payload) {
  if (!payload || payload.requestId !== state.avatarRefreshRequestId) return;
  recordDebugEvent({ type: 'xuanwo.session.avatar.refresh', ...payload }, '头像后台检测');
  state.avatarRefreshInFlight = false;
  const avatars = payload.avatars && typeof payload.avatars === 'object' ? payload.avatars : {};
  let changed = false;

  state.sessions.forEach((session) => {
    const username = String(session.sourceUsername || session.conversationUsername || '').trim();
    const nextAvatar = getSafeAvatarSource(avatars[username]);
    if (!username || !nextAvatar || nextAvatar === getSafeAvatarSource(session.avatar)) return;
    session.avatar = nextAvatar;
    changed = true;
  });

  if (!changed) return;
  saveUserSessions();
  renderCurrentView();
}

async function openTextImport() {
  closeUserMenu();
  if (!window.xuanwoApp?.importText) return showToast('请在漩涡桌面应用内导入文本');
  try {
    const result = await window.xuanwoApp.importText();
    if (result.error) return showToast(result.error);
    if (result.analysis) handleAnalysisEvent(result.analysis);
  } catch { showToast('无法打开文本，请检查文件和模型设置。'); }
}

function closeEmbeddedImport() {
  const returnView = state.importReturnView === 'import' ? 'dashboard' : state.importReturnView;
  setView(returnView || 'dashboard');
}

function syncEmbeddedExportBounds(attempt = 0) {
  const surface = $('embeddedExportSurface');
  if (!surface || state.view !== 'import' || !window.xuanwoApp?.setEmbeddedExportBounds) return;
  const rect = surface.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) {
    if (attempt < 8) requestAnimationFrame(() => syncEmbeddedExportBounds(attempt + 1));
    return;
  }
  window.xuanwoApp.setEmbeddedExportBounds({
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.round(rect.right) - Math.round(rect.left),
    height: Math.round(rect.bottom) - Math.round(rect.top),
    visible: true,
  }).catch(() => showToast('导入界面定位失败'));
}

function controlWindow(action) {
  if (!window.xuanwoApp?.windowControl) return;
  window.xuanwoApp.windowControl(action).catch(() => showToast('窗口控制暂时不可用'));
}

function renderDashboard() {
  const latest = state.sessions[0];
  const nickname = state.user?.nickname;
  const greeting = latest ? '欢迎回来' : '欢迎来到漩涡';
  $('dashboardGreeting').textContent = nickname && nickname !== '漩涡用户' ? `${greeting}，${nickname}` : greeting;
  $('dashboardHeroText').textContent = latest
    ? `上次和「${latest.remarkName || latest.displayName || '对方'}」的对话，随时可以回来看看。`
    : '选一段聊天，看看你们从什么时候开始有了变化。';
  $('dashboardActionLabel').textContent = latest ? '继续上一次分析' : '开始第一次分析';
  $('sessionCount').textContent = latest ? String(state.sessions.length) : '';
  $('sidebarRecent').classList.toggle('hidden', !latest && $('careRecent')?.hidden!==false);
  const recent = state.sessions.slice(0, 4);
  $('sidebarSessions').innerHTML = recent.map(item => {
    const current = ['report', 'echo', 'chat'].includes(state.view) && item.id === state.selectedSessionId;
    return `<button type="button" data-open-session="${escapeHtml(item.id)}" aria-current="${current ? 'page' : 'false'}">${renderSessionAvatar(item, 'side-avatar')}<span>${escapeHtml(item.remarkName || item.displayName || '未命名会话')}</span></button>`;
  }).join('');
  $('dashboardSessions').innerHTML = latest ? recent.map(renderRecentSession).join('')
    : '<div class="history-empty"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-folder"/></svg><strong>还没有分析会话</strong><p>开始分析后，可以在这里接着看。</p></div>';
  const finished = state.sessions.find(item => item.analysisStatus === 'completed' && item.report);
  const insight = $('homeInsight');
  if (!finished) {
    $('featureTitle').textContent = '分析流程';
    insight.innerHTML = '<ol class="start-guide"><li><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-bubble"/></svg><div><b>选择对话</b><p>选择 UTF-8 聊天文本，确认后开始分析</p></div></li><li><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-report"/></svg><div><b>阅读报告</b><p>沿着时间线查看变化和聊天依据</p></div></li><li><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-talk"/></svg><div><b>漩涡聊聊</b><p>结合这份报告，聊聊你在意的事</p></div></li></ol>';
    return;
  }
  const analysis = getStoredAnalysisResult(finished.report) || {};
  const hero = analysis.hero_summary || {};
  const action = Array.isArray(analysis.actions) && analysis.actions.find(item => item?.text);
  $('featureTitle').textContent = '最近的报告';
  insight.innerHTML = `<div class="last-insight">
    <h3>${escapeHtml(hero.headline || finished.remarkName || finished.displayName || '会话回顾')}</h3>
    <p>${escapeHtml(hero.overview || finished.summary || '查看完整报告')}</p>
    ${action ? `<div class="insight-tip"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#report-spark"/></svg><span>${escapeHtml(action.text)}</span></div>` : ''}
    <button class="text-button" type="button" data-open-session="${escapeHtml(finished.id)}">阅读报告</button></div>`;
}

function resumeOrStartAnalysis() {
  const latest = state.sessions[0];
  if (latest) selectSession(latest.id);
  else void openTextImport();
}

function getSafeAvatarSource(value) {
  const source = typeof value === 'string' ? value.trim() : '';
  return /^(data:image\/|https?:\/\/)/i.test(source) ? source : '';
}

function renderSessionAvatar(session, className, fallback = '') {
  const source = getSafeAvatarSource(session?.avatar);
  const initial = Array.from(String(fallback || session?.displayName || '会').trim())[0] || '会';
  return `<span class="${className}">${source ? `<img src="${escapeHtml(source)}" alt="" loading="lazy">` : escapeHtml(initial)}</span>`;
}

function renderRecentSession(session) {
  const rawName = String(session.remarkName || session.displayName || '未命名会话');
  const name = escapeHtml(rawName);
  const emotion = escapeHtml(session.recentEmotion || '等待分析');
  const time = formatDate(session.updatedAt);
  return `<button type="button" class="recent-session" data-open-session="${escapeHtml(session.id)}">${renderSessionAvatar(session, 'recent-session-avatar', rawName)}<span class="recent-session-copy"><b>${name}</b><small>${emotion}</small></span><time>${time}</time></button>`;
}

function renderSessions() {
  const list = $('sessionList');
  const search = $('sessionSearch');
  if (!state.sessions.length) search.value = '';
  search.disabled = !state.sessions.length;
  const query = String(search.value || '').trim().toLowerCase();
  const matches = query ? state.sessions.filter(item =>
    [item.remarkName, item.displayName, item.accountDisplayName, item.accountWxid].some(value => String(value || '').toLowerCase().includes(query))
  ) : state.sessions;
  $('sessionMatches').textContent = `共 ${matches.length} 个会话`;
  if (!state.sessions.length) {
    list.innerHTML = '<div class="session-empty"><svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-folder"/></svg><h3>还没有分析会话</h3><p>分析完成后，可以在这里回看报告。</p><button class="button primary" type="button" data-action="new-analysis">新建第一个分析</button></div>';
    return;
  }
  list.innerHTML = matches.length ? matches.map(renderSessionCard).join('')
    : '<div class="session-empty"><h3>没有匹配的会话</h3><button class="button soft" type="button" data-action="reset-search">清除搜索</button></div>';
}

function renderSessionCard(session) {
  const id = escapeHtml(session.id);
  const rawName = String(session.remarkName || session.displayName || '未命名会话');
  const name = escapeHtml(rawName);
  const tag = escapeHtml(session.relationshipTag || '待分析');
  const emotion = escapeHtml(session.recentEmotion || '待分析');
  const status = escapeHtml(session.status || '已完成');
  const accountName = String(session.accountDisplayName || session.accountWxid || '').trim();
  const accountMeta = accountName ? `<span class="session-card-account">本人：${escapeHtml(accountName)}</span>` : '';
  return `<article class="session-card"><button type="button" class="session-card-main" data-open-session="${id}">${renderSessionAvatar(session, 'session-card-avatar', rawName)}<span class="session-card-copy"><h3>${name}</h3><p>${escapeHtml(session.summary || '等待整理这段关系中的重要线索。')}</p><span class="session-card-meta"><span class="session-tag">${tag}</span><span>${emotion}</span><span>${formatDate(session.updatedAt)}</span>${accountMeta}</span></span></button><div class="session-card-side"><span class="session-card-status">${status}</span><button type="button" class="session-more" data-session-more="${id}" aria-label="会话更多操作">⋯</button><div class="session-menu hidden" data-session-menu="${id}"><button type="button" data-session-notes="${id}">修改备注</button><button type="button" data-session-delete="${id}">删除会话</button></div></div></article>`;
}

function findAnalysisSession(username, accountWxid = '') {
  const value = String(username || '');
  return state.sessions.find((session) => (!accountWxid || session.accountWxid === accountWxid)
    && [session.sourceUsername, session.conversationUsername, session.username].some((item) => String(item || '') === value));
}

function upsertAnalysisSession(payload) {
  const conversation = payload?.conversation || {};
  const account = payload?.account || {};
  const server = payload?.server || {};
  const username = String(conversation.username || '').trim();
  const displayName = String(conversation.displayName || username || '当前会话').trim();
  const accountWxid = String(account.wxid || '').trim();
  const existing = findAnalysisSession(username, accountWxid);
  const session = existing || { id: `wx:${encodeURIComponent(accountWxid || 'local')}:${encodeURIComponent(username || displayName)}` };
  const createdAt = Date.parse(payload?.createdAt || '') || Date.now();
  const hasSupplement = Object.prototype.hasOwnProperty.call(payload || {}, 'userSupplement');
  const userSupplement = hasSupplement
    ? String(payload.userSupplement ?? '')
    : String(payload?.debug?.userSupplement ?? session.userSupplement ?? '');

  Object.assign(session, {
    sourceUsername: username,
    displayName,
    avatar: conversation.avatar || session.avatar || null,
    accountWxid: String(account.wxid || session.accountWxid || '').trim(),
    accountDisplayName: String(account.displayName || session.accountDisplayName || '').trim(),
    accountAvatar: account.avatar || session.accountAvatar || null,
    conversationType: 'private',
    messageCount: Number(conversation.messageCount) || 0,
    voiceTranscription: Boolean(conversation.voiceTranscription),
    localStats: isPlainObject(payload?.localStats) ? payload.localStats
      : server.sourceVersionId && server.sourceVersionId !== session.sourceVersionId ? null : session.localStats || null,
    userSupplement,
    relationshipTag: '私聊',
    recentEmotion: '正在分析',
    status: '正在分析',
    summary: '正在分析聊天记录，等待 AI 服务返回结果。',
    analysisStatus: 'queued',
    analysisOperationId: String(payload?.operationId || session.analysisOperationId || ''),
    uploadJobId: String(server.jobId || '').trim(),
    serverSessionId: String(server.sessionId || session.serverSessionId || '').trim(),
    sourceVersionId: String(server.sourceVersionId || session.sourceVersionId || '').trim(),
    analysisTaskId: '',
    analysisLastEventId: '',
    analysisSeenEventIds: [],
    analysisSnapshotId: '',
    analysisProgress: 0,
    analysisProgressSource: 'stage',
    analysisProgressExact: false,
    analysisMessage: '分析任务已创建，正在准备调用配置的 AI 服务。',
    updatedAt: createdAt,
    report: {},
  });

  state.sessions = [session, ...state.sessions.filter((item) => item.id !== session.id)];
  state.selectedSessionId = session.id;
  state.investmentEvidenceOpen = false;
  saveUserSessions();
  return session;
}

function setPendingAvatar(source, fallback) {
  const target = $('reportPendingAvatar');
  if (!target) return;
  target.replaceChildren();
  if (typeof source === 'string' && /^(data:image\/|https?:\/\/)/i.test(source)) {
    const image = document.createElement('img');
    image.src = source;
    image.alt = '';
    image.addEventListener('error', () => { target.textContent = fallback; }, { once: true });
    target.appendChild(image);
  } else {
    target.textContent = fallback;
  }
}

function normalizeAnalysisSectionKey(value) {
  const key = String(value || 'live').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return key || 'live';
}

function getStreamSections(session) {
  const sections = session?.report?.streamSections;
  return Array.isArray(sections) ? sections : [];
}

function getStreamingReportBlockText(session, block) {
  const section = getStreamSections(session).find((item) => normalizeAnalysisSectionKey(item?.key) === block.key);
  if (!section) return { complete: false, text: '' };
  const value = getCompletedStreamSectionValue(section);
  if (!value.complete) return { complete: false, text: '' };
  const normalizedValue = ['conversation', 'metrics'].includes(block.key)
    ? mergeLocalStatsIntoAnalysis({ [block.key]: value.value }, session?.localStats)[block.key]
    : value.value;
  return { complete: true, text: formatStreamingReportValue(normalizedValue) };
}

function getStreamingReportSectionLabel(key) {
  const normalized = normalizeAnalysisSectionKey(key);
  return STREAMING_REPORT_BLOCKS.find((block) => block.key === normalized)?.label
    || ANALYSIS_SECTION_LABELS[normalized]
    || '分析内容';
}

function createStreamingReportBlock(block, result) {
  const complete = result?.complete === true;
  const text = String(result?.text || '');
  const card = document.createElement('article');
  card.className = `report-streaming-block${complete ? ' is-ready' : ''}`;
  card.dataset.streamBlock = block.key;

  const heading = document.createElement('div');
  heading.className = 'report-streaming-block-heading';
  const label = document.createElement('strong');
  label.textContent = block.label;
  heading.appendChild(label);
  const stateLabel = document.createElement('span');
  stateLabel.textContent = complete ? '已完成' : '等待内容';
  heading.appendChild(stateLabel);
  card.appendChild(heading);

  if (complete) {
    const content = document.createElement('p');
    content.className = 'report-streaming-block-content';
    content.textContent = text || '本区块没有返回可展示内容';
    card.appendChild(content);
  } else {
    const skeleton = document.createElement('div');
    skeleton.className = 'report-streaming-block-skeleton';
    for (let index = 0; index < 3; index += 1) {
      const line = document.createElement('span');
      line.className = `report-skeleton-line line-${index + 1}`;
      skeleton.appendChild(line);
    }
    card.appendChild(skeleton);
  }
  return card;
}

function renderStreamingReportSkeleton(session) {
  const target = $('reportStreamingSkeleton');
  if (!target) return;
  target.replaceChildren();
  target.classList.remove('hidden', 'is-terminal', 'is-failed', 'is-cancelled');
  const status = String(session?.analysisStatus || '').toLowerCase();
  if (status === 'completed') {
    target.classList.add('hidden');
    return;
  }
  if (status === 'failed' || status === 'cancelled') {
    target.classList.add('is-terminal', status === 'failed' ? 'is-failed' : 'is-cancelled');
    const statusNode = document.createElement('p');
    statusNode.className = 'report-streaming-terminal';
    statusNode.textContent = status === 'failed' ? '分析失败，可点击“重新分析”再次尝试。' : '分析已取消，本轮未完成的内容不会写入报告。';
    target.appendChild(statusNode);
    return;
  }
  STREAMING_REPORT_BLOCKS.forEach((block) => {
    target.appendChild(createStreamingReportBlock(block, getStreamingReportBlockText(session, block)));
  });
}

function ensureStreamSection(session, key, title = '') {
  const sectionKey = normalizeAnalysisSectionKey(key);
  const report = session.report && typeof session.report === 'object' ? session.report : {};
  const sections = Array.isArray(report.streamSections) ? report.streamSections : [];
  let section = sections.find((item) => item?.key === sectionKey);
  if (!section) {
    section = {
      key: sectionKey,
      title: String(title || ANALYSIS_SECTION_LABELS[sectionKey] || sectionKey),
      text: '',
      citations: [],
    };
    sections.push(section);
  } else if (title) {
    section.title = String(title);
  }
  session.report = { ...report, streamSections: sections };
  return section;
}

const STREAMING_REPORT_FIELD_LABELS = {
  headline: '关系概览', overview: '摘要', emotional_tone: '情绪氛围', relationship_status: '关系状态',
  relationship_stage: '关系阶段', relationship_stage_confidence: '这段关系', confidence: '判断',
  confidence_reason: '为什么这么看', phase: '阶段', tone: '氛围',
  key_findings: '主要发现', type: '类型', text: '内容', description: '说明', interpretation: '解读',
  evidence_refs: '证据引用', evidence: '证据', note: '补充说明', my_name: '我的称呼', other_name: '对方称呼',
  participants: '参与者', self: '我方', name: '称呼',
  time_range: '时间范围', start: '开始时间', end: '结束时间', message_stats: '消息统计', total: '总消息数',
  mine: '我的消息数', other: '对方消息数', unknown: '发送者未知', data_quality: '统计范围', limitations: '说明',
  timestamp_coverage_percentage: '有发送时间的消息', text_coverage_percentage: '有文字的消息', sender_identification_percentage: '能分清发言人的消息',
  excluded_message_count: '排除的系统消息数', dimensions: '维度', label: '维度', my_score: '我的分数', other_score: '对方分数',
  my_share: '我的占比', other_share: '对方占比', overall: '整体投入', pk: '整体比较', items: '条目',
  phases: '情绪阶段', emotional_phases: '情绪阶段', title: '标题', date: '日期', time: '时间', event_type: '事件类型',
  main_topics: '主要主题', topic: '主题', count: '次数', percentage: '占比', unresolved_questions: '尚待确认的问题',
  activity: '聊天活跃度', response: '回应节奏', structure: '对话结构', media: '消息类型', language: '表达方式',
  emotion: '情绪与冲突', relationship_signals: '关系信号', value: '数值', unit: '单位', sample_size: '计入的消息数',
  my_message_percentage: '我的消息占比', other_message_percentage: '对方消息占比',
  pattern: '互动模式', trigger: '触发情境', possible_impact: '可能影响', risks: '风险', level: '风险等级',
  safety_items: '安全提示', no_explicit_risk_signal: '未发现明确风险信号', actions: '建议', priority: '优先级',
  rationale: '依据', steps: '行动步骤', my_style: '我的沟通风格', other_style: '对方的沟通风格',
  my_style_tags: '我的沟通特点', other_style_tags: '对方的沟通特点',
  observable_traits: '可观察特点', reflection_points: '复盘要点', strengths: '已有优势', next_steps: '下一步',
  behavior: '做法', alternative_action: '可以试试', summary: '摘要', person: '谁',
  eventType: '事件类型', signals:'相处细节', date_range:'聊天日期', note_for_user:'提醒',
};

function getCompletedStreamSectionValue(section) {
  const text = String(section?.text || '').trim();
  if (!text) return { complete: false, value: null };
  try {
    return { complete: true, value: JSON.parse(text) };
  } catch {
    // Plain text is a supported section payload; JSON-looking fragments remain incomplete.
    if (/^(?:\{|\[|")/.test(text)) return { complete: false, value: null };
    return { complete: true, value: text };
  }
}

const STREAMING_REPORT_TAGS = {
  type: {fact:'事实', pattern:'互动习惯', uncertainty:'待确认'},
  level: {none:'暂时没有需要提醒的事', low:'稍加留意', medium:'注意一下', high:'需要留意', urgent:'优先注意安全'},
  priority: {now:'现在', next:'下一步', later:'以后', first:'优先'},
  person: {me:'你', self:'你', other:'对方', both:'双方'},
};

function formatStreamingReportValue(value, depth = 0, parentKey = '') {
  if (value == null || depth > 5) return '';
  if (parentKey === 'event_type' || parentKey === 'eventType') return reportEvent(value).label;
  if (parentKey === 'confidence' || parentKey.endsWith('_confidence')) return reportConfidence(value);
  if (typeof value === 'string') {
    const text = value.trim();
    if (['confidence_reason','limitations','note','disclaimer','description'].includes(parentKey)) return plainReportNote(text);
    if (parentKey === 'relationship_status') return reportStatusLabel(text);
    if (parentKey === 'relationship_stage') return reportStageLabel(text);
    if (Object.hasOwn(STREAMING_REPORT_TAGS, parentKey) && /^[a-z_-]+$/i.test(text)) {
      const tags = STREAMING_REPORT_TAGS[parentKey];
      const key = text.toLowerCase();
      return Object.hasOwn(tags, key) ? tags[key] : '';
    }
    return text;
  }
  if (typeof value === 'number') return parentKey.endsWith('_percentage') ? reportPercent(value) : String(value);
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (Array.isArray(value)) return value.map((item) => formatStreamingReportValue(item, depth + 1, parentKey)).filter(Boolean).join('\n');
  if (!isPlainObject(value)) return '';
  return Object.entries(value).map(([key, item]) => {
    if (item == null || ['evidence_refs', 'key', 'id'].includes(key)) return '';
    // 进度里只预览已命名的统计项，详细数字留在完成后的对照图中。
    const mapped = Object.hasOwn(STREAMING_REPORT_FIELD_LABELS, key) ? STREAMING_REPORT_FIELD_LABELS[key] : '';
    if (!mapped && ['activity','response','structure','media','language','emotion','signals','data_quality'].includes(parentKey)) return '';
    const label = parentKey === 'participants' && key === 'other' ? '对方' : mapped;
    const content = formatStreamingReportValue(item, depth + 1, key);
    if (!content || !label) return content;
    return label + (isPlainObject(item) || Array.isArray(item) ? '\n' : '：') + content;
  }).filter(Boolean).join('\n');
}

function appendStreamText(session, key, text) {
  const value = String(text || '');
  if (!value) return;
  const section = ensureStreamSection(session, key);
  section.text = `${String(section.text || '')}${value}`;
}

function appendAnalysisDelta(session, key, text, sequence = null) {
  const value = String(text ?? '');
  if (!value) return false;
  const section = ensureStreamSection(session, key);
  const numericSequence = Number(sequence);
  if (!Number.isInteger(numericSequence) || numericSequence < 0) {
    appendStreamText(session, key, value);
    return true;
  }
  const deltaParts = isPlainObject(section.deltaParts) ? section.deltaParts : {};
  const sequenceKey = String(numericSequence);
  if (Object.prototype.hasOwnProperty.call(deltaParts, sequenceKey)) return false;
  deltaParts[sequenceKey] = value;
  section.deltaParts = deltaParts;
  section.text = Object.keys(deltaParts)
    .sort((left, right) => Number(left) - Number(right))
    .map((item) => String(deltaParts[item] || ''))
    .join('');
  return true;
}

function rememberAnalysisEvent(session, eventId) {
  const value = String(eventId || '').trim();
  if (!value) return true;
  const seen = Array.isArray(session.analysisSeenEventIds) ? session.analysisSeenEventIds : [];
  if (seen.includes(value)) return false;
  seen.push(value);
  session.analysisSeenEventIds = seen.slice(-300);
  return true;
}

function appendStreamCitations(session, key, sourceRefs) {
  if (!Array.isArray(sourceRefs) || !sourceRefs.length) return;
  const section = ensureStreamSection(session, key || 'citations');
  const known = new Set(Array.isArray(section.citations) ? section.citations.map(String) : []);
  sourceRefs.forEach((reference) => {
    const value = String(reference || '').trim();
    if (value) known.add(value);
  });
  section.citations = [...known].slice(0, 80);
}

function getResultSectionValue(result, keys) {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(result, key) && result[key] != null) return result[key];
  }
  return null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseAnalysisObject(value) {
  if (isPlainObject(value)) return value;
  if (typeof value !== 'string') return {};
  const text = value.trim();
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function unwrapAnalysisResult(value) {
  let current = parseAnalysisObject(value);
  for (let depth = 0; depth < 4; depth += 1) {
    if (!isPlainObject(current)) return {};
    const nested = [
      current.analysis,
      current.data?.result,
      current.data?.analysis,
      current.result,
      current.data,
    ].find((candidate) => isPlainObject(candidate) || typeof candidate === 'string');
    if (!nested) return current;
    const parsed = parseAnalysisObject(nested);
    if (!isPlainObject(parsed) || parsed === current) return current;
    current = parsed;
  }
  return isPlainObject(current) ? current : {};
}

function isStoredAnalysisResult(value) {
  if (!isPlainObject(value)) return false;
  return [
    'schema_version',
    'conversation',
    'hero_summary',
    'summary',
    'quantitative_metrics',
    'timeline',
    'metrics',
    'relationship_status',
    'relationship_stage',
  ].some((key) => Object.prototype.hasOwnProperty.call(value, key));
}

function getStoredAnalysisResult(report) {
  const source = isPlainObject(report) ? report : {};
  const candidates = [
    source.analysisResult,
    source.result,
    source.analysis,
    source.rawResult,
    source.data?.result,
    source.data?.analysis,
    source.aiAnswer,
    source,
  ];
  for (const candidate of candidates) {
    const parsed = unwrapAnalysisResult(candidate);
    if (isStoredAnalysisResult(parsed)) return parsed;
  }
  return {};
}

const REPORT_MISSING_TEXT = '—';
const REPORT_LIMITED_TEXT = '当前记录未形成稳定结论';

function isReportMissingText(value) {
  const text = String(value || '').trim();
  return !text || text === REPORT_MISSING_TEXT || text === '暂无足够证据'
    || text === '暂无证据' || text === '无证据' || text.includes('暂无足够证据')
    || (text.includes('暂无') && text.includes('证据'));
}

function reportTextOrFallback(value, fallback = REPORT_LIMITED_TEXT) {
  return isReportMissingText(value) ? fallback : String(value).trim();
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function mergeReportLimitations(...values) {
  return [...new Set(values.flatMap((value) => asArray(value).map((item) => String(item || '').trim()).filter(Boolean)))];
}

function getLegacyFindingText(value) {
  if (typeof value === 'string') return value;
  if (!isPlainObject(value)) return '';
  return String(value.text || value.description || value.item || value.summary || '').trim();
}

function normalizeLegacyCommunicationProfile(profile, participants) {
  const source = isPlainObject(profile) ? profile : {};
  const participantSource = isPlainObject(participants) ? participants : {};
  const myStyle = isPlainObject(source.my_style) ? source.my_style : {};
  const otherStyle = isPlainObject(source.other_style) ? source.other_style : {};
  const myParticipant = isPlainObject(participantSource.me) ? participantSource.me : {};
  const otherParticipant = isPlainObject(participantSource.other) ? participantSource.other : {};
  const styleTags = (style, participant) => {
    const dimensions = asArray(style?.dimensions)
      .map((item) => String(item?.label || '').trim())
      .filter(Boolean);
    if (dimensions.length) return dimensions;
    return asArray(participant?.observable_traits)
      .map((item) => String(item?.label || item || '').trim())
      .filter(Boolean);
  };
  const myMbti = isPlainObject(myStyle.possible_mbti) ? myStyle.possible_mbti : {};
  const otherMbti = isPlainObject(otherStyle.possible_mbti) ? otherStyle.possible_mbti : {};
  return {
    ...source,
    my_style_tags: asArray(source.my_style_tags).length ? source.my_style_tags : styleTags(myStyle, myParticipant),
    other_style_tags: asArray(source.other_style_tags).length ? source.other_style_tags : styleTags(otherStyle, otherParticipant),
    possible_mbti: {
      ...(isPlainObject(source.possible_mbti) ? source.possible_mbti : {}),
      my_type: source.possible_mbti?.my_type ?? myMbti.type ?? null,
      other_type: source.possible_mbti?.other_type ?? otherMbti.type ?? null,
      my_confidence: source.possible_mbti?.my_confidence ?? myMbti.confidence ?? null,
      other_confidence: source.possible_mbti?.other_confidence ?? otherMbti.confidence ?? null,
      confidence: source.possible_mbti?.confidence ?? myMbti.confidence ?? otherMbti.confidence ?? null,
      disclaimer: source.possible_mbti?.disclaimer || myMbti.disclaimer || otherMbti.disclaimer || source.note || '仅供娱乐，不是人格诊断。',
    },
  };
}

function normalizeLegacyAnalysisResult(value) {
  const source = unwrapAnalysisResult(value);
  const quantitative = isPlainObject(source.quantitative_metrics) ? source.quantitative_metrics : null;
  if (!quantitative && source.schema_version !== '1.1') {
    const conversation = isPlainObject(source.conversation) ? source.conversation : {};
    const hero = isPlainObject(source.hero_summary) ? source.hero_summary : {};
    const status = hero.relationship_status
      ?? hero.relationshipStatus
      ?? source.summary?.relationship_status
      ?? source.summary?.relationshipStatus
      ?? conversation.relationship_status
      ?? conversation.relationshipStatus
      ?? source.relationship_status
      ?? source.relationshipStatus
      ?? null;
    const stage = conversation.relationship_stage
      ?? conversation.relationshipStage
      ?? source.relationship_stage
      ?? source.relationshipStage
      ?? source.stage
      ?? null;
    return normalizeAnalysisContributionShares({
      ...source,
      conversation: {
        ...conversation,
        ...(stage != null ? { relationship_stage: stage } : {}),
        relationship_stage_confidence: conversation.relationship_stage_confidence
          ?? conversation.relationshipStageConfidence
          ?? source.relationship_stage_confidence
          ?? null,
      },
      hero_summary: {
        ...hero,
        ...(status != null ? { relationship_status: status } : {}),
      },
    });
  }

  const coverage = isPlainObject(quantitative?.coverage) ? quantitative.coverage : {};
  const activity = isPlainObject(quantitative?.activity) ? quantitative.activity : {};
  const responseDynamics = isPlainObject(quantitative?.response_dynamics) ? quantitative.response_dynamics : {};
  const structure = isPlainObject(quantitative?.conversation_structure) ? quantitative.conversation_structure : {};
  const emotion = isPlainObject(quantitative?.emotion_and_conflict) ? quantitative.emotion_and_conflict : {};
  const language = isPlainObject(quantitative?.language_and_media) ? quantitative.language_and_media : {};
  const signals = isPlainObject(quantitative?.relationship_signals) ? quantitative.relationship_signals : {};
  const summary = isPlainObject(source.summary) ? source.summary : {};
  const chatSummary = isPlainObject(source.chat_summary) ? source.chat_summary : {};
  const facts = asArray(source.facts);
  const patterns = asArray(source.interaction_patterns);
  const uncertainties = asArray(source.uncertainties);
  const findings = [
    ...facts.slice(0, 2).map((item) => ({
      type: 'fact',
      text: getLegacyFindingText(item),
      evidence_refs: item?.evidence_refs,
    })),
    ...patterns.slice(0, 1).map((item) => ({
      type: 'pattern',
      text: getLegacyFindingText(item),
      evidence_refs: item?.evidence_refs,
    })),
    ...uncertainties.slice(0, 1).map((item) => ({
      type: 'uncertainty',
      text: getLegacyFindingText(item),
      evidence_refs: item?.evidence_refs,
    })),
  ].filter((item) => item.text);
  if (!findings.length) {
    findings.push(...asArray(summary.key_takeaways).slice(0, 4).map((item) => ({
      type: /无法|不能|不足|不确定|未知/.test(getLegacyFindingText(item)) ? 'uncertainty' : 'fact',
      text: getLegacyFindingText(item),
      evidence_refs: item?.evidence_refs,
    })).filter((item) => item.text));
  }

  const legacyMetrics = isPlainObject(source.metrics) ? source.metrics : {};
  const normalizedMetrics = {
    activity: { ...activity, ...(isPlainObject(legacyMetrics.activity) ? legacyMetrics.activity : {}) },
    response: {
      ...responseDynamics,
      longest_silence_hours: responseDynamics.longest_silence_hours ?? responseDynamics.longest_mutual_silence_hours,
      ...(isPlainObject(legacyMetrics.response) ? legacyMetrics.response : {}),
    },
    structure: { ...structure, ...(isPlainObject(legacyMetrics.structure) ? legacyMetrics.structure : {}) },
    media: { ...language, ...(isPlainObject(legacyMetrics.media) ? legacyMetrics.media : {}) },
    language: { ...language, ...(isPlainObject(legacyMetrics.language) ? legacyMetrics.language : {}) },
    emotion: {
      ...emotion,
      conflict_count: emotion.conflict_count ?? emotion.conflict_episode_count,
      repair_count: emotion.repair_count ?? emotion.repair_episode_count,
      ...(isPlainObject(legacyMetrics.emotion) ? legacyMetrics.emotion : {}),
    },
    signals: {
      ...signals,
      my_affection_count: signals.my_affection_count ?? signals.my_affection_expression_count,
      other_affection_count: signals.other_affection_count ?? signals.other_affection_expression_count,
      ...(isPlainObject(legacyMetrics.signals) ? legacyMetrics.signals : {}),
    },
  };

  const legacyRisks = isPlainObject(source.risks) ? source.risks : {};
  const safetyFlags = asArray(source.safety_flags).filter((flag) => {
    const level = String(flag?.severity || flag?.type || '').trim().toLowerCase();
    return level && !['none', 'clear'].includes(level);
  });
  const legacyActions = asArray(source.actions).length
    ? source.actions
    : [
      ...asArray(source.advice).map((item) => ({
        key: item?.key || item?.priority || 'current_advice',
        title: item?.title || ({ now: '当前建议', next: '下一步建议', later: '后续观察' }[item?.priority] || '后续建议'),
        text: item?.text || item?.reason,
        evidence_refs: item?.evidence_refs,
      })),
      ...asArray(source.recommended_followups).map((item) => ({
        key: item?.key,
        title: item?.label || '后续建议',
        text: item?.reason,
      })),
    ];
  const normalizedConversation = {
    ...(isPlainObject(source.conversation) ? source.conversation : {}),
    relationship_stage: source.conversation?.relationship_stage
      ?? source.conversation?.relationshipStage
      ?? source.relationship_stage
      ?? source.relationshipStage
      ?? source.stage
      ?? null,
    relationship_stage_confidence: source.conversation?.relationship_stage_confidence
      ?? source.conversation?.relationshipStageConfidence
      ?? summary.confidence
      ?? null,
    data_quality: {
      ...coverage,
      ...(isPlainObject(source.conversation?.data_quality) ? source.conversation.data_quality : {}),
      limitations: mergeReportLimitations(coverage.limitations, summary.limitations, source.conversation?.data_quality?.limitations),
    },
  };
  const normalizedTopicSummary = {
    ...(isPlainObject(chatSummary) ? chatSummary : {}),
    ...(isPlainObject(source.topic_summary) ? source.topic_summary : {}),
    main_topics: source.topic_summary?.main_topics ?? chatSummary.main_topics ?? null,
    emotional_phases: source.topic_summary?.emotional_phases ?? chatSummary.emotional_phases ?? null,
    unresolved_questions: source.topic_summary?.unresolved_questions ?? chatSummary.unresolved_questions ?? null,
  };
  const normalizedRisks = {
    ...(Object.keys(legacyRisks).length ? legacyRisks : {}),
    level: legacyRisks.level ?? source.risk_level ?? 'none',
    items: Array.isArray(legacyRisks.items) ? legacyRisks.items : [],
    safety_flags: [
      ...asArray(legacyRisks.safety_flags),
      ...safetyFlags,
    ].filter((item, index, values) => values.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(item)) === index),
  };
  const normalizedCommunication = normalizeLegacyCommunicationProfile(source.communication_profile, source.participant_profiles);
  const normalizedSummary = typeof source.summary === 'string' ? source.summary : String(summary.overview || '').trim();
  const normalizedContribution = applyContributionScoreShares(
    isPlainObject(source.contribution_analysis)
      ? source.contribution_analysis
      : isPlainObject(source.contribution)
        ? source.contribution
        : {},
  );
  const normalizedTimeline = Array.isArray(source.timeline)
    ? source.timeline
    : asArray(chatSummary.key_events).map((item) => ({ title: getLegacyFindingText(item), description: getLegacyFindingText(item) }));
  const normalizedGrowthReview = isPlainObject(source.growth_review)
    ? source.growth_review
    : {
      strengths: source.strengths,
      reflection_points: source.reflection_points,
      next_steps: source.recommended_followups,
    };
  const normalizedHeroSummary = isPlainObject(source.hero_summary)
    ? {
      ...source.hero_summary,
      headline: source.hero_summary.headline ?? summary.headline ?? null,
      overview: source.hero_summary.overview ?? summary.overview ?? null,
      relationship_status: source.hero_summary.relationship_status
        ?? source.hero_summary.relationshipStatus
        ?? summary.relationship_status
        ?? summary.relationshipStatus
        ?? source.conversation?.relationship_status
        ?? source.conversation?.relationshipStatus
        ?? source.relationship_status
        ?? source.relationshipStatus
        ?? null,
      emotional_tone: source.hero_summary.emotional_tone ?? summary.emotional_tone ?? chatSummary.overall_tone ?? null,
      key_findings: Array.isArray(source.hero_summary.key_findings) && source.hero_summary.key_findings.length
        ? source.hero_summary.key_findings
        : findings,
      confidence: source.hero_summary.confidence ?? summary.confidence ?? null,
    }
    : {
      headline: summary.headline,
      overview: summary.overview,
      relationship_status: summary.relationship_status
        ?? summary.relationshipStatus
        ?? source.conversation?.relationship_status
        ?? source.conversation?.relationshipStatus
        ?? source.relationship_status
        ?? source.relationshipStatus
        ?? null,
      emotional_tone: summary.emotional_tone || chatSummary.overall_tone,
      key_findings: findings,
      confidence: summary.confidence,
    };

  return normalizeAnalysisContributionShares({
    ...source,
    summary: normalizedSummary,
    conversation: normalizedConversation,
    hero_summary: normalizedHeroSummary,
    timeline: normalizedTimeline,
    metrics: normalizedMetrics,
    topic_summary: normalizedTopicSummary,
    contribution_analysis: normalizedContribution,
    risks: normalizedRisks,
    actions: legacyActions,
    communication_profile: normalizedCommunication,
    growth_review: normalizedGrowthReview,
  });
}

function hydrateHistoricalSession(session) {
  if (!session || typeof session !== 'object') return false;
  const report = isPlainObject(session.report) ? session.report : {};
  const rawResult = getStoredAnalysisResult(report);
  if (!isStoredAnalysisResult(rawResult)) return false;

  const analysis = mergeLocalStatsIntoAnalysis(
    normalizeLegacyAnalysisResult(rawResult),
    session.localStats,
  );
  let changed = false;
  if (!isStoredAnalysisResult(report.analysisResult)) {
    session.report = { ...report, analysisResult: analysis };
    changed = true;
  }
  if (session.analysisStatus !== 'completed') {
    session.analysisStatus = 'completed';
    session.status = '已完成';
    session.analysisProgress = 100;
    session.analysisProgressSource = 'server';
    session.analysisProgressExact = true;
    changed = true;
  }
  const hero = isPlainObject(analysis.hero_summary) ? analysis.hero_summary : {};
  if (hero.overview && session.summary !== hero.overview) {
    session.summary = hero.overview;
    changed = true;
  }
  if (hero.emotional_tone && session.recentEmotion !== hero.emotional_tone) {
    session.recentEmotion = hero.emotional_tone;
    changed = true;
  }
  return changed;
}

function finiteReportNumber(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function validSharePair(myValue, otherValue) {
  const mine = finiteReportNumber(myValue);
  const other = finiteReportNumber(otherValue);
  return mine != null && other != null && mine >= 0 && mine <= 100 && other >= 0 && other <= 100 && Math.abs(mine + other - 100) < 0.001
    ? { mine, other }
    : null;
}

function scoreSharePair(myScore, otherScore) {
  const mine = finiteReportNumber(myScore);
  const other = finiteReportNumber(otherScore);
  if (mine == null || other == null || mine < 0 || mine > 100 || other < 0 || other > 100 || mine + other <= 0) return null;
  const myShare = Math.round((mine / (mine + other)) * 100);
  return { mine: myShare, other: 100 - myShare };
}

function contributionSharePair(value) {
  if (!isPlainObject(value)) return null;
  return validSharePair(value.my_percentage ?? value.my_share, value.other_percentage ?? value.other_share)
    || scoreSharePair(value.my_score, value.other_score);
}

function applyContributionScoreShares(contribution) {
  if (!isPlainObject(contribution)) return contribution;
  const next = { ...contribution };
  const pk = isPlainObject(next.pk) ? { ...next.pk } : null;
  const pkShares = pk ? contributionSharePair(pk) : null;
  if (pk) {
    pk.my_percentage = pkShares?.mine ?? null;
    pk.other_percentage = pkShares?.other ?? null;
    pk.total_percentage = pkShares ? 100 : null;
  }
  if (pk) next.pk = pk;
  if (Array.isArray(next.dimensions)) {
    next.dimensions = next.dimensions.map((dimension) => {
      if (!isPlainObject(dimension)) return dimension;
      const item = { ...dimension };
      const shares = contributionSharePair(item);
      item.my_share = shares?.mine ?? null;
      item.other_share = shares?.other ?? null;
      return item;
    });
  }
  if (isPlainObject(next.overall)) {
    const overall = { ...next.overall };
    const shares = contributionSharePair(overall);
    overall.my_share = shares?.mine ?? null;
    overall.other_share = shares?.other ?? null;
    next.overall = overall;
  }
  return next;
}

function normalizeAnalysisContributionShares(analysis) {
  if (!isPlainObject(analysis)) return analysis;
  const next = { ...analysis };
  if (isPlainObject(next.contribution_analysis)) {
    next.contribution_analysis = applyContributionScoreShares(next.contribution_analysis);
  }
  if (isPlainObject(next.contribution)) {
    next.contribution = applyContributionScoreShares(next.contribution);
  }
  return next;
}

function mergeLocalStatsIntoAnalysis(analysis, localStats) {
  const base = isPlainObject(analysis) ? analysis : {};
  if (!isPlainObject(localStats)) return normalizeAnalysisContributionShares(base);
  const localConversation = isPlainObject(localStats.conversation) ? localStats.conversation : {};
  const localMetrics = isPlainObject(localStats.metrics) ? localStats.metrics : {};
  const localDateRange = isPlainObject(localConversation.data_quality?.date_range)
    ? localConversation.data_quality.date_range
    : null;
  const mergeDefined = (currentValue, localValue) => {
    const current = isPlainObject(currentValue) ? currentValue : {};
    const local = isPlainObject(localValue) ? localValue : {};
    const next = { ...current };
    Object.entries(local).forEach(([key, value]) => {
      if (value != null || !Object.prototype.hasOwnProperty.call(next, key)) next[key] = value;
    });
    return next;
  };
  const mergeLocalAuthoritative = (currentValue, localValue) => {
    const current = isPlainObject(currentValue) ? currentValue : {};
    const local = isPlainObject(localValue) ? localValue : {};
    const next = { ...current };
    Object.entries(local).forEach(([key, value]) => {
      if (value != null || !Object.prototype.hasOwnProperty.call(current, key)) next[key] = value;
    });
    return next;
  };
  const nextConversation = isPlainObject(base.conversation) || Object.keys(localConversation).length
    ? {
      ...mergeDefined(base.conversation, localConversation),
      time_range: localDateRange || (isPlainObject(base.conversation?.time_range)
        ? base.conversation.time_range
        : null),
      message_stats: mergeLocalAuthoritative(base.conversation?.message_stats, localConversation.message_stats),
      data_quality: mergeLocalAuthoritative(base.conversation?.data_quality, localConversation.data_quality),
    }
    : base.conversation;
  const metricNames = ['activity', 'response', 'structure', 'media', 'language', 'emotion', 'signals'];
  const nextMetrics = { ...(isPlainObject(base.metrics) ? base.metrics : {}) };
  metricNames.forEach((name) => {
    if (isPlainObject(localMetrics[name])) {
      const currentMetric = isPlainObject(base.metrics?.[name]) ? base.metrics[name] : {};
      nextMetrics[name] = ['activity', 'response'].includes(name)
        ? mergeLocalAuthoritative(currentMetric, localMetrics[name])
        : mergeDefined(currentMetric, localMetrics[name]);
      if (Array.isArray(currentMetric.limitations) && Array.isArray(localMetrics[name].limitations)) {
        nextMetrics[name].limitations = [...new Set([...currentMetric.limitations, ...localMetrics[name].limitations])];
      }
    } else if (localMetrics[name] === null && !Object.prototype.hasOwnProperty.call(nextMetrics, name)) {
      nextMetrics[name] = null;
    }
  });
  return normalizeAnalysisContributionShares({
    ...base,
    ...(nextConversation ? { conversation: nextConversation } : {}),
    ...(Object.keys(nextMetrics).length ? { metrics: nextMetrics } : {}),
  });
}

function formatResultSectionValue(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) {
    return value.map((item) => formatResultSectionValue(item)).filter(Boolean).join('\n');
  }
  if (typeof value === 'object') {
    const preferred = ['text', 'content', 'summary', 'message', 'description', 'detail', 'value'];
    for (const key of preferred) {
      if (value[key] != null) return formatResultSectionValue(value[key]);
    }
    try {
      return JSON.stringify(value);
    } catch {
      return '';
    }
  }
  return '';
}

function addStructuredResultSections(session, result) {
  if (!result || typeof result !== 'object') return;
  const fields = [
    ['summary', ['summary']],
    ['facts', ['facts']],
    ['user_feelings', ['user_feelings', 'userFeelings', 'feelings', 'emotions']],
    ['inferences', ['inferences', 'reasonable_inferences', 'reasonableInferences']],
    ['unknowns', ['unknowns', 'uncertainties']],
    ['risks', ['risks', 'risk_warnings', 'riskWarnings']],
    ['advice', ['advice', 'suggestions']],
    ['reply_draft', ['reply_draft', 'replyDraft']],
  ];
  fields.forEach(([sectionKey, keys]) => {
    const text = formatResultSectionValue(getResultSectionValue(result, keys));
    if (!text) return;
    const section = ensureStreamSection(session, sectionKey);
    if (!String(section.text || '').trim()) section.text = text;
  });
  const citations = getResultSectionValue(result, ['evidence_refs', 'source_refs', 'citations']);
  if (Array.isArray(citations)) appendStreamCitations(session, 'citations', citations);
}

function buildStreamAnswer(session) {
  return getStreamSections(session)
    .map((section) => {
      const title = String(section?.title || ANALYSIS_SECTION_LABELS[section?.key] || '').trim();
      const text = String(section?.text || '').trim();
      if (!text) return '';
      return title ? `${title}\n${text}` : text;
    })
    .filter(Boolean)
    .join('\n\n');
}

function renderStreamSections(target, session) {
  if (!target) return;
  target.replaceChildren();
  const sections = getStreamSections(session);
  for (const section of sections) {
    const v2Block = STREAMING_REPORT_BLOCKS.find((item) => item.key === normalizeAnalysisSectionKey(section?.key));
    const result = v2Block
      ? getStreamingReportBlockText(session, v2Block)
      : { complete: Boolean(String(section?.text || '')), text: String(section?.text || '') };
    const text = result.text;
    const citations = Array.isArray(section?.citations) ? section.citations : [];
    if (!result.complete && !citations.length) continue;
    const block = document.createElement('section');
    block.className = 'report-stream-section';
    const title = document.createElement('h4');
    title.textContent = v2Block
      ? v2Block.label
      : String(section?.title || ANALYSIS_SECTION_LABELS[section?.key] || '分析内容');
    block.appendChild(title);
    if (result.complete) {
      const content = document.createElement('p');
      content.textContent = text || '本区块没有返回可展示内容';
      block.appendChild(content);
    }
    if (citations.length) {
      const refs = document.createElement('small');
      refs.className = 'report-stream-citations';
      refs.textContent = `相关原话：${citations.join('、')}`;
      block.appendChild(refs);
    }
    target.appendChild(block);
  }
}

function getStreamTextLength(session) {
  return getStreamSections(session).reduce((total, section) => total + String(section?.text || '').length, 0);
}

function isActiveAnalysisStatus(status) {
  return ACTIVE_ANALYSIS_STATUSES.has(String(status || '').toLowerCase());
}

function isAnalysisCancellationPending(status) {
  return ['cancelling', 'canceling', 'cancel_requested', 'cancel-requested'].includes(String(status || '').toLowerCase());
}

function isPendingAnalysisActive(status) {
  const normalized = String(status || '').toLowerCase();
  return isActiveAnalysisStatus(normalized) || normalized === 'uploading' || normalized === 'preparing';
}

function clampAnalysisProgress(value) {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function parseAnalysisProgressNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value ?? '').trim();
  if (!text) return null;
  const parsed = Number(text.replace(/%$/, '').trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeAnalysisProgressNumber(value, fraction = false) {
  const parsed = parseAnalysisProgressNumber(value);
  if (parsed == null || parsed < 0) return null;
  if (fraction || (parsed > 0 && parsed < 1 && String(value).includes('.'))) return parsed * 100;
  return parsed;
}

function getAnalysisEventProgress(data) {
  const input = isPlainObject(data) ? data : {};
  const nestedProgress = isPlainObject(input.progress) ? input.progress : {};
  const source = { ...input, ...nestedProgress };
  const explicitKeys = [
    'progress',
    'percentage',
    'percent',
    'progress_percentage',
    'progressPercentage',
    'progress_percent',
    'progressPercent',
    'completion_percentage',
    'completionPercentage',
    'completion_percent',
    'completionPercent',
    'value',
  ];
  for (const key of explicitKeys) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const value = normalizeAnalysisProgressNumber(source[key]);
    if (value != null) return clampAnalysisProgress(value);
  }

  const fractionKeys = ['progress_fraction', 'progressFraction', 'completion_fraction', 'completionFraction'];
  for (const key of fractionKeys) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const value = normalizeAnalysisProgressNumber(source[key], true);
    if (value != null) return clampAnalysisProgress(value);
  }

  const currentKeys = ['current', 'completed', 'processed', 'current_units', 'currentUnits', 'completed_units', 'completedUnits'];
  const totalKeys = ['total', 'total_units', 'totalUnits', 'total_sections', 'totalSections', 'section_total', 'sectionTotal'];
  const currentKey = currentKeys.find((key) => Object.prototype.hasOwnProperty.call(source, key));
  const totalKey = totalKeys.find((key) => Object.prototype.hasOwnProperty.call(source, key));
  const current = currentKey ? parseAnalysisProgressNumber(source[currentKey]) : null;
  const total = totalKey ? parseAnalysisProgressNumber(source[totalKey]) : null;
  if (current != null && total != null && total > 0) return clampAnalysisProgress((current / total) * 100);
  return null;
}

function updateAnalysisProgress(session, value, { source = 'stage', exact = false } = {}) {
  const next = clampAnalysisProgress(value);
  const current = clampAnalysisProgress(session?.analysisProgress);
  session.analysisProgress = Math.max(current, next);
  if (exact) session.analysisProgressExact = true;
  if (source && (exact || !session.analysisProgressExact)) session.analysisProgressSource = source;
  return session.analysisProgress;
}

function getStreamSectionProgress(session, sectionKey) {
  const normalizedKey = normalizeAnalysisSectionKey(sectionKey);
  const knownIndex = ANALYSIS_STREAM_SECTION_ORDER.indexOf(normalizedKey);
  const returnedKeys = getStreamSections(session).map((section) => normalizeAnalysisSectionKey(section?.key));
  const returnedCount = new Set(returnedKeys.filter(Boolean)).size;
  const position = knownIndex >= 0 ? knownIndex + 1 : returnedCount;
  const completedSections = Math.max(1, position, returnedCount);
  return 84 + Math.min(12, (completedSections / ANALYSIS_STREAM_SECTION_ORDER.length) * 12);
}

function renderPendingProgressValue(session, progress = session?.analysisProgress) {
  const value = clampAnalysisProgress(progress);
  const displayValue = Math.round(value);
  const bar = $('reportPendingProgressBar');
  if (bar) {
    bar.style.width = `${Math.max(8, value)}%`;
    bar.setAttribute('aria-valuenow', String(displayValue));
  }
  const label = $('reportPendingProgress');
  if (label) {
    const progressLabel = session?.analysisProgressExact
      ? `实时进度 ${displayValue}%`
      : session?.analysisProgressSource === 'section'
        ? `已返回分段 ${displayValue}%`
        : `处理中约 ${displayValue}%`;
    label.textContent = displayValue > 0
      ? isPendingAnalysisActive(session?.analysisStatus) ? progressLabel : `已完成 ${displayValue}%`
      : '等待分析进度';
  }
}

function renderPendingReport(session) {
  const pending = $('reportPending');
  const status = session.analysisStatus || 'queued';
  const failed = status === 'failed';
  const cancelled = status === 'cancelled';
  const cancelling = isAnalysisCancellationPending(status);
  const active = isPendingAnalysisActive(status) && !cancelling;
  const typeName = session.conversationType === 'group' ? '群聊' : '私聊';
  const fallback = String(session.displayName || '会').slice(0, 1);
  const reconnecting=status==='reconnecting';
  const terminal=failed || cancelled;
  pending.classList.toggle('is-failed',failed);
  pending.classList.toggle('is-terminal',terminal);
  pending.classList.toggle('is-reconnecting',reconnecting);
  $('reportStatusIcon')?.setAttribute('href',failed?'#report-alert':reconnecting?'#ico-history':cancelled?'#ico-clock':'#ico-wave');
  pending.classList.toggle('is-active', active);
  $('reportPendingName').textContent = session.remarkName || session.displayName || '当前会话';
  $('reportPendingMeta').textContent = `${typeName} · ${Number(session.messageCount || 0).toLocaleString('zh-CN')} 条消息${session.voiceTranscription ? ' · 已包含语音转文字' : ''}`;
  renderPendingProgressValueV2(session);
  if (cancelling) {
    $('reportPendingStatus').textContent = '正在取消分析';
    $('reportPendingStatusDetail').textContent = '正在停止请求，请稍候';
    $('reportPendingProgress').textContent = '正在取消分析';
  }
  const preview=$('reportStreamingSections');
  renderStreamSections(preview,session);
  const hasPreview=preview.children.length>0;
  preview.classList.toggle('hidden',!hasPreview);
  $('reportPendingJob').textContent='';
  $('reportPendingMessage').textContent=session.analysisMessage || '';
  $('reportPendingMessage').classList.toggle('hidden',!(reconnecting || failed));
  if (terminal || reconnecting) {
    $('reportPendingStatusDetail').textContent=reconnecting?session.retryDetail || '等待重试':
      getSessionSourceReference(session)?'聊天记录已保留':'';
    $('reportPendingProgress').textContent=hasPreview?'上次生成的片段 · 尚未形成完整报告':'';
  }
  $('reportCheckSettings')?.classList.toggle('hidden',!failed || !['AI_NOT_CONFIGURED','AI_CONFIG_INVALID',
    'AI_HTTP_401','AI_HTTP_403','AI_HTTP_404','AI_CONTEXT_LIMIT','AI_BILLING','AI_SETTINGS_CHANGED'].includes(session.analysisError?.code));
  $('reportRetryButton').classList.toggle('hidden',!terminal);
  $('reportCancelButton').classList.toggle('hidden',!(active && session.analysisTaskId));
  const skeleton=$('reportStreamingSkeleton');
  if (terminal || hasPreview || reconnecting) {
    skeleton.replaceChildren();
    skeleton.classList.add('hidden');
  } else renderStreamingReportSkeleton(session);
  setPendingAvatar(session.avatar, fallback);
}

function renderPendingProgressValueV2(session, progress = session?.analysisProgress) {
  const value = clampAnalysisProgress(progress);
  const displayValue = Math.round(value);
  const exact = session?.analysisProgressExact === true;
  const active = isPendingAnalysisActive(session?.analysisStatus);
  const receivedChars = getStreamTextLength(session);
  const status = String(session?.analysisStatus || '').toLowerCase();
  const terminalLabels = {
    failed: '已停止，未生成完整报告',
    cancelled: '已取消，未生成完整报告',
    completed: '分析已完成',
  };
  const terminalProgressLabel = terminalLabels[status] || '';
  const receivedLabel = `已接收 ${receivedChars.toLocaleString('zh-CN')} 字`;
  const bar = $('reportPendingProgressBar');
  if (bar) {
    bar.classList.toggle('is-indeterminate', active && !exact);
    bar.style.width = exact ? `${Math.max(8, value)}%` : active ? '100%' : `${Math.max(8, value)}%`;
    if (exact) bar.setAttribute('aria-valuenow', String(displayValue));
    else bar.removeAttribute('aria-valuenow');
    bar.setAttribute('aria-valuetext', terminalProgressLabel || (exact
      ? `AI 服务返回进度 ${displayValue}%`
      : receivedChars > 0 ? `已接收 ${receivedChars} 字，等待模型继续回复` : '等待 AI 服务返回当前阶段'));
  }
  const label = $('reportPendingProgress');
  if (label) {
    label.textContent = terminalProgressLabel || (exact
      ? active ? `AI 服务实时进度 ${displayValue}%` : `已完成 ${displayValue}%`
      : receivedChars > 0 ? `已接收 ${receivedChars} 字，等待模型继续回复`
        : active ? '等待 AI 服务返回当前阶段' : '等待分析进度');
  }
  const details = ANALYSIS_STAGE_DETAILS[status] || ANALYSIS_STAGE_DETAILS.streaming;
  const statusLabel = status === 'failed' ? '分析失败' : status === 'cancelled' ? '分析已取消' : details.label;
  let statusDetail = '等待 AI 服务返回当前阶段';
  if (status === 'failed' || status === 'cancelled') statusDetail = '可以重新发起一次分析';
  else if (status === 'completed') statusDetail = '完整报告已生成';
  else if (status==='repairing') statusDetail='已保留生成好的部分';
  else if (status==='personality') statusDetail='报告正文已生成，正在核对双方原话';
  else if (exact && active) statusDetail = '已完成 '+displayValue+'%';
  else if (receivedChars > 0) statusDetail = receivedLabel;
  else if (['queued', 'preparing', 'submitting'].includes(status)) statusDetail = '等待 AI 服务进入下一阶段';
  const statusNode = $('reportPendingStatus');
  const detailNode = $('reportPendingStatusDetail');
  if (statusNode) statusNode.textContent = statusLabel;
  if (detailNode) detailNode.textContent = statusDetail;
}

function finishAnalysisAsFailed(session, code, message) {
  session.analysisStatus = 'failed';
  session.status = '分析失败';
  session.analysisProgress = 0;
  session.analysisProgressSource = 'stage';
  session.analysisProgressExact = false;
  session.analysisError = { code, message };
  session.analysisMessage = message;
  session.summary = message;
  session.updatedAt = Date.now();
  saveUserSessions();
  renderCurrentView();
}

function getAiErrorMessage(error) {
  if (error?.code === 'ANALYSIS_TASK_INVALID') return '分析任务信息无效，请重新分析';
  return error?.message || 'AI 分析暂时失败，请稍后重试';
}

function isAiConfigurationError(error) {
  return ['AI_NOT_CONFIGURED', 'AI_CONFIG_INVALID', 'AI_HTTP_401', 'AI_HTTP_403'].includes(error?.code);
}

function showAiSettings() { setView('settings'); }

function getSessionSourceReference(session) {
  const sessionId = String(session?.serverSessionId || '').trim();
  const sourceVersionId = String(session?.sourceVersionId || '').trim();
  const accountWxid = String(session?.accountWxid || '').trim();
  const otherWxid = String(session?.sourceUsername || '').trim();
  return sessionId && sourceVersionId && accountWxid && otherWxid
    ? { sessionId, sourceVersionId, accountWxid, otherWxid }
    : null;
}

function createAnalysisOperationId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `analysis-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function handleAnalysisProgress(payload) {
  if (!payload || typeof payload !== 'object') return;
  const operationId = String(payload.operationId || '').trim();
  if (!operationId) return;
  const session = state.sessions.find((item) => item.analysisOperationId === operationId);
  if (!session || session.analysisStatus === 'completed') return;

  const phase = String(payload.phase || 'preparing');
  const progressCode = String(payload.code || '').trim();
  const serverProgress = clampAnalysisProgress(payload.progress);
  updateAnalysisProgress(session, serverProgress, { source: 'transport' });
  session.analysisMessage = phase === 'failed'
    ? getAiErrorMessage({ code: progressCode, message: payload.message })
    : String(payload.message || session.analysisMessage || '');
  if (phase === 'uploading') session.analysisStatus = 'uploading';
  else if (ACTIVE_ANALYSIS_STATUSES.has(phase)) session.analysisStatus = phase;
  else if (phase === 'failed') {
    session.analysisStatus = 'failed';
    session.status = '分析失败';
    session.analysisError = { code: progressCode || 'ANALYSIS_REQUEST_FAILED', message: session.analysisMessage };
  } else if (phase === 'preparing') session.analysisStatus = 'preparing';
  session.updatedAt = Date.now();
  saveUserSessions();
  if (state.view === 'report' && state.selectedSessionId === session.id) renderCurrentView();
}

function findSessionForTaskEvent(payload) {
  const taskId = String(payload?.taskId || '').trim();
  const operationId = String(payload?.operationId || '').trim();
  return state.sessions.find((session) => taskId && String(session.analysisTaskId || '') === taskId)
    || state.sessions.find((session) => operationId && String(session.analysisOperationId || '') === operationId)
    || null;
}

function completeAnalysisTask(session, data = {}) {
  let report = session.report && typeof session.report === 'object' ? session.report : {};
  const rawResult = data.result
    ?? data.analysis
    ?? data.data?.result
    ?? data.data?.analysis
    ?? data.answer
    ?? data;
  const result = mergeLocalStatsIntoAnalysis(normalizeLegacyAnalysisResult(rawResult), session.localStats);
  addStructuredResultSections(session, result);
  report = session.report && typeof session.report === 'object' ? session.report : report;
  const answer = String(data.answer || buildStreamAnswer(session) || report.aiAnswer || '').trim();
  session.report = {
    ...report,
    aiAnswer: answer,
    requestPreview: false,
    analysisResult: result,
    analysisSnapshotId: String(data.analysis_snapshot_id || data.analysisSnapshotId || session.analysisSnapshotId || '').trim(),
    ...(typeof result.summary === 'string' ? { summary: result.summary } : {}),
  };
  session.analysisSnapshotId = String(data.analysis_snapshot_id || data.analysisSnapshotId || session.analysisSnapshotId || '').trim();
  session.analysisStatus = 'completed';
  session.status = '已完成';
  session.analysisProgress = 100;
  session.analysisProgressSource = 'server';
  session.analysisProgressExact = true;
  session.recentEmotion = '分析完成';
  session.summary = report.summary || result.hero_summary?.overview || result.summary || '分析已完成，可以查看这段关系的情感报告。';
  session.analysisMessage = '分析已完成。';
  session.analysisError = null;
  session.updatedAt = Date.now();
}

function clearCompletedAnalysisSourceCache(session) {
  if (session?.analysisStatus !== 'completed') return;
  const reference = getSessionSourceReference(session);
  const result = session.report?.analysisResult;
  const hasSavedResult = Boolean(
    session.analysisSnapshotId
    || session.report?.aiAnswer
    || (isPlainObject(result) && Object.keys(result).length),
  );
  if (!reference || !hasSavedResult) return;
  const clearPromise = window.xuanwoApp?.clearAnalysisSourceCache?.({
    sessionId: reference.sessionId,
    sourceVersionId: reference.sourceVersionId,
  });
  if (clearPromise && typeof clearPromise.catch === 'function') void clearPromise.catch(() => {});
}

function cancelAnalysisTask(session, message = '分析已取消') {
  session.analysisStatus = 'cancelled';
  session.status = '分析已取消';
  session.analysisMessage = message;
  session.analysisError = null;
  session.summary = message;
  session.updatedAt = Date.now();
}

function handleAnalysisTaskEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  const session = findSessionForTaskEvent(payload);
  if (!session) return;
  const event = String(payload.event || 'message').trim().toLowerCase();
  const eventId = String(payload.eventId || '').trim();
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  if (!rememberAnalysisEvent(session, eventId)) return;
  if (eventId) session.analysisLastEventId = eventId;
  if (session.analysisStatus==='cancelled' || session.analysisStatus==='completed') return;
  if (isAnalysisCancellationPending(session.analysisStatus) && !['cancelled','canceled','error'].includes(event)) return;
  if (event === 'cancelled' || event === 'canceled') session.report = {};

  if (event === 'progress') {
    const stage = String(data.stage || data.status || 'streaming').trim().toLowerCase();
    if (data.resetPreview===true) {
      session.report={};
      session.analysisProgress=0;
      session.analysisProgressExact=false;
    }
    session.retryDetail=stage==='reconnecting'?'第 '+data.retry+' / '+data.limit+' 次重试':'';
    const details = ANALYSIS_STAGE_DETAILS[stage] || ANALYSIS_STAGE_DETAILS.streaming;
    const eventProgress = getAnalysisEventProgress(data);
    if (isAnalysisCancellationPending(stage)) {
      session.analysisStatus = 'cancelling';
      session.status = '正在取消分析';
      session.analysisMessage = String(data.message || 'AI 服务正在确认取消请求');
      session.updatedAt = Date.now();
      saveUserSessions();
      if (state.view === 'report' && state.selectedSessionId === session.id) renderCurrentView();
      return;
    }
    session.analysisStatus = ACTIVE_ANALYSIS_STATUSES.has(stage) ? stage : 'streaming';
    session.status = stage==='reconnecting'?'正在重新连接':'正在分析';
    updateAnalysisProgress(session, eventProgress ?? details.progress, {
      source: eventProgress != null ? 'server' : 'stage',
      exact: eventProgress != null,
    });
    session.analysisMessage = String(data.message || details.label);
  } else if (event === 'section_start') {
    const section = data.section || data.key || data.id || 'live';
    ensureStreamSection(session, section, data.title || getStreamingReportSectionLabel(section));
    session.analysisStatus = 'streaming';
    session.status = '正在分析';
    const eventProgress = getAnalysisEventProgress(data);
    if (eventProgress != null) updateAnalysisProgress(session, eventProgress, { source: 'server', exact: true });
    session.analysisMessage = String(data.message || '正在生成分析报告');
  } else if (event === 'delta') {
    appendAnalysisDelta(session, 'live', data.text ?? data.delta, data.sequence ?? data.index);
    session.analysisStatus = 'streaming';
    session.status = '正在分析';
    const eventProgress = getAnalysisEventProgress(data);
    if (eventProgress != null) updateAnalysisProgress(session, eventProgress, { source: 'server', exact: true });
    session.analysisMessage = '正在生成分析报告';
  } else if (event === 'section_delta') {
    const section = data.section || data.key || 'live';
    appendAnalysisDelta(session, section, data.text ?? data.delta, data.sequence ?? data.index);
    session.analysisStatus = 'streaming';
    session.status = '正在分析';
    const eventProgress = getAnalysisEventProgress(data);
    if (eventProgress != null) updateAnalysisProgress(session, eventProgress, { source: 'server', exact: true });
    session.analysisMessage = '正在生成分析报告';
  } else if (event === 'citation') {
    appendStreamCitations(session, data.section || data.key || 'citations', data.source_refs || data.sourceRefs || data.citations || []);
  } else if (event === 'completed') {
    completeAnalysisTask(session, data);
    showToast('分析完成，关系报告已生成');
  } else if (event === 'cancelled' || event === 'canceled') {
    cancelAnalysisTask(session, String(data.message || '分析已取消'));
  } else if (event === 'error') {
    const nested = data.error && typeof data.error === 'object' ? data.error : {};
    finishAnalysisAsFailed(
      session,
      String(nested.code || data.code || 'ANALYSIS_FAILED'),
      getAiErrorMessage({ code: nested.code || data.code, message: nested.message || data.message }),
    );
    return;
  } else {
    return;
  }

  session.updatedAt = Date.now();
  saveUserSessions();
  if (event === 'completed') clearCompletedAnalysisSourceCache(session);
  if (state.view === 'report' && state.selectedSessionId === session.id) renderCurrentView();
}

async function runSessionAnalysis(session, payload) {
  const requestId = ++state.aiRequestSequence;
  const userEmail = state.user?.email || '';
  const operationId = createAnalysisOperationId();
  const sourceReference = getSessionSourceReference(session);
  if (!sourceReference) {
    finishAnalysisAsFailed(session, 'SOURCE_REFERENCE_MISSING', '没有找到本地聊天资料，请重新导出后再分析。');
    setView('report');
    return;
  }

  session.analysisOperationId = operationId;
  session.analysisTaskId = '';
  session.analysisLastEventId = '';
  session.analysisSeenEventIds = [];
  session.analysisSnapshotId = '';
  session.report = {};
  session.analysisStatus = 'submitting';
  session.analysisProgress = 0;
  session.analysisProgressSource = 'stage';
  session.analysisProgressExact = false;
  session.analysisMessage = '正在准备分析请求。';
  session.updatedAt = Date.now();
  saveUserSessions();
  renderCurrentView();

  try {
    const response = await window.xuanwoApp.firstAnalysisStream({
      operationId,
      notificationAvatar:session.avatar,
      ...sourceReference,
      userSupplement: session.userSupplement || '',
      myName: session.accountDisplayName,
      otherName: session.displayName,
    });
    if (requestId !== state.aiRequestSequence || userEmail !== state.user?.email) return;
    if (response?.mode === 'sync') {
      const answer = String(response?.answer || '').trim();
      if (!answer) {
        const error = new Error('AI 服务没有返回 AI 分析结果');
        error.code = 'AI_EMPTY_RESPONSE';
        throw error;
      }
      completeAnalysisTask(session, { answer });
      saveUserSessions();
      clearCompletedAnalysisSourceCache(session);
      renderCurrentView();
      showToast('情感分析已完成');
      setView('report');
      return;
    }

    const taskId = String(response?.taskId || '').trim();
    if (!taskId) {
      const error = new Error('AI 服务没有返回分析任务编号');
      error.code = 'ANALYSIS_TASK_INVALID';
      throw error;
    }
    const taskStatus = String(response?.status || 'queued').trim().toLowerCase();
    session.analysisTaskId = taskId;
    session.analysisStatus = ACTIVE_ANALYSIS_STATUSES.has(taskStatus)
      ? taskStatus
      : isAnalysisCancellationPending(taskStatus) ? 'cancelling' : 'queued';
    session.status = '正在分析';
    session.analysisProgress = Math.max(Number(session.analysisProgress) || 0, ANALYSIS_STAGE_DETAILS.queued.progress);
    session.analysisMessage = taskStatus === 'queued' ? '分析任务已进入队列。' : '正在连接分析任务。';
    session.analysisError = null;
    session.updatedAt = Date.now();
    saveUserSessions();
    renderCurrentView();
    setView('report');
    showToast('正在分析聊天记录');
  } catch (error) {
    if (requestId !== state.aiRequestSequence || userEmail !== state.user?.email) return;
    if (isAiConfigurationError(error)) {
      showAiSettings();
      showToast('请到设置页检查 API Key、模型权限与服务商余额');
      return;
    }
    const message = getAiErrorMessage(error);
    finishAnalysisAsFailed(session, error?.code || 'AI_ANALYSIS_FAILED', message);
    setView('report');
    showToast(message);
  }
}

function retrySelectedAnalysis() {
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  if (!session || isPendingAnalysisActive(session.analysisStatus) || isAnalysisCancellationPending(session.analysisStatus)) return;
  state.aiRequestSequence += 1;
  session.analysisStatus = 'preparing';
  session.analysisProgressSource = 'stage';
  session.analysisProgressExact = false;
  session.status = '正在分析';
  session.analysisProgress = 0;
  session.analysisError = null;
  session.analysisMessage = '正在重新准备分析请求。';
  session.recentEmotion = '正在分析';
  session.summary = '正在重新分析这段聊天记录。';
  session.updatedAt = Date.now();
  saveUserSessions();
  setView('report');
  showToast('正在重新分析当前会话');
  void runSessionAnalysis(session);
}

async function cancelSelectedAnalysis() {
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  const taskId = String(session?.analysisTaskId || '').trim();
  if (!session || !taskId || !isActiveAnalysisStatus(session.analysisStatus)) return;

  const previousStatus = session.analysisStatus;
  session.analysisStatus = 'cancelling';
  session.report = {};
  session.analysisSeenEventIds = [];
  session.status = '正在取消分析';

  session.analysisMessage = '正在取消分析任务。';
  session.updatedAt = Date.now();
  saveUserSessions();
  renderCurrentView();

  try {
    const response = await window.xuanwoApp.cancelAnalysisTask({ taskId });
    const status = String(response?.status || '').toLowerCase();
    if (status === 'cancelled' || status === 'canceled') {
      cancelAnalysisTask(session, '分析已取消');
      saveUserSessions();
      renderCurrentView();
    }
  } catch (error) {
    if (isAiConfigurationError(error)) {
      showAiSettings();
      showToast('请到设置页检查 API Key、模型权限与服务商余额');
      return;
    }
    const message = getAiErrorMessage(error);
    session.analysisStatus = previousStatus;
    session.status = '正在分析';
    session.analysisMessage = message;
    session.updatedAt = Date.now();
    saveUserSessions();
    renderCurrentView();
    showToast(message);
  }
}

function resumeActiveAnalysisTasks() {
  const activeSessions = state.sessions.filter((session) => (
    (isActiveAnalysisStatus(session.analysisStatus) || isAnalysisCancellationPending(session.analysisStatus))
    && String(session.analysisTaskId || '').trim()
  ));
  activeSessions.forEach((session) => { void resumeActiveAnalysisTask(session); });
}

async function resumeActiveAnalysisTask(session) {
  const taskId = String(session?.analysisTaskId || '').trim();
  if (!taskId || state.resumingTaskIds.has(taskId)) return;
  state.resumingTaskIds.add(taskId);
  session.analysisOperationId = String(session.analysisOperationId || createAnalysisOperationId());
  session.analysisMessage = '正在恢复分析任务。';
  session.updatedAt = Date.now();
  saveUserSessions();

  try {
    const response = await window.xuanwoApp.resumeAnalysisTask({
      taskId,
      operationId: session.analysisOperationId,
      afterEventId: String(session.analysisLastEventId || ''),
    });
    const status = String(response?.status || '').toLowerCase();
    if (ACTIVE_ANALYSIS_STATUSES.has(status)) {
      session.analysisStatus = status;
      session.analysisMessage = '已恢复分析任务。';
      session.updatedAt = Date.now();
      saveUserSessions();
      if (state.view === 'report' && state.selectedSessionId === session.id) renderCurrentView();
    }
  } catch (error) {
    if (isAiConfigurationError(error)) {
      showAiSettings();
      showToast('请到设置页检查 API Key、模型权限与服务商余额');
      return;
    }
    const message = getAiErrorMessage(error);
    finishAnalysisAsFailed(session, error?.code || 'ANALYSIS_TASK_RESUME_FAILED', message);
  } finally {
    state.resumingTaskIds.delete(taskId);
  }
}

function getAnalysisEventKey(payload) {
  const sessionId = String(payload?.server?.sessionId || payload?.sessionId || '').trim();
  const sourceVersionId = String(payload?.server?.sourceVersionId || payload?.sourceVersionId || '').trim();
  if (!sessionId || !sourceVersionId) return '';
  return `${String(payload?.type || '')}:${sessionId}:${sourceVersionId}`;
}

function isDuplicateAnalysisEvent(payload) {
  const key = getAnalysisEventKey(payload);
  if (!key) return false;
  if (state.analysisEventKeys.has(key)) return true;
  state.analysisEventKeys.add(key);
  if (state.analysisEventKeys.size > 50) {
    const oldest = state.analysisEventKeys.values().next().value;
    state.analysisEventKeys.delete(oldest);
  }
  return false;
}

function getAnalysisFailureNoticeKey(payload = {}) {
  const error = payload?.error || {};
  const eventId = String(payload?.eventId || payload?.requestId || payload?.operationId || '').trim();
  const createdAt = String(payload?.createdAt || '').trim();
  const code = String(error.code || '').trim();
  const message = String(error.message || '').trim();
  if (!eventId && !createdAt) return '';
  return [eventId || createdAt, code, message].join('|');
}

function shouldShowAnalysisFailureNotice(payload = {}) {
  if (payload?.userNoticeHandled === true) return false;
  const key = getAnalysisFailureNoticeKey(payload);
  if (!key) return true;
  if (state.analysisFailureNoticeKeys.has(key)) return false;
  state.analysisFailureNoticeKeys.add(key);
  if (state.analysisFailureNoticeKeys.size > 50) {
    const oldest = state.analysisFailureNoticeKeys.values().next().value;
    state.analysisFailureNoticeKeys.delete(oldest);
  }
  return true;
}

function findSessionForAnalysisEvent(payload) {
  const sessionId = String(payload?.server?.sessionId || payload?.sessionId || '').trim();
  const sourceVersionId = String(payload?.server?.sourceVersionId || payload?.sourceVersionId || '').trim();
  const matched = state.sessions.find((item) => (
    sessionId
    && String(item.serverSessionId || '') === sessionId
    && (!sourceVersionId || String(item.sourceVersionId || '') === sourceVersionId)
  ));
  return matched
    || state.sessions.find((item) => item.id === state.selectedSessionId)
    || state.sessions.find((item) => item.analysisStatus === 'queued' || item.analysisStatus === 'processing');
}

function handleAnalysisStarted(payload) {
  const session = upsertAnalysisSession(payload);
  session.analysisStatus = 'queued';
  session.analysisMessage = '文本已导入，正在准备分析请求。';
  saveUserSessions();
  setView('report');
  showToast('正在分析聊天记录');
  void runSessionAnalysis(session, payload);
}

function handleAnalysisFailed(payload) {
  state.aiRequestSequence += 1;
  const session = findSessionForAnalysisEvent(payload);
  const error = payload?.error || {};
  if (!session) {
    if (shouldShowAnalysisFailureNotice(payload)) showToast(error.message || '分析失败');
    return;
  }
  finishAnalysisAsFailed(session, error.code || 'UPLOAD_FAILED', error.message || '分析包上传失败');
  setView('report');
  if (shouldShowAnalysisFailureNotice(payload)) showToast(error.message || '分析失败');
}

function handleAnalysisEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (isDuplicateAnalysisEvent(payload)) return;
  if (payload.type === 'xuanwo.analysis.started' || payload.type === 'xuanwo.analysis.failed') {
    recordDebugEvent(payload, '聊天文本导入');
  }
  if (payload.type === 'xuanwo.analysis.started') handleAnalysisStarted(payload);
  if (payload.type === 'xuanwo.analysis.failed') handleAnalysisFailed(payload);
}

function handleSourceEvent(payload) {
  if (!payload || typeof payload !== 'object') return;
  if (!['xuanwo.wechat.account.synced', 'xuanwo.wechat.account.sync.failed'].includes(payload.type)) return;
  window.dispatchEvent(new CustomEvent(payload.type, { detail: payload }));
}

function recordDebugEvent(payload, source) {
  const type = String(payload?.type || 'unknown');
  if (type === 'xuanwo.session.avatar.refresh' || source === '头像后台检测') return;
  const fingerprint = getDebugEventFingerprint(payload);
  if (state.debugEventKeys.includes(fingerprint)) return;

  let snapshot = payload;
  try {
    snapshot = JSON.parse(JSON.stringify(payload));
  } catch {
    snapshot = { value: String(payload) };
  }
  state.debugEventKeys.push(fingerprint);
  state.debugEvents.unshift({ receivedAt: new Date().toISOString(), source, type, payload: snapshot });
  if (state.debugEventKeys.length > 30) state.debugEventKeys.shift();
  if (state.debugEvents.length > 20) state.debugEvents.pop();
  saveUserDebugEvents();
  if ($('debugDataModal') && !$('debugDataModal').classList.contains('hidden')) renderDebugData();
}

function getDebugDataText() {
  if (!state.debugEvents.length) return '暂时还没有收到文本导入模块的回调。';
  return state.debugEvents.map((event, index) => [
    `// ${index + 1}. ${event.type}`,
    `// 来源：${event.source}`,
    `// 主页面接收时间：${event.receivedAt}`,
    JSON.stringify(event.payload, null, 2),
  ].join('\n')).join('\n\n');
}

function getLatestDebugChatData() {
  const event = state.debugEvents.find((item) => {
    const payload = item.payload || {};
    return payload?.debug?.chatText || payload?.conversation?.chatText;
  });
  const payload = event?.payload || {};
  const debug = payload.debug || {};
  const source = debug.source || {};
  return {
    chatText: String(debug.chatText || payload.conversation?.chatText || ''),
    filePath: [
      source.accountPath ? `微信账号目录：${source.accountPath}` : '',
      source.exportedChatFilePath ? `导出的聊天文本（临时）：${source.exportedChatFilePath}` : '',
      source.encryptedPackageFilePath ? `加密分析包（保留）：${source.encryptedPackageFilePath}` : '',
      !source.encryptedPackageFilePath && payload.package?.filePath ? `分析包：${payload.package.filePath}` : '',
    ].filter(Boolean).join('\n'),
  };
}

function renderDebugData() {
  $('debugDataSummary').textContent = state.debugEvents.length
    ? `已记录 ${state.debugEvents.length} 条回调，最新一条显示在最上方。`
    : '暂时还没有收到文本导入模块的回调。';
  const chatData = getLatestDebugChatData();
  $('debugDataFilePath').textContent = chatData.filePath || '暂时没有收到聊天记录文件位置。';
  $('debugDataChatText').textContent = chatData.chatText || '暂时没有收到聊天记录。';
  $('debugDataContent').textContent = getDebugDataText();
}

function openDebugDataModal() {
  renderDebugData();
  $('debugDataModal').classList.remove('hidden');
}

function closeDebugDataModal() {
  $('debugDataModal').classList.add('hidden');
}

async function copyDebugData() {
  const text = $('debugDataContent').textContent || '';
  try {
    await navigator.clipboard.writeText(text);
  showToast('调试数据已复制');
  } catch {
    showToast('当前环境无法自动复制，请手动选择内容');
  }
}

const REPORT_CONFIDENCE_LABELS = {
  high: '从记录中能看出',
  medium: '还要再看看',
  low: '只是一种可能',
};

const REPORT_STAGE_LABELS = {
  gaming_acquaintance: '游戏熟人',
  acquaintance: '普通熟人',
  friend: '朋友',
  close_friend: '亲近朋友',
  ambiguous: '关系尚不明确',
  dating: '约会阶段',
  romantic: '亲密关系',
  unclear: '尚不明确',
};

const REPORT_STATUS_LABELS = {
  unclear: '尚不明确',
  friend: '朋友',
  acquaintance: '熟人互动',
  romantic: '亲密关系',
  dating: '约会阶段',
};

const REPORT_EVENTS = {
  start: ['开始', 'flag'],
  warm: ['升温', 'heart'],
  warming: ['升温', 'heart'],
  stable: ['稳定', 'sun'],
  conflict: ['冲突', 'bolt'],
  turning_point: ['转折', 'timeline'],
  reconciliation: ['和好', 'peace'],
  boundary: ['明确界限', 'shield'],
  ending: ['结束', 'flag'],
  distance: ['疏远', 'hour'],
  meeting: ['见面', 'pair'],
  call: ['通话', 'call'],
};

// 旧报告可能少写了 turning_point 的首字母，或在英文中夹有不可见的分隔符。
function reportEvent(value) {
  const raw = String(value || '').trim().replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '');
  const key = raw.toLowerCase().replace(/[\s-]+/g, '_').replace(/^urning_point$/, 'turning_point');
  if (Object.hasOwn(REPORT_EVENTS, key)) {
    const [label, glyph] = REPORT_EVENTS[key];
    return { type:key, label, glyph };
  }
  const label = /^[\u3400-\u9fff]{1,12}$/.test(raw) ? raw : raw ? '聊天片段' : '';
  return { type:'default', label, glyph:'bubble' };
}

const REPORT_RISK_LABELS = {
  none: '未见明确高风险信号',
  general: '一般提醒',
  high: '需要留意',
  urgent: '优先关注现实安全',
};

const REPORT_CONTRIBUTION_AXIS_ORDER = [
  { key: 'emotional_support', label: '情绪支持' },
  { key: 'time_attention', label: '时间投入' },
  { key: 'initiative', label: '主动性' },
  { key: 'consistency', label: '稳定性' },
  { key: 'openness', label: '开放程度' },
  { key: 'conflict_repair', label: '冲突修复' },
];

const REPORT_FALLBACK_STYLE_DIMENSIONS = [
  { key: 'response_pace', label: '回应节奏' },
  { key: 'initiative_balance', label: '主动分布' },
  { key: 'questioning', label: '提问倾向' },
  { key: 'emotion_expression', label: '情绪表达' },
  { key: 'detail_level', label: '细节程度' },
  { key: 'boundary_signals', label: '边界信号' },
];

function normalizeReportText(value, fallback = REPORT_MISSING_TEXT) {
  const text = String(value || '').trim();
  return text || fallback;
}

function reportCoverage(value) {
  const number = finiteReportNumber(value);
  return number == null ? '' : `${reportNumber(number, 1)}%覆盖`;
}

function reportEvidenceMeta(item, fallback = '') {
  const source = isPlainObject(item) ? item : {};
  const pieces = [
    reportConfidence(source.confidence),
    reportCoverage(source.coverage),
    normalizeReportText(fallback || source.coverage_note || source.observation_basis || source.limitations?.[0] || source.note || '', ''),
  ].filter(Boolean);
  return pieces.length ? `<small>${escapeHtml(pieces.join(' · '))}</small>` : '';
}

function normalizeReportDateValue(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    const date = new Date(value < 1e12 ? value * 1000 : value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = Date.parse(text);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  return null;
}

function normalizeReportTimeRange(value) {
  if (!value) return null;
  if (Array.isArray(value)) {
    const [start, end] = value;
    const normalizedStart = normalizeReportDateValue(start);
    const normalizedEnd = normalizeReportDateValue(end);
    return normalizedStart || normalizedEnd ? { start: normalizedStart || normalizedEnd || null, end: normalizedEnd || normalizedStart || null } : null;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const normalized = normalizeReportDateValue(value);
    return normalized ? { start: normalized, end: normalized } : null;
  }
  if (!isPlainObject(value)) return null;
  const start = normalizeReportDateValue(value.start ?? value.begin ?? value.from ?? value.first ?? value.earliest ?? value.min ?? value.time?.start);
  const end = normalizeReportDateValue(value.end ?? value.to ?? value.last ?? value.latest ?? value.max ?? value.time?.end);
  if (!start && !end) return null;
  return { start: start || end || null, end: end || start || null };
}

function mergeReportTimeRanges(...values) {
  const normalized = values.map((value) => normalizeReportTimeRange(value)).filter(Boolean);
  if (!normalized.length) return null;
  const starts = normalized.map((item) => item.start).filter(Boolean).sort();
  const ends = normalized.map((item) => item.end).filter(Boolean).sort();
  return {
    start: starts[0] || ends[0] || null,
    end: ends.at(-1) || starts.at(-1) || null,
  };
}

function collectReportTimelineRange(items) {
  const timeline = Array.isArray(items) ? items : [];
  const dates = [];
  timeline.forEach((item) => {
    const range = normalizeReportTimeRange(item?.time_range || item?.date_range || item?.range);
    if (range) {
      if (range.start) dates.push(range.start);
      if (range.end) dates.push(range.end);
    }
    const direct = normalizeReportDateValue(item?.time || item?.created_at || item?.createdAt || item?.timestamp || item?.date);
    if (direct) dates.push(direct);
  });
  const normalized = dates.filter(Boolean).sort();
  if (!normalized.length) return null;
  return {
    start: normalized[0],
    end: normalized[normalized.length - 1],
  };
}

function normalizeContributionDimension(dimension, index = 0) {
  const source = isPlainObject(dimension) ? dimension : {};
  const fallback = REPORT_CONTRIBUTION_AXIS_ORDER[index] || {
    key: `dimension_${index + 1}`,
    label: `维度${index + 1}`,
  };
  const scoreSource = isPlainObject(source.score) ? source.score : {};
  const key = String(source.key || source.dimension_key || source.dimensionKey || source.name || fallback.key || `dimension_${index + 1}`).trim() || fallback.key;
  const label = String(source.label || source.title || fallback.label || `维度${index + 1}`).trim() || fallback.label;
  const myScore = finiteReportNumber(
    source.my_score
    ?? source.my_value
    ?? source.my_percentage
    ?? source.my_share
    ?? scoreSource.user
    ?? scoreSource.mine
    ?? source.score
    ?? source.value
    ?? source.user_value
    ?? source.userScore,
  );
  const otherScore = finiteReportNumber(
    source.other_score
    ?? source.other_value
    ?? source.other_percentage
    ?? source.other_share
    ?? scoreSource.other
    ?? source.otherValue
    ?? source.otherScore,
  );
  const confidence = String(source.confidence || source.score_confidence || source.coverage || '').trim() || null;
  const evidenceRefs = asArray(source.evidence_refs || source.evidenceRefs || source.evidence || source.source_refs);
  const interpretation = normalizeReportText(
    source.interpretation
    || source.description
    || source.observations
    || source.summary
    || source.rhythm
    || source.possible_impact
    || source.observation_basis,
    REPORT_MISSING_TEXT,
  );
  const coverage = finiteReportNumber(source.coverage);
  return {
    ...source,
    key,
    label,
    my_score: myScore,
    other_score: otherScore,
    my_share: source.my_share ?? source.my_percentage ?? source.my_value ?? source.score?.user ?? source.score?.mine ?? null,
    other_share: source.other_share ?? source.other_percentage ?? source.other_value ?? source.score?.other ?? null,
    confidence,
    interpretation,
    evidence_refs: evidenceRefs,
    coverage,
  };
}

function normalizeContributionDimensions(dimensions) {
  return Array.isArray(dimensions) ? dimensions.map((dimension, index) => normalizeContributionDimension(dimension, index)) : [];
}

function normalizeRadarAxes(radar, contribution) {
  const sourceAxes = Array.isArray(radar?.axes) && radar.axes.length
    ? radar.axes
    : normalizeContributionDimensions(contribution?.dimensions).map((dimension) => ({
      key: dimension.key,
      label: dimension.label,
      my_value: dimension.my_score,
      other_value: dimension.other_score,
      confidence: dimension.confidence,
      evidence_refs: dimension.evidence_refs,
      coverage: dimension.coverage,
    }));
  const axes = sourceAxes.map((axis, index) => {
    const fallback = REPORT_CONTRIBUTION_AXIS_ORDER[index] || { key: `dimension_${index + 1}`, label: `维度${index + 1}` };
    const source = isPlainObject(axis) ? axis : {};
    const key = String(source.key || fallback.key).trim() || fallback.key;
    const label = String(source.label || fallback.label).trim() || fallback.label;
    return {
      key,
      label,
      my_value: finiteReportNumber(source.my_value ?? source.my_score ?? source.score?.user ?? source.score?.mine ?? source.value?.user ?? source.value?.mine ?? source.score ?? source.value),
      other_value: finiteReportNumber(source.other_value ?? source.other_score ?? source.score?.other ?? source.value?.other),
      confidence: source.confidence ?? source.score_confidence ?? null,
      evidence_refs: asArray(source.evidence_refs || source.evidenceRefs || source.evidence),
      coverage: source.coverage ?? null,
    };
  });
  const hasCoverageLimit = axes.some((axis) => axis.my_value == null || axis.other_value == null);
  return {
    note: radar?.note || '',
    axes,
    hasCoverageLimit,
  };
}

function reportMessageSharePair(mineValue, otherValue) {
  const mine = finiteReportNumber(mineValue);
  const other = finiteReportNumber(otherValue);
  const total = mine != null && other != null ? mine + other : 0;
  if (total <= 0) return null;
  const mineShare = Math.round((mine / total) * 1000) / 10;
  return { mine: mineShare, other: Math.round((100 - mineShare) * 10) / 10 };
}

function buildObservableConversationMetrics(analysis) {
  const conversation = isPlainObject(analysis?.conversation) ? analysis.conversation : {};
  const messageStats = isPlainObject(conversation.message_stats) ? conversation.message_stats : {};
  const quality = isPlainObject(conversation.data_quality) ? conversation.data_quality : {};
  const metrics = isPlainObject(analysis?.metrics) ? analysis.metrics : {};
  const activity = isPlainObject(metrics.activity) ? metrics.activity : {};
  const response = isPlainObject(metrics.response) ? metrics.response : {};
  const language = isPlainObject(metrics.language) ? metrics.language : {};
  const emotion = isPlainObject(metrics.emotion) ? metrics.emotion : {};
  const signals = isPlainObject(metrics.signals) ? metrics.signals : {};
  const reportedTotal = finiteReportNumber(messageStats.total);
  const mine = finiteReportNumber(messageStats.mine);
  const other = finiteReportNumber(messageStats.other);
  const unknown = finiteReportNumber(messageStats.unknown);
  let total = reportedTotal;
  if (total == null && mine != null && other != null) total = mine + other + (unknown ?? 0);
  const messageShares = reportMessageSharePair(mine, other);
  const observableActivity = { ...activity };
  if (messageShares) {
    observableActivity.my_message_percentage = messageShares.mine;
    observableActivity.other_message_percentage = messageShares.other;
  }
  return {
    messageStats: {
      total,
      mine,
      other,
      unknown,
      ordinary_text: finiteReportNumber(messageStats.ordinary_text),
      non_text_event_count: finiteReportNumber(messageStats.non_text_event_count),
    },
    quality,
    activity: observableActivity,
    response,
    language,
    emotion,
    signals,
    timeRange: mergeReportTimeRanges(conversation.time_range, quality.date_range, analysis?.timeline && collectReportTimelineRange(analysis.timeline)),
  };
}

// 仅展示实际测量值，不把消息占比或表情密度换算成沟通评分。
function buildObservableCommunicationProfile(analysis) {
  const { response, language, activity } = buildObservableConversationMetrics(analysis);
  const forSide = prefix => {
    const dimensions = [];
    const add = (key, label, value, format, caption) => {
      if (finiteReportNumber(value) == null) return;
      dimensions.push({ key, label, description: caption + format(value), observed: true });
    };
    add('response_pace', '回应节奏', response[prefix + '_median_response_minutes'], reportMinutes, '一般回复用时 ');
    add('message_share', '消息分布', activity[prefix + '_message_percentage'], reportPercent, '双方消息中占 ');
    add('questioning', '提问频率', language[prefix + '_question_per_100_messages'], reportPerHundred, '含提问的消息 ');
    return { dimensions };
  };
  return { my_style: forSide('my'), other_style: forSide('other') };
}

function mergeCommunicationProfiles(primary, fallback) {
  const current = isPlainObject(primary) ? primary : {};
  const observed = isPlainObject(fallback) ? fallback : {};
  const mergeStyle = (style, fallbackStyle) => {
    const source = isPlainObject(style) ? style : {};
    const backup = isPlainObject(fallbackStyle) ? fallbackStyle : {};
    const sourceDimensions = Array.isArray(source.dimensions) ? source.dimensions : [];
    const fallbackDimensions = Array.isArray(backup.dimensions) ? backup.dimensions : [];
    const dimensions = sourceDimensions.length ? sourceDimensions.filter(isPlainObject).map(item => {
      const match = fallbackDimensions.find(candidate =>
        (item.key && candidate.key === item.key) || (item.label && candidate.label === item.label));
      return {
        ...item,
        label: reportTextOrFallback(item.label, match?.label || '沟通维度'),
        score: finiteReportNumber(item.score),
        description: reportTextOrFallback(item.description, match?.description || ''),
        confidence: item.confidence ?? null,
        evidence_refs: asArray(item.evidence_refs),
      };
    }) : fallbackDimensions;
    return { ...backup, ...source, dimensions };
  };
  const mergeTags = (key) => [...new Set([
    ...asArray(current[key]),
    ...asArray(observed[key]),
  ].map((value) => String(value || '').trim()).filter((value) => value && !isReportMissingText(value)))];
  const currentMbti = isPlainObject(current.possible_mbti) ? current.possible_mbti : {};
  const observedMbti = isPlainObject(observed.possible_mbti) ? observed.possible_mbti : {};
  return {
    ...observed,
    ...current,
    my_style_tags: mergeTags('my_style_tags'),
    other_style_tags: mergeTags('other_style_tags'),
    possible_mbti: {
      ...observedMbti,
      ...currentMbti,
      my_type: reportTextOrFallback(currentMbti.my_type, observedMbti.my_type || '未判断'),
      other_type: reportTextOrFallback(currentMbti.other_type, observedMbti.other_type || '未判断'),
    },
    my_style: mergeStyle(current.my_style, observed.my_style),
    other_style: mergeStyle(current.other_style, observed.other_style),
    note: reportTextOrFallback(current.note, observed.note || ''),
  };
}

function reportNullable(value, formatter = (item) => String(item)) {
  if (finiteReportNumber(value) == null) return REPORT_MISSING_TEXT;
  return formatter(value);
}

function reportNumber(value, digits = 1) {
  const number = finiteReportNumber(value);
  if (number == null) return REPORT_MISSING_TEXT;
  return Number(number.toFixed(digits)).toLocaleString('zh-CN');
}

function reportPercent(value) {
  return reportNullable(value, (item) => `${reportNumber(item, 1)}%`);
}

function reportPerHundred(value) {
  return reportNullable(value, (item) => `${reportNumber(item, 1)} / 100 条`);
}

function reportCount(value) {
  return reportNullable(value, (item) => `${reportNumber(item, 0)} 条`);
}

function reportDays(value) {
  return reportNullable(value, (item) => `${reportNumber(item, 1)} 天`);
}

function reportHours(value) {
  return reportNullable(value, (item) => `${reportNumber(item, 1)} 小时`);
}

function reportMinutes(value) {
  return reportNullable(value, (item) => {
    const number = finiteReportNumber(item);
    if (number!=null && number<1) return number>0 ? '约 '+Math.max(1,Math.round(number*60))+' 秒' : '不到 3 秒';
    return number != null && number >= 60
      ? `${reportNumber(number / 60, 1)} 小时`
      : `${reportNumber(number, 1)} 分钟`;
  });
}

function reportGlyph(name) {
  const prefix = ['bubble','clock','wave','user','shield'].includes(name) ? 'ico-' : 'report-';
  return '<svg class="ui-icon report-glyph" aria-hidden="true" viewBox="0 0 24 24"><use href="#' +
    prefix + escapeHtml(name) + '"/></svg>';
}

function plainReportNote(value) {
  if (typeof value !== 'string' || isReportMissingText(value)) return '';
  return value.trim()
    .replace(/(?:这里|本节|本部分)?[仅只](?:用于)?描述(?:本段|这段|本次)?(?:聊天)?记录中的沟通表现[，,。 ]*(?:不构成|不代表)(?:任何)?人格判断[。！]?/g, '')
    .replace(/(?:消息|记录|聊天记录)中(?:包含|含有)大量语音、图片和系统事件[，,](?:单凭)?文本无法完整呈现语气、上下文及非文字互动。?/g, '')
    .replace(/(?:消息|记录|聊天记录)中?(?:包含|含有|含)大量语音、图片和系统事件[，,]无法从文本完整还原语气与情境。?/g, '')
    .replace(/分数是对本记录中可见互动的粗略观察估计[，,]不是爱意、人格或关系前景评分。?/g,'')
    .replace(/连续同一发送者消息先合并为一个 turn，再计算回复。?/g, '同一个人连着发几条，算作一次发言。')
    .replace(/只统计有有效时间戳的非系统消息；相邻间隔超过 24 小时不计入普通回复时长。?/g, '间隔超过 24 小时或没有时间的消息，不算进回复用时。')
    .replace(/有效回复样本：你 (\d+)，对方 (\d+)。?/g, '共计入你的 $1 次回复和对方的 $2 次回复。')
    .replace(/情绪计数仅使用固定关键词规则，不代表心理判断；仅扫描可读取的文本消息。?/g, '按文字消息中的关键词统计。')
    .replace(/统计仅使用当前选择范围内的标准化消息。?/g, '只统计你这次选中的聊天记录。')
    .replace(/沉默间隔只表示记录范围内相邻消息之间的时间差，不代表记录开始前或结束后的状态。?/g, '聊天间隔按前后两条消息的时间计算。')
    .replace(/依据充分程度|置信度/g, '把握')
    .replace(/中位数/g, '中间值')
    .replace(/时间戳/g, '发送时间')
    .replace(/样本量?|语料/g, '记录').trim();
}

function reportConfidence(value) {
  const key = String(value || '').trim().toLowerCase();
  const aliases = { 高: 'high', 中: 'medium', 低: 'low' };
  const name = Object.hasOwn(aliases, key) ? aliases[key] : key;
  return Object.hasOwn(REPORT_CONFIDENCE_LABELS, name) ? REPORT_CONFIDENCE_LABELS[name] : '';
}

function reportConfidenceHtml(item) {
  const source = isPlainObject(item) ? item : {};
  const reason = plainReportNote(source.confidence_reason);
  const note = reportConfidence(source.confidence);
  if (reason) return '<details class="finding-confidence"><summary>为什么这么看</summary><p>' +
    escapeHtml([note, reason].filter(Boolean).join(' · ')) + '</p></details>';
  return note ? '<small class="report-confidence">' + escapeHtml(note) + '</small>' : '';
}

function reportDateLabel(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '日期未提供';
  const calendarDate = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:日|(?=$|[T\s]))/.exec(raw);
  if (calendarDate) {
    const [, year, month, day] = calendarDate;
    const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return '日期未提供';
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }
  if (/^\d{4}(?:年\d{1,2}月(?:上旬|中旬|下旬)?|年(?:春|夏|秋|冬)季|[-/]\d{2})$/.test(raw)) return raw;
  if (typeof value === 'number') return normalizeReportDateValue(value) || '日期未提供';
  return '日期未提供';
}

function reportDateRangeLabel(timeRange) {
  const start = reportDateLabel(timeRange?.start);
  const end = reportDateLabel(timeRange?.end);
  if (start === '日期未提供' && end === '日期未提供') return '时间范围未提供';
  if (start === '日期未提供') return `截至 ${end}`;
  if (end === '日期未提供') return `自 ${start}`;
  return start === end ? start : `${start} 至 ${end}`;
}

function reportStageLabel(value) {
  const raw = String(value || '').trim();
  return Object.hasOwn(REPORT_STAGE_LABELS, raw) ? REPORT_STAGE_LABELS[raw] : /^[a-z_-]+$/i.test(raw) ? '' : raw;
}

function reportStatusLabel(value) {
  const raw = String(value || '').trim();
  if (Object.hasOwn(REPORT_STATUS_LABELS, raw)) return REPORT_STATUS_LABELS[raw];
  return reportStageLabel(raw);
}

function reportRefs(refs) {
  const values = [...new Set(asArray(refs).map(item => String(item || '').trim()).filter(Boolean))].slice(0, 8);
  if (!values.length) return '';
  const links = values.map(value => {
    if (/^s\d+$/i.test(value)) return '<span class="report-evidence-ref">我的补充</span>';
    if (!/^m\d+$/i.test(value)) return '<span class="report-source-label">' + escapeHtml(value.slice(0, 40)) + '</span>';
    const label = '原话 ' + value.slice(1);
    return '<button type="button" class="report-evidence-ref" data-tip="查看聊天原文和前后消息" data-report-evidence-ref="' +
      escapeHtml(value) + '">' + label + '</button>';
  }).join('');
  return '<span class="report-evidence">' + links + '</span>';
}

async function openReportEvidence(reference) {
  const value = String(reference || '').trim();
  if (!value) return;
  if (/^s\d+$/i.test(value)) {
    showToast(`${value} 来自用户补充，不对应本地聊天消息`);
    return;
  }
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  const sourceReference = getSessionSourceReference(session);
  if (!session || !sourceReference || !window.xuanwoApp?.getAnalysisEvidence) {
    showToast('当前应用未保留本地聊天依据，请重新导出后查看');
    return;
  }
  const modal = $('evidenceModal');
  if (!modal) return;
  const requestId = ++state.evidenceRequestId;
  if (modal.classList.contains('hidden')) state.evidenceReturnFocus = document.activeElement;
  $('evidenceTitle').dataset.tip = $('evidenceTitle').textContent = session.displayName || '对方';
  $('evidenceRef').textContent = `聊天依据 · ${value}`;
  $('evidenceStatus').textContent = '正在读取这条消息及前后的对话……';
  $('evidenceMessages').replaceChildren();
  modal.classList.remove('hidden');
  $('closeEvidence')?.focus();
  try {
    const result = await window.xuanwoApp.getAnalysisEvidence({
      ...sourceReference,
      messageRef: value,
    });
    if (requestId !== state.evidenceRequestId) return;
    if (result?.ok === false) throw new Error(result.message || '没有找到这条聊天依据');
    renderEvidenceMessages(result, session);
  } catch (error) {
    if (requestId === state.evidenceRequestId) $('evidenceStatus').textContent = error.message || '本地依据暂时不可定位，请关闭后重试。';
  }
}

function renderEvidenceMessages(result, session) {
  const target = $('evidenceMessages');
  const messages = Array.isArray(result?.messages) ? result.messages : [];
  if (!messages.length) {
    $('evidenceStatus').textContent = '没有找到可显示的上下文。';
    const excerpt = document.createElement('p');
    excerpt.className = 'evidence-message-text';
    excerpt.textContent = result?.excerpt || '没有找到可显示的消息，请关闭后重试。';
    target.replaceChildren(excerpt);
    return;
  }
  $('evidenceStatus').textContent = messages.length > 1
    ? '含前后文共 ' + messages.length + ' 条消息' : '仅找到这条消息';
  ConversationUI.render(target, messages, session, 'evidence');
  const current = target.querySelector('.is-target');
  current?.scrollIntoView?.({ block: current.offsetHeight > target.clientHeight ? 'start' : 'center' });
}

function closeReportEvidence() {
  state.evidenceRequestId += 1;
  $('evidenceModal')?.classList.add('hidden');
  $('evidenceMessages')?.replaceChildren();
  state.evidenceReturnFocus?.focus?.();
  state.evidenceReturnFocus = null;
}

function handleEvidenceKeydown(event) {
  const modal = $('evidenceModal');
  if (!modal || modal.classList.contains('hidden')) return false;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeReportEvidence();
    return true;
  }
  if (event.key !== 'Tab') return false;
  const focusable = [...modal.querySelectorAll('button:not([disabled]), [tabindex="0"]')];
  const first = focusable[0];
  const last = focusable.at(-1);
  if (!first) return false;
  if (event.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
  return true;
}

function renderReportFindings(hero) {
  const labels = { fact: '事实', pattern: '习惯', uncertainty: '待确认' };
  const glyphs = { fact:'check', pattern:'calendar', uncertainty:'question', other:'spark' };
  return asArray(hero?.key_findings).map(finding => {
    const kind = Object.hasOwn(labels, finding?.type) ? finding.type : 'other';
    const confidence = typeof finding === 'string' ? '' : reportConfidenceHtml(finding);
    return '<article class="finding-entry is-' + kind + '"><b data-tip="' + (labels[kind] || '观察') + '">' +
      reportGlyph(glyphs[kind]) + '<span>' + (labels[kind] || '观察') + '</span></b><div><p>' +
      escapeHtml(getLegacyFindingText(finding)) + '</p><div class="finding-sources">' +
      reportRefs(finding?.evidence_refs) + confidence + '</div></div></article>';
  }).join('');
}

function reportItemTimeLabel(item) {
  const source = isPlainObject(item) ? item : {};
  const range = source.time_range || source.date_range || source.range || { start: source.start, end: source.end };
  if (range?.start || range?.end) return reportDateRangeLabel(range);
  if (Array.isArray(range)) return reportDateRangeLabel({ start: range[0], end: range[1] });
  if (typeof range === 'string') return reportDateLabel(range);
  return reportDateLabel(source.time || source.date || source.timestamp || source.created_at);
}

function reportMetadata(...parts) {
  return parts.filter(part => !isReportMissingText(part) && !['日期未提供','时间范围未提供'].includes(part)).map(escapeHtml).join(' · ');
}

function renderReportTimeline(items) {
  const timeline = Array.isArray(items) ? items : [];
  if (!timeline.length) return '<div class="empty-mini">' + REPORT_LIMITED_TEXT + '</div>';
  return timeline.map(item => {
    const { type, label, glyph } = reportEvent(item?.event_type || item?.eventType);
    const when = reportMetadata(label, reportItemTimeLabel(item));
    const title = reportTextOrFallback(item?.title || (typeof item === 'string' ? item : ''), '这段时间');
    const description = item?.description || item?.detail;
    return '<div class="timeline-item timeline-' + type + '"><i>' + reportGlyph(glyph) + '</i>' +
      (when ? '<small>' + when + '</small>' : '') + '<b>' + escapeHtml(title) + '</b>' +
      (description && description !== title ? '<span>' + escapeHtml(description) + '</span>' : '') +
      '<div class="finding-sources">' + reportRefs(item?.evidence_refs) + reportConfidenceHtml(item) + '</div></div>';
  }).join('');
}

function renderReportEmotionTrend(phases, fallbackTrend) {
  const emotionalPhases = Array.isArray(phases) ? phases : [];
  if (emotionalPhases.length) {
    return `<div class="emotion-phase-grid">${emotionalPhases.map((phase) => `<article class="emotion-phase"><strong>${escapeHtml(phase?.phase || phase?.label || '情绪阶段')}</strong><span>${reportMetadata(phase?.tone, reportItemTimeLabel(phase))}</span><p>${escapeHtml(phase?.description || '')}</p>${reportConfidenceHtml(phase)}${reportRefs(phase?.evidence_refs)}</article>`).join('')}</div>`;
  }
  const trend = Array.isArray(fallbackTrend) ? fallbackTrend.filter((item) => finiteReportNumber(item?.score) != null) : [];
  if (!trend.length) return `<div class="empty-mini">${REPORT_MISSING_TEXT}</div>`;
  return `<div class="emotion-trend-grid">${trend.map((item) => `<div class="emotion-trend-item"><div class="emotion-trend-bar" style="height:${Math.max(5, Math.min(100, finiteReportNumber(item.score)))}%"></div><span>${escapeHtml(item.label || '阶段')}</span></div>`).join('')}</div>`;
}

function renderReportTopics(topicSummary) {
  const topics = Array.isArray(topicSummary?.main_topics) ? topicSummary.main_topics : [];
  const topicsHtml = topics.map(topic => {
    const title = typeof topic === 'string' ? topic : topic?.topic || topic?.title || '聊天主题';
    const share = finiteReportNumber(topic?.share);
    const valid = share != null && share >= 0 && share <= 100;
    const stats = reportMetadata(reportCount(topic?.message_count), valid ? reportPercent(share) : '');
    const bar = valid ? '<i class="topic-meter" aria-hidden="true"><i style="width:' + share + '%"></i></i>' : '';
    return `<div class="report-topic"><div><b>${escapeHtml(title)}</b><span>${stats}</span></div>${bar}<p>${escapeHtml(topic?.description || '')}</p>${reportConfidenceHtml(topic)}${reportRefs(topic?.evidence_refs)}</div>`;
  }).join('');
  const questions = Array.isArray(topicSummary?.unresolved_questions) ? topicSummary.unresolved_questions : [];
  const questionHtml = questions.length ? `<div class="report-unresolved"><strong>目前无法确认</strong>${questions.map((question) => `<span>${escapeHtml(question)}</span>`).join('')}</div>` : '';
  return { topicsHtml, questionHtml };
}

function renderInvestment(contribution, myName, otherName) {
  const source = isPlainObject(contribution) ? contribution : {};
  const pk = source.pk || source.overall || {};
  const overall = contributionSharePair(pk);
  const rows = Array.isArray(source.dimensions) ? source.dimensions.map((dimension) => {
    const shares = contributionSharePair(dimension);
    const label = `<span data-tip="${escapeHtml(reportConfidence(dimension?.confidence))}">${escapeHtml(dimension?.label || '互动')}${reportConfidence(dimension?.confidence) === REPORT_CONFIDENCE_LABELS.low ? reportConfidenceHtml({confidence:'low'}) : ''}</span>`;
    if (!shares) return '';
    return `<div class="investment-row">${label}<div class="investment-track" aria-label="${escapeHtml(`${myName} ${shares.mine}%，${otherName} ${shares.other}%`)}"><i style="width:${shares.mine}%"></i><i class="other" style="width:${shares.other}%"></i></div><strong>${shares.mine}% / ${shares.other}%</strong></div>`;
  }).join('') : '';
  const overallHtml = overall
    ? `<div class="investment-overall"><div><span data-tip="${escapeHtml(myName)}">${escapeHtml(myName)}</span><strong>${overall.mine}%</strong></div><div class="investment-overall-track"><i style="width:${overall.mine}%"></i><i class="other" style="width:${overall.other}%"></i></div><div><span data-tip="${escapeHtml(otherName)}">${escapeHtml(otherName)}</span><strong>${overall.other}%</strong></div></div>${reportConfidenceHtml({ confidence:pk.confidence })}`
    : '';
  return { overallHtml, rowsHtml: rows };
}

function deriveRadarChart(contribution) {
  const dimensions = Array.isArray(contribution?.dimensions) ? contribution.dimensions : [];
  if (!dimensions.length) return null;
  return {
    note: '越靠外，聊天中这类表现越明显。',
    axes: dimensions.map((dimension) => ({
      key: dimension?.key,
      label: dimension?.label,
      my_value: dimension?.my_score ?? null,
      other_value: dimension?.other_score ?? null,
      confidence: dimension?.confidence,
      evidence_refs: dimension?.evidence_refs,
    })),
  };
}

function renderRadarChart(radar, myName, otherName) {
  const axes = Array.isArray(radar?.axes) ? radar.axes : [];
  if (axes.length < 3) return `<div class="empty-mini">${REPORT_MISSING_TEXT}</div>`;
  const center = 110;
  const radius = 78;
  const score = value => {
    const n = finiteReportNumber(value);
    return n != null && n>=0 && n<=100 ? n : null;
  };
  const upper = Math.max(0,...axes.flatMap(axis=>[score(axis.my_value),score(axis.other_value)])) || 100;
  const describe = value => score(value)==null ? '未计算' : score(value)+' 分';
  const angle = (index) => (-Math.PI / 2) + ((Math.PI * 2 * index) / axes.length);
  const point = (index, value, size = radius) => {
    const numeric = score(value);
    if (numeric == null) return null;
    const current = size * (numeric / upper);
    return { x: center + Math.cos(angle(index)) * current, y: center + Math.sin(angle(index)) * current };
  };
  const polygon = (size) => axes.map((_axis, index) => {
    const current = point(index, upper, size);
    return `${current.x.toFixed(1)},${current.y.toFixed(1)}`;
  }).join(' ');
  const series = (key, color, fill) => {
    const points = axes.map((axis, index) => point(index, axis?.[key]));
    const validPoints = points.filter(Boolean);
    const segments = axes.map((_axis, index) => {
      const current = points[index];
      const next = points[(index + 1) % axes.length];
      return current && next ? `<path d="M ${current.x.toFixed(1)} ${current.y.toFixed(1)} L ${next.x.toFixed(1)} ${next.y.toFixed(1)}" fill="none" stroke="${color}" stroke-width="2" />` : '';
    }).join('');
    const fillPath = validPoints.length === axes.length ? `<polygon points="${points.map((item) => `${item.x.toFixed(1)},${item.y.toFixed(1)}`).join(' ')}" fill="${fill}" stroke="none" />` : '';
    const dots = points.map((item) => item ? `<circle cx="${item.x.toFixed(1)}" cy="${item.y.toFixed(1)}" r="3" fill="${color}" />` : '').join('');
    return `${fillPath}${segments}${dots}`;
  };
  const grid = [20, 40, 60, 80, 100].map((size) => `<polygon points="${polygon((radius * size) / 100)}" fill="none" stroke="#d7e8df" stroke-width="1" />`).join('');
  const spokes = axes.map((_axis, index) => {
    const end = point(index, upper);
    return `<line x1="${center}" y1="${center}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}" stroke="#d7e8df" stroke-width="1" />`;
  }).join('');
  const labels = axes.map((axis, index) => {
    const end = point(index, upper, radius + 14);
    const anchor = end.x < center - 4 ? 'end' : end.x > center + 4 ? 'start' : 'middle';
    const full = String(axis?.label || '维度');
    const label = Array.from(full).length > 6 ? Array.from(full).slice(0, 5).join('') + '…' : full;
    const hint=escapeHtml([full,myName+' '+describe(axis.my_value),otherName+' '+describe(axis.other_value)].join(' · '));
    const sector=[{x:center,y:center},point(index-.5,upper),end,point(index+.5,upper)]
      .map(p=>p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ');
    return `<g tabindex="0" data-tip="${hint}" aria-label="${hint}"><polygon points="${sector}" fill="transparent"/><text x="${end.x.toFixed(1)}" y="${end.y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle">${escapeHtml(label)}</text></g>`;
  }).join('');
  const missingAxes = axes.filter(axis => score(axis.my_value) == null || score(axis.other_value) == null).length;
  return `<div class="report-radar-chart"><svg viewBox="-54 2 328 216" role="group" aria-label="双方投入维度对照，外圈 ${upper} 分">${grid}${spokes}${series('my_value', '#db6487', 'rgba(219,100,135,0.13)')}${series('other_value', '#4d92d7', 'rgba(77,146,215,0.12)')}${labels}</svg><div class="report-radar-legend"><span><i class="radar-dot mine"></i>${escapeHtml(myName)}</span><span><i class="radar-dot other"></i>${escapeHtml(otherName)}</span></div><p class="report-radar-note">外圈 ${upper} 分（满分 100 分）。${escapeHtml(radar?.note || '')} ${missingAxes ? `有 ${missingAxes} 个维度未计算，未用 0 代替。` : ''}</p></div>`;
}

// 每行只比较同一项数据。百分比统一用 100 作尺，其余用两人中较大的数。
// 只在两侧都有数据时绘制条形，避免把缺少记录误读为零。
function reportPairRow(label, glyph, mine, other, format, description = '') {
  const value = input => {
    const number = finiteReportNumber(input);
    return number == null || number < 0 || (format === reportPercent && number > 100) ? null : number;
  };
  const a = value(mine);
  const b = value(other);
  if (a == null && b == null) return '';
  const max = format === reportPercent ? 100 : Math.max(a, b);
  const both = a != null && b != null;
  function bar(n) {
    if (!both) return '<span></span>';
    const width = max ? n / max * 100 : 0;
    return '<i aria-hidden="true"><i style="width:' + width.toFixed(2) + '%"></i></i>';
  }
  function reading(side, n) {
    const text = n == null ? '没记录' : format(n);
    return '<strong' + (n == null ? ' class="is-missing"' : '') + ' aria-label="' + side +
      escapeHtml(label) + ' ' + escapeHtml(text) + '">' + escapeHtml(text) + '</strong>';
  }
  return '<div class="metric-pair"' + (description ? ' data-tip="' + escapeHtml(description) + '"' : '') + '>' +
    reading('你的', a) + bar(a) + '<span>' + reportGlyph(glyph) + escapeHtml(label) + '</span>' +
    bar(b) + reading('对方的', b) + '</div>';
}

function renderReportMetrics(metrics, messageStats = null) {
  const data = isPlainObject(metrics) ? metrics : {};
  const stats = messageStats || data.message_stats || {};
  const shares = reportMessageSharePair(stats.mine, stats.other);
  const activity = { ...data.activity };
  if (shares) {
    activity.my_message_percentage = shares.mine;
    activity.other_message_percentage = shares.other;
  }
  const { response = {}, structure = {}, media = {}, language = {}, emotion = {}, signals = {} } = data;
  const units = (unit, digits = 0) => n => reportNumber(n, digits) + ' ' + unit;
  const times = units('次');
  const chars = units('字', 1);
  const groups = [];
  const group = (id, title, source, rows, totals = [], tip = '') => {
    const pairRows = rows.map(([label, glyph, key, format, description]) =>
      reportPairRow(label, glyph, source?.['my_' + key], source?.['other_' + key], format, description)).join('');
    const facts = totals.map(([label, glyph, key, format]) => {
      const n = finiteReportNumber(source?.[key]);
      if (n == null || n < 0 || (format === reportPercent && n > 100)) return '';
      return '<div>' + reportGlyph(glyph) + '<span>' + label + '</span><b>' + escapeHtml(format(n)) + '</b></div>';
    }).join('');
    if (!pairRows && !facts) return;
    const notes = [tip, source?.measurement_rule, source?.confidence_reason, ...asArray(source?.limitations)]
      .map(plainReportNote).filter(Boolean);
    const note = notes.length ? '<details class="metric-notes"><summary>怎么算的</summary>' +
      [...new Set(notes)].map(text => '<p>' + escapeHtml(text) + '</p>').join('') + '</details>' : '';
    const legend = '<div class="metric-legend"><span>你</span><span>对方</span></div>';
    const html = (facts ? '<div class="metric-facts">' + facts + '</div>' : '') +
      (pairRows ? legend + pairRows : '') + note;
    groups.push({ id, title, html });
  };
  group('activity', '活跃度', activity, [
    ['消息占比', 'pie', 'message_percentage', reportPercent, '只看能分清发言人的消息'],
    ['发消息的天数', 'calendar', 'active_days', reportDays],
    ['每天发几条', 'bubble', 'average_messages_per_active_day', units('条', 1), '只算发过消息的日子'],
    ['每条平均字数', 'text', 'average_chars', chars],
  ], [
    ['聊天跨度', 'calendar', 'date_span_days', reportDays],
    ['双方都发过消息', 'pair', 'shared_active_days', reportDays],
    ['最长连续聊天', 'streak', 'longest_active_streak_days', reportDays],
    ['聊天天数占比', 'pie', 'active_day_coverage_percentage', reportPercent],
  ], '消息占比只算能分清发言人的消息。每天发几条只算各自发过消息的日子。');
  group('response', '回复', response, [
    ['回复率', 'bubble', 'reply_rate_percentage', reportPercent],
    ['一般多久回', 'clock', 'median_response_minutes', reportMinutes, '一半的回复在这个时间内发出'],
    ['当天回复', 'sun', 'same_day_reply_percentage', reportPercent],
    ['发出后没等到回复', 'hour', 'unanswered_message_rate_percentage', reportPercent],
    ['最长回复用时', 'clock', 'longest_response_hours', reportHours],
    ['九成回复用时', 'hour', 'p90_response_minutes', reportMinutes, '约九成的回复在这个时间内发出'],
  ], [
    ['最长聊天间隔', 'hour', 'longest_silence_hours', reportHours],
    ['间隔超过一天', 'calendar', 'silence_episode_count', times],
  ], '“一般多久回”表示一半的回复在这个时间内发出。偶尔回得慢，单看时间猜不出原因。');
  group('structure', '话题', structure, [
    ['先聊新话题', 'topic', 'topic_initiation_percentage', reportPercent],
  ], [
    ['聊过几次', 'dialogue', 'conversation_session_count', times],
    ['平均每次聊', 'dialogue', 'average_turns_per_session', units('轮', 1)],
    ['聊过的话题', 'hash', 'topic_count', units('个')],
    ['换话题', 'timeline', 'topic_switch_count', times],
    ['话题集中程度', 'pie', 'topic_concentration_percentage', reportPercent],
  ]);
  group('media', '消息类型', media, [
    ['图片', 'image', 'image'], ['语音', 'voice', 'voice'], ['链接', 'link', 'link'], ['动画表情', 'smile', 'sticker'],
  ].flatMap(([label, glyph, key]) => [
    [label, glyph, key + '_message_count', reportCount],
    [label + '占比', glyph, key + '_message_percentage', reportPercent],
  ]));
  group('language', '表达', language, [
    ['每百条提问', 'question', 'question_per_100_messages', units('条', 1)],
    ['每百条表情', 'smile', 'emoji_per_100_messages', units('个', 1)],
    ['平均回复字数', 'text', 'average_reply_length_chars', chars],
  ]);
  group('emotion', '情绪', emotion, [
    ['积极用词', 'smile', 'positive_message_count', reportCount],
    ['积极用词占比', 'smile', 'positive_message_percentage', reportPercent],
    ['消极用词', 'sad', 'negative_message_count', reportCount],
    ['消极用词占比', 'sad', 'negative_message_percentage', reportPercent],
    ['情绪变激烈', 'wave', 'emotional_escalation_count', times],
  ], [
    ['提到冲突', 'bolt', 'conflict_count', reportCount],
    ['提到和好', 'peace', 'repair_count', reportCount],
    ['尝试和好有用的比例', 'pie', 'repair_effectiveness_percentage', reportPercent],
  ]);
  group('signals', '相处细节', signals, [
    ['主动说自己的事', 'user', 'self_disclosure_count', times],
    ['具体安排', 'calendar', 'concrete_plan_count', times],
    ['表达喜欢', 'heart', 'affection_count', times],
    ['未来约定', 'flag', 'future_commitment_count', times],
    ['可能越界', 'alert', 'boundary_violation_count', times],
    ['主动问候', 'sun', 'check_in_count', times],
    ['提到的金额', 'money', 'explicit_money_amount', units(String(signals?.currency || ''), 2)],
    ['提到钱', 'money', 'explicit_money_mention_count', times],
  ], [], '金额只统计聊天中提到的数额，实际有没有转账要另行确认。');
  if (!groups.length) return '';
  const picker = groups.length < 2 ? '' : '<div class="metric-picker" role="group" aria-label="选择统计内容">' +
    groups.map(({id, title}, i) => '<button type="button" aria-pressed="' + (i === 0) + '" aria-controls="metric-' +
      id + '" data-metric-group="' + id + '">' + title + '</button>').join('') + '</div>';
  return picker + groups.map(({id, title, html}, i) =>
    '<section id="metric-' + id + '" class="metric-panel" aria-label="' + title + '"' + (i ? ' hidden' : '') +
    '>' + html + '</section>').join('');
}

function renderReportPatterns(patterns) {
  const items = Array.isArray(patterns) ? patterns : [];
  if (!items.length) return '<div class="empty-mini">当前记录暂未归纳出稳定的互动模式。</div>';
  return items.map(pattern => {
    const detail = plainReportNote(pattern?.description);
    const impact = plainReportNote(pattern?.possible_impact);
    return '<article class="report-pattern"><strong>'+escapeHtml(reportTextOrFallback(pattern?.label,'互动模式'))+'</strong>'+
      (detail ? '<p>'+escapeHtml(detail)+'</p>' : '')+(impact ? '<span>可能影响：'+escapeHtml(impact)+'</span>' : '')+
      reportConfidenceHtml(pattern)+reportRefs(pattern?.evidence_refs)+'</article>';
  }).join('');
}

function renderReportRisks(risks) {
  const source = isPlainObject(risks) ? risks : {};
  const items = Array.isArray(source.items) ? source.items : [];
  const flags = Array.isArray(source.safety_flags)
    ? source.safety_flags.filter((flag) => !['none', 'clear'].includes(String(flag?.severity || flag?.type || '').trim().toLowerCase()))
    : [];
  const safetyItems = [
    ...(Array.isArray(source.safety_items) ? source.safety_items : []),
    ...flags,
  ];
  if (String(source.level || 'none') === 'none' && !items.length && !safetyItems.length) return '<div class="report-risk-clear">当前材料未发现明确高风险证据。</div>';
  const renderRisk = (item) => {
    const value = typeof item === 'string' ? { text: item } : (isPlainObject(item) ? item : {});
    const title = reportTextOrFallback(value.title || value.label, '风险提示');
    const text = reportTextOrFallback(value.text || value.description, '当前记录未形成明确风险描述。');
    const action = value.recommended_action || value.recommendedAction || value.action || '';
    return `<article class="report-risk-item"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p>${action ? `<span>建议：${escapeHtml(action)}</span>` : ''}${reportConfidenceHtml(value)}${reportRefs(value.evidence_refs || value.evidenceRefs)}</article>`;
  };
  const safetyHtml = safetyItems.length
    ? `<article class="report-risk-item report-risk-flag"><strong>安全提示</strong><ul class="report-safety-list">${safetyItems.map((item) => {
      const value = typeof item === 'string' ? { text: item } : (isPlainObject(item) ? item : {});
      const text = reportTextOrFallback(value.text || value.description || value.title || value.label, '请结合现实情况保持谨慎。');
      const action = value.recommended_action || value.recommendedAction || value.action || '';
      return `<li>${escapeHtml(text)}${action ? ` 建议：${escapeHtml(action)}` : ''}${reportRefs(value.evidence_refs || value.evidenceRefs)}</li>`;
    }).join('')}</ul></article>`
    : '';
  return [...items.map((item) => renderRisk(item)), safetyHtml].join('');
}

function renderReportActions(actions) {
  return asArray(actions).map(action => {
    const value = typeof action === 'string' ? { text: action } : action || {};
    const title = String(value.title || value.text || value.reason || '后续建议');
    const detail = String(value.text || value.reason || '');
    const description = detail && detail !== title ? '<p>' + escapeHtml(detail) + '</p>' : '';
    return '<article class="next-action"><div><h4>' + escapeHtml(title) + '</h4>' + description +
      reportRefs(value.evidence_refs || value.evidenceRefs) +
      '</div><button type="button" class="report-link" data-action="report-action" data-report-action-title="' +
      escapeHtml(title + (description ? ' ' + detail : '')) + '">聊聊这条</button></article>';
  }).join('');
}

function communicationIcon(label) {
  if (/节奏|回复|回应|时间/.test(label)) return 'clock';
  if (/问|好奇/.test(label)) return 'question';
  if (/话题|开场/.test(label)) return 'topic';
  if (/感受|情绪|关心|安抚|支持|共情/.test(label)) return 'heart';
  if (/分布|占比/.test(label)) return 'pie';
  if (/安排|约定|计划/.test(label)) return 'calendar';
  if (/分歧|修复|冲突/.test(label)) return 'peace';
  if (/界限|边界/.test(label)) return 'shield';
  if (/长度|简洁|长短|字数/.test(label)) return 'text';
  if (/主动|互动|倾听|接话/.test(label)) return 'dialogue';
  return 'quote';
}

function renderReportCommunication(profile, people = {}) {
  const source = isPlainObject(profile) ? profile : {};
  const sides = ['my','other'].map((side,index) => {
    const person = people[side] || {};
    const name = person.name || (index ? '对方' : '你');
    const dimensions = asArray(source[side + '_style']?.dimensions).filter(isPlainObject);
    const tags = asArray(source[side + '_style_tags']).filter(t => typeof t === 'string' &&
      !dimensions.some(d => d.label === t) && !isReportMissingText(t));
    const avatar = renderSessionAvatar({displayName:name, avatar:/^data:image\//i.test(person.avatar) ? person.avatar : null}, 'report-avatar');
    const head = '<div class="style-person ' + side + '">' + avatar +
      '<div><strong data-tip="' + escapeHtml(name) + '">' + escapeHtml(name) + '</strong>' +
      (tags.length ? '<div class="style-tags">' + tags.map(t=>'<span>'+escapeHtml(t)+'</span>').join('') + '</div>' : '') +
      '</div></div>';
    return { side, name, dimensions, head };
  });
  const card = ({side, name, dimensions}, i) => {
    const item = dimensions[i];
    if (!item) return '';
    const label = item.label || '表达方式';
    const description = plainReportNote(item.description);
    const score = finiteReportNumber(item.score);
    const reason = item.observed ? '' : plainReportNote(item.confidence_reason);
    const refs = reportRefs(item.evidence_refs);
    return '<article class="style-card '+side+'" aria-label="'+escapeHtml(name+' · '+label)+'">' +
      '<div class="style-title">'+reportGlyph(communicationIcon(label))+'<h4>'+escapeHtml(label)+'</h4>'+
      (score == null ? '' : '<span class="style-score">'+reportNumber(score,0)+'</span>')+'</div>' +
      '<div class="style-text">'+(description ? '<p>'+escapeHtml(description)+'</p>' : '')+
      (reason && reason!==description ? '<small>'+escapeHtml(reason)+'</small>' : '')+'</div>'+refs+'</article>';
  };
  // 每对卡片共享标题、说明和原话的行高。某一侧缺项时保留所属列。
  const count = Math.max(...sides.map(s=>s.dimensions.length));
  const rows = Array.from({length:count},(_,i)=>'<div class="style-row">'+sides.map(s=>card(s,i)).join('')+'</div>');
  const note = plainReportNote(source.note);
  return '<div class="style-people">'+sides.map(s=>s.head).join('')+'</div>'+rows.join('')+
    (note ? '<p class="style-note">'+escapeHtml(note)+'</p>' : '');
}

function renderGrowthReview(review, fallback = '') {
  const source = isPlainObject(review) ? review : {};
  const strengths = asArray(source.strengths);
  const reflections = asArray(source.reflection_points || source.reflections);
  const nextSteps = asArray(source.next_steps || source.recommended_followups);
  const personLabel = { me: '你', other: '对方', both: '双方' };
  const strengthHtml = strengths.length
    ? `<section><h4>${reportGlyph('check')}做得好的地方</h4><ul>${strengths.map((item) => `<li>${item?.person ? `<b>${escapeHtml(personLabel[item.person] || item.person)}</b>` : ''}${escapeHtml(typeof item === 'string' ? item : item?.item || item?.text || REPORT_MISSING_TEXT)}${reportRefs(item?.evidence_refs)}</li>`).join('')}</ul></section>`
    : '';
  const reflectionHtml = reflections.length
    ? `<section><h4>${reportGlyph('bubble')}换个说法</h4><div class="growth-reflections">${reflections.map((item) => `<article><strong>${escapeHtml(item?.behavior || item?.title || item?.text || REPORT_MISSING_TEXT)}</strong>${item?.possible_impact ? `<p>可能影响：${escapeHtml(item.possible_impact)}</p>` : ''}${item?.alternative_action ? `<span>下次可以：${escapeHtml(item.alternative_action)}</span>` : ''}${reportRefs(item?.evidence_refs)}</article>`).join('')}</div></section>`
    : '';
  const nextHtml = nextSteps.length
    ? `<section><h4>${reportGlyph('flag')}下次可以试试</h4><ul>${nextSteps.map((item) => `<li>${escapeHtml(typeof item === 'string' ? item : item?.reason || item?.label || item?.text || REPORT_MISSING_TEXT)}</li>`).join('')}</ul></section>`
    : '';
  if (strengthHtml || reflectionHtml || nextHtml) return `${source.summary ? `<p>${escapeHtml(source.summary)}</p>` : ''}${strengthHtml}${reflectionHtml}${nextHtml}`;
  const text = (typeof review === 'string' ? review : review?.summary) || String(fallback || '').trim();
  return text ? `<p>${escapeHtml(text)}</p>` : `<div class="empty-mini">${REPORT_MISSING_TEXT}</div>`;
}

const reportUpdates = new Map();
function paintUpdateButton(session) {
  const button = $('updateAnalysis');
  if (!button) return;
  const pending = reportUpdates.has(session);
  button.disabled = pending || !getSessionSourceReference(session) || !session?.analysisSnapshotId;
  button.setAttribute('aria-busy',String(pending));
  const rebuild=$('rebuildGlobalReport');
  if (rebuild) rebuild.disabled=button.disabled;
  const state=reportUpdates.get(session);
  button.textContent = state?.label || '补入记录';
  button.dataset.tip = pending ? button.textContent : '手动添加消息或粘贴新的聊天文本。';
  const meter=$('updateMeter'),bar=$('updateProgress'),count=$('updateCount');
  if (meter && bar && count) {
    meter.hidden=!pending;
    const {current,total}=state?.details || {};
    if (total>0 && Number.isInteger(current)) {
      const unit=state.stage==='segments'?'段聊天':state.stage==='transcribing'?'条语音':state.stage==='decrypting'?'个数据库':'项报告内容';
      bar.max=total;
      bar.value=current;
      count.textContent=current+' / '+total;
      meter.dataset.tip='已完成 '+current+' / '+total+' '+unit;
    } else {
      bar.removeAttribute('value');
      count.textContent='';
      meter.dataset.tip=button.textContent;
    }
    bar.setAttribute('aria-valuetext',meter.dataset.tip);
  }
  const patch=$('openRecordPatch');
  if (patch) patch.disabled=button.disabled;
}
function reportUpdateProgress(packet) {
  const {sessionId,sourceVersionId,analysisSnapshotId,stage,added,message}=packet;
  const session=state.sessions.find(item=>item.serverSessionId===sessionId &&
    item.sourceVersionId===sourceVersionId && item.analysisSnapshotId===analysisSnapshotId);
  // 记录可引用的时刻由本机保存成功决定，与报告进度、重连和重试无关。
  if (stage==='records-ready') {
    if (session && state.chat.sessionRecordId===session.id) {
      if (typeof ChatQuotes!=='undefined') ChatQuotes.refresh(state.chat);
      if (typeof ChatCharts!=='undefined') ChatCharts.refresh(session);
    }
    return;
  }
  if (stage==='voice-choice' && (!reportUpdates.has(session) ||
      state.selectedSessionId!==session.id || state.view!=='report')) {
    void window.xuanwoApp.cancelRecordRefresh(packet);
    return;
  }
  if (!reportUpdates.has(session)) return;
  const labels={scanning:'扫描中…',rescanning:'复扫中…','decrypt-keys':'读取中…',decrypting:'读取中…',
    'voice-choice':'选择语音',transcribing:'转写中…',segments:'分段阅读…',analyzing:'分析中…',revising:'修订中…',
    reconnecting:'重连中…',repairing:'补全中…'};
  const prev=reportUpdates.get(session);
  const label=stage==='sections'?prev.label:labels[stage] || '读取中…';
  const details=['sections','transcribing','decrypting','segments'].includes(stage)?packet.details:
    ['reconnecting','repairing'].includes(stage)?prev.details:undefined;
  reportUpdates.set(session,{stage,label,details});
  window.RecordUpdate?.voiceProgress?.(session,packet);
  if (state.selectedSessionId===session.id && state.view==='report') {
    paintUpdateButton(session);
    if (stage==='reconnecting' && message) showToast(message);
    if (stage==='analyzing' && added && !$('recordDialog')?.open) showToast('发现 '+added+' 条新消息，正在更新报告');
  }
}
window.rebuildGlobalReport=()=>updateSelectedReport(undefined,true);
window.recheckReportUpdate=session=>state.selectedSessionId===session?.id && updateSelectedReport(undefined,false,true);
async function updateSelectedReport(patch,rebuild=false,recheck=false) {
  const session = state.sessions.find(s=>s.id===state.selectedSessionId);
  const ref = getSessionSourceReference(session);
  if (!ref || session.analysisStatus !== 'completed' || reportUpdates.has(session)) return;
  const analysisSnapshotId = session.analysisSnapshotId;
  $('updateNotice')?.hidePopover();
  reportUpdates.set(session,{label:recheck?'复核中…':rebuild?'分析中…':patch?'读取中…':'读取中…',stage:rebuild||recheck?'analyzing':patch?'':'decrypt-keys'});
  paintUpdateButton(session);
  try {
    const data = await window.xuanwoApp.updateAnalysis({...ref, analysisSnapshotId, notificationAvatar:session.avatar, userSupplement:session.userSupplement, rebuild, recheck, ...(patch ? {patch}: {})});
    if (!state.sessions.includes(session) || session.analysisSnapshotId !== analysisSnapshotId ||
        session.sourceVersionId !== ref.sourceVersionId || data.status === 'cancelled') return;
    if (data.status === 'unchanged') {
      if (state.selectedSessionId!==session.id || state.view!=='report') return;
      if (window.RecordUpdate) return window.RecordUpdate.notice(session,data);
      return showToast('已复扫，本机可读记录没有新增');
    }
    if (data.status !== 'completed' || data.sessionId !== ref.sessionId) return;
    Object.assign(session, {sourceVersionId:data.sourceVersionId, messageCount:data.count, localStats:data.localStats,
      voiceTranscription:data.voiceTranscription,
      report:{}, chatSummary:null, chatSuggestions:[], chatLastEventId:'', analysisTaskId:'', analysisOperationId:''});
    completeAnalysisTask(session, {answer:data.answer, result:data.result, analysis_snapshot_id:data.analysisSnapshotId});
    saveUserSessions();
    if (state.selectedSessionId === session.id && state.view === 'chat') {
      if (typeof ChatQuotes!=='undefined') ChatQuotes.close();
      if (typeof ChatCharts!=='undefined') ChatCharts.refresh(session);
      state.chat.nextReport=data.analysisSnapshotId;
      state.chat.nextRecords=data.recordVersion;
      state.chat.sameRecords=recheck;
      if (!state.chat.awaitingReply) {
        stopChatStreamForUi();
        ensureChatStateForSession(session);
        void ensureChatConnection(session);
      }
    }
    renderCurrentView();
    showToast(recheck ? (data.revision?.missing?.length?'复核后仍有遗漏，详情见近期动态':data.revision?.changed?.length?'复核完成，已修订 '+data.revision.changed.length+' 个报告板块':'复核完成，未改动原有判断') :
      rebuild?'已用全部记录重新分析':data.restoredQuotes && !data.added
      ? '已补全 '+data.restoredQuotes+' 条引用，报告已更新'
      : (data.keptHistory?'保留原记录，已追加 ':patch?'已补入 ':'已同步 ') + data.added + ' 条消息' +
        (data.revision ? (data.revision.missing?.length?'，部分内容未修订，可在近期动态复核':data.revision.changed.length?'，已修订 '+data.revision.changed.length+' 个报告板块':'，已更新近期动态和统计，其他板块未改动') :
          (data.reusedSegments?'，复用 '+data.reusedSegments+' 段历史分析':'')+'，报告已更新'));
    return true;
  } catch(error) {
    if (patch) throw error;
    showToast(error.message || '更新失败，已保留原报告');
  }
  finally {
    window.RecordUpdate?.closeVoice?.(session);
    reportUpdates.delete(session);
    if (state.selectedSessionId === session.id) paintUpdateButton(session);
  }
}

function renderReport() {
  const session = state.sessions.find(item => item.id === state.selectedSessionId);
  const pending = Boolean(session?.analysisStatus && session.analysisStatus !== 'completed');
  const ready = Boolean(session && !pending);
  $('editReportNotes').hidden=!session;
  $('reportView').classList.toggle('is-ready', ready);
  $('reportEmpty').classList.toggle('hidden', Boolean(session));
  $('reportPending').classList.toggle('hidden', !pending);
  $('reportContent').classList.toggle('hidden', !ready);
  if (!ready) {
    $('reportSupportAnswer').classList.add('hidden');
    $('reportMeta').textContent = session?.remarkName || session?.displayName || '尚未选择会话';
    $('reportDate').textContent = '';
    $('reportFaces').replaceChildren();
    if (pending) renderPendingReport(session);
    return;
  }
  paintUpdateButton(session);
  ReportReader.render(session);
}

function toggleInvestmentEvidence() {
  state.investmentEvidenceOpen = !state.investmentEvidenceOpen;
  const panel = $('investmentEvidence');
  const button = document.querySelector('[data-action="investment-evidence"]');
  panel?.classList.toggle('hidden', !state.investmentEvidenceOpen);
  button?.setAttribute('aria-expanded', String(state.investmentEvidenceOpen));
  if (button) button.textContent = state.investmentEvidenceOpen ? '\u6536\u8d77\u4f9d\u636e' : '\u5c55\u5f00\u4f9d\u636e';
}

function selectSession(id) {
  const session = state.sessions.find((item) => item.id === id);
  if (!session) return;
  if (hydrateHistoricalSession(session)) saveUserSessions();
  ReportReader.reset();
  state.selectedSessionId = id;
  state.investmentEvidenceOpen = false;
  setView('report');
  document.querySelector('.view-stack')?.scrollTo?.({ top: 0, behavior: 'instant' });
}

let editingSession;
function showSessionNotes(id) {
  const session=state.sessions.find(item=>item.id===id);
  if (!session || $('sessionNotesDialog').open) return;
  editingSession=session;
  $('sessionNotesFace').innerHTML=renderSessionAvatar(session,'session-card-avatar');
  $('sessionNotesOriginal').textContent='原名称 · '+(session.displayName || '未命名会话');
  $('sessionRemark').value=session.remarkName || '';
  $('sessionRemark').placeholder=session.displayName || '留空使用原名';
  $('sessionSupplement').value=session.userSupplement || '';
  $('sessionRebuild').checked=false;
  $('sessionRebuildChoice').hidden=!getSessionSourceReference(session) ||
    session.analysisStatus!=='completed' || reportUpdates.has(session);
  $('sessionNotesError').hidden=true;
  updateNotesForm();
  $('sessionNotesDialog').showModal();
  $('sessionRemark').select();
}
function updateNotesForm() {
  $('sessionSupplementCount').textContent=$('sessionSupplement').value.length+' / 4000';
  $('sessionNotesSave').textContent=$('sessionRebuild').checked?'保存并分析':'保存';
}
function saveSessionNotes(event) {
  event.preventDefault();
  const item=editingSession;
  const error=message=>{
    $('sessionNotesError').textContent=message;
    $('sessionNotesError').hidden=false;
  };
  if (!item || !state.sessions.includes(item)) return error('会话已变化，请重新打开。');
  const rebuild=$('sessionRebuild').checked;
  if (rebuild && (reportUpdates.has(item) || item.analysisStatus!=='completed' || !getSessionSourceReference(item))) {
    return error('当前无法重新分析，请先取消勾选并保存备注。');
  }
  const previous={remarkName:item.remarkName,userSupplement:item.userSupplement};
  item.remarkName=$('sessionRemark').value.trim();
  item.userSupplement=$('sessionSupplement').value.trim();
  try { saveUserSessions(); }
  catch {
    Object.assign(item,previous);
    return error('本机保存失败，请检查可用空间后重试。');
  }
  $('sessionNotesDialog').close();
  if (item.serverSessionId) {
    void window.xuanwoApp.updateAdvisorNotes({
      supplementChanged:previous.userSupplement!==item.userSupplement,
      sessionId:item.serverSessionId,remarkName:item.remarkName,supplement:item.userSupplement,
    }).catch(()=>showToast('备注已保存，请重新打开军师以同步补充'));
  }
  if (rebuild && (state.view!=='report' || state.selectedSessionId!==item.id)) selectSession(item.id);
  else renderCurrentView({preserveScroll:true});
  if (rebuild) void updateSelectedReport(undefined,true);
  else showToast('会话备注已保存');
}

function openDeleteModal(id) {
  const session = state.sessions.find((item) => item.id === id);
  if (!session) return;
  state.deleteSessionId = id;
  $('confirmMessage').textContent = session.deletePrompt || `这段会话里有你们共同留下的对话和当时的心情。删除后，漩涡将不再保留这份分析记录。你确定已经不需要它了吗？`;
  $('confirmDelete').disabled = true;
  $('confirmDelete').innerHTML = '<span id="deleteCountdown">5</span> 秒后删除';
  $('confirmModal').classList.remove('hidden');
  clearInterval(state.deleteTimer);
  let seconds = 5;
  state.deleteTimer = setInterval(() => {
    seconds -= 1;
    $('confirmDelete').innerHTML = seconds > 0 ? `<span id="deleteCountdown">${seconds}</span> 秒后删除` : '确认删除';
    if (seconds <= 0) {
      clearInterval(state.deleteTimer);
      state.deleteTimer = null;
      $('confirmDelete').disabled = false;
    }
  }, 1000);
}

function closeDeleteModal() {
  clearInterval(state.deleteTimer);
  state.deleteTimer = null;
  state.deleteSessionId = null;
  $('confirmModal').classList.add('hidden');
}

function applyConfirmedWechatSessionDeletion(deletingId) {
  const deletingSession = state.sessions.find(session => session.id === deletingId);
  const sourceId = deletingSession?.serverSessionId;
  const deletedIds = new Set(state.sessions.filter(session => session.id === deletingId
    || (sourceId && session.serverSessionId === sourceId)).map(session => session.id));
  if (deletedIds.has(state.chat.sessionRecordId)) {
    stopChatStreamForUi();
    state.chat = createChatStateForSession(null);
    $('chatMessages')?.replaceChildren();
    $('chatInput').value = '';
  }
  if (deletedIds.has(state.echo.sessionRecordId)) {
    stopEchoStreamForUi();
    state.echo = createEchoStateForSession(null);
    clearEchoPreview();
    $('echoMessages')?.replaceChildren();
    $('echoInput').value = '';
    $('echoContactName').textContent = $('echoContactName').dataset.tip = '';
  }
  state.sessions = state.sessions.filter(session => !deletedIds.has(session.id));
  for (const id of deletedIds) {
    state.previewRequestBodies.delete(id);
    state.previewRequestBodies.delete(`${id}:support`);
  }
  if (sourceId) {
    state.debugEvents = state.debugEvents.filter(event => (event.payload?.server?.sessionId || event.payload?.sessionId) !== sourceId);
    state.debugEventKeys = state.debugEvents.map(event => getDebugEventFingerprint(event.payload));
    saveUserDebugEvents();
  }
  saveUserSessions();
  if (deletedIds.has(state.selectedSessionId)) state.selectedSessionId = null;
}

async function deleteSelectedSession() {
  if (!state.deleteSessionId) return;
  const deletingId = state.deleteSessionId;
  const session = state.sessions.find((item) => item.id === deletingId);
  const serverSessionId = String(session?.serverSessionId || '').trim();
  if (!session || !serverSessionId) {
    showToast('当前会话缺少本地资料引用，请重新导出后再试');
    return;
  }
  const confirmButton = $('confirmDelete');
  if (confirmButton) confirmButton.disabled = true;
  try {
    const deletion = await window.xuanwoApp.deleteWechatSession({ sessionId: serverSessionId });
    if (deletion?.deleted !== true || deletion.sessionId !== serverSessionId) throw new Error('本地存储未确认删除，请重试');
    applyConfirmedWechatSessionDeletion(deletingId);
    if (!state.selectedSessionId) ReportReader.clear();
    closeDeleteModal();
    setView('sessions');
    showToast('会话及对应的本地聊天资料已删除');
  } catch (error) {
    if (confirmButton) confirmButton.disabled = false;
    showToast(error.message || '本地删除失败，请稍后重试');
    return;
  }
}

async function openLocalProfile() {
  state.user = { id: 'local', email: 'local', nickname: '漩涡用户' };
  let settings = null;
  try { settings = await window.xuanwoApp.getAiSettings(); } catch (error) {
    showToast(error.message || '本地配置读取失败，请到设置页重新保存');
  }
  if (settings) state.user.nickname = settings.nickname;
  state.aiSettings = settings;
  state.sourceStoreAvailable = true;
  showApp();
  const needsKey = settings?.baseUrl && !settings.baseUrl.startsWith('http:') && !settings.hasApiKey;
  if (!settings?.baseUrl || !settings?.model || needsKey) setView('settings');
}

function maskSettingsKey() {
  $('settingsApiKey').type = 'password';
  $('toggleKey').setAttribute('aria-label', '显示密钥');
  $('toggleKey').setAttribute('aria-pressed', 'false');
}

let modelLookup=0, listedModels=[], connectionCheck=0;
function clearConnectionCheck() {
  connectionCheck++;
  const button=$('settingsTestConnection');
  button.disabled=false;
  button.removeAttribute('aria-busy');
  $('settingsMessage').textContent='';
}
function currentApiDraft() {
  return {
    baseUrl:$('settingsBaseUrl').value.trim(),
    model:$('settingsModel').value.trim(),
    apiKey:$('settingsApiKey').value.trim(),
    clearApiKey:$('settingsClearApiKey').checked,
    useSystemProxy:$('settingsSystemProxy').checked,
  };
}
function resetModelLookup() {
  modelLookup++;
  listedModels=[];
  if ($('modelPicker').open) $('modelPicker').close();
  $('modelOptions').replaceChildren();
  $('settingsFetchModels').disabled=false;
  $('settingsFetchModels').removeAttribute('aria-busy');
  $('settingsFetchLabel').textContent='获取可用模型';
}

function renderModelOptions(limit=100) {
  const query=$('modelSearch').value.trim().toLowerCase();
  const visible=listedModels.filter(id=>id.toLowerCase().includes(query));
  const current=$('settingsModel').value.trim();
  const list=$('modelOptions');
  $('modelCount').textContent=query ? visible.length+' / '+listedModels.length : listedModels.length+' 个';
  list.replaceChildren();
  if (!visible.length) {
    const empty=document.createElement('p');
    empty.textContent='没有匹配的模型，试试其他关键词';
    list.append(empty);
  }
  for (const id of visible.slice(0,limit)) {
    const option=document.createElement('button');
    option.type='button';
    option.textContent=id;
    if (id===current) option.setAttribute('aria-current','true');
    option.addEventListener('click',()=>{
      clearConnectionCheck();
      $('settingsModel').value=id;
      $('modelPicker').close();
      $('settingsModel').focus();
      $('settingsMessage').textContent=id===state.aiSettings?.model ? '' : '已选择模型，保存设置后生效';
      $('settingsMessage').classList.add('ok');
    });
    list.append(option);
  }
  if (visible.length>limit) {
    const more=document.createElement('button');
    more.type='button';
    more.className='model-more';
    more.textContent='显示更多';
    more.addEventListener('click',()=>{
      renderModelOptions(limit+100);
      list.children[limit]?.focus();
    });
    list.append(more);
  }
  if (limit===100) list.scrollTop=0;
}

async function fetchSettingsModels() {
  if ($('settingsFetchModels').disabled) return;
  clearConnectionCheck();
  const revision=++modelLookup;
  const button=$('settingsFetchModels');
  button.disabled=true;
  button.setAttribute('aria-busy','true');
  $('settingsFetchLabel').textContent='获取中…';
  $('settingsMessage').textContent='';
  $('settingsMessage').classList.remove('ok');
  maskSettingsKey();
  try {
    const models=await window.xuanwoApp.listAiModels({
      baseUrl:$('settingsBaseUrl').value.trim(),
      apiKey:$('settingsApiKey').value.trim(),
      clearApiKey:$('settingsClearApiKey').checked,
      useSystemProxy:$('settingsSystemProxy').checked,
    });
    if (revision!==modelLookup) return;
    listedModels=models;
    const current=models.indexOf($('settingsModel').value.trim());
    if (current>0) listedModels.unshift(...listedModels.splice(current,1));
    $('modelSearch').value='';
    renderModelOptions();
    $('modelPicker').showModal();
    $('modelSearch').focus();
  } catch (error) {
    if (revision===modelLookup) $('settingsMessage').textContent=error.message || '获取模型失败，请稍后重试';
  } finally {
    if (revision===modelLookup) {
      button.disabled=false;
      button.removeAttribute('aria-busy');
      $('settingsFetchLabel').textContent='获取可用模型';
    }
  }
}

function fillSettingsForm() {
  resetModelLookup();
  maskSettingsKey();
  $('clearKeyLabel').classList.toggle('hidden', !state.aiSettings?.hasApiKey);
  clearConnectionCheck();
  $('settingsNickname').value = state.user?.nickname || '';
  $('settingsBaseUrl').value = state.aiSettings?.baseUrl || '';
  $('settingsSystemProxy').checked=state.aiSettings?.useSystemProxy!==false;
  $('settingsModel').value = state.aiSettings?.model || '';
  $('settingsApiKey').value = '';
  $('settingsApiKey').placeholder = state.aiSettings?.hasApiKey ? '已保存，留空则保留原 Key' : '填写 API Key';
  $('settingsKeyStatus').textContent = state.aiSettings?.hasApiKey ? 'Key 已加密保存；更换 API 地址需重填或清除旧 Key。' : '尚未保存 Key。本机 HTTP 服务可留空。';
  $('settingsClearApiKey').checked = false;
}

async function saveSettingsFromForm(event) {
  event.preventDefault();
  resetModelLookup();
  clearConnectionCheck();
  $('settingsSave').disabled = true;
  $('settingsMessage').classList.remove('ok');
  try {
    state.aiSettings = await window.xuanwoApp.saveAiSettings({
      nickname: $('settingsNickname').value.trim(),
      ...currentApiDraft(),
    });
    state.user.nickname = state.aiSettings.nickname;
    updateUserIdentity();
    fillSettingsForm();
    $('settingsMessage').textContent = '设置已保存到本机';
    $('settingsMessage').classList.add('ok');
    showToast('本地 API 设置已保存');
  } catch (error) {
    $('settingsMessage').textContent = error.message || '保存失败，请重试';
  } finally {
    // 密钥不留在页面状态或表单中。
    maskSettingsKey();
    $('settingsApiKey').value = '';
    $('settingsSave').disabled = false;
  }
}

async function testAiDraft() {
  const button=$('settingsTestConnection'),status=$('settingsMessage');
  if (button.disabled || $('settingsSave').disabled || $('settingsForm').reportValidity?.()===false) return;
  resetModelLookup();
  maskSettingsKey();
  const revision=++connectionCheck;
  button.disabled=true;
  button.setAttribute('aria-busy','true');
  status.classList.remove('ok');
  status.textContent='正在测试当前连接…';
  try {
    const draft=currentApiDraft(),saved=state.aiSettings;
    const changed=draft.baseUrl!==saved?.baseUrl || draft.model!==saved?.model ||
      draft.useSystemProxy!==saved?.useSystemProxy || draft.apiKey || draft.clearApiKey;
    const result=await window.xuanwoApp.testAiConnection(draft);
    if (revision!==connectionCheck) return;
    status.textContent=changed?'模型可以回复，尚未保存':result.message;
    status.classList.add('ok');
  } catch (error) {
    if (revision===connectionCheck) status.textContent=error.message || '连接失败，请检查设置';
  } finally {
    if (revision===connectionCheck) {
      button.disabled=false;
      button.removeAttribute('aria-busy');
    }
  }
}

function toggleShareMode() {
  const hasReport = state.selectedSessionId && state.sessions.some((session) => session.id === state.selectedSessionId);
  if (!hasReport) {
    showToast('完成一次分析后才能分享报告');
    return;
  }
  document.body.classList.toggle('share-mode');
  showToast(document.body.classList.contains('share-mode') ? '已进入截图模式，再次点击可退出' : '已退出截图模式');
}

async function runSupportAiAction(action) {
  const session = state.sessions.find((item) => item.id === state.selectedSessionId);
  if (!session || session.analysisStatus !== 'completed') {
    showToast('完成一次分析后才能使用这个功能');
    return;
  }
  const sourceReference = getSessionSourceReference(session);
  if (!sourceReference) {
    showToast('当前会话没有可用的本地聊天资料，请重新导出');
    return;
  }

  const requestId = ++state.aiRequestSequence;
  const userEmail = state.user?.email || '';
  const instruction = action === 'reply-help'
    ? '请根据聊天记录和用户的表达习惯，帮助用户拟写 3 个可直接发送的回复版本。结合用户的真实目的和关系状态，分别给出自然、克制、有分寸的表达，并简要说明每个版本适合的场景。'
    : '请根据聊天记录，先理解用户此刻的情绪，再给出温柔、具体、不过度煽情的安慰与陪伴建议。请让用户感到被理解，并给出今天可以做的一小步。';
  showToast(action === 'reply-help' ? '正在生成帮助回复' : '正在生成安慰陪伴建议');

  try {
    const response = await window.xuanwoApp.analysisChat({
      operationId: `support-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      ...sourceReference,
      instruction,
      userSupplement: session.userSupplement || '',
      metadata: {
        accountName: session.accountDisplayName,
        sessionName: session.displayName,
        myName: session.accountDisplayName,
        otherName: session.displayName,
      },
    });
    if (requestId !== state.aiRequestSequence || userEmail !== state.user?.email) return;
    const answer = String(response?.answer || '').trim();
    if (!answer) throw new Error('AI 服务没有返回 AI 建议');
    const supportPreview = Boolean(response?.preview);
    if (supportPreview) {
      state.previewRequestBodies.set(`${session.id}:support`, answer);
      session.report = { ...(session.report || {}), supportPreview: true };
    } else {
      session.report = { ...(session.report || {}), supportAnswer: answer, supportPreview: false };
    }
    session.updatedAt = Date.now();
    saveUserSessions();
    renderCurrentView();
    setView('report');
    showToast(action === 'reply-help' ? '帮助回复已生成' : '安慰陪伴建议已生成');
  } catch (error) {
    if (requestId !== state.aiRequestSequence || userEmail !== state.user?.email) return;
    if (isAiConfigurationError(error)) {
      showAiSettings();
      showToast('请到设置页检查 API Key、模型权限与服务商余额');
      return;
    }
    showToast(getAiErrorMessage(error));
  }
}

function formatDate(timestamp) {
  if (!timestamp) return '刚刚';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '刚刚';
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric' });
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
}

async function handleReportAction(button) {
  const prompt = String(button.dataset.reportActionTitle || '').trim();
  if (!prompt || state.view !== 'report') return;
  const input = $('chatInput');
  if (input.value.trim() && state.chat.sessionRecordId === state.selectedSessionId) {
    const {selectedSessionId,chat}=state;
    const draft=input.value;
    const replace=await window.askDecision({
      title:'替换当前草稿？',icon:'ico-edit',
      detail:'漩涡聊聊里还有未发送的文字。替换后会填入这条建议，原草稿将被覆盖。',
      action:'替换草稿',back:'保留草稿',
    });
    if (!replace || state.view!=='report' || selectedSessionId!==state.selectedSessionId ||
        chat!==state.chat || input.value!==draft) return;
  }
  void openChatForSelectedSession();
  if (state.view !== 'chat') return;
  input.value = ('我想具体聊聊这条建议。\n' + prompt).slice(0, input.maxLength);
  state.chat.lastSuggestionId = '';
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function handleClick(event) {
  if (event.target.closest('#closeEvidence, #closeEvidenceBottom') || event.target === $('evidenceModal')) {
    closeReportEvidence();
    return;
  }
  if (event.target.closest('#closeDebugData, #closeDebugDataBottom') || event.target === $('debugDataModal')) {
    closeDebugDataModal();
    return;
  }
  if (event.target.closest('#copyDebugData')) {
    void copyDebugData();
    return;
  }
  const evidenceButton = event.target.closest('[data-report-evidence-ref]');
  if (evidenceButton) {
    void openReportEvidence(evidenceButton.dataset.reportEvidenceRef);
    return;
  }
  const userMenuActionButton = event.target.closest('[data-user-menu-action]');
  if (userMenuActionButton) {
    handleUserMenuAction(userMenuActionButton.dataset.userMenuAction);
    return;
  }
  if (event.target.closest('#userMenuButton')) {
    toggleUserMenu();
    return;
  }
  const viewButton = event.target.closest('[data-view]');
  if (viewButton) {
    setView(viewButton.dataset.view);
    return;
  }
  const actionButton = event.target.closest('[data-action]');
  if (actionButton) {
    const action = actionButton.dataset.action;
    if (action === 'reset-search') {
      $('sessionSearch').value = '';
      renderSessions();
      $('sessionSearch').focus();
      return;
    }
    if (action === 'report-action') {
      void handleReportAction(actionButton);
      return;
    }
    if (action === 'new-analysis') {
      openTextImport();
      return;
    }
    if (action === 'open-chat') {
      void openChatForSelectedSession();
      return;
    }
    if (action === 'open-echo') {
      openEchoForSelectedSession();
      return;
    }
    if (action === 'retry-analysis') {
      retrySelectedAnalysis();
      return;
    }
    if (action === 'cancel-analysis') {
      void cancelSelectedAnalysis();
      return;
    }
    if (action === 'close-import') {
      closeEmbeddedImport();
      return;
    }
    if (action === 'timeline-view') {
      state.timelineView = state.timelineView === 'line' ? 'list' : 'line';
      ReportReader.timelineMode();
      return;
    }
    if (action === 'investment-evidence') {
      toggleInvestmentEvidence();
      return;
    }
    if (action === 'reply-help') {
      void runSupportAiAction(action);
      return;
    }
    if (action === 'comfort-help') {
      void runSupportAiAction(action);
      return;
    }
  }
  const openButton = event.target.closest('[data-open-session]');
  if (openButton) {
    selectSession(openButton.dataset.openSession);
    return;
  }
  const moreButton = event.target.closest('[data-session-more]');
  if (moreButton) {
    const menu=moreButton.parentElement.querySelector('.session-menu');
    document.querySelectorAll('.session-menu').forEach(item=>{ if (item!==menu) item.classList.add('hidden'); });
    menu.classList.toggle('hidden');
    return;
  }
  const notesButton=event.target.closest('[data-session-notes]');
  if (notesButton) {
    notesButton.closest('.session-menu').classList.add('hidden');
    showSessionNotes(notesButton.dataset.sessionNotes);
    return;
  }
  const deleteButton = event.target.closest('[data-session-delete]');
  if (deleteButton) {
    document.querySelectorAll('.session-menu').forEach((menu) => menu.classList.add('hidden'));
    openDeleteModal(deleteButton.dataset.sessionDelete);
    return;
  }
  const echoPurpose = event.target.closest('[data-echo-purpose]');
  if (echoPurpose) {
    handleEchoPurposeSelection(echoPurpose);
    return;
  }
  const echoContinuity = event.target.closest('[data-echo-continuity]');
  if (echoContinuity) {
    handleEchoContinuitySelection(echoContinuity);
    return;
  }
  if (event.target.closest('#echoToContinuityButton, #echoChangePracticeButton')) {
    changeEchoPractice();
    return;
  }
  if (event.target.closest('#echoBackToPurposeButton')) {
    selectEchoRecord(state.echo.simulationSessionId);
    return;
  }
  if (event.target.closest('#echoResumeButton')) {
    void resumeEchoSession();
    return;
  }
  if (event.target.closest('#echoConfirmButton')) {
    void startEchoSession();
    return;
  }
  if (event.target.closest('#echoDeleteSessionButton, #echoPanelDelete')) {
    void deleteEchoSession();
    return;
  }
  if (event.target.closest('#echoCancelButton')) {
    cancelEchoReply();
    return;
  }
  if (event.target.closest('#echoRetryButton')) {
    retryEchoReply();
    return;
  }
  if (event.target.closest('#echoSaveSettingsButton')) {
    void saveEchoSettings();
    return;
  }
  const echoSuggestion = event.target.closest('[data-echo-suggestion]');
  if (echoSuggestion) {
    handleEchoSuggestionClick(echoSuggestion);
    return;
  }
  const echoCopy = event.target.closest('[data-echo-copy-id]');
  if (echoCopy) {
    void copyEchoDraft(echoCopy);
    return;
  }
  const suggestionButton = event.target.closest('[data-chat-suggestion]');
  if (suggestionButton) {
    state.chat.lastSuggestionId = String(suggestionButton.dataset.chatSuggestionId || '');
    const input = $('chatInput');
    if (input) {
      input.value = suggestionButton.dataset.chatSuggestion || suggestionButton.textContent || '';
      input.focus();
    }
  }
}

function bindChatResizing() {
  const key = 'xuanwo-chat-layout-v2';
  const saved = readJson(key, {});
  const settings = isPlainObject(saved) ? saved : {};
  function remember() {
    try { writeJson(key, settings); } catch { /* 存储已满时仍可调整当前窗口。 */ }
  }

  const panel = $('chatContextPanel');
  const layout = $('chatLayout');
  const restore = $('chatSummaryRestore');
  function toggleSummary(hide) {
    panel.classList.toggle('hidden', hide);
    restore.classList.toggle('hidden', !hide);
    settings.hidden = hide;
  }
  toggleSummary(settings.hidden === true);
  restore.addEventListener('click', () => {
    toggleSummary(false);
    remember();
    $('chatSummaryResize').focus({ preventScroll: true });
  });

  function bindGrip(handle, target, pref, side = false) {
    const size = side ? 'offsetWidth' : 'offsetHeight';
    const axis = side ? 'clientX' : 'clientY';
    const increase = side ? 'ArrowLeft' : 'ArrowUp';
    const decrease = side ? 'ArrowRight' : 'ArrowDown';
    const style = side ? layout.style : target.style;
    const property = side ? '--summary-width' : '--composer-height';
    let drag;
    function display(value) {
      if (value) style.setProperty(property, value + 'px');
      else style.removeProperty(property);
      if (!side) target.classList.toggle('is-sized', !!value);
    }
    function revert() {
      const value = settings[pref];
      display(Number.isFinite(value) && value > 0 ? value : 0);
    }
    function resize(value, commit) {
      if (side && commit && value < 100) {
        revert();
        toggleSummary(true);
        restore.focus({ preventScroll: true });
      } else {
        // 侧栏拖动中跟随鼠标。松手后留出最小阅读宽度，实际最大宽高由布局限制。
        display(Math.max(side && commit ? 190 : 1, Math.round(value)));
        if (commit) settings[pref] = target[size];
      }
      if (commit) remember();
    }
    function reset() {
      delete settings[pref];
      revert();
      remember();
    }
    revert();
    handle.addEventListener('pointerdown', event => {
      if (drag || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      drag = { id:event.pointerId, start:event[axis], initial:target[size] };
    });
    handle.addEventListener('pointermove', event => {
      if (event.pointerId !== drag?.id) return;
      resize(drag.initial + drag.start - event[axis], false);
    });
    handle.addEventListener('pointerup', event => {
      if (event.pointerId !== drag?.id) return;
      const { initial, start } = drag;
      drag = null;
      if (Math.abs(start - event[axis]) < 3) revert();
      else resize(initial + start - event[axis], true);
    });
    handle.addEventListener('lostpointercapture', () => {
      if (drag) revert();
      drag = null;
    });
    handle.addEventListener('dblclick', reset);
    handle.addEventListener('keydown', event => {
      if (drag) return;
      const px = target[size];
      const values = { [increase]: px + 20, [decrease]: side && px <= 190 ? 0 : px - 20,
        Home: target.parentElement[size], End: 0 };
      if (event.key === 'Enter') reset();
      else if (Object.hasOwn(values, event.key)) resize(values[event.key], true);
      else return;
      event.preventDefault();
    });
    if (window.ResizeObserver) new ResizeObserver(() => {
      if (!target[size]) return;
      handle.setAttribute('aria-valuemax', String(target.parentElement[size]));
      handle.setAttribute('aria-valuenow', String(target[size]));
      handle.setAttribute('aria-valuetext', target[size] + ' 像素');
    }).observe(target);
  }
  bindGrip($('chatSummaryResize'), panel, 'summaryWidth', true);
  bindGrip($('chatComposerResize'), $('chatComposer'), 'chatHeight');
  bindGrip($('echoComposerResize'), $('echoComposer'), 'echoHeight');

  const list = $('chatMessages');
  let atEnd = true;
  list.addEventListener('scroll', () => {
    atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 72;
  }, { passive: true });
  if (window.ResizeObserver) new ResizeObserver(() => {
    if (atEnd && list.clientHeight) list.scrollTop = list.scrollHeight;
  }).observe(list);
}

function handleComposerKey(event) {
  if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
  const input = event.currentTarget;
  // Shift+Enter 使用原生换行，Ctrl+Enter 在选区插入换行并触发相同的草稿处理。
  if (event.shiftKey && !event.ctrlKey) return;
  event.preventDefault();
  if (event.ctrlKey || event.metaKey) {
    if (input.value.length - (input.selectionEnd - input.selectionStart) < input.maxLength) {
      input.setRangeText('\n', input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  } else if (!event.repeat && !event.altKey && !input.form.querySelector('[type=submit]').disabled) {
    input.form.requestSubmit();
  }
}

async function init() {
  clearLegacyClientAiSettings();
  try {
    const defaults = await window.xuanwoApp?.getDefaults?.();
    state.sourceStoreAvailable = true;
    state.sourceStoreAvailable = Boolean(defaults?.sourceStoreAvailable);
    if (defaults?.appVersion) {
      $('settingsVersion').textContent = '当前版本 ' + defaults.appVersion;
      $('settingsVersion').hidden = false;
    }
    if (defaults?.appIconDataUrl) {
      ['#appBrandIcon', '.window-titlebar-mark'].forEach((selector) => {
        const target = document.querySelector(selector);
        if (!target) return;
        const image = document.createElement('img');
        image.src = defaults.appIconDataUrl;
        image.alt = '';
        target.replaceChildren(image);
      });
    }
  } catch {
    // The local UI remains usable when Electron defaults are unavailable.
  }

  document.querySelectorAll('[data-window-control]').forEach((button) => button.addEventListener('click', () => controlWindow(button.dataset.windowControl)));
  ReportReader.bind();
  $('dashboardPrimaryAction').addEventListener('click', resumeOrStartAnalysis);
  $('sessionSearch').addEventListener('input', renderSessions);
  $('editReportNotes').addEventListener('click',()=>showSessionNotes(state.selectedSessionId));
  $('sessionNotesForm').addEventListener('submit',saveSessionNotes);
  $('sessionSupplement').addEventListener('input',updateNotesForm);
  $('sessionRebuild').addEventListener('change',updateNotesForm);
  for (const id of ['sessionNotesCancel','sessionNotesClose']) {
    $(id).addEventListener('click',()=>$('sessionNotesDialog').close());
  }
  $('sessionNotesDialog').addEventListener('close',()=>{
    if ($('sessionNotesDialog').open) return;
    editingSession=null;
    $('sessionNotesForm').reset();
    $('sessionNotesFace').replaceChildren();
    $('sessionRemark').placeholder='';
    $('sessionNotesOriginal').textContent='';
  });
  window.xuanwoApp?.onVoiceLeaveShade?.(visible=>{
    document.body.classList.toggle('voice-decision',visible);
    document.body.inert=visible;
  });
  window.RecordUpdate?.bind();
  window.xuanwoApp?.onReportUpdate?.(reportUpdateProgress);
  $('updateAnalysis')?.addEventListener('click', () => $('openRecordPatch')?.click());
  $('openAdvisorButton')?.addEventListener('click', async () => {
    const item=state.sessions.find(s=>s.id===state.selectedSessionId);
    const ref=getSessionSourceReference(item);
    if (!ref || item.analysisStatus!=='completed') return showToast('请先完成分析');
    try {
      await window.xuanwoApp.openAdvisor({
        sessionId:ref.sessionId, sourceVersionId:ref.sourceVersionId,
        analysisSnapshotId:item.analysisSnapshotId || item.report?.analysisSnapshotId,
        remarkName:item.remarkName, supplement:item.userSupplement, avatar:item.avatar, accountAvatar:item.accountAvatar,
      });
    } catch(error) { showToast(error.message); }
  });
  $('toggleKey').addEventListener('click', () => {
    if ($('settingsApiKey').type === 'text') return maskSettingsKey();
    $('settingsApiKey').type = 'text';
    $('toggleKey').setAttribute('aria-label', '隐藏密钥');
    $('toggleKey').setAttribute('aria-pressed', 'true');
  });
  window.addEventListener('blur', maskSettingsKey);
  $('settingsFetchModels').addEventListener('click',fetchSettingsModels);
  for (const id of ['settingsBaseUrl','settingsApiKey','settingsClearApiKey','settingsSystemProxy']) {
    $(id).addEventListener('input',resetModelLookup);
  }
  $('modelSearch').addEventListener('input',()=>renderModelOptions());
  $('modelSearch').addEventListener('keydown',event=>{
    if (event.isComposing) return;
    const first=$('modelOptions').querySelector('button');
    if (event.key==='ArrowDown') {event.preventDefault();first?.focus();}
    if (event.key==='Enter') {event.preventDefault();first?.click();}
  });
  $('modelClose').addEventListener('click',()=>$('modelPicker').close());
  $('settingsForm').addEventListener('submit', saveSettingsFromForm);
  $('settingsForm').addEventListener('input',clearConnectionCheck);
  $('settingsTestConnection').addEventListener('click', testAiDraft);
  $('chatComposer').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('chatInput');
    void sendChatMessage(input?.value || '', state.chat.lastSuggestionId || '', { composer:input });
    state.chat.lastSuggestionId = '';
  });
  $('chatInput').addEventListener('input', () => { state.chat.lastSuggestionId = ''; });
  $('chatInput').addEventListener('keydown', handleComposerKey);
  bindChatResizing();
  $('chatCancelButton').addEventListener('click', cancelChatReply);
  $('chatRetryButton').addEventListener('click', retryChatReply);
  $('echoHistorySelect').addEventListener('change', event => selectEchoRecord(event.target.value));
  $('echoJumpLatest').addEventListener('click', jumpToLatestEcho);
  $('echoComposer').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('echoInput');
    if (!addEchoClientMessage(input.value, state.echo.draftSuggestionId || '')) return;
    state.echo.draftSuggestionId = '';
    input.value = '';
    input.focus();
  });
  $('echoInput').addEventListener('input', () => { state.echo.draftSuggestionId = ''; });
  $('echoInput').addEventListener('keydown', handleComposerKey);
  watchEchoViewport();
  $('toggleEchoPanel').addEventListener('click', () => {
    setEchoPanel($('echoContextPanel').classList.contains('hidden'));
  });
  $('echoFullscreen').addEventListener('click', toggleEchoFullscreen);
  document.addEventListener('fullscreenchange', () => {
    const button = $('echoFullscreen');
    const full = Boolean(document.fullscreenElement);
    button.setAttribute('aria-pressed', String(full));
    button.setAttribute('aria-label', full ? '退出全屏' : '全屏');
    button.dataset.tip = full ? '退出全屏 (Esc)' : '全屏 (F11)';
  });
  $('echoCustomGoal').addEventListener('input', (event) => {
    state.echo.customGoal = String(event.target.value || '').slice(0, 1000);
    renderEcho();
  });
  $('echoConsentCheckbox').addEventListener('change', (event) => {
    state.echo.consentConfirmed = event.target.checked === true;
    renderEcho();
  });
  const syncEchoSettings = () => {
    state.echo.pendingSettings = normalizeEchoSettings({
      proactiveEnabled: false,
      quietHours: {
        start: $('echoQuietStart').value,
        end: $('echoQuietEnd').value,
      },
    });
  };
  $('echoProactiveEnabled').addEventListener('change', syncEchoSettings);
  $('echoQuietStart').addEventListener('change', syncEchoSettings);
  $('echoQuietEnd').addEventListener('change', syncEchoSettings);
  $('cancelDelete').addEventListener('click', closeDeleteModal);
  $('confirmDelete').addEventListener('click', deleteSelectedSession);
  window.addEventListener('resize', () => {
    if (state.view === 'import') requestAnimationFrame(syncEmbeddedExportBounds);
  });
  window.addEventListener('keydown', (event) => {
    if (handleEvidenceKeydown(event)) return;
    if (state.view === 'echo' && state.echo.step === 'chat' && !event.isComposing) {
      if (event.key === 'F11') {
        event.preventDefault();
        if (!event.repeat) void toggleEchoFullscreen();
        return;
      }
      if (event.key === 'Escape' && document.fullscreenElement) {
        leaveEchoFullscreen();
        return;
      }
      if (event.key === 'Escape' && !$('echoContextPanel').classList.contains('hidden')) {
        setEchoPanel(false);
        (state.echo.readOnly ? $('echoMessages') : $('echoInput')).focus();
        return;
      }
    }
    if (event.key === 'Escape') closeUserMenu();
    if (event.key === 'Escape' && !$('debugDataModal').classList.contains('hidden')) closeDebugDataModal();
    const evidenceButton = event.target.closest?.('[data-report-evidence-ref]');
    if (evidenceButton && evidenceButton.tagName !== 'BUTTON' && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      void openReportEvidence(evidenceButton.dataset.reportEvidenceRef);
    }
  });
  window.xuanwoApp?.onAnalysisEvent?.(handleAnalysisEvent);
  window.xuanwoApp?.onSourceEvent?.(handleSourceEvent);
  window.xuanwoApp?.onAnalysisProgress?.(handleAnalysisProgress);
  window.xuanwoApp?.onAnalysisTaskEvent?.(handleAnalysisTaskEvent);
  window.xuanwoApp?.onCompletedReportClick?.(id=>{
    const item=state.sessions.find(s=>s.analysisSnapshotId===id);
    if (!item) return showToast('这份报告已更新或删除');
    if (state.view==='report' && state.selectedSessionId===item.id) return;
    if (document.querySelector('dialog[open]')) return showToast('请先完成当前操作，再打开报告');
    selectSession(item.id);
  });
  window.xuanwoApp?.onChatEvent?.(handleAnyChatEvent);
  window.xuanwoApp?.onSessionAvatarRefresh?.(applySessionAvatarRefresh);
  window.addEventListener('message', (event) => handleAnalysisEvent(event.data));
  document.addEventListener('click', handleClick);
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.session-card-side')) document.querySelectorAll('.session-menu').forEach((menu) => menu.classList.add('hidden'));
    if (!event.target.closest('#userMenuButton') && !event.target.closest('#userMenuPanel')) closeUserMenu();
  });

  await openLocalProfile();
  if (window.XuanwoCare && window.xuanwoApp?.careAction) {
    careUi=window.XuanwoCare.create({
      api:(action,payload)=>window.xuanwoApp.careAction(action,payload),
      openView:()=>{
        if (state.view!=='care') careReturn=['report','settings','sessions'].includes(state.view)?state.view:'dashboard';
        setView('care');
      },
      back:()=>setView(careReturn),toast:showToast,
    });
    window.xuanwoApp.onCareClick?.(()=>void careUi.open());
    careUi.init();
  }
}

window.addEventListener('DOMContentLoaded', init);
