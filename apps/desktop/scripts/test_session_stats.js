'use strict';

const assert=require('node:assert/strict');
const {test}=require('node:test');
const {reportActivity,sessionCharts}=require('./session_stats');

function sample(rows) {
  return {account:{wxid:'self-123'},conversation:{username:'peer-456',messageCount:rows.length},
    aiContext:rows.map(([timestamp,sender,text,media],i)=>JSON.stringify({
      ref:'m'+(i+1),timestamp,sender,...(media?{type:'message_event',message_type:media}:{type:'text',quoted_text:text}),
    })).join('\n')};
}
const sum=items=>items.reduce((n,x)=>n+x,0);
const totals=spec=>spec.series.map(s=>sum(s.values));

test('八种图表复用一份时间、发言人和类型统计，系统和撤回不计，输出不含原话和账号',()=>{
  const rows=[
    ['2026-10-05 12:00:05','peer-456','好的'],
    ['2026-10-05 12:00:01','self-123','私人消息只留本地？'],
    ['2026-10-05 12:00:03','peer-456','', 'voice'],
    ['2026-10-05 12:00:04','self-123','', 'image'],
    ['2026-10-07 07:15:00','对方','收到😊'],
    ['2026-10-13 15:30:00','我','', 'sticker'],
    ['2026-10-14 10:00:00','系统消息','系统提醒'],
    ['2026-10-15 10:00:00','我','','revoke'],
    ['2026-10-06 07:00:00','未知','消息'],
  ];
  const {hours,weekdays,count,charts:c}=reportActivity(sample(rows));
  assert.equal(count,7);
  assert.equal(hours[12],4);
  assert.equal(weekdays[0],4);
  assert.equal(weekdays[1],2);
  assert.equal(Object.keys(c).length,8);
  assert.deepEqual(totals(c.line),[3,3,1]);
  assert.deepEqual(totals(c.stacked),[4,1,1,1]);
  assert.deepEqual(c.donut.series[0].values,[3,3,1]);
  assert.deepEqual(c.radar.series[0].values,[0,0,33.3,33.3,33.3]);
  assert.deepEqual(c.radar.series[1].values,[66.7,0,0,33.3,33.3]);
  assert.deepEqual(c.funnel.series[0].values,[3,1,1,0]);
  assert.deepEqual(c.rings.ratios,['2/9','2/9','1/9']);
  assert.deepEqual(c.bubble.points[0],{name:'2026/10/5',x:2,y:2,size:4});
  assert.deepEqual(c.heatmap.series[0].values,[4,1,1,0,0,0,0]);
  assert.deepEqual(c.heatmap.series[1].values,[0,1,null,null,null,null,null]);
  assert.doesNotMatch(JSON.stringify(c),/私人消息|self-123|peer-456/);
});

test('不足一天时按分钟聚合，单点不连线。无效日期只计总量，不制造趋势或热力',()=>{
  const base=[['2026-10-05 12:00:00','我','在吗'],['2026-10-05 12:02:59','对方','在']];
  const c=sessionCharts(sample(base));
  assert.deepEqual(c.line.labels,['12:00','12:01','12:02']);
  assert.deepEqual(c.line.series[1].values,[0,0,1]);
  assert.equal(c.heatmap,undefined);
  assert.equal(c.funnel,undefined);
  assert.equal(sessionCharts(sample([base[0]])).line,undefined);
  const untimed=reportActivity(sample([['2026-02-30 11:22:33','我','你好'],['2026-01-01 27:00:00','对方','你好']]));
  assert.equal(untimed.count,0);
  assert.equal(untimed.charts.line,undefined);
  assert.equal(sum(untimed.charts.donut.series[0].values),2);
  assert.equal(reportActivity(sample([])),null);
  assert.deepEqual(sessionCharts({aiContext:'bad',conversation:{messageCount:99},chatText:'旧记录'}),{});
});

test('跨年长记录图表有界，保留日历缺口，分段总量不丢，补录同秒保持顺序',()=>{
  const rows=[];
  for (let i=0;i<180;i++) {
    const date=new Date(Date.UTC(2024,0,1+i*5)).toISOString().slice(0,10);
    const clock=date+' 18:05:00';
    rows.push([clock,'我','你好']);
    if (i%2) rows.push([clock,'对方','你好']);
    if (i===179) for(let j=0;j<8;j++) rows.push([clock,j%2?'对方':'我','你好']);
  }
  const c=sessionCharts(sample(rows));
  assert.ok(c.line.labels.length<=12);
  assert.equal(sum(totals(c.line)),rows.length);
  assert.equal(sum(totals(c.stacked)),rows.length);
  assert.equal(c.heatmap.series.length,6);
  assert.equal(c.bubble.points.length,60);
  assert.equal(c.bubble.points.at(-1).size,10);
  assert.deepEqual(c.funnel.series[0].values,[180,90,1,1]);
});

test('单行旧记录可核对时绘制，多行条数不符不猜测发言人',()=>{
  const entry={conversation:{messageCount:2},chatText:'[2026-12-31 23:59:00] 我: 晚安\n[2027-01-01 00:02:00] 对方: 好梦'};
  assert.deepEqual(totals(sessionCharts(entry).line),[1,1]);
  entry.conversation.messageCount=3;
  assert.deepEqual(sessionCharts(entry),{});
});
