'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {planCharts,replyCharts,replyLayout,insertDemo}=require('./chat_visuals');
const {normalize}=require('../renderer/charts');

const messages=[];
for(let day=1;day<=15;day++){
  for(let i=0;i<day;i++) messages.push({ref:'m'+(messages.length+1),sender:i%2?'对方':'我',type:'text',
    timestamp:'2026-10-'+String(day).padStart(2,'0')+' 18:'+String(i).padStart(2,'0')+':00',quoted_text:'测试隐私？'});
}
const entry={conversation:{username:'test-user',messageCount:messages.length},account:{wxid:'test-self'},
  aiContext:messages.map(m=>JSON.stringify(m)).join('\n')};
test('图表提问八种图形一一匹配，使用统计结果且不携带用户原话',()=>{
  for (const [type,kind] of Object.entries({line:'折线图',stacked:'堆叠柱状图',donut:'环形图',radar:'雷达图',
      bubble:'气泡散点图',heatmap:'热力图',funnel:'漏斗图',rings:'进度环'})) {
    const plan=planCharts(entry,'请用'+kind+'分析「统计图」。');
    assert.equal(plan.charts.length,1,kind);
    const result=replyCharts(plan,{chart:{type:'xxx'}});
    assert.equal(normalize(result[0]).type,type);
    assert.doesNotMatch(JSON.stringify(result),/测试隐私|test-self|test-user/);
  }
});
test('自然提问用对应数据，无数据或普通安慰不强行画图',()=>{
  for (const question of ['看看今天怎么回复','不要配图，聊聊天','用折线图看我们的心动指数','请用饼图分析约会花费'])
    assert.equal(planCharts(entry,question).charts.length,0);
  assert.equal(planCharts(entry,'我们谁发的消息更多？').charts[0].type,'donut');
  assert.equal(planCharts(entry,'我们平时星期几聊得多？').charts[0].type,'heatmap');
  assert.deepEqual(planCharts(entry,'想看聊天趋势和消息占比').charts.map(x=>x.type),['line','donut']);
  assert.equal(planCharts({conversation:{}},'用雷达图分析').charts.length,0);
});
test('根据当前问题提供图卡，日常回复和已有统计图不附带图卡协议',()=>{
  const layout=q=>replyLayout(q,planCharts(entry,q));
  for(const q of ['她说我们最近聊天变少了怎么回','晚安','只要文字分析我们的关系','最近好累，安慰我','别画图，比较下我们的表达习惯']) {
    assert.deepEqual(planCharts(entry,q).charts,[]);
    assert.doesNotMatch(layout(q),/:::|\[check\]/);
  }
  for(const q of ['可视化梳理我们的误会','帮我画张图复盘一下','用 SVG 梳理 12 号到 16 号的进展','用HTML卡片对照两种方案','我该怎么区分事实和猜测']) {
    assert.deepEqual(planCharts(entry,q).charts,[]);
    assert.match(layout(q),/:::(svg|html)/);
  }
  const original='没事了，我只是想让你梳理下我和他的关系，你可以用直观点的方式告诉我吗';
  assert.match(layout(original),/明确要求直观展示[\s\S]*:::html 你们的关系\n- 可以确定/);
  assert.match(layout('直观展示这段关系的变化过程'),/:::svg 过程的短标题/);
  assert.doesNotMatch(layout('只要文字，直观点'),/:::/);
  assert.doesNotMatch(layout('我想看聊天趋势和消息占比'),/:::/);
  assert.doesNotMatch(layout('用卡片对比，不要图标'),/\[check\]/);
});

test('同时要 SVG 和 HTML 时分别给出两个图块，无主题的纯演示在本机完成',()=>{
  const query='生成一个svg和html的演示，我测试一下';
  for(const text of [insertDemo(query),replyLayout('用 HTML 和 SVG 展示我们关系的转折',planCharts(entry,query))]) {
    assert.match(text,/:::svg [^\n]+\n-[\s\S]*\n:::\n\n:::html [^\n]+\n-[\s\S]*\n:::/);
  }
  for(const text of ['帮我用SVG和HTML演示我们的关系','HTML 或 SVG 演示','SVG 和 HTML 有什么区别','不要 SVG 和 HTML，只要文字']) {
    assert.equal(insertDemo(text),'');
  }
  assert.match(replyLayout('用SVG给我画一个对照',planCharts(entry,'用SVG给我画一个对照')),/:::svg/);
});

test('自定义数据与会话统计分开，拒绝杜撰数值、错图形、重复挪用或非法字段',()=>{
  const plan=planCharts(entry,'约会花费，吃饭80元，车费20元，画饼图');
  const chart={title:'约会开销',type:'donut',unit:'元',labels:['吃饭','车费'],series:[{name:'金额',values:[80,20]}],html:'外部内容'};
  assert.equal(plan.charts.length,0);
  assert.deepEqual(replyCharts(plan,{chart})[0].series,chart.series);
  assert.equal(replyCharts(plan,{chart})[0].html,undefined);
  for(const values of [[20,20],[80,60],[20],[-1,80]]) {
    assert.deepEqual(replyCharts(plan,{chart:{...chart,series:[{values}]}}),[]);
  }
  assert.deepEqual(replyCharts(plan,{chart:{...chart,type:'funnel'}}),[]);
  assert.deepEqual(replyCharts(plan,{}),[]);
});
