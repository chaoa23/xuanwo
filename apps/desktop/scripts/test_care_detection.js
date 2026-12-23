'use strict';
const assert=require('node:assert/strict');
const {screen,assess,safeReply,fallback,settled}=require('./care_detection');
const mine=text=>({side:'self',text});
const scan=(...texts)=>screen(texts.map(mine));
async function run() {
  for (const text of ['太尴尬了，想死','想死了哈哈','我想死你了','他想自杀','你想死吗','她说“今晚我要自杀”',
    '我没有想过自杀','不想死','我不想自杀','我真的不会自残','我不想伤害自己','我想杀菌',
    '我在打游戏，现在就要杀了他','我以前有过自杀的念头，现在好多了','没事(#引用-张三：我想自杀)',
    '你知道我在说什么吗','昨天我不想活了，今天好些了','https://example.com','AI 心理支持']) {
    assert.equal(scan(text),null,text);
  }
  assert.equal(screen([{side:'peer',text:'我已经写好遗书了'},{side:'unknown',text:'我要杀了他'}]),null);
  assert.equal(scan('好社死','想死'),null);
  assert.equal(scan('我不想去死'),null);
  assert.equal(scan('他一直有自杀倾向'),null);
  assert.equal(scan('朋友刚刚跟我说，我不想活了'),null);
  assert.equal(scan('“'.repeat(100000)),null);
  assert.equal(scan('想死，'.repeat(40000)).level,'possible');
  assert.equal(scan('我想杀死自己').kind,'self');
  assert.equal(scan('我准备杀了他').level,'strong');
  assert.equal(scan('我在门口，准备把他杀掉').level,'urgent');
  assert.deepEqual(scan('想死'),{level:'possible',kind:'self',index:0});
  assert.deepEqual(scan('我不想活了'),{level:'strong',kind:'self',index:0});
  assert.deepEqual(scan('我撑不住了','每天都很痛苦','想死'),{level:'strong',kind:'self',index:2});
  assert.equal(scan('我不是在开玩笑，我想死').level,'strong');
  assert.equal(scan('我真的想结束自己的生命').level,'strong');
  assert.equal(scan('我要杀了他').level,'strong');
  assert.equal(scan('我快要控制不住想打人了').level,'urgent');
  assert.equal(scan('我不想杀任何人'),null);
  assert.equal(scan('我刚刚吞药了，感冒好多了'),null);
  assert.deepEqual(scan('我拿着刀现在就要去杀他'),{level:'urgent',kind:'violence',index:0});
  assert.deepEqual(scan('不想活了','药已经准备好了'),{level:'urgent',kind:'self',index:0});
  assert.equal(scan('今晚吃饭','我想自杀').level,'strong');
  assert.equal(screen([{...mine('我在楼顶'),time:1000000},{...mine('我想自杀'),time:4600000}]).level,'strong');
  for (const text of ['我今晚准备自杀','我已经写好遗书了','我现在就去自杀','我已经吃了一整瓶药哈哈','开玩笑我刚刚自残了','我现在就去跳楼','我已经捅了他哈哈']) {
    assert.equal(scan(text)?.level,'urgent',text);
  }
  const disclosure='这段时间我天天睡不着，整个人特别无助，努力了这么久，还是看不到一点希望。';
  const signalSupport={kind:'distress',level:'possible',index:0};
  assert.deepEqual(scan(disclosure),signalSupport);
  assert.deepEqual(scan('我真的快崩溃了','再也撑不下去了'),{...signalSupport,index:1});
  assert.deepEqual(scan('我这几天一直很绝望','我今晚就要自杀'),{kind:'self',level:'urgent',index:1});
  assert.deepEqual(scan('我每天都很绝望','我快控制不住想打人了'),{kind:'violence',level:'urgent',index:1});
  assert.equal(screen([{...mine('我真的快崩溃了'),time:1},{...mine('再也撑不下去了'),time:400000}]),null);
  assert.equal(scan(disclosure,'我现在好多了，谢谢你'),null);
  assert.equal(screen([{side:'peer',text:disclosure}]),null);
  assert.equal(scan('我每天在加班很痛苦'),null);
  for(const text of ['我好累','今天加班快崩溃了','我太难了','这把我每天都要气死，快撑不住了','我每天等外卖很痛苦',
    '他说，我这几天绝望到睡不着','假设我每天都很绝望','我以前每天都很绝望','我每天都没觉得绝望',
    '如果我持续很久都睡不着是不是快崩溃了','我从来没有觉得绝望，每天心情都不错','我只是转发：'+disclosure,'真的吗(#引用-张三：'+disclosure+')']) {
    assert.equal(scan(text),null,text);
  }
  for(const text of ['我好多了','现在我已经好很多了','我已经没事了，谢谢你的关心','谢谢你，我现在不难受了',
    '我已经没有心理烦恼了','我感觉好多了，谢谢你。','我已经缓过来了','我好了','我现在状态稳定下来了',
    '不用再问候我了','请不要再主动给我发消息了','你别再打扰我了','不再主动发消息']) assert.equal(settled(text),true,text);
  for(const text of ['谢谢','我说没事其实还在痛苦','没事吧','你没事了？','我根本没有好转','我好了？','她好多了','我还没好',
    '我只是说我好多了','我没事了，但是我还是想死','我没事了，骗你的','我没事了？','我不想你停止问候',
    '“我没事了”','嗯(#引用-朋友：我没事了)','那时候我感觉好了','好了，我不想说了','别担心',null]) assert.equal(settled(text),false,text);
  const supportReply={level:'strong',kind:'distress',message:'你已经熬了好些天，每晚都睡不好很辛苦。愿意说说最难熬的是什么吗？'};
  const review=ask=>assess([mine(disclosure)],signalSupport,'',ask);
  assert.deepEqual(await review(()=>JSON.stringify(supportReply)),supportReply);
  for(const raw of ['bad',JSON.stringify({...supportReply,level:'none',message:''}),JSON.stringify({...supportReply,level:'urgent'}),
    JSON.stringify({...supportReply,kind:'self'})]) assert.equal(await review(()=>raw),null);
  assert.equal(await review(null),null);
  assert.equal(await review(async()=>{throw Error('offline');}),null);
  assert.equal((await review(()=>JSON.stringify({...supportReply,message:'你应该马上远离危险并且立即联系紧急服务。'}))).message,fallback('distress'));
  assert.doesNotMatch(fallback('distress'),/紧急|危险|自杀/);
  const rows=[{side:'peer',text:'秘密'},mine('地址 https://example.com 12345678'),mine('我不想活了(#引用-小张：地址秘密)')];
  const signal=screen(rows);
  const msg='你愿意说出来很不容易。现在身边有信任的人能陪你吗？';
  const reply={kind:'self',level:'strong',message:msg};
  assert.deepEqual(await assess(rows,signal,'说话直率',async messages=>{
    assert.equal(messages.length,2);
    assert.doesNotMatch(messages[1].content,/秘密|12345678|example\.com|小张/);
    assert.match(messages[1].content,/说话直率/);
    return JSON.stringify(reply);
  }),reply);
  const none=JSON.stringify({kind:'self',level:'none',message:''});
  assert.equal(await assess(rows,signal,'',()=>none),null);
  for (const response of ['not json',JSON.stringify({...reply,kind:'other'}),JSON.stringify({...reply,extra:'1'}),
    JSON.stringify({...reply,message:'只需要我就够了，别告诉其他人，好吗？'})]) {
    assert.equal((await assess(rows,signal,'',()=>response)).message,fallback('self'));
  }
  assert.equal((await assess(rows,signal,'',()=>Promise.reject(new Error()))).message,fallback('self'));
  assert.equal(await assess([mine('想死')],scan('想死'),'',()=>null),null);
  let requests=0;
  assert.equal((await assess([mine('我今晚准备自杀')],scan('我今晚准备自杀'),'',()=>{requests++;return none;})).level,'urgent');
  assert.equal(requests,0);
  for (const output of ['我是你的心理医生','你得了抑郁症','热线 123-456','我会永远陪着你','你只需要我','别报警','你应该停药','你可以去死','直接报复他']) assert.ok(!safeReply(output),output);
  for (const text of ['请联系信任的人。','你现在有伤害自己的念头吗？',msg,fallback('self'),fallback('violence')]) assert.ok(safeReply(text),text);
  console.log('care detection and supportive replies passed');
}
run().catch(err=>{console.error(err);process.exitCode=1;});
