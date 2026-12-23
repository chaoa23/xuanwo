const { app, BrowserWindow, Menu, Notification, nativeImage, ipcMain, safeStorage, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const MessageDisplay=require('./renderer/message_display');
const { createLocalAiRuntime, createSystemFetch } = require('./scripts/local_ai_runtime');
const {createAdvisorWindow} = require('./scripts/advisor_window');

const APP_ROOT = __dirname;
const APP_DATA_ROOT = app.getPath('appData');
const DEBUG_CACHE_ROOT = path.join(app.getPath('userData'), 'cache');

// 缓存放在系统用户数据目录，源码目录无需写权限。
try {
  fs.mkdirSync(DEBUG_CACHE_ROOT, { recursive: true });
  app.setPath('cache', DEBUG_CACHE_ROOT);
} catch {
  // 如果项目目录不可写，Electron 会回退到默认缓存目录。
}

let homeWindow = null;
let lastCareNotice=null;
const getCoreRoot = () => APP_ROOT;
const themeIcons=require('./scripts/theme_icons').createThemeIcons({
  app,BrowserWindow,nativeImage,shell,getCoreRoot,source:getDesktopIconPath(),root:APP_DATA_ROOT,
});
const alerts=require('./scripts/completion_alerts').createCompletionAlerts({
  app,Notification,nativeImage,getCoreRoot,shell,root:APP_DATA_ROOT,icon:getWindowIconPath,preferences:notificationPreferences,
});
const localAi = createLocalAiRuntime({
  safeStorage,
  systemFetch:createSystemFetch(require('electron').session),
  getDataDir: () => app.getPath('userData'),
  onAnalysisEvent: sendAnalysisTaskEvent,
  onSourceEvent: sendSourceEvent,
  onCareUpdate(next,notice) {
    const target=homeWindow;
    if (notice==='clear' || !next.visible) alerts.clearCare();
    if (!target || target.isDestroyed()) return;
    target.webContents.send('care-update',next);
    if (notice==='start' || notice==='followup') {
      void alerts.care(()=>{
        if (target!==homeWindow || target.isDestroyed() || !localAi.careAction('get').visible) return;
        if (target.isMinimized()) target.restore();
        target.show();
        target.focus();
        target.webContents.send('open-care');
      });
    }
    if (next.alert && next.alert.id!==lastCareNotice) {
      lastCareNotice=next.alert.id;
      if (!homeWindow.isFocused()) homeWindow.flashFrame?.(true);
    }
  },
});
const advisor = createAdvisorWindow({
  BrowserWindow, screen, ipcMain, host:()=>homeWindow, ai:localAi, alerts,
  icon:getWindowIconPath, root:APP_ROOT,
});

function getDesktopIconPath() {
  return path.join(APP_ROOT, '图标.png');
}

function getWindowIconPath() {
  if (themeIcons.image()) return themeIcons.image();
  const desktopIcon = getDesktopIconPath();
  if (fs.existsSync(desktopIcon)) return desktopIcon;
}

function getAppIconDataUrl() {
  if (themeIcons.image()) return themeIcons.image().toDataURL();
  const iconPath = getDesktopIconPath();
  if (!fs.existsSync(iconPath)) return null;
  try {
    return `data:image/png;base64,${fs.readFileSync(iconPath).toString('base64')}`;
  } catch {
    return null;
  }
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    const settings = JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8'));
    return settings && typeof settings === 'object' ? settings : {};
  } catch {
    return {};
  }
}

function saveSettings(nextSettings) {
  const settingsPath = getSettingsPath();
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(nextSettings, null, 2), 'utf8');
}

function notificationPreferences() {
  const current=loadSettings().notifications;
  return {report:current?.report!==false,advisor:current?.advisor!==false,sound:current?.sound!==false};
}
function isHomeRendererSender(sender) {
  return Boolean(homeWindow?.webContents && sender === homeWindow.webContents);
}

function sendSourceEvent(payload) {
  const page = homeWindow?.webContents;
  if (page && !page.isDestroyed()) page.send('xuanwo-source-event',payload);
}

function sendAnalysisProgress(payload) {
  if (homeWindow?.webContents && !homeWindow.webContents.isDestroyed()) {
    homeWindow.webContents.send('xuanwo-analysis-progress', payload);
  }
}

// 每份任务单独绑定联系人，用户在分析期间切换页面不会影响通知头像。
const analysisAvatars = new Map();
function reportAvatar(ref,avatar) {
  if (avatar) return avatar;
  try {
    const entry=localAi.getSource(ref);
    return entry.otherAvatar || entry.conversation?.avatar;
  } catch { return undefined; }
}
function reportReady(snapshotId,updated,avatar) {
  const target=homeWindow;
  if (!snapshotId || !target || target.isDestroyed()) return;
  if (!target.isFocused?.()) target.flashFrame?.(true);
  alerts.report(snapshotId,updated,()=>{
    if (homeWindow!==target || target.isDestroyed() || target.webContents.isDestroyed()) return;
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
    target.webContents.send('open-completed-report',snapshotId);
  },avatar);
}

function sendAnalysisTaskEvent(payload) {
  const avatar=analysisAvatars.get(payload.taskId);
  if (['completed','cancelled','error'].includes(payload.event)) analysisAvatars.delete(payload.taskId);
  if (homeWindow?.webContents && !homeWindow.webContents.isDestroyed()) {
    homeWindow.webContents.send('xuanwo-analysis-task-event', payload);
    if (payload.event==='completed') reportReady(payload.data?.analysis_snapshot_id,false,avatar);
  }
}

function sendChatEvent(payload) {
  if (homeWindow?.webContents && !homeWindow.webContents.isDestroyed()) {
    homeWindow.webContents.send('xuanwo-chat-event', payload);
  }
}

async function requestLocalAnalysisChat(payload = {}) {
  return localAi.analyzeChat(payload);
}

function getAnalysisEvidenceExcerpt(payload = {}) {
  const reference = String(payload.messageRef || payload.message_ref || '').trim();
  const sessionId = String(payload.sessionId || '').trim();
  const sourceVersionId = String(payload.sourceVersionId || '').trim();
  let source;
  try { source = localAi.getSource({ sessionId, sourceVersionId }); } catch { /* return a safe unavailable result below */ }
  if (!reference || !source) {
    return { ok: false, code: 'LOCAL_EVIDENCE_UNAVAILABLE', message: '当前应用未保留这条本地依据，请重新导出后查看。' };
  }

  const match = /^m([1-9]\d*)$/.exec(reference);
  const messageNumber = match ? Number(match[1]) : NaN;
  if (!Number.isInteger(messageNumber) || messageNumber < 1) {
    return { ok: false, code: 'LOCAL_EVIDENCE_REFERENCE_INVALID', message: '这条依据没有可定位的本地消息编号。' };
  }

  const maxTextLength = 6000;
  let records;
  if (typeof source.aiContext === 'string' && source.aiContext.trim()) {
    try {
      records = source.aiContext.split(/\r?\n/).map((line, index) => {
        const item = JSON.parse(line);
        if (!item || item.ref !== `m${index + 1}` || typeof item.sender !== 'string'
          || !['text', 'message_event'].includes(item.type)) throw new Error('Invalid context row');
        if (item.type === 'text' && typeof item.quoted_text !== 'string') throw new Error('Invalid text row');
        if (item.type === 'message_event' && typeof item.message_type !== 'string') throw new Error('Invalid event row');
        const mediaType=item.type==='message_event'?MessageDisplay.kind(item.display_type || item.message_type):'';
        const text = item.type==='text' ? item.quoted_text :
          MessageDisplay.describe(mediaType,mediaType==='voip'?item.call_text:
            MessageDisplay.kind(item.message_type)==='voice'?item.transcription:'');
        const reply=item.type==='text' && item.quote && MessageDisplay.reply(text,item.quote);
        return {
          ref: item.ref,
          ...(reply?{quote:reply.quote}:{}),
          ...(mediaType?{mediaType}:{}),
          timestamp: typeof item.timestamp === 'string' ? item.timestamp.slice(0, 100) : null,
          sender: item.sender.slice(0, 120),
          text: text.slice(0, maxTextLength),
          truncated: text.length > maxTextLength,
        };
      });
    } catch {
      records = null;
    }
  }

  // Older encrypted sources may not contain aiContext. Only use their text when
  // every exported message can be mapped in order and any known message count agrees.
  if (!records && !(typeof source.aiContext === 'string' && source.aiContext.trim())) {
    const lines = String(source.chatText || '').split(/\r?\n/);
    const legacy = [];
    let started = false;
    for (const line of lines) {
      const header = /^\[([^\]]{1,100})\]\s*([^:\r\n]{1,120})\s*:\s?(.*)$/.exec(line);
      if (header) {
        started = true;
        legacy.push({ timestamp: header[1], sender: header[2].trim(), text: header[3] });
      }
      else if (legacy.length && line.trim()) legacy[legacy.length - 1].text += `\n${line}`;
      else if (!started && (!line.trim() || line.startsWith('#'))) continue;
      else if (line.trim()) { legacy.length = 0; break; }
    }
    const expectedCount = Number(source.totalMessages || source.conversation?.messageCount) || 0;
    if (legacy.length && expectedCount > 0 && expectedCount === legacy.length) {
      records = legacy.map((item, index) => {
        const {mediaType, text:fullText} = MessageDisplay.fromLegacy(item.text);
        return {
          ref: `m${index + 1}`,
          ...(mediaType?{mediaType}:{}),
          timestamp: item.timestamp.slice(0, 100),
          sender: item.sender.slice(0, 120),
          text: fullText.slice(0, maxTextLength),
          truncated: fullText.length > maxTextLength,
        };
      });
    }
  }

  const targetIndex = records?.findIndex((item) => item.ref === reference) ?? -1;
  if (targetIndex < 0) {
    return { ok: false, code: 'LOCAL_EVIDENCE_NOT_FOUND', message: '本地聊天记录中没有找到这条依据。' };
  }
  const messages = records.slice(Math.max(0, targetIndex - 3), targetIndex + 4)
    .map((item) => ({ ...item, isTarget: item.ref === reference }));
  if (messages.some(item=>item.mediaType==='voip') && localAi.getRecordRows) {
    const rows=localAi.getRecordRows(source);
    for (const item of messages) {
      if (item.mediaType!=='voip') continue;
      const row=rows[Number(item.ref.slice(1))-1];
      if (row?.ref===item.ref && row.mediaType==='voip' && row.text) item.text=MessageDisplay.describe('voip',row.text);
    }
  }
  const excerpt = messages.map((item) => {
    const time = item.timestamp ? `[${item.timestamp}] ` : '';
    const suffix=item.quote ? '(#引用-'+item.quote.sender+'：'+item.quote.text+')' : '';
    return `${time}${item.sender}: ${item.text}${suffix}`;
  }).join('\n').slice(0, 24000);
  return { ok: true, reference, excerpt, messages };
}

async function requestLocalFirstAnalysisChat(payload = {}) {
  return localAi.analyzeFirstChat(payload);
}

async function startLocalFirstAnalysisStream(payload = {}) {
  const {notificationAvatar,...request}=payload;
  const task=await localAi.startFirstChatStream(request);
  if (task?.taskId) analysisAvatars.set(task.taskId,reportAvatar(request,notificationAvatar));
  return task;
}

function clearFirstChatAnalysisSource() {
  // 报告完成后仍保留加密源，供重新分析和连续聊天使用。
  return { ok: true, cleared: false, retainedLocally: true };
}

function deleteWechatSession(payload = {}) {
  updateAnalysis.stopReading(payload.sessionId);
  advisor.stopFor(payload.sessionId);
  return localAi.deletePrivateSession(payload);
}

function sanitizePrivateSessionDeleteError(error) {
  return { code: error?.code || 'LOCAL_DELETE_FAILED', message: '本地会话删除失败，请检查用户数据目录是否可写后重试' };
}

const {createUpdater} = require('./scripts/update_analysis');
const updateAnalysis = createUpdater({
  ai:localAi,
  progress(ref,stage,added,message,details) {
    const page=homeWindow?.webContents;
    if (page && !page.isDestroyed()) page.send('report-update-progress',{...ref,stage,added,message,details});
  },
  async confirmPatch(entry, added, count) {
    if (!homeWindow || homeWindow.isDestroyed()) return false;
    const target=localAi.getSettings();
    const page=homeWindow.webContents;
    if (page.isDestroyed() || page.isCrashed() || page.getURL()!==pathToFileURL(path.join(APP_ROOT,'renderer','home.html')).href) return false;
    const token=crypto.randomUUID();
    // 仅当前主窗口的主框架可确认这一批补录。窗口关闭或重新加载时，取消待处理请求。
    const approved=await new Promise(resolve=>{
      const cancel=()=>finish(false);
      function answer(event,id,accept) {
        if (id===token && event.sender===page && isHomeRendererSender(page) && event.senderFrame===page.mainFrame)
          finish(accept===true);
      }
      function finish(accept) {
        ipcMain.removeListener('record-patch-answer',answer);
        for (const name of events) page.removeListener(name,cancel);
        resolve(accept);
      }
      const events=['destroyed','render-process-gone','did-start-navigation'];
      for (const name of events) page.once(name,cancel);
      ipcMain.on('record-patch-answer',answer);
      try {
        page.send('record-patch-prompt',{token,added,count,sessionId:entry.sessionId,sourceVersionId:entry.sourceVersionId});
      } catch { cancel(); }
    });
    if (!approved || page.isDestroyed() || !isHomeRendererSender(page)) return false;
    const current=localAi.getSettings();
    return target.baseUrl===current.baseUrl && target.model===current.model;
  },
  recordsReady(ref) {
    const page=homeWindow?.webContents;
    if (page && !page.isDestroyed()) page.send('report-update-progress',{...ref,stage:'records-ready'});
    advisor.recordsReady(ref);
  },
  updated(ref, saved) { advisor.refresh(ref, saved); },
});
ipcMain.handle('restore-portrait', (event, payload) => {
  if (!isHomeRendererSender(event.sender) || event.senderFrame !== event.sender.mainFrame) return null;
  try { return localAi.restorePortrait(payload); } catch { return null; }
});

ipcMain.handle('generate-portrait', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender) || event.senderFrame !== event.sender.mainFrame) return {ok:false};
  try {
    const {sessionId, sourceVersionId, analysisSnapshotId} = payload;
    const data = await localAi.generatePortrait({sessionId, sourceVersionId, analysisSnapshotId, enrichTypes:payload.enrichTypes===true});
    return {ok:true, data};
  } catch (error) {
    const safe = /^(AI_|PORTRAIT_|CHAT_|SOURCE_)/.test(error.code || '');
    return {ok:false, error:{code:error.code, message:safe ? error.message : '画像未能生成，请稍后重试。'}};
  }
});

ipcMain.handle('cancel-record-refresh',(event,ref)=>{
  if (!isHomeRendererSender(event.sender) || event.senderFrame!==event.sender.mainFrame) return false;
  return updateAnalysis.cancel(ref);
});

ipcMain.handle('update-analysis', async (event, payload) => {
  if (!isHomeRendererSender(event.sender) || event.senderFrame !== event.sender.mainFrame) return {ok:false};
  try {
    const {notificationAvatar,...request}=payload;
    const data=await updateAnalysis(request);
    if (data.status==='completed') reportReady(data.analysisSnapshotId,true,reportAvatar(data,notificationAvatar));
    return {ok:true,data};
  } catch(error) {
    const safe = /^(UPDATE_|AI_|CHAT_|SOURCE_)/.test(error.code || '');
    return {ok:false, error:{message:safe ? error.message : '读取本机记录失败，原报告已保留。'}};
  }
});

function getWindowForEvent(event) {
  return BrowserWindow.fromWebContents(event.sender) || homeWindow;
}

function getHomeWindowSize() {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { width: workAreaWidth, height: workAreaHeight } = display.workAreaSize;
  const maxWidth = Math.max(1000, workAreaWidth - 32);
  const maxHeight = Math.max(640, workAreaHeight - 32);

  return {
    width: Math.min(maxWidth, Math.max(1000, Math.min(1600, Math.round(workAreaWidth * 0.9)))),
    height: Math.min(maxHeight, Math.max(640, Math.min(1000, Math.round(workAreaHeight * 0.9)))),
  };
}

function createHomeWindow() {
  Menu.setApplicationMenu(null);
  const { width, height } = getHomeWindowSize();
  homeWindow = new BrowserWindow({
    width,
    height,
    title: '漩涡情感分析',
    minWidth: 1000,
    minHeight: 640,
    center: true,
    frame: false,
    hasShadow: true,
    backgroundColor: '#f3f8f5',
    icon: getWindowIconPath(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(APP_ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  homeWindow.setMenuBarVisibility(false);
  const page = homeWindow.webContents;
  page.on?.('did-start-navigation', (_event, _url, inPlace, main) => {
    if (main && !inPlace) {
      updateAnalysis.stopReading();
      advisor.stop();
    }
  });
  page.on?.('render-process-gone', () => {
    updateAnalysis.stopReading();
    advisor.stop();
  });
  homeWindow.on('focus', () => homeWindow?.flashFrame?.(false));

  homeWindow.loadFile(path.join(APP_ROOT, 'renderer', 'home.html'));
  homeWindow.on('closed', () => {
    homeWindow = null;
    updateAnalysis.stopReading();
    advisor.destroy();
    localAi.stopEventStream({});
  });
}

ipcMain.handle('theme-icon',(event,color,desktop)=>{
  if (!homeWindow || homeWindow.isDestroyed() || event.sender!==homeWindow.webContents ||
      event.senderFrame!==homeWindow.webContents.mainFrame) return {ok:false};
  return themeIcons.apply(color,desktop===true);
});

ipcMain.handle('care-action',(event,action,payload)=>{
  if (!homeWindow || homeWindow.isDestroyed() || event.sender!==homeWindow.webContents ||
      (event.senderFrame && event.senderFrame!==homeWindow.webContents.mainFrame)) return {ok:false};
  try { return {ok:true,data:localAi.careAction(action,payload)}; }
  catch(error) {
    const message=/^(请输入|上一条消息)/.test(error.message) ? error.message : '未能安全读写心理援助会话，请检查本机存储后重试。';
    return {ok:false,message};
  }
});

ipcMain.handle('get-defaults', () => {
  return {
    localMode: true,
    appVersion: require('./package.json').version,
    appIconDataUrl: getAppIconDataUrl(),
    sourceStoreAvailable: true,
  };
});

for (const [channel, action] of [
  ['notification-preferences', patch => {
    const current=notificationPreferences();
    if (patch==null) return current;
    if (!Object.hasOwn(current,patch.name) || typeof patch.value!=='boolean')
      throw new Error('无效的通知设置');
    current[patch.name]=patch.value;
    saveSettings({...loadSettings(),notifications:current});
    return current;
  }],
  ['get-ai-settings', () => localAi.getSettings()],
  ['save-ai-settings', (payload) => {
    const result = localAi.saveSettings(payload);
    updateAnalysis.stopReading();
    advisor.destroy();
    return result;
  }],
  ['list-ai-models', payload => localAi.listModels(payload)],
  ['test-ai-connection', draft => localAi.testConnection(draft)],
]) {
  ipcMain.handle(channel, async (event, payload = {}) => {
    if (!isHomeRendererSender(event.sender)) {
      return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
    }
    try { return { ok: true, data: await action(payload) }; } catch (error) {
      const known = /^(AI_|LOCAL_)/.test(error?.code || '');
      return { ok: false, error: { code: known ? error.code : 'LOCAL_SETTINGS_FAILED', message: known ? error.message : '无法保存或读取本地设置，请检查用户数据目录权限' } };
    }
  });
}

ipcMain.handle('analysis-chat', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return await requestLocalAnalysisChat(payload);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'ANALYSIS_REQUEST_FAILED',
        message: error?.message || '分析请求失败',
      },
    };
  }
});

ipcMain.handle('first-analysis-chat', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return await requestLocalFirstAnalysisChat(payload);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'ANALYSIS_REQUEST_FAILED',
        message: error?.message || '分析请求失败',
      },
    };
  }
});

ipcMain.handle('first-analysis-stream', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return await startLocalFirstAnalysisStream(payload);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'ANALYSIS_REQUEST_FAILED',
        message: error?.message || '分析任务创建失败',
      },
    };
  }
});

ipcMain.handle('chat-create-session', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.createChatSession(payload) };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'CHAT_SESSION_CREATE_FAILED',
        message: error?.message || '聊天会话创建失败',
      },
    };
  }
});

ipcMain.handle('chat-get-quotes', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    return { ok:false, error:{ code:'UNTRUSTED_SENDER', message:'请求来源不受信任' } };
  }
  try {
    await localAi.prepareChatQuotes(payload);
    return { ok:true, data:localAi.getChatQuotes(payload) };
  } catch (error) {
    const known = error?.code?.startsWith('CHAT_');
    return { ok:false, error:known ? { code:error.code, message:error.message }
      : { code:'CHAT_QUOTE_READ_FAILED', message:'聊天记录读取失败，请重新打开报告。' } };
  }
});

ipcMain.handle('chat-send-message', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender) || event.senderFrame !== event.sender.mainFrame) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.sendChatMessage(payload) };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'CHAT_MESSAGE_SEND_FAILED',
        message: error?.message || '消息发送失败',
      },
    };
  }
});

ipcMain.handle('chat-cancel-message', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.cancelChatMessage(payload) };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'CHAT_MESSAGE_CANCEL_FAILED',
        status: error?.status || 0,
        message: error?.message || '无法取消聊天回复',
      },
    };
  }
});

ipcMain.handle('echo-create-session', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.createSimulationSession(payload) };
  } catch (error) {
    return { ok: false, error: { code: error?.code || 'SIMULATION_SESSION_CREATE_FAILED', message: error?.message || '前任回声会话创建失败', status: error?.status || 0 } };
  }
});

ipcMain.handle('echo-send-message', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.sendSimulationMessage(payload) };
  } catch (error) {
    return { ok: false, error: { code: error?.code || 'SIMULATION_MESSAGE_SEND_FAILED', message: error?.message || '前任回声消息发送失败', status: error?.status || 0 } };
  }
});

ipcMain.handle('echo-cancel-message', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.cancelSimulationMessage(payload) };
  } catch (error) {
    return { ok: false, error: { code: error?.code || 'SIMULATION_MESSAGE_CANCEL_FAILED', message: error?.message || '前任回声停止失败', status: error?.status || 0 } };
  }
});

ipcMain.handle('echo-start-stream', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: localAi.startSimulationStream({ ...payload, onEvent: sendChatEvent }) };
  } catch (error) {
    return { ok: false, error: { code: error?.code || 'SIMULATION_STREAM_START_FAILED', message: error?.message || '前任回声连接启动失败', status: error?.status || 0 } };
  }
});

ipcMain.handle('echo-update-settings', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.updateSimulationSettings(payload) };
  } catch (error) {
    return { ok: false, error: { code: error?.code || 'SIMULATION_SETTINGS_UPDATE_FAILED', message: error?.message || '前任回声设置保存失败', status: error?.status || 0 } };
  }
});

ipcMain.handle('echo-delete-session', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await localAi.deleteSimulationSession(payload) };
  } catch (error) {
    return { ok: false, error: { code: error?.code || 'SIMULATION_SESSION_DELETE_FAILED', message: error?.message || '前任回声会话删除失败', status: error?.status || 0 } };
  }
});

ipcMain.handle('chat-start-stream', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: localAi.startEventStream({ ...payload, onEvent: sendChatEvent }) };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'CHAT_STREAM_START_FAILED',
        message: error?.message || '聊天连接启动失败',
      },
    };
  }
});

ipcMain.handle('chat-stop-stream', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: localAi.stopEventStream(payload) };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'CHAT_STREAM_STOP_FAILED',
        message: error?.message || '聊天连接停止失败',
      },
    };
  }
});

ipcMain.handle('resume-analysis-task', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return await localAi.resumeFirstChatTask(payload);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'ANALYSIS_TASK_RESUME_FAILED',
        message: error?.message || '分析任务恢复失败',
      },
    };
  }
});

ipcMain.handle('cancel-analysis-task', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return await localAi.cancelFirstChatTask(payload);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error?.code || 'ANALYSIS_TASK_CANCEL_FAILED',
        message: error?.message || '分析任务取消失败',
      },
    };
  }
});

const {reportActivity}=require('./scripts/session_stats');
const {globalTrends}=require('./scripts/recent_stats');
ipcMain.handle('get-recent-activity',(event,payload={})=>{
  if (!isHomeRendererSender(event.sender) || event.senderFrame!==event.sender.mainFrame) return null;
  try { return localAi.getRecentActivity(payload); }
  catch { return null; }
});
ipcMain.handle('analyze-recent',(event,payload={})=>{
  if (!isHomeRendererSender(event.sender) || event.senderFrame!==event.sender.mainFrame) return null;
  return localAi.analyzeRecent(payload).catch(error=>({error:
    ['AI_REPORT_INVALID','UPDATE_BUSY','UPDATE_STALE','AI_NOT_CONFIGURED','AI_SETTINGS_CHANGED'].includes(error.code)?
      error.message:'暂时无法生成关系概况，请检查模型设置后重试。'}));
});
ipcMain.handle('get-report-activity', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender) || !payload.sessionId || !payload.sourceVersionId) return null;
  try {
    if (event.senderFrame!==event.sender.mainFrame) return null;
    const source=payload.forChat===true ? localAi.getSessionSource(payload) : localAi.getSource(payload);
    const activity=reportActivity(source);
    if (!payload.forChat && activity?.charts) {
      const {starts,replies,globalHeatmap}=globalTrends(source);
      if (starts) activity.charts.initiative=starts;
      if (replies) activity.charts.reply=replies;
      if (globalHeatmap) activity.charts.globalHeatmap=globalHeatmap;
    }
    return activity;
  } catch { return null; }
});

ipcMain.handle('get-analysis-evidence', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' };
  }
  const result=getAnalysisEvidenceExcerpt(payload);
  if (result.messages?.some(m=>m.mediaType==='voip')) {
    await localAi.prepareEvidenceDetails(payload);
    return getAnalysisEvidenceExcerpt(payload);
  }
  return result;
});

ipcMain.handle('clear-analysis-source-cache', (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' };
  }
  return clearFirstChatAnalysisSource(payload);
});

ipcMain.handle('delete-wechat-session', async (event, payload = {}) => {
  if (!isHomeRendererSender(event.sender)) {
    return { ok: false, error: { code: 'UNTRUSTED_SENDER', message: '请求来源不受信任' } };
  }
  try {
    return { ok: true, data: await deleteWechatSession(payload) };
  } catch (error) {
    return { ok: false, error: sanitizePrivateSessionDeleteError(error) };
  }
});

ipcMain.handle('window-control', (event, payload = {}) => {
  const target = getWindowForEvent(event);
  if (!target || target.isDestroyed()) return { isMaximized: false };

  if (payload.action === 'minimize') target.minimize();
  if (payload.action === 'maximize') {
    if (target.isMaximized()) target.unmaximize();
    else target.maximize();
  }
  if (payload.action === 'close') {
    target.close();
    return { isMaximized: false };
  }
  return { isMaximized: target.isMaximized() };
});


const {importText} = require('./scripts/import_text');
ipcMain.handle('import-text', async event => {
  if (!isHomeRendererSender(event.sender) || event.senderFrame !== event.sender.mainFrame) return {canceled:true};
  return importText(require('electron').dialog, homeWindow, localAi);
});

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const target = homeWindow;
    if (!target) return;
    if (target.isMinimized()) target.restore();
    if (!target.isVisible()) target.show();
    target.focus();
  });

  app.whenReady().then(()=>{alerts.register();createHomeWindow();});

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', event => {
    updateAnalysis.stopReading();
    advisor.stop();
    alerts.dispose();
    localAi.dispose();
  });
}
