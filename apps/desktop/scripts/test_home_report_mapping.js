'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'home.js'), 'utf8');
const sandbox = {
  console,
  document: { getElementById: () => null },
  localStorage: { getItem: () => null, setItem: () => {} },
  window: { addEventListener: () => {}, xuanwoApp: {} },
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
};
vm.runInNewContext(`${source}\nthis.__homeReportExports = { unwrapAnalysisResult, getStoredAnalysisResult, hydrateHistoricalSession, scoreSharePair, validSharePair, mergeLocalStatsIntoAnalysis, buildObservableConversationMetrics, buildObservableCommunicationProfile, applyContributionScoreShares, normalizeLegacyAnalysisResult, reportRefs, renderInvestment, renderReportMetrics, renderReportRisks, renderGrowthReview, renderReportCommunication, mergeCommunicationProfiles, renderReportTimeline, renderReportEmotionTrend, renderReportTopics, renderReportPatterns, renderRadarChart, completeAnalysisTask, state };`, sandbox, { filename: 'home.js' });

const {
  unwrapAnalysisResult,
  getStoredAnalysisResult,
  hydrateHistoricalSession,
  scoreSharePair,
  validSharePair,
  mergeLocalStatsIntoAnalysis,
  buildObservableConversationMetrics,
  buildObservableCommunicationProfile,
  applyContributionScoreShares,
  normalizeLegacyAnalysisResult,
  reportRefs,
  renderInvestment,
  renderReportMetrics,
  renderReportRisks,
  renderGrowthReview,
  renderReportCommunication,
  mergeCommunicationProfiles,
  renderReportTimeline,
  renderReportEmotionTrend,
  renderReportTopics,
  renderReportPatterns,
  renderRadarChart,
  completeAnalysisTask,
  state,
} = sandbox.__homeReportExports;

const analysis = { schema_version: '2.0', hero_summary: { headline: 'v2 标题' } };
assert.deepEqual(unwrapAnalysisResult({ analysis, usage: { total_tokens: 99 } }), analysis);
assert.deepEqual(unwrapAnalysisResult(analysis), analysis);
assert.equal(
  JSON.stringify(getStoredAnalysisResult({ aiAnswer: JSON.stringify({ data: { result: { analysis } } }) })),
  JSON.stringify(analysis),
);
assert.equal(scoreSharePair(1, 2).mine, 33);
assert.equal(scoreSharePair(1, 2).other, 67);
assert.equal(scoreSharePair(null, 50), null);
assert.equal(validSharePair(59, 41).mine, 59);
assert.equal(validSharePair(59, 41).other, 41);
assert.equal(validSharePair(0, 0), null);

const merged = mergeLocalStatsIntoAnalysis(
  { conversation: { data_quality: { confidence: 'high' } }, metrics: { emotion: { confidence: 'low' } } },
  {
    conversation: { message_stats: { total: 3, mine: 2, other: 1 }, data_quality: { text_coverage_percentage: 80 } },
    metrics: { activity: { my_message_percentage: 66.7 }, response: { silence_episode_count: 1 }, emotion: { conflict_count: 2 } },
  },
);
assert.equal(merged.conversation.message_stats.total, 3);
assert.equal(merged.conversation.data_quality.confidence, 'high');
assert.equal(merged.metrics.activity.my_message_percentage, 66.7);
  assert.equal(merged.metrics.emotion.confidence, 'low');
  assert.equal(merged.metrics.emotion.conflict_count, 2);
assert.equal(merged.metrics.response.silence_episode_count, 1);

const authoritativeStats = mergeLocalStatsIntoAnalysis(
  {
    conversation: { message_stats: { total: 10, mine: 0, other: 10, unknown: 0 } },
    metrics: { activity: { my_message_percentage: 0, other_message_percentage: 100 } },
  },
  {
    conversation: { message_stats: { total: 10, mine: 6, other: 4, unknown: 0 } },
    metrics: { activity: { my_message_percentage: 60, other_message_percentage: 40 } },
  },
);
assert.equal(authoritativeStats.conversation.message_stats.mine, 6);
assert.equal(authoritativeStats.conversation.message_stats.other, 4);
assert.equal(buildObservableConversationMetrics(authoritativeStats).activity.my_message_percentage, 60);
assert.match(renderReportMetrics(authoritativeStats.metrics, authoritativeStats.conversation.message_stats), /你的消息占比.*60%/);

const mergedCommunication = mergeCommunicationProfiles(
  { my_style: { dimensions: [{ label: '回应节奏', description: '暂无足够证据' }] }, my_style_tags: ['暂无足够证据'] },
  buildObservableCommunicationProfile(authoritativeStats),
);
const communicationHtml = renderReportCommunication(mergedCommunication);
assert.doesNotMatch(communicationHtml, /暂无足够证据/);
assert.match(communicationHtml, /回应节奏/);
const asymmetrical=renderReportCommunication({
  my_style_tags:['简洁'],other_style_tags:['<em>提问</em>'],
  my_style:{dimensions:[{label:'回应',description:'问清时间。',evidence_refs:['m1']}]},
  other_style:{dimensions:[{label:'表达',description:'回应了问题。'},{label:'关心',description:'让对方休息。'}]},
  note:'这里只描述本段记录中的沟通表现，不构成人格判断。两人确认了时间。消息中包含大量语音、图片和系统事件，文本无法完整呈现语气、上下文及非文字互动。'
});
assert.doesNotMatch(asymmetrical, /<summary|<details|<em>|人格判断|大量语音/);
assert.match(asymmetrical, /&lt;em&gt;提问/);
assert.match(asymmetrical, /两人确认了时间。/);
assert.match(asymmetrical, /data-report-evidence-ref="m1"/);
assert.equal((asymmetrical.match(/class="style-row"/g)||[]).length,2);
assert.equal((asymmetrical.match(/class="style-card other"/g)||[]).length,2);
assert.equal((asymmetrical.match(/class="style-card my"/g)||[]).length,1);
assert.doesNotMatch(renderReportPatterns([{ label: '回复节奏', description: '暂无足够证据', possible_impact: '暂无足够证据' }]), /暂无足够证据|可能影响：/);
assert.equal((renderReportRisks({ level: 'general', safety_items: ['注意现实安全'] }).match(/安全提示/g) || []).length, 1);

// 确认增量追加超过旧版显示条数后，末项和原话入口仍可见。
{
  const rows=Array.from({length:10},(_,i)=>({title:'节点'+i,phase:'阶段'+i,topic:'话题'+i,
    label:'模式'+i,description:'详情'+i,evidence_refs:['m'+(i+1)]}));
  const words=rows.map(r=>r.title);
  assert.match(renderReportTimeline(rows),/节点9[\s\S]*data-report-evidence-ref="m10"/);
  assert.match(renderReportEmotionTrend(rows),/阶段9[\s\S]*data-report-evidence-ref="m10"/);
  const content=renderReportTopics({main_topics:rows,unresolved_questions:words});
  assert.match(content.topicsHtml,/话题9/);
  assert.match(content.questionHtml,/节点9/);
  assert.match(renderReportPatterns(rows),/模式9/);
  assert.match(renderReportRisks({items:rows}),/节点9/);
  assert.match(renderReportCommunication(mergeCommunicationProfiles({my_style_tags:words},{})),/节点9/);
  assert.equal((renderGrowthReview({strengths:words,reflection_points:rows,next_steps:words}).match(/节点9/g)||[]).length,3);
}

const localRange = mergeLocalStatsIntoAnalysis(
  { conversation: { time_range: { start: '2026-01-01', end: '2026-01-31' } } },
  { conversation: { data_quality: { date_range: { start: '2026-02-01', end: '2026-02-03' } } } },
);
assert.deepEqual(localRange.conversation.time_range, { start: '2026-02-01', end: '2026-02-03' });

const contribution = applyContributionScoreShares({
  pk: { my_score: 1, other_score: 2 },
  dimensions: [{ my_score: 50, other_score: 50 }],
});
assert.equal(contribution.pk.my_percentage, 33);
assert.equal(contribution.pk.other_percentage, 67);
assert.equal(contribution.pk.total_percentage, 100);
assert.equal(contribution.dimensions[0].my_share, 50);
assert.equal(contribution.dimensions[0].other_share, 50);
const investmentHtml = renderInvestment({ pk: { my_score: 1, other_score: 2, confidence: 'medium' }, dimensions: [{ label: '主动性', my_score: 1, other_score: 2, confidence: 'low' }] }, '你', '对方');
assert.match(investmentHtml.overallHtml, /还要再看看/);
assert.match(investmentHtml.rowsHtml, /只是一种可能/);

const validPercentages = applyContributionScoreShares({
  pk: { my_percentage: 59, other_percentage: 41 },
  dimensions: [{ my_share: 59, other_share: 41 }],
});
assert.equal(validPercentages.pk.my_percentage, 59);
assert.equal(validPercentages.pk.other_percentage, 41);
assert.equal(validPercentages.dimensions[0].my_share, 59);
assert.equal(validPercentages.dimensions[0].other_share, 41);

const legacy = normalizeLegacyAnalysisResult({
  schema_version: '1.1',
  conversation: { my_name: '你', other_name: '对方', message_stats: { total: 3, mine: 1, other: 2 } },
  quantitative_metrics: {
    coverage: { timestamp_coverage_percentage: 100, confidence: 'high', limitations: ['存在长时间空档。'] },
    activity: { my_message_percentage: 33.3, confidence: 'high', sample_size: 3 },
    response_dynamics: { longest_mutual_silence_hours: 48, confidence: 'low' },
    conversation_structure: { topic_count: null, confidence: 'low' },
    emotion_and_conflict: { conflict_episode_count: 0, repair_episode_count: 0, confidence: 'low' },
    language_and_media: { my_question_per_100_messages: 20, confidence: 'high' },
    relationship_signals: { my_affection_expression_count: 1, other_affection_expression_count: 2, confidence: 'medium' },
  },
  summary: { headline: '旧版摘要', overview: '旧版概览', relationship_status: 'unknown', confidence: 'medium' },
  timeline: [{ time: '2026-08-01', event_type: 'start', title: '开始', description: '形成联系' }],
  contribution_analysis: { pk: { my_percentage: 40, other_percentage: 60, confidence: 'medium' }, dimensions: [] },
  risk_level: 'none',
  advice: [{ priority: 'now', text: '先确认对方是否方便交流。' }],
  communication_profile: { my_style: { dimensions: [{ label: '表达直接' }], possible_mbti: { type: null, confidence: 'low' } }, other_style: { dimensions: [], possible_mbti: { type: null, confidence: 'low' } } },
});
assert.equal(legacy.hero_summary.headline, '旧版摘要');
assert.equal(legacy.conversation.data_quality.timestamp_coverage_percentage, 100);
assert.equal(legacy.metrics.response.longest_silence_hours, 48);
assert.equal(legacy.metrics.structure.topic_count, null);
assert.equal(legacy.contribution_analysis.pk.my_percentage, 40);
assert.equal(legacy.actions.length, 1);
const sparseMetrics = renderReportMetrics(legacy.metrics);
assert.doesNotMatch(sparseMetrics, /主题数量|—/, '缺失的维度不能占据统计表');
assert.match(sparseMetrics, /提到冲突.*0 条/, '实测为零仍须显示');
assert.match(sparseMetrics, /最长聊天间隔.*48 小时/);
assert.doesNotMatch(renderReportMetrics({ signals: { my_explicit_money_amount: 1, currency:'<img>' } }), /<img>/);
const compared = renderReportMetrics({
  activity: {my_message_percentage:0, other_message_percentage:100, my_active_days:1, other_active_days:4},
  response: {my_median_response_minutes:90, other_median_response_minutes:30, my_p90_response_minutes:12},
  language: {my_emoji_per_100_messages:223, other_emoji_per_100_messages:0},
  media: {my_image_message_count:0, other_image_message_count:0},
  signals: {my_explicit_money_amount:1, currency:'<script>'},
});
assert.equal((compared.match(/data-metric-group=/g) || []).length, 5);
assert.equal((compared.match(/class="metric-pair"/g) || []).length, 7);
assert.match(compared, /你的发消息的天数 1 天.*width:25.00%/);
assert.match(compared, /你的每百条表情 223 个.*width:100.00%/);
assert.match(compared, /你的一般多久回 1.5 小时.*width:33.33%.*对方的一般多久回 30 分钟/);
assert.match(compared, /没记录/);
assert.match(compared, /&lt;script&gt;/);
assert.doesNotMatch(compared, /<script>|P90|分位|中位数|NaN|undefined|置信度|依据充分程度/);
assert.equal(renderReportMetrics({activity:{my_active_days:-15},media:null,signals:null}), '');
assert.equal(buildObservableConversationMetrics({ conversation:{ message_stats:{ total:140, mine:30 } } }).messageStats.total,140);
assert.equal(buildObservableConversationMetrics({ conversation:{ message_stats:{ mine:30 } } }).messageStats.total,null);
assert.ok(buildObservableCommunicationProfile(authoritativeStats).my_style.dimensions.every(d => d.score == null));

state.user = { email: 'history-test@example.com' };
const historicalSession = {
  id: 'historical-session',
  analysisStatus: 'streaming',
  report: {
    aiAnswer: JSON.stringify({
      data: {
        result: {
          analysis: {
            schema_version: '2.0',
            hero_summary: { relationship_status: '已结束' },
            conversation: { relationship_stage: '结束阶段' },
          },
        },
      },
    }),
  },
};
assert.equal(hydrateHistoricalSession(historicalSession), true);
assert.equal(historicalSession.analysisStatus, 'completed');
assert.equal(historicalSession.report.analysisResult.hero_summary.relationship_status, '已结束');
assert.equal(historicalSession.report.analysisResult.conversation.relationship_stage, '结束阶段');

const realResultPath = process.env.XUANWO_REAL_RESULT_PATH;
if (realResultPath && fs.existsSync(realResultPath)) {
  const realResult = JSON.parse(fs.readFileSync(realResultPath, 'utf8'));
  const normalizedReal = normalizeLegacyAnalysisResult(realResult);
  const wrappedReal = normalizeLegacyAnalysisResult(JSON.stringify({ data: { result: { analysis: realResult } } }));
  for (const value of [normalizedReal, wrappedReal]) {
    assert.equal(value.conversation.relationship_stage, '已确认恋爱关系但现实见面后结束');
    assert.equal(value.hero_summary.relationship_status, '已结束或被对方提出结束，后续消息显示拒收');
    assert.equal(value.timeline.length, 7);
    assert.equal(value.topic_summary.main_topics.length, 6);
    assert.equal(value.topic_summary.emotional_phases.length, 4);
    assert.equal(value.contribution_analysis.pk.my_percentage, 56);
    assert.equal(value.radar_chart.axes.length, 6);
    assert.equal(value.interaction_patterns.length, 6);
    assert.equal(value.risks.level, 'urgent');
    assert.equal(value.actions.length, 5);
    assert.equal(value.communication_profile.my_style.dimensions.length, 6);
    assert.equal(value.growth_review.reflection_points.length, 5);
  }
  const answerSession = { id: 'answer-session', report: {}, analysisStatus: 'streaming', analysisProgress: 84 };
  completeAnalysisTask(answerSession, { answer: JSON.stringify(realResult) });
  assert.equal(answerSession.report.analysisResult.hero_summary.headline, '高频、快速升温的网络亲密关系在现实见面后突然结束');
  assert.equal(answerSession.analysisStatus, 'completed');
  assert.match(renderReportTimeline(normalizedReal.timeline), /联系被拒收/);
  assert.match(renderReportEmotionTrend(normalizedReal.topic_summary.emotional_phases), /见面后结束/);
  assert.match(renderReportTopics(normalizedReal.topic_summary).topicsHtml, /恋爱表达与情绪确认/);
  assert.match(renderInvestment(normalizedReal.contribution_analysis, '超', '梦雨').overallHtml, /56%/);
  assert.match(renderRadarChart(normalizedReal.radar_chart, '超', '梦雨'), /<svg/);
  assert.match(renderReportRisks(normalizedReal.risks), /未成年人/);
  assert.match(renderReportRisks(normalizedReal.risks), /立即停止/);
  assert.match(renderGrowthReview(normalizedReal.growth_review), /现实见面/);
  assert.match(renderReportCommunication(normalizedReal.communication_profile), /确认与安抚需求/);
  console.log('real analysis result regression passed');
}

const refsHtml = reportRefs(['m001', 's001']);
assert.match(refsHtml, /data-report-evidence-ref="m001"/);
assert.doesNotMatch(refsHtml, /data-report-evidence-ref="s001"/);

console.log('home report mapping tests passed');
