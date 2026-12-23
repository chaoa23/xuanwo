'use strict';

// 联调真实 main/preload/home 代码，替换 Electron 和 DOM，不调用微信或真实 AI。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');

class Element {
  constructor() {
    Object.assign(this, { value: '', textContent: '', innerHTML: '', children: [], style: {setProperty(k,v) {this[k]=v;}, removeProperty(k) {delete this[k];}}, dataset: {}, scrollTop: 0, scrollHeight: 300, clientHeight: 300 });
    const values = new Set();
    this.classList = {
      add: (...items) => items.forEach(item => values.add(item)),
      remove: (...items) => items.forEach(item => values.delete(item)),
      contains: item => values.has(item),
      toggle: (item, active = !values.has(item)) => active ? values.add(item) : values.delete(item),
    };
  }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.children.push(child); return child; }
  attributes = new Map();
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  removeAttribute(key) { this.attributes.delete(key); }
  addEventListener() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

async function waitFor(predicate, label) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`本地联调超时：${label}`);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanwo-app-test-'));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(`mock:${value}`),
    decryptString: value => value.toString().slice(5),
  };
  const file = path.join(dir,'sample.txt');
  fs.writeFileSync(file,'[2025-10-12 10:00:00] 我: 你好\n[2025-10-12 10:01:00] 对方: 你好');
  let approve = false;
  const report = {
    schema_version: '2.0', hero_summary: { headline: '一起复盘', overview: '先照顾自己' },
    conversation: {}, summary: '脱敏摘要', contribution_analysis: { dimensions: [] }, timeline: [],
    topic_summary: { main_topics: [], emotional_phases: [], unresolved_questions: [] }, metrics: {},
    interaction_patterns: [], risks: { level: 'none', items: [] }, actions: [{ title: '如何照顾自己', text: '先吃饭' }],
    communication_profile: {}, growth_review: {},
  };
  let reply = '连接正常';
  const requests = [];
  const previousFetch = global.fetch;
  global.fetch = async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:19487/v1/chat/completions');
    const body = JSON.parse(init.body);
    assert.equal(body.stream, true);
    requests.push(body);
    const frames = Array.from(reply).map(content => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    frames.push('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    return new Response(frames.join(''), { headers: { 'content-type': 'text/event-stream' } });
  };
  const app = new EventEmitter();
  app.getPath = () => dir;
  app.setPath = () => {};
  app.requestSingleInstanceLock = () => true;
  app.whenReady = () => Promise.resolve();
  const handlers = new Map();
  const ipcRenderer = new EventEmitter();
  let webContents;
  class Window extends EventEmitter {
    constructor() {
      super();
      webContents = { isDestroyed: () => false, send: (channel, payload) => ipcRenderer.emit(channel, {}, payload) };
      this.webContents = webContents;
    }
    isDestroyed() { return false; }
    setMenuBarVisibility() {}
    loadFile() { return Promise.resolve(); }
  }
  const electron = {
    dialog: {
      showOpenDialog: async () => ({filePaths:[file]}),
      showMessageBox: async () => ({response:approve ? 1 : 0}),
    },
    app, safeStorage, BrowserWindow: Window, Menu: { setApplicationMenu() {} },
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler), on() {} },
    screen: { getCursorScreenPoint: () => ({}), getDisplayNearestPoint: () => ({ workAreaSize: { width: 1440, height: 1000 } }) },
  };
  const elements = new Map();
  const html = fs.readFileSync(path.join(__dirname, '../renderer/home.html'), 'utf8');
  for (const match of html.matchAll(/id="([^"]+)"/g)) elements.set(match[1], new Element());
  const localStore = new Map();
  const renderer = vm.createContext({
    console, document: { getElementById: id => elements.get(id) || null, querySelector: () => null,
      querySelectorAll: () => [], createElement: () => new Element(), addEventListener() {} },
    window: { addEventListener() {} },
    localStorage: { getItem: key => localStore.get(key) || null, setItem: (key, value) => localStore.set(key, value), removeItem: key => localStore.delete(key) },
    requestAnimationFrame: callback => callback(), setTimeout, clearTimeout, setInterval, clearInterval,
  });
  let ui;
  try {
    const mainFile = path.join(__dirname, '../main.js');
    const mainRequire = createRequire(mainFile);
    vm.runInNewContext(fs.readFileSync(mainFile, 'utf8'), {
      require: name => name === 'electron' ? electron : name === 'child_process'
        ? { spawn() { throw new Error('联调禁止启动微信桥接'); } } : mainRequire(name),
      __dirname: path.dirname(mainFile), process, console, Buffer, setTimeout, clearTimeout,
    }, { filename: mainFile });
    await waitFor(() => webContents, '创建首页');
    ipcRenderer.invoke = (channel, payload) => Promise.resolve(handlers.get(channel)({ sender: webContents }, payload));
    ipcRenderer.send = () => {};
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../preload.js'), 'utf8'),
      Object.assign(renderer, { require: () => ({ ipcRenderer, contextBridge: { exposeInMainWorld: (name, api) => { renderer.window[name] = api; } } }) }),
      { filename: 'preload.js' });
    renderer.window.xuanwoApp.requestSessionAvatarRefresh = async () => ({});
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/message_display.js'), 'utf8'), renderer, { filename:'message_display.js' });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/conversation.js'), 'utf8'), renderer, { filename: 'conversation.js' });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/report.js'), 'utf8'), renderer, { filename: 'report.js' });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../renderer/home.js'), 'utf8'), renderer, { filename: 'home.js' });
    const evaluate = code => vm.runInContext(code, renderer);
    await evaluate('init()');
    ui = evaluate('state');
    assert.equal(ui.user.id, 'local');
    assert.equal(ui.view, 'settings');
    assert.equal(elements.has('authView'), false);
    assert.equal(elements.has('accountView'), false);
    const untrusted = await handlers.get('get-ai-settings')({ sender: {} });
    assert.equal(untrusted.error.code, 'UNTRUSTED_SENDER');
    assert.equal((await handlers.get('list-ai-models')({sender:{}})).error.code,'UNTRUSTED_SENDER');
    const realList=renderer.window.xuanwoApp.listAiModels;
    let finish;
    renderer.window.xuanwoApp.listAiModels=()=>new Promise(done=>{finish=done;});
    elements.get('settingsBaseUrl').value='https://first.test/v1';
    const pendingList=evaluate('fetchSettingsModels()');
    elements.get('settingsBaseUrl').value='https://other.test/v1';
    evaluate('resetModelLookup()');
    finish(['model-from-first']);
    await pendingList;
    assert.equal(elements.get('modelOptions').children.length,0);
    assert.equal(elements.get('settingsFetchModels').disabled,false);
    assert.equal(elements.get('settingsMessage').textContent,'');
    renderer.window.xuanwoApp.listAiModels=realList;

    for (const [id, value] of Object.entries({ settingsNickname: '本地测试', settingsBaseUrl: 'http://127.0.0.1:19487/v1', settingsApiKey: 'mock-key', settingsModel: 'mock-model' })) elements.get(id).value = value;
    await evaluate('saveSettingsFromForm({preventDefault(){}})');
    assert.equal(elements.get('settingsApiKey').value, '');
    assert.equal('apiKey' in ui.aiSettings, false);
    await evaluate('testAiDraft()');
    assert.match(elements.get('settingsMessage').textContent, /模型可以回复/);

    reply = JSON.stringify(report);
    assert.ok((await handlers.get('import-text')({sender:{}})).canceled);
    await evaluate('openTextImport()');
    assert.equal(ui.sessions.length,0);
    approve = true;
    await evaluate('openTextImport()');
    await waitFor(() => ui.sessions[0]?.analysisStatus === 'completed', '报告完成');
    assert.equal(ui.sessions[0].report.analysisResult.conversation.message_stats.mine, 1);
    await evaluate('openChatForSelectedSession()');
    await waitFor(() => elements.get('chatSuggestions').children.length > 0, '推荐话题显示');
    reply = '慢慢说，我在听。<XUANWO_META>{"chat_summary":{"text":"用户想整理情绪"},"suggestions":[{"title":"下一步","prompt":"接下来怎么办"}]}</XUANWO_META>';
    await evaluate("sendChatMessage('我有点难过')");
    await waitFor(() => ui.chat.messages.some(message => message.role === 'assistant' && message.status === 'completed'), '聊天回复');
    assert.equal(ui.chat.messages.at(-1).text, '慢慢说，我在听。');
    assert.equal(ui.chat.turnSummary.text, '用户想整理情绪');
    assert.equal(ui.chat.suggestions[0].prompt, '接下来怎么办');

    reply = JSON.stringify({ style: { tone: '温和', phrases: ['嗯'] } });
    await evaluate("openEchoForSelectedSession(); state.echo.purpose='closure'; state.echo.continuity='from_start'; state.echo.consentConfirmed=true; startEchoSession()");
    assert.equal(ui.echo.contextReady, true);
    reply = 'AI 模拟：可以慢慢告别。';
    evaluate("addEchoClientMessage('练习告别')");
    await waitFor(() => ui.echo.messages.some(message => message.role === 'assistant' && message.status === 'completed'), '模拟回复');
    assert.equal(ui.echo.messages.at(-1).text, 'AI 模拟：可以慢慢告别。');
    await evaluate('state.deleteSessionId=state.selectedSessionId; deleteSelectedSession()');
    assert.equal(ui.sessions.length, 0);
    assert.equal(ui.echo.messages.length, 0);
    assert.equal(ui.chat.messages.length, 0);
    assert.equal(ui.debugEvents.length, 0);
    const stored = JSON.parse(safeStorage.decryptString(Buffer.from(fs.readFileSync(path.join(dir, 'local-conversations.dat'), 'utf8').slice(5), 'base64')));
    for (const key of ['sources', 'reports', 'conversations']) assert.equal(Object.keys(stored[key]).length, 0);
    assert.equal(requests.length, 5);
    console.log('本地主进程/preload/界面联调通过：设置、分析、推荐、聊天、模拟和关联删除。');
  } finally {
    if (ui) clearTimeout(ui.toastTimer);
    app.emit('before-quit');
    global.fetch = previousFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
