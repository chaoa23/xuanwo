'use strict';

// 使用生产渲染代码和脱敏数据验证依据窗口的交互、日期兼容和判断说明。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const elements = new Map();
const document = {
  activeElement: null,
  getElementById: id => elements.get(id),
  createElement: tag => new Element(tag),
};

class Element {
  constructor(tag = 'div', id = '') {
    this.tag = tag;
    this.id = id;
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.textContent = '';
    this.className = '';
    const classes = new Set(['hidden']);
    this.classList = {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      contains: name => classes.has(name),
    };
  }
  append(...items) { items.forEach(item => this.appendChild(item)); }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  focus() { document.activeElement = this; }
  contains(target) { return target === this || this.children.some(child => child.contains(target)); }
  closest(selector) {
    const matches = selector.split(',').some(item => item.trim() === `#${this.id}`);
    return matches ? this : this.parent?.closest(selector) || null;
  }
  querySelector(selector) {
    return this.children.find(child => child.className.split(' ').includes(selector.slice(1))) || null;
  }
  querySelectorAll() {
    return [elements.get('closeEvidence'), elements.get('evidenceMessages'), elements.get('closeEvidenceBottom')];
  }
}

const html = fs.readFileSync(path.join(__dirname, '../renderer/home.html'), 'utf8');
for (const match of html.matchAll(/id="([^"]+)"/g)) elements.set(match[1], new Element('div', match[1]));
const modal = elements.get('evidenceModal');
for (const id of ['closeEvidence', 'evidenceMessages', 'closeEvidenceBottom']) modal.appendChild(elements.get(id));
const origin = new Element('button', 'origin');
origin.focus();
const sandbox = {
  console, document, localStorage: { getItem() { return null; } },
  window: { addEventListener() {}, xuanwoApp: {} },
  setTimeout, clearTimeout,
};
for (const name of ['message_display','record_thread']) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../renderer/'+name+'.js'), 'utf8'), sandbox);
}
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../renderer/conversation.js'), 'utf8'), sandbox);
const source = fs.readFileSync(path.join(__dirname, '../renderer/home.js'), 'utf8');
vm.runInNewContext(`${source}\nthis.exports = { state, openReportEvidence, closeReportEvidence, handleClick, handleEvidenceKeydown, reportDateLabel, mergeReportTimeRanges, renderReportTimeline, renderReportEmotionTrend, reportConfidence, reportConfidenceHtml, renderReportTopics, renderReportPatterns, mergeCommunicationProfiles, formatStreamingReportValue };`, sandbox);
const api = sandbox.exports;
const session = { id: 'local-a', serverSessionId: 'session-a', sourceVersionId: 'version-a', accountWxid: 'mock-self', sourceUsername: 'mock-other' };
api.state.sessions = [session];
api.state.selectedSessionId = session.id;
const messages = [
  { ref: 'm1', sender: '我', timestamp: '2026-10-12 10:00', text: '第一行\n第二行', isTarget: false },
  { ref: 'm2', sender: '对方', timestamp: '2026-10-12 10:01', text: '<img onerror="unsafe">', isTarget: true, truncated: true },
  { ref: 'm3', sender: '我', timestamp: '2026-10-12 10:02', text: '后文', quote:{sender:'同学',text:'刚才的话'}, isTarget: false },
];

async function run() {
  let lastRequest;
  sandbox.window.xuanwoApp.getAnalysisEvidence = async payload => {
    lastRequest = payload;
    return { ok: true, messages };
  };
  await api.openReportEvidence('m2');
  assert.equal(lastRequest.sessionId, 'session-a');
  assert.equal(lastRequest.sourceVersionId, 'version-a');
  assert.equal(lastRequest.messageRef, 'm2');
  assert.equal(modal.classList.contains('hidden'), false);
  assert.equal(document.activeElement, elements.get('closeEvidence'));
  const cards = elements.get('evidenceMessages').children;
  assert.equal(cards.length, 3);
  assert.equal(cards.filter(card => card.className.includes('is-target')).length, 1);
  assert.equal(cards[0].children[1].textContent, '第一行\n第二行');
  assert.equal(cards[1].children[1].textContent, '<img onerror="unsafe">');
  assert.equal(cards[1].children[2].textContent, '内容较长，仅展示开头部分。');
  assert.equal(cards[2].querySelector('.wx-reply').querySelector('.thread-bubble').textContent,'后文');
  assert.equal(cards[2].querySelector('.wx-reply').querySelector('.wx-quote').textContent,'同学：刚才的话');
  assert.match(elements.get('evidenceStatus').textContent, /3 条消息/);
  assert.equal(elements.get('debugDataModal').classList.contains('hidden'), true);

  // 每个实际关闭入口都必须有效，内容内点击不能误关闭。
  api.handleClick({ target: cards[1].children[1] });
  assert.equal(modal.classList.contains('hidden'), false);
  for (const closeTarget of [elements.get('closeEvidence'), elements.get('closeEvidenceBottom'), modal]) {
    api.handleClick({ target: closeTarget });
    assert.equal(modal.classList.contains('hidden'), true);
    assert.equal(document.activeElement, origin);
    origin.focus();
    await api.openReportEvidence('m2');
  }
  const key = (value, shiftKey = false) => {
    let prevented = false;
    const handled = api.handleEvidenceKeydown({ key: value, shiftKey, preventDefault() { prevented = true; } });
    return { handled, prevented };
  };
  elements.get('closeEvidenceBottom').focus();
  assert.deepEqual(key('Tab'), { handled: true, prevented: true });
  assert.equal(document.activeElement, elements.get('closeEvidence'));
  key('Tab', true);
  assert.equal(document.activeElement, elements.get('closeEvidenceBottom'));
  assert.deepEqual(key('Escape'), { handled: true, prevented: true });
  assert.equal(modal.classList.contains('hidden'), true);

  // 关闭或重新点另一条依据后，延迟回包不能重新打开或覆盖窗口。
  let resolveOld;
  sandbox.window.xuanwoApp.getAnalysisEvidence = () => new Promise(resolve => { resolveOld = resolve; });
  const pending = api.openReportEvidence('m1');
  api.closeReportEvidence();
  resolveOld({ ok: true, messages });
  await pending;
  assert.equal(modal.classList.contains('hidden'), true);
  assert.equal(elements.get('evidenceMessages').children.length, 0);
  const oldRequest = api.openReportEvidence('m1');
  const completeOld = resolveOld;
  sandbox.window.xuanwoApp.getAnalysisEvidence = async () => ({ ok: true, messages: [messages[2]] });
  await api.openReportEvidence('m3');
  completeOld({ ok: true, messages });
  await oldRequest;
  assert.equal(elements.get('evidenceMessages').children.length, 1);
  assert.equal(elements.get('evidenceMessages').children[0].dataset.ref, 'm3');
  sandbox.window.xuanwoApp.getAnalysisEvidence = async () => { throw new Error('本地依据缺失'); };
  await api.openReportEvidence('m9');
  assert.equal(elements.get('evidenceStatus').textContent, '本地依据缺失');
  api.handleClick({ target: elements.get('closeEvidenceBottom') });
  assert.equal(modal.classList.contains('hidden'), true);

  assert.equal(api.reportDateLabel('2026-10-12T23:30:00+08:00'), '2026-10-12');
  assert.equal(api.reportDateLabel('2026/8/1 10:00'), '2026-08-01');
  assert.equal(api.reportDateLabel('2026年8月上旬'), '2026年8月上旬');
  assert.equal(api.reportDateLabel('2026-02-30'), '日期未提供');
  assert.equal(api.reportDateLabel('not-a-date'), '日期未提供');
  for (const [type, expected] of [
    ['boundary','明确界限'], ['turning_point','转折'], ['urning_point','转折'],
    ['urn\u00ading_point','转折'], ['Turning Point','转折'], ['reconciliation','和好'],
    ['未知节点','未知节点'], ['custom_tag','聊天片段'], ['__proto__','聊天片段'],
  ]) {
    const event = { event_type: type, date:'2026-08-01', title:'旧事件' };
    const visible = api.renderReportTimeline([event]).replace(/<[^>]*>/g, '');
    assert.ok(visible.includes(expected), type);
    assert.ok(api.formatStreamingReportValue(event).includes(expected), type);
    assert.doesNotMatch(visible, /[a-z_]/i);
  }
  assert.match(api.renderReportTimeline([{ date: '2026-08-01', title: '旧报告节点' }]), /2026-08-01/);
  assert.match(api.renderReportTimeline([{ time: '2026-08-03', title: '新报告节点', confidence: 'high', confidence_reason: '多条记录相互印证' }]), /为什么这么看.*多条记录相互印证/);
  assert.match(api.renderReportTimeline([{ time_range: { start: '2026-08-01', end: '2026-08-03' } }]), /2026-08-01 至 2026-08-03/);
  assert.equal(api.mergeReportTimeRanges({ start: '2026-08-01', end: '2026-08-05' }, { start: '2026-08-01', end: '2026-08-03' }).end, '2026-08-05');
  const phases = api.renderReportEmotionTrend([{ label: '旧阶段', start: '2026-08-01', end: '2026-08-05' }]);
  assert.match(phases, /旧阶段/);
  assert.match(phases, /2026-08-01 至 2026-08-05/);
  assert.doesNotMatch(phases, /时间范围未提供/);

  const progress = api.formatStreamingReportValue({
    type: 'fact', level:'medium', key:'emotional_support', relationship_stage:'close_friend',
    relationship_status:'new_unrecognized_status', activity:{my_active_days:3, my_message_percentage:60},
    confidence_reason:'样本较少', eventType:'urning_point',
  });
  assert.match(progress, /事实.*注意一下.*亲近朋友.*60%.*记录较少.*转折/s);
  assert.doesNotMatch(progress, /[a-z_]|置信度|样本|依据充分程度/i);
  assert.equal(api.reportConfidence(null), '');
  assert.equal(api.reportConfidence('unknown'), '');
  assert.equal(api.reportConfidence('medium'), '还要再看看');
  assert.match(api.reportConfidenceHtml({ confidence: 'low', confidence_reason: '<script>bad</script>' }), /&lt;script&gt;bad&lt;\/script&gt;/);
  const topic = api.renderReportTopics({ main_topics: [{ topic: '边界' }] }).topicsHtml;
  assert.match(topic, /边界/);
  assert.doesNotMatch(topic, /未评估|—|未归纳/);
  assert.match(api.renderReportTopics({ main_topics: [{ topic: '边界', confidence:'low', share:0 }] }).topicsHtml, /0%.*只是一种可能/);
  assert.match(api.renderReportPatterns([{ label: '回复节奏', confidence: 'low', confidence_reason: '样本较少' }]), /记录较少/);
  const merged = api.mergeCommunicationProfiles({ my_style: { dimensions: [{ label: '表达', confidence: null }] } }, { my_style: { dimensions: [{ label: '表达', confidence: 'high' }] } });
  assert.equal(merged.my_style.dimensions[0].confidence, null);
  assert.match(api.formatStreamingReportValue({ confidence: 'high', confidence_reason: '可见重复线索' }), /从记录中能看出/);
  assert.doesNotMatch(html, /依据充分程度|置信度/);
  assert.doesNotMatch(api.renderReportTimeline([{title:'约定',confidence:'medium',confidence_reason:'依据充分程度一般'}]), /置信度|依据充分程度/);
  assert.match(source, /if \(handleEvidenceKeydown\(event\)\) return/);
  console.log('报告详情回归通过：依据上下文、关闭/焦点、延迟回包、旧日期字段和通俗说明。');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
