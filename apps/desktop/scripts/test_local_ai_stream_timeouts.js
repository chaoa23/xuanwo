'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createLocalAiRuntime } = require('./local_ai_runtime');

const validReport = JSON.stringify({
  schema_version: '2.0',
  hero_summary: { headline: '测试摘要', overview: '脱敏内容' },
  conversation: {}, summary: '脱敏测试', contribution_analysis: {}, timeline: [],
  topic_summary: {}, metrics: {}, interaction_patterns: [], risks: {}, actions: [],
  communication_profile: {}, growth_review: {},
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function frame(value) {
  return `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\n\n`;
}

function sseResponse(script, { holdOpen = false, onCancel = () => {}, onEnqueue = () => {} } = {}) {
  let timer;
  let controllerRef;
  let stopped = false;
  let abortHandler;
  const body = new ReadableStream({
    start(controller) {
      controllerRef = controller;
      let index = 0;
      const sendNext = () => {
        if (stopped) return;
        if (index >= script.length) {
          if (!holdOpen) controller.close();
          return;
        }
        const item = script[index++];
        timer = setTimeout(() => {
          if (stopped) return;
          controller.enqueue(new TextEncoder().encode(item.text));
          onEnqueue();
          sendNext();
        }, item.delay || 0);
      };
      sendNext();
    },
    cancel() {
      stopped = true;
      clearTimeout(timer);
      onCancel();
    },
  });

  return {
    response: new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    attachSignal(signal) {
      abortHandler = () => {
        stopped = true;
        clearTimeout(timer);
        try { controllerRef?.error(new Error('mock stream aborted')); } catch { /* stream already closed */ }
      };
      if (signal.aborted) abortHandler();
      else signal.addEventListener('abort', abortHandler, { once: true });
    },
  };
}

function event(text, delay = 0) {
  return { text, delay };
}

function fixture(t, options = {}) {
  const { baseUrl = 'http://localhost:11434/v1', ...runtimeOverrides } = options;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xuanwo-stream-timeout-'));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(value, 'utf8'),
    decryptString: value => Buffer.from(value).toString('utf8'),
  };
  const events = [];
  let responder = () => sseResponse([event(frame({ choices: [{ delta: { content: validReport } }] })), event(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }))]);
  const runtime = createLocalAiRuntime({
    safeStorage,
    getDataDir: () => dir,
    timeoutMs: 180,
    maxDurationMs: 2400,
    onAnalysisEvent: value => events.push(value),
    fetchImpl: async (_url, init) => {
      const mock = await responder(init);
      mock.attachSignal(init.signal);
      return mock.response;
    },
    ...runtimeOverrides,
  });
  t.after(() => {
    runtime.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  runtime.saveSettings({ baseUrl, model: 'mock-model' });
  const source = runtime.storeSource({
    account: { wxid: 'mock-self', displayName: '我' },
    conversation: { username: 'mock-other' },
    chatText: '脱敏测试消息',
    localStats: { conversation: { message_stats: { total: 1, mine: 1, other: 0 } } },
  }).server;
  return {
    dir, events, runtime, source,
    respond: callback => { responder = callback; },
    reports: () => Object.keys(JSON.parse(safeStorage.decryptString(Buffer.from(
      fs.readFileSync(path.join(dir, 'local-conversations.dat'), 'utf8').slice(5), 'base64',
    ))).reports),
    async run() {
      const task = runtime.startFirstChatStream({ ...source, operationId: `mock-${Date.now()}` });
      const terminal = await waitForTerminal(events, task.taskId);
      return { task, terminal };
    },
  };
}

async function startHttpMock(t) {
  let stopFrameSent;
  let resolveStopFrame;
  stopFrameSent = new Promise(resolve => { resolveStopFrame = resolve; });
  const closeSignals = new Map();
  const closeWaiters = new Map();

  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    response.flushHeaders();
    closeSignals.set(request.url, new Promise(resolve => closeWaiters.set(request.url, resolve)));
    response.once('close', () => closeWaiters.get(request.url)?.());
    if (request.url === '/stall/chat/completions') return;

    const chunks = textFrames(validReport, 9, 0).map(item => item.text);
    let index = 0;
    const timer = setInterval(() => {
      if (index < chunks.length) {
        response.write(chunks[index++]);
        return;
      }
      clearInterval(timer);
      response.write(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
      resolveStopFrame();
      // Intentionally leave the response and TCP connection open after stop.
    }, 45);
    response.once('close', () => clearInterval(timer));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    stopFrameSent,
    waitForClose: url => closeSignals.get(url),
  };
}

async function waitForTerminal(events, taskId, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const terminal = events.find(item => item.taskId === taskId && ['completed', 'error', 'cancelled'].includes(item.event));
    if (terminal) return terminal;
    await sleep(5);
  }
  throw new Error(`analysis task ${taskId} did not reach a terminal event`);
}

function textFrames(text, count, delay) {
  const chunkSize = Math.ceil(text.length / count);
  const chunks = [];
  for (let offset = 0; offset < text.length; offset += chunkSize) {
    chunks.push(event(frame({ choices: [{ delta: { content: text.slice(offset, offset + chunkSize) } }] }), delay));
  }
  return chunks;
}

async function simulationFixture(t) {
  const f = fixture(t, { timeoutMs: 350 });
  const stop = event(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
  f.respond(() => sseResponse([...textFrames('{"style":{"tone":"温和"}}', 1, 0), stop]));
  const session = await f.runtime.createSimulationSession({
    sourceSessionId: f.source.sessionId, purpose: 'reconnect', continuity: 'from_start',
  });
  const events = [];
  const subscribe = () => f.runtime.startSimulationStream({ ...session, onEvent: item => events.push(item) });
  const send = () => f.runtime.sendSimulationMessage({ ...session, message: '最近怎么样' });
  async function waitForEvent(name) {
    const deadline = Date.now() + 2000;
    while (!events.some(item => item.event === name)) {
      if (Date.now() >= deadline) throw new Error(`未收到模拟事件 ${name}`);
      await sleep(5);
    }
    return events.find(item => item.event === name);
  }
  return { ...f, stop, session, events, subscribe, send, waitForEvent };
}

test('模拟中断后可在原订阅内重试，只保留成功轮，取消不残留半句', async t => {
  const f = await simulationFixture(t);
  f.subscribe();
  const requests = [];
  f.respond(init => {
    requests.push(JSON.parse(init.body).messages);
    return sseResponse(textFrames('未完成的半句', 1, 0), { holdOpen: requests.length === 2 });
  });
  f.send();
  const failed = await f.waitForEvent('error');
  assert.equal(failed.data.code, 'AI_STREAM_INTERRUPTED');
  assert.match(failed.data.message, /重试这条消息/);
  assert.equal(f.events.some(item => item.event === 'message.completed'), false);
  f.events.length = 0;
  const operation = f.send();
  await f.waitForEvent('message.delta');
  f.runtime.cancelSimulationMessage({ ...f.session, messageId: operation.messageId });
  await f.waitForEvent('done');
  assert.equal(f.events.at(-2).event, 'cancelled');
  f.events.length = 0;
  f.respond(init => {
    requests.push(JSON.parse(init.body).messages);
    return sseResponse([...textFrames('还好啊', 3, 0), f.stop]);
  });
  f.send();
  await f.waitForEvent('done');
  assert.equal(f.events.filter(item => item.event === 'message.completed').length, 1);
  assert.deepEqual(requests[0], requests[1]);
  assert.deepEqual(requests[0], requests[2]);
  assert.match(requests[0][0].content, /练习重新认识/);
  f.events.length = 0;
  f.send();
  await f.waitForEvent('done');
  assert.equal(requests.length, 4);
  assert.deepEqual(requests[3].slice(2, 4), [
    { role: 'user', content: '最近怎么样' }, { role: 'assistant', content: '还好啊' },
  ]);
  assert.doesNotMatch(JSON.stringify(requests), /未完成的半句/);
});

test('旧视图停止与重开交错时，未发送的旧消息不扣请求，新流不被旧事件打断', async t => {
  const f = await simulationFixture(t);
  const old = f.subscribe();
  let calls = 0;
  f.respond(() => {
    calls += 1;
    return sseResponse([...textFrames('嗯', 1, 0), f.stop]);
  });
  f.send();
  f.runtime.stopEventStream(old);
  const current = f.subscribe();
  f.send();
  f.runtime.stopEventStream(old);
  await f.waitForEvent('done');
  assert.equal(calls, 1);
  assert.ok(f.events.every(item => item.streamId === current.streamId));
  assert.deepEqual(f.events.filter(item => item.event !== 'summary').map(item => item.event),
    ['message.started', 'message.delta', 'message.completed', 'done']);
});

test('持续收到文字超过空闲限时仍成功', async t => {
  const f = fixture(t, { timeoutMs: 140, maxDurationMs: 1800 });
  f.respond(() => sseResponse([
    ...textFrames(validReport, 8, 55),
    event(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] })),
  ]));
  const { terminal } = await f.run();
  assert.equal(terminal.event, 'completed');
  assert.equal(f.reports().length, 1);
});

test('reasoning_content 活动刷新空闲时限', async t => {
  const f = fixture(t, { timeoutMs: 140, maxDurationMs: 1800 });
  const reasoning = Array.from({ length: 5 }, () => event(frame({ choices: [{ delta: { reasoning_content: 'thinking' } }] }), 55));
  f.respond(() => sseResponse([
    ...reasoning,
    ...textFrames(validReport, 3, 0),
    event(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] })),
  ]));
  assert.equal((await f.run()).terminal.event, 'completed');
});

test('成功响应头刷新一次空闲窗口', async t => {
  const f = fixture(t, { timeoutMs: 150, maxDurationMs: 1800 });
  f.respond(async () => {
    await sleep(105);
    return sseResponse([
      event(frame({ choices: [{ delta: { content: validReport } }] }), 95),
      event(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] })),
    ]);
  });
  assert.equal((await f.run()).terminal.event, 'completed');
});

test('连接空闲及只有 SSE comment/空 choices 时都会触发空闲超时', async t => {
  for (const [label, script] of [
    ['no bytes', []],
    ['comment heartbeats', Array.from({ length: 12 }, () => event(': keep-alive\n\n', 35))],
    ['empty choices', Array.from({ length: 12 }, () => event(frame({ choices: [] }), 35))],
  ]) {
    await t.test(label, async st => {
      const f = fixture(st, { timeoutMs: 150, maxDurationMs: 1600 });
      let delivered = 0;
      f.respond(() => sseResponse(script, { holdOpen: true, onEnqueue: () => { delivered += 1; } }));
      const { terminal } = await f.run();
      assert.equal(terminal.event, 'error');
      assert.equal(terminal.data.code, 'AI_PROVIDER_TIMEOUT');
      if (script.length) assert.ok(delivered < script.length, `${label} must not refresh the idle deadline`);
      assert.ok(f.runtime.getSource(f.source).chatText);
      assert.equal(f.reports().length, 0);
    });
  }
});

test('fetch 在 response headers 前 pending 且忽略 abort 时也能超时收敛', async t => {
  const f = fixture(t, {
    timeoutMs: 170,
    maxDurationMs: 900,
    fetchImpl: () => new Promise(() => {}),
  });
  const started = Date.now();
  const { terminal } = await f.run();
  assert.equal(terminal.event, 'error');
  assert.equal(terminal.data.code, 'AI_PROVIDER_TIMEOUT');
  assert.ok(Date.now() - started < 900, 'pending fetch must not block task settlement');
  assert.ok(f.runtime.getSource(f.source).chatText);
  assert.equal(f.reports().length, 0);
});

test('未完成的 SSE 帧网络分片不刷新空闲时限', async t => {
  const f = fixture(t, { timeoutMs: 150, maxDurationMs: 1600 });
  const partialFrame = frame({ choices: [{ delta: { reasoning_content: 'activity' } }] });
  const midpoint = Math.floor(partialFrame.length / 2);
  f.respond(() => sseResponse([
    event(partialFrame.slice(0, midpoint), 55),
    event(partialFrame.slice(midpoint, -3), 55),
    event(partialFrame.slice(-3), 55),
  ], { holdOpen: true }));
  const { terminal } = await f.run();
  assert.equal(terminal.event, 'error');
  assert.equal(terminal.data.code, 'AI_PROVIDER_TIMEOUT');
  assert.equal(f.reports().length, 0);
});

test('仍有输出但超过独立 maxDurationMs 会超时', async t => {
  const f = fixture(t, { timeoutMs: 160, maxDurationMs: 230 });
  f.respond(() => sseResponse(Array.from({ length: 12 }, () => event(
    frame({ choices: [{ delta: { content: 'x' } }] }), 45,
  )), { holdOpen: true }));
  const { terminal } = await f.run();
  assert.equal(terminal.event, 'error');
  assert.equal(terminal.data.code, 'AI_PROVIDER_TIMEOUT');
  assert.equal(f.reports().length, 0);
});

test('stop 与 [DONE] 在连接仍打开时立即完成并取消读取', async t => {
  for (const ending of ['stop', '[DONE]']) {
    await t.test(ending, async st => {
      const f = fixture(st, { timeoutMs: 150, maxDurationMs: 1600 });
      let cancelled = false;
      f.respond(() => sseResponse([
          event(frame({ choices: [{ delta: { content: validReport } }] })),
          event(ending === 'stop'
            ? frame({ choices: [{ delta: {}, finish_reason: 'stop' }] })
            : frame('[DONE]')),
        ], { holdOpen: true, onCancel: () => { cancelled = true; } }));
      const started = Date.now();
      const { terminal } = await f.run();
      assert.equal(terminal.event, 'completed');
      assert.ok(Date.now() - started < 900, 'terminal SSE frame should not wait for timeout/EOF');
      assert.ok(cancelled, 'reader should be cancelled after a terminal SSE frame');
      assert.equal(f.reports().length, 1);
    });
  }
});

test('localhost HTTP 慢速 SSE 的 stop 取消 TCP；真实停顿由 AbortSignal 结束', async t => {
  const server = await startHttpMock(t);
  const f = fixture(t, {
    baseUrl: server.baseUrl,
    timeoutMs: 260,
    maxDurationMs: 2400,
    fetchImpl: globalThis.fetch,
  });

  const success = await f.run();
  assert.equal(success.terminal.event, 'completed');
  await server.stopFrameSent;
  const successClosed = await Promise.race([server.waitForClose('/v1/chat/completions').then(() => true), sleep(900).then(() => false)]);
  assert.ok(successClosed, 'stop should close the local HTTP connection through reader cancellation');
  assert.equal(f.reports().length, 1);

  f.runtime.dispose();
  const stalled = fixture(t, {
    baseUrl: `${server.baseUrl}/stall`,
    timeoutMs: 240,
    maxDurationMs: 1800,
    fetchImpl: globalThis.fetch,
  });
  const failed = await stalled.run();
  assert.equal(failed.terminal.event, 'error');
  assert.equal(failed.terminal.data.code, 'AI_PROVIDER_TIMEOUT');
  const stallClosed = await Promise.race([server.waitForClose('/stall/chat/completions').then(() => true), sleep(900).then(() => false)]);
  assert.ok(stallClosed, 'idle timeout should abort the actual fetch connection');
});

test('只有正文完整且未被服务明确截断，才可以在缺少结束信号时恢复',async t=>{
  const f=fixture(t);
  f.respond(()=>sseResponse([event(frame({choices:[{delta:{content:validReport}}]}))]));
  const {terminal}=await f.run();
  assert.equal(terminal.event,'completed');
  assert.equal(f.reports().length,1);
  assert.equal(f.events.some(e=>e.data?.stage==='reconnecting'),false);
});

test('提前 EOF 且正文不完整、或 finish_reason=length，均不能直接当作成功', async t => {
  for (const [label, ending, expectedCode] of [
    ['early eof', null, 'AI_STREAM_INTERRUPTED'],
    ['length', 'length', 'AI_RESPONSE_TRUNCATED'],
  ]) {
    await t.test(label, async st => {
      const f = fixture(st);
      const content=ending?validReport:'{"schema_version":"2.0","hero_summary":';
      const script = [event(frame({ choices: [{ delta: { content } }] }))];
      if (ending) script.push(event(frame({ choices: [{ delta: {}, finish_reason: ending }] })));
      f.respond(() => sseResponse(script));
      const { terminal } = await f.run();
      assert.equal(terminal.event, 'error');
      assert.equal(terminal.data.code, expectedCode);
      assert.ok(f.runtime.getSource(f.source).chatText);
      assert.equal(f.reports().length, 0);
    });
  }
});

test('取消会及时结束；提供方失败保留源且不落报告，修复后可重试', async t => {
  const f = fixture(t, { timeoutMs: 1500, maxDurationMs: 3000 });
  f.respond(() => sseResponse([], { holdOpen: true }));
  const task = f.runtime.startFirstChatStream({ ...f.source, operationId: 'mock-cancel' });
  await sleep(60);
  const started = Date.now();
  f.runtime.cancelFirstChatTask(task);
  const cancelled = await waitForTerminal(f.events, task.taskId);
  assert.equal(cancelled.event, 'cancelled');
  assert.equal(cancelled.data.code, 'AI_CANCELLED');
  assert.ok(Date.now() - started < 700, 'cancellation should settle promptly');
  assert.equal(f.reports().length, 0);

  f.respond(() => ({
    response: new Response(new ReadableStream({ start(controller) {
      controller.enqueue(new TextEncoder().encode(frame({ error: { message: 'redacted mock provider failure' } })));
      controller.close();
    } }), { headers: { 'content-type': 'text/event-stream' } }),
    attachSignal() {},
  }));
  const failed = await f.run();
  assert.equal(failed.terminal.event, 'error');
  assert.equal(failed.terminal.data.code, 'AI_PROVIDER_ERROR');
  assert.ok(f.runtime.getSource(f.source).chatText);
  assert.equal(f.reports().length, 0);

  f.respond(() => sseResponse([
    event(frame({ choices: [{ delta: { content: validReport } }] })),
    event(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] })),
  ]));
  assert.equal((await f.run()).terminal.event, 'completed');
  assert.equal(f.reports().length, 1);
});

test('真实 HTTP 流传输一半断开，自动重连成功后只落盘一个完整报告', async t => {
  let attempts=0;
  const server=http.createServer((request,response)=>{
    request.resume();
    response.writeHead(200,{'content-type':'text/event-stream'});
    if (++attempts===1) {
      response.write(frame({choices:[{delta:{content:'{"hero_summary":{"headline":"丢弃的片段"},'}}]}));
      setTimeout(()=>response.destroy(),80);
      return;
    }
    response.write(frame({choices:[{delta:{content:validReport}}]}));
    response.end(frame({choices:[{delta:{},finish_reason:'stop'}]}));
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  t.after(()=>{ server.close(); server.closeAllConnections(); });
  const f=fixture(t,{
    baseUrl:'http://127.0.0.1:'+server.address().port+'/v1', fetchImpl:globalThis.fetch,
    analysisRetryDelays:[20,40],timeoutMs:1500,maxDurationMs:5000,
  });
  const {terminal}=await f.run();
  assert.equal(terminal.event,'completed');
  assert.equal(attempts,2);
  assert.equal(f.reports().length,1);
  assert.equal(f.events.find(e=>e.data?.stage==='reconnecting')?.data.code,'AI_STREAM_INTERRUPTED');
  assert.equal(f.events.filter(e=>e.data?.resetPreview).length,1);
  assert.doesNotMatch(JSON.stringify(terminal),/丢弃的片段/);
});
