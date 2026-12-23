'use strict';

const assert=require('node:assert/strict');
const {test}=require('node:test');
const {setTimeout:delay}=require('node:timers/promises');
const {createAdvisor}=require('./advisor_service');
const {advisorMessages, parseAdvice}=require('./advisor_prompt');
const {reportRows, combine, page, forSelection}=require('./advisor_history');

function gate() {
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}
async function until(condition) {
  const end=Date.now()+2400;
  while (!condition()) {
    if (Date.now()>end) throw new Error('等待军师状态超时');
    await delay(4);
  }
}
const consent={consent:true,notes:'快考试了'};
const ref={sessionId:'s',sourceVersionId:'v',analysisSnapshotId:'a'};
const start=Date.parse('2026/10/12 12:30:00');
function fixture(t) {
  let n=0,token,clock=start+10000,changed=true,rows=[];
  const f={reads:0,readers:0,events:[],calls:[],voices:[],closed:0,canceled:0,
    transcribe:async()=> '语音的内容', advise:async()=>({replies:[]}),
    add(text,side='peer',kind='text'){
      const row={id:'row-'+(++n), side,kind,text,at:clock-10};
      rows.push(row);
      changed=true;
      return row;
    },
    advance(ms){clock+=ms;},
    setRows(next){rows=next; changed=true;},
    last:()=>f.events.at(-1)?.kind,
    wait:kind=>until(()=>f.last()===kind),
    call:(action,params={})=>f.service.command(action,{token,...params}),
    async open(save=true) {
      if (save) {
        f.entry.conversation.messageCount=rows.length;
        f.entry.aiContext=rows.map((r,i)=>JSON.stringify({ref:'m'+(i+1),sender:r.side==='self'?'我':'对方',
          timestamp:new Date(r.at).toISOString(),...(r.kind==='voice'?{type:'message_event',message_type:'voice',transcription:r.text}:
          {type:'text',quoted_text:r.text})})).join('\n');
      }
      const profile=await f.call('open',{...ref,supplement:'原报告的补充'});
      token=profile.token;
      return f.call('records');
    },
    async listen(extra={}) {
      await f.open();
      await f.call('activate',{...consent,...extra});
    },
  };
  f.a=f.add('周末有空吗？','self');
  f.b=f.add('有空');
  f.entry={account:{wxid:'a'},conversation:{type:'private',username:'b',messageCount:2},
    aiContext:rows.map((r,i)=>JSON.stringify({type:'text',sender:i?'对方':'我',timestamp:new Date(r.at).toISOString(),ref:'m'+(i+1),quoted_text:r.text})).join('\n')};
  const ai={
    getAdvisorContext:()=>({model:'example',name:'小林'}),
    getAdvisorSummary:()=>({headline:'周末约好碰面'}),
    saveAdvisorNotes:(_ref,notes)=>notes,
    observeCareInput:(text,scope)=>(f.careInputs??=[]).push({text,scope}),
    getSessionSource:()=>f.entry,
    adviseUltimate:(result,signal)=>f.extra(result,signal),
    adviseReply:(payload,signal,preview)=>{f.calls.push({payload,signal,preview});return f.advise(payload);},
  };
  f.service=createAdvisor({ai,send:event=>f.events.push(event),now:()=>clock,pollMs:7,debounceMs:16,
    reader:()=>{f.readers++;return {
      read:async()=>{
        f.reads++;
        if (f.waitRead) await f.waitRead;
        if(f.unavailable) throw new Error('原始文件路径');
        if (f.busy) throw Object.assign(new Error('读写冲突'),{code:'ADVISOR_RECORDS_BUSY'});
        if (!changed) return null;
        changed=false;
        return structuredClone(rows);
      },
      transcribe:(id,voice)=>{ f.voices.push(id); return f.transcribe(id,voice); },
      close:()=>{f.closed++;}, cancelVoice:()=>{f.canceled++;},
    };}});
  t.after(()=>f.service.stop());
  return f;
}

test('前三条立即就绪，新消息取消旧的第四条，本人发出消息后也不再追加',async t=>{
  const f=fixture(t),calls=[];
  f.advise=async()=>({replies:[1,2,3]});
  f.extra=async(result,signal)=>{
    const pending=gate();
    calls.push({signal,pending});
    return pending.promise;
  };
  await f.listen();
  f.add('明天见？');
  await f.wait('ready');
  assert.ok(f.events.at(-1).ultimateId);
  assert.equal(calls.length,1);
  f.add('下午有空吗');
  await until(()=>calls.length===2);
  assert.ok(calls[0].signal.aborted);
  const id=f.events.at(-1).ultimateId;
  calls[0].pending.resolve({text:'迟到的草稿'});
  calls[1].pending.resolve({text:'新回复'});
  await f.wait('ultimate');
  assert.equal(f.events.at(-1).id,id);
  assert.equal(f.events.at(-1).reply.text,'新回复');
  f.add('几点呀');
  await until(()=>calls.length===3);
  f.add('三点','self');
  await f.wait('answered');
  assert.ok(calls[2].signal.aborted);
  calls[2].pending.resolve({text:'已回复'});
  await delay(20);
  assert.equal(f.events.filter(e=>e.kind==='ultimate').length,1);
});

test('少于三条时不追发，第四条失败不重置已有建议或再发完成通知',async t=>{
  const f=fixture(t);
  let extra=0;
  f.extra=async()=>{ extra++;throw Error('private'); };
  await f.open();
  f.advise=async()=>({replies:[1,2]});
  await f.call('manual',{...consent,text:'猫猫'});
  await f.wait('ready');
  assert.equal(extra,0);
  f.advise=async()=>({replies:[1,2,3]});
  await f.call('manual',{...consent,text:'喵喵喵'});
  await f.wait('ultimate');
  assert.equal(extra,1);
  assert.equal(f.events.at(-1).reply,null);
  assert.deepEqual(f.events.slice(-2).map(e=>e.kind),['ready','ultimate']);
});

test('选择历史只接受本会话真实消息，不信任界面提供的原文、时间和身份',async t=>{
  const f=fixture(t);
  const c=f.add('周日下午比较好');
  f.add('好啊','self');
  const d=f.add('那就到时见');
  const status=await f.open();
  assert.equal(status.source,'session');
  assert.equal(f.readers,0);
  assert.equal(status.rows[1].ref,'m2');
  assert.equal(status.latestAt,d.at);
  assert.equal(f.calls.length,0);
  await assert.rejects(f.call('history',{ids:['report-m5']}),/先确认/);
  for(const ids of [[],['forged'],['report-m1'],['report-m2','report-m2'],['report-m2','report-m9'],['report-m4','report-m1']]) {
    await assert.rejects(f.call('history',{...consent,ids}));
  }
  await assert.rejects(f.call('history',{...consent,ids:[d.id],token:'forged'}),/重新/);
  await f.call('history',{...consent,ids:['report-m3','report-m2'],text:'伪造消息',at:1,supplement:'伪造补充'});
  await f.wait('ready');
  const payload=f.calls[0].payload;
  assert.equal(payload.mode,'history');
  assert.equal(payload.newCount,2);
  assert.equal(payload.alreadyReplied,true);
  assert.equal(payload.supplement,'原报告的补充');
  assert.deepEqual(payload.messages.map(r=>r.text),['周末有空吗？','有空','周日下午比较好']);
  assert.equal(payload.messages[1].ref,'m2');
  assert.equal(payload.messages[2].at,c.at);
  await assert.rejects(f.call('frame',{}),/不支持/);
});

test('浏览、翻页均复用当前会话，主动开启监听才会读取实时基准',async t=>{
  const f=fixture(t);
  for (let i=1;i<=205;i++) f.add('已保存'+i);
  const recent=await f.open();
  f.add('还未更新');
  assert.equal(recent.rows.at(-1).text,'已保存205');
  assert.equal((await f.call('records',{before:recent.rows[0].id})).rows.at(-1).text,'已保存155');
  assert.deepEqual(await f.call('records'),recent);
  assert.equal(f.readers,0);
  await f.call('activate',consent);
  assert.equal(f.reads,1);
  assert.equal(f.events.find(e=>e.kind==='baseline').rows.at(-1).text,'还未更新');
  assert.equal(f.calls.length,0);
});

test('跨页混选按时间还原，双方身份与间隔保留，不带入未选中的后续原话',async t=>{
  const f=fixture(t);
  f.advance(200);
  f.add('不要再联系我','self');
  f.add('未选中的话');
  for (let i=0;i<60;i++) f.add('跨页省略'+i);
  f.advance(500);
  f.add('','peer','voice');
  f.advance(200);
  f.add('我晚点答复','self');
  f.add('后来的内容');
  const latest=await f.open();
  const previous=await f.call('records',{before:latest.rows[0].id});
  assert.equal(previous.rows[1].id,'report-m2');
  assert.equal(latest.rows.at(-3).id,'report-m65');
  const ids=['report-m65','report-m3','report-m2','report-m66'];
  await f.call('history',{...consent,ids});
  await f.wait('ready');
  const p=f.calls.at(-1).payload;
  assert.equal(p.newCount,2);
  assert.equal(p.selectionCount,4);
  assert.equal(p.alreadyReplied,true);
  const input=JSON.parse(advisorMessages(f.entry,{},p)[1].content);
  assert.deepEqual(input.incoming.map(r=>[r.side,r.position,r.text]),[['peer',1,'有空'],['peer',3,'语音的内容']]);
  assert.equal(input.incoming[1].skippedBefore,61);
  assert.deepEqual(input.selectedSelf.map(r=>[r.side,r.position]),[['self',2],['self',4]]);
  assert.doesNotMatch(JSON.stringify(input),/后来的内容|未选中的话|跨页省略/);
  assert.equal(parseAdvice(JSON.stringify({hold:false,approach:'接着聊',timing:'等有空',
    replies:[{label:'一',text:'好呀'},{label:'二',text:'好的'}]}),p).hold,false);
  assert.equal(f.reads,0);
  assert.deepEqual(f.voices,['report-m65']);
});

test('手动与历史追问等待本人，跳过可继续，空回答、重复提交和跨轮回答均被拒绝',async t=>{
  const f=fixture(t);
  f.add('明天还来吗');
  const {rows}=await f.open();
  const question='你自己想去吗？';
  f.advise=p=>p.clarification?{replies:[]}:{question};
  await f.call('manual',{...consent,text:'明天还来吗'});
  await f.wait('question');
  const {id}=f.events.at(-1).question;
  assert.equal(f.calls.length,1);
  await assert.rejects(f.call('clarify',{id,text:'   '}),/600/);
  await assert.rejects(f.call('clarify',{id,text:'甲'.repeat(601)}),/600/);
  await f.call('clarify',{id,text:' 我想去，但没时间 '});
  await assert.rejects(f.call('clarify',{id,text:'晚到的回答'}),/已.*结束/);
  await f.wait('ready');
  assert.equal(f.calls.length,2);
  assert.deepEqual(f.calls[1].payload.clarification,{question,answer:'我想去，但没时间'});
  assert.equal(f.calls[1].payload.notes,consent.notes);
  assert.ok(f.careInputs.some(item=>item.text==='我想去，但没时间'));
  await f.call('history',{...consent,ids:[rows.at(-1).id]});
  await f.wait('question');
  await assert.rejects(f.call('clarify',{id,skip:true}),/已.*结束/);
  await f.call('clarify',{id:f.events.at(-1).question.id,skip:true});
  await f.wait('ready');
  assert.equal(f.calls.length,4);
  assert.equal(f.calls[2].payload.clarification,undefined);
  assert.deepEqual(f.calls[3].payload.clarification,{skipped:true});
  assert.deepEqual(f.calls[3].payload.messages,f.calls[2].payload.messages);
});

test('等待回答时持续监听，对方补发后旧问题作废，本人已回或停止后不会复活',async t=>{
  const f=fixture(t);
  f.advise=p=>p.clarification?{replies:[]}:{question:'你想去吗？'};
  await f.listen();
  f.add('明天要一起去吗');
  await f.wait('question');
  const pending=f.events.at(-1).question;
  f.add('算了我明天没空了');
  await f.wait('ready');
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].payload.messages.at(-1).text,'算了我明天没空了');
  assert.deepEqual(f.calls[1].payload.clarification,{skipped:true});
  await assert.rejects(f.call('clarify',{id:pending.id,text:'过期'}),/已经结束/);
  f.add('嗯','self');
  await f.wait('answered');
  f.add('那后天呢');
  await f.wait('question');
  const next=f.events.at(-1).question;
  f.add('再说吧','self');
  await f.wait('answered');
  await assert.rejects(f.call('clarify',{id:next.id,text:'过期'}),/已经结束/);
  f.add('你想去哪');
  await f.wait('question');
  const last=f.events.at(-1).question;
  await f.call('stop');
  await assert.rejects(f.call('clarify',{id:last.id,text:'旧的'}),/结束/);
  assert.equal(f.calls.length,4);
});

test('手选 20 条完整进入建议，上限不占用相邻上下文，21 条在选择与组装请求时均拦截',async t=>{
  const f=fixture(t);
  for(let i=1;i<=33;i++) f.add('第'+i+'句');
  const {rows}=await f.open();
  const ids=rows.slice(-21).map(r=>r.id);
  await assert.rejects(f.call('history',{...consent,ids}),/20/);
  assert.equal(f.calls.length,0);
  await f.call('history',{...consent,ids:ids.slice(1).reverse()});
  await f.wait('ready');
  const payload=f.calls.at(-1).payload;
  assert.equal(payload.selectionCount,20);
  const input=JSON.parse(advisorMessages(f.entry,{},payload)[1].content);
  assert.equal(input.recent.length,12);
  assert.deepEqual(input.incoming.map(r=>r.text),rows.slice(-20).map(r=>r.text));
  assert.throws(()=>advisorMessages(f.entry,{},{...payload,selectionCount:21,newCount:21}),/选择的消息数量/);
});

test('刷新只读一次，翻页保留临时记录，刷新失败还能选旧话，重开回到公用记录',async t=>{
  const f=fixture(t);
  f.entry.createdAt=start-30000;
  const first=await f.open();
  assert.equal(first.updatedAt,start-30000);
  assert.notEqual(first.updatedAt,first.latestAt);
  const shared=f.entry.aiContext;
  for (let i=1;i<=60;i++) f.add('新话'+i);
  const voice=f.add('','peer','voice');
  const snapshot=await f.call('refreshRecords');
  assert.equal(snapshot.source,'temporary');
  assert.equal(snapshot.updatedAt,start+10000);
  f.advance(60000);
  assert.equal((await f.call('records',{before:snapshot.rows[0].id})).updatedAt,snapshot.updatedAt);
  assert.equal(snapshot.rows.at(-1).id,voice.id);
  assert.equal((await f.call('records',{before:snapshot.rows[0].id})).source,'temporary');
  assert.equal(f.reads,1);
  assert.equal(f.calls.length,0);
  assert.equal(f.entry.aiContext,shared);
  f.unavailable=true;
  await assert.rejects(f.call('refreshRecords'),/已保留/);
  assert.deepEqual(await f.call('records'),snapshot);
  await f.call('history',{...consent,ids:[voice.id]});
  await f.wait('ready');
  assert.deepEqual(f.voices,[voice.id]);
  assert.equal(f.calls[0].payload.messages.at(-1).text,'语音的内容');
  assert.deepEqual(await f.open(false),first);
  assert.equal(f.reads,2);
  await assert.rejects(f.call('history',{...consent,ids:[voice.id]}));
});

test('刷新期间不重复读取，开启监听承接刷新后的记录，公用更新会丢弃过期刷新',async t=>{
  const f=fixture(t),hold=gate();
  await f.open();
  f.add('第一句');
  f.waitRead=hold.promise;
  const first=f.call('refreshRecords');
  await assert.rejects(f.call('refreshRecords'),/等当前/);
  assert.equal(f.reads,1);
  hold.resolve();
  await first;
  await f.call('activate',consent);
  assert.ok(f.service.isLive());
  assert.equal(f.calls.length,0);
  f.add('第二句');
  await f.wait('ready');
  assert.equal(f.calls[0].payload.newCount,1);
  await f.open(false);
  const block=gate();
  f.waitRead=block.promise;
  const update=f.call('refreshRecords');
  f.entry={...f.entry,recordVersion:'V2'};
  f.service.recordsReady(ref);
  block.resolve();
  await assert.rejects(update,/连接已结束/);
  assert.equal(f.last(),'stopped');
});

test('副本不可用时只展示本报告和手动模式，不会默默开启自动建议',async t=>{
  const f=fixture(t);f.unavailable=true;
  const read=await f.open();
  assert.equal(read.source,'session');
  assert.equal(f.reads,0);
  assert.doesNotMatch(read.warning,/文件路径/);
  await assert.rejects(f.call('activate',consent),/已保存/);
  await f.call('history',{...consent,ids:[read.rows[1].id]});
  await f.wait('ready');
  assert.equal(f.calls[0].payload.messages.at(-1).ref,'m2');
  await f.call('manual',{...consent,text:'手动补充',at:start});
  await until(()=>f.calls.length===2);
  assert.equal(f.calls[1].payload.messages.at(-1).timeSource,'provided');
});

test('可核对的历史记录可向前翻页，过早的无音频语音不可触发请求', t=>{
  const f=fixture(t);
  const archive=reportRows(f.entry);
  assert.equal(combine(archive,[f.b]).length,2);
  assert.equal(combine(archive,[{...f.b,text:'不同'}])[0].ref,undefined);
  assert.equal(page(archive,'report-m2',1).rows[0].text,f.a.text);
  assert.throws(()=>page(archive,'forged',10));
  const unavailable=reportRows({...f.entry,aiContext:JSON.stringify({ref:'m1',sender:'对方',timestamp:'2026/10/11 01:00:00',type:'message_event',message_type:'voice'})});
  assert.ok(unavailable[0].unavailable);
  assert.throws(()=>forSelection(unavailable,['report-m1'],start));
});

test('开启不会回传旧话。同秒重复文本保留次数，语音只转新增一条，自己回复后撤回',async t=>{
  const f=fixture(t);
  f.add('','peer','voice');
  await f.open();
  f.add('开启前已有的消息');
  await f.call('activate',consent);
  assert.ok(f.events.some(e=>e.kind==='baseline' && e.rows.at(-1).text==='开启前已有的消息'));
  await delay(35);
  assert.equal(f.calls.length,0);
  assert.equal(f.voices.length,0);
  f.add('好的');f.add('好的');
  const voice=f.add('','peer','voice');
  await f.wait('ready');
  assert.deepEqual(f.voices,[voice.id]);
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].payload.newCount,3);
  assert.deepEqual(f.calls[0].payload.messages.slice(-3).map(r=>r.text),['好的','好的','语音的内容']);
  assert.ok(f.events.some(e=>e.kind==='transcript' && e.id===voice.id));
  f.add('','self','voice');
  await f.wait('answered');
  await delay(30);
  assert.equal(f.voices.length,1);
  assert.equal(f.calls.length,1);
  await assert.rejects(f.call('retry'));
});

test('转写失败不发请求，重试只重试待转写的音频，停止后丢弃延迟返回',async t=>{
  const f=fixture(t), stalled=gate();
  f.transcribe=async()=>{throw new Error('本机文件信息');};
  await f.listen();
  f.add('','peer','voice');
  await f.wait('failed');
  assert.equal(f.calls.length,0);
  assert.doesNotMatch(f.events.at(-1).reason,/本机文件信息/);
  f.transcribe=()=>stalled.promise;
  await f.call('retry');
  await f.wait('voiceStart');
  await f.call('stop');
  stalled.resolve('迟到的内容');
  await delay(40);
  assert.equal(f.last(),'stopped');
  assert.equal(f.calls.length,0);
  assert.equal(f.closed,1);
  assert.equal(f.canceled,1);
});

test('自己先回复或新一批消息到达时取消上次生成，拒绝过期建议',async t=>{
  const f=fixture(t), stalled=gate();
  f.advise=()=>stalled.promise;
  await f.listen();
  f.add('待回复');
  await f.wait('thinking');
  f.add('我来答','self');
  await f.wait('answered');
  assert.ok(f.calls[0].signal.aborted);
  stalled.resolve('延迟结果');
  await delay(15);
  assert.equal(f.last(),'answered');
  f.add('再问一件事');
  await f.wait('ready');
  assert.equal(f.calls[1].payload.newCount,1);
});

test('手动发送出错可重试，不向用户显示服务商原始错误',async t=>{
  const f=fixture(t); await f.open();
  f.advise=async()=>{throw new Error('私有错误');};
  await f.call('manual',{...consent,text:'最近很忙'});
  await f.wait('failed');
  assert.doesNotMatch(f.events.at(-1).reason,/私有错误/);
  f.advise=async()=>({hold:false});
  await f.call('retry');
  await f.wait('ready');
  assert.equal(f.calls.length,2);
});

test('更新报告后使用新版本，副本失去上条消息时停止，不将整库误当作新增',async t=>{
  const f=fixture(t);
  await f.listen();
  f.service.refresh(ref,{sessionId:'s',sourceVersionId:'v2',analysisSnapshotId:'a2'});
  f.add('刚开完会');
  await f.wait('ready');
  assert.equal(f.calls[0].payload.analysisSnapshotId,'a2');
  f.setRows([{id:'unrelated',at:start,text:'假消息',side:'peer',kind:'text'}]);
  await f.wait('stopped');
  assert.equal(f.calls.length,1);
  assert.equal(f.closed,1);
});

test('一小时内连续请求超过 60 次仍监听，旧版提交的次数限制无效',async t=>{
  const f=fixture(t);
  await f.listen({limit:10});
  for(let i=1;i<=62;i++){
    f.advance(1000); f.add('消息'+i);
    await until(()=>f.calls.length===i && f.last()==='ready');
  }
  assert.ok(f.service.isLive());
  assert.equal(f.calls.length,62);
});

test('生成中与完成后可修改本轮补充，迟到的流、旧轮操作和下轮隔离',async t=>{
  const f=fixture(t),old=gate();
  f.advise=()=>f.calls.length===1 ? old.promise : {approach:'按补充调整'};
  await f.listen();
  await assert.rejects(f.call('guide',{text:'还没来信'}),/结束/);
  f.add('明天下午有空吗');
  await f.wait('thinking');
  const roundId=f.events.at(-1).roundId;
  assert.ok(roundId);
  const guide=text=>f.call('guide',{roundId,text});
  await assert.rejects(guide('字'.repeat(1201)),/1200/);
  await guide('还没有确定时间');
  assert.deepEqual(f.careInputs,[{text:'还没有确定时间',scope:'s-advisor-live'}]);
  assert.ok(f.calls[0].signal.aborted);
  f.calls[0].preview({approach:'过时'});
  old.resolve({approach:'过时'});
  await f.wait('ready');
  assert.equal(f.calls.length,2);
  const payload=f.calls[1].payload;
  assert.equal(payload.notes,consent.notes);
  assert.equal(payload.supplement,'原报告的补充');
  assert.equal(JSON.parse(advisorMessages(f.entry,{},payload)[1].content).guidance,'还没有确定时间');
  assert.equal(f.events.at(-1).result.approach,'按补充调整');
  await guide('还没有确定时间');
  assert.equal(f.last(),'ready');
  await guide('只说周末有空');
  await f.wait('ready');
  assert.equal(f.calls.length,3);
  assert.equal(f.calls.at(-1).payload.guidance,'只说周末有空');
  assert.equal(f.calls.at(-1).payload.messages.at(-1).text,'明天下午有空吗');
  await guide('');
  await f.wait('ready');
  assert.equal(f.calls.at(-1).payload.guidance,undefined);
  await guide('周末有空');
  await f.wait('ready');
  f.add('周六怎么样？');
  await until(()=>f.calls.length===6 && f.last()==='ready');
  assert.equal(f.calls.at(-1).payload.guidance,'周末有空');
  f.add('周六好呀','self');
  await f.wait('answered');
  f.add('晚上去哪里？');
  await until(()=>f.calls.length===7 && f.last()==='ready');
  assert.equal(f.calls.at(-1).payload.guidance,undefined);
  assert.notEqual(f.events.at(-1).roundId,roundId);
  await assert.rejects(guide('旧内容'),/结束/);
});

test('语音转写期间提交补充只转写一次，自己回复后停止生成',async t=>{
  const f=fixture(t),speech=gate(),held=gate();
  f.transcribe=()=>speech.promise;
  f.advise=()=>held.promise;
  await f.listen();
  f.add('','peer','voice');
  await until(()=>f.events.some(e=>e.kind==='transcribing'));
  const {roundId}=f.events.find(e=>e.kind==='transcribing');
  await f.call('guide',{roundId,text:'不要问时间'});
  speech.resolve('明天再联系');
  await f.wait('thinking');
  assert.equal(f.voices.length,1);
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].payload.guidance,'不要问时间');
  f.add('知道了','self');
  await f.wait('answered');
  held.resolve({approach:'上一轮'});
  await delay(25);
  assert.equal(f.last(),'answered');
});

test('生成中来信立即取消旧流，合并新旧消息，迟到的片段和最终结果均不可见',async t=>{
  const f=fixture(t), old=gate(), current=gate();
  f.advise=()=>f.calls.length===1?old.promise:current.promise;
  await f.listen();
  f.add('我明天有空');
  await f.wait('thinking');
  f.calls[0].preview({approach:'刚才的想法'});
  await f.wait('preview');
  f.add('不过要下午');
  f.add('上午还要开会');
  await until(()=>f.calls.length===2);
  assert.ok(f.calls[0].signal.aborted);
  const latest=f.calls[1];
  assert.deepEqual(latest.payload.messages.slice(-3).map(r=>r.text),['我明天有空','不过要下午','上午还要开会']);
  assert.equal(latest.payload.newCount,3);
  assert.equal(latest.payload.followUpCount,2);
  const content=JSON.parse(advisorMessages(f.entry,{},latest.payload)[1].content);
  assert.equal(content.followUpCount,2);
  assert.equal(content.incoming.at(-1).text,'上午还要开会');
  assert.equal(latest.payload.notes,consent.notes);
  assert.equal(latest.payload.analysisSnapshotId,ref.analysisSnapshotId);
  latest.preview({approach:'等会议结束'});
  f.calls[0].preview({approach:'不应出现'});
  old.resolve({approach:'旧建议'});
  await delay(15);
  assert.equal(f.events.at(-1).preview.approach,'等会议结束');
  current.resolve({approach:'新的建议'});
  await f.wait('ready');
  assert.deepEqual(f.events.filter(e=>e.kind==='ready').map(e=>e.result.approach),['新的建议']);
  f.add('好的','self');
  await f.wait('answered');
  latest.preview({approach:'不应出现'});
  assert.equal(f.last(),'answered');
});

test('起草时收到语音更正，听写期间继续合并来信，再次补充只保留最后一版',async t=>{
  const f=fixture(t),audio=gate(),first=gate(),second=gate();
  f.transcribe=()=>audio.promise;
  f.advise=()=>[first.promise,second.promise][f.calls.length-1] || {approach:'最终建议'};
  await f.listen();
  f.add('明天上午见');
  await f.wait('thinking');
  const reads=f.reads;
  await until(()=>f.reads>reads+1);
  f.add('','peer','voice');
  await f.wait('transcribing');
  assert.ok(f.calls[0].signal.aborted);
  f.add('两点比较好');
  await until(()=>f.events.some(e=>e.kind==='transcribing' && e.followUpCount===2));
  audio.resolve('改到下午');
  await until(()=>f.calls.length===2);
  assert.equal(f.calls[1].payload.followUpCount,2);
  f.add('还是改成三点吧');
  await f.wait('ready');
  assert.ok(f.calls[1].signal.aborted);
  assert.equal(f.calls[2].payload.followUpCount,1);
  assert.deepEqual(f.calls[2].payload.messages.slice(-4).map(r=>r.text),['明天上午见','改到下午','两点比较好','还是改成三点吧']);
  first.resolve('过期'); second.resolve('过期');
  await delay(20);
  assert.equal(f.events.filter(e=>e.kind==='ready').length,1);
  assert.equal(f.voices.length,1);
});

test('本机转写时继续接收文字，合并后只发一次请求',async t=>{
  const f=fixture(t),speech=gate();
  f.transcribe=()=>speech.promise;
  await f.listen();
  const voice=f.add('','peer','voice');
  await until(()=>f.events.some(e=>e.kind==='voiceStart'));
  f.add('我再补充一句');
  await until(()=>f.events.some(e=>e.kind==='transcribing' && e.incoming.length===2));
  speech.resolve('语音第一句');
  await f.wait('ready');
  assert.deepEqual(f.voices,[voice.id]);
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0].payload.messages.slice(-2).map(m=>m.text),['语音第一句','我再补充一句']);
});

test('生成途中更新报告，保留还没回复的来信并重新应用新的关系分析',async t=>{
  const f=fixture(t),old=gate();
  await f.listen();
  f.advise=()=>f.calls.length===1?old.promise:Promise.resolve({replies:[]});
  f.add('今天有空吗');
  await f.wait('thinking');
  f.service.refresh(ref,{sessionId:'s',sourceVersionId:'next',analysisSnapshotId:'report-2'});
  await f.wait('ready');
  assert.ok(f.calls[0].signal.aborted);
  assert.equal(f.calls[1].payload.analysisSnapshotId,'report-2');
  assert.equal(f.calls[1].payload.messages.at(-1).text,'今天有空吗');
  old.resolve({});
});

test('本人语音按背景传入，复用已有转写，缺失时生成前按发言人和秒内顺序补齐',async t=>{
  const f=fixture(t);
  f.add('下午我有空','self','voice');
  f.add('','peer','voice');
  f.add('','self','voice');
  const seen=[];
  f.transcribe=async(id,voice)=>{
    seen.push([id,voice.side,voice.index,voice.total]);
    return voice.side==='peer'?'要去湖边吗':'我看看天气';
  };
  await f.open();
  await assert.rejects(f.call('history',{...consent,ids:['report-m3']}),/至少选择一条对方/);
  await f.call('history',{...consent,ids:['report-m5','report-m3','report-m4']});
  await f.wait('ready');
  assert.deepEqual(seen,[['report-m4','peer',0,1],['report-m5','self',1,2]]);
  const p=f.calls[0].payload;
  assert.equal(p.newCount,1);
  assert.equal(p.selectionCount,3);
  const input=JSON.parse(advisorMessages(f.entry,{},p)[1].content);
  assert.deepEqual(input.selectedSelf.map(r=>[r.kind,r.position,r.text]),[['voice',1,'下午我有空'],['voice',3,'我看看天气']]);
  assert.deepEqual(input.incoming.map(r=>[r.position,r.text]),[[2,'要去湖边吗']]);
});

test('选中多条语音立即在本机转文字，点击生成复用同一转写任务，用户授权前不发请求',async t=>{
  const f=fixture(t), first=gate();
  const own=f.add('','self','voice');
  const a=f.add('','peer','voice'),b=f.add('','peer','voice');
  f.transcribe=id=>id==='report-m4'?first.promise:Promise.resolve('第二句');
  await f.open();
  await f.call('selectVoices',{ids:['report-m3']});
  await f.wait('transcript');
  await assert.rejects(f.call('selectVoices',{ids:['伪造的编号']}));
  const ids=['report-m4','report-m5'];
  await f.call('selectVoices',{ids});
  await f.call('selectVoices',{ids});
  await until(()=>f.events.some(e=>e.kind==='transcript' && e.text==='第二句'));
  assert.equal(f.calls.length,0);
  await f.call('history',{...consent,ids});
  assert.equal(f.calls.length,0);
  first.resolve('第一句');
  await f.wait('ready');
  assert.deepEqual(f.voices,['report-m3',...ids]);
  assert.equal(f.reads,0);
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0].payload.messages.slice(-2).map(r=>r.text),['第一句','第二句']);
});

test('看见双方的语音会自动在本机听写，取消勾选不影响听写，公用记录不改动',async t=>{
  const f=fixture(t),audio=gate();
  f.add('','peer','voice');
  f.add('','self','voice');
  f.transcribe=()=>audio.promise;
  await f.open();
  const shared=f.entry.aiContext;
  for (const id of ['report-m4','report-m2','fake','report-m3','report-m3']) await f.call('visibleVoice',{id});
  assert.deepEqual(f.voices,['report-m4','report-m3']);
  await f.call('selectVoices',{ids:['report-m3']});
  await f.call('selectVoices',{ids:[]});
  audio.resolve('说完了');
  await f.wait('transcript');
  assert.equal(f.events.at(-1).text,'说完了');
  assert.equal(f.canceled,0);
  assert.equal(f.reads,0);
  assert.equal(f.calls.length,0);
  assert.equal(f.entry.aiContext,shared);
  assert.deepEqual(f.voices,['report-m4','report-m3']);
});

test('监听中先回复只撤回建议，已收到的语音照常转文字',async t=>{
  const f=fixture(t),audio=gate();
  f.transcribe=()=>audio.promise;
  await f.listen();
  const voice=f.add('','peer','voice');
  await f.wait('transcribing');
  f.add('我知道了','self');
  await f.wait('answered');
  audio.resolve('等会儿见');
  await f.wait('transcript');
  assert.equal(f.events.at(-1).id,voice.id);
  assert.equal(f.events.at(-1).text,'等会儿见');
  assert.equal(f.canceled,0);
  assert.equal(f.calls.length,0);
  assert.deepEqual(f.voices,[voice.id]);
});

test('收到语音和自己回复在同一批时也转写每条来信，跳过自己语音',async t=>{
  const f=fixture(t);
  await f.listen();
  const first=f.add('','peer','voice'),second=f.add('','peer','voice');
  f.add('','self','voice');
  await until(()=>f.events.filter(e=>e.kind==='transcript').length===2);
  assert.deepEqual(f.voices,[first.id,second.id]);
  assert.equal(f.calls.length,0);
  assert.ok(f.events.some(e=>e.kind==='answered'));
});

test('关闭军师后不回填迟到的语音',async t=>{
  const f=fixture(t),audio=gate();
  const voice=f.add('','peer','voice');
  f.transcribe=()=>audio.promise;
  await f.open();
  await f.call('visibleVoice',{id:'report-m3'});
  await f.call('stop');
  audio.resolve('迟到的文字');
  await delay(15);
  assert.equal(f.canceled,1);
  assert.equal(f.events.some(e=>e.kind==='transcript'),false);
  assert.equal(f.calls.length,0);
});

test('已出建议后的短时补发合并，间隔过久另起一批，明确停止联系立即撤下旧稿',async t=>{
  const f=fixture(t);
  await f.listen();
  f.add('周末一起去吗');
  await f.wait('ready');
  f.advance(5000);
  f.add('呀');
  await until(()=>f.calls.length===2 && f.last()==='ready');
  assert.equal(f.calls.at(-1).payload.followUpCount,1);
  assert.deepEqual(f.calls.at(-1).payload.messages.slice(-2).map(r=>r.text),['周末一起去吗','呀']);
  f.advance(600000);
  f.add('我已经出门了');
  await until(()=>f.calls.length===3 && f.last()==='ready');
  assert.equal(f.calls.at(-1).payload.newCount,1);
  f.add('别再联系我');
  await until(()=>f.calls.length===4);
  assert.equal(f.events.findLast(e=>e.kind==='pending').suppressDrafts,true);
});

test('上一条语音未能转写不会阻断后面的文字建议',async t=>{
  const f=fixture(t);
  f.transcribe=async()=>{throw new Error('missing audio');};
  await f.listen();
  f.add('','peer','voice');
  await f.wait('failed');
  f.add('补一句文字');
  await f.wait('ready');
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].payload.messages.at(-1).text,'补一句文字');
});

test('副本连续写入时继续检查，恢复后合并新消息，不把过期建议交给用户',async t=>{
  const f=fixture(t),old=gate();
  f.advise=()=>f.calls.length===1?old.promise:Promise.resolve({});
  await f.listen();
  f.add('今晚一起吃饭吧');
  await f.wait('thinking');
  f.busy=true;
  await f.wait('recordsBusy');
  old.resolve({approach:'过期的晚饭建议'});
  f.add('改明天吧');
  await delay(45);
  assert.ok(f.service.isLive());
  assert.equal(f.calls.length,1);
  assert.equal(f.events.some(e=>e.kind==='ready'),false);
  f.busy=false;
  await f.wait('ready');
  assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].payload.newCount,2);
  assert.deepEqual(f.events.filter(e=>e.kind==='recordsBusy').map(e=>e.busy),[true,false]);
});

test('只选图片、动画表情和通话也能生成建议，未知消息和包内原文不能混入',async t=>{
  const f=fixture(t);
  const time=new Date(start).toISOString();
  const rows=['image','voip','sticker','file'].map((type,i)=>({ref:'m'+(i+1),sender:i===0?'我':'对方',
    type:'message_event',message_type:type,timestamp:time,call_text:i===1?'[通话] 时长 03:21':'原始数据',content:'原始数据'}));
  f.entry.aiContext=rows.map(r=>JSON.stringify(r)).join('\n');
  f.entry.conversation.messageCount=4;
  await f.open(false);
  await assert.rejects(f.call('history',{...consent,ids:['report-m4']}));
  await f.call('history',{...consent,ids:['report-m1','report-m2','report-m3']});
  await f.wait('ready');
  const data=JSON.parse(advisorMessages(f.entry,{},f.calls[0].payload)[1].content);
  assert.deepEqual(data.selectedSelf.map(r=>[r.kind,r.text]),[['image','[图片]']]);
  assert.deepEqual(data.incoming.map(r=>[r.kind,r.text]),[['voip','[通话] 时长 03:21'],['sticker','[动画表情]']]);
  assert.doesNotMatch(JSON.stringify(data),/原始数据/);
});

test('军师保留报告和旧版导出的消息类型，不向建议传入原始数据',()=>{
  const entry={conversation:{messageCount:4},chatText:[
    '[2026-10-12 11:00:00] 对方: [动画表情]',
    '[2026-10-12 11:00:01] 我: [语音：晚点聊]',
    '[2026-10-12 11:00:02] 对方: [XUANWO_META v=1 type=image subtype=- metadata=YWJj] 私密标题',
    '[2026-10-12 11:00:03] 对方: [微笑]',
  ].join('\n')};
  const old=reportRows(entry);
  assert.deepEqual(old.map(r=>[r.kind,r.mediaType,r.text]),[
    ['other','sticker',''],['voice',undefined,'晚点聊'],['other','image',''],['text',undefined,'[微笑]']]);
  assert.doesNotMatch(JSON.stringify(old),/私密标题|XUANWO_META|YWJj/);
  const {buildAiContext}=require('./local_message_context');
  const aiContext=buildAiContext({messages:[
    {type:47,typeName:'emoji'}, {type:49,extra:{kind:'file'}},
    {type:34,extra:{transcriptionSource:'whisper-local',transcription:'晚点聊'}},
    {type:3,extra:{transcriptionSource:'whisper-local',transcription:'不能显示'}},
  ]},'',['assistant','assistant','user','user']);
  const rows=reportRows({aiContext});
  assert.deepEqual(rows.map(r=>[r.kind,r.mediaType,r.text]),[
    ['other','sticker',''],['other','file',''],['voice',undefined,'晚点聊'],['other','image','']]);
  assert.equal(combine(rows,[{kind:'other',side:'peer',mediaType:'unknown',at:0},...rows.slice(1)])[0].mediaType,'sticker');
});

test('引用格式不一致时复用唯一匹配的语音，同秒多条不串用',()=>{
  const voice={kind:'voice',side:'peer',at:start,text:''};
  const saved={...voice,text:'晚上聊',ref:'m2'};
  const live=[{kind:'text',side:'peer',at:start-1000,text:'引用回复'},voice];
  const archive=[{kind:'other',side:'peer',at:start-1000,mediaType:'quote_reply'},saved];
  const merged=combine(archive,live);
  assert.equal(merged[1].text,'晚上聊');
  assert.equal(merged[1].ref,undefined);
  assert.equal(combine(archive,[...live,voice])[1].text,'');
  assert.equal(combine([...archive,saved],live)[1].text,'');
  assert.equal(combine([...archive,saved],[voice])[0].text,'');
  assert.equal(combine(archive,[{...voice,side:'self'}])[0].text,'');
  assert.equal(combine(archive,[...live.slice(0,1),{...voice,text:'刚转写'}])[1].text,'刚转写');
});
