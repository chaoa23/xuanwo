'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {createCompletionAlerts,registerShortcut}=require('./completion_alerts');

test('系统通知有声音，正文不含私聊，点击回到对应窗口，过期通知不可打开',()=>{
  const shown=[],activated=[];
  let beeps=0;
  class Notice extends EventEmitter {
    static isSupported(){return true;}
    constructor(options){super();this.options=options;}
    show(){shown.push(this);}
    close(){this.emit('close');}
  }
  const alerts=createCompletionAlerts({app:{},Notification:Notice,shell:{beep:()=>beeps++},icon:()=>'/test.png'});
  alerts.report('private-session-id',false,()=>activated.push('report'));
  alerts.advisor(()=>activated.push('old'));
  alerts.advisor(()=>activated.push('advisor'));
  assert.equal(shown.length,3);
  for (const item of shown) {
    assert.equal(item.options.silent,false);
    assert.doesNotMatch(JSON.stringify(item.options),/private-session-id/);
  }
  shown.forEach(n=>n.emit('click'));
  assert.deepEqual(activated,['report','advisor']);
  alerts.report('id',true,assert.fail);
  shown.at(-1).emit('failed');
  shown.at(-1).emit('click');
  assert.equal(beeps,1);
  Notice.isSupported=()=>false;
  alerts.advisor(assert.fail);
  assert.equal(beeps,2);
  alerts.dispose();
});

test('关怀只显示中性文案，独立于分析和军师开关，旧通知不能打开',async()=>{
  const shown=[],opened=[];
  class Notice extends EventEmitter {
    static isSupported(){return true;}
    constructor(options){super();this.options=options;}
    show(){shown.push(this);}
    close(){this.emit('close');}
  }
  const alerts=createCompletionAlerts({app:{},Notification:Notice,icon:()=>'app.png',
    preferences:()=>({report:false,advisor:false,sound:true})});
  await alerts.care(()=>opened.push('old'));
  await alerts.care(()=>opened.push('latest'));
  assert.deepEqual(shown[1].options,{title:'漩涡',body:'有一条新消息，点击查看。',silent:false,icon:'app.png'});
  for(const n of shown) {n.emit('click');n.emit('click');}
  await alerts.care(assert.fail);
  alerts.clearCare();
  shown.at(-1).emit('click');
  assert.deepEqual(opened,['latest']);
  alerts.dispose();
});

test('按任务读取开关，静音时连备用提示音也关闭',()=>{
  const shown=[],prefs={report:false,advisor:true,sound:false};
  class Notice extends EventEmitter {
    static isSupported(){return true;}
    constructor(options){super();this.options=options;}
    show(){shown.push(this);}
  }
  let beeps=0;
  const alerts=createCompletionAlerts({app:{},Notification:Notice,shell:{beep:()=>beeps++},icon:()=>'',preferences:()=>prefs});
  alerts.report('id',true,assert.fail);
  assert.equal(shown.length,0);
  alerts.advisor(assert.fail);
  assert.equal(shown[0].options.silent,true);
  shown[0].emit('failed');
  prefs.advisor=false;
  prefs.report=true;
  alerts.advisor(assert.fail);
  assert.equal(shown.length,1);
  alerts.report('id',false,assert.fail);
  assert.equal(shown.length,2);
  Notice.isSupported=()=>false;
  alerts.report('id',false,assert.fail);
  assert.equal(beeps,0);
  alerts.dispose();
});

test('新建、更新与军师通知使用本次会话头像，非法图片回退，过期不弹出',async()=>{
  const core=path.resolve(__dirname,'..');
  const sharp=require(path.join(core,'node_modules','sharp'));
  const shown=[];
  class Notice extends EventEmitter {
    static isSupported(){return true;}
    constructor(opts){super();this.opts=opts;}
    show(){shown.push(this.opts);}
  }
  const preferences={};
  const alerts=createCompletionAlerts({app:{},Notification:Notice,icon:()=>'/logo.png',getCoreRoot:()=>core,
    preferences:()=>preferences,nativeImage:{createFromBuffer:png=>({png,isEmpty:()=>false})}});
  async function avatar(fmt,background) {
    const data=await sharp({create:{width:170,height:96,channels:3,background}}).toFormat(fmt).toBuffer();
    return 'data:image/'+fmt+';base64,'+data.toString('base64');
  }
  const red=await avatar('png','#ff0000'),blue=await avatar('webp','#0000ff'),green=await avatar('jpeg','#00ff00');
  await alerts.report('one',false,assert.fail,red);
  await alerts.report('two',true,assert.fail,blue);
  await alerts.advisor(assert.fail,green);
  assert.equal(shown.length,3);
  for (const [i,channel] of [0,2,1].entries()) {
    const {data,info}=await sharp(shown[i].icon.png).raw().toBuffer({resolveWithObject:true});
    assert.deepEqual([info.width,info.height,info.channels],[96,96,4]);
    assert.equal(data[3],0);
    const center=(48*96+48)*4;
    assert.equal(data[center+3],255);
    assert.ok(data[center+channel]>240);
  }
  for (const bad of ['https://example.invalid/private','C:/local.png','data:image/png;base64,iVBORw==',
    'data:image/svg+xml;base64,'+Buffer.from('<svg/>').toString('base64')]) {
    await alerts.advisor(assert.fail,bad);
    assert.equal(shown.at(-1).icon,'/logo.png');
  }
  const count=shown.length;
  const pending=alerts.advisor(assert.fail,red);
  alerts.clearAdvisor();
  await pending;
  preferences.report=false;
  await alerts.report('three',true,assert.fail,blue);
  assert.equal(shown.length,count);
  alerts.dispose();
});

test('便携版只维护自己的开始菜单项，不覆盖已有的同名快捷方式',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'xuanwo-link-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let old;
  const shell={readShortcutLink:()=>old,writeShortcutLink:(link,mode,options)=>{
    assert.equal(mode,old?'update':'create');
    fs.writeFileSync(link,'test');
    old=options;
    return true;
  }};
  assert.ok(registerShortcut(shell,dir,'one.exe'));
  assert.ok(old.toastActivatorClsid && old.appUserModelId);
  assert.ok(registerShortcut(shell,dir,'two.exe'));
  assert.equal(old.target,'two.exe');
  old.appUserModelId='another.app';
  assert.equal(registerShortcut(shell,dir,'three.exe'),false);
  assert.equal(old.target,'two.exe');
});
