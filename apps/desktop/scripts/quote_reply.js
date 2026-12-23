'use strict';

const MessageDisplay = require('../renderer/message_display');

// 结构化记录中的正文只属于发言人，引用仅在纯文本导出时拼到末尾。
function formatReply(text, quote) {
  return quote ? text + '(#引用-' + quote.sender + '：' + quote.text + ')' : text;
}

function splitReply(text) {
  return MessageDisplay.reply(text) || {text};
}

function messageReply(message) {
  const {extra, content} = message;
  if (extra?.kind === 'quote_reply') {
    const text = typeof extra.replyText === 'string' ? extra.replyText.trim() : '';
    if (!text) return MessageDisplay.reply(content);
    if (/\0|XUANWO_META|<\?xml|<(?:msg|appmsg|xml)\b/i.test(text)) return null;
    const sender = extra.quotedSenderName || extra.quotedDisplayName;
    // 只取文字原文或已解析的媒体摘要，避免把 XML、账号、媒体原始内容传入画像。
    const original = Number(extra.quotedType) === 1 && typeof extra.quotedContent === 'string'
      ? extra.quotedContent : '';
    const legacy = !original && !extra.quotedPreview ? MessageDisplay.reply(content) : null;
    if (legacy?.text===text) return legacy;
    const quote = {sender:sender === extra.quotedFrom ? '未知' : sender, text:original || extra.quotedPreview};
    return MessageDisplay.reply(text,quote) || MessageDisplay.reply(text,{sender:quote.sender,text:'[引用内容不可用]'});
  }
  // 旧版纯文本或已丢失 extra 的引用。文件、链接等事件不按文本解析。
  if (typeof content !== 'string' || (!content.includes('↪') && !content.includes('(#引用-'))) return null;
  if (!(Number(message.type) === 1 || message.type === 'text' || message.typeName === 'text' ||
      MessageDisplay.mediaType(message) === 'quote_reply')) return null;
  return MessageDisplay.reply(content);
}

// 外层负责核对时间、身份和消息顺序。旧版只有引用占位时，允许补齐为真实的引用回复。
function matchesRecord(old, row) {
  if (old.type==='message_event' && (old.display_type || old.message_type)==='quote_reply' &&
      row.type==='text' && row.quoted_text?.trim() && row.quote?.text) return true;
  if (old.type!==row.type || old.message_type!==row.message_type) return false;
  if (old.type!=='text') return old.quoted_text===row.quoted_text;
  if (!old.quote && !row.quote && old.quoted_text===row.quoted_text) return true;
  const a=old.quote ? {text:old.quoted_text,quote:old.quote} : splitReply(old.quoted_text);
  const b=row.quote ? {text:row.quoted_text,quote:row.quote} : splitReply(row.quoted_text);
  return a.text===b.text && a.quote?.text===b.quote?.text && a.quote?.sender===b.quote?.sender;
}

module.exports = {formatReply, splitReply, messageReply, matchesRecord};
