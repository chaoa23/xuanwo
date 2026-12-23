const { contextBridge, ipcRenderer } = require('electron');

window.addEventListener('dragstart', event => event.preventDefault(), true);

const SOURCE_EVENT_TYPES = new Set([
  'xuanwo.wechat.account.synced',
  'xuanwo.wechat.account.sync.failed',
]);

function ipcError(result, fallback) {
  const error = new Error(result?.message || fallback);
  error.code = result?.code || 'IPC_REQUEST_FAILED';
  if (/^[a-z_]{2,48}$/i.test(String(result?.stage || ''))) error.stage = String(result.stage);
  if (typeof result?.nextAction === 'string' && result.nextAction.length <= 160) {
    error.nextAction = result.nextAction;
  }
  if (Number.isInteger(Number(result?.httpStatus)) && Number(result.httpStatus) > 0) {
    error.httpStatus = Number(result.httpStatus);
  }
  return error;
}
// 一次性票据只留在隔离上下文。页面未就绪、处理失败或没有明确确认时拒绝补录。
let patchPrompt;
ipcRenderer.on('record-patch-prompt',async (_event,{token,...details})=>{
  let approved=false;
  try { approved=(await patchPrompt?.(details))===true; }
  catch { /* 保留待编辑的内容，不调用模型。 */ }
  ipcRenderer.send('record-patch-answer',token,approved);
});

contextBridge.exposeInMainWorld('xuanwoApp', {
  applyThemeIcon:(color,desktop=false)=>ipcRenderer.invoke('theme-icon',color,desktop),
  async careAction(action,payload={}) {
    const result=await ipcRenderer.invoke('care-action',action,payload);
    if (!result?.ok) throw ipcError(result,'心理援助暂时不可用');
    return result.data;
  },
  onCareClick(callback) {
    const listener=()=>callback();
    ipcRenderer.on('open-care',listener);
    return ()=>ipcRenderer.removeListener('open-care',listener);
  },
  onCareUpdate(callback) {
    const listener=(_event,next)=>callback(next);
    ipcRenderer.on('care-update',listener);
    return ()=>ipcRenderer.removeListener('care-update',listener);
  },
  updateAdvisorNotes: async payload => {
    const result=await ipcRenderer.invoke('update-advisor-session-notes',payload);
    if (!result?.ok) throw new Error('军师窗口同步失败');
  },
  openAdvisor: async payload => {
    const result = await ipcRenderer.invoke('open-advisor-window',payload);
    if (!result?.ok) throw ipcError(result?.error,'漩涡军师暂时不可用');
  },
  restorePortrait: payload => ipcRenderer.invoke('restore-portrait',payload),
  generatePortrait: async payload => {
    const result = await ipcRenderer.invoke('generate-portrait', payload);
    if (!result?.ok) throw ipcError(result?.error, '暂时无法生成画像');
    return result.data;
  },
  onReportUpdate: (handler) => {
    const listener = (_event, data) => handler(data);
    ipcRenderer.on('report-update-progress', listener);
    return () => ipcRenderer.removeListener('report-update-progress', listener);
  },
  cancelRecordRefresh: ref=>ipcRenderer.invoke('cancel-record-refresh',ref),
  updateAnalysis: async payload => {
    const result = await ipcRenderer.invoke('update-analysis', payload);
    if (!result?.ok) throw ipcError(result?.error, '更新失败，已保留原报告');
    return result.data;
  },
  getDefaults: () => ipcRenderer.invoke('get-defaults'),
  notificationPreferences: async (patch=null) => {
    const result=await ipcRenderer.invoke('notification-preferences',patch);
    if (!result?.ok) throw ipcError(result?.error,'通知设置未能保存');
    return result.data;
  },
  getAiSettings: async () => {
    const result = await ipcRenderer.invoke('get-ai-settings');
    if (!result?.ok) throw ipcError(result?.error, '本地设置读取失败');
    return result.data;
  },
  saveAiSettings: async (payload) => {
    const result = await ipcRenderer.invoke('save-ai-settings', payload);
    if (!result?.ok) throw ipcError(result?.error, '本地设置保存失败');
    return result.data;
  },
  listAiModels: async payload => {
    const result = await ipcRenderer.invoke('list-ai-models',payload);
    if (!result?.ok) throw ipcError(result?.error,'获取模型列表失败');
    return result.data;
  },
  testAiConnection: async draft => {
    const result = await ipcRenderer.invoke('test-ai-connection',draft);
    if (!result?.ok) throw ipcError(result?.error, 'AI 连接测试失败');
    return result.data;
  },
  analysisChat: async (payload) => {
    const result = await ipcRenderer.invoke('analysis-chat', payload);
    if (!result?.ok) throw ipcError(result?.error, '分析请求失败');
    return {
      answer: String(result.answer || ''),
      preview: Boolean(result.preview),
    };
  },
  firstAnalysisChat: async (payload) => {
    const result = await ipcRenderer.invoke('first-analysis-chat', payload);
    if (!result?.ok) throw ipcError(result?.error, '分析请求失败');
    return {
      answer: String(result.answer || ''),
    };
  },
  firstAnalysisStream: async (payload) => {
    const result = await ipcRenderer.invoke('first-analysis-stream', payload);
    if (!result?.ok) throw ipcError(result?.error, '分析任务创建失败');
    return result;
  },
  resumeAnalysisTask: async (payload) => {
    const result = await ipcRenderer.invoke('resume-analysis-task', payload);
    if (!result?.ok) throw ipcError(result?.error, '分析任务恢复失败');
    return result;
  },
  cancelAnalysisTask: async (payload) => {
    const result = await ipcRenderer.invoke('cancel-analysis-task', payload);
    if (!result?.ok) throw ipcError(result?.error, '分析任务取消失败');
    return result;
  },
  createChatSession: async (payload) => {
    const result = await ipcRenderer.invoke('chat-create-session', payload);
    if (!result?.ok) throw ipcError(result?.error, '聊天会话创建失败');
    return result.data || {};
  },
  getChatQuotes: async (payload) => {
    const result = await ipcRenderer.invoke('chat-get-quotes', payload);
    if (!result?.ok) throw ipcError(result?.error, '聊天记录读取失败');
    return result.data;
  },
  sendChatMessage: async (payload) => {
    const result = await ipcRenderer.invoke('chat-send-message', payload);
    if (!result?.ok) throw ipcError(result?.error, '消息发送失败');
    return result.data || {};
  },
  cancelChatMessage: async (payload) => {
    const result = await ipcRenderer.invoke('chat-cancel-message', payload);
    if (!result?.ok) {
      const error = ipcError(result?.error, '取消聊天回复失败');
      error.status = result?.error?.status || 0;
      throw error;
    }
    return result.data || {};
  },
  createEchoSession: async (payload) => {
    const result = await ipcRenderer.invoke('echo-create-session', payload);
    if (!result?.ok) {
      const error = ipcError(result?.error, '前任回声会话创建失败');
      error.status = result?.error?.status || 0;
      throw error;
    }
    return result.data || {};
  },
  sendEchoMessage: async (payload) => {
    const result = await ipcRenderer.invoke('echo-send-message', payload);
    if (!result?.ok) {
      const error = ipcError(result?.error, '前任回声消息发送失败');
      error.status = result?.error?.status || 0;
      throw error;
    }
    return result.data || {};
  },
  cancelEchoMessage: async (payload) => {
    const result = await ipcRenderer.invoke('echo-cancel-message', payload);
    if (!result?.ok) {
      const error = ipcError(result?.error, '前任回声停止失败');
      error.status = result?.error?.status || 0;
      throw error;
    }
    return result.data || {};
  },
  startEchoStream: async (payload) => {
    const result = await ipcRenderer.invoke('echo-start-stream', payload);
    if (!result?.ok) {
      const error = ipcError(result?.error, '前任回声连接启动失败');
      error.status = result?.error?.status || 0;
      throw error;
    }
    return result.data || {};
  },
  updateEchoSettings: async (payload) => {
    const result = await ipcRenderer.invoke('echo-update-settings', payload);
    if (!result?.ok) {
      const error = ipcError(result?.error, '前任回声设置保存失败');
      error.status = result?.error?.status || 0;
      throw error;
    }
    return result.data || {};
  },
  deleteEchoSession: async (payload) => {
    const result = await ipcRenderer.invoke('echo-delete-session', payload);
    if (!result?.ok) {
      const error = ipcError(result?.error, '前任回声会话删除失败');
      error.status = result?.error?.status || 0;
      throw error;
    }
    return result.data || {};
  },
  stopEchoStream: async (payload) => {
    const result = await ipcRenderer.invoke('chat-stop-stream', payload);
    if (!result?.ok) throw ipcError(result?.error, '前任回声连接停止失败');
    return result.data || {};
  },
  startChatStream: async (payload) => {
    const result = await ipcRenderer.invoke('chat-start-stream', payload);
    if (!result?.ok) throw ipcError(result?.error, '聊天连接启动失败');
    return result.data || {};
  },
  stopChatStream: async (payload) => {
    const result = await ipcRenderer.invoke('chat-stop-stream', payload);
    if (!result?.ok) throw ipcError(result?.error, '聊天连接停止失败');
    return result.data || {};
  },
  analyzeRecent: payload => ipcRenderer.invoke('analyze-recent',payload),
  getRecentActivity: payload => ipcRenderer.invoke('get-recent-activity',payload),
  getReportActivity: (payload) => ipcRenderer.invoke('get-report-activity', payload),
  getAnalysisEvidence: async (payload) => {
    const result = await ipcRenderer.invoke('get-analysis-evidence', payload);
    if (!result?.ok) throw ipcError(result, '本地依据暂时不可定位');
    return result;
  },
  clearAnalysisSourceCache: async (payload) => {
    const result = await ipcRenderer.invoke('clear-analysis-source-cache', payload);
    if (!result?.ok) throw ipcError(result, '本地分析缓存清理失败');
    return result;
  },
  deleteWechatSession: async (payload) => {
    const result = await ipcRenderer.invoke('delete-wechat-session', payload);
    if (!result?.ok) throw ipcError(result?.error || result, '聊天记录删除失败');
    return result.data || {};
  },
  onSourceProgress: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('xuanwo-source-progress', listener);
    return () => ipcRenderer.removeListener('xuanwo-source-progress', listener);
  },
  onSourceEvent: (handler) => {
    const listener = (_event, payload) => {
      if (payload && SOURCE_EVENT_TYPES.has(payload.type)) handler(payload);
    };
    ipcRenderer.on('xuanwo-source-event', listener);
    return () => ipcRenderer.removeListener('xuanwo-source-event', listener);
  },
  onAnalysisProgress: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('xuanwo-analysis-progress', listener);
    return () => ipcRenderer.removeListener('xuanwo-analysis-progress', listener);
  },
  onCompletedReportClick: handler=>{
    const listener=(_event,id)=>handler(id);
    ipcRenderer.on('open-completed-report',listener);
    return ()=>ipcRenderer.removeListener('open-completed-report',listener);
  },
  onAnalysisTaskEvent: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('xuanwo-analysis-task-event', listener);
    return () => ipcRenderer.removeListener('xuanwo-analysis-task-event', listener);
  },
  onChatEvent: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('xuanwo-chat-event', listener);
    return () => ipcRenderer.removeListener('xuanwo-chat-event', listener);
  },
  windowControl: (action) => ipcRenderer.invoke('window-control', { action }),
  importText: () => ipcRenderer.invoke('import-text'),
  onRecordPatchPrompt: handler => {
    if (!patchPrompt && typeof handler==='function') patchPrompt=handler;
  },
  onAnalysisEvent: (handler) => {
    const listener = (_event, payload) => handler(payload);
    ipcRenderer.on('xuanwo-analysis-callback', listener);
    return () => ipcRenderer.removeListener('xuanwo-analysis-callback', listener);
  },
});
