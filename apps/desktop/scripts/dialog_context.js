'use strict';

const {recallTurns, structuredRows, speakerFor} = require('./context_memory');
const {analysisExcerpt} = require('./advisor_prompt');

// 服务商的分词方式不同，直接计算发给接口的 JSON 字节数（包括转义和角色开销）。
const DEFAULT_BUDGET = 32 * 1024;
const bytes = value => Buffer.byteLength(JSON.stringify(value));
const quotedBytes = value => bytes(JSON.stringify(value));
const user = content => ({role:'user',content});
const list = value => Array.isArray(value) ? value : [];

function shorten(text,limit) {
  if (typeof text!=='string' || !text) return '';
  if (quotedBytes(text)<=limit) return text;
  if (limit<20) return '';
  // 只截原文，始终在外层重新序列化 JSON。保留长消息结尾的条件和提问。
  let n=Math.min(text.length-1,limit);
  while (n>1) {
    const excerpt=(text.slice(0,Math.floor(n/2))+'…'+text.slice(-Math.ceil(n/2))).toWellFormed();
    const size=quotedBytes(excerpt);
    if (size<=limit) return excerpt;
    n=Math.min(n-1,Math.floor(n*limit/size));
  }
  return '';
}

// 引文和当时的提问要保持分离。历史过长时只缩短字段，不能直接截断整个 JSON。
function historyQuestion(question,limit=Infinity) {
  const {content,selectedQuotes}=question;
  if (!selectedQuotes?.length) return limit===Infinity ? content : shorten(content,limit);
  const full=JSON.stringify({message:content,selectedQuotes});
  if (limit===Infinity || bytes(full)<=limit) return full;
  const compact={message:shorten(content,Math.floor(limit*0.45)),selectedQuotes:[],excerpt:true};
  const space=limit-quotedBytes(compact);
  for (const item of selectedQuotes) {
    const cap=Math.max(85,Math.floor(space/selectedQuotes.length)-quotedBytes({...item,text:''}));
    compact.selectedQuotes.push({...item,text:shorten(item.text,cap)});
    if (quotedBytes(compact)>limit) {
      compact.selectedQuotes.pop();
      break;
    }
  }
  return compact.selectedQuotes.length ? JSON.stringify(compact) : shorten(content,limit);
}

function recentPairs(entry,limit) {
  const rows=entry.messages;
  const recent=[];
  let start=rows.length;
  const max=entry.kind==='simulation'?32:24;
  while (start>=2 && recent.length<max && limit>=120) {
    const question=rows[start-2], reply=rows[start-1];
    if (question.role!=='user' || reply.role!=='assistant') break;
    const pair=[user(historyQuestion(question)), {role:'assistant',content:reply.content}];
    if (bytes(pair)>limit) {
      if (recent.length) break;
      // 上一轮本身就超长时仍保留双方的头尾，避免“那第二条呢”完全失去指代。
      pair[0].content=historyQuestion(question,Math.floor((limit-72)/2));
      pair[1].content=shorten(reply.content,limit-72-bytes(pair[0].content));
      if (!pair[0].content || !pair[1].content || bytes(pair)>limit) break;
    }
    recent.unshift(...pair);
    start-=2;
    limit-=bytes(pair);
  }
  return {recent,start};
}

// 只有超出分给报告的空间才提炼要点。回声只处理上游已筛过的少量事实和边界。
function reportFor(report,simulation,query,limit) {
  if (!report || limit<90) return;
  if (quotedBytes(report)<=limit) return report;
  const view=simulation?report:analysisExcerpt(report,
    list(report.timeline).filter(item=>['boundary','ending'].includes(item?.event_type)).slice(-4));
  const result={};
  const add=(key,value)=>{
    if (value && (!Array.isArray(value) || value.length) && quotedBytes({...result,[key]:value})<=limit) result[key]=value;
  };
  const latest=list(view.boundaries).slice(-4);
  const boundaries=latest.map(item=>shorten(item?.description || item?.title || item?.text,
    Math.min(540,Math.floor(limit*0.43/latest.length))));
  for (const text of boundaries.reverse()) {
    if (text) add('boundaries',[text,...(result.boundaries || [])]);
  }
  add('relationship_status',shorten(view.status || view.relationship_status,Math.min(360,Math.floor(limit/5))));
  add('summary',shorten(view.overview || view.summary || report.summary,Math.min(1500,Math.floor(limit*0.34))));
  if (!simulation) {
    const topics=[
      [/主动|投入|比例|谁多|统计|次数|数据/,'message_stats',report.conversation?.message_stats],
      [/怎么办|建议|下一步|回复|怎么回/,'actions',report.actions],
      [/兴趣|爱好|性格|画像|合拍/,'portrait',view.portrait],
      [/沟通|语气|说话|风格/,'selfStyle',view.selfStyle],
      [/沟通|语气|说话|风格/,'peerStyle',view.peerStyle],
    ];
    for (const [pattern,key,value] of topics) if (pattern.test(query)) add(key,value);
  }
  for (const key of ['facts','cautions','changes','patterns','selfStyle','peerStyle','portrait']) add(key,view[key]);
  return result;
}

function wechatFor(memory,limit) {
  if (!memory || limit<220) return;
  if (quotedBytes(memory)<=limit) return memory;
  const result={localTime:memory.localTime,recent:[]};
  function prepend(key,row,cap) {
    if (!row) return false;
    const list=result[key] || [];
    const item={...row,text:shorten(row.text,cap)};
    if (!item.text || quotedBytes({...result,[key]:[item,...list]})>limit) return false;
    result[key]=[item,...list];
    return true;
  }
  const cap=Math.min(660, Math.floor(limit/4));
  const recent=memory.recent.slice().reverse();
  if (!prepend('recent',recent[0],cap)) return;
  prepend('lastPeerActivities',memory.lastPeerActivities.at(-1),cap);
  for (const row of recent.slice(1,4)) if (!prepend('recent',row,cap)) break;
  if (memory.peerStyle) {
    const style={...memory.peerStyle,examples:memory.peerStyle.examples.slice(-4)};
    if (quotedBytes({...result,peerStyle:style})<=limit) result.peerStyle=style;
  }
  for (const row of memory.related.slice(-2).reverse()) prepend('related',row,cap);
  for (const row of recent.slice(result.recent.length)) if (!prepend('recent',row,cap)) break;
  return result;
}

function dialogMessages(entry,query,system,context,budget=DEFAULT_BUDGET) {
  const {wechat,quotedAnalysis,conversationSummary,voiceStats,...fixed}=context;
  const simulation=entry.kind==='simulation';
  // 当轮引用与问题必须在同一个末尾 user 消息。即使用户明确想回顾旧话，也不能让旧回答夹在两者之间。
  const wrap=(data,history=[])=>fixed.selectedQuotes
    ? [system,...history,user(JSON.stringify({...data,message:query}))]
    : [system,user(JSON.stringify(data)),...history,user(query)];
  if (voiceStats && bytes(wrap({...fixed,voiceStats}))<=budget) fixed.voiceStats=voiceStats;
  // 先给本轮全文、系统指令和模拟目标留位置，不能为了压缩改掉用户刚发的消息。
  const available=Math.max(0,budget-bytes(wrap(fixed)));
  const {recent,start}=recentPairs(entry,Math.min(12*1024,Math.floor(available*0.46)));
  const remaining=()=>budget-bytes(wrap(fixed,recent));
  const add=(key,value)=>{
    if (value && bytes(wrap({...fixed,[key]:value},recent))<=budget) fixed[key]=value;
  };
  if (!simulation) add('conversationSummary',shorten(conversationSummary,Math.min(2400,Math.floor(remaining()*0.16))));
  const key=simulation?'practice':'earlierUserMessages';
  const quota=Math.min(3600,Math.floor(remaining()*(wechat || quotedAnalysis?0.24:0.95)));
  const notes=recallTurns(entry,query,start,quota-2);
  if (notes.length) add(key,notes);
  const reportLimit=Math.floor(remaining()*(wechat?(simulation?0.28:0.47):0.98));
  add('quotedAnalysis',reportFor(quotedAnalysis,simulation,query,reportLimit));
  add('wechat',wechatFor(wechat,remaining()-18));
  return wrap(fixed,recent);
}

// 创建回声只需要学习对方的表达习惯。长记录按时间抽样，最近的说话方式占一半。
function styleMessages(system,entry,budget=DEFAULT_BUDGET) {
  const wrap=quotedConversation=>[system,user(JSON.stringify({
    myName:entry.account?.displayName,otherName:entry.conversation?.displayName,quotedConversation,
  }))];
  const raw=entry.aiContext || entry.chatText;
  if (raw.length<budget && bytes(wrap(raw))<=budget) return wrap(raw);
  let remaining=budget-bytes(wrap(''));
  const rows=structuredRows(entry);
  const samples=rows.length ? rows.filter(row=>row.type==='text' && speakerFor(entry,row.sender)==='对方')
    .map(row=>row.quoted_text) : raw.split(/\r?\n/).flatMap(line=>{
      const match=/^\[[^\]]+\]\s*([^:：]+)[:：]\s*(.*)$/.exec(line);
      return match && speakerFor(entry,match[1])==='对方'?[match[2]]:[];
    });
  const selected=[];
  const midpoint=remaining/2;
  const take=i=>{
    const text=shorten(samples[i],Math.min(540,remaining-60));
    if (!text.trim()) return;
    const row={sender:'对方',type:'text',quoted_text:text};
    const size=quotedBytes(row)+1;
    if (size>remaining) return;
    selected.push({i,row});
    remaining-=size;
  };
  let cursor=samples.length;
  while (cursor && remaining>midpoint && remaining>90) take(--cursor);
  const stride=Math.max(1,Math.floor(cursor/80));
  for (let i=0;i<cursor && remaining>90;i+=stride) take(i);
  // 没有可以核对的对方发言时使用空风格，避免让模型凭空猜测。
  return selected.length ? wrap(selected.sort((a,b)=>a.i-b.i).map(item=>item.row)) : null;
}

module.exports={DEFAULT_BUDGET,bytes,dialogMessages,styleMessages};
