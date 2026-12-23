'use strict';

const {sessionCharts}=require('./session_stats');
const {normalize}=require('../renderer/charts');

// 有明确图形要求时优先用点选的图形，普通问答仅在用户问到具体指标时配图。
const kinds=[
  ['line',/折线图?|曲线图|趋势图/,/(发言|聊天|消息|联系|互动).{0,8}(趋势|变化|变少|变多|频率)|聊天量|消息量/],
  ['stacked',/堆[叠积]柱(?:状)?图?|堆[叠积]图|柱状图|柱形图/,/消息(类型|构成|组成)|文字.{0,6}语音.{0,6}(各|占|多少)/],
  ['donut',/圆?环[形状]图|饼[状形]?图|圆环图|环图/,/发言占比|消息占比|谁.{0,5}(说|发|聊)(消息|的消息|的话|得|的)?(更|最)?多|(消息|发言).{0,6}(比例|占比|谁多)/],
  ['radar',/雷达图?|蛛网图/,/(表达|沟通|说话|用词)(习惯|风格).{0,8}(不同|区别|对比|比较)|对比.{0,8}(表达|沟通|说话)(习惯|风格)/],
  ['bubble',/气泡(?:散点)?图|散点图/,/每日.{0,6}(发言量|消息数).{0,6}(关系|相关|对比)/],
  ['heatmap',/热力图?|热度图|热图|热度日历/,/哪[些几]?[天日].{0,8}(聊|消息|活跃)|星期几.{0,5}聊|聊天日历|周末.{0,6}聊得/],
  ['funnel',/漏斗图?/,/聊.{0,4}多少轮|聊天轮数|对话深度|聊了几个来回/],
  ['rings',/进度(?:环|条|仪表[盘]?|图)|仪表盘/,/聊天天数|聊了多少天|几天.{0,4}(都在聊|双方都有)/],
];
const numbers=text=>Array.from(text.matchAll(/-?\d+(?:\.\d+)?/g),m=>Number(m[0]));
const noChart=()=>({charts:[],prompt:''});

// 准备回复前先决定本轮可用的表达方式。普通对话不携带图形示例，避免模型模仿上一轮。
const {intent}=require('../renderer/chat_inserts');
const brief='\n本轮只用简洁文字，不画图、插卡片或加装饰图标。';
// 纯组件演示使用明确标注的示例，不需要把会话资料发给模型。有指定主题、引用时仍按提问生成。
function insertDemo(query) {
  const policy=intent(query);
  if (!policy.paired || !/演示|测试|示例|例子|demo/i.test(query)) return '';
  const rest=query.replace(/svg|html|demo|生成|展示|显示|测试|演示|示例|例子|试试|看看|一下|一个|两个|一份|一张|帮我|给我|来个|做个|请|用|做|的|我|和|与|加|各|都|想|下|个|吧|[\s\p{P}+]/giu,'');
  if (rest) return '';
  return '用一次周末邀约做演示，以下是示例对话。\n\n'+
    ':::svg SVG · 从提议到约好\n- 发出邀请 | 周末去湖边走走？\n- 确认时间 | 周六下午有空\n- 敲定地点 | 三点在东门见\n:::\n\n'+
    ':::html HTML · 见面安排\n- [time] 时间 | 周六下午三点\n- [check] 地点 | 湖边公园东门\n- [quote] 可以这样回 | 那就三点东门见，我带相机！\n:::';
}
function replyLayout(query,plan) {
  if (plan.prompt) return '\n本轮不额外插图、图标、导图或卡片。';
  const policy=intent(query);
  if (!policy.allow) return brief;
  const icons=!policy.icons ? '不加图标。' :
    '仅当有助辨认含义，html 行的小标题前可选加 [quote] 原话、[check] 确定、[ask] 未知、[time] 时间、[next] 行动之一，不加装饰图标。';
  if (policy.paired) {
    return '\n用户明确要求同时展示 SVG 和 HTML。直接给出两个独立的图块，应用会把它们渲染成真正的 SVG 图和 HTML 卡片。无需解释格式、询问选择或输出网页源码。'+
      '先用一句话引入，再按下面格式分别写一次。替换示例中的标题和内容，两个区块互为补充。每块 2 至 4 项，小标题最多八字，说明最多二十四字。'+
      '分析时根据实际材料，区分事实和推测。仅做测试时可自拟并标明示例。'+icons+
      '\n:::svg 过程标题\n- 第一步 | 简短说明\n- 第二步 | 简短说明\n:::\n\n:::html 要点标题\n- 重点 | 具体内容\n- 下一步 | 行动建议\n:::\n';
  }
  if (policy.requested && !/思维导图|流程图|循环图/.test(query)) {
    const route=policy.kind==='svg';
    const structure=route
      ? ':::svg 过程的短标题\n- 起初 | 发生了什么\n- 转折 | 哪件事改变了互动\n- 现在 | 目前到了哪一步\n:::'
      : ':::html '+policy.title+'\n- 可以确定 | 有聊天依据的事实\n- 还不能确定 | 仅凭聊天无法确认的部分\n- 下一步 | 最合适的一个行动\n:::';
    return '\n用户明确要求直观展示。应用会把以下区块直接渲染成图，直接给成品，不要介绍能力或追问展示方式。先用一句话回答，资料足够时务必紧接着写一个下列格式的区块，最后可加一句建议。'+
      '把示例的标题和每一行都改成针对当前提问的具体内容，写 2 至 4 行，说明尽量简短。保留开头标记、竖线、换行和结束标记。'+
      '不编造事实、不把猜测当结论，不写原始网页标签、代码围栏或重复的表格。资料不足时先询问，不要凑数。'+
      (route?'':icons)+'\n'+structure+'\n';
  }
  return '\n默认用简短文字。仅当用户要求或图形显著方便理解时，正文可插入至多一个区块。先说结论，不重复图中内容，推测与事实分开，不臆造动机、时间或分数。'+
    '请按含义选一种：:::svg 用于两至四步的简洁轨迹图，逐步展示事件或行动；:::html 用于两至四项的对照卡片，如事实和猜测、不同方案；更复杂时可用 :::cycle 循环、:::map 分支或 :::flow 流程，三至九个节点。'+
    '格式为单独一行标记加空格和短标题，随后每行写「- 小标题 | 一句说明」，最后单独一行 ::: 。小标题八字内，说明尽量二十四字内。'+icons+
    '由应用生成 SVG 和 HTML。不要输出原始标签、代码围栏、Mermaid 或单独的箭头。';
}

function planCharts(entry,query) {
  const policy=intent(query);
  if (!entry || policy.textOnly) return noChart();
  const explicit=kinds.filter(([,pattern])=>pattern.test(query)).sort((a,b)=>query.search(a[1])-query.search(b[1]));
  const generic=/图表|可视化|画[张个幅下]图|图形化/.test(query);
  const request=explicit.length?explicit:kinds.filter(([, ,pattern])=>pattern.test(query));
  if (!explicit.length && (policy.short || /svg|html|卡片|流程图|示意图|思维导图/i.test(query))) return noChart();
  if (!generic && !request.length) return noChart();
  const picked=/请用[^。\n]{1,12}分析「(.{1,60}?)」/.exec(query);
  const values=numbers(query);
  // 外部数字不能由聊天天数、消息条数替代。仅在本轮明确给出数字时允许自定义图表。
  if (!picked && (explicit.length || generic) && values.length>=2 &&
      /(?:\d\s*[%％元块分次人个条斤万千]|\d\s*[,，、/|:：]\s*\d|数据|开销|开支|花费|预算|支出|收入|费用|约会次数|打卡|完成度|评分)/.test(query)) {
    const type=explicit[0]?.[0];
    return {...noChart(),custom:{values,type},prompt:'\n用户在本轮提供了数字。数据足够时，在最终 XUANWO_META 对象内额外放一个 chart 字段，正文只解读。'+
      (type?'图形 type 用 '+type+'。':'type 可用 line、stacked、donut、radar、heatmap、funnel、rings 或 bubble。')+
      '结构为 {"type":"line","title":"短标题","unit":"单位","labels":["分类一","分类二"],"series":[{"name":"名称","values":[数值一,数值二]}]}，每组长度与 labels 相同。'+
      'bubble 只用 xLabel、yLabel 和 points:[{name,x,y,size}]，heatmap 每行一组，rings 只接受已给出的百分数，funnel 数值递减。'+
      '图中数值必须逐个来自这次用户发言，不能自行推算、举例或猜分数。资料不全时说明还需要什么，不输出 chart。'};
  }
  if (!picked && /开销|开支|花费|预算|支出|收入|恋爱进度|心动指数|甜蜜度|爱意指数|颜值评分/.test(query)) {
    return {...noChart(),prompt:'\n这份会话无法直接统计所问的指标，不要从消息量推断感情分数。请用户补充具体数值。'};
  }
  // 画关系经过、沟通分歧等非统计问题时，不用无关的默认消息量和占比图占位。
  if (!request.length && !/统计|数量|频率|活跃|数据|占比|趋势/.test(query) && (!/图表/.test(query) || /关系|感情|事实|经过|过程/.test(query))) return noChart();
  const available=sessionCharts(entry);
  const desired=request.length?request.map(([type])=>type):['line','donut'];
  const charts=desired.map(type=>available[type]).filter(Boolean).slice(0,picked?1:2);
  if (!charts.length) return {...noChart(),prompt:'\n本地记录不足以绘制所问的图。请说明缺少哪些数据，不能用聊天节选推算全部统计。'};
  return {charts,prompt:'\n本次回复会由应用在第一段后直接插入 chartData 对应的交互图表。第一段用一句话点出主要发现，再简短解释一两个有意义的对比。不要重复输出表格、绘图代码、图表占位符或思维导图。chartData 为本机会话统计，优先于旧报告。不要把消息量当成感情强弱，也不要把缺失日期当成已证实的沉默。'};
}

function replyCharts(plan,meta) {
  if (!plan.custom) return plan.charts;
  const chart=normalize(meta?.chart);
  if (!chart || (plan.custom.type && plan.custom.type!==chart.type)) return [];
  const values=chart.type==='bubble'?chart.points.flatMap(p=>[p.x,p.y,p.size]):
    chart.series.flatMap(s=>s.values).filter(v=>v!==null);
  const supplied=plan.custom.values.slice();
  for (const number of values) {
    const index=supplied.indexOf(number);
    if (index<0) return [];
    supplied.splice(index,1);
  }
  delete chart.ratios;
  delete chart.max;
  chart.subtitle='根据你提供的数据整理';
  return [chart];
}
module.exports={planCharts,replyCharts,replyLayout,insertDemo};
