'use strict';
// 使用独立用户目录和虚构文本，拦截模型请求与系统弹窗。
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(),'xuanwo-public-'));
  try {
    const env = {...process.env, XUANWO_TEST_PROFILE:profile};
    delete env.ELECTRON_RUN_AS_NODE;
    const result = spawnSync(require('electron'),[__filename],{env,windowsHide:true,stdio:'inherit',timeout:60000});
    if (result.error) throw result.error;
    assert.equal(result.status,0);
    assert.equal(fs.readFileSync(path.join(profile,'passed'),'utf8'),'ok');
  } finally {
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:8,retryDelay:150});
  }
  return;
}
const electron = require('electron');
const {app,dialog,Notification} = electron;
const profile = process.env.XUANWO_TEST_PROFILE;
assert.equal(fs.readdirSync(profile).length,0);
for (const key of ['appData','userData','sessionData']) app.setPath(key,profile);
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
Notification.isSupported=()=>false;
const root=process.env.XUANWO_TEST_APP || path.resolve(__dirname,'..');
let requests=0;
const report = {
  schema_version:'2.0',hero_summary:{headline:'一起复盘',overview:'对话练习'},conversation:{},
  summary:'虚构摘要',contribution_analysis:{dimensions:[]},timeline:[],
  topic_summary:{main_topics:[],emotional_phases:[],unresolved_questions:[]},metrics:{},
  interaction_patterns:[],risks:{level:'none',items:[]},actions:[{title:'问问时间',text:'一起确认安排'}],
  communication_profile:{},growth_review:{},
};
global.fetch=async (url,init)=>{
  assert.equal(String(url),'http://127.0.0.1:19487/v1/chat/completions');
  requests++;
  const data=JSON.stringify({choices:[{delta:{content:JSON.stringify(report)},finish_reason:'stop'}]});
  return new Response('data: '+data+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
dialog.showOpenDialog=async()=>({filePaths:[path.resolve(__dirname,'../../../examples/sample.txt')]});
let approve=false;
dialog.showMessageBox=async(_,opts)=>{
  assert.match(opts.message,/6 条/);
  return {response:approve?1:0};
};
async function verify(win) {
  const page=win.webContents;
  const js=code=>page.executeJavaScript(code);
  const until=async(code,label)=>{
    for(let n=0;n<150;n++) {
      if(await js(code)) return;
      await new Promise(r=>setTimeout(r,90));
    }
    throw new Error('等待超时 '+label+' '+await js("JSON.stringify([state.view,state.sessions[0]?.analysisStatus,state.sessions[0]?.analysisMessage,$('toastText').textContent])"));
  };
  await until("state.view==='settings' && $('settingsVersion').innerText.includes('0.1.65')",'版本和设置');
  await js("$('settingsBaseUrl').value='http://127.0.0.1:19487/v1';$('settingsModel').value='demo';$('settingsApiKey').value='mock';$('settingsForm').requestSubmit()");
  await until("$('settingsMessage').textContent.includes('已保存')",'保存设置');
  await js('openTextImport()');
  assert.equal(requests,0);
  approve=true;
  await js("document.querySelector('[data-action=new-analysis]').click()");
  await until("state.sessions[0]?.analysisStatus==='completed'",'生成报告');
  assert.equal(await js('state.sessions[0].messageCount'),6);
  assert.equal(await js('state.sessions[0].report.analysisResult.conversation.message_stats.mine'),3);
  assert.ok(requests>0);
  await js("$('updateAnalysis').click()");
  await until("$('recordDialog').open",'补入记录');
  assert.equal(await js("typeof window.xuanwoApp.bridgeRequest"),'undefined');
  assert.equal(await js("typeof window.xuanwoApp.importText"),'function');
  console.log('真实 Electron 测试通过：设置、取消、导入、模拟报告、统计、补录窗口。');
  fs.writeFileSync(path.join(profile,'passed'),'ok');
}
app.once('browser-window-created',(_,win)=>{
  win.hide();
  win.on('show',()=>win.hide());
  win.webContents.setBackgroundThrottling(false);
  win.webContents.once('did-finish-load',()=>verify(win).then(()=>app.exit(0),err=>{console.error(err);app.exit(1);}));
});
require(path.join(root,'main.js'));
