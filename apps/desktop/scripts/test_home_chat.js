'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class FakeElement {
  constructor(id) {
    this.id = id;
    this.children = [];
    this.style = {};
    this.textContent = '';
    this.value = '';
    this.dataset = {};
    this.scrollTop = 0;
    this.scrollHeight = 400;
    this.clientHeight = 300;
    this.classList = {
      values: new Set(),
      add: (...values) => values.forEach((value) => this.classList.values.add(value)),
      remove: (...values) => values.forEach((value) => this.classList.values.delete(value)),
      toggle: (value, enabled) => {
        if (enabled) this.classList.values.add(value);
        else this.classList.values.delete(value);
      },
      contains: (value) => this.classList.values.has(value),
    };
  }

  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  appendChild(child) { this.children.push(child); return child; }
  addEventListener() {}
  setAttribute() {}
}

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
  MessageDisplay:require('../renderer/message_display'),
  console,
  document,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  window: { addEventListener: () => {}, xuanwoApp: {} },
  requestAnimationFrame: (callback) => callback(),
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../renderer/conversation.js'), 'utf8'), sandbox);
const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
vm.runInNewContext(`${source}
this.__chatExports = { createChatStateForSession, handleChatEvent, renderChat, renderChatMessages, normalizeChatMessage, sendChatMessage, cancelChatReply, retryChatReply, handleComposerKey, bindChatResizing, handleReportAction, state };`, sandbox, { filename: 'home.js' });

const { createChatStateForSession, handleChatEvent, renderChatMessages, normalizeChatMessage, sendChatMessage, cancelChatReply, state } = sandbox.__chatExports;
state.user = { email: 'chat-test@example.com' };
state.selectedSessionId = 'session-1';
state.sessions = [{
  id: 'session-1',
  analysisStatus: 'completed',
  accountDisplayName: '我',
  displayName: '对方',
  accountWxid: 'wx-me',
  sourceUsername: 'wx-other',
  serverSessionId: 'server-session',
  sourceVersionId: 'source-1',
  analysisSnapshotId: 'snapshot-1',
  report: { analysisResult: { schema_version: '2.0', hero_summary: { overview: '概览' } } },
}];
state.chat = createChatStateForSession(state.sessions[0]);
state.chat.chatSessionId = 'chat-1';
state.chat.streamId = 'stream-1';
state.chat.contextReady = true;

let cancelRequestCount = 0;
let cancelRequestResolve;
const localStops = [];
sandbox.window.xuanwoApp = {
  createChatSession: async () => ({ chatSessionId: 'chat-1' }),
  startChatStream: async () => ({ streamId: 'stream-send' }),
  cancelChatMessage: () => {
    cancelRequestCount += 1;
    return new Promise((resolve) => { cancelRequestResolve = resolve; });
  },
  stopChatStream: async (payload) => { localStops.push(payload); },
  sendChatMessage: async () => ({ messageId: 'user-1' }),
};

async function waitFor(predicate, timeout = 2000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeout) throw new Error('mock event wait timed out');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function testChatResizing() {
  const oldStorage = sandbox.localStorage;
  const saved = new Map();
  sandbox.localStorage = { getItem:key => saved.get(key), setItem:(key,value) => saved.set(key,value) };
  const el = document.getElementById;
  const panel = el('chatContextPanel');
  const chat = el('chatComposer');
  const echo = el('echoComposer');
  const base = { offsetWidth:1000, offsetHeight:700 };
  for (const [node, target, size, defaultPx] of [
    [el('chatLayout'), panel, 'offsetWidth', 310], [chat, chat, 'offsetHeight', 120], [echo, echo, 'offsetHeight', 140],
  ]) {
    target.parentElement = base;
    node.style.setProperty = (_, value) => { target[size] = parseInt(value, 10); };
    node.style.removeProperty = () => { target[size] = defaultPx; };
  }
  const commands = {};
  for (const id of ['chatSummaryResize','chatSummaryRestore','chatComposerResize','echoComposerResize']) {
    el(id).focus = () => {};
    el(id).addEventListener = (type, run) => { commands[id + type] = run; };
  }
  const press = (id, key) => commands[id + 'Resizekeydown']({ key, preventDefault() {} });
  sandbox.__chatExports.bindChatResizing();
  press('chatSummary', 'ArrowRight');
  assert.equal(panel.offsetWidth, 290);
  press('chatComposer', 'ArrowUp');
  press('echoComposer', 'ArrowDown');
  press('chatSummary', 'End');
  assert.ok(panel.classList.contains('hidden'));
  panel.offsetWidth = chat.offsetHeight = echo.offsetHeight = 0;
  sandbox.__chatExports.bindChatResizing();
  assert.ok(panel.classList.contains('hidden'));
  commands.chatSummaryRestoreclick();
  assert.ok(!panel.classList.contains('hidden'));
  assert.deepEqual([panel.offsetWidth, chat.offsetHeight, echo.offsetHeight], [290, 140, 120]);
  press('chatComposer', 'Enter');
  assert.equal(chat.offsetHeight, 120);
  sandbox.localStorage = oldStorage;
}

;(async () => {
testChatResizing();
const composer = {
  maxLength: 8, value: 'a选区b', selectionStart: 1, selectionEnd: 3,
  form: { querySelector: () => ({ disabled:false }), requestSubmit: () => { composer.sends++; } },
  setRangeText: (s, i, j) => { composer.value = composer.value.slice(0, i) + s + composer.value.slice(j); },
  dispatchEvent() {}, sends: 0,
};
sandbox.Event = class Event {};
const enter = options => {
  let prevented = false;
  sandbox.__chatExports.handleComposerKey({
    key: 'Enter', currentTarget:composer, preventDefault() { prevented = true; }, ...options,
  });
  return prevented;
};
assert.equal(enter({ shiftKey:true }), false, 'Shift+Enter 保留原生换行');
assert.equal(enter({ isComposing:true }), false, '输入法选字不提交');
assert.equal(enter({ keyCode:229 }), false);
assert.equal(enter({ ctrlKey:true }), true);
assert.equal(composer.value, 'a\nb');
assert.equal(composer.sends, 0);
assert.equal(enter({}), true);
enter({ repeat:true });
assert.equal(composer.sends, 1);
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-start', event: 'message.started', data: { assistant_message_id: 'assistant-1', status: 'streaming' } });
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-delta', event: 'message.delta', data: { assistant_message_id: 'assistant-1', sequence: 0, delta: '{"answer":' } });
assert.equal(state.chat.messages[0].text, '{"answer":', 'delta must remain visible as text');
handleChatEvent({ streamId:'stream-1', chatSessionId:'chat-1', eventId:'initial', event:'suggestions', data:{items:[{title:'最初的建议'}]} });
assert.equal(state.chat.pendingSuggestions[0].title,'最初的建议');
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-completed', event: 'message.completed', data: {
  message: { assistant_message_id: 'assistant-1', text: '完整回复' },
  FINAL_METADATA: {
    schema_version: 'chat_turn.v1',
    suggestions: [],
    chat_summary: { status: 'partial', key_facts: ['已经说清楚一件事'] },
  },
} });
assert.equal(state.chat.messages[0].text, '完整回复');
assert.deepEqual(state.chat.suggestions, []);
assert.equal(state.chat.turnSummary.status, 'partial');

const fullQuotes=Array.from({length:20},(_,i)=>({ref:'m'+(i+1),chatSessionId:'session-1'}));
assert.deepEqual(normalizeChatMessage({role:'user',quotes:fullQuotes}).quotes,fullQuotes);

const oldReply='原有导图\n< XUANWO_META>{"chat_summary":{"text":"隐藏摘要"}}</ XUANWO_META>';
const replayOldMeta=createChatStateForSession({chatMessages:[{role:'user',text:oldReply},{role:'assistant',text:oldReply,displayText:oldReply}]});
assert.equal(replayOldMeta.messages[0].text,oldReply);
assert.equal(replayOldMeta.messages[1].text,'原有导图');
assert.equal(replayOldMeta.messages[1].displayText,'原有导图');

const transfer = normalizeChatMessage({
  id: 'transfer-1',
  role: 'assistant',
  type: 'transfer',
  amount: '不应展示的金额',
  remark: '不应展示的备注',
  payment_status: '不应展示的状态',
});
assert.equal(transfer.isTransfer, true);
assert.equal(transfer.isNonText, true);
assert.equal(transfer.displayText, '微信转账消息');
assert.equal(transfer.displayText.includes('金额'), false);
assert.equal(transfer.displayText.includes('备注'), false);
assert.equal(transfer.displayText.includes('状态'), false);

const transferWithDisplayText = normalizeChatMessage({
  id: 'transfer-2',
  role: 'assistant',
  message_type: 'message',
  message_subtype: 'wechat_transfer',
  display_text: '微信转账消息',
});
assert.equal(transferWithDisplayText.isTransfer, true);
assert.equal(transferWithDisplayText.displayText, '微信转账消息');

assert.equal(normalizeChatMessage({type:'emoji',displayText:'[表情]'}).displayText,'[动画表情]');
assert.equal(normalizeChatMessage({type:'message_event',message_type:'voice',transcription:'有空吗'}).displayText,'[语音消息] 有空吗');
assert.equal(normalizeChatMessage({type:'image',content:'<img>'}).displayText,'[图片]');
const legacyText = normalizeChatMessage({ id: 'text-1', role: 'user', message_type: 'text', content: '旧字段普通文本' });
assert.equal(legacyText.isNonText, false);
assert.equal(legacyText.displayText, '旧字段普通文本');

const messagesBeforeRender = state.chat.messages;
state.chat.messages = [
  { role:'user', text:'**原文**' },
  { role:'assistant', text:'## 简单看看\n**结论**\n- 一\n- 二\n| 一项 | 占比 |\n| --- | ---: |\n| 消息 | 55.2% |\n| 变化 | 129% |\n> 原话\n~~~\n<img src=x onerror=alert(1)>\n~~~\n![示例](https://example.invalid/img)' },
];
renderChatMessages();
const rows = elements.get('chatMessages').children;
assert.equal(rows[0].children[1].textContent, '**原文**');
const markdown = rows[1].children[1];
function allNodes(node) {
  return typeof node === 'string' ? [] : [node, ...node.children.flatMap(allNodes)];
}
const nodes = allNodes(markdown);
for (const tag of ['h4','strong','ul','table','blockquote','pre','code']) {
  assert.ok(nodes.some(n => n.id === tag), '缺少 ' + tag);
}
assert.equal(nodes.filter(n => n.className === 'chat-meter').length, 1);
assert.equal(nodes.find(n => n.className === 'chat-meter').children[0].style.width, '55.2%');
assert.ok(!nodes.some(n => ['img','a','script'].includes(n.id)));
state.chat.messages = [transfer];
renderChatMessages();
assert.equal(elements.get('chatMessages').children[0].children[1].textContent, '微信转账消息');
state.chat.messages = messagesBeforeRender;
renderChatMessages();

state.chat.awaitingReply = false;
let sentStructuredMessage = false;
sandbox.window.xuanwoApp.sendChatMessage = async () => {
  sentStructuredMessage = true;
  return { messageId: 'should-not-send' };
};
void sendChatMessage({ type: 'transfer', amount: '不应发送' });
await new Promise((resolve) => setTimeout(resolve, 10));
assert.equal(sentStructuredMessage, false, 'non-text messages must not be sent as natural language');
sandbox.window.xuanwoApp.sendChatMessage = async () => ({ messageId: 'user-1' });

handleChatEvent({ streamId: 'old-stream', chatSessionId: 'chat-1', event: 'message.delta', data: { delta: '旧任务不能覆盖新任务' } });
assert.equal(state.chat.messages[0].text, '完整回复');

state.chat.activeMessageId = 'user-1';
state.chat.awaitingReply = true;
cancelChatReply();
cancelChatReply();
assert.equal(cancelRequestCount, 1, 'repeated cancel clicks must be idempotent');
cancelRequestResolve({ status: 'cancelling' });
await waitFor(() => !state.chat.cancelRequestInFlight);
assert.equal(state.chat.streamStatus, 'cancelling');

const beforeCancelledDelta = state.chat.messages[0].text;
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-cancelling', event: 'cancelling', data: {} });
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-cancel-delta', event: 'message.delta', data: { delta: 'cancelled content' } });
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-cancel-completed', event: 'message.completed', data: {
  message: { assistant_message_id: 'assistant-1', text: 'must not complete' },
  FINAL_METADATA: { chat_summary: { status: 'must not load' }, suggestions: [{ title: 'must not load' }] },
} });
assert.equal(state.chat.messages[0].text, beforeCancelledDelta, 'cancelled stream delta must be ignored');
assert.equal(state.chat.turnSummary.status, 'partial', 'cancelled stream must not load FINAL_METADATA');
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-cancelled', event: 'cancelled', data: {} });
assert.equal(state.chat.streamId, 'stream-1', 'cancelled must wait for done before releasing stream');
handleChatEvent({ streamId: 'stream-1', chatSessionId: 'chat-1', eventId: 'evt-done-cancelled', event: 'done', data: {} });
assert.equal(state.chat.streamStatus, 'cancelled');
assert.equal(state.chat.streamId, '');

state.chat.streamId = 'stream-404';
state.chat.activeMessageId = 'user-404';
state.chat.awaitingReply = true;
state.chat.cancelRequested = false;
sandbox.window.xuanwoApp.cancelChatMessage = async () => {
  const error = new Error('compatibility endpoint unavailable');
  error.code = 'HTTP_404';
  error.status = 404;
  throw error;
};
cancelChatReply();
await waitFor(() => state.chat.streamId === '');
assert.equal(localStops.length, 1, '404 cancellation must fall back to local abort');
assert.equal(state.chat.streamStatus, 'cancelled');

state.chat.streamId = 'stream-network';
state.chat.activeMessageId = 'user-network';
state.chat.awaitingReply = true;
state.chat.cancelRequested = false;
sandbox.window.xuanwoApp.cancelChatMessage = async () => {
  const error = new Error('server unavailable');
  error.code = 'APP_NETWORK_ERROR';
  throw error;
};
cancelChatReply();
await waitFor(() => state.chat.streamId === '');
assert.equal(localStops.length, 2, 'server outage must still abort the local stream');
assert.equal(state.chat.streamStatus, 'cancelled');

state.chat.streamId = 'stream-new';
state.chat.chatSessionId = 'chat-1';
state.chat.awaitingReply = true;
state.chat.cancelRequested = false;
state.chat.activeMessageId = 'user-new';
const newText = state.chat.messages[0].text;
handleChatEvent({ streamId: 'stream-404', chatSessionId: 'chat-1', eventId: 'evt-old-after-new', event: 'message.delta', data: { delta: 'old stream overwrite' } });
assert.equal(state.chat.messages[0].text, newText, 'old stream must not update new task');

state.chat.streamId = 'stream-send';
state.chat.awaitingReply = false;
state.chat.cancelRequested = false;
state.chat.activeMessageId = '';
void sendChatMessage('save message id');
await waitFor(() => state.chat.activeMessageId === 'user-1');
assert.equal(state.chat.activeMessageId, 'user-1', 'send response message id must be retained');

// 0.1.21 失败记录只保存最后一条问题，重新打开不能自动发送，更不能错发给新版报告。
const question='选第二个，但我还有点紧张';
const prior={...state.sessions[0],chatSessionId:'chat-1',analysisSnapshotId:'snapshot',
  chatLastMessage:question,chatMessages:[{role:'user',text:question,id:'legacy-user'}]};
delete prior.chatFailure;
state.sessions=[prior];
state.chat=createChatStateForSession(prior);
state.chat.streamId='resume';
sandbox.__chatExports.renderChat();
assert.equal(state.chat.streamStatus,'error');
assert.ok(!elements.get('chatRetryButton').classList.contains('hidden'));
const replay=[];
sandbox.window.xuanwoApp.sendChatMessage=async data=>{replay.push(data);return {messageId:'retry'};};
sandbox.__chatExports.retryChatReply();
sandbox.__chatExports.retryChatReply();
await waitFor(()=>state.chat.activeMessageId==='retry');
assert.equal(replay.length,1);
assert.equal(replay[0].retryCode,'CHAT_UNFINISHED');
assert.equal(replay[0].message,question);
const sendEvent=(event,data)=>handleChatEvent({streamId:state.chat.streamId,chatSessionId:'chat-1',event,data});
sendEvent('message.started',{assistant_message_id:'half'});
sendEvent('message.delta',{assistant_message_id:'half',delta:'写到一半'});
sendEvent('error',{code:'AI_STREAM_INTERRUPTED',message:'sensitive response',retryable:true});
assert.equal(state.chat.streamStatus,'error');
assert.doesNotMatch(elements.get('chatStreamStatus').textContent,/sensitive/);
assert.equal(state.chat.messages.at(-1).text,'写到一半');
state.chat=createChatStateForSession(prior);
assert.equal(state.chat.problem.code,'AI_STREAM_INTERRUPTED');
state.chat.streamId='resume-2';
sandbox.__chatExports.retryChatReply();
await waitFor(()=>state.chat.activeMessageId==='retry');
sendEvent('message.started',{assistant_message_id:'full'});
sendEvent('message.completed',{message:{id:'full',text:'新的完整回答'}});
sendEvent('done',{});
assert.deepEqual(Array.from(state.chat.messages,m=>m.text),[question,'新的完整回答']);
assert.equal(createChatStateForSession(prior).streamStatus,'idle');
assert.ok(elements.get('chatStreamStatus').hidden);

// 报告完成时聊聊还在回复。先接完这次回答，再换到新来源，保留用户正在写的下一条。
state.view='chat';
state.chat.streamId='pending-update';
sendEvent('message.started',{assistant_message_id:'pending-answer'});
sendEvent('message.delta',{assistant_message_id:'pending-answer',delta:'这次的'});
state.chat.nextReport=prior.analysisSnapshotId='report-2';
state.chat.nextRecords='records-2';
prior.sourceVersionId='version-2';
state.chat.quoteDraft=[{ref:'m11',text:'约定',recordVersion:'records-2'}];
document.getElementById('chatInput').value='我的问题';
sandbox.window.xuanwoApp.startChatStream=async()=>({streamId:'new-stream',chatSessionId:'chat-2'});
sandbox.__chatExports.renderChat();
assert.equal(state.chat.streamId,'pending-update');
sendEvent('message.completed',{message:{id:'pending-answer',text:'这次的完整回答'}});
await waitFor(()=>state.chat.streamId==='new-stream');
assert.equal(state.chat.messages.at(-1).text,'这次的完整回答');
assert.equal(state.chat.chatSessionId,'chat-2');
assert.equal(state.chat.quoteDraft[0].ref,'m11');
assert.equal(state.chat.quoteDraft[0].recordVersion,undefined);
assert.equal(elements.get('chatInput').value,'我的问题');

// 只复核既有记录时，不存在新 recordVersion，但引用编号仍属于同一份消息。
state.chat.nextReport=prior.analysisSnapshotId='report-3';
state.chat.sameRecords=true;
prior.sourceVersionId='version-3';
sandbox.__chatExports.renderChat();
assert.equal(state.chat.quoteDraft[0].ref,'m11');
assert.equal(elements.get('chatInput').value,'我的问题');

state.view='report';
const suggestion={dataset:{reportActionTitle:'先确认时间'}};
let resolveDecision;
sandbox.window.askDecision=()=>new Promise(resolve=>{resolveDecision=resolve;});
const reject=sandbox.__chatExports.handleReportAction(suggestion);
resolveDecision(false);
await reject;
assert.equal(elements.get('chatInput').value,'我的问题');
const changed=sandbox.__chatExports.handleReportAction(suggestion);
elements.get('chatInput').value='新草稿';
resolveDecision(true);
await changed;
assert.equal(state.view,'report');
assert.equal(elements.get('chatInput').value,'新草稿','等待确认时草稿已变化，不覆盖新文字');

console.log('home chat state tests passed');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
