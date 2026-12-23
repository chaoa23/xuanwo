'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
const elements = new Map();

function fakeNode() {
  const node = {
    children: [],
    dataset: {},
    className: '',
    textContent: '',
    style: {},
    classList: {
      add: (...names) => { names.forEach((name) => { node.className += ` ${name}`; }); },
      remove: (...names) => { names.forEach((name) => { node.className = node.className.replace(new RegExp(`\\s?${name}`, 'g'), ''); }); },
      toggle: () => {},
    },
    appendChild(child) { node.children.push(child); return child; },
    replaceChildren(...children) { node.children = children; },
    setAttribute() {},
    removeAttribute() {},
    addEventListener() {},
  };
  return node;
}

function getElement(id) {
  if (!elements.has(id)) elements.set(id, fakeNode());
  return elements.get(id);
}

const skeleton = getElement('reportStreamingSkeleton');
const sandbox = {
  console,
  document: {
    getElementById: getElement,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => fakeNode(),
  },
  localStorage: { getItem: () => null, setItem: () => {} },
  window: { addEventListener: () => {}, xuanwoApp: {} },
  setTimeout,
  clearTimeout,
};

vm.runInNewContext(`${source}\nthis.__skeletonExports = { renderStreamingReportSkeleton, renderStreamSections, handleAnalysisTaskEvent, completeAnalysisTask, state };`, sandbox, { filename: 'home.js' });
const { renderStreamingReportSkeleton, renderStreamSections, handleAnalysisTaskEvent, completeAnalysisTask, state } = sandbox.__skeletonExports;

const session = {
  id: 'skeleton-session',
  analysisTaskId: 'skeleton-task',
  analysisStatus: 'streaming',
  analysisProgress: 84,
  analysisProgressExact: false,
  localStats: {
    conversation: { message_stats: { total: 5, mine: 3, other: 2 } },
    metrics: { activity: { my_message_percentage: 60, other_message_percentage: 40 } },
  },
  report: {},
};
state.sessions = [session];
state.view = 'dashboard';
state.user = { email: 'skeleton-test@example.com' };

renderStreamingReportSkeleton(session);
assert.equal(skeleton.children.length, 12, 'streaming report should reserve every V2 top-level block');
assert.equal(skeleton.children[0].className.includes('is-ready'), false, 'unreceived first block stays skeleton');

handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'section-start', event: 'section_start', data: { section: 'hero_summary' } });
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'hero-partial', event: 'section_delta', data: { section: 'hero_summary', sequence: 0, text: '{"headline":"关系概览"' } });
renderStreamingReportSkeleton(session);
assert.equal(skeleton.children[0].className.includes('is-ready'), false, 'an incomplete JSON value must leave its block skeleton visible');
assert.equal(skeleton.children[1].className.includes('is-ready'), false, 'unreceived blocks should remain skeletons');

handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'hero-complete', event: 'section_delta', data: {
  section: 'hero_summary', sequence: 1,
  text: ',"overview":"只展示已返回内容","key_findings":[{"type":"fact","text":"有可核对的事实"}]}'
} });
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'conversation-complete', event: 'section_delta', data: {
  section: 'conversation', sequence: 0,
  text: JSON.stringify({ my_name: '我', other_name: '对方', participants: { self: { name: '我' }, other: { name: '她' } }, message_stats: { total: 999, mine: 998, other: 1 } }),
} });
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'metrics-complete', event: 'section_delta', data: {
  section: 'metrics', sequence: 0,
  text: JSON.stringify({ activity: { my_message_percentage: 99, other_message_percentage: 1 } }),
} });
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'summary-1', event: 'section_delta', data: { section: 'summary', sequence: 0, text: '一段纯文本摘要' } });
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'summary-2', event: 'section_delta', data: { section: 'summary', sequence: 0, text: '不应重复' } });
renderStreamingReportSkeleton(session);
assert.equal(skeleton.children[0].className.includes('is-ready'), true, 'a complete top-level field replaces its skeleton');
assert.match(skeleton.children[0].children[1].textContent, /关系概览：关系概览/);
assert.match(skeleton.children[0].children[1].textContent, /只展示已返回内容/);
assert.doesNotMatch(skeleton.children[0].children[1].textContent, /\{"headline"/);
assert.equal(skeleton.children[1].className.includes('is-ready'), true, 'conversation must map to its own V2 block');
assert.match(skeleton.children[1].children[1].textContent, /我的称呼：我\n对方称呼：对方/);
assert.match(skeleton.children[1].children[1].textContent, /消息统计\n总消息数：5\n我的消息数：3\n对方消息数：2/);
assert.equal(skeleton.children[2].className.includes('is-ready'), true, 'plain text sections remain readable');
assert.equal(skeleton.children[2].children[1].textContent, '一段纯文本摘要');
assert.match(skeleton.children[6].children[1].textContent, /我的消息占比：60/);
assert.doesNotMatch(skeleton.children[6].children[1].textContent, /99/);
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'communication-complete', event: 'section_delta', data: {
  section: 'communication_profile', sequence: 0,
  text: JSON.stringify({ my_style_tags: ['清晰表达'], other_style_tags: ['谨慎回应'] }),
} });
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'growth-complete', event: 'section_delta', data: {
  section: 'growth_review', sequence: 0,
  text: JSON.stringify({ summary: '复盘摘要', behavior: '反复追问', alternative_action: '先表达感受' }),
} });
renderStreamingReportSkeleton(session);
assert.match(skeleton.children[1].children[1].textContent, /我方\n称呼：我\n对方\n称呼：她/);
assert.doesNotMatch(skeleton.children[1].children[1].textContent, /participants|self|name/);
assert.match(skeleton.children[10].children[1].textContent, /我的沟通特点\n清晰表达/);
assert.match(skeleton.children[10].children[1].textContent, /对方的沟通特点\n谨慎回应/);
assert.match(skeleton.children[11].children[1].textContent, /做法：反复追问/);
assert.match(skeleton.children[11].children[1].textContent, /可以试试：先表达感受/);
assert.equal(session.report.streamSections.find((section) => section.key === 'summary').text, '一段纯文本摘要', 'duplicate sequence must not append twice');

const customSection = { key: 'custom_section', title: '自定义分段标题', text: '兼容内容', citations: [] };
session.report.streamSections.push(customSection);
const transcript = getElement('reportStreamingSections');
renderStreamSections(transcript, session);
const transcriptConversation = transcript.children.find((section) => section.children[0].textContent === '这次看了哪些消息');
const transcriptMetrics = transcript.children.find((section) => section.children[0].textContent === '统计与节奏');
const transcriptCustom = transcript.children.find((section) => section.children[0].textContent === '自定义分段标题');
assert.match(transcriptConversation.children[1].textContent, /总消息数：5\n我的消息数：3\n对方消息数：2/);
assert.match(transcriptMetrics.children[1].textContent, /我的消息占比：60%\n对方消息占比：40%/);
assert.doesNotMatch(transcriptMetrics.children[1].textContent, /99/);
assert.equal(transcriptCustom.children[1].textContent, '兼容内容', 'non-V2 sections should keep their custom title and text');

handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'broken-json', event: 'section_delta', data: { section: 'risks', sequence: 0, text: '{"level":"high"' } });
handleAnalysisTaskEvent({ taskId: 'skeleton-task', eventId: 'failure', event: 'error', data: { code: 'ANALYSIS_FAILED', message: '服务错误' } });
assert.equal(session.analysisStatus, 'failed', 'an error event must not mark the report complete');
renderStreamingReportSkeleton(session);
assert.equal(skeleton.className.includes('is-failed'), true, 'errors should remain in the failed state');
assert.equal(skeleton.children[0].textContent.includes('分析失败'), true);

session.analysisStatus = 'streaming';
completeAnalysisTask(session, { result: { summary: '完整报告' } });
renderStreamingReportSkeleton(session);
assert.equal(session.analysisStatus, 'completed', 'completed event must finish the task');
assert.equal(skeleton.children.length, 0, 'completed report must clear streaming skeletons');
assert.equal(skeleton.className.includes('hidden'), true, 'completed report must hide streaming skeleton container');

session.analysisStatus = 'failed';
renderStreamingReportSkeleton(session);
assert.equal(skeleton.children.length, 1, 'failure should replace skeleton with one status message');
assert.match(skeleton.children[0].textContent, /分析失败/);

session.analysisStatus = 'cancelled';
renderStreamingReportSkeleton(session);
assert.equal(skeleton.children.length, 1, 'cancelled should replace skeleton with one status message');
assert.match(skeleton.children[0].textContent, /分析已取消/);

const emptyCompleteSession = {
  analysisStatus: 'streaming',
  report: { streamSections: [
    { key: 'timeline', text: '[]', citations: [] },
    { key: 'growth_review', text: '{}', citations: [] },
  ] },
};
renderStreamingReportSkeleton(emptyCompleteSession);
assert.equal(skeleton.children[4].className.includes('is-ready'), true, 'a complete empty array is not an unreceived field');
assert.equal(skeleton.children[4].children[1].textContent, '本区块没有返回可展示内容');
assert.equal(skeleton.children[11].className.includes('is-ready'), true, 'a complete empty object is not an unreceived field');
assert.equal(skeleton.children[11].children[1].textContent, '本区块没有返回可展示内容');

console.log('home report skeleton tests passed');
