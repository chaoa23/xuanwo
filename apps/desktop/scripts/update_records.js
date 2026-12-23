'use strict';

const crypto=require('node:crypto');
const {speakerFor,structuredRows}=require('./context_memory');
const {calculateLocalConversationStats}=require('./local_conversation_stats');

const MessageDisplay=require('../renderer/message_display');
const {formatReply,splitReply,matchesRecord}=require('./quote_reply');

function invalid(message) {
  return Object.assign(new Error(message),{code:'UPDATE_SOURCE'});
}


const pad=n=>String(n).padStart(2,'0');
function localDate(at) {
  const d=new Date(at);
  return [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
}
function localStamp(at) {
  const d=new Date(at);
  return localDate(at)+' '+[d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':');
}

const DAY=String.raw`(?:(?:\d{4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?|今天|昨天)`;
const TIME=String.raw`((?:${DAY}\s+)?\d{1,2}[:：]\d{2}(?:[:：]\d{2})?)`;
const NAME=String.raw`([^:：\r\n]{1,100}?)`;
const stampFirst=new RegExp('^\\['+TIME+'\\]\\s*'+NAME+'\\s*[:：]\\s*(.*)$');
const nameFirst=new RegExp('^'+NAME+'(?:\\s*[:：]\\s*|\\s+)'+TIME+'(?:\\s+(.*))?$');
const dayFirst=new RegExp('^'+TIME+'\\s+'+NAME+'\\s*[:：]\\s*(.*)$');
function parseClock(stamp,day,now) {
  const [datePart,clock]=/\s/.test(stamp)?stamp.trim().split(/\s+/):['',stamp];
  let date=day;
  if (datePart==='今天') date=localDate(now);
  else if (datePart==='昨天') {
    const d=new Date(now); d.setDate(d.getDate()-1); date=localDate(d);
  } else if (datePart) {
    const parts=datePart.replace(/日$/,'').split(/[-/.年月]/).map(Number);
    if (parts.length===2) parts.unshift(Number(day.slice(0,4)));
    date=parts.map(pad).join('-');
  }
  const parts=clock.split(/[:：]/);
  const value=date+' '+parts.map(pad).join(':')+(parts.length===2?':00':'');
  const at=Date.parse(value.replace(' ','T'));
  if (!Number.isFinite(at) || localStamp(at)!==value || at>now) throw invalid('消息时间无效或晚于现在，请核对日期。');
  return {timestamp:value, ...(parts.length===2?{precision:'minute'}:{})};
}

function parseMessages(entry,text,day,now=Date.now()) {
  if (typeof text!=='string' || text.length>120000 || !text.trim() || !/^\d{4}-\d\d-\d\d$/.test(day)) {
    throw invalid('请粘贴带有发言人和时间的聊天记录。');
  }
  const rows=[];
  for (const line of text.replace(/^\uFEFF/,'').split(/\r?\n/)) {
    const value=line.trim();
    const stamp=stampFirst.exec(value) || dayFirst.exec(value);
    const name=stamp?null:nameFirst.exec(value);
    if (!stamp && !name) {
      if (!value && !rows.length) continue;
      if (!rows.length) throw invalid('没有识别到首条消息，请按照示例保留发言人和时间。');
      rows.at(-1).quoted_text+='\n'+line;
      continue;
    }
    const who=(stamp?stamp[2]:name[1]).trim();
    const sender=speakerFor(entry,who);
    if (!sender) throw invalid('有发言人和本会话对不上，请用「我」或「对方」标明。');
    const time=parseClock(stamp?stamp[1]:name[2],day,now);
    if (rows.length && rows.at(-1).timestamp>time.timestamp) throw invalid('请按从早到晚的顺序粘贴消息。');
    rows.push({type:'text',origin:'user_import',sender,...time,quoted_text:(stamp||name)[3] || ''});
  }
  for (const row of rows) {
    row.quoted_text=row.quoted_text.trim();
    if (!row.quoted_text || /^\[(?:图片|语音|表情|视频|文件|转账|链接)\]$/.test(row.quoted_text)) {
      throw invalid('只能补入文字消息，请移除空消息和语音、图片等标记。');
    }
  }
  if (!rows.length || rows.length>500) throw invalid('请每次补入 1 至 500 条文字消息。');
  return rows;
}

// 单条气泡的正文不经过整段聊天的格式解析，换行和类似发言人标记的文字均按原文保留。
function parseBubbles(rows, now=Date.now()) {
  if (!Array.isArray(rows) || rows.length>500) throw invalid('每次最多补入 500 条消息。');
  let length=0;
  return rows.map(row=>{
    if (!['我','对方'].includes(row?.sender) || typeof row.timestamp!=='string' ||
        !/^\d{4}-\d{2}-\d{2} \d\d:\d\d(:\d\d)?$/.test(row.timestamp)) {
      throw invalid('请核对发言人和时间。');
    }
    const text=typeof row.quoted_text==='string'?row.quoted_text.trim():'';
    length+=text.length;
    if (length>120000) throw invalid('文字太多，请分次补入。');
    if (!text || /^\[(?:图片|语音|表情|视频|文件|转账|链接)\]$/.test(text)) {
      throw invalid('请填写文字内容。');
    }
    if (row.precision!==undefined && (row.precision!=='minute' || row.timestamp.slice(16)!==':00')) {
      throw invalid('请核对消息的时间精度。');
    }
    const stamp=row.precision==='minute'?row.timestamp.slice(0,16):row.timestamp;
    const time=parseClock(stamp,stamp.slice(0,10),now);
    return {type:'text',origin:'user_import',sender:row.sender,...time,quoted_text:text};
  });
}

const at=row=>Date.parse(row.timestamp || '');
const minute=row=>Math.floor(at(row)/60000);

// 同一时间的重复短句按次数匹配，不能用一个 Set 抹掉两条相同的发言。
// 微信复制的时间可能只精确到分钟，只有这种记录才允许按分钟核对。
function remaining(entry,original,candidates) {
  const byMinute=new Map();
  for (const row of original) {
    if (row.type!=='text' || !Number.isFinite(at(row))) continue;
    const key=minute(row);
    if (!byMinute.has(key)) byMinute.set(key,[]);
    byMinute.get(key).push(row);
  }
  return candidates.filter(row=>{
    const list=byMinute.get(minute(row));
    if (!list) return true;
    const index=list.findIndex(item=>speakerFor(entry,item.sender)===speakerFor(entry,row.sender) &&
      matchesRecord(item,row) && (at(item)===at(row) || item.precision==='minute' || row.precision==='minute'));
    if (index<0) return true;
    list.splice(index,1);
    return false;
  });
}

function makeSource(entry,rows) {
  const normalized=rows.map((row,i)=>{
    const record={...row,ref:'m'+(i+1)};
    if (record.call_text!==undefined) {
      const call=record.message_type==='voip' && MessageDisplay.callText(record.call_text);
      if (call) record.call_text=call;
      else delete record.call_text;
    }
    if (record.origin==='user_import' && record.type==='text' && !record.quote) {
      const {text,quote}=splitReply(record.quoted_text);
      if (quote) Object.assign(record,{quoted_text:text,quote});
    }
    return record;
  });
  const aiContext=normalized.map(r=>JSON.stringify(r)).join('\n');
  const chatText=normalized.map(row=>'['+row.timestamp+'] '+row.sender+': '+
    (row.quoted_text ? formatReply(row.quoted_text,row.quote) : row.call_text || row.transcription || '['+row.message_type+']')).join('\n');
  const messages=normalized.map(r=>{
    const name=speakerFor(entry,r.sender);
    return {id:r.ref,sender_id:name==='我'?'self':name==='对方'?'peer':'',timestamp:r.timestamp,
      content:r.quoted_text || null,message_type:r.type==='text'?'text':r.message_type};
  });
  return {chatText,aiContext,localStats:calculateLocalConversationStats({messages,my_sender_id:'self',other_sender_id:'peer'}),
    source:{fileName:'chat.txt',bytes:Buffer.byteLength(chatText),sha256:crypto.createHash('sha256').update(chatText).digest('hex')}};
}

function imported(entry,patch) {
  const original=structuredRows(entry);
  if (!original.length || (entry.conversation.messageCount && original.length!==Number(entry.conversation.messageCount))) {
    throw invalid('旧记录不完整，请先核对原会话。');
  }
  const drafts=patch.rows===undefined ? [] : parseBubbles(patch.rows);
  const pasted=patch.text===undefined ? [] : parseMessages(entry,patch.text,patch.day);
  if (!drafts.length && !pasted.length) throw invalid('请先添加一条消息。');
  const input=drafts.concat(remaining(entry,drafts,pasted));
  const extra=remaining(entry,original,input).sort((a,b)=>at(a)-at(b));
  if (extra.length>500 || extra.reduce((size,row)=>size+row.quoted_text.length,0)>120000) {
    throw invalid('每次最多补入 500 条、12 万字，请分次添加。');
  }
  const last=original.at(-1);
  if (extra.some(r=>!Number.isFinite(at(last)) || (r.precision==='minute'?minute(r)<minute(last):at(r)<at(last)))) {
    throw invalid('有消息早于现有记录且未能核对，请只补入此后的新消息。');
  }
  if (!extra.length) throw invalid('这些消息已在报告中，无需重复补入。');
  return {extra,skipped:drafts.length+pasted.length-extra.length,build:()=>makeSource(entry,original.concat(extra))};
}

module.exports={remaining,makeSource,imported,parseMessages,localDate,localStamp,invalid};
