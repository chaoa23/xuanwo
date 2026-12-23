'use strict';
const fs = require('node:fs/promises');
const {randomUUID} = require('node:crypto');
const {parseMessages, makeSource, localDate} = require('./update_records');

async function importText(dialog, parent, ai) {
  const settings = ai.getSettings();
  if (!settings.baseUrl || !settings.model) return {error:'请先保存 API 地址和模型。'};
  const pick = await dialog.showOpenDialog(parent, {
    title:'选择 UTF-8 聊天记录 · 每行示例：我 10:20 你好', properties:['openFile'],
    filters:[{name:'聊天记录',extensions:['txt']}],
  });
  if (pick.canceled || !pick.filePaths.length) return {canceled:true};
  try {
    const file = pick.filePaths[0];
    const info = await fs.stat(file);
    if (!info.isFile() || info.size > 512 * 1024) return {error:'请选择不超过 512 KiB 的文本文件。'};
    const text = new TextDecoder('utf-8', {fatal:true}).decode(await fs.readFile(file));
    const account = {wxid:'text-import',displayName:'我'};
    const conversation = {username:'text-'+randomUUID(),type:'private',displayName:'对方'};
    const entry = {account,conversation};
    const rows = parseMessages(entry,text,localDate(Date.now()));
    conversation.messageCount = rows.length;
    conversation.displayName = '聊天 · '+rows[0].timestamp.slice(0,16);
    const prompt = await dialog.showMessageBox(parent, {
      type:'question', buttons:['取消','开始分析'], defaultId:0, cancelId:0,
      message:'分析这 '+rows.length+' 条消息？',
      detail:rows[0].timestamp+' 至 '+rows.at(-1).timestamp+
        '\n记录将保存到本机。相关内容会发送到 '+settings.baseUrl+'（'+settings.model+'），可能产生费用。请确认你有权使用这些记录。',
    });
    if (prompt.response !== 1) return {canceled:true};
    const current = ai.getSettings();
    if (current.baseUrl !== settings.baseUrl || current.model !== settings.model) {
      return {error:'模型设置已改变，请重新选择文件。'};
    }
    const source = makeSource(entry,rows);
    const stored = ai.storeSource({...entry,...source});
    return {analysis:{...stored,localStats:source.localStats,type:'xuanwo.analysis.started',
      version:2,createdAt:new Date().toISOString()}};
  } catch (err) {
    return {error:err.code==='UPDATE_SOURCE' ? err.message : '无法导入，请检查 UTF-8 编码、文件权限与本机存储。'};
  }
}
module.exports = {importText};
