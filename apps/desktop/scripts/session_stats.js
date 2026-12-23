'use strict';

// 图表只从当前版本的原始记录聚合。图表描述不包含原话、账号、路径、模型打分。
const {structuredRows,speakerFor}=require('./context_memory');
const {reportRows}=require('./advisor_history');
const display=require('../renderer/message_display');

const DAY=86400000;
const pad=n=>String(n).padStart(2,'0');
const percent=(x,n)=>Math.round(x*1000/n)/10;
const people=['你','对方','未知'];
const media=['文字','语音','图片','表情包','其他'];
const md=day=>{const d=new Date(day*DAY);return (d.getUTCMonth()+1)+'/'+d.getUTCDate();};
const ymd=day=>new Date(day*DAY).getUTCFullYear()+'/'+md(day);
const monday=day=>day-((new Date(day*DAY).getUTCDay()+6)%7);

// 普通导出使用记录中的本地钟点。带明确时区的 ISO 日期先转为本机时间。
function stamp(raw) {
  let d;
  if (typeof raw==='number' && Number.isFinite(raw) && raw>0) d=new Date(raw<1e12 ? raw*1000 : raw);
  else if (typeof raw==='string') {
    const m=/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/.exec(raw);
    if (!m) return null;
    const [,y,mo,day,h,min,sec=0]=m;
    const ms=Date.UTC(+y,mo-1,+day,+h,+min,+sec);
    const check=new Date(ms);
    if (check.getUTCFullYear()!==+y || check.getUTCMonth()!==mo-1 || check.getUTCDate()!==+day ||
        +h>23 || +min>59 || +sec>59) return null;
    if (!m[7]) return ms;
    d=new Date(raw);
  }
  if (!d || !Number.isFinite(+d) || d.getFullYear()<1000 || d.getFullYear()>9999) return null;
  return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate(),d.getHours(),d.getMinutes(),d.getSeconds());
}

function bins(first,last) {
  const span=last-first;
  const minutes=Math.floor(last/60000)-Math.floor(first/60000);
  if (!minutes) return null;
  const days=Math.floor(last/DAY)-Math.floor(first/DAY);
  const width=days>0 ? Math.ceil((days+1)/12)*DAY :
    [1,2,5,10,15,30,60,120].find(n=>(minutes+1)<=12*n)*60000;
  const start=Math.floor(first/(days?DAY:60000))*(days?DAY:60000);
  const index=at=>Math.floor((at-start)/width);
  const step=days ? (width===DAY?'每天':'每 '+width/DAY+' 天') :
    width>=3600000 ? (width===3600000?'每小时':'每 '+width/3600000+' 小时') :
    width===60000?'每分钟':'每 '+width/60000+' 分钟';
  const labels=Array.from({length:index(last)+1},(_,n)=>{
    const at=start+width*n;
    if (days) return span>360*DAY ? ymd(at/DAY) : md(at/DAY);
    const date=new Date(at);
    return pad(date.getUTCHours())+':'+pad(date.getUTCMinutes());
  });
  return {index,labels,step};
}

function series(labels,names) {
  return names.map(name=>({name,values:labels.map(()=>0)}));
}

function reportActivity(entry) {
  if (!entry?.conversation) return null;
  const hours=Array(24).fill(0),weekdays=Array(7).fill(0);
  const total=[0,0,0],style=[Array(5).fill(0),Array(5).fill(0)];
  const timed=[];
  const charts={};
  function record(side,at,kind,text) {
    if (kind==='system' || kind==='revoke') return;
    total[side]++;
    const group=kind==='text'?0:kind==='voice'?1:kind==='image'?2:kind==='sticker'?3:4;
    if (side<2) {
      const s=style[side];
      if (kind==='text') {
        const trimmed=text.trim();
        const n=trimmed.length>=40 ? 20 : Array.from(trimmed).length;
        if (n>0 && n<=6) s[0]++;
        if (n>=20) s[1]++;
        if (/[?？]/u.test(text)) s[2]++;
        if (/\p{Extended_Pictographic}/u.test(text)) s[3]++;
      } else if (kind==='sticker') s[3]++;
      if (kind==='voice' || kind==='image' || kind==='video') s[4]++;
    }
    if (at!==null) timed.push({at,side,group});
  }

  if (entry.aiContext) {
    for (const row of structuredRows(entry)) {
      if (row.sender==='系统消息' || row.sender==='系统' || ['system','revoke'].includes(row.message_type)) continue;
      const side=speakerFor(entry,row.sender);
      const kind=row.type==='text'?'text':display.kind(row.display_type || row.message_type);
      record(side==='我'?0:side==='对方'?1:2,stamp(row.timestamp),kind,row.quoted_text);
    }
  } else if (entry.chatText) {
    for (const row of reportRows(entry)) {
      record(row.side==='self'?0:row.side==='peer'?1:2,stamp(row.at),row.mediaType || row.kind,row.text);
    }
  }
  if (!total.some(Boolean)) return null;
  const n=total[2]?3:2;
  charts.donut={type:'donut',title:'消息占比',subtitle:'全部非系统消息',unit:'条',
    labels:people.slice(0,n),series:[{name:'消息',values:total.slice(0,n)}]};
  if (Math.min(...total.slice(0,2))>=3 && style.some(s=>s.some(Boolean))) {
    charts.radar={type:'radar',title:'表达习惯',subtitle:'占各自消息的比例 · 各项可重叠',unit:'%',
      labels:['≤6 字','≥20 字','带问号','带表情','图片影音'],
      series:style.map((s,i)=>({name:people[i],values:s.map(value=>percent(value,total[i]))}))};
  }

  const count=timed.length;
  if (!count) return {hours,weekdays,count,charts};
  timed.sort((a,b)=>a.at-b.at);
  const first=timed[0].at,last=timed.at(-1).at;
  const begin=Math.floor(first/DAY),end=Math.floor(last/DAY);
  const layout=bins(first,last);
  const sides=layout && series(layout.labels,people);
  const types=layout && series(layout.labels,media);
  const daily=new Map();
  for (const {at,side,group} of timed) {
    const date=new Date(at),day=Math.floor(at/DAY);
    hours[date.getUTCHours()]++;
    weekdays[(date.getUTCDay()+6)%7]++;
    if (!daily.has(day)) daily.set(day,{day,all:0,counts:[0,0],lastSide:null,turns:0});
    const stats=daily.get(day);
    stats.all++;
    if (side<2) {
      stats.counts[side]++;
      if (stats.lastSide!==side) stats.turns++;
      stats.lastSide=side;
    }
    if (layout) {
      const i=layout.index(at);
      sides[side].values[i]++;
      types[group].values[i]++;
    }
  }
  if (layout) {
    const {labels,step}=layout;
    const range=begin===end?ymd(begin):ymd(begin)+' – '+ymd(end);
    const subtitle=range+' · '+step;
    if (sides[0].values.some(Boolean) || sides[1].values.some(Boolean)) {
      charts.line={type:'line',title:'发言趋势',unit:'条',subtitle,labels,
        series:sides[2].values.some(Boolean)?sides:sides.slice(0,2)};
    }
    const shown=types.filter(s=>s.values.some(Boolean));
    charts.stacked={type:'stacked',title:'消息构成',unit:'条',subtitle,labels,series:shown};
  }

  if (end-begin>=6) {
    const start=Math.max(monday(begin),monday(end)-5*7);
    const weeks=[];
    for (let d=start;d<=end;d+=7) {
      const days=Array.from({length:7},(_,i)=>d+i);
      weeks.push({name:md(d),cellLabels:days.map(ymd),
        values:days.map(day=>day<begin || day>end ? null : daily.get(day)?.all || 0)});
    }
    charts.heatmap={type:'heatmap',title:'聊天热度日历',unit:'条',labels:Array.from('一二三四五六日'),
      subtitle:ymd(Math.max(begin,start))+' – '+ymd(end)+' · 每格一天',series:weeks};
  }

  const days=[...daily.values()].filter(d=>d.turns>0);
  if (days.length>=2 && days.some(d=>d.counts[0]) && days.some(d=>d.counts[1])) {
    const shared=days.filter(d=>d.turns>=2).length;
    const span=end-begin+1;
    const coverage=[days.filter(d=>d.counts[0]).length,days.filter(d=>d.counts[1]).length,shared];
    charts.rings={type:'rings',title:'聊天天数占比',subtitle:'从首条到末条记录，共 '+span+' 天',unit:'%',
      labels:['你发言','对方发言','双方发言'],ratios:coverage.map(v=>v+'/'+span),
      series:[{name:'天数占比',values:coverage.map(v=>percent(v,span))}]};
    if (shared) {
      charts.funnel={type:'funnel',title:'每天聊了多少轮',subtitle:'连续发言算一轮，仅统计已知发言人',unit:'天',
        labels:['有消息','双方发言','≥4 轮','≥10 轮'],
        series:[{name:'天数',values:[days.length,shared,...[4,10].map(limit=>days.filter(d=>d.turns>=limit).length)]}]};
    }
    const recent=days.slice(-60);
    if (new Set(recent.map(d=>d.counts.join(','))).size>=2) {
      charts.bubble={type:'bubble',title:'每天的发言量',subtitle:'最近 '+recent.length+' 个聊天日 · 大小代表双方消息总数',
        unit:'条',xLabel:'你',yLabel:'对方',points:recent.map(({day,counts:[x,y]})=>({name:ymd(day),x,y,size:x+y}))};
    }
  }
  return {hours,weekdays,count,charts};
}

const sessionCharts=entry=>reportActivity(entry)?.charts || {};
module.exports={sessionCharts,reportActivity};
