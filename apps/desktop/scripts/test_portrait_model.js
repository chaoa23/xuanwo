'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {normalizePortrait, portraitEvidence, carryPortraitTypes, carryPortrait} = require('./portrait_model');
const {createLocalAiRuntime} = require('./local_ai_runtime');

const rows = [
  ['小满', '我是 INFP，周末喜欢散步'],
  ['林夏', '我也喜欢去公园散步'],
  ['我', '我出门喜欢先安排好行程'],
  ['对方', '我偏爱临时决定'],
  ['我', '我喜欢你'],
  ['对方', '周六一起散步吗'],
  ['对方', '晚点我来接你'],
  ['对方', '这周想自己待会儿'],
  ['未知', '我是 ENFP'],
  ['对方', '你是 ENFP 吗'],
  ['对方', '不是\n↪ 小满：我是 ENFP'],
  ['对方', '[图片]'],
  {sender:'对方', type:'message_event', message_type:'voice', transcription:'我是 ENFP'},
];
function source(data = rows) {
  return {
    account:{wxid:'self-id', displayName:'小满'}, conversation:{username:'peer-id', displayName:'林夏', type:'private'},
    chatText:'不应补发的未标记文本',
    aiContext:data.map((value, i) => JSON.stringify({ref:'m' + (i + 1), ...(Array.isArray(value)
      ? {type:'text', sender:value[0], quoted_text:value[1]} : value)})).join('\n'),
  };
}
function item(text, ...evidence_refs) { return {text, kind:'stated', evidence_refs}; }
const interests = {dimension:'interests', match:'similar', self:'周末散步', other:'去公园散步',
  reason:'可以一起走走', self_refs:['m1'], other_refs:['m2']};
const pace = {dimension:'pace', match:'different', self:'先安排', other:'临时决定',
  reason:'出发时间可以先商量', self_refs:['m3'], other_refs:['m4']};
const raw = {
  self:{mbti:item('infp','m1'), interests:[item('周末散步','m1')], affection:{level:'explicit', reason:'直接说了喜欢', evidence_refs:['m5']}},
  other:{mbti:item('ENFP','m9','m10','m11'), habits:[{...item('临时决定','m4'), kind:'observed'}],
    affection:{level:'warm', reason:'主动提出散步和接人', evidence_refs:['m6','m7'], counter:'这周也想独处', counter_refs:['m8']}},
  comparisons:[interests, pace], similarity:{total:100}, advice:'先约个大致的时间，具体路线到时再挑。',
};

test('双向好感、相反线索与合拍方面都有各自的原话', () => {
  const p = normalizePortrait(raw, source());
  assert.deepEqual(p.self.mbti, item('INFP','m1'));
  assert.equal(p.other.mbti, null);
  assert.equal(p.other.habits[0].kind, 'observed');
  assert.equal(p.self.affection.level, 'explicit');
  assert.deepEqual(p.other.affection, raw.other.affection);
  assert.deepEqual(p.similarity, {similar:1,different:1,total:2});
  assert.equal(p.compatibility.level, 'mixed');
  assert.equal(p.advice, raw.advice);
  for (const [match, level] of [['similar','aligned'],['different','different']]) {
    const comparisons = raw.comparisons.map(c => ({...c, match}));
    assert.equal(normalizePortrait({comparisons},source()).compatibility.level, level);
  }
});

test('排除他人发言、同名歧义、语音转写、引用、未知发言人、重复方面和伪造分数', () => {
  const traits = [item('无效依据','m2','m9','m12','m13','m99'), item('ENFP','m1'), item('99%','m1'),
    {...item('不详','m1'), kind:'real'},item('喜欢散步','m2','m1','m1')];
  const comparisons = [interests, interests, {...interests,dimension:'values'}, {...pace,other_refs:['m1']},
    {...pace,dimension:'__proto__'}, {...pace,reason:'合拍度95%'}];
  const p = normalizePortrait({self:{traits},comparisons}, source());
  assert.deepEqual(p.self.traits,[item('喜欢散步','m1')]);
  assert.deepEqual(p.comparisons,[interests]);
  assert.equal(p.compatibility.level, 'unknown');
  const ambiguous = source([['林夏','你好']]);
  ambiguous.account.displayName = '林夏';
  assert.deepEqual(portraitEvidence(ambiguous), []);
  assert.equal(portraitEvidence(source()).at(-1).quoted_text,'不是');
  assert.equal(portraitEvidence(source([['我','真的吗(#引用-小满：我是 INFJ)']]))[0].quoted_text,'真的吗');
  assert.equal(normalizePortrait(raw, {...source(), aiContext:'m1 我说过'}), null);
  assert.equal(normalizePortrait(raw, {...source(), conversation:{type:'group'}}), null);
  assert.equal(normalizePortrait(null, source()), null);
});

test('自述标签只认本人自报，疑问、转述、否定和假设均不采纳', () => {
  const self = {mbti:item('INFP','m1')};
  for (const message of ['我是 INFP 吗？','她说我是 INFP','我不是 INFP','我像 INFP','INFP','假设我是 INFP','如果有角色扮演，我是 INFP','她说“来吧，我是 INFP，交个朋友”','我觉得你是 INFP']) {
    assert.equal(normalizePortrait({self}, source([['我',message]])), null, message);
  }
  for (const message of ['我是 INFP','我的 MBTI 是 infp','我测出来是 INFP-T','我测出了 INFP']) {
    assert.equal(normalizePortrait({self}, source([['我',message]])).self.mbti.text, 'INFP');
  }
});

test('好感证据不足和明确拒绝各有处理，不用普通客气话推断恋爱意愿', () => {
  for (const level of ['warm','explicit','like']) {
    const self = {affection:{level, reason:'仅有一条',evidence_refs:['m1','m1']}};
    assert.equal(normalizePortrait({self},source()), null);
  }
  for (const text of ['分手','做朋友','你说“好吧，别再联系我了，再见”','假如是你，我不喜欢你']) {
    assert.equal(normalizePortrait({},source([['我',text]])),null);
  }
  for (const text of ['我们还是做朋友吧','我只把你当朋友','我不喜欢你','不要再联系我','我们分手吧']) {
    assert.equal(normalizePortrait({},source([['我',text]])).self.affection.level,'boundary',text);
  }
  const data = source([...rows,['对方','以后请不要再联系我了。']]);
  const p = normalizePortrait({...raw, advice:'坚持追求'},data);
  assert.equal(p.compatibility.level, 'boundary');
  assert.equal(p.other.affection.level, 'boundary');
  assert.deepEqual(p.other.affection.evidence_refs, ['m14']);
  assert.doesNotMatch(p.advice,/追求/);
});

const report = {schema_version:'2.0', hero_summary:{}, conversation:{}, summary:'测试摘要', contribution_analysis:{},
  topic_summary:{}, metrics:{}, risks:{}, communication_profile:{}, growth_review:{}, timeline:[], interaction_patterns:[], actions:[]};
async function fixture(t, first = report, data = source(), supplement) {
  const tmp = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(tmp,'xuanwo-portrait-'));
  let resolve, reject;
  const complete = new Promise((ok,fail) => { resolve = ok; reject = fail; });
  const events = [], calls = [];
  let reply = first;
  const config = {
    getDataDir:() => dir, timeoutMs:2000,
    safeStorage:{isEncryptionAvailable:()=>true, encryptString:s=>Buffer.from(s), decryptString:b=>b.toString()},
    onAnalysisEvent:e => {
      events.push(e);
      if (e.event === 'completed') resolve(e.data);
      if (['error','cancelled'].includes(e.event)) reject(new Error(JSON.stringify(e.data)));
    },
    fetchImpl:async (_url,init) => {
      calls.push(JSON.parse(init.body).messages);
      if (calls.length===2 && supplement!==undefined) {
        if (typeof supplement==='function') return supplement(init.signal,runtime,events);
        return Response.json({choices:[{message:{content:JSON.stringify(supplement)}}]});
      }
      if (typeof reply === 'function') return reply();
      const content = typeof reply === 'string' ? reply : JSON.stringify(reply);
      return Response.json({choices:[{message:{content}}]});
    },
  };
  const runtime = createLocalAiRuntime(config);
  t.after(() => {
    runtime.dispose();
    assert.equal(path.dirname(fs.realpathSync(dir)), tmp);
    fs.rmSync(dir,{recursive:true,force:true});
  });
  runtime.saveSettings({baseUrl:'https://example.invalid/v1',model:'mock',apiKey:'test-only'});
  const ref = runtime.storeSource(data).server;
  runtime.startFirstChatStream(ref);
  const output = await complete;
  ref.analysisSnapshotId = output.analysis_snapshot_id;
  return {runtime,ref,calls,events,output, respond(value){reply=value;}, reopen:()=>createLocalAiRuntime(config)};
}

test('首分析无效的类型仅补读一次，更新沿用对应版本原话，不将画像原稿推入流式预览', async t => {
  const f = await fixture(t,{...report,portrait:raw});
  const first = f.output.result.portrait;
  assert.deepEqual(first,normalizePortrait(raw,source()));
  assert.equal(f.calls.length,2);
  assert.match(f.calls[1][0].content,/本次只补充 MBTI/);
  assert.match(f.calls[0][0].content,/portrait/);
  assert.ok(!f.events.some(e=>e.data?.section==='portrait'));
  assert.doesNotMatch(f.output.answer,/portrait/);
  f.respond({recent:{headline:'表达边界',overview:'明确要求停止联系',evidence_refs:['m14']},edits:[]});
  const changed = source([...rows,['对方','请不要再联系我']]);
  const next = await f.runtime.refreshAnalysis(f.ref,{...changed,messageCount:rows.length+1},'');
  assert.equal(next.result.portrait.compatibility.level,'boundary');
  assert.deepEqual(await f.runtime.generatePortrait(f.ref),first);
  assert.deepEqual(await f.runtime.generatePortrait(next),next.result.portrait);
  assert.equal(f.calls.length,3);
});

test('旧报告按需补画像，错配拒绝，并发只请求一次，重开可复用', async t => {
  const f = await fixture(t);
  assert.equal(f.output.result.portrait,undefined);
  await assert.rejects(f.runtime.generatePortrait({...f.ref,sourceVersionId:'错配'}),{code:'AI_PORTRAIT_SOURCE'});
  await assert.rejects(f.runtime.generatePortrait({...f.ref,analysisSnapshotId:[f.ref.analysisSnapshotId]}),{code:'AI_PORTRAIT_SOURCE'});
  f.respond({portrait:raw});
  const [a,b] = await Promise.all([f.runtime.generatePortrait(f.ref),f.runtime.generatePortrait(f.ref)]);
  assert.deepEqual(a,b);
  assert.deepEqual(a,normalizePortrait(raw,source()));
  assert.doesNotMatch(f.calls[2][1].content,/不应补发|转写|未知|ENFP.*引用/);
  const reopened = f.reopen();
  try { assert.deepEqual(await reopened.generatePortrait(f.ref),a); } finally { reopened.dispose(); }
  assert.equal(f.calls.length,3);
});

test('无效画像不破坏原报告，允许重试，删除会话后不写回', async t => {
  const f = await fixture(t,{...report,portrait:{self:{traits:[item('错配','m2')]}}});
  assert.equal(f.output.result.portrait,undefined);
  f.respond('错误输出');
  await assert.rejects(f.runtime.generatePortrait(f.ref),{code:'AI_PORTRAIT_INVALID'});
  f.respond({portrait:{}});
  await assert.rejects(f.runtime.generatePortrait(f.ref),{code:'AI_PORTRAIT_UNKNOWN'});
  f.respond(()=>new Promise(()=>{}));
  const pending = f.runtime.generatePortrait(f.ref);
  f.runtime.deletePrivateSession(f.ref);
  await assert.rejects(pending,{code:'AI_CANCELLED'});
  await assert.rejects(f.runtime.generatePortrait(f.ref),{code:'AI_PORTRAIT_SOURCE'});
  assert.equal(f.calls.length,5);
});

test('缺失带编号的对话时不请求画像', async t => {
  const f = await fixture(t,report,{...source(),aiContext:''});
  await assert.rejects(f.runtime.generatePortrait(f.ref),{code:'AI_PORTRAIT_EMPTY'});
  assert.equal(f.calls.length,1);
});

const inference={text:'ISFP',kind:'inferred',overview:'习惯把选择留到当下，也享受一个人安静一会儿。',
  strength:'能顺着当下的心情调整安排。',friction:'临时决定有时让对方摸不清时间。',connection:'可以先确认见面的时间。',evidence_refs:['m4','m8']};
test('首次分析只补缺少的一方，自动保存，重开和查看不重复请求',async t=>{
  const mine={...item('INFP','m1'),overview:'你喜欢周末去散步。'};
  const first={...raw,self:{...raw.self,mbti:mine}};
  const extra={portrait:{self:{mbti:{...mine,overview:'不应改写'}},other:{mbti:inference},comparisons:[]}};
  const f=await fixture(t,{...report,portrait:first},source(),extra);
  assert.equal(f.calls.length,2);
  assert.ok(f.events.some(e=>e.data?.stage==='personality'));
  assert.equal(f.events.at(-1).event,'completed');
  assert.match(f.calls[1][0].content,/只返回 portrait.other.mbti/);
  const input=JSON.parse(f.calls[1][1].content).quotedConversation;
  assert.ok(input.length>=2 && input.every(row=>row.sender==='对方'));
  assert.doesNotMatch(JSON.stringify(input),/小满|转写|我是 ENFP|不应补发/);
  const actual=f.output.result.portrait;
  assert.deepEqual(actual.self.mbti,mine);
  assert.deepEqual(actual.other.mbti,inference);
  assert.deepEqual(actual.comparisons,normalizePortrait(first,source()).comparisons);
  assert.doesNotMatch(f.output.answer,/mbti|portrait/i);
  const reopened=f.reopen();
  try {assert.deepEqual(reopened.restorePortrait(f.ref),actual);} finally {reopened.dispose();}
  assert.equal(f.calls.length,2);
  const once=await fixture(t,{...report,portrait:actual});
  assert.equal(once.calls.length,1);
});

test('完整画像缺失也可补全，无法核对、服务失败或只有重复句时不编类型',async t=>{
  const complete=await fixture(t,report,source(),{portrait:{...raw,other:{...raw.other,mbti:inference}}});
  assert.equal(complete.output.result.portrait.other.mbti.text,'ISFP');
  assert.equal(complete.calls.length,2);
  const failed=await fixture(t,{...report,portrait:raw},source(),()=>new Response('unavailable',{status:503}));
  assert.equal(failed.calls.length,2);
  assert.equal(failed.output.result.summary,report.summary);
  assert.deepEqual(failed.output.result.portrait,normalizePortrait(raw,source()));
  const sparse=await fixture(t,report,source([['我','嗯'],['我','嗯'],['对方','好']]));
  assert.equal(sparse.calls.length,1);
  assert.equal(sparse.output.result.portrait,undefined);
});

test('补读过程中取消不交付报告',async t=>{
  await assert.rejects(fixture(t,report,source(),(signal,runtime,events)=>{
    runtime.cancelFirstChatTask({taskId:events.at(-1).taskId});
    assert.ok(signal.aborted);
    return new Response('{}');
  }),/AI_CANCELLED/);
});

test('更新仅补回缺失的 MBTI，保留新画像和本人后来的明确自述，不追加请求',async t=>{
  const f=await fixture(t,{...report,portrait:raw});
  f.respond({portrait:{other:{mbti:inference}}});
  await f.runtime.generatePortrait({...f.ref,enrichTypes:true});
  f.respond({recent:{headline:'自述类型',overview:'用户说明了类型',evidence_refs:['m14']},edits:[
    {field:'portrait.self.mbti',value:item('INTJ','m14'),evidence_refs:['m14']},
  ]});
  const next=await f.runtime.refreshAnalysis(f.ref,{...source([...rows,['我','我是 INTJ']]),messageCount:rows.length+1},'');
  const p=next.result.portrait;
  assert.deepEqual(p.self.mbti,item('INTJ','m14'));
  assert.deepEqual(p.other.mbti,{...inference,carried:true});
  assert.deepEqual(p.other.traits,f.output.result.portrait.other.traits);
  assert.deepEqual(p.other.habits,f.output.result.portrait.other.habits);
  assert.equal(f.calls.length,4);
  f.respond({recent:{headline:'保持联系',overview:'简单确认',evidence_refs:['m15']},edits:[]});
  const after=await f.runtime.refreshAnalysis(next,{...source([...rows,['我','我是 INTJ'],['对方','好的']]),messageCount:rows.length+2},'');
  assert.deepEqual(after.result.portrait.other.mbti,p.other.mbti);
  assert.deepEqual(f.runtime.restorePortrait(next).other.mbti,p.other.mbti);
  assert.equal(f.calls.length,5);
});

test('缺失画像的旧报告从本机历史恢复，重开后保留，可以继续补全画像',async t=>{
  const f=await fixture(t);
  const next=await f.runtime.refreshAnalysis(f.ref,{...source(),messageCount:rows.length},'');
  assert.equal(f.runtime.restorePortrait(next),null);
  f.respond({portrait:{other:{mbti:inference}}});
  await f.runtime.generatePortrait(f.ref);
  assert.throws(()=>f.runtime.restorePortrait({...next,sessionId:'wrong'}),{code:'AI_PORTRAIT_SOURCE'});
  const restored=f.runtime.restorePortrait(next);
  assert.ok(restored.typesOnly);
  assert.deepEqual(restored.other.mbti,{...inference,carried:true});
  assert.equal(f.calls.length,4);
  const reopened=f.reopen();
  try {assert.deepEqual(reopened.restorePortrait(next),restored);} finally {reopened.dispose();}
  f.respond({portrait:raw});
  const complete=await f.runtime.generatePortrait(next);
  assert.ok(!complete.typesOnly);
  assert.deepEqual(complete.self.interests,raw.self.interests);
  assert.deepEqual(complete.other.mbti,restored.other.mbti);
  assert.equal(f.calls.length,5);
});

test('整份更新漏画像、只给 MBTI 或个别新字段，保留可核对的完整画像，无补发请求',async t=>{
  const first={...raw,self:{...raw.self,traits:[item('计划性强','m3')],values:[item('愿意直说喜欢','m5')]},
    other:{...raw.other,mbti:inference}};
  const f=await fixture(t,{...report,portrait:first});
  const initial=f.calls.length;
  f.respond(report);
  const a=await f.runtime.refreshAnalysis(f.ref,{...source(),messageCount:rows.length},'');
  assert.deepEqual(a.result.portrait?.comparisons,first.comparisons);
  assert.deepEqual(a.result.portrait.similarity,{similar:1,different:1,total:2});
  assert.deepEqual(a.result.portrait.other.affection,raw.other.affection);
  assert.equal(a.result.portrait.self.affection.level,'explicit');
  assert.deepEqual(a.result.portrait.self.values,first.self.values);
  assert.deepEqual(a.result.portrait.self.traits,first.self.traits);
  assert.equal(a.result.portrait.advice,first.advice);
  assert.equal(a.result.portrait.other.mbti.carried,true);
  assert.ok(!a.result.portrait.typesOnly);
  const updated=[item('喜欢规划路线','m3')];
  const newPace={...pace,reason:'留一点机动时间'};
  f.respond({...report,portrait:{self:{mbti:raw.self.mbti,traits:updated},other:{mbti:inference},comparisons:[newPace]}});
  const b=await f.runtime.refreshAnalysis(a,{...source(),messageCount:rows.length},'');
  assert.deepEqual(b.result.portrait.self.traits,updated);
  assert.deepEqual(b.result.portrait.self.interests,raw.self.interests);
  assert.deepEqual(b.result.portrait.comparisons,[newPace,interests]);
  assert.equal(b.result.portrait.compatibility.level,'mixed');
  assert.equal(f.calls.length,initial+2);
  const reopened=f.reopen();
  try {assert.deepEqual(reopened.restorePortrait(b),b.result.portrait);} finally {reopened.dispose();}
});

test('合拍对照按原话重映射，缺失、歧义、跨账号和同名联系人都不能复用，新边界优先',()=>{
  const timed=rows.slice(0,8).map(([sender,quoted_text],i)=>({type:'text',sender,quoted_text,timestamp:'2026-01-02 00:00:0'+i}));
  const old=source(timed),portrait=normalizePortrait(raw,old);
  const from=entry=>carryPortrait(entry,null,[{entry:old,portrait}]);
  const shifted=from(source([['我','你好'],...timed,['对方','我们还是做朋友吧']]));
  assert.deepEqual(shifted.comparisons[0].self_refs,['m2']);
  assert.deepEqual(shifted.comparisons[0].other_refs,['m3']);
  assert.deepEqual(shifted.self.affection.evidence_refs,['m6']);
  assert.equal(shifted.other.affection.level,'boundary');
  assert.equal(shifted.compatibility.level,'boundary');
  assert.equal(from({...old,account:{...old.account,wxid:'其他'}}),null);
  assert.equal(from({...old,conversation:{...old.conversation,username:'其他'}}),null);
  for (const changed of [[...timed,timed[1]],timed.filter((_,i)=>i!==1),
    timed.map((row,i)=>i===1?{...row,sender:'我'}:row),
    timed.map((row,i)=>i===1?{...row,quoted_text:'内容变化'}:row)]) {
    const p=from(source(changed));
    assert.deepEqual(p.comparisons,[{...pace,self_refs:[changed.length===7?'m2':'m3'],other_refs:[changed.length===7?'m3':'m4']}]);
    assert.deepEqual(p.similarity,{similar:0,different:1,total:1});
    assert.notEqual(p.advice,raw.advice);
  }
});

test('旧版本哪怕 MBTI 解读完整，仍可从较早同会话的报告找回双向好感和合拍对照',async t=>{
  const f=await fixture(t);
  const next=await f.runtime.refreshAnalysis(f.ref,{...source(),messageCount:rows.length},'');
  f.respond({portrait:{self:{mbti:{...raw.self.mbti,overview:'会在周末散步。'}},other:{mbti:inference}}});
  const partial=await f.runtime.generatePortrait(next);
  assert.ok(partial.self.mbti.overview && partial.other.mbti.overview);
  f.respond({portrait:raw});
  await f.runtime.generatePortrait(f.ref);
  const restored=f.runtime.restorePortrait(next);
  assert.deepEqual(restored.comparisons,raw.comparisons);
  assert.deepEqual(restored.other.affection,raw.other.affection);
  assert.deepEqual(restored.other.mbti,inference);
  assert.deepEqual(restored.self.mbti,partial.self.mbti);
  const count=f.calls.length;
  const reopened=f.reopen();
  try {assert.deepEqual(reopened.restorePortrait(next),restored);} finally {reopened.dispose();}
  assert.equal(f.calls.length,count);
});

test('引用编号后移按时间和本人原话核对，缺失、歧义、换人或正文改变不沿用',()=>{
  const a={type:'text',timestamp:'2026-01-01 01:10:01',sender:'对方',quoted_text:'周末想在家看书'};
  const b={...a,timestamp:'2026-01-01 01:10:02',quoted_text:'我喜欢散步'};
  const entry=source([a,b]);
  const portrait=normalizePortrait({other:{mbti:{...inference,evidence_refs:['m1','m2']}}},entry);
  const carry=rows=>carryPortraitTypes(source(rows),null,[{entry,portrait}]);
  assert.deepEqual(carry([['我','你好'],a,b]).other.mbti.evidence_refs,['m2','m3']);
  for(const list of [[a],[a,b,b],[a,{...b,sender:'我'}],[a,{...b,quoted_text:'别的内容'}],[a,{...b,timestamp:a.timestamp}]]) {
    assert.equal(carry(list),null);
  }
});

test('未自报也能形成 MBTI 猜测，同一人的有效原话、类型、解读和来源分别校验',()=>{
  const result=normalizePortrait({other:{mbti:inference}},source());
  assert.deepEqual(result.other.mbti,inference);
  assert.deepEqual(normalizePortrait({other:{mbti:{...inference,overview:'作为ISFP（探险家），'+inference.overview}}},source()).other.mbti,inference);
  assert.equal(result.self.mbti,null);
  assert.equal(result.similarity.total,0);
  for(const delta of [{text:'INXJ'},{kind:'stated'},{overview:''},{overview:'<b>不可信</b>'},
    {evidence_refs:['m4','m4']},{evidence_refs:['m4','m1']},{evidence_refs:['m8','m13']}]) {
    assert.equal(normalizePortrait({other:{mbti:{...inference,...delta}}},source()),null);
  }
  const override=normalizePortrait({self:{mbti:{...inference,evidence_refs:['m3','m5']}}},source());
  assert.deepEqual(override.self.mbti,item('INFP','m1'));
  assert.equal(normalizePortrait({other:{mbti:inference}},source([['我','a'],['我','b']])),null);
});

test('可以只给旧画像补读类型，其他栏目保持不变，错误时可继续复用原报告',async t=>{
  const f=await fixture(t,{...report,portrait:raw});
  const before=await f.runtime.generatePortrait(f.ref);
  const ref={...f.ref,enrichTypes:true};
  f.respond({portrait:{other:{mbti:inference},advice:'不应覆盖旧建议',comparisons:[]}});
  const [first,second]=await Promise.all([f.runtime.generatePortrait(ref),f.runtime.generatePortrait(ref)]);
  assert.deepEqual(first,second);
  assert.deepEqual(first.other.mbti,inference);
  assert.deepEqual(first.self,before.self);
  assert.deepEqual(first.comparisons,before.comparisons);
  assert.equal(first.advice,before.advice);
  assert.equal(f.calls.length,3);
  assert.match(f.calls.at(-1)[0].content,/本次只补充 MBTI/);
  f.respond({portrait:{self:{mbti:inference}}});
  await assert.rejects(f.runtime.generatePortrait(ref),{code:'AI_PORTRAIT_UNKNOWN'});
  const reopened=f.reopen();
  try{assert.deepEqual(await reopened.generatePortrait(f.ref),first);}finally{reopened.dispose();}
});
