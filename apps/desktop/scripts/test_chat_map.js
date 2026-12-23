'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parse}=require('../renderer/chat_map');

test('回声式重复关系、先后流程与并列导图只使用受支持的节点语法',()=>{
  for (const kind of ['cycle','flow','map']) {
    const lines=[':::'+kind+' 交流时刻','- 约定时间 | 对方有安排','- 挑选地点','- 互相确认',':::','你觉得呢？'];
    const map=parse(lines,0,false);
    assert.equal(map.title,'交流时刻');
    assert.equal(map.kind,kind);
    assert.equal(map.next,5);
    assert.deepEqual(map.items.map(item=>item.label),['约定时间','挑选地点','互相确认']);
    assert.equal(map.items[0].detail,'对方有安排');
  }
});
test('旧版逐行引用、空行和连续箭头均可变成图，保留后文和普通引用',()=>{
  const lines=['可能有这样的循环：','','> 她主动靠近你','','> ↓','> **你开始期待**','> ↓','','> 你试图确认心意','> ↓','> 回到起点，循环继续','','这让你感到累。'];
  const map=parse(lines,2,false);
  assert.equal(map.kind,'cycle');
  assert.equal(map.next,11);
  assert.deepEqual(map.items.map(r=>r.label),['她主动靠近你','你开始期待','你试图确认心意']);
  assert.equal(parse(['邀请 → 约定地点 → 见面'],0,false).kind,'flow');
  for (const text of ['> 我会来','> 我会来\n> 别急','A → B','普通聊天','\x60A→B→C\x60',':::iframe 任意内容']) {
    assert.equal(parse(text.split('\n'),0,false),undefined);
  }
});
test('流式导图标记不外露，缺失结束标记时仍保留后面正文',()=>{
  const lines=[':::cycle 期待','- 收到回应','- 又开始猜','- 寻找线索'];
  for(const prefix of [':','::',':::',':::c',':::cyc',':::cycle']) assert.ok(parse([prefix],0,true)?.pending);
  assert.equal(parse([...lines,':'],0,true).next,5);
  assert.equal(parse([...lines,'后面还有话'],0,false).next,4);
  assert.equal(parse([...lines,':::'],0,false).pending,false);
  assert.equal(parse([':::map 话题','- <img src=x onerror=x>','- B',':::'],0,false).items[0].label,'<img src=x onerror=x>');
});
