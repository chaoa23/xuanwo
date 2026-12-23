'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {DEFAULT_BUDGET,bytes,dialogMessages,styleMessages}=require('./dialog_context');
const {memoryFor,rememberTurns,recallTurns}=require('./context_memory');
const system={role:'system',content:'仅供测试。'.repeat(80)};
const pair=(content,reply='明白了')=>[{role:'user',content},{role:'assistant',content:reply}];
const context=messages=>JSON.parse(messages[1].content);
const encode=rows=>rows.map((row,i)=>JSON.stringify({ref:'m'+(i+1),type:'text',...row})).join('\n');

test('短聊天逐字保留双方发言，不动原记录。过长历史整轮压缩，保留问题和最近的原话',()=>{
  const messages=[...pair('周六有空吗？','我在上班'),...pair('改到周日','那就周日吧')];
  const entry={kind:'simulation',continuity:'from_start',messages};
  const fixed={style:{tone:'直接'},customGoal:'道歉'};
  const query='在哪见？';
  const short=dialogMessages(entry,query,system,fixed);
  assert.deepEqual(short.slice(2,-1),messages);
  assert.deepEqual(context(short),fixed);
  const long={...entry,messages:[
    ...pair('我不想再联系他了','不可以出现在长期记忆里'),
    ...pair('我改主意了，想先照顾好自己','这轮回答很长'.repeat(3000)),
    ...messages,
  ]};
  const before=structuredClone(long);
  const result=dialogMessages(long,query,system,fixed);
  assert.deepEqual(long,before);
  assert.deepEqual(result.slice(2,-1),messages);
  assert.deepEqual(result.at(-1),{role:'user',content:query});
  assert.deepEqual(context(result).practice.map(r=>r.text),[long.messages[0].content,long.messages[2].content]);
  assert.doesNotMatch(JSON.stringify(result),/不可以出现在长期记忆里|这轮回答很长/);
});

test('对含表情、换行、转义符的长对话按实际序列化大小压缩，保留微信时间、关系边界和用户纠正',()=>{
  const noisy='😊\\\n"\t'.repeat(260);
  const aiContext=encode(Array.from({length:60},(_,i)=>({
    timestamp:new Date(1800000000000+i*60000).toISOString(),sender:'对方',
    quoted_text:i===59?'刚刚散会了':noisy+'我在开会'+i,
  })));
  const report={hero_summary:{overview:'还是朋友'},metrics:{unused:noisy.repeat(26)},
    conversation:{message_stats:{mine:24,other:12}},timeline:[{event_type:'boundary',description:'不要再打电话了'}]};
  const entry={kind:'chat',messages:[...pair('我说错了，是周三，地点是图书馆'),
    ...Array.from({length:32},(_,i)=>pair('第'+i+'轮',noisy)).flat(),...pair('在忙吗','刚刚在开会')]};
  const query='图书馆的事，上次谁多说了几句？';
  const source={wechat:memoryFor({aiContext},query),quotedAnalysis:report,conversationSummary:'用户想知道对方的时间安排'};
  for (const budget of [DEFAULT_BUDGET,9600,5800]) {
    const result=dialogMessages(entry,query,system,source,budget);
    assert.ok(bytes(result)<=budget);
    assert.deepEqual(result.slice(-3,-1),entry.messages.slice(-2));
    assert.equal(result.at(-1).content,query);
    const data=context(result);
    assert.equal(data.wechat.recent.at(-1).text,'刚刚散会了');
    assert.ok(data.wechat.recent.at(-1).time);
    assert.ok(data.earlierUserMessages.some(row=>row.text.includes('周三')));
    assert.ok(data.quotedAnalysis.boundaries.includes('不要再打电话了'));
    assert.equal(data.quotedAnalysis.message_stats.mine,24);
    assert.equal(data.quotedAnalysis.metrics,undefined);
    assert.ok(result.every(row=>row.content.isWellFormed()));
  }
});

test('最后一轮本身超长仍保留用户问题和答复首尾，当前消息和模拟目标从不截断',()=>{
  const entry={kind:'simulation',messages:pair('开头'+'甲'.repeat(11000)+'问题','答案'+'乙'.repeat(45000)+'最后')};
  const fixed={customGoal:'自定义目标'.repeat(180)};
  const result=dialogMessages(entry,'然后呢',system,fixed);
  assert.ok(bytes(result)<=DEFAULT_BUDGET);
  assert.match(result[2].content,/^开头.*….*问题$/);
  assert.match(result[3].content,/^答案.*….*最后$/);
  const huge='想'.repeat(12000);
  const larger=dialogMessages(entry,huge,system,fixed);
  assert.deepEqual(larger,[system,{role:'user',content:JSON.stringify(fixed)},{role:'user',content:huge}]);
});

test('早期发言在本地去重、限量保存，优先找回相关内容和后续纠正，初识模式不读旧版本的练习',()=>{
  const entry={kind:'simulation',continuity:'from_start',practiceMemory:[{text:'旧来源'}],messages:[]};
  for (let i=0;i<390;i++) {
    entry.earlierTurns=rememberTurns(entry);
    const fact=i===193?'我下个月要去陶艺馆':i===194?'我说错了，改到周五':('例行问候'+i);
    entry.messages=[...entry.messages,...pair(fact,'模拟承诺')].slice(-80);
  }
  assert.equal(entry.earlierTurns.length,256);
  const rows=recallTurns(entry,'陶艺馆哪天去',20);
  assert.ok(rows.some(item=>item.text.includes('陶艺馆')));
  assert.ok(rows.some(item=>item.text.includes('改到周五')));
  assert.doesNotMatch(JSON.stringify(rows),/模拟承诺|旧来源/);
  assert.ok(rows.length<=8);
  const legacy={continuity:'from_current',practiceMemory:[{text:'当时在陶艺馆'}],messages:[]};
  assert.equal(recallTurns(legacy,'陶艺馆',0)[0].text,'当时在陶艺馆');
});

test('大记录提取风格只抽取对方的原话，保留早期样本和最新发言，排除自己的文字和转写',()=>{
  const rows=Array.from({length:200},(_,i)=>({sender:i%2?'我':'对方',
    quoted_text:i%2?'我的私密内容':('第'+i+'条'+'挺好的'.repeat(36))}));
  rows.push({sender:'对方',type:'message_event',message_type:'voice',transcription:'不用于风格的语音'});
  const messages=styleMessages(system,{aiContext:encode(rows)},9600);
  const data=context(messages);
  assert.ok(bytes(messages)<=9600);
  assert.ok(data.quotedConversation.length>10);
  assert.match(data.quotedConversation[0].quoted_text,/第0条/);
  assert.match(data.quotedConversation.at(-1).quoted_text,/第198条/);
  assert.doesNotMatch(JSON.stringify(data),/私密内容|不用于风格的语音/);
  assert.equal(styleMessages(system,{aiContext:encode(rows.filter(row=>row.sender==='我'))},9600),null);
});
