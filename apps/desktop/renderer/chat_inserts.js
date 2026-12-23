'use strict';

// 模型只提供标题、短句及可选的语义标识。标签、图标、几何和颜色全部来自应用。
const ChatInserts=(()=>{
  const plain=/(?:不要|不用|不需要|别|无需|不想要|禁止).{0,6}(?:画|图(?!标)|卡片|可视化|svg|html)|(?:只|纯)(?:用|要|给|看|需)?(?:纯)?文字|纯文本/i;
  const concise=/怎么回|如何回|帮我回|帮我写|替我回|回什么|回一句|高情商回复|直接给|一句话|简短|安慰我|陪我聊|听我说|晚安|早安|润色|打个招呼/;
  const diagram=/svg|html|示意图|流程图|关系图|思维导图|时间线|路线图|步骤图|卡片|画.{0,3}图|图解|可视化|图形化|直观|图示|一目了然|图文|一眼(?:就能)?看懂|画出来|可视地/i;
  const narrative=/步骤|经过|过程|转折|阶段|脉络|顺序|来龙去脉|演变|复盘|循环|反复|原因|差异|区别|对照|对比|比较|利弊|优缺点|方案|梳理|区分|拆解|分清|事实|误会|矛盾|分歧|关系|感情|怎么看|代表什么|意味着|态度|好感|可能性|为什么|怎么理解|哪些可能|一方面|有哪些选择|分析.{0,10}(?:关系|互动|模式)/;
  function intent(query='') {
    const withoutIcons=query.replace(/(?:不要|不用|别|不|无|去掉|取消)(?:加|带|用|放)?图标/g,'');
    const textOnly=plain.test(withoutIcons);
    const requested=!textOnly && diagram.test(query);
    const short=!requested && concise.test(query);
    const allow=!textOnly && !short && (requested || narrative.test(query));
    const paired=requested && /svg/i.test(query) && /html/i.test(query) && !/(?:svg|html)\s*(?:或(?:者)?|还是|二选一)\s*(?:svg|html)|任选|选一种/i.test(query);
    const kind=/svg/i.test(query) && !/html/i.test(query)?'svg':/html|卡片|对照/i.test(query)?'html':/时间线|先后|轨迹|演变|过程|经过|步骤|顺序|阶段|怎么认识/i.test(query)?'svg':'html';
    const title=kind==='svg'?'事情的经过':/关系|感情/.test(query)?'你们的关系':'要点对照';
    return {textOnly,short,allow,requested,paired,kind,title,icons:withoutIcons===query};
  }
  function iconFor(label) {
    if(/未知|不确定|不能|未必|可能|猜测|推测|疑问|待确认|看不出|不清楚|不明确|局限|不宜|边界|注意/.test(label)) return 'ask';
    if(/建议|下一步|怎么做|接下来|行动|尝试/.test(label)) return 'next';
    if(/原话|说过|表达|对话|沟通|互动/.test(label)) return 'quote';
    if(/之前|最近|起初|过去|时间|变化|转折/.test(label)) return 'time';
    if(/事实|确定|明确|确认|证据|已知|看得出|看得到/.test(label)) return 'check';
    return '';
  }
  const icons={
    quote:'M5 5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 3v-3a2 2 0 0 1-1-2V7a2 2 0 0 1 2-2M7 10h10M7 14h6',
    check:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M8 12l3 3 5-6',
    ask:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9 9a3 3 0 1 1 4 3c-.8.4-1 1-1 2M12 17h.01',
    time:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l4 2',
    next:'M4 12h16m-6-6 6 6-6 6',
  };
  function part(tag,cls,text='') {
    const el=document.createElement(tag);
    el.className=cls;
    el.textContent=text;
    return el;
  }
  function shape(tag,attrs) {
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
    return node;
  }
  const waits=new WeakMap();
  function placeholder(kind,message,index) {
    const el=part('div','chat-insert insert-wait '+(kind==='html'?'is-card':'is-path'));
    el.setAttribute('role','status');
    el.setAttribute('aria-label',kind==='html'?'正在整理卡片':'正在绘制图示');
    // 一个流式气泡会多次重新排版，高光按同一个时间基准播放。
    el.style.animationDelay=-(performance.now()%1600)+'ms';
    el.append(part('i','wait-heading'));
    const rows=part('div','wait-body');
    for(let i=0;i<3;i++) {
      const row=part('div','wait-item');
      row.append(part('i','wait-dot'),part('i','wait-label'),part('i','wait-line'));
      rows.append(row);
    }
    el.append(rows);
    // 很快完成的图块直接呈现，连续重绘沿用首次进入的时间。
    if (typeof window!=='undefined' && message) {
      const old=waits.get(message);
      const start=old?.index===index?old.start:performance.now();
      if (old) clearTimeout(old.timer);
      const delay=150-(performance.now()-start);
      if (delay>0) {
        el.hidden=true;
        const timer=setTimeout(()=>{if(el.isConnected) el.hidden=false;},delay);
        waits.set(message,{index,start,timer});
      }
    }
    return el;
  }
  function card(items) {
    const list=part('dl','insert-pairs');
    for(const {label,detail,icon} of items) {
      const group=part('div','insert-pair');
      const term=part('dt','');
      if (Object.hasOwn(icons,icon)) {
        const svg=shape('svg',{viewBox:'0 0 24 24','aria-hidden':'true',fill:'none',stroke:'currentColor',
          'stroke-width':1.8,'stroke-linejoin':'round','stroke-linecap':'round'});
        svg.append(shape('path',{d:icons[icon]}));
        term.append(svg);
      }
      term.append(part('span','',label));
      group.append(term,part('dd','',detail));
      list.append(group);
    }
    return list;
  }
  function route(items) {
    const line=part('ol','insert-route');
    line.style.gridTemplateColumns='repeat('+items.length+',minmax(0,1fr))';
    items.forEach(({label,detail},i)=>{
      const step=part('li','insert-stop');
      const mark=part('div','insert-mark');
      if(i<items.length-1) {
        const svg=shape('svg',{viewBox:'0 0 140 24','aria-hidden':'true',preserveAspectRatio:'none'});
        svg.append(shape('path',{d:'M0 12H140',fill:'none',stroke:'currentColor','stroke-width':1.4}),
          shape('path',{d:'M67 8l5 4-5 4',fill:'none',stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round','stroke-width':1.7}));
        mark.append(svg);
      }
      const node=shape('svg',{viewBox:'0 0 28 28','aria-hidden':'true'});
      node.append(shape('circle',{cx:14,cy:14,r:13,fill:'currentColor',opacity:0.12}),
        shape('circle',{cx:14,cy:14,r:7,fill:i===items.length-1?'currentColor':'white',stroke:'currentColor','stroke-width':2}),
        shape('circle',{cx:14,cy:14,r:2.6,fill:i===items.length-1?'white':'currentColor'}));
      mark.append(node);
      step.append(mark,part('b','',label));
      if (detail) step.append(part('span','',detail));
      line.append(step);
    });
    return line;
  }
  function create({kind,title,items}) {
    const html=kind==='html';
    const figure=part('figure','chat-insert '+(html?'is-card':'is-path'));
    figure.append(part('figcaption','',title),html?card(items):route(items));
    return figure;
  }
  return {create,placeholder,intent,iconFor};
})();
if(typeof module!=='undefined') module.exports={intent:ChatInserts.intent};
