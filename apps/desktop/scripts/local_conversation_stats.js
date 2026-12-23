'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;
const RESPONSE_LIMIT_MS = DAY_MS;
const TEXT_MESSAGE_TYPES = new Set(['text', 'plain', 'plain_text', 'text_message', 'message']);
const TRANSFER_MESSAGE_TYPES = new Set(['transfer', 'wechat_transfer', 'transaction', 'payment']);
const KNOWN_MESSAGE_TYPES = new Set([
  ...TEXT_MESSAGE_TYPES,
  'image', 'voice', 'video', 'link', 'sticker', 'file', 'location', 'emoji', 'system', 'unknown',
  ...TRANSFER_MESSAGE_TYPES,
]);
const MEDIA_TYPES = ['image', 'voice', 'link', 'sticker'];
const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"'`]+/iu;
const EMOTION_PATTERNS = {
  positive: [
    '\u5f00\u5fc3', '\u9ad8\u5174', '\u559c\u6b22', '\u8c22\u8c22', '\u597d\u68d2', '\u54c8\u54c8',
    '\u563b\u563b', '\u7231\u4f60', '\u60f3\u4f60', '\u987a\u5229', '\u6536\u5230',
  ],
  negative: [
    '\u96be\u8fc7', '\u5931\u671b', '\u751f\u6c14', '\u62b1\u6b49', '\u62c5\u5fc3', '\u59d4\u5c48',
    '\u4f24\u5fc3', '\u7126\u8651', '\u8ba8\u538c', '\u7d2f', '\u4e0d\u60f3', '\u65e0\u804a',
  ],
  conflict: [
    '\u5435', '\u751f\u6c14', '\u4e0d\u6ee1', '\u8bef\u4f1a', '\u522b\u7406', '\u7b97\u4e86', '\u4e3a\u4ec0\u4e48\u4e0d',
    '\u4f60\u600e\u4e48\u56de\u4e8b', '\u65e0\u8bed',
  ],
  repair: [
    '\u5bf9\u4e0d\u8d77', '\u62b1\u6b49', '\u539f\u8c05', '\u522b\u751f\u6c14', '\u548c\u597d',
    '\u6211\u7406\u89e3', '\u6211\u4eec\u89e3\u91ca', '\u4e0b\u6b21',
  ],
};

function finiteNumber(value) {
  if (value == null || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function round1(value) {
  const number = finiteNumber(value);
  return number == null ? null : Math.round(number * 10) / 10;
}

function percentage(numerator, denominator) {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return round1((numerator / denominator) * 100);
}

function pairedPercentages(mine, other) {
  const total = Number(mine) + Number(other);
  if (!Number.isFinite(total) || total <= 0) return { mine: null, other: null };
  const minePercentage = percentage(mine, total);
  return {
    mine: minePercentage,
    other: minePercentage == null ? null : round1(100 - minePercentage),
  };
}

function parseTimestamp(value) {
  if (value == null || value === '') return null;
  const numeric = finiteNumber(value);
  if (numeric != null) {
    const milliseconds = Math.abs(numeric) < 1e12 ? numeric * 1000 : numeric;
    return Number.isFinite(milliseconds) ? milliseconds : null;
  }
  const milliseconds = Date.parse(String(value));
  return Number.isFinite(milliseconds) ? milliseconds : null;
}

function localDateKey(milliseconds) {
  const date = new Date(milliseconds);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function dateSerial(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function countLongestStreak(dateKeys) {
  const serials = [...new Set(dateKeys.map(dateSerial).filter((value) => value != null))].sort((a, b) => a - b);
  if (!serials.length) return null;
  let longest = 1;
  let current = 1;
  for (let index = 1; index < serials.length; index += 1) {
    if (serials[index] - serials[index - 1] === DAY_MS) current += 1;
    else current = 1;
    longest = Math.max(longest, current);
  }
  return longest;
}

function firstMessageField(message, fields) {
  for (const field of fields) {
    const value = message?.[field];
    if (value != null && String(value).trim()) return value;
  }
  return '';
}

function firstNestedField(source, fields) {
  if (!source || typeof source !== 'object') return '';
  for (const field of fields) {
    const value = source?.[field];
    if (value != null && String(value).trim()) return value;
  }
  return '';
}

function messageTypeOf(message) {
  return String(firstMessageField(message, ['type', 'messageType', 'message_type']) || 'unknown').trim().toLowerCase();
}

function messageSubtypeOf(message) {
  return String(firstMessageField(message, ['subtype', 'messageSubtype', 'message_subtype']) || '').trim().toLowerCase();
}

function isTransferMessage(message) {
  return TRANSFER_MESSAGE_TYPES.has(messageTypeOf(message)) || TRANSFER_MESSAGE_TYPES.has(messageSubtypeOf(message));
}

function textOf(message) {
  if (!isTextMessage(message)) return '';
  const value = firstMessageField(message, ['displayText', 'display_text', 'content', 'text']);
  return typeof value === 'string' ? value.trim() : '';
}

function isReadableText(message) {
  if (!isTextMessage(message)) return false;
  const text = textOf(message);
  return Boolean(text) && !/^\[(?:图片|语音|视频|链接|表情|文件|通话|位置|image|voice|video|link|sticker|file|call|location)\]$/iu.test(text);
}

function isTextMessage(message) {
  return TEXT_MESSAGE_TYPES.has(messageTypeOf(message)) && !isTransferMessage(message);
}

function hasStableUrl(text) {
  return URL_PATTERN.test(String(text || ''));
}

function messageIdentityCandidates(message) {
  const candidates = [
    firstMessageField(message, ['sender_id', 'senderId', 'sender', 'from', 'wxid', 'senderWxid', 'sender_wxid']),
    firstMessageField(message, ['accountWxid', 'account_wxid', 'accountId', 'account_id']),
    firstMessageField(message, ['participant_id', 'participantId', 'participantWxid', 'participant_wxid']),
    firstNestedField(message?.participant, ['wxid', 'sender_id', 'senderId', 'id', 'accountWxid', 'account_wxid', 'role']),
    firstNestedField(message?.sender, ['wxid', 'sender_id', 'senderId', 'id', 'accountWxid', 'account_wxid', 'role']),
    firstNestedField(message?.participantInfo, ['wxid', 'sender_id', 'senderId', 'id', 'accountWxid', 'account_wxid', 'role']),
    firstNestedField(message?.metadata?.participant, ['wxid', 'sender_id', 'senderId', 'id', 'accountWxid', 'account_wxid', 'role']),
    firstNestedField(message?.metadata?.sender, ['wxid', 'sender_id', 'senderId', 'id', 'accountWxid', 'account_wxid', 'role']),
  ].map((value) => String(value || '').trim()).filter(Boolean);
  return [...new Set(candidates)];
}

function containsAny(text, patterns) {
  const value = String(text || '');
  return patterns.some((pattern) => value.includes(pattern));
}

function senderSide(message, mySenderId, otherSenderId) {
  const senderId = String(firstMessageField(message, ['sender_id', 'senderId', 'sender', 'from', 'wxid', 'senderWxid', 'sender_wxid']) || '').trim();
  const accountWxid = String(firstMessageField(message, ['accountWxid', 'account_wxid', 'accountId', 'account_id']) || '').trim();
  const participant = isPlainObject(message?.participant) ? message.participant : isPlainObject(message?.participantInfo) ? message.participantInfo : null;
  const participantRole = String(firstNestedField(participant, ['role', 'side', 'type', 'relation']) || '').trim().toLowerCase();
  const participantWxid = String(firstNestedField(participant, ['wxid', 'sender_id', 'senderId', 'id', 'accountWxid', 'account_wxid']) || '').trim();
  const candidateIds = messageIdentityCandidates(message);
  if (mySenderId && (senderId === mySenderId || accountWxid === mySenderId || participantWxid === mySenderId || candidateIds.includes(mySenderId))) return 'mine';
  if (otherSenderId && (senderId === otherSenderId || accountWxid === otherSenderId || participantWxid === otherSenderId || candidateIds.includes(otherSenderId))) return 'other';
  if (participantRole === 'me' || participantRole === 'self' || participantRole === 'mine') return 'mine';
  if (participantRole === 'other' || participantRole === 'them' || participantRole === 'partner') return 'other';
  return 'unknown';
}

function messageTypeIsReliable(message) {
  const type = messageTypeOf(message);
  return KNOWN_MESSAGE_TYPES.has(type) && type !== 'unknown';
}

function getPercentile(values, percentile) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * percentile) - 1));
  return round1(sorted[index]);
}

function getMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return round1(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}

function countEmojiCodePoints(text) {
  let count = 0;
  for (const character of Array.from(text)) {
    if (/\p{Extended_Pictographic}/u.test(character)) count += 1;
  }
  return count;
}

function looksLikeQuestion(text) {
  return /[?？]/u.test(text) || /(?:吗|嘛|么|呢|如何|怎么|为什么|是否|能不能|有没有)[^。！？!?]*[。！？!?]?$/.test(text);
}

function extractMoneyAmounts(text) {
  const values = [];
  const pattern = /(?:¥|￥|\$|USD|RMB|人民币)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:元|块|美元|美金)/giu;
  for (const match of text.matchAll(pattern)) {
    const value = finiteNumber(match[1] || match[2]);
    if (value != null) values.push(value);
  }
  return values;
}

function calculateTurns(messages, mySenderId, otherSenderId) {
  const timed = messages
    .map((message, index) => ({
      message,
      index,
      timestamp: parseTimestamp(message.timestamp),
      side: senderSide(message, mySenderId, otherSenderId),
    }))
    .filter((item) => item.timestamp != null)
    .sort((a, b) => a.timestamp - b.timestamp || a.index - b.index);
  const turns = [];
  for (const item of timed) {
    const previous = turns[turns.length - 1];
    if (previous && previous.side === item.side) {
      previous.lastTimestamp = item.timestamp;
      previous.messageCount += 1;
    } else {
      turns.push({
        side: item.side,
        firstTimestamp: item.timestamp,
        lastTimestamp: item.timestamp,
        messageCount: 1,
      });
    }
  }
  return { timed, turns };
}

function calculateResponseMetrics(messages, mySenderId, otherSenderId) {
  const { turns } = calculateTurns(messages, mySenderId, otherSenderId);
  const responseMinutes = { mine: [], other: [] };
  const replyCounts = { mine: 0, other: 0 };
  const turnCounts = { mine: 0, other: 0 };
  const unansweredCounts = { mine: 0, other: 0 };

  for (let index = 0; index < turns.length; index += 1) {
    const current = turns[index];
    if (current.side !== 'mine' && current.side !== 'other') continue;
    turnCounts[current.side] += 1;
    const next = turns[index + 1];
    const opposite = current.side === 'mine' ? 'other' : 'mine';
    const delta = next && next.side === opposite
      ? next.firstTimestamp - current.lastTimestamp
      : null;
    if (delta != null && delta >= 0 && delta <= RESPONSE_LIMIT_MS) {
      responseMinutes[opposite].push(delta / 60000);
      replyCounts[opposite] += 1;
    } else {
      unansweredCounts[current.side] += 1;
    }
  }

  const limitations = [
    '连续同一发送者消息先合并为一个 turn，再计算回复。',
    '只统计有有效时间戳的非系统消息；相邻间隔超过 24 小时不计入普通回复时长。',
    `有效回复样本：你 ${responseMinutes.mine.length}，对方 ${responseMinutes.other.length}。`,
  ];
  return {
    my_reply_rate_percentage: percentage(replyCounts.mine, turnCounts.other),
    other_reply_rate_percentage: percentage(replyCounts.other, turnCounts.mine),
    my_median_response_minutes: getMedian(responseMinutes.mine),
    other_median_response_minutes: getMedian(responseMinutes.other),
    my_p90_response_minutes: getPercentile(responseMinutes.mine, 0.9),
    other_p90_response_minutes: getPercentile(responseMinutes.other, 0.9),
    my_unanswered_message_rate_percentage: percentage(unansweredCounts.mine, turnCounts.mine),
    other_unanswered_message_rate_percentage: percentage(unansweredCounts.other, turnCounts.other),
    response_sample_size: {
      my: responseMinutes.mine.length,
      other: responseMinutes.other.length,
    },
    limitations,
  };
}

function calculateSilenceMetrics(messages) {
  const { timed } = calculateTurns(messages, '', '');
  if (!timed.length) {
    return {
      silence_episode_count: null,
      longest_silence_hours: null,
    };
  }
  const gaps = [];
  for (let index = 1; index < timed.length; index += 1) {
    const hours = (timed[index].timestamp - timed[index - 1].timestamp) / 3600000;
    if (hours > 24) gaps.push(hours);
  }
  return {
    silence_episode_count: gaps.length,
    longest_silence_hours: gaps.length ? round1(Math.max(...gaps)) : 0,
  };
}

function convertScoresToShares(myScore, otherScore) {
  const mine = finiteNumber(myScore);
  const other = finiteNumber(otherScore);
  if (mine == null || other == null || mine < 0 || mine > 100 || other < 0 || other > 100) {
    return { my_share: null, other_share: null };
  }
  const total = mine + other;
  if (total <= 0) return { my_share: null, other_share: null };
  const myShare = Math.round((mine / total) * 100);
  return { my_share: myShare, other_share: 100 - myShare };
}

function calculateLocalConversationStats({ messages = [], my_sender_id = '', other_sender_id = '', calculated_at = new Date().toISOString() } = {}) {
  const input = Array.isArray(messages) ? messages : [];
  const mySenderId = String(my_sender_id || '').trim();
  const otherSenderId = String(other_sender_id || '').trim();
  const nonSystem = input.filter((message) => messageTypeOf(message) !== 'system');
  const excludedMessageCount = input.length - nonSystem.length;
  const counts = { mine: 0, other: 0, unknown: 0 };
  const activeDays = { mine: new Set(), other: new Set(), all: new Set() };
  const textLengths = { mine: [], other: [] };
  const readableText = { mine: [], other: [] };
  const emotionCounts = {
    mine: { positive: 0, negative: 0 },
    other: { positive: 0, negative: 0 },
    conflict: 0,
    repair: 0,
  };
  let validTimestampCount = 0;
  let firstDate = null;
  let lastDate = null;
  let totalMoney = { mine: 0, other: 0 };
  let moneyMentions = { mine: 0, other: 0 };
  const currencies = new Set();

  // The report range describes the exported conversation, while message and
  // interaction metrics intentionally exclude system events.
  for (const message of input) {
    const timestamp = parseTimestamp(message?.timestamp);
    if (timestamp == null) continue;
    validTimestampCount += 1;
    const dateKey = localDateKey(timestamp);
    if (!dateKey) continue;
    if (!firstDate || dateKey < firstDate) firstDate = dateKey;
    if (!lastDate || dateKey > lastDate) lastDate = dateKey;
  }

  for (const message of nonSystem) {
    const side = senderSide(message, mySenderId, otherSenderId);
    counts[side] += 1;
    const timestamp = parseTimestamp(message?.timestamp);
    if (timestamp != null) {
      const dateKey = localDateKey(timestamp);
      if (dateKey) {
        activeDays.all.add(dateKey);
        activeDays[side]?.add(dateKey);
      }
    }
    if (isReadableText(message) && (side === 'mine' || side === 'other')) {
      const text = textOf(message);
      const length = Array.from(text).length;
      textLengths[side].push(length);
      readableText[side].push(text);
      if (containsAny(text, EMOTION_PATTERNS.positive)) emotionCounts[side].positive += 1;
      if (containsAny(text, EMOTION_PATTERNS.negative)) emotionCounts[side].negative += 1;
      if (containsAny(text, EMOTION_PATTERNS.conflict)) emotionCounts.conflict += 1;
      if (containsAny(text, EMOTION_PATTERNS.repair)) emotionCounts.repair += 1;
      const amounts = extractMoneyAmounts(text);
      totalMoney[side] += amounts.reduce((sum, amount) => sum + amount, 0);
      moneyMentions[side] += amounts.length;
      if (amounts.length) {
        if (/(?:¥|￥|元|块|RMB|人民币)/iu.test(text)) currencies.add('CNY');
        if (/(?:\$|USD|美元|美金)/iu.test(text)) currencies.add('USD');
      }
    }
  }

  const total = nonSystem.length;
  const validBoth = counts.mine + counts.other;
  const hasReadableText = readableText.mine.length + readableText.other.length > 0;
  const messagePercentages = pairedPercentages(counts.mine, counts.other);
  const dateSpanDays = firstDate && lastDate
    ? Math.floor((dateSerial(lastDate) - dateSerial(firstDate)) / DAY_MS) + 1
    : null;
  const localStats = {
    conversation: {
      message_stats: {
        total,
        mine: counts.mine,
        other: counts.other,
        unknown: counts.unknown,
        excluded_message_count: excludedMessageCount,
        my_message_percentage: messagePercentages.mine,
        other_message_percentage: messagePercentages.other,
      },
      data_quality: {
        timestamp_coverage_percentage: percentage(validTimestampCount, input.length),
        sender_identification_percentage: percentage(validBoth, input.length),
        text_coverage_percentage: percentage(readableText.mine.length + readableText.other.length, total),
        excluded_message_count: excludedMessageCount,
        date_range: firstDate && lastDate ? { start: firstDate, end: lastDate } : null,
        limitations: [
          '统计仅使用当前选择范围内的标准化消息。',
          '沉默间隔只表示记录范围内相邻消息之间的时间差，不代表记录开始前或结束后的状态。',
        ],
      },
    },
    metrics: {
      activity: {
        date_span_days: dateSpanDays,
        my_message_percentage: messagePercentages.mine,
        other_message_percentage: messagePercentages.other,
        my_active_days: activeDays.mine.size || (dateSpanDays == null ? null : 0),
        other_active_days: activeDays.other.size || (dateSpanDays == null ? null : 0),
        shared_active_days: [...activeDays.mine].filter((date) => activeDays.other.has(date)).length || (dateSpanDays == null ? null : 0),
        active_day_coverage_percentage: percentage(activeDays.all.size, dateSpanDays),
        longest_active_streak_days: countLongestStreak([...activeDays.all]),
        my_average_chars: textLengths.mine.length ? round1(textLengths.mine.reduce((sum, value) => sum + value, 0) / textLengths.mine.length) : null,
        other_average_chars: textLengths.other.length ? round1(textLengths.other.reduce((sum, value) => sum + value, 0) / textLengths.other.length) : null,
      },
      response: {
        ...calculateResponseMetrics(nonSystem, mySenderId, otherSenderId),
        ...calculateSilenceMetrics(nonSystem),
      },
      media: null,
      language: {
        my_question_per_100_messages: percentage(readableText.mine.filter(looksLikeQuestion).length, counts.mine),
        other_question_per_100_messages: percentage(readableText.other.filter(looksLikeQuestion).length, counts.other),
        my_emoji_per_100_messages: percentage(readableText.mine.reduce((sum, text) => sum + countEmojiCodePoints(text), 0), counts.mine),
        other_emoji_per_100_messages: percentage(readableText.other.reduce((sum, text) => sum + countEmojiCodePoints(text), 0), counts.other),
      },
      emotion: {
        my_positive_message_count: hasReadableText ? emotionCounts.mine.positive : null,
        other_positive_message_count: hasReadableText ? emotionCounts.other.positive : null,
        my_negative_message_count: hasReadableText ? emotionCounts.mine.negative : null,
        other_negative_message_count: hasReadableText ? emotionCounts.other.negative : null,
        my_positive_message_percentage: percentage(emotionCounts.mine.positive, readableText.mine.length),
        other_positive_message_percentage: percentage(emotionCounts.other.positive, readableText.other.length),
        my_negative_message_percentage: percentage(emotionCounts.mine.negative, readableText.mine.length),
        other_negative_message_percentage: percentage(emotionCounts.other.negative, readableText.other.length),
        conflict_count: hasReadableText ? emotionCounts.conflict : null,
        repair_count: hasReadableText ? emotionCounts.repair : null,
        text_sample_size: {
          my: readableText.mine.length,
          other: readableText.other.length,
        },
        limitations: [
          '\u60c5\u7eea\u8ba1\u6570\u4ec5\u4f7f\u7528\u56fa\u5b9a\u5173\u952e\u8bcd\u89c4\u5219\uff0c\u4e0d\u4ee3\u8868\u5fc3\u7406\u5224\u65ad\uff1b\u4ec5\u626b\u63cf\u53ef\u8bfb\u53d6\u7684\u6587\u672c\u6d88\u606f\u3002',
        ],
      },
      signals: {
        my_explicit_money_amount: moneyMentions.mine ? round1(totalMoney.mine) : null,
        other_explicit_money_amount: moneyMentions.other ? round1(totalMoney.other) : null,
        my_explicit_money_mention_count: hasReadableText ? moneyMentions.mine : null,
        other_explicit_money_mention_count: hasReadableText ? moneyMentions.other : null,
        currency: currencies.size === 1 ? [...currencies][0] : null,
      },
    },
    metadata: {
      source: 'local',
      calculation_version: '1.0',
      calculated_at: String(calculated_at || new Date().toISOString()),
    },
  };

  const mediaReliable = total > 0 && nonSystem.every(messageTypeIsReliable);
  if (mediaReliable) {
    const media = {};
    for (const type of MEDIA_TYPES) {
      const key = type === 'image' ? 'image' : type;
      const countMedia = (side) => nonSystem.filter((message) => {
        if (senderSide(message, mySenderId, otherSenderId) !== side) return false;
        const messageType = messageTypeOf(message);
        if (messageType === type) return true;
        return type === 'link' && messageType === 'text' && isReadableText(message) && hasStableUrl(textOf(message));
      }).length;
      const myCount = countMedia('mine');
      const otherCount = countMedia('other');
      media[`my_${key}_message_count`] = myCount;
      media[`other_${key}_message_count`] = otherCount;
      media[`my_${key}_message_percentage`] = percentage(myCount, counts.mine);
      media[`other_${key}_message_percentage`] = percentage(otherCount, counts.other);
    }
    localStats.metrics.media = media;
  }

  return localStats;
}

function summarizeLocalConversationStats(localStats, { sourceMessageCount = null, calculatedAt = new Date().toISOString() } = {}) {
  const messageStats = localStats?.conversation?.message_stats || {};
  const quality = localStats?.conversation?.data_quality || {};
  const finiteOrNull = (value) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : null;
  };
  const nonSystemMessageCount = finiteOrNull(messageStats.total);
  const systemMessageCount = finiteOrNull(messageStats.excluded_message_count) || 0;
  const exportedMessageCount = finiteOrNull(sourceMessageCount);
  const totalMessages = exportedMessageCount ?? (
    nonSystemMessageCount == null ? null : nonSystemMessageCount + systemMessageCount
  );
  const mineMessages = finiteOrNull(messageStats.mine);
  const otherMessages = finiteOrNull(messageStats.other);
  const unknownSenderMessageCount = finiteOrNull(messageStats.unknown);
  return {
    source: 'local',
    calculationVersion: String(localStats?.metadata?.calculation_version || '1.0'),
    calculatedAt: String(calculatedAt || localStats?.metadata?.calculated_at || new Date().toISOString()),
    totalMessages,
    nonSystemMessageCount,
    systemMessageCount,
    mineMessages,
    otherMessages,
    unknownSenderMessageCount,
    recognizedSenderMessageCount: mineMessages == null || otherMessages == null ? null : mineMessages + otherMessages,
    myMessagePercentage: finiteOrNull(messageStats.my_message_percentage),
    otherMessagePercentage: finiteOrNull(messageStats.other_message_percentage),
    timestampCoveragePercentage: finiteOrNull(quality.timestamp_coverage_percentage),
    senderIdentificationPercentage: finiteOrNull(quality.sender_identification_percentage),
    dateRange: quality.date_range && typeof quality.date_range === 'object'
      ? {
        start: String(quality.date_range.start || '').trim() || null,
        end: String(quality.date_range.end || '').trim() || null,
      }
      : null,
  };
}

module.exports = {
  calculateLocalConversationStats,
  summarizeLocalConversationStats,
  convertScoresToShares,
  parseTimestamp,
  localDateKey,
};
