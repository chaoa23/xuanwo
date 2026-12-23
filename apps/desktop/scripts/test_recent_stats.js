'use strict';

const assert=require('node:assert/strict');
const {test}=require('node:test');
const {recentStats,recentRows,globalTrends}=require('./recent_stats');
const {normalize}=require('../renderer/charts');

function sample(data) {
  return {account:{wxid:'self-123'},conversation:{username:'peer-456',messageCount:data.length},
    aiContext:data.map(([timestamp,sender,text='消息',media],i)=>JSON.stringify({
      ref:'m'+(i+1),timestamp,sender,...(media?
        {type:'message_event',message_type:media,transcription:text}:{type:'text',quoted_text:text}),
    })).join('\n')};
}
const now=+new Date(2026,11,21,12,0,0);
const total=chart=>chart.series.map(row=>row.values.reduce((sum,n)=>sum+(n||0),0));
const checkCharts=charts=>{
  for (const chart of Object.values(charts)) {
    assert.ok(normalize(chart),chart.title);
    assert.doesNotMatch(JSON.stringify(chart),/私人原话|self-123|peer-456/);
  }
};

test('今天以实际本机日期为准，截到当前毫秒，前一天截到同一钟点',()=>{
  const entry=sample([
    ['2026-12-19 21:05:00','我'],
    ['2026-12-20 00:00:00','peer-456'],
    ['2026-12-20 12:00:00','我'],
    ['2026-12-20 12:00:00.001','我'],
    ['2026-12-21 12:00:00.001','对方'],
    ['2026-12-21 00:00:00','self-123'],
    [new Date(now).toISOString(),'对方'],
  ]);
  const stats=recentStats(entry,'today',[],now);
  assert.equal(stats.start,+new Date(2026,11,21));
  assert.equal(stats.end,now);
  assert.equal(stats.current.total,2);
  assert.equal(stats.previous.total,2);
  assert.equal(stats.current.sharedDays,1);
  assert.equal(stats.coverage,'full');
  assert.match(stats.previousRange,/12\/20 .*12:00$/);
  assert.deepEqual(recentRows(entry,'today',[],now).map(x=>x.ref),['m6','m7']);
  checkCharts(stats.charts);
  const stale=recentStats(entry,'today',[],now+86400000);
  assert.equal(stale.current.total,0);
  assert.equal(stale.coverage,'none');
  assert.equal(stale.previous,null);
  assert.deepEqual(stale.charts,{});
});

test('3、7、30 天按本地自然日跨年，完整前期可为零，不足时不给对比',()=>{
  const end=+new Date(2027,0,2,10,30,45);
  for (const days of [3,7,30]) {
    const key=days+'d';
    const start=+new Date(2027,0,3-days);
    const priorStart=+new Date(2027,0,3-days*2);
    const entry=sample([[priorStart-1,'我'],[start-1,'对方'],[start,'我'],[end,'对方']]);
    const stats=recentStats(entry,key,[],end);
    assert.equal(stats.start,start);
    assert.equal(stats.current.total,2);
    assert.equal(stats.previous.total,0);
    assert.equal(stats.current.activeDays,2);
    assert.equal(stats.current.sharedDays,0);
    assert.equal(stats.current.peer.activeDays,1);
    assert.equal(stats.current.self.replyMinutes,0);
    assert.equal(stats.current.peer.replyMinutes,null);
    assert.equal(total(stats.charts.heatmap).reduce((s,v)=>s+v),2);
    assert.deepEqual(total(stats.charts.messages),[1,1]);
    checkCharts(stats.charts);
    const partial=recentStats(sample([[start+1000,'我'],[end,'我']]),key,[],end);
    assert.equal(partial.coverage,'partial');
    assert.equal(partial.previous,null);
    assert.equal(partial.previousRange,'');
    const incomplete=recentStats(sample([[priorStart+1000,'我'],[end,'对方']]),key,[],end);
    assert.equal(incomplete.coverage,'full');
    assert.equal(incomplete.previous,null);
  }
});

test('五分钟内回复只数双方换人发言，保留分母和零样本',()=>{
  const data=recentStats(sample([
    ['2026-12-21 09:00:00','我'],['2026-12-21 09:01:00','我'],['2026-12-21 09:06:00','对方'],
    ['2026-12-21 09:11:01','我'],['2026-12-21 09:12:00','对方']
  ]),'today',[],now);
  assert.deepEqual(data.current.withinFive,{self:0,peer:2});
  assert.equal(data.current.peer.replies,2);
  assert.equal(data.current.self.replies,1);
  assert.equal(recentStats(sample([]),'today',[],now).current.self.replies,0);
});

test('新增只取指定编号，补录、同秒和无新增都不冒充整段，保留跨边界回复',()=>{
  const entry=sample([
    ['2026-12-15 21:00:00','我'],
    ['2026-12-21 09:58:00','对方'],
    ['2026-12-21 10:00:00','我','旧消息'],
    ['2026-12-21 10:00:00','对方','转写内容','voice'],
    ['2026-12-21 10:01:00','我','旧消息'],
    ['2026-12-21 10:02:00','对方','私人原话'],
    ['2026-12-21 10:03:00','我','', 'image'],
  ]);
  const refs=['m6','m4','m6','m99'];
  const data=recentStats(entry,'update',refs,now);
  assert.equal(data.current.total,2);
  assert.equal(data.previous,null);
  assert.equal(data.current.peer.replyMinutes,0.5);
  assert.deepEqual(data.clues.map(x=>x.text),['转写内容','私人原话']);
  assert.equal(data.clues[0].kind,'voice');
  const tail=recentStats(entry,'update',new Set(['m6','m7']),now);
  assert.equal(tail.previous.total,1);
  assert.equal(tail.current.peer.replyMinutes,1);
  assert.equal(tail.current.self.replyMinutes,1);
  assert.equal(tail.clues.length,1);
  assert.equal(recentStats(entry,'update',['m6'],now).previous,null);
  assert.equal(recentStats(entry,'update',['m4','m5'],now).previous,null);
  assert.equal(recentStats(entry,'update',[],now).start,null);
  assert.deepEqual(recentRows(entry,'update',[],now),[]);
  checkCharts(data.charts);
});

test('连续同人发言只取最后一条，间隔 6 小时算发起，换人不超过 24 小时算回复',()=>{
  const entry=sample([
    ['2026-12-18 04:00:00','我'],
    ['2026-12-18 04:01:00','我'],
    ['2026-12-18 04:07:00','对方'],
    ['2026-12-18 04:05:00','对方'],
    ['2026-12-18 10:07:00','我'],
    ['2026-12-19 10:07:00','对方'],
    ['2026-12-20 10:07:01','我'],
    ['2026-12-21 10:01:00','我'],
    ['2026-12-21 10:02:00','对方'],
    ['2026-12-21 10:02:00','我'],
  ]);
  const data=recentStats(entry,'7d',[],now);
  assert.deepEqual(data.current.self,{messages:6,activeDays:3,starts:3,replyMinutes:180,replies:2});
  assert.deepEqual(data.current.peer,{messages:4,activeDays:3,starts:1,replyMinutes:4,replies:3});
  assert.equal(data.current.sharedDays,2);
  assert.deepEqual(total(data.charts.starts),[3,1]);
  assert.equal(data.charts.heatmap.series.at(-1).values[0],3);
  assert.equal(data.charts.heatmap.series.at(-1).values[1],null);
  const global=globalTrends(entry);
  assert.deepEqual(total(global.starts),[3,1]);
  assert.deepEqual(global.replies.series[0].values,[360,null,null,0]);
  assert.deepEqual(global.replies.series[1].values,[4,1440,null,1]);
  assert.equal(global.globalHeatmap.series[0].values[5],3);
  assert.equal(data.clues.length,4);
  checkCharts(global);
  checkCharts(data.charts);
});

test('未知发言人切断回复，撤回、系统和非法时间不计；时间戳秒数与毫秒一致',()=>{
  const entry=sample([
    [now/1000-60,'我'],
    [now-50000,'未知'],
    [now-40000,'对方'],
    [now-30000,'系统消息'],
    [now-20000,'我','','revoke'],
    ['2026-02-30 12:00:00','对方'],
    ['2026-12-21 25:01:00','我'],
    [String(now/1000),'我','😀'.repeat(150)],
  ]);
  const result=recentStats(entry,'today',[],now);
  assert.equal(result.current.total,3);
  assert.equal(result.current.peer.replyMinutes,null);
  assert.equal(result.current.self.replyMinutes,0.67);
  assert.equal(result.clues[0].at,now-60000);
  assert.equal(result.clues.at(-1).text,'😀'.repeat(120)+'…');
  assert.equal(globalTrends(entry).globalHeatmap,undefined);
  assert.equal(globalTrends(entry).starts,undefined);
  const rows=recentRows(entry,'today',[],now);
  rows[0].text='改动';
  assert.equal(recentRows(entry,'today',[],now)[0].text,'消息');
  entry.aiContext='bad data';
  assert.deepEqual(globalTrends(entry),{});
  assert.equal(recentStats(entry,'today',[],now).current.total,0);
  assert.throws(()=>recentStats(entry,'365d'),RangeError);
  assert.throws(()=>recentRows(entry,'today',[],'not-a-date'),RangeError);
});

test('长跨度分段有界，日历只显示最后六周，趋势保留全量',()=>{
  const rows=Array.from({length:800},(_,i)=>[+new Date(2026,11,21-i,10),i%2?'我':'对方']);
  const entry=sample(rows);
  const data=recentStats(entry,'update',rows.map((_,i)=>'m'+(i+1)),now);
  assert.ok(data.charts.messages.labels.length<=12);
  assert.equal(data.charts.heatmap.series.length,6);
  assert.deepEqual(total(data.charts.messages),[400,400]);
  checkCharts(data.charts);
  checkCharts(globalTrends(entry));
});

test('无结构的旧版导入仅在原文与消息数相符时读取，空记录不产生图表',()=>{
  const entry={conversation:{messageCount:2},
    chatText:'[2026-12-21 10:30:00] 我：在吗\n[2026-12-21 10:31:30] 对方：在'};
  assert.equal(recentStats(entry,'today',[],now).current.peer.replyMinutes,1.5);
  entry.conversation.messageCount++;
  assert.deepEqual(recentRows(entry,'today',[],now),[]);
  assert.deepEqual(globalTrends(sample([])),{});
  assert.deepEqual(recentStats(null,'7d',[],now).charts,{});
});
