'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const mainPath = path.resolve(__dirname, '../main.js');
const sourceText = fs.readFileSync(mainPath, 'utf8');
const start = sourceText.indexOf('function getAnalysisEvidenceExcerpt(payload = {}) {');
const end = sourceText.indexOf('\nasync function requestLocalFirstAnalysisChat', start);
assert.ok(start >= 0 && end > start, 'could not locate production evidence function');

function makeEvidenceReader(sources) {
  const calls = [];
  const sandbox = {
    MessageDisplay:require('../renderer/message_display'),
    prunePreparedAnalysisSources() {},
    localAi: {
      getSource(identity) {
        calls.push(identity);
        return sources.get(`${identity.sessionId}:${identity.sourceVersionId}`);
      },
    },
  };
  const getEvidence = vm.runInNewContext(`${sourceText.slice(start, end)}\ngetAnalysisEvidenceExcerpt`, sandbox);
  return { getEvidence, calls };
}

function jsonl(records) {
  return records.map((item, index) => JSON.stringify({ ref: `m${index + 1}`, ...item })).join('\n');
}

const identity = { sessionId: 'session-a', sourceVersionId: 'version-a' };
const request = (messageRef, override = {}) => ({ ...identity, messageRef, ...override });

test('structured ref returns the target and three real neighboring messages', () => {
  const records = Array.from({ length: 9 }, (_, index) => ({
    type: 'text', timestamp: `2026-10-12T10:0${index}:00`, sender: index % 2 ? '对方' : '我', quoted_text: `脱敏消息${index + 1}`,
  }));
  const reader = makeEvidenceReader(new Map([['session-a:version-a', { aiContext: jsonl(records), chatText: '不应使用此文本' }]]));
  const result = reader.getEvidence(request('m5'));
  assert.equal(result.ok, true);
  assert.equal(result.reference, 'm5');
  assert.deepEqual(JSON.parse(JSON.stringify(result.messages.map(item => item.ref))), ['m2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8']);
  assert.equal(result.messages.filter(item => item.isTarget).length, 1);
  assert.equal(result.messages[3].text, '脱敏消息5');
  assert.equal(result.messages[3].timestamp, '2026-10-12T10:04:00');
  assert.match(result.excerpt, /2026-10-12T10:04:00\] 我: 脱敏消息5/);
  assert.deepEqual(JSON.parse(JSON.stringify(reader.getEvidence(request('m1')).messages.map(item => item.ref))), ['m1', 'm2', 'm3', 'm4']);
  assert.deepEqual(JSON.parse(JSON.stringify(reader.getEvidence(request('m9')).messages.map(item => item.ref))), ['m6', 'm7', 'm8', 'm9']);
});

test('non-text events are readable labels, never event payload or metadata', () => {
  const records = [
    { type: 'text', timestamp: null, sender: '我', quoted_text: '前文' },
    { type: 'message_event', timestamp: '2026-10-12 10:01', sender: '对方', message_type: 'transfer', xml: '<xml>secret</xml>', title: '支付metadata' },
    { type: 'text', timestamp: null, sender: '对方', quoted_text: '后文' },
  ];
  const reader = makeEvidenceReader(new Map([['session-a:version-a', { aiContext: jsonl(records) }]]));
  const result = reader.getEvidence(request('m2'));
  assert.equal(result.messages[1].text, '[转账]');
  assert.ok(!JSON.stringify(result).includes('secret'));
  assert.ok(!JSON.stringify(result).includes('metadata'));
  assert.equal(result.messages[1].timestamp, '2026-10-12 10:01');
});

test('rejects malformed refs, out-of-range refs, and unreliable structured mappings', () => {
  const goodContext = jsonl([{ type: 'text', sender: '我', quoted_text: '消息' }]);
  const reader = makeEvidenceReader(new Map([
    ['session-a:version-a', { aiContext: goodContext }],
    ['session-a:version-b', { aiContext: '{"ref":"m2","type":"text","sender":"我","quoted_text":"错误映射"}', chatText: '[2026-10-12] 我: 不应猜测' }],
  ]));
  assert.equal(reader.getEvidence(request('m-1')).code, 'LOCAL_EVIDENCE_REFERENCE_INVALID');
  assert.equal(reader.getEvidence(request('m2')).code, 'LOCAL_EVIDENCE_NOT_FOUND');
  assert.equal(reader.getEvidence(request('m1', { sourceVersionId: 'version-b' })).code, 'LOCAL_EVIDENCE_NOT_FOUND');
  assert.equal(reader.getEvidence(request('m1')).messages[0].truncated, false);
});

test('source lookup remains scoped to both session and source version', () => {
  const sources = new Map([
    ['session-a:version-a', { aiContext: jsonl([{ type: 'text', sender: '甲', quoted_text: '源A' }]) }],
    ['session-b:version-a', { aiContext: jsonl([{ type: 'text', sender: '乙', quoted_text: '源B' }]) }],
  ]);
  const reader = makeEvidenceReader(sources);
  assert.equal(reader.getEvidence(request('m1')).messages[0].text, '源A');
  assert.equal(reader.getEvidence(request('m1', { sessionId: 'session-b' })).messages[0].text, '源B');
  assert.equal(reader.getEvidence(request('m1', { sessionId: 'missing' })).code, 'LOCAL_EVIDENCE_UNAVAILABLE');
  assert.deepEqual(JSON.parse(JSON.stringify(reader.calls[0])), identity);
});

test('legacy source fallback strips event markers, XML and metadata while preserving reliable multiline text', () => {
  const chatText = [
    '# 脱敏会话', '# 类型: 私聊', '# 消息数: 3', '',
    '[2026-10-12 10:00] 我: 第一行<XUANWO_META>{"secret":"隐藏metadata"}</XUANWO_META>',
    '第二行原文',
    '[2026-10-12 10:01] 对方: [image]',
    '[2026-10-12 10:02] 对方: <msg><appmsg><wcpayinfo>隐藏XML</wcpayinfo></appmsg></msg>',
  ].join('\n');
  const reader = makeEvidenceReader(new Map([
    ['session-a:version-a', { chatText, totalMessages: 3 }],
    ['session-a:version-b', { chatText, totalMessages: 4 }],
    ['session-a:version-c', { chatText }],
  ]));
  const result = reader.getEvidence(request('m1'));
  assert.equal(result.ok, true);
  assert.equal(result.messages[0].text, '第一行\n第二行原文');
  assert.equal(result.messages[0].truncated, false);
  const markerResult = reader.getEvidence(request('m2'));
  const xmlResult = reader.getEvidence(request('m3'));
  assert.equal(markerResult.messages.find(item => item.ref === 'm2').text, '[图片]');
  assert.equal(xmlResult.messages.find(item => item.ref === 'm3').text, '[其他消息]');
  assert.ok(!JSON.stringify([result, markerResult, xmlResult]).includes('image]'));
  assert.ok(!JSON.stringify([result, markerResult, xmlResult]).includes('隐藏metadata'));
  assert.ok(!JSON.stringify([result, markerResult, xmlResult]).includes('隐藏XML'));
  assert.equal(reader.getEvidence(request('m3', { sourceVersionId: 'version-b' })).code, 'LOCAL_EVIDENCE_NOT_FOUND');
  assert.equal(reader.getEvidence(request('m1', { sourceVersionId: 'version-c' })).code, 'LOCAL_EVIDENCE_NOT_FOUND');

  const longSource = { chatText: `[2026-10-12] 我: ${'字'.repeat(7000)}`, totalMessages: 1 };
  const boundedReader = makeEvidenceReader(new Map([['session-a:version-a', longSource]]));
  const bounded = boundedReader.getEvidence(request('m1'));
  assert.equal(bounded.messages[0].text.length, 6000);
  assert.equal(bounded.messages[0].truncated, true);
  assert.ok(bounded.excerpt.length <= 24000);
});

test('malformed non-empty aiContext never falls back to chatText', () => {
  const reader = makeEvidenceReader(new Map([['session-a:version-a', {
    aiContext: '{bad json',
    chatText: '[2026-10-12] 我: 不应回退暴露',
    totalMessages: 1,
  }]]));
  assert.equal(reader.getEvidence(request('m1')).code, 'LOCAL_EVIDENCE_NOT_FOUND');
});

test('versioned square markers expose only allowlisted type labels, never metadata or suffix titles', () => {
  const metadata = 'eyJhbW91bnQiOiIxMjM0LjU2IiwidG9rZW4iOiJzZWNyZXQifQ';
  const chatText = [
    '# 脱敏会话', '# 类型: 私聊', '# 消息数: 3', '',
    `[2026-10-12 10:00] 对方: [XUANWO_META v=1 type=transfer subtype=- metadata=${metadata}] 微信转账`,
    `[2026-10-12 10:01] 对方: [XUANWO_META v=2 type=transfer subtype=- metadata=${metadata}] 微信转账`,
    '[2026-10-12 10:02] 对方: [XUANWO_META v=1 type=transfer subtype=- metadata=***] 微信转账',
  ].join('\n');
  const reader = makeEvidenceReader(new Map([['session-a:version-a', { chatText, totalMessages: 3 }]]));

  const results = ['m1', 'm2', 'm3'].map(ref => reader.getEvidence(request(ref)));
  const texts = results.map(result => result.messages.find(item => item.ref === result.reference).text);
  assert.deepEqual(texts, ['[转账]', '[其他消息]', '[其他消息]']);
  const serialized = JSON.stringify(results);
  assert.ok(!serialized.includes(metadata));
  assert.ok(!serialized.includes('微信转账'));
  assert.ok(!serialized.includes('1234.56'));
});

test('原话中的表情、图片与语音只显示对应标记，语音仅使用本条转写',()=>{
  const event=(message_type,transcription)=>({type:'message_event',sender:'对方',message_type,transcription});
  const aiContext=jsonl([
    {type:'text',sender:'我',quoted_text:'😊 [微笑]'}, event('voice','  明天见  '),event('image','不应显示'),
    event('sticker'),event('emoji'),event('voice','   '),event('voice','[语音消息] 再见'),
    event('voice','长'.repeat(6001)),event('voice','<msg>不应显示</msg>'),
  ]);
  const reader=makeEvidenceReader(new Map([['session-a:version-a',{aiContext}]]));
  const result=reader.getEvidence(request('m4'));
  assert.deepEqual(Array.from(result.messages,m=>m.text),['😊 [微笑]','[语音消息] 明天见','[图片]',
    '[动画表情]','[动画表情]','[语音消息]','[语音消息] 再见']);
  assert.ok(result.messages[3].isTarget);
  assert.ok(result.excerpt.includes('对方: [语音消息] 明天见'));
  const tail=reader.getEvidence(request('m8')).messages;
  assert.equal(tail.at(-2).text.length,6000);
  assert.ok(tail.at(-2).truncated);
  assert.equal(tail.at(-1).text,'[语音消息]');
});

test('通话依据保留拒接和时长，未指明拒接方时不推断，不展示原始包',()=>{
  const calls=['[通话] 对方已拒绝','[通话] 已拒绝','[视频通话] 时长 01:01:15','<msg>未知数据</msg>'];
  const aiContext=jsonl(calls.map(call_text=>({type:'message_event',sender:'我',message_type:'voip',call_text})));
  const reader=makeEvidenceReader(new Map([['session-a:version-a',{aiContext}]]));
  assert.deepEqual(Array.from(reader.getEvidence(request('m2')).messages,m=>m.text),[...calls.slice(0,3),'[通话]']);
});

test('老版导出可识别不同的表情包标记，保留普通表情与语音转写',()=>{
  const texts=['[表情]','[动画表情]','[type_47]','[贴纸]','[微笑]','[语音：有空吗]','[2026]'];
  const chatText=texts.map(t=>'[2026-10-12 11:00] 对方: '+t).join('\n');
  const reader=makeEvidenceReader(new Map([['session-a:version-a',{chatText,totalMessages:texts.length}]]));
  assert.deepEqual(Array.from(reader.getEvidence(request('m4')).messages,m=>m.text),
    ['[动画表情]','[动画表情]','[动画表情]','[动画表情]','[微笑]','[语音消息] 有空吗','[2026]']);
});
