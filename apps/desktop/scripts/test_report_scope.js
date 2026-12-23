'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {scopeFor,review,recentDigest,recentActivity,checkOverview}=require('./report_scope');
const now=+new Date(2026,11,21,12);
function sample(days) {
  const entries=days.map((day,i)=>({ref:'m'+(i+1),type:'text',timestamp:'2026-12-'+day+' 09:00:00',
    sender:'对方',quoted_text:'聊天 '+day}));
  return {account:{wxid:'a'},conversation:{username:'b',type:'private',messageCount:entries.length},
    aiContext:entries.map(row=>JSON.stringify(row)).join('\n'),chatText:'临时样本'};
}

test('复核范围必须是同一完整报告末尾连续的新增消息',()=>{
  const entry=sample([11,12,13,20,21]),prior={coverage:{scope:'all',count:5}};
  assert.deepEqual(scopeFor(entry,entry,prior,now,['m4','m5']).updated,['m4','m5']);
  for (const refs of [[],['m2','m5'],['m4'],['m4','m4'],['m5','m4'],['m1','m2','m3','m4','m5']])
    assert.throws(()=>scopeFor(entry,entry,prior,now,refs),{code:'AI_REPORT_INVALID'});
  assert.throws(()=>scopeFor(entry,entry,{},now,['m5']),{code:'AI_REPORT_INVALID'});
  assert.throws(()=>scopeFor(sample([11,12,13,20]),entry,prior,now,['m5']),{code:'AI_REPORT_INVALID'});
});

test('补录与追加分别按编号定位，近期解释不跨范围、不污染全局摘要',()=>{
  const entry=sample([11,12,13,20,21]);
  const scope=scopeFor(entry,sample([11,13,20]),{},now);
  assert.deepEqual(scope.updated,['m2','m5']);
  assert.deepEqual(scope.windows.update,['m2','m5']);
  assert.deepEqual(scope.windows.today,['m5']);
  assert.deepEqual(scope.windows['3d'],['m4–m5']);
  const report={hero_summary:{headline:'完整关系'},recent_updates:{
    today:{headline:'今天',highlights:[{text:'新的进展',evidence_refs:['m1','m5','m100']}]},
    update:{headline:'本次新增',changes:[{type:'印证',text:'变化',evidence_refs:['m2']}]},
  }};
  const digest=recentDigest(report,scope);
  assert.ok(!report.recent_updates);
  assert.equal(report.hero_summary.headline,'完整关系');
  assert.equal(recentActivity(entry,digest,'update',now).current.total,2);
  assert.equal(recentActivity(entry,digest,'update',now).insight.headline,'本次新增');
  assert.deepEqual(recentActivity(entry,digest,'today',now).insight.highlights[0].evidence_refs,['m5']);
  assert.equal(recentActivity(entry,digest,'today',now+86400000).insight,null);
  assert.equal(recentActivity(entry,null,'update',now).key,'7d');
});

test('手动补录精确到分钟，重新同步到秒后只标记真正的新增，重复短句按次数核对',()=>{
  const before=sample([11,21,21]);
  const after=sample([11,21,21,21]);
  const convert=(source,fn)=>source.aiContext=source.aiContext.split('\n').map((line,i)=>JSON.stringify(fn(JSON.parse(line),i))).join('\n');
  convert(before,(r,i)=>i?{...r,origin:'user_import',precision:'minute'}:r);
  convert(after,(r,i)=>i?{...r,timestamp:r.timestamp.slice(0,-1)+i}:r);
  const scope=scopeFor(after,before,{},now);
  assert.deepEqual(scope.updated,['m4']);
  assert.deepEqual(scope.windows.update,['m4']);
});

test('两次处理同样的消息范围共用解读，跨天只显示当日有效范围',()=>{
  const entry=sample([11,21]);
  const scope=scopeFor(entry,sample([11]),{},now);
  const digest=recentDigest({recent_updates:{update:{headline:'改时间',highlights:[{text:'改约',evidence_refs:['m2']}]}}},scope);
  assert.equal(recentActivity(entry,digest,'today',now).insight.headline,'改时间');
  assert.equal(recentActivity(entry,digest,'7d',now).insight.headline,'改时间');
});

test('整份输入超限时分段，阶段输入再次超限时继续细分，原文只计一次',async()=>{
  const scope=scopeFor(sample([11,12,13,14,15,16,17,18,19,20,21]),null,null,now);
  const accepted=[];
  const overflow=()=>{throw Object.assign(new Error('上限'),{code:'AI_CONTEXT_LIMIT'});};
  const result=await review(scope,{
    ask:async(_,data)=>{
      const lines=data.quotedConversation.split('\n');
      if (lines.length>2) overflow();
      accepted.push(...lines);
      return JSON.stringify({summary:data.first,events:[{text:'阶段依据',evidence_refs:[data.first,'m9999']}]});
    },
    finalize:async(input,segments)=>{
      if (segments===1) overflow();
      const {stages,quotes}=JSON.parse(input);
      assert.equal(stages.length,segments);
      assert.equal(quotes.length,segments);
      assert.ok(!input.includes('m9999'));
      return '全局';
    }});
  assert.equal(accepted.join('\n'),scope.context);
  assert.ok(result.segments>2);
});

test('中间某段没有有效摘要，不能假装完成整段分析',async()=>{
  const scope=scopeFor(sample([11,15,19,20,21]),null,null,now);
  let n=0;
  await assert.rejects(review(scope,{limit:80,ask:async()=>++n===2?'{}':'{"summary":"已整理"}',
    finalize:assert.fail}),{code:'AI_REPORT_INVALID'});
  assert.equal(n,2);
});

test('跨天复用完整历史，内容变化只重读对应分段，超限只整理尾部，损坏的笔记不用',async()=>{
  const first=sample([11,12,13,14,15,16,17,18,19,20,21]);
  const after=sample([11,12,13,14,15,16,17,18,19,20,21,22]);
  const called=[];
  const options={identity:'one',limit:270,ask:async(_,data)=>{
    called.push(data.first);
    return JSON.stringify({summary:'阶段'+data.first,events:[{text:'证据',evidence_refs:[data.first]}]});
  },finalize:async data=>JSON.parse(data)};
  const initial=await review(scopeFor(first,null,null,now),options);
  const run=(entry,opts={})=>review(scopeFor(entry,first,{},now+86400000),
    {...options,previousCache:initial.cache,updating:true,...opts});
  called.length=0;
  const next=await run(after);
  assert.deepEqual(called,[]);
  assert.equal(next.raw.tail[0].ref,'m12');
  const changed=await run({...after,aiContext:after.aiContext.replace('聊天 11','更正 11')});
  assert.deepEqual(called,['m1']);
  assert.equal(changed.raw.quotes[0].text,'更正 11');
  called.length=0;
  const fallback=await run(after,{finalize:async data=>{
    const parsed=JSON.parse(data);
    if (parsed.tail) throw Object.assign(new Error('上限'),{code:'AI_CONTEXT_LIMIT'});
    return parsed;
  }});
  assert.deepEqual(called,['m12']);
  assert.equal(fallback.raw.stages.at(-1).last,'m12');
  called.length=0;
  initial.cache.parts[0].note.summary='错误笔记';
  const repaired=await run(after);
  assert.deepEqual(called,['m1']);
  assert.doesNotMatch(JSON.stringify(repaired.raw),/错误笔记/);
});

test('旧版首次更新保留尾部原文，后续少量追加复用，表格可逐条还原引用和语音',async()=>{
  const rows=Array.from({length:105},(_,i)=>({ref:'m'+(i+1),sender:i%2?'我':'对方',timestamp:'2026-12-11 03:00:00',
    type:'text',quoted_text:'完整原话'+i}));
  rows[0].quote={sender:'我',text:'引用的原文'};
  rows[1]={...rows[1],origin:'user_import',precision:'minute'};
  rows[2]={ref:'m3',sender:'我',timestamp:rows[2].timestamp,type:'message_event',message_type:'voice',transcription:'语音转写'};
  const make=n=>({conversation:{messageCount:n},aiContext:rows.slice(0,n).map(r=>JSON.stringify(r)).join('\n')});
  const scope=scopeFor(make(105),make(100),{},now);
  const decode=raw=>{
    const {columns,rows}=JSON.parse(raw);
    assert.deepEqual(columns,['ref','timestamp','sender','type','quoted_text','extra']);
    return rows.map(([ref,timestamp,sender,type,text,extra])=>({ref,timestamp,sender,type,...(text===null?{}:{quoted_text:text}),...extra}));
  };
  const direct=await review(scope,{updating:true,ask:assert.fail,finalize:decode});
  assert.deepEqual(direct.raw,rows);
  const covered=[];
  const cold=await review(scope,{identity:'test',updating:true,limit:6000,ask:async(_,data)=>{
    covered.push(...decode(data.quotedConversation));
    return JSON.stringify({summary:'稳定笔记'});
  },finalize:async raw=>JSON.parse(raw)});
  assert.deepEqual(covered,rows.slice(0,100));
  assert.deepEqual(cold.raw.tail,rows.slice(100));
  assert.ok(cold.cache.parts.length>=2);
});

test('只引用末日的概览需要单独跨期复核，拒绝伪造的旧编号',async()=>{
  const scope=scopeFor(sample([11,15,19,20,21]),null,null,now);
  const latest={hero_summary:{headline:'今天的事',key_findings:[{text:'夸奖',evidence_refs:['m5']}]}};
  const answer=ref=>JSON.stringify({hero_summary:{headline:'关系的演变',overview:'从最初认识到现在',
    key_findings:[{type:'pattern',text:'逐步了解',evidence_refs:[ref,'m5']}]}});
  await assert.rejects(checkOverview(latest,scope,scope.context,async()=>answer('m999')),{code:'AI_REPORT_INVALID'});
  await checkOverview(latest,scope,scope.context,async(_,data)=>{
    assert.equal(data.quotedConversation,scope.context);
    return answer('m1');
  });
  assert.equal(latest.hero_summary.headline,'关系的演变');
  await checkOverview(latest,scope,scope.context,assert.fail);
});
