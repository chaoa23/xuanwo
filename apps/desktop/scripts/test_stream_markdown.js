'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.className = '';
    this.style = {};
    this.dataset = {};
    this.classList = {
      contains: name => this.className.split(' ').includes(name),
      toggle: (name, enabled) => {
        const names = this.className.split(' ').filter(item=>item!==name);
        if (enabled) names.push(name);
        this.className = names.join(' ');
      },
    };
  }
  get firstChild() { return this.children[0]; }
  get lastElementChild() { return this.children.at(-1); }
  get textContent() { return this.children.map(n=>typeof n==='string'?n:n.textContent).join(''); }
  set textContent(text) { this.children = text ? [text] : []; }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  appendChild(child) {
    if (typeof child !== 'string') child.parent = this;
    this.children.push(child);
    return child;
  }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
  moveBefore(child, ref) {
    assert.equal(ref, null);
    child.remove();
    this.appendChild(child);
  }
  setAttribute() {}
  find(selector) {
    const children = this.children.filter(child => child instanceof Element);
    return [...children.filter(child => selector.startsWith('.') ? child.classList.contains(selector.slice(1))
      : child.tag === selector), ...children.flatMap(child => child.find(selector))];
  }
  querySelector(selector) { return this.find(selector)[0]; }
}

function fixture(extra = {}) {
  const sandbox = {window:{}, document:{createElement:tag=>new Element(tag)}, requestAnimationFrame:f=>f(), ...extra};
  for (const name of ['message_display','record_thread']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../renderer/'+name+'.js'),'utf8'),sandbox);
  }
  const source = fs.readFileSync(path.join(__dirname,'../renderer/conversation.js'),'utf8');
  return vm.runInNewContext(source + '\nConversationUI',sandbox);
}

test('微信回复和原话共用一个可选消息，预览与报告保留换行并且不解析原话里的 HTML',()=>{
  const window={};
  const ui=fixture({window});
  const text='明天好呀',quote={sender:'阿芒',text:'今天还是明天？\n<b>明天</b> :)'};
  for (const row of [
    {text,quote},
    {text:text+'(#引用-阿芒：'+quote.text+')'},
    {text:text+'\n↪ 阿芒: '+quote.text},
  ]) {
    for (const side of ['self','peer']) {
      const data={kind:'text',side,...row};
      const button=window.RecordThread.message(data,{name:'小满'},{interactive:true});
      assert.equal(button.tag,'button');
      assert.equal(button.find('button').length,0);
      assert.equal(button.querySelector('.adv-bubble').textContent,text);
      assert.equal(button.querySelector('.wx-quote').textContent,'阿芒：'+quote.text);
      assert.equal(button.find('b').length,0);
      assert.equal(window.RecordThread.description(data),text+'，引用阿芒：'+quote.text);
    }
    for (const mode of ['preview','evidence','echo','chat']) {
      const target=new Element('section');
      ui.render(target,[{role:'user',...row}],{},mode);
      const record=['preview','evidence'].includes(mode);
      assert.equal(target.querySelector('.thread-bubble').textContent,record?text:row.text);
      assert.equal(target.querySelector('.wx-quote')?.textContent,record?'阿芒：'+quote.text:undefined);
    }
  }
});

test('结构化引用优先，不将普通文本和不可读消息包当作引文',()=>{
  const display=require('../renderer/message_display');
  const text='示例(#引用-同学：你好)';
  const quote={sender:'朋友',text:'另一个问题'};
  assert.deepEqual(display.reply(text,quote),{text,quote});
  for (const value of ['好呀(引用某句话)','好呀(#引用-：同意)','正文\n↪ 明天','好呀(#引用-同学：好呀)然后呢']) {
    assert.equal(display.reply(value),null);
  }
  assert.equal(display.reply('好呀',{sender:'wxid_test',text:'你好'}).quote.sender,'未知');
  for (const value of ['','   ','[XUANWO_META]','<?xml version="1.0"?>','<msg></msg>']) {
    assert.equal(display.reply('正文',{sender:'朋友',text:value}),null);
  }
});

test('卡片和轨迹逐字生成只显示骨架，闭合后整体展示，恢复历史也只渲染白名单元素',()=>{
  const ctx=vm.createContext({document:{createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t)},performance});
  for(const file of ['chat_inserts','chat_map','conversation']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../renderer/'+file+'.js'),'utf8'),ctx);
  }
  const ui=vm.runInContext('ConversationUI',ctx);
  const start='上下文。\n';
  for(const type of ['svg','html','cycle']) {
    const box=new Element('div');
    const key=':::'+type;
    const source=key+' 确认时间\n- [time] 约定 | 等回复\n- 见面 | 周六下午\n:::';
    for(let n=1;n<source.length;n++) {
      ui.renderReply(box,start+source.slice(0,n),true);
      assert.equal(box.textContent,'上下文。正在思考',source.slice(0,n));
      assert.equal(box.find('.insert-wait').length,n>=source.length-3?1:0);
    }
    if(type==='cycle') continue;
    ui.renderReply(box,start+source+'\n后续文字',true);
    assert.equal(box.find('.insert-wait').length,0);
    assert.equal(box.find('figure').length,1);
    assert.equal(box.find('svg').length,type==='html'?1:3);
    assert.match(box.textContent,/周六下午后续文字正在思考/);
    ui.renderReply(box,start+source+'\n'+source,false);
    assert.equal(box.find('figure').length,1);
    assert.doesNotMatch(box.textContent,/:::|\[time\]/);
    ui.renderReply(box,start+source.slice(0,-3),false);
    assert.equal(box.find('.insert-wait').length,0);
    assert.doesNotMatch(box.textContent,/:::|周六下午/);
  }
  const box=new Element('div');
  ui.renderReply(box,':::html 标题\n- [unknown] 第一项 | <script>bad()</script>\n- 第二项 | <img src=bad>\n:::');
  assert.equal(box.find('svg').length+box.find('script').length+box.find('img').length,0);
  assert.equal(box.find('dd').length,2);
  assert.match(box.textContent,/<script>/);
  const card=':::html 标题\n- [ask] 第一项 | 还不确定\n- 第二项 | 说明\n:::';
  const {intent}=vm.runInContext('ChatInserts',ctx);
  const dual=intent('生成一个svg和html的演示，我测试一下');
  const route=':::svg 流程\n- 邀请 | 约周末\n- 确认 | 三点见\n:::\n\n';
  for(const blocks of [[route,card],[card+'\n',route.trim()]]) {
    ui.renderReply(box,blocks.join('')+'\n'+card,false,{},dual);
    assert.equal(box.find('.is-path').length,1);
    assert.equal(box.find('.is-card').length,1);
    assert.equal(box.find('figure').length,2);
  }
  ui.renderReply(box,route+card.slice(0,-3),true,{},dual);
  assert.equal(box.find('figure').length,1);
  assert.equal(box.find('.insert-wait').length,1);
  assert.doesNotMatch(box.textContent,/:::|还不确定/);
  ui.renderReply(box,route+card,false,{},intent('帮我画张图'));
  assert.equal(box.find('figure').length,1);
  for(const q of ['怎么回','只要文字分析我们的关系']) {
    ui.renderReply(box,card,false,box,intent(q));
    assert.equal(box.find('figure').length,0);
    assert.match(box.textContent,/还不确定/);
  }
  ui.renderReply(box,card,false,box,intent('用卡片对比，不要图标'));
  assert.equal(box.find('figure').length,1);
  assert.equal(box.find('svg').length,0);
  const policy=intent('梳理我们的关系，直观点告诉我好吗？');
  const rows='1. **原话**：有空见面\n2. 可以确认：愿意见面\n3. 还不确定：关系会不会改变';
  for(const answer of [rows,':::html\n'+rows+'\n:::',':::html 这次邀约\n'+rows,
      '### 原话\n有空见面\n\n### 可以确认\n愿意见面\n\n### 还不确定\n关系会不会改变']) {
    ui.renderReply(box,answer,false,{status:'completed'},policy);
    assert.equal(box.find('figure').length,1,answer);
    assert.equal(box.find('svg').length,3);
    assert.doesNotMatch(box.textContent,/:::|没有生成完整/);
  }
  ui.renderReply(box,':::svg 今天\n- 邀请\n- 确定时间\n:::',false,{},intent('直观展示过程'));
  assert.equal(box.find('.insert-stop').length,2);
  const header=':::html 关系';
  const full=header+'\n'+rows+'\n- 补充 | '+'多'.repeat(245)+'\n:::';
  const m={status:'streaming'};
  ui.renderReply(box,header+'\n- 还没写完',true,m,policy);
  assert.equal(box.find('.insert-wait').length,0);
  ui.renderReply(box,full.slice(0,-3),true,m,policy);
  assert.equal(box.find('.insert-wait').length,1);
  m.status='completed';
  ui.renderReply(box,full,false,m,policy);
  assert.equal(box.find('figure').length,1);
  assert.match(box.textContent,/多{245}/);
  ui.renderReply(box,rows,false,{},intent('我应该怎么回'));
  assert.equal(box.find('figure').length,0);
});

test('空助手气泡只显示一个思考提示，增量更新不重建尾标，半个星号也不显示',()=>{
  const ui=fixture();
  const target=new Element('section');
  target.clientHeight=500;
  const session={};
  const message={role:'assistant',status:'streaming',text:''};
  const render=text=>{
    message.text=text;
    ui.render(target,[message],session,'chat');
    return target.querySelector('.chat-markdown');
  };
  const first=render('');
  const thinking=first.lastElementChild;
  assert.equal(first.textContent,'正在思考');
  assert.ok(thinking.classList.contains('chat-thinking'));
  const text='重点是**照顾好自己**，可以**慢慢来**。';
  for (let i=1;i<=text.length;i++) {
    const value=text.slice(0,i);
    const bubble=render(value);
    assert.equal(bubble,first);
    assert.equal(bubble.lastElementChild,thinking);
    assert.equal(bubble.textContent, value.replaceAll('*','')+'正在思考');
    if (value.includes('照')) assert.ok(bubble.querySelector('strong').textContent.startsWith('照'));
    if (value.includes('慢')) assert.equal(bubble.find('strong').length,2);
  }
  message.status='completed';
  assert.equal(render(text).textContent,'重点是照顾好自己，可以慢慢来。');
  assert.equal(message.text,text);
  assert.equal(target.find('.chat-thinking').length,0);
});

test('边写边排版标题、项目、引用、行内代码、划线和表格，不显示未完成的标记',()=>{
  const ui=fixture();
  const bubble=new Element('div');
  for (const [fragment,tag,expected] of [
    ['## 先**听听','h4','先听听'],['- **问问','li','问问'],['> **引文*','blockquote','引文'],
    ['__明天_','strong','明天'],['~~后天~','del','后天'],['`**原样','code','**原样'],
    ['*斜体','em','斜体'],['**含有 `*` 的文本*','strong','含有 * 的文本'],
  ]) {
    ui.renderReply(bubble,fragment,true);
    assert.equal(bubble.querySelector(tag)?.textContent,expected,fragment);
  }
  const table='| 内容 | 占比 |\n| --- | ---: |\n| **发起** | 42% |';
  for (let i=1;i<=table.length;i++) {
    const fragment=table.slice(0,i);
    ui.renderReply(bubble,fragment,true);
    assert.doesNotMatch(bubble.textContent,/[|*:-]/,fragment);
    if (fragment.includes('发')) assert.ok(bubble.querySelector('td').querySelector('strong'));
  }
  assert.equal(bubble.querySelector('.chat-meter').firstChild.style.width,'42%');
  for (const marker of ['#','## ','- ','*','**','1. ','> ','``','~~']) {
    ui.renderReply(bubble,marker,true);
    assert.equal(bubble.textContent,'正在思考');
  }
});

test('普通算式、转义与代码保留原字符，HTML 不会执行，导图钩子跳过代码块',()=>{
  let calls=0;
  const ui=fixture({ChatMap:{render(node,lines,index,streaming){
    if (lines[index]!=='导图') return 0;
    assert.equal(streaming,true);
    calls++;
    node.appendChild(new Element('figure'));
    return index+1;
  }}});
  const bubble=new Element('div');
  ui.renderReply(bubble,'2*3 和 a_b_c \\*\\*原话\\*\\* <script>alert(1)</script>\n~~~js\n导图\n**字面量**\n~~~\n导图',true);
  assert.equal(calls,1);
  assert.equal(bubble.find('figure').length,1);
  assert.equal(bubble.find('script').length,0);
  assert.equal(bubble.find('strong').length,0);
  assert.equal(bubble.querySelector('p').textContent,'2*3 和 a_b_c **原话** <script>alert(1)</script>');
  assert.equal(bubble.querySelector('code').textContent,'导图\n**字面量**');
  ui.renderReply(bubble,'今天**还没写完');
  assert.equal(bubble.textContent,'今天**还没写完');
  ui.renderReply(bubble,'![预览](https://example.invalid/pic.png) [链接](https://example.invalid)');
  assert.equal(bubble.find('img').length+bubble.find('a').length,0);
  assert.equal(bubble.textContent,'预览 链接（https://example.invalid）');
});

test('仅聊聊自己的气泡挂引用。原话、预览、回声与用户消息不套用 AI 排版',()=>{
  let calls=0;
  const ui=fixture({ChatQuotes:{attach(bubble,quotes,session) {
    calls++;
    assert.equal(quotes[0].ref,'m3');
    assert.equal(session.displayName,'同学');
    assert.equal(bubble.textContent,'**原样**');
  }}});
  const message={role:'user',text:'**原样**',quotes:[{ref:'m3'}]};
  for (const mode of ['chat','evidence','preview','echo']) {
    const target=new Element('section');
    ui.render(target,[message],{displayName:'同学'},mode);
    assert.equal(target.querySelector('.thread-bubble').textContent,message.text);
    assert.equal(target.find('strong').length,0);
    assert.equal(target.find('.chat-thinking').length,0);
    if (mode!=='chat') {
      ui.render(target,[{...message,role:'assistant',status:'streaming'}],{displayName:'同学'},mode);
      assert.equal(target.querySelector('.thread-bubble').textContent,message.text);
      assert.equal(target.find('.chat-thinking').length,0);
    }
  }
  assert.equal(calls,1);
});

test('嵌套的粗斜体与半截链接不会在文本中闪出闭合标记',()=>{
  const ui=fixture();
  const bubble=new Element('div');
  for (const value of ['***多想一步***','**先问 *再听***','** 有空吗 **']) {
    for (let i=1;i<=value.length;i++) {
      ui.renderReply(bubble,value.slice(0,i),true);
      assert.doesNotMatch(bubble.textContent,/\*/);
    }
    ui.renderReply(bubble,value);
    assert.equal(bubble.querySelector('strong').textContent,value.replaceAll('*',''));
  }
  ui.renderReply(bubble,'[参考](https://example.',true);
  assert.equal(bubble.textContent,'参考正在思考');
  ui.renderReply(bubble,'[参考](https://example.invalid)');
  assert.equal(bubble.textContent,'参考（https://example.invalid）');
  assert.equal(bubble.find('a').length,0);
});
