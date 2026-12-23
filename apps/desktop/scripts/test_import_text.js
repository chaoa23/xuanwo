'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {importText}=require('./import_text');
const {parseMessages,imported}=require('./update_records');
const {createUpdater}=require('./update_analysis');
const file=path.resolve(__dirname,'../../../examples/sample.txt');
const config={baseUrl:'https://example.com/v1',model:'demo'};
const pick=async()=>({filePaths:[file]});

test('取消导入或确认期间更换模型都不写入会话',async()=>{
  const ai={getSettings:()=>config,storeSource:assert.fail};
  const dialog={showOpenDialog:pick,showMessageBox:async()=>({response:0})};
  assert.equal((await importText(dialog,null,ai)).canceled,true);
  dialog.showMessageBox=async()=>{
    ai.getSettings=()=>({...config,model:'changed'});
    return {response:1};
  };
  assert.match((await importText(dialog,null,ai)).error,/设置已改变/);
});
test('双人文本生成引用与统计，手动补入时保留原编号并去重',async()=>{
  let source;
  const ai={getSettings:()=>config,storeSource:s=>{source=s;return {server:{sessionId:'example'}};}};
  const result=await importText({showOpenDialog:pick,showMessageBox:async(_,p)=>{
    assert.match(p.detail,/example\.com/);
    return {response:1};
  }},null,ai);
  assert.equal(result.analysis.localStats.conversation.message_stats.mine,3);
  assert.equal(result.analysis.localStats.conversation.message_stats.other,3);
  const patch={text:'我 12:37 好啊，我找找附近的店。\n对方 12:45 没问题。',day:'2025-10-13'};
  const added=imported(source,patch);
  assert.equal(added.skipped,1);
  assert.ok(added.build().aiContext.startsWith(source.aiContext+'\n'));
  ai.getUpdateSource=()=>source;
  ai.refreshAnalysis=async(_,s)=>({size:s.messageCount});
  const update=createUpdater({ai,confirmPatch:async()=>true,updated:()=>{}});
  assert.equal((await update({sessionId:'example',patch})).size,7);
  assert.throws(()=>parseMessages(source,'第三人 10:00 你好','2025-10-12'),/发言人/);
  assert.throws(()=>parseMessages(source,'我 10:02 晚\n对方 10:01 早','2025-10-12'),/顺序/);
});
