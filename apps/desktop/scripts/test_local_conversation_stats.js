'use strict';

const assert = require('assert/strict');
const {
  calculateLocalConversationStats,
  summarizeLocalConversationStats,
  convertScoresToShares,
} = require('./local_conversation_stats');

function message(id, senderId, timestamp, content, type = 'text') {
  return {
    id,
    sender_id: senderId,
    sender_name: senderId,
    content,
    timestamp,
    message_type: type,
  };
}

function localIso(year, month, day, hour = 0, minute = 0) {
  return new Date(year, month - 1, day, hour, minute).toISOString();
}

function testEmptyAndSystemMessages() {
  const empty = calculateLocalConversationStats({ messages: [], my_sender_id: 'me', other_sender_id: 'you' });
  assert.deepEqual(empty.conversation.message_stats, {
    total: 0,
    mine: 0,
    other: 0,
    unknown: 0,
    excluded_message_count: 0,
    my_message_percentage: null,
    other_message_percentage: null,
  });
  assert.equal(empty.metrics.activity.date_span_days, null);
  assert.equal(empty.metrics.media, null);

  const system = calculateLocalConversationStats({
    messages: [message('s1', '', localIso(2026, 1, 1), 'joined', 'system')],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(system.conversation.message_stats.total, 0);
  assert.equal(system.conversation.message_stats.excluded_message_count, 1);
  assert.equal(system.metrics.emotion.conflict_count, null);
  assert.equal(system.metrics.signals.my_explicit_money_mention_count, null);
}

function testUnknownAndMissingTimestamp() {
  const result = calculateLocalConversationStats({
    messages: [
      message('u1', 'unknown', null, '谁发的'),
      message('m1', 'me', null, '我发的'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.conversation.message_stats.unknown, 1);
  assert.equal(result.conversation.message_stats.my_message_percentage, 100);
  assert.equal(result.metrics.activity.date_span_days, null);
  assert.equal(result.metrics.activity.my_average_chars, 3);
  assert.equal(result.conversation.data_quality.timestamp_coverage_percentage, 0);
}

function testActivityAcrossMonthAndYear() {
  const result = calculateLocalConversationStats({
    messages: [
      message('a', 'me', localIso(2024, 12, 31, 23), '甲'),
      message('b', 'you', localIso(2025, 1, 1, 1), '乙'),
      message('c', 'me', localIso(2025, 1, 3, 1), '丙'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.metrics.activity.date_span_days, 4);
  assert.equal(result.metrics.activity.longest_active_streak_days, 2);
  assert.equal(result.metrics.activity.active_day_coverage_percentage, 75);
}

function testTurnsAndSilenceBoundary() {
  const result = calculateLocalConversationStats({
    messages: [
      message('o1', 'you', localIso(2026, 2, 1, 10), '一'),
      message('o2', 'you', localIso(2026, 2, 1, 10, 5), '二'),
      message('m1', 'me', localIso(2026, 2, 1, 10, 15), '三'),
      message('m2', 'me', localIso(2026, 2, 1, 10, 20), '四'),
      message('o3', 'you', localIso(2026, 2, 1, 10, 30), '五'),
      message('u2', 'unknown', localIso(2026, 2, 2, 10, 30), '正好 24 小时'),
      message('o4', 'you', localIso(2026, 2, 4, 11), '超过 24 小时'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.metrics.response.my_median_response_minutes, 10);
  assert.equal(result.metrics.response.other_median_response_minutes, 10);
  assert.equal(result.metrics.response.my_p90_response_minutes, 10);
  assert.equal(result.metrics.response.other_p90_response_minutes, 10);
  assert.equal(result.metrics.response.silence_episode_count, 1);
  assert.equal(result.metrics.response.longest_silence_hours, 48.5);
}

function testSameTimestampReplyIsValid() {
  const result = calculateLocalConversationStats({
    messages: [
      message('o1', 'you', localIso(2026, 2, 5, 10), '先问'),
      message('m1', 'me', localIso(2026, 2, 5, 10), '马上回'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.metrics.response.my_median_response_minutes, 0);
  assert.equal(result.metrics.response.my_reply_rate_percentage, 100);
}

function testMediaAndLanguage() {
  const result = calculateLocalConversationStats({
    messages: [
      message('t1', 'me', localIso(2026, 3, 1), '你好吗?🙂'),
      message('i1', 'me', localIso(2026, 3, 1, 1), null, 'image'),
      message('v1', 'you', localIso(2026, 3, 1, 2), null, 'voice'),
      message('l1', 'you', localIso(2026, 3, 1, 3), '链接', 'link'),
      message('s1', 'you', localIso(2026, 3, 1, 4), null, 'sticker'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.metrics.media.my_image_message_count, 1);
  assert.equal(result.metrics.media.other_voice_message_count, 1);
  assert.equal(result.metrics.media.other_link_message_count, 1);
  assert.equal(result.metrics.media.other_sticker_message_count, 1);
  assert.equal(result.metrics.language.my_question_per_100_messages, 50);
  assert.equal(result.metrics.language.my_emoji_per_100_messages, 50);
}

function testMediaPlaceholderDoesNotCountAsText() {
  const result = calculateLocalConversationStats({
    messages: [message('p1', 'me', localIso(2026, 3, 1), '[image]')],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.metrics.activity.my_average_chars, null);
  assert.equal(result.metrics.emotion.conflict_count, null);
}

function testStandardizedMessageFields() {
  const result = calculateLocalConversationStats({
    messages: [
      {
        id: 'standard-text',
        sender_id: 'me',
        timestamp: localIso(2026, 3, 1),
        type: 'text',
        subtype: 'plain',
        displayText: '开心',
      },
      {
        id: 'standard-transfer',
        sender_id: 'you',
        timestamp: localIso(2026, 3, 1, 1),
        type: 'transfer',
        subtype: 'wechat_transfer',
        displayText: '微信转账消息',
        amount: '不应进入统计',
        remark: '不应进入统计',
        payment_status: '不应进入统计',
      },
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.conversation.message_stats.total, 2);
  assert.equal(result.metrics.activity.my_average_chars, 2);
  assert.equal(result.metrics.activity.other_average_chars, null);
  assert.equal(result.metrics.emotion.my_positive_message_count, 1);
  assert.equal(result.metrics.emotion.other_positive_message_count, 0);
  assert.equal(result.metrics.emotion.text_sample_size.other, 0);
  assert.equal(result.metrics.signals.other_explicit_money_amount, null);
  assert.equal(result.metrics.signals.other_explicit_money_mention_count, 0);
}

function testParticipantAndAccountWxidMapping() {
  const result = calculateLocalConversationStats({
    messages: [
      {
        id: 'mine-by-account',
        accountWxid: 'me',
        participant: { wxid: 'me', role: 'self' },
        timestamp: localIso(2026, 3, 2, 5),
        type: 'text',
        displayText: '鎴戠殑娑堟伅',
      },
      {
        id: 'other-by-participant',
        participant: { wxid: 'you', role: 'other' },
        timestamp: localIso(2026, 3, 2, 6),
        type: 'text',
        displayText: '瀵规柟娑堟伅',
      },
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.conversation.message_stats.total, 2);
  assert.equal(result.conversation.message_stats.mine, 1);
  assert.equal(result.conversation.message_stats.other, 1);
  assert.equal(result.conversation.message_stats.unknown, 0);
}

function testDeterministicEmotionAndTextUrl() {
  const result = calculateLocalConversationStats({
    messages: [
      message('p1', 'me', localIso(2026, 3, 2), '\u5f00\u5fc3 https://example.com'),
      message('n1', 'me', localIso(2026, 3, 2, 1), '\u96be\u8fc7'),
      message('c1', 'you', localIso(2026, 3, 2, 2), '\u751f\u6c14'),
      message('r1', 'you', localIso(2026, 3, 2, 3), '\u5bf9\u4e0d\u8d77'),
      message('money1', 'you', localIso(2026, 3, 2, 4), '12\u5143'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(result.metrics.media.my_link_message_count, 1);
  assert.equal(result.metrics.media.my_link_message_percentage, 50);
  assert.equal(result.metrics.emotion.my_positive_message_count, 1);
  assert.equal(result.metrics.emotion.my_negative_message_count, 1);
  assert.equal(result.metrics.emotion.my_positive_message_percentage, 50);
  assert.equal(result.metrics.emotion.other_negative_message_count, 1);
  assert.equal(result.metrics.emotion.conflict_count, 1);
  assert.equal(result.metrics.emotion.repair_count, 1);
  assert.equal(result.metrics.emotion.text_sample_size.my, 2);
  assert.equal(result.metrics.signals.other_explicit_money_amount, 12);
  assert.equal(result.metrics.signals.other_explicit_money_mention_count, 1);
}

function testLocalStatsRecomputeWithoutAi() {
  const first = calculateLocalConversationStats({
    messages: [message('1', 'me', localIso(2026, 4, 1), '第一条')],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  const second = calculateLocalConversationStats({
    messages: [
      message('1', 'me', localIso(2026, 4, 1), '第一条'),
      message('2', 'you', localIso(2026, 4, 1, 1), '第二条'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  assert.equal(first.conversation.message_stats.total, 1);
  assert.equal(second.conversation.message_stats.total, 2);
  assert.notEqual(first.metrics.activity.other_message_percentage, second.metrics.activity.other_message_percentage);
}

function testScoreShares() {
  assert.deepEqual(convertScoresToShares(null, 40), { my_share: null, other_share: null });
  assert.deepEqual(convertScoresToShares(0, 0), { my_share: null, other_share: null });
  assert.deepEqual(convertScoresToShares(0, 50), { my_share: 0, other_share: 100 });
  assert.deepEqual(convertScoresToShares(50, 50), { my_share: 50, other_share: 50 });
  assert.deepEqual(convertScoresToShares(1, 2), { my_share: 33, other_share: 67 });
  assert.deepEqual(convertScoresToShares(101, 2), { my_share: null, other_share: null });
}

function testSafeLocalSummary() {
  const stats = calculateLocalConversationStats({
    messages: [
      message('m1', 'me', localIso(2026, 5, 1), '一'),
      message('o1', 'you', localIso(2026, 5, 2), '二'),
      message('s1', '', localIso(2026, 5, 3), '系统', 'system'),
    ],
    my_sender_id: 'me',
    other_sender_id: 'you',
  });
  const summary = summarizeLocalConversationStats(stats, { sourceMessageCount: 3 });
  assert.deepEqual(summary, {
    source: 'local',
    calculationVersion: '1.0',
    calculatedAt: summary.calculatedAt,
    totalMessages: 3,
    nonSystemMessageCount: 2,
    systemMessageCount: 1,
    mineMessages: 1,
    otherMessages: 1,
    unknownSenderMessageCount: 0,
    recognizedSenderMessageCount: 2,
    myMessagePercentage: 50,
    otherMessagePercentage: 50,
    timestampCoveragePercentage: 100,
    senderIdentificationPercentage: 66.7,
    dateRange: { start: '2026-05-01', end: '2026-05-03' },
  });
  assert.equal(Object.prototype.hasOwnProperty.call(summary, 'chatText'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(summary, 'messages'), false);
}

testEmptyAndSystemMessages();
testUnknownAndMissingTimestamp();
testActivityAcrossMonthAndYear();
testTurnsAndSilenceBoundary();
testSameTimestampReplyIsValid();
testMediaAndLanguage();
testMediaPlaceholderDoesNotCountAsText();
testStandardizedMessageFields();
testParticipantAndAccountWxidMapping();
testDeterministicEmotionAndTextUrl();
testLocalStatsRecomputeWithoutAi();
testScoreShares();
testSafeLocalSummary();
console.log('local conversation stats tests passed');
