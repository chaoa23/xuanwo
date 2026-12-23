'use strict';

const MessageDisplay=require('../renderer/message_display');
const {messageReply} = require('./quote_reply');
const TYPE_MAP = { 1: 'text', 3: 'image', 34: 'voice', 43: 'video', 47: 'sticker', 49: 'link', 50: 'voip', 10000: 'system', 10002: 'system' };
const KNOWN_TYPES = new Set([...Object.values(TYPE_MAP), 'transfer', 'redpacket', 'file', 'location', 'revoke', 'unknown']);

function semanticType(message) {
  const declared = String(message.messageType || message.typeName || message.type_name || (typeof message.type === 'string' ? message.type : '')).toLowerCase();
  if (declared === 'emoji') return 'sticker';
  if (KNOWN_TYPES.has(declared)) return declared;
  return TYPE_MAP[Number(message.type ?? message.rawType)] || 'unknown';
}

function normalizeLabel(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// 只有账号目录名可能追加 _cxxxx 或 _xxxx。只将其用于识别，不改动入库的账号标识。
function selfIds(values) {
  const ids = new Set();
  for (const value of values) {
    const id = String(value || '').trim();
    if (!id) continue;
    ids.add(id);
    const base = id.replace(/_(?:c[0-9a-f]+|[0-9a-f]{4,})$/i, '');
    if (base && base !== 'wxid') ids.add(base);
  }
  return ids;
}

function textLabels(messages, txt) {
  if (!txt) return [];
  const fields = [];
  for (const line of txt.split(/\r?\n/)) {
    const match = /^\s*\[([^\]]*)\]\s*([^:]*?):\s?/.exec(line);
    if (!match) continue;
    const row = messages[fields.length];
    // 多行原文中的时间头可能看起来像下一条消息。错位时不用 TXT 判定发言人。
    if (!row || (row.datetime && row.datetime !== match[1])) return [];
    fields.push(match[2].trim());
  }
  return fields;
}

function resolveSenderSides(conversation, options = {}) {
  const rows = conversation.messages || [];
  const me = selfIds([options.selfWxid, conversation.selfWxid, conversation.self_wxid,
    conversation.account_wxid, conversation.accountWxid, conversation.account?.wxid]);
  const peer = String(conversation.username || options.username || conversation.otherWxid || conversation.other_wxid || '').trim();
  const kind = normalizeLabel(conversation.type || conversation.chatType || conversation.chat_type ||
    conversation.conversationType || conversation.conversation_type);
  const direct = !!peer && !peer.endsWith('@chatroom') && ['private', 'direct', 'single'].includes(kind);
  const names = list => new Set(list.map(normalizeLabel).filter(Boolean));
  const myNames = names([options.accountDisplayName, conversation.selfDisplayName, conversation.self_display_name,
    conversation.accountDisplayName, conversation.account_display_name, conversation.accountName,
    conversation.account_name, conversation.account?.displayName, conversation.account?.display_name]);
  const theirNames = names([peer, options.displayName, conversation.displayName, conversation.display_name,
    conversation.otherDisplayName, conversation.other_display_name]);
  const senderId = m => String(m.senderWxid || m.sender_wxid || '').trim();
  const senderName = m => m.senderName || m.sender_name;
  function named(value) {
    if (!value || /^\[?(?:未知|unknown|系统消息|系统)\]?$/.test(value)) return 'unknown';
    const mine = myNames.has(value) || /^(我|me|self|mine)$/.test(value);
    const other = theirNames.has(value) || value === '对方';
    if (mine && other) return 'unknown';
    if (!mine && !other) return '';
    return mine ? 'user' : 'assistant';
  }
  const types = rows.map(semanticType);
  const isSystem = i => types[i] === 'system' || types[i] === 'revoke';
  // 仅一对一、明确见到所选联系人且另一个发言账号唯一时，才可由排除法识别本人的旧别名。
  const ids = new Set();
  if (direct) rows.forEach((row,i) => {
    const id = senderId(row);
    if (id && !isSystem(i)) ids.add(id);
  });
  const paired = ids.has(peer) && ids.size === 2;
  const labels = textLabels(rows, options.txt);
  const aliases = new Map();
  function remember(name, side) {
    const key = normalizeLabel(name);
    if (!key) return;
    aliases.set(key, aliases.has(key) && aliases.get(key) !== side ? 'unknown' : side);
  }
  const sides = rows.map((message,i) => {
    if (isSystem(i)) return 'system';
    const id = senderId(message);
    const flag = message.isSelf ?? message.is_self;
    let side;
    if (id && id === peer) side = 'assistant';
    else if ((id && me.has(id)) || flag === true || flag === 1) side = 'user';
    else if (id && paired) side = 'user';
    if (side) {
      remember(senderName(message),side);
      remember(labels[i],side);
    }
    return side;
  });
  return sides.map((side,i) => {
    if (side) return side;
    const label = normalizeLabel(senderName(rows[i]) || labels[i]);
    const observed = aliases.get(label);
    const declared = named(label);
    if (observed && declared && observed !== declared) return 'unknown';
    return declared || observed || 'unknown';
  });
}

const SIDE_LABELS = {user:'我',assistant:'对方',unknown:'未知',system:'系统消息'};

// 先在整段对话中核对身份，再截取预览。最近 80 条可能只有一个人在说话。
function getPreviewMessages(conversation, options = {}) {
  const rows = conversation.messages || [];
  const sides = resolveSenderSides(conversation, options);
  const start = Math.max(0, rows.length - 80);
  return rows.slice(start).map((message, index) => {
    const side = sides[start + index];
    const reply = messageReply(message);
    if (reply) return {type:'text', side, timestamp:message.datetime || null, sender:SIDE_LABELS[side], ...reply};
    const type = semanticType(message);
    let text = String(message.content || '[' + (message.typeName || message.type_name || '消息') + ']');
    const mediaType=MessageDisplay.mediaType(message);
    if (mediaType==='quote_reply') text=MessageDisplay.describe(mediaType);
    else if (mediaType==='voice') {
      const transcript=message.extra?.transcriptionSource==='whisper-local'?message.extra.transcription:
        (/^\[语音[：:][\s\S]*\]$|^\[语音消息\]\s+/.test(text)?text:'');
      text=MessageDisplay.describe('voice',transcript);
    } else if (mediaType!=='unknown' && (['image','sticker','video'].includes(mediaType) ||
        !message.content || /^\s*<(?:\?xml|msg|xml|appmsg)\b/i.test(text))) {
      text=MessageDisplay.describe(mediaType);
    }
    if (mediaType==='voip') text=(MessageDisplay.callText(message.content,message.extra) || '通话').replace(/^\[通话\]\s*/, '');
    return { type, side, timestamp: message.datetime || null, sender: SIDE_LABELS[side], text,
      ...(mediaType!=='unknown'?{mediaType}:{}) };
  });
}

// 非文本事件只提供结构化类型，标题、支付 XML 等不伪装成用户原话。
function buildAiContext(conversation, txt, sides = resolveSenderSides(conversation, {txt})) {
  return (conversation.messages || []).map((message,index) => {
    const type = semanticType(message);
    const sender = SIDE_LABELS[sides[index]] || '未知';
    const common = { ref: `m${index + 1}`, timestamp: message.datetime || null, sender };
    const reply = messageReply(message);
    if (reply) return JSON.stringify({...common, type:'text', quoted_text:reply.text, quote:reply.quote});
    if (type === 'text') return JSON.stringify({ ...common, type: 'text', quoted_text: String(message.content || '') });
    // 只传入本机语音识别结果，保留事件类型，让模型区分转写与原话。
    const transcript = type === 'voice' && message.extra?.transcriptionSource === 'whisper-local'
      && typeof message.extra.transcription === 'string' ? message.extra.transcription.trim() : '';
    const mediaType=MessageDisplay.mediaType(message);
    const call=mediaType==='voip' && MessageDisplay.callText(message.content,message.extra);
    return JSON.stringify({ ...common, type: 'message_event', message_type: type,
      ...(mediaType!==type && mediaType!=='unknown'?{display_type:mediaType}:{}),
      ...(call ? {call_text:call} : {}),
      ...(mediaType==='voip' && [0,1].includes(message.extra?.roomType) ? {call_room_type:message.extra.roomType} : {}),
      ...(transcript ? { transcription: transcript } : {}) });
  }).join('\n');
}

module.exports = { buildAiContext, semanticType, resolveSenderSides, getPreviewMessages };
