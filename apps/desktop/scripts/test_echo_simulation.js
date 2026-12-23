const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

async function waitFor(predicate, timeout = 2000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('mock event wait timed out');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

class FakeElement {
  constructor(id) {
    this.id = id;
    this.children = [];
    this.textContent = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.dataset = {};
    this.scrollTop = 0;
    this.scrollHeight = 400;
    this.clientHeight = 300;
    this.classList = {
      values: new Set(),
      add: (...values) => values.forEach((value) => this.classList.values.add(value)),
      remove: (...values) => values.forEach((value) => this.classList.values.delete(value)),
      toggle: (value, enabled) => { if (enabled) this.classList.values.add(value); else this.classList.values.delete(value); },
      contains: (value) => this.classList.values.has(value),
    };
  }

  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.children.push(child); return child; }
  addEventListener() {}
  setAttribute() {}
}

async function testRendererState() {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new FakeElement(id));
      return elements.get(id);
    },
    querySelector: () => new FakeElement('view-stack'),
    querySelectorAll: () => [],
    createElement: (tag) => new FakeElement(tag),
    addEventListener() {},
  };
  const sandbox = {
    console,
    document,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    window: { addEventListener: () => {}, xuanwoApp: {} },
    navigator: { clipboard: { writeText: async () => {} } },
    requestAnimationFrame: (callback) => callback(),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../renderer/conversation.js'), 'utf8'), sandbox);
  const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
  vm.runInNewContext(`${source}
this.__echoExports = { createEchoStateForSession, handleEchoEvent, startEchoSession, cancelEchoReply,
  addEchoClientMessage, retryEchoReply, changeEchoPractice, selectEchoRecord, resumeEchoSession,
  deleteEchoSession, stopEchoStreamForUi, getEchoRecords, saveEchoSettings, renderEcho, state };`, sandbox, { filename: 'home.js' });
  const { createEchoStateForSession, handleEchoEvent, startEchoSession, cancelEchoReply, addEchoClientMessage,
    retryEchoReply, changeEchoPractice, selectEchoRecord, resumeEchoSession, deleteEchoSession,
    stopEchoStreamForUi, getEchoRecords, saveEchoSettings, renderEcho, state } = sandbox.__echoExports;
  const get = id => document.getElementById(id);
  state.user = { email: 'echo-test@example.com' };
  state.view = 'echo';
  state.selectedSessionId = 'session-1';
  const session = { id: 'session-1', analysisStatus: 'completed', serverSessionId: 'source-1',
    sourceVersionId: 'v1', report: { analysisSnapshotId: 'report-1' } };
  state.sessions = [session];
  state.echo = createEchoStateForSession(state.sessions[0]);
  renderEcho();
  assert.equal(get('echoConfirmButton').disabled, true);
  state.echo.purpose = 'closure';
  state.echo.continuity = 'from_start';
  await startEchoSession();
  assert.equal(state.echo.busy, false);
  assert.equal(state.echo.simulationSessionId, '', 'no implicit consent for new simulations');
  state.echo.consentConfirmed = true;

  let createCount = 0;
  let cancelCount = 0;
  let sends = 0;
  const localStops = [];
  sandbox.window.xuanwoApp = {
    createEchoSession: async payload => {
      assert.equal(payload.sourceVersionId, session.sourceVersionId);
      assert.equal(payload.analysisSnapshotId, session.report.analysisSnapshotId);
      createCount += 1;
      return { simulationSessionId: 'simulation-' + createCount, suggestions: [] };
    },
    startEchoStream: async payload => {
      assert.equal(payload.sourceVersionId, session.sourceVersionId);
      assert.equal(payload.analysisSnapshotId, session.report.analysisSnapshotId);
      return { streamId: 'echo-stream-1' };
    },
    sendEchoMessage: async () => ({ messageId: 'message-' + ++sends }),
    cancelEchoMessage: async () => { cancelCount += 1; return { status: 'cancelling' }; },
    stopEchoStream: async (payload) => { localStops.push(payload); },
  };

  await Promise.all([startEchoSession(), startEchoSession()]);
  assert.equal(createCount, 1);
  assert.equal(state.echo.contextReady, true);
  handleEchoEvent({ streamId: 'echo-stream-1', chatSessionId: 'simulation-1', event: 'simulation.started', data: { disclosure: { text: '不是对方本人' }, boundary: { headline: '模拟边界', items: [] }, suggestions: [] } });
  handleEchoEvent({ streamId: 'echo-stream-1', chatSessionId: 'simulation-1', event: 'message.started', data: { assistant_message_id: 'assistant-1' } });
  assert.equal(get('echoTypingLabel').textContent, '对方正在输入...');
  assert.equal(get('echoMessages').children.length, 0, '等待回复时不出现气泡');
  handleEchoEvent({ streamId: 'echo-stream-1', chatSessionId: 'simulation-1', event: 'message.delta', data: { assistant_message_id: 'assistant-1', delta: '{"answer":' } });
  assert.equal(state.echo.messages[0].text, '{"answer":', 'partial JSON must remain plain text');
  assert.equal(get('echoMessages').children.length, 0, '等待完成后再显示整条模拟消息');
  handleEchoEvent({ streamId: 'echo-stream-1', chatSessionId: 'simulation-1', event: 'message.completed', data: { message: { assistant_message_id: 'assistant-1', text: '完整模拟回复' }, FINAL_METADATA: { suggestions: [] } } });
  assert.equal(state.echo.messages[0].text, '完整模拟回复');
  assert.equal(get('echoTypingLabel').textContent, 'AI 模拟');
  assert.equal(get('echoMessages').children.length, 1);
  handleEchoEvent({ streamId: 'echo-stream-1', chatSessionId: 'simulation-1', event: 'done', data: {} });
  assert.equal(state.echo.streamStatus, 'completed');

  const emit = (event, data = {}) => handleEchoEvent({ streamId: 'echo-stream-1', chatSessionId: 'simulation-1', event, data });
  assert.equal(state.echo.streamId, 'echo-stream-1');
  addEchoClientMessage('第二轮');
  await waitFor(() => state.echo.activeMessageId);
  emit('message.started', { assistant_message_id: 'answer-2' });
  emit('error', { retryable: true, message: '模型暂时不可用' });
  assert.equal(state.echo.awaitingReply, false);
  assert.equal(get('echoStreamStatus').textContent, '模型暂时不可用');
  assert.equal(get('echoTypingLabel').textContent, 'AI 模拟');
  assert.equal(state.echo.messages.length, 2, 'empty pending bubble should be removed');
  assert.equal(sends, 1, 'retryable does not authorize another paid message');
  get('echoInput').value = '下一轮的草稿';
  retryEchoReply();
  retryEchoReply();
  await waitFor(() => state.echo.activeMessageId);
  emit('message.started', { assistant_message_id: 'answer-3' });
  emit('message.completed', { message: { text: '第二轮回复' } });
  emit('done');
  assert.equal(sends, 2);
  assert.equal(state.echo.messages.filter(item => item.role === 'user').length, 1);
  assert.equal(state.echo.messages.at(-1).text, '第二轮回复');
  assert.equal(get('echoInput').value, '下一轮的草稿');
  addEchoClientMessage('停止这次回复');
  await waitFor(() => state.echo.activeMessageId);
  emit('message.started', { assistant_message_id: 'answer-4' });
  emit('message.delta', { delta: '部分回复' });
  cancelEchoReply();
  cancelEchoReply();
  await waitFor(() => cancelCount === 1);
  await waitFor(() => !state.echo.cancelRequestInFlight);
  assert.equal(state.echo.streamStatus, 'cancelling');
  emit('cancelled');
  emit('done');
  assert.equal(state.echo.streamStatus, 'cancelled');
  assert.equal(state.echo.messages.at(-1).status, 'interrupted');
  assert.equal(state.echo.streamId, 'echo-stream-1');

  state.echo.streamId = 'echo-stream-404';
  state.echo.activeMessageId = 'message-404';
  state.echo.awaitingReply = true;
  state.echo.cancelRequested = false;
  sandbox.window.xuanwoApp.cancelEchoMessage = async () => {
    const error = new Error('compatibility endpoint unavailable');
    error.code = 'HTTP_404';
    error.status = 404;
    throw error;
  };
  cancelEchoReply();
  await waitFor(() => state.echo.streamId === '');
  assert.equal(localStops.length, 1);
  assert.equal(state.echo.streamStatus, 'cancelled');

  state.echo.simulationSessionId = 'simulation-1';
  state.echo.sessionPurpose = 'closure';
  state.echo.sessionContinuity = 'from_start';
  state.echo.sessionCustomGoal = '';
  state.echo.purpose = 'reconnect';
  state.echo.continuity = 'from_start';
  state.echo.consentConfirmed = true;
  sandbox.window.xuanwoApp.cancelEchoMessage = async () => ({ status: 'cancelling' });
  await startEchoSession();
  assert.equal(createCount, 2, 'changing purpose must create a new simulation session');
  const oldText = state.echo.messages[0]?.text || '';
  handleEchoEvent({ streamId: 'old-stream', chatSessionId: state.echo.simulationSessionId, event: 'message.delta', data: { delta: 'old stream' } });
  assert.equal(state.echo.messages[0]?.text || '', oldText);
  assert.equal(get('echoInput').value, '');
  assert.equal(session.echoHistory.length, 1);
  assert.equal(session.echoHistory[0].purpose, 'closure');
  assert.equal(session.echoHistory[0].messages[0].text, '完整模拟回复');
  get('echoInput').value = '第二次练习的草稿';
  changeEchoPractice();
  assert.equal(state.echo.consentConfirmed, false);
  state.echo.purpose = 'custom';
  state.echo.customGoal = '   ';
  state.echo.consentConfirmed = true;
  await startEchoSession();
  assert.equal(createCount, 2, 'an empty custom goal is invalid');
  state.echo.consentConfirmed = false;
  state.echo.purpose = 'closure';
  renderEcho();
  assert.equal(get('echoConfirmLabel').textContent, '继续练习');
  await startEchoSession();
  assert.equal(createCount, 2);
  assert.equal(state.echo.simulationSessionId, 'simulation-1');
  assert.equal(get('echoInput').value, '下一轮的草稿');
  assert.ok(!JSON.stringify(session).includes('草稿'), 'draft stays in memory only');
  stopEchoStreamForUi();
  state.echo = createEchoStateForSession(session);
  assert.equal(state.echo.step, 'resume');
  selectEchoRecord('simulation-2');
  await resumeEchoSession();
  assert.equal(get('echoInput').value, '第二次练习的草稿');
  assert.equal(createCount, 2);
  sandbox.window.xuanwoApp.updateEchoSettings = async ({ settings }) => ({ settings });
  get('echoQuietStart').value = '21:30';
  await saveEchoSettings();
  assert.equal(session.echoSimulation.settings.quietHours.start, '21:30');
  let deleted = '';
  sandbox.window.xuanwoApp.deleteEchoSession = async payload => { deleted = payload.simulationSessionId; };
  sandbox.window.askDecision = async options => {
    assert.equal(options.danger,true);
    return false;
  };
  await deleteEchoSession();
  assert.equal(deleted, '');
  sandbox.window.askDecision = async () => true;
  await deleteEchoSession();
  assert.equal(deleted, 'simulation-2');
  assert.equal(getEchoRecords(session).length, 1);
  assert.equal(state.echo.simulationSessionId, 'simulation-1');
  assert.equal(state.echo.step, 'resume');

  session.report.analysisSnapshotId = 'report-2';
  await resumeEchoSession();
  assert.equal(state.echo.readOnly, true);
  assert.equal(state.echo.contextReady, false);
  assert.equal(createCount, 2);
  changeEchoPractice();
  state.echo.purpose = 'closure';
  await startEchoSession();
  assert.equal(createCount, 2, 'old versions cannot be recreated without consent');
  state.echo.consentConfirmed = true;
  const startStream = sandbox.window.xuanwoApp.startEchoStream;
  sandbox.window.xuanwoApp.startEchoStream = async () => { throw new Error('连接失败'); };
  await startEchoSession();
  assert.equal(createCount, 3);
  assert.equal(state.echo.step, 'resume');
  assert.equal(get('echoLaunchError').textContent, '连接失败');
  sandbox.window.xuanwoApp.startEchoStream = startStream;
  await resumeEchoSession();
  assert.equal(createCount, 3, 'a failed subscription must not trigger a second model call');
  assert.equal(state.echo.contextReady, true);
  stopEchoStreamForUi();
  delete session.echoSimulation.sourceVersionId;
  delete session.echoSimulation.analysisSnapshotId;
  state.echo = createEchoStateForSession(session);
  sandbox.window.xuanwoApp.startEchoStream = async () => { throw Object.assign(new Error('旧版本'), { code: 'SIMULATION_CONTEXT_CHANGED' }); };
  await resumeEchoSession();
  assert.equal(state.echo.readOnly, true);
  assert.equal(createCount, 3);
  clearTimeout(state.toastTimer);
}

(async () => {
  await testRendererState();
  console.log('echo simulation renderer tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
