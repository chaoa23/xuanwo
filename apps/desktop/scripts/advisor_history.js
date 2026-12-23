'use strict';

const MessageDisplay=require('../renderer/message_display');
const { structuredRows, speakerFor } = require('./context_memory');

const {selectionLimit}=MessageDisplay;

const asTime = t => {
  const time = typeof t === 'number' ? t : Date.parse(t || '');
  return Number.isSafeInteger(time) && time > 0 ? time : 0;
};

// 老版 JSON 只标出引用或通话类型，同源 TXT 里有时还保留详情。
// 先核对整份 TXT 的条数、时间和发言者，不能靠相似的短句猜测位置。
function savedTextDetails(entry,records) {
  const text=entry.chatText || '';
  if (!/↪|\(#引用-|\[(?:语音|视频)?通话\]/.test(text)) return;
  const lines=[];
  for (const line of text.split(/\r?\n/)) {
    const match=/^\[([^\]]+)\]\s*([^:：]+)[:：]\s?(.*)$/.exec(line);
    if (!match) {
      if (lines.length) lines.at(-1).text+='\n'+line;
      continue;
    }
    const row=records[lines.length];
    if (!row || !asTime(row.timestamp) || asTime(row.timestamp)!==asTime(match[1])) return;
    lines.push({sender:match[2],text:match[3]});
  }
  if (lines.length!==records.length) return;
  for (const [i,row] of records.entries()) {
    if (row.type!=='message_event') continue;
    const who=speakerFor(entry,row.sender);
    if (!who || who!==speakerFor(entry,lines[i].sender)) continue;
    const media=row.display_type || row.message_type;
    if (media==='voip' && !row.call_text) {
      const parsed=MessageDisplay.fromLegacy(lines[i].text);
      if (parsed.mediaType==='voip') row.call_text=MessageDisplay.callText(parsed.text);
    }
    if (!['unknown','link','quote_reply'].includes(media)) continue;
    const reply=MessageDisplay.reply(lines[i].text);
    if (reply && !/XUANWO_META|<\?xml|<(?:msg|appmsg)\b|\0/i.test(reply.text)) {
      records[i]={...row,type:'text',quoted_text:reply.text,quote:reply.quote};
    }
  }
}

function reportRows(entry,records=structuredRows(entry)) {
  if (records.some(r=>r.type==='message_event' && ['unknown','link','quote_reply','voip'].includes(r.display_type || r.message_type))) {
    savedTextDetails(entry,records);
  }
  // 没有结构化记录的老版本，仅接受能与导入数目核对上的单行原文。
  if (!records.length && !entry.aiContext && entry.chatText) {
    const lines = entry.chatText.trim().split(/\r?\n/);
    if (lines.length !== Number(entry.conversation.messageCount)) return [];
    for (const line of lines) {
      const match = /^\[([^\]]+)\]\s+([^:：]+)[:：]\s*(.*)$/.exec(line);
      if (!match || !asTime(match[1])) return [];
      const [,timestamp,sender,text] = match;
      const parsed=MessageDisplay.fromLegacy(text);
      records.push({ref:'m'+(records.length+1),timestamp,sender,
        type:parsed.mediaType?'message_event':'text',message_type:parsed.mediaType,
        call_text:parsed.mediaType==='voip'?parsed.text:'',quoted_text:parsed.text,transcription:parsed.mediaType==='voice'?MessageDisplay.voiceText(parsed.text):''});
    }
  }
  return records.map(row => {
    const speaker = speakerFor(entry, row.sender);
    const side = speaker === '我' ? 'self' : speaker === '对方' ? 'peer' : 'unknown';
    const mediaType=row.type==='text' ? 'unknown' : MessageDisplay.kind(row.display_type || row.message_type);
    const kind = row.type==='text' ? 'text' : mediaType==='voice' ? 'voice' : 'other';
    const reply=kind==='text' ? MessageDisplay.reply(row.quoted_text,row.quote) : null;
    const text = kind==='text' ? (reply?.text || row.quoted_text).trim() :
      mediaType==='voip' ? MessageDisplay.callText(row.call_text,{roomType:row.call_room_type}) :
      kind==='voice' && MessageDisplay.kind(row.message_type)==='voice' ? MessageDisplay.voiceText(row.transcription) : '';
    const at = asTime(row.timestamp);
    return {id:'report-'+row.ref,ref:row.ref,side,kind,text,at,unavailable:!at || (kind==='other' ? !MessageDisplay.selectableMedia(mediaType) : !text),
      ...(reply?{quote:reply.quote}:{}),...(kind==='other'?{mediaType}:{})};
  });
}

function same(a,b) {
  if (a?.kind==='other' && b?.kind==='other' && a.mediaType!=='unknown' && b.mediaType!=='unknown' &&
      a.mediaType && b.mediaType && a.mediaType!==b.mediaType) return false;
  return a && b && a.at===b.at && a.side===b.side && a.kind===b.kind && (a.kind!=='text' ||
    (a.text===b.text && a.quote?.sender===b.quote?.sender && a.quote?.text===b.quote?.text));
}

// 旧报告和当前副本可能用不同方式保存引用回复，导致整段无法对齐。
// 仅对同一私聊、同一人、同一秒在两份记录中都只出现一次的语音复用文字，不补引用编号。
function restoreVoiceText(archive,rows) {
  if (!rows.some(row=>row.kind==='voice' && !row.text)) return rows;
  function uniqueVoices(list) {
    const result=new Map();
    for (const row of list) {
      if (row.kind!=='voice' || !row.at || !['peer','self'].includes(row.side)) continue;
      const key=row.side+'|'+row.at;
      result.set(key,result.has(key)?null:row);
    }
    return result;
  }
  const saved=uniqueVoices(archive);
  const current=uniqueVoices(rows);
  return rows.map(row=>{
    if (row.kind!=='voice' || row.text) return row;
    const key=row.side+'|'+row.at;
    const text=saved.get(key)?.text;
    return text && current.get(key)===row ? {...row,text} : row;
  });
}

// 将当前私聊的尾部与原报告对齐。相同时间的重复消息按顺序逐一匹配。
// 不可靠时放弃引用编号，绝不靠昵称或模糊文本把两段记录拼在一起。
function combine(archive, rows) {
  if (!archive.length || !rows.length) return rows;
  const start = archive.findIndex(r=>same(r,rows[0]));
  if (start===-1) {
    return rows[0].at > archive.at(-1).at && archive.at(-1).at ? archive.concat(rows) : restoreVoiceText(archive,rows);
  }
  const matchLength = Math.min(archive.length-start,rows.length);
  if (start+matchLength < archive.length) return restoreVoiceText(archive,rows);
  for (let i=0;i<matchLength;i++) if (!same(archive[start+i],rows[i])) return restoreVoiceText(archive,rows);
  const merged = rows.map((row,i)=>{
    const old=archive[start+i];
    if (!old) return row;
    const mediaType=row.mediaType && row.mediaType!=='unknown'?row.mediaType:old.mediaType;
    return {...row,ref:old.ref,text:row.text || old.text,...(mediaType?{mediaType}:{})};
  });
  return archive.slice(0,start).concat(merged);
}

function page(rows, before, limit) {
  const end = before ? rows.findIndex(row=>row.id===before) : rows.length;
  if (end < 0) throw new Error('记录已有变化，请刷新后再选。');
  const start = Math.max(0, end-Math.max(1,Math.min(100,Number.isInteger(limit)?limit:50)));
  return {rows:rows.slice(start,end), hasMore:start>0, latestAt:rows.at(-1)?.at || 0};
}

function selectedRows(rows, ids, now) {
  if (!Array.isArray(ids) || !ids.length || ids.length>selectionLimit || new Set(ids).size!==ids.length) {
    throw new Error(`请选择 1 至 ${selectionLimit} 条不同的消息。`);
  }
  const chosen=new Set(ids);
  const selection=[];
  rows.forEach((row,index)=>{if (chosen.has(row.id)) selection.push({row,index});});
  if (selection.length!==ids.length || selection.some(({row})=>row.unavailable || !row.at || row.at>now ||
      !['self','peer'].includes(row.side) || !(row.kind==='text' && row.text || row.kind==='voice' ||
        row.kind==='other' && MessageDisplay.selectableMedia(row.mediaType)))) {
    throw new Error('请选择文字、语音、通话、图片或动画表情。');
  }
  selection.sort((a,b)=>a.row.at-b.row.at || a.index-b.index);
  return selection;
}

function forSelection(rows, ids, now) {
  const selection=selectedRows(rows,ids,now);
  const peers=selection.filter(({row})=>row.side==='peer');
  if (!peers.length) throw new Error('请至少选择一条对方的消息。');
  const first=selection[0], last=peers.at(-1);
  for (let i=1;i<selection.length;i++) {
    selection[i].skippedBefore=Math.max(0,Math.abs(selection[i].index-selection[i-1].index)-1);
  }
  // 自动补充的上下文只取最早一条选中消息之前的内容，跨段不补入中间或后续原话。
  const recent=rows.slice(Math.max(0,first.index-40),first.index)
    .filter(row=>row.at<=first.row.at && !ids.includes(row.id));
  const alreadyReplied=rows.some((row,i)=>row.side==='self' && row.at<=now &&
    (row.at>last.row.at || row.at===last.row.at && i>last.index));
  return {incoming:peers.map(item=>item.row),selection,recent,alreadyReplied};
}

// 两个窗口共享同一份只读补全结果。版本是不可变的，存储层每次提交却会复制对象。
function createRecordView(loadReplies) {
  const cache=new Map();
  const keyOf=entry=>[entry.sessionId,entry.sourceVersionId,entry.recordVersion || ''].join(':');
  function read(entry) {
    const rows=reportRows(entry);
    const patches=cache.get(keyOf(entry))?.patches;
    if (!patches?.size) return rows;
    for (const row of rows) {
      const item=patches.get(row.ref);
      if (!item || item.at!==row.at || item.side!==row.side || row.mediaType!==item.mediaType) continue;
      if (row.mediaType==='voip') {
        row.text=item.text;
        continue;
      }
      Object.assign(row,{kind:'text',text:item.text,quote:item.quote,unavailable:false});
      delete row.mediaType;
    }
    return rows;
  }
  async function prepare(entry) {
    if (!loadReplies || !entry.accountPath || entry.conversation?.type!=='private' ||
        !/quote_reply|voip/.test(entry.aiContext || '')) return;
    const key=keyOf(entry);
    if (cache.has(key)) {
      await cache.get(key).pending;
      return false;
    }
    // 旧版把 1 标成了视频。按同秒、同人、同类型的完整分组核对，不能直接翻转旧标签。
    const records=structuredRows(entry);
    const rows=reportRows(entry,records);
    const needCalls=rows.some((r,i)=>r.mediaType==='voip' && ![0,1].includes(records[i]?.call_room_type));
    const targets=rows.filter(r=>(r.mediaType==='quote_reply' || needCalls && r.mediaType==='voip') &&
        r.at && ['self','peer'].includes(r.side))
      .map(({ref,at,side,mediaType})=>({ref,at,side,mediaType}));
    if (!targets.length) return;
    const slot={patches:new Map()};
    cache.set(key,slot);
    slot.pending=(async()=>{
      try {
        const replies=await loadReplies(entry,targets);
        const expected=new Map(targets.map(r=>[r.ref,r]));
        for (const item of replies) {
          const row=expected.get(item.ref);
          if (!row || row.at!==item.at || row.side!==item.side) continue;
          if (row.mediaType==='voip') {
            const text=MessageDisplay.callText(item.call_text);
            if (!text) continue;
            const index=Number(row.ref.slice(1))-1;
            if ([0,1].includes(records[index]?.call_room_type)) continue;
            const saved=rows[index]?.text || '';
            if (!saved) slot.patches.set(row.ref,{...row,text});
            else {
              // 只更正标签，保留既有状态和时长。详情冲突时不套用另一条通话的类型。
              const label=/^\[(?:语音|视频)通话\]/.exec(text)?.[0];
              const detail=saved.replace(/^\[[^\]]+\]/,'');
              if (!label || (detail && text!==label && text!==label+detail)) continue;
              const corrected=detail ? label+detail : text;
              if (corrected!==saved) slot.patches.set(row.ref,{...row,text:corrected});
            }
            continue;
          }
          if (!item.quote) continue;
          const reply=MessageDisplay.reply(item.text,item.quote);
          if (reply) slot.patches.set(row.ref,{...row,...reply});
        }
      } catch { /* 副本缺失或正在写入时仍可查看旧报告，下一次打开可以重试。 */ }
      if (!slot.patches.size && cache.get(key)===slot) cache.delete(key);
    })();
    await slot.pending;
    return slot.patches.size>0;
  }
  function clear(sessionId) {
    for (const key of cache.keys()) if (!sessionId || key.startsWith(sessionId+':')) cache.delete(key);
  }
  return {prepare,read,clear};
}

module.exports = {reportRows, createRecordView, combine, page, selectedRows, forSelection, selectionLimit};
