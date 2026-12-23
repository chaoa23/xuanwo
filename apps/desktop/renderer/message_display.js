'use strict';

// 导入预览、聊天依据、军师和补录共用同一套微信消息标签。只显示已知类型，不显示原始消息包。
const MessageDisplay = (() => {
  const labels = {
    voice:'语音消息', image:'图片', sticker:'动画表情', video:'视频', voip:'通话',
    file:'文件', link:'链接', card:'名片', location:'位置', miniprogram:'小程序',
    chat_record:'聊天记录', quote_reply:'引用消息', note:'笔记', music:'音乐',
    redpacket:'红包', transfer:'转账', revoke:'消息已撤回', system:'系统消息', appmsg:'应用消息',
  };
  const aliases = new Map(Object.entries(labels).map(([name, label]) => [label, name]));
  for (const [name, names] of Object.entries({
    voip:['语音通话','视频通话','call'], sticker:['emoji','表情','贴纸','表情消息'], voice:['语音'], image:['图片消息'], video:['视频消息'],
    revoke:['撤回'], transfer:['转账消息'], redpacket:['红包消息','redpacket_msg'],
  })) for (const alias of names) aliases.set(alias, name);
  const rawKinds = {3:'image',34:'voice',42:'card',43:'video',47:'sticker',48:'location',
    49:'link',50:'voip',62:'video',10000:'system',10002:'revoke'};
  const apps = {3:'music',5:'link',6:'file',19:'chat_record',24:'note',33:'miniprogram',
    36:'miniprogram',57:'quote_reply',74:'file',2000:'transfer',2001:'redpacket'};

  function kind(value) {
    const key = String(value ?? '').trim().toLowerCase();
    if (Object.hasOwn(labels, key)) return key;
    if (aliases.has(key)) return aliases.get(key);
    const code = /^(?:type_)?(\d{1,19})$/.exec(key);
    if (!code) return 'unknown';
    const packed = BigInt(code[1]);
    const type = Number(BigInt.asUintN(32, packed));
    if (type === 49 && apps[packed >> 32n]) return apps[packed >> 32n];
    return rawKinds[type] || 'unknown';
  }

  function mediaType(message) {
    const raw = message.type ?? message.rawType;
    const declared = message.messageType || message.typeName || message.type_name;
    if (Number(raw) === 1 || declared === 'text' || raw === 'text') return 'unknown';
    const type = kind(raw);
    const base = type === 'unknown' ? kind(declared) : type;
    const extra = message.extra;
    if (base === 'link' || base === 'appmsg') {
      const specific = kind(declared);
      if (specific !== 'unknown' && specific !== 'link' && specific !== 'appmsg') return specific;
      if (Object.hasOwn(apps, extra?.appType)) return apps[extra.appType];
      const subtype = kind(extra?.kind);
      if (subtype !== 'unknown' && subtype !== 'voice') return subtype;
    }
    return base === 'unknown' ? kind(extra?.kind) : base;
  }

  function voiceText(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim();
    if (!text || /XUANWO_META|<\?xml|<(?:msg|voicemsg|appmsg)\b|\0/i.test(text)) return '';
    const old = /^\[语音[：:]([\s\S]*)\]$/.exec(text);
    return (old ? old[1] : text.replace(/^(?:\[语音消息\]|【语音消息】|\[语音(?: [\d.]+s)?\])\s*/, '')).trim();
  }

  // 只显示微信明确给出的状态或时长。发言人并不能证明是谁挂断或拒接。
  function callText(value, extra={}) {
    const raw=typeof value==='string'?value.trim():'';
    // 保留显式的 0，不能把缺失字段、null 或空字符串当成视频通话。
    const room=extra?.roomType;
    const explicit=source=>typeof source==='string' && /^\[?((?:语音|视频)通话)/.exec(source.trim())?.[1];
    const label=room===1 || room==='1' ? '语音通话' : room===0 || room==='0' ? '视频通话' :
      explicit(extra?.voipText) || explicit(raw) || '通话';
    const prefix='['+label+']';
    const seconds=Number(extra?.duration);
    const pad=n=>String(n).padStart(2,'0');
    function duration(total) {
      const hours=Math.floor(total/3600);
      return prefix+' 时长 '+(hours?pad(hours)+':':'')+pad(Math.floor(total/60)%60)+':'+pad(total%60);
    }
    for (const source of [extra?.voipText,raw]) {
      if (typeof source!=='string' || source.length>100) continue;
      const text=source.trim().replace(/^\[(?:(?:语音|视频)?通话|voip)\]\s*/i,'')
        .replace(/^(?:语音|视频)?通话\s*/,'').replace(/[\s。]+$/,'');
      const time=/^(?:(?:已接通|时长|Duration)\s*[:：]?\s*)?\(?(\d{1,4}):([0-5]\d)(?::([0-5]\d))?\)?$/i.exec(text);
      if (time) {
        const total=time[3]===undefined ? +time[1]*60 + +time[2] :
          +time[1]*3600 + +time[2]*60 + +time[3];
        if (total>0) return duration(total);
      }
      if (/^(?:对方|你|我|您)?(?:已)?(?:拒绝|拒接|取消|挂断|未接听|未接|无应答|未应答|无人接听|忙线中?|正在通话中|暂时无法接听)(?:了(?:你|对方)?的?(?:语音|视频)?(?:通话|邀请)?)?$/.test(text) ||
          /^已在其[他它]设备(?:上)?(?:接听|拒绝|取消)$/.test(text)) {
        return prefix+' '+text;
      }
    }
    if (Number.isSafeInteger(seconds) && seconds>0 && seconds<=9999*3600) return duration(seconds);
    return label==='通话'?'':prefix;
  }

  function describe(type, value) {
    const key = kind(type);
    if (key === 'unknown') return '[其他消息]';
    if (key==='voip') return callText(value) || '[通话]';
    const text = key === 'voice' ? voiceText(value) : '';
    return '[' + labels[key] + ']' + (text ? ' ' + text : '');
  }

  // 仅在旧版纯文本导出中识别完整标记。普通聊天中的表情字符和方括号原样保留。
  function fromLegacy(value) {
    const raw = value.replace(/<XUANWO_META\b[^>]*>[\s\S]*?(?:<\/XUANWO_META\s*>|$)/gi, '')
      .replace(/<\/?XUANWO_META\b[^>]*>/gi, '').trim();
    const event = (mediaType, transcript) => ({mediaType, text:describe(mediaType, transcript)});
    if (/^\[XUANWO_META\b/i.test(raw)) {
      const marker = /^\[XUANWO_META\s+v=1\s+type=([\w-]+)\s+subtype=[\w-]+\s+metadata=([A-Za-z0-9_-]+)(={0,2})\](?:\s.*)?$/.exec(raw);
      if (!marker) return event('unknown');
      const remainder = marker[2].length % 4;
      if (remainder === 1 || (marker[3] && marker[3].length !== (4 - remainder) % 4)) return event('unknown');
      return event(kind(marker[1]));
    }
    if (/<\/?[a-z][\w:.-]*(?:\s[^>]*)?\/?>|<\?xml\b[^>]*\?>/i.test(raw)) return event('unknown');
    if (/^\[语音[：:][\s\S]*\]$/.test(raw) || /^(?:\[语音消息\]|【语音消息】)(?:\s|$)/.test(raw)) {
      return event('voice', raw);
    }
    if (/^\[(?:(?:语音|视频)?通话|voip)\](?:\s|$)/i.test(raw)) return event('voip',raw);
    const marker = /^\[([^\]\r\n]{1,40})\]$/.exec(raw)?.[1].trim();
    if (marker && !/^\d+$/.test(marker)) {
      const type = kind(marker);
      if (type !== 'unknown' || /^(?:type_\d+|消息|非文字消息|非文本消息|其他消息)$/i.test(marker)) return event(type);
      if (/^语音 [\d.]+s$/.test(marker)) return event('voice');
      if (/^视频 \d+s$/.test(marker)) return event('video');
    }
    return {mediaType:'', text:raw};
  }

  // 结构化引用优先。旧文本只识别带姓名、内容和完整分隔符的消息，避免拆开普通括号。
  function reply(text, quote) {
    if (typeof text !== 'string' || !text.trim()) return null;
    if (!quote) {
      const match = /(\r?\n↪[ \t]*|\(#引用-)([^：:\r\n]{1,128})[：:]/.exec(text);
      if (!match || !match[2].trim()) return null;
      const inline = match[1] === '(#引用-';
      const tail = text.slice(match.index + match[0].length).trimEnd();
      if (inline && !tail.endsWith(')')) return null;
      quote = {sender:match[2], text:inline ? tail.slice(0, -1) : tail};
      text = text.slice(0, match.index).trimEnd();
    }
    const packet = /XUANWO_META|<\?xml|<!\[CDATA\[|<\/?(?:xml|msg|appmsg|refermsg|voicemsg|videomsg|emoji|img|location)\b|\0/i;
    const value = typeof quote.text === 'string' ? quote.text.trim() : '';
    if (!text || !value || packet.test(value)) return null;
    let sender = typeof quote.sender === 'string' ? quote.sender.trim() : '';
    if (!sender || /[\r\n]|^wxid_|@chatroom$/i.test(sender) || packet.test(sender)) sender = '未知';
    return {text, quote:{sender, text:value}};
  }

  const selectableMedia=type=>['voip','image','sticker'].includes(type);
  // 聊聊正文和尾部协议共用解析规则。不要把它应用于用户输入或微信原话。
  // 兼容模型给尖括号加空格、全角标点、Markdown 转义和 HTML 实体。
  const metaStart=/\\?(?:[<＜]|&lt;)\s*XUANWO\s*\\?[_＿]\s*META\b/i;
  const metaSuffix=/^\s*\\?(?:[>＞]|&gt;)([\s\S]*?)\\?(?:[<＜]|&lt;)\s*\/\s*XUANWO\s*\\?[_＿]\s*META\s*\\?(?:[>＞]|&gt;)\s*$/i;
  function chatBody(text,streaming=false) {
    const start=text.search(metaStart);
    if (start>=0) return text.slice(0,start);
    if (!streaming) return text;
    // 跨帧时只暂留仍可能拼成标记的部分，普通比较符等在下一帧立即放行。
    const tail=/\\?(?:[<＜]|&lt;|&(?:l|lt)?$)[\s\\_＿a-z]*$/i.exec(text);
    if (!tail) return text.endsWith('\\') ? text.slice(0,-1) : text;
    const prefix=tail[0].replace(/^\\?(?:[<＜]|&l?t?;?)/i,'').replace(/[\s\\]/g,'').replace('＿','_');
    return 'XUANWO_META'.startsWith(prefix.toUpperCase()) ? text.slice(0,tail.index) : text;
  }
  function chatEnvelope(text) {
    const open=metaStart.exec(text);
    if (!open) return {body:text.trim()};
    const body=text.slice(0,open.index).trim();
    const tail=metaSuffix.exec(text.slice(open.index+open[0].length));
    if (tail) {
      try { return {body,meta:JSON.parse(tail[1])}; } catch { /* 元数据损坏时仍保留正文 */ }
    }
    return {body};
  }
  // 只有模型明确换行才分条，长句的视觉折行、空格和标点不改变发送顺序。
  function draftParts(text) {
    return text.split(/[\r\n\u2028\u2029]+/u).map(line=>line.trim()).filter(Boolean);
  }
  return {draftParts, selectionLimit:20, chatBody, chatEnvelope, kind, mediaType, selectableMedia, describe, voiceText, callText, fromLegacy, reply};
})();
if (typeof module !== 'undefined') module.exports = MessageDisplay;
