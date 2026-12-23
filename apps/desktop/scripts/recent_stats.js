'use strict';

const {structuredRows,speakerFor}=require('./context_memory');
const {reportRows}=require('./advisor_history');
const display=require('../renderer/message_display');

const HOUR=3600000, DAY=24*HOUR;
const labels={update:'本次新增',today:'今天','3d':'近 3 天','7d':'近 7 天','30d':'近 30 天'};
const names=['你','对方'];
const pad=x=>String(x).padStart(2,'0');
const dayNumber=d=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/DAY;
const clock=d=>pad(d.getHours())+':'+pad(d.getMinutes());
const md=d=>(d.getMonth()+1)+'/'+d.getDate();
const sides=['self','peer'];

function parseTime(value) {
  if (typeof value==='number' || typeof value==='string' && /^\d{10,13}$/.test(value)) {
    const n=Number(value);
    return n>0 && n<1e12 ? n*1000 : n;
  }
  if (typeof value!=='string') return NaN;
  const match=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d\d)(?::(\d\d)(?:\.(\d+))?)?(Z|[+-]\d\d:?\d\d)?$/.exec(value);
  if (!match) return NaN;
  const [,year,month,day,h,m,s=0,fraction='',zone]=match;
  const date=new Date(Date.UTC(+year,month-1,+day));
  if (+year<1000 || date.getUTCMonth()!==month-1 || date.getUTCDate()!==+day || +h>23 || +m>59 || +s>59) return NaN;
  return zone ? Date.parse(value) : +new Date(+year,month-1,+day,+h,+m,+s,+fraction.slice(0,3).padEnd(3,'0'));
}

// 保留来源中的稳定编号。同秒按原记录顺序处理，不把未知发言人两侧的两条话算作一次回复。
const cached=new WeakMap();
function timeline(entry) {
  if (!entry?.conversation) return [];
  const stamp=[entry.aiContext,entry.chatText,entry.account?.wxid,entry.account?.displayName,
    entry.conversation.username,entry.conversation.displayName,entry.conversation.messageCount];
  const saved=cached.get(entry);
  if (saved && stamp.every((v,i)=>v===saved.stamp[i])) return saved.rows;
  const timed=[];
  function add(row) {
    if (!row.at || !Number.isFinite(+new Date(row.at)) || row.at<0 || ['revoke','system'].includes(row.mediaType)) return;
    timed.push(row);
  }
  if (entry.aiContext) {
    for (const r of structuredRows(entry)) {
      if (['系统','系统消息'].includes(r.sender) || ['revoke','system'].includes(r.message_type)) continue;
      const who=speakerFor(entry,r.sender);
      const media=display.kind(r.display_type || r.message_type);
      const kind=r.type==='text'?'text':media==='voice'?'voice':'other';
      const text=kind==='text'?r.quoted_text.trim():kind==='voice' && display.kind(r.message_type)==='voice' ? display.voiceText(r.transcription):'';
      add({ref:r.ref,at:parseTime(r.timestamp),side:who==='我'?'self':who==='对方'?'peer':'unknown',kind,text,
        ...(kind==='other'?{mediaType:media}:{})});
    }
  } else {
    for (const {ref,at,side,kind,text,mediaType} of reportRows(entry)) add({ref,at,side,kind,text,mediaType});
  }
  timed.sort((a,b)=>a.at-b.at);
  const rows=[];
  let prev;
  for (const row of timed) {
    const dt=prev ? row.at-prev.at : null;
    if (row.side!=='unknown') {
      const date=new Date(row.at);
      rows.push({row,day:dayNumber(date),hour:date.getHours(),start:dt!==null && dt>=6*HOUR,
        reply:prev && prev.side!=='unknown' && prev.side!==row.side && dt<=DAY ? dt : null});
    }
    prev=row;
  }
  cached.set(entry,{stamp,rows});
  return rows;
}

function period(start,end,seconds=false) {
  if (start===null || end===null) return '';
  const a=new Date(start), b=new Date(end);
  const date=d=>(a.getFullYear()===b.getFullYear()?'':d.getFullYear()+'/')+md(d);
  const time=d=>clock(d)+(seconds?':'+pad(d.getSeconds()):'');
  const left=date(a)+' '+time(a);
  return start===end ? left : left+' – '+(dayNumber(a)===dayNumber(b)?'':date(b)+' ')+time(b);
}

function select(entry,key,newRefs,now) {
  if (key==='new') key='update';
  if (!Object.hasOwn(labels,key)) throw new RangeError('请选择有效的时间范围。');
  const until=+new Date(now);
  if (!Number.isFinite(until)) throw new RangeError('时间无效。');
  const rows=timeline(entry).filter(r=>r.row.at<=until);
  const update=key==='update';
  let start,end,priorStart,priorEnd,chosen;
  if (update) {
    const refs=new Set(Array.isArray(newRefs) || newRefs instanceof Set ? newRefs : []);
    chosen=rows.filter(r=>refs.has(r.row.ref));
    start=chosen[0]?.row.at ?? null;
    end=chosen.at(-1)?.row.at ?? null;
    // 历史补入、同秒的部分记录和单个时刻都没有完整的等长可比区间。
    if (start!==null && end>start && !rows.some(r=>r.row.at>=start && !refs.has(r.row.ref))) {
      priorEnd=start-1;
      priorStart=start-(end-start+1);
    }
  } else {
    const days=key==='today'?1:parseInt(key,10);
    const date=new Date(until);
    const midnight=offset=>+new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset);
    start=midnight(1-days);
    end=until;
    chosen=rows.filter(r=>r.row.at>=start);
    priorStart=midnight(1-days*2);
    date.setDate(date.getDate()-days);
    priorEnd=+date;
  }
  const earliest=rows[0]?.row.at;
  const coverage=!chosen.length?'none':earliest>start?'partial':'full';
  const comparable=coverage==='full' && priorStart!==undefined && earliest<=priorStart;
  const prior=comparable?rows.filter(r=>r.row.at>=priorStart && r.row.at<=priorEnd):null;
  return {key,chosen,prior,coverage,start,end,earliest,latest:rows.at(-1)?.row.at,
    range:period(start,end,update),previousRange:comparable?period(priorStart,priorEnd,update):''};
}

function median(ms) {
  if (!ms.length) return null;
  ms.sort((a,b)=>a-b);
  const mid=Math.floor(ms.length/2);
  const value=ms.length%2 ? ms[mid] : (ms[mid]+ms[mid-1])/2;
  return Math.round(value/600)/100;
}

function metrics(rows) {
  const days=new Map();
  const person=()=>({messages:0,activeDays:0,starts:0,replyMinutes:null,replies:0});
  const result={total:rows.length,activeDays:0,sharedDays:0,self:person(),peer:person(),withinFive:{self:0,peer:0}};
  const samples={self:[],peer:[]};
  for (const {row:{side},day,start,reply} of rows) {
    const p=result[side],seen=days.get(day) || 0,mask=side==='self'?1:2;
    p.messages++;
    if (!(seen & mask)) p.activeDays++;
    days.set(day,seen|mask);
    if (start) p.starts++;
    if (reply!==null) {
      samples[side].push(reply);
      if (reply<=300000) result.withinFive[side]++;
    }
  }
  for (const side of sides) {
    result[side].replies=samples[side].length;
    result[side].replyMinutes=median(samples[side]);
  }
  result.activeDays=days.size;
  result.sharedDays=[...days.values()].filter(v=>v===3).length;
  return result;
}

// 按本地自然日分桶。单日改用实际经过的小时或分钟，跨夏令时的统计仍按本地日期分组。
function buckets(start,end) {
  const a=new Date(start),b=new Date(end),d=dayNumber(b)-dayNumber(a);
  const scale=d ? DAY : end-start>=HOUR ? HOUR : 60000;
  const coordinate=at=>d?dayNumber(new Date(at)):Math.floor(at/scale);
  const first=coordinate(start),span=coordinate(end)-first+1;
  const width=Math.ceil(span/12),size=Math.ceil(span/width);
  const labels=Array.from({length:size},(_,i)=>{
    if (!d) return clock(new Date((first+i*width)*scale));
    const date=new Date(a.getFullYear(),a.getMonth(),a.getDate()+i*width);
    return (d>360 ? date.getFullYear()+'/' : '')+md(date);
  });
  const unit=d?'天':scale===HOUR?'小时':'分钟';
  return {labels,index:r=>Math.floor(((d?r.day:coordinate(r.row.at))-first)/width),step:'每 '+width+' '+unit};
}
function trends(rows,start,end) {
  if (!rows.length) return {};
  const {labels,index,step}=buckets(start,end);
  const groups=names.map(()=>labels.map(()=>({messages:0,starts:0,delays:[]})));
  for (const r of rows) {
    const group=groups[r.row.side==='self'?0:1][index(r)];
    group.messages++;
    if (r.start) group.starts++;
    if (r.reply!==null) group.delays.push(r.reply);
  }
  const series=read=>groups.map((list,i)=>({name:names[i],values:list.map(read)}));
  const charts={messages:{type:labels.length>1?'line':'stacked',title:'发言趋势',unit:'条',
    subtitle:step,labels,series:series(item=>item.messages)}};
  if (rows.some(r=>r.start)) charts.starts={type:'stacked',title:'谁先开口',unit:'次',
    subtitle:step+' · 间隔至少 6 小时后首条消息',labels,series:series(item=>item.starts)};
  if (rows.some(r=>r.reply!==null)) {
    const delays=series(item=>median(item.delays));
    delays.forEach((item,i)=>{item.cellLabels=groups[i].map(g=>item.name+' · '+g.delays.length+' 次回复');});
    charts.replies={type:'heatmap',title:'一般多久回',unit:'分钟',subtitle:step+' · 颜色越深，用时越长',labels,series:delays};
  }
  return charts;
}

function calendar(rows,start,end) {
  if (!rows.length) return;
  const first=dayNumber(new Date(start)),last=dayNumber(new Date(end));
  if (last===first) return;
  const monday=day=>day-(day+3)%7;
  // 仅「本次新增」可能长达数月。日历最多展示末尾六周，发言趋势仍覆盖全段。
  const begin=Math.max(monday(first),monday(last)-35);
  const daily=new Map();
  for (const {day} of rows) if (day>=begin) daily.set(day,(daily.get(day)||0)+1);
  if (!daily.size) return;
  const date=day=>new Date(day*DAY).toISOString().slice(0,10).replaceAll('-','/');
  const series=[];
  for (let day=begin;day<=last;day+=7) {
    const days=Array.from({length:7},(_,i)=>day+i);
    series.push({name:date(day).slice(5),cellLabels:days.map(date),
      values:days.map(d=>d<first || d>last ? null : daily.get(d)||0)});
  }
  return {type:'heatmap',title:'活跃日历',unit:'条',labels:Array.from('一二三四五六日'),
    subtitle:date(Math.max(first,begin))+' – '+date(last)+' · 每格一天',series};
}
function weekdayMap(rows) {
  if (!rows.length || rows[0].day===rows.at(-1).day) return;
  const series=Array.from('一二三四五六日',day=>({name:'周'+day,values:Array(12).fill(0)}));
  for (const r of rows) series[(r.day+3)%7].values[Math.floor(r.hour/2)]++;
  return {type:'heatmap',title:'常聊时段',unit:'条',subtitle:'按星期汇总 · 每格 2 小时',
    labels:Array.from({length:12},(_,i)=>pad(i*2)+'时'),series};
}
function globalTrends(entry) {
  const rows=timeline(entry);
  if (!rows.length) return {};
  const {starts,replies}=trends(rows,rows[0].row.at,rows.at(-1).row.at);
  const globalHeatmap=weekdayMap(rows);
  return {...(starts?{starts}:{}),...(replies?{replies}:{}),...(globalHeatmap?{globalHeatmap}:{})};
}

function recentRows(entry,key,newRefs=[],now=Date.now()) {
  return select(entry,key,newRefs,now).chosen.map(r=>({...r.row}));
}
function recentStats(entry,key,newRefs=[],now=Date.now()) {
  const {key:scope,chosen,prior,coverage,start,end,range,previousRange,earliest,latest}=select(entry,key,newRefs,now);
  const current=metrics(chosen),previous=prior?metrics(prior):null;
  const visibleStart=chosen.length ? Math.max(start,earliest) : null;
  const charts=chosen.length ? trends(chosen,visibleStart,end) : {};
  if (current.total) charts.share={type:'donut',title:'双方发言',unit:'条',labels:names,
    series:[{name:'消息',values:[current.self.messages,current.peer.messages]}]};
  const heatmap=calendar(chosen,visibleStart,end);
  if (heatmap) charts.heatmap=heatmap;
  const clues=[];
  for (let i=chosen.length-1;i>=0 && clues.length<4;i--) {
    const {row}=chosen[i];
    if (!row.text) continue;
    const chars=Array.from(row.text.slice(0,260));
    clues.unshift({...row,text:chars.length>120 ? chars.slice(0,120).join('')+'…' : row.text});
  }
  const notes=[];
  if (!current.total) {
    const day=latest && new Date(latest);
    const last=day ? '这份报告的最后一条可用消息在 '+day.getFullYear()+'/'+md(day)+'。' : '';
    notes.push(scope==='update' ? '只统计这次新增且时间、发言人明确的消息。可切换到其他时间范围。' :
      last+'换一个时间范围，或点击报告上方的「更新」获取新记录。');
  } else {
    notes.push(
      '仅计时间和发言人明确的非系统消息。间隔至少 6 小时后的第一条算主动发起，不计整份记录的开头。',
      '回复按换人发言计算，从前一人最后一条到回复首条，最长 24 小时。一般多久回取中位数。5 分钟内回复包含刚好 5 分钟的情况。两项均按回复时间归入区间。'
    );
    if (scope==='update') notes.push('只统计本次更新新增的消息，补入历史或只有一个时间点时不做同期比较。');
    else notes.push('按本机日期截至当前时刻，与此前相同天数的同一时刻比较。只统计此报告已保存的消息。');
    if (coverage==='partial') notes.push('记录起点晚于所选区间，仅统计已有部分。');
    else if (!previous && scope!=='update') notes.push('前期记录覆盖不足，未作比较。');
  }
  return {key:scope,label:labels[scope],start,end,range,previousRange,coverage,current,previous,charts,clues,notes};
}
module.exports={globalTrends,recentStats,recentRows};
