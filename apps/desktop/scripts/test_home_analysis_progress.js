'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
const elements = new Map();
const fakeElement = (id) => {
  if (elements.has(id)) return elements.get(id);
  const element = {
  textContent: '',
  innerHTML: '',
  value: '',
  attributes: {},
  style: {},
  classList: { toggle: () => {}, add: () => {}, remove: () => {}, contains: () => false },
  setAttribute(name, value) { element.attributes[name] = value; },
  removeAttribute(name) { delete element.attributes[name]; },
  replaceChildren: () => {},
  appendChild: () => {},
  addEventListener: () => {},
  querySelector: () => null,
  querySelectorAll: () => [],
  };
  elements.set(id, element);
  return element;
};
const sandbox = {
  console,
  document: { getElementById: fakeElement, querySelector: () => null, querySelectorAll: () => [] },
  localStorage: { getItem: () => null, setItem: () => {} },
  window: { addEventListener: () => {}, xuanwoApp: {} },
  setTimeout,
  clearTimeout,
};
vm.runInNewContext(`${source}\nthis.__progressExports = { getAnalysisEventProgress, handleAnalysisProgress, handleAnalysisTaskEvent, completeAnalysisTask, cancelAnalysisTask, renderPendingProgressValueV2, state };`, sandbox, { filename: 'home.js' });

const { getAnalysisEventProgress, handleAnalysisProgress, handleAnalysisTaskEvent, completeAnalysisTask, cancelAnalysisTask, renderPendingProgressValueV2, state } = sandbox.__progressExports;

assert.equal(getAnalysisEventProgress({ progress: 91 }), 91);
assert.equal(getAnalysisEventProgress({ current: 3, total: 4 }), 75);
assert.equal(getAnalysisEventProgress({ progress_fraction: 0.84 }), 84);

const streaming = { analysisStatus: 'streaming', analysisProgress: 84, analysisProgressExact: false, report: { streamSections: [{ text: '已收到内容' }] } };
renderPendingProgressValueV2(streaming);
assert.equal(streaming.analysisProgress, 84, 'unknown streaming progress must remain at the last known stage');

for (const [analysisStatus, expected] of [
  ['failed', '已停止，未生成完整报告'],
  ['cancelled', '已取消，未生成完整报告'],
  ['completed', '分析已完成'],
]) {
  renderPendingProgressValueV2({ analysisStatus, analysisProgress: 84, analysisProgressExact: false, report: { streamSections: [{ text: '已有流式内容' }] } });
  assert.equal(fakeElement('reportPendingProgress').textContent, expected, `${analysisStatus} should not display a waiting message`);
  assert.equal(fakeElement('reportPendingProgressBar').attributes['aria-valuetext'], expected);
}

state.user = { email: 'progress-test@example.com' };
state.view = 'report';
state.selectedSessionId = 'ticker-session';
state.sessions = [{ id: 'ticker-session', analysisStatus: 'streaming', analysisProgress: 84 }];
completeAnalysisTask(state.sessions[0], {});
assert.equal(state.sessions[0].analysisProgress, 100, 'completion should set authoritative progress to 100%');

state.sessions = [{ id: 'cancelled-session', analysisStatus: 'streaming', analysisProgress: 84 }];
state.selectedSessionId = 'cancelled-session';
cancelAnalysisTask(state.sessions[0]);
assert.equal(state.sessions[0].analysisStatus, 'cancelled');

state.view = 'dashboard';
const session = { id: 'progress-session', analysisOperationId: 'progress-operation', analysisStatus: 'streaming', analysisProgress: 84 };
state.sessions = [session];
handleAnalysisProgress({ operationId: 'progress-operation', phase: 'streaming', progress: 40, message: 'still streaming' });
assert.equal(session.analysisProgress, 84, 'stale server progress must not move the indicator backwards');

const taskSession = { id: 'task-session', analysisTaskId: 'task-1', analysisStatus: 'streaming', analysisProgress: 84, analysisProgressExact: false, report: {} };
state.sessions = [taskSession];
handleAnalysisTaskEvent({ taskId: 'task-1', event: 'progress', data: { stage: 'streaming', progress: 91 } });
assert.equal(taskSession.analysisProgress, 91, 'task progress should use the returned percentage');
assert.equal(taskSession.analysisProgressExact, true);

const sectionSession = { id: 'section-session', analysisTaskId: 'task-2', analysisStatus: 'streaming', analysisProgress: 84, analysisProgressExact: false, report: {} };
state.sessions = [sectionSession];
handleAnalysisTaskEvent({ taskId: 'task-2', event: 'section_start', data: { section: 'summary' } });
assert.equal(sectionSession.analysisProgress, 84, 'section events without a server percentage must not estimate progress');

const deltaSession = { id: 'delta-session', analysisTaskId: 'task-delta', analysisStatus: 'queued', analysisProgress: 14, analysisProgressExact: false, report: {} };
state.sessions = [deltaSession];
handleAnalysisTaskEvent({ taskId: 'task-delta', eventId: 'delta-1', event: 'delta', data: { sequence: 1, text: '世界' } });
handleAnalysisTaskEvent({ taskId: 'task-delta', eventId: 'delta-0', event: 'delta', data: { sequence: 0, text: '你好' } });
handleAnalysisTaskEvent({ taskId: 'task-delta', eventId: 'delta-0-replay', event: 'delta', data: { sequence: 0, text: '你好' } });
assert.equal(deltaSession.report.streamSections[0].text, '你好世界', 'delta sequences must be reordered and duplicates ignored');
assert.equal(deltaSession.analysisProgressExact, false, 'delta without server progress remains indeterminate');
handleAnalysisTaskEvent({ taskId: 'task-delta', event: 'completed', data: { answer: '完成', result: { summary: '完成' } } });
assert.equal(deltaSession.analysisStatus, 'completed', 'completed event must end loading immediately');
assert.equal(deltaSession.analysisProgress, 100, 'completed event must set progress to 100%');

const cancelledDeltaSession = { id: 'cancelled-delta-session', analysisTaskId: 'task-cancelled', analysisStatus: 'cancelling', analysisProgress: 42, report: { streamSections: [{ key: 'live', text: '已有内容' }] } };
state.sessions = [cancelledDeltaSession];
handleAnalysisTaskEvent({ taskId: 'task-cancelled', event: 'delta', data: { text: '不应追加' } });
assert.equal(cancelledDeltaSession.report.streamSections[0].text, '已有内容', 'cancelled streams must ignore late delta');

const failedSession = { id: 'failed-session', analysisTaskId: 'task-failed', analysisStatus: 'streaming', analysisProgress: 42, report: {} };
state.sessions = [failedSession];
handleAnalysisTaskEvent({ taskId: 'task-failed', event: 'error', data: { code: 'SSE_CONNECTION_INTERRUPTED', message: 'stream ended' } });
assert.equal(failedSession.analysisStatus, 'failed', 'SSE error must end loading');

const cancellingSession = { id: 'cancelling-session', analysisTaskId: 'task-3', analysisStatus: 'streaming', analysisProgress: 42, report: {} };
state.sessions = [cancellingSession];
handleAnalysisTaskEvent({ taskId: 'task-3', event: 'progress', data: { stage: 'cancelling', message: 'cancel requested' } });
assert.equal(cancellingSession.analysisStatus, 'cancelling', 'cancel progress must not fall back to streaming');

const clearCalls = [];
sandbox.window.xuanwoApp.clearAnalysisSourceCache = (payload) => {
  clearCalls.push(payload);
  return Promise.resolve({ ok: true });
};
const completedSourceSession = {
  id: 'completed-source-session',
  analysisTaskId: 'task-source-complete',
  analysisStatus: 'streaming',
  serverSessionId: 'server-session-1',
  sourceVersionId: 'source-version-1',
  accountWxid: 'account-1',
  sourceUsername: 'contact-1',
  analysisProgress: 84,
  report: {},
};
state.sessions = [completedSourceSession];
handleAnalysisTaskEvent({ taskId: 'task-source-complete', event: 'completed', data: { analysis_snapshot_id: 'snapshot-1', result: { summary: 'saved result' } } });
assert.equal(clearCalls.length, 1, 'successful completed analysis should clear its local source cache');
assert.equal(clearCalls[0].sessionId, 'server-session-1');
assert.equal(clearCalls[0].sourceVersionId, 'source-version-1');

const failedSourceSession = {
  ...completedSourceSession,
  id: 'failed-source-session',
  analysisTaskId: 'task-source-failed',
  analysisStatus: 'streaming',
  report: {},
};
state.sessions = [failedSourceSession];
handleAnalysisTaskEvent({ taskId: 'task-source-failed', event: 'error', data: { code: 'AI_PROVIDER_TIMEOUT' } });
assert.equal(clearCalls.length, 1, 'failed analysis must retain its local source cache');
const cancelledSourceSession = {
  ...completedSourceSession,
  id: 'cancelled-source-session',
  analysisTaskId: 'task-source-cancelled',
  analysisStatus: 'streaming',
  report: {},
};
state.sessions = [cancelledSourceSession];
handleAnalysisTaskEvent({ taskId: 'task-source-cancelled', event: 'cancelled', data: {} });
assert.equal(clearCalls.length, 1, 'cancelled analysis must retain its local source cache');

console.log('home analysis progress tests passed');
