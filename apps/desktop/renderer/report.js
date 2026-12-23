'use strict';

// 报告阅读状态只保留在本窗口，按会话、资料版本与分析快照隔离。
const ReportReader = (() => {
  let identity = '';
  let active = 'pageOverview';
  let scroll = 0;
  let source = null;
  let activity = null;
  let currentSession = null;
  let period = 'hours';
  let metricGroup = 'activity';
  let pending = null;
  const stack = () => document.querySelector('.view-stack');
  const tabs = () => [...document.querySelectorAll('.report-jumps [role="tab"]')];
  const show = (id, visible) => $(id).classList.toggle('hidden', !visible);
  const content = (id, value) => { $(id).textContent = value || ''; };
  const clean = value => typeof value === 'string' && !isReportMissingText(value) && !/^(unknown|undefined|null|未提供|未判断)$/i.test(value.trim()) ? value.trim() : '';
  const hasRows = value => Array.isArray(value) && value.length > 0;
  const count = value => finiteReportNumber(value) == null ? '' : reportNumber(value, 0) + ' 条';

  function clearCharts() {
    for (const id of ['reportTrend','reportExchange','reportExpression','reportDistribution']) {
      $(id).replaceChildren();
      show(id,false);
    }
  }

  // 相同位置的多个指标共用图表切换器，不同位置的图表独立渲染。
  function chartSwitch(id,choices) {
    const root=$(id);
    if (typeof SessionCharts==='undefined') return;
    const options=choices.filter(([type])=>activity.charts?.[type]);
    if (!options.length) return;
    const nav=document.createElement('div');
    const slot=document.createElement('div');
    nav.className='report-chart-switch';
    nav.setAttribute('role','group');
    nav.setAttribute('aria-label',root.getAttribute('aria-label'));
    slot.className='report-chart-body';
    slot.setAttribute('aria-live','polite');
    function display(button,type) {
      const chart=SessionCharts.create(activity.charts[type]);
      if (!chart) return;
      for (const item of nav.children) item.setAttribute('aria-pressed',String(item===button));
      slot.replaceChildren(chart);
      if (type === 'reply') {
        const note = document.createElement('p');
        note.className = 'report-section-intro';
        note.textContent = '从一方最后一条消息算到另一方首次回复，仅统计 24 小时内的回复。';
        slot.append(note);
      }
      show(id,true);
    }
    for (const [type,label] of options) {
      const button=document.createElement('button');
      button.type='button';
      button.textContent=label;
      button.dataset.chartType=type;
      button.addEventListener('click',()=>display(button,type));
      nav.append(button);
    }
    root.replaceChildren(slot,...(options.length>1?[nav]:[]));
    display(nav.firstChild,options[0][0]);
  }

  function plotCharts() {
    chartSwitch('reportTrend',[['line','双方发言'],['initiative','主动联系'],['reply','回复速度'],['globalHeatmap','聊天热度']]);
    chartSwitch('reportExchange',[['funnel','对话轮次'],['rings','发言天数']]);
    chartSwitch('reportExpression',[['radar','表达习惯']]);
    chartSwitch('reportDistribution',[['heatmap','热度日历'],['stacked','消息构成'],['bubble','每日对比']]);
    if (hasExchange()) $('tabInteraction').hidden=false;
  }

  function hasExchange() {
    return ['reportExchange','reportExpression'].some(id => !$(id).classList.contains('hidden'));
  }

  function reset() {
    clearCharts();
    currentSession = null;
    window.RecentReport?.clear();
    $('reportPhases').replaceChildren();
    identity = '';
    active = 'pageOverview';
    scroll = 0;
    activity = pending = source = null;
    period = 'hours';
    metricGroup = 'activity';
  }

  function remember() {
    scroll = stack()?.scrollTop || 0;
  }

  function clear() {
    reset();
    window.PortraitPage?.clear();
    // 只移除动态内容，保留可重复使用的章节、控件和事件监听器。
    for (const id of [
      'reportScope','legacyReportNote','reportFaces','reportMeta','reportDate','reportTitle','reportStateSummary','reportState','reportUserEmotion',
      'reportStage','reportFindings','reportOverviewNext','reportLikeScore','reportMessageBreakdown',
      'reportCompare','reportSupplementText','reportTimeline','emotionTrend','reportTopics','reportQuestions',
      'investmentNote','investmentBars','reportRadar','investmentEvidence','reportCommunicationContent',
      'activityGraph','activityLabel','reportMetrics','reportQualityNote','reportQualityLimitations',
      'reportRisks','reportActions','growthReview','reportSupportAnswerText','reportStreamingSections',
    ]) {
      $(id).replaceChildren();
      $(id).removeAttribute('title');
    }
  }

  function select(id, navigate = false) {
    const allowed = tabs().filter(tab => !tab.hidden);
    if (!allowed.some(tab => tab.getAttribute('aria-controls') === id)) id = 'pageOverview';
    active = id;
    for (const tab of allowed) {
      const on = tab.getAttribute('aria-controls') === id;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    document.querySelectorAll('#reportContent .report-page').forEach(page => {
      page.classList.toggle('active', page.id === id);
      page.hidden = page.id !== id;
    });
    $('reportView').dataset.section = id;
    if (navigate) {
      scroll = 0;
      if (stack()) stack().scrollTop = 0;
      allowed.find(tab => tab.getAttribute('aria-controls') === id)?.focus({ preventScroll: true });
    }
    if (['pageOverview','pageInteraction','pageData'].includes(id)) void loadActivity();
    if (id === 'pageRecent' && currentSession) window.RecentReport?.render(currentSession);
    if (id === 'pageOverview') requestAnimationFrame(measureOverview);
  }

  function measureOverview() {
    const copy = $('reportStateSummary');
    if (!copy?.clientHeight) return;
    const expanded = $('moreOverview').getAttribute('aria-expanded') === 'true';
    show('moreOverview', expanded || copy.scrollHeight > copy.clientHeight + 1);
  }

  function bind() {
    window.PortraitPage?.bind();
    $('rebuildGlobalReport').addEventListener('click', () => window.rebuildGlobalReport());
    for (const tab of tabs()) {
      tab.addEventListener('click', () => select(tab.getAttribute('aria-controls'), true));
      tab.addEventListener('keydown', event => {
        const visible = tabs().filter(item => !item.hidden);
        const index = visible.indexOf(tab);
        const next = { Home: 0, End: visible.length - 1, ArrowLeft: (index + visible.length - 1) % visible.length, ArrowRight: (index + 1) % visible.length }[event.key];
        if (!Number.isInteger(next)) return;
        event.preventDefault();
        select(visible[next].getAttribute('aria-controls'), true);
      });
    }
    $('reportContent').addEventListener('click', event => {
      const link = event.target.closest('[data-report-link]');
      if (link) select(link.dataset.reportLink, true);
      const group = event.target.closest('[data-metric-group]');
      if (group) pickMetrics(group.dataset.metricGroup);
      const mode = event.target.closest('[data-period]');
      if (mode) {
        period = mode.dataset.period;
        plotActivity();
      }
    });
    $('moreOverview').addEventListener('click', () => {
      const expanded = $('reportStateSummary').classList.toggle('is-expanded');
      $('moreOverview').setAttribute('aria-expanded', String(expanded));
      content('moreOverview', expanded ? '收起全文' : '展开全文');
    });
    if (window.ResizeObserver) new ResizeObserver(measureOverview).observe($('reportStateSummary'));
    const graph = $('activityGraph');
    const inspect = event => {
      const bar = event.target.closest('[data-bucket]');
      if (bar) selectBucket(Number(bar.dataset.bucket));
    };
    for (const event of ['pointerover', 'focusin', 'click']) graph.addEventListener(event, inspect);
    graph.addEventListener('keydown', event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      const i = Number(event.target.dataset.bucket);
      const next = { Home: 0, End: graph.children.length - 1, ArrowLeft: i - 1, ArrowRight: i + 1 }[event.key];
      event.preventDefault();
      graph.children[next]?.focus();
    });
  }

  async function loadActivity() {
    if (activity) return;
    if (pending || !source) return;
    const key = source;
    pending = key;
    const empty = ['metricsSheet', 'reportQuality'].every(id => $(id).classList.contains('hidden'));
    content('activityStatus', '正在整理本地聊天时间…');
    show('activityStatus', empty);
    try {
      const result = await window.xuanwoApp?.getReportActivity?.(key);
      if (key !== source || !result) return;
      activity = result;
      if (activity.count) plotActivity();
      plotCharts();
    } catch {
      if (key === source) show('activitySheet', false);
    } finally {
      if (key === pending) {
        pending = null;
        if (!activity?.count) content('activityStatus', '这份记录没有可用于统计的聊天时间。');
        show('activityStatus', empty && !activity?.count);
      }
    }
  }

  function bucketLabel(i) {
    return period === 'hours' ? String(i).padStart(2, '0') + ':00 – ' + String(i).padStart(2, '0') + ':59' : '星期' + '一二三四五六日'[i];
  }

  function selectBucket(i) {
    if (!activity) return;
    const value = activity[period][i];
    content('activityLabel', [bucketLabel(i), count(value), '占 ' + reportPercent(value * 100 / activity.count)].join('   ·   '));
    const graph = $('activityGraph');
    Array.from(graph.children).forEach((button, index) => {
      button.setAttribute('aria-pressed', String(index === i));
      button.tabIndex = index === i ? 0 : -1;
    });
  }

  function plotActivity() {
    if (!activity?.count) return;
    show('activitySheet', true);
    const values = activity[period];
    const peak = Math.max(...values);
    const byHour = period === 'hours';
    document.querySelectorAll('[data-period]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.period === period)));
    $('activityGraph').innerHTML = values.map((value, i) => {
      const tick = byHour ? (i % 3 === 0 || i === 23 ? String(i).padStart(2, '0') : '') : '周' + '一二三四五六日'[i];
      return '<button type="button" data-bucket="' + i + '" aria-label="' + bucketLabel(i) + '，' + count(value) +
        '"><i style="height:' + (100 * value / peak) + '%"></i><span>' + tick + '</span></button>';
    }).join('');
    selectBucket(values.indexOf(peak));
  }

  function timelineMode() {
    const list = state.timelineView === 'list';
    $('reportTimeline').classList.toggle('timeline-list', list);
    const button = document.querySelector('[data-action="timeline-view"]');
    if (button) {
      button.textContent = list ? '展开详情' : '精简列表';
      button.setAttribute('aria-pressed', String(list));
    }
  }

  function renderCompare(observed) {
    const { messageStats: stats, response, activity: days } = observed;
    const { total, mine, other, unknown } = stats;
    const valid = total > 0 && mine != null && other != null && mine >= 0 && other >= 0 && mine + other <= total;
    const breakdown = [['你', mine, 'mine'], ['对方', other, 'other'], ['未识别', unknown || null, 'unknown']]
      .filter(([, n]) => n != null);
    const circle = $('reportSplit');
    circle.classList.toggle('has-split', valid);
    circle.style.setProperty('--mine', valid ? 100 * mine / total + '%' : '0%');
    circle.style.setProperty('--both', valid ? 100 * (mine + other) / total + '%' : '0%');
    $('reportLikeScore').innerHTML = total == null ? '' :
      '<b' + (total >= 10000 ? ' class="is-long"' : '') + '>' + reportNumber(total, 0) + '</b><span>条消息</span>';
    show('reportSplit', total != null);
    $('reportMessageBreakdown').innerHTML = breakdown.map(([label, n, side]) =>
      '<span class="' + side + '">' + label + ' <b>' + count(n) + '</b>' +
      (valid ? '<small>' + reportPercent(n * 100 / total) + '</small>' : '') + '</span>').join('');
    const rows = [
      ['发消息的天数', 'calendar', days.my_active_days, days.other_active_days, reportDays],
      ['一般多久回', 'clock', response.my_median_response_minutes, response.other_median_response_minutes, reportMinutes],
      ['每条平均字数', 'text', days.my_average_chars, days.other_average_chars, reportNumber],
    ].filter(([, ,a,b]) => finiteReportNumber(a) != null && finiteReportNumber(b) != null);
    $('reportCompare').innerHTML = rows.length
      ? '<table><thead><tr><th></th><th>你</th><th>对方</th></tr></thead><tbody>' +
        rows.map(([label,glyph,a,b,format]) => '<tr><th>' + reportGlyph(glyph) + label + '</th><td>' + format(a) +
          '</td><td>' + format(b) + '</td></tr>').join('') + '</tbody></table>' : '';
    show('summaryCounts', total != null || breakdown.length || rows.length);
  }

  function pickMetrics(group) {
    const root = $('reportMetrics');
    const buttons = Array.from(root.querySelectorAll('[data-metric-group]'));
    if (!buttons.length) return;
    const selected = buttons.find(item => item.dataset.metricGroup === group) || buttons[0];
    metricGroup = selected.dataset.metricGroup;
    for (const button of buttons) {
      const active = button === selected;
      button.setAttribute('aria-pressed', String(active));
      $(button.getAttribute('aria-controls')).hidden = !active;
    }
  }

  function renderPhases(analysis, timeline) {
    const list = $('reportPhases');
    const stages = asArray(analysis.topic_summary?.emotional_phases);
    const label = item => clean(item?.phase) || clean(item?.label) || clean(item?.title) || clean(item);
    const phases = stages.filter(label);
    const items = phases.length ? phases : timeline.filter(label);
    const sheet = $('stageSheet');
    sheet.querySelector('h3 span').textContent = phases.length ? '关系发展阶段' : '关键节点';
    show('stageSheet', items.length);
    const previous = list.querySelector('[aria-pressed="true"]')?.dataset.index;
    list.replaceChildren();
    if (!items.length) return;
    const rail = document.createElement('div');
    rail.className = 'phase-rail';
    rail.setAttribute('role','group');
    rail.setAttribute('aria-label',sheet.querySelector('h3').textContent);
    const detail = document.createElement('div');
    detail.className = 'phase-detail';
    detail.setAttribute('aria-live','polite');

    function choose(index) {
      const item = items[index];
      const picked = rail.children[index];
      for (const button of rail.children) button.setAttribute('aria-pressed',String(button === picked));
      const note = plainReportNote(clean(item.description) || clean(item.detail));
      const meta = reportMetadata(reportItemTimeLabel(item),clean(item.tone));
      detail.innerHTML = (meta ? '<small>' + meta + '</small>' : '') +
        (note && note !== label(item) ? '<p>' + escapeHtml(note) + '</p>' : '') +
        '<div class="finding-sources">' + reportRefs(item.evidence_refs) + reportConfidenceHtml(item) + '</div>';
      // 只移动横轴，切换阶段时保持当前页面的纵向阅读位置。
      rail.scrollLeft = picked.offsetLeft - (rail.clientWidth - picked.offsetWidth) / 2;
    }
    items.forEach((item,index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.index = index;
      button.textContent = label(item);
      button.addEventListener('click', () => choose(index));
      rail.append(button);
    });
    list.append(rail, detail);
    choose(Math.min(Number(previous ?? items.length-1),items.length-1));
  }

  function renderOverview(analysis, report, timeline, findings, actions) {
    const { scope, count:total, segments } = analysis.coverage || {};
    const global = scope === 'all';
    const legacy = !global && !report.requestPreview;
    show('reportLegacy', legacy);
    const canRebuild = source && currentSession?.analysisSnapshotId;
    show('rebuildGlobalReport', legacy && canRebuild);
    content('legacyReportNote', canRebuild ? '旧版摘要 · 更新为全局概览' : '旧版摘要 · 需重新导入记录并分析');
    show('reportScope', global);
    const coverage = ['全部聊天记录', total > 0 && count(total),
      segments > 1 && '分 ' + reportNumber(segments,0) + ' 段分析'];
    content('reportScope', global ? coverage.filter(Boolean).join(' · ') : '');
    renderPhases(analysis, timeline);

    show('findingsSection', findings.length);
    $('findingsSection').querySelector('h3 span').textContent = global ? '全局关键洞察' : '关键观察';
    $('findingsSection').querySelector('button').hidden = !timeline.length || !$('stageSheet').classList.contains('hidden');
    $('reportFindings').innerHTML = findings.length ? renderReportFindings({key_findings:findings}) : '';

    show('adviceSheet', actions.length);
    $('adviceSheet').querySelector('h3 span').textContent = global ? '长期相处建议' : '相处建议';
    $('reportOverviewNext').innerHTML = actions.slice(0,3).map(item => {
      const title = clean(item.title) || clean(item) || clean(item.text) || clean(item.reason);
      const text = clean(item.text) || clean(item.reason);
      return '<article><strong>' + escapeHtml(title) + '</strong>' +
        (text && text !== title ? '<p>' + escapeHtml(text) + '</p>' : '') +
        reportRefs(item.evidence_refs || item.evidenceRefs) + '</article>';
    }).join('');
  }

  function renderDetails(session, report) {
    const preview = report.requestPreview;
    const support = report.supportPreview ? state.previewRequestBodies.get(session.id + ':support') : report.supportAnswer;
    show('reportSupportAnswer', support);
    content('reportSupportAnswerTitle', report.supportPreview ? '帮助请求预览（未发送）' : '帮助与陪伴');
    content('reportSupportAnswerText', support);
    content('reportDisclaimer', preview ? '仅预览请求，尚未连接模型。' : '');
    show('reportDisclaimer', preview);
    show('reportSupplement', clean(session.userSupplement));
    content('reportSupplementText', session.userSupplement);
  }

  function render(session) {
    const report = session.report || {};
    const key = JSON.stringify([session.id, session.sourceVersionId, session.analysisSnapshotId]);
    if (key !== identity) {
      const nextPage=currentSession?.id===session.id?active:'pageOverview';
      reset();
      active=nextPage;
      identity = key;
      source = getSessionSourceReference(session);
      state.timelineView = 'line';
      state.investmentEvidenceOpen = false;
      $('reportStateSummary').classList.remove('is-expanded');
      $('moreOverview').setAttribute('aria-expanded', 'false');
      content('moreOverview', '展开全文');
      show('moreOverview', false);
      show('activitySheet', false);
      show('activityStatus', false);
      $('activityGraph').replaceChildren();
      document.querySelectorAll('#reportView details').forEach(el => { el.open = false; });
      if (stack()) stack().scrollTop = 0;
    }

    currentSession = session;
    const analysis = mergeLocalStatsIntoAnalysis(normalizeLegacyAnalysisResult(getStoredAnalysisResult(report)), session.localStats);
    const observable = buildObservableConversationMetrics(analysis);
    const { quality, messageStats } = observable;
    const conversation = analysis.conversation || {};
    const hero = analysis.hero_summary || {};
    const myName = clean(session.accountDisplayName) || clean(conversation.my_name) || '你';
    const otherName = clean(session.remarkName) || clean(session.displayName) || clean(conversation.other_name) || '对方';
    const timeline = hasRows(analysis.timeline) ? analysis.timeline : asArray(report.timeline);
    const localRange = session.localStats?.conversation?.data_quality?.date_range;
    const range = localRange?.start || localRange?.end ? localRange : mergeReportTimeRanges(observable.timeRange, collectReportTimelineRange(timeline));
    const title = clean(hero.headline) || clean(report.title) || '这段对话里的变化';
    const overview = plainReportNote(clean(hero.overview) || clean(analysis.summary) || clean(report.summary));
    const portrait = (name, avatar) => renderSessionAvatar({ displayName:name, avatar: /^data:image\//i.test(avatar) ? avatar : null }, 'report-avatar');
    $('reportFaces').innerHTML = portrait(myName, session.accountAvatar) + portrait(otherName, session.avatar);
    content('reportMeta', myName + ' 与 ' + otherName);
    $('reportMeta').dataset.tip = $('reportMeta').textContent;
    const date = range && reportDateRangeLabel(range);
    content('reportDate', date && date !== '时间范围未提供' ? date : session.updatedAt ? '分析于 ' + formatDate(session.updatedAt) : '');
    content('reportTitle', title);
    content('reportStateSummary', overview === title ? '' : overview);
    const status = clean(hero.relationship_status) || clean(report.state) || clean(report.otherEmotion);
    const tone = clean(hero.emotional_tone) || clean(report.userEmotion);
    const stage = clean(conversation.relationship_stage) || clean(report.stage);
    const statusText = status ? reportStatusLabel(status) : '';
    const stageText = stage ? reportStageLabel(stage) : '';
    content('reportState', statusText);
    content('reportUserEmotion', tone === statusText ? '' : tone);
    content('reportStage', stageText && stageText !== statusText ? '可能是' + stageText : '');
    $('reportStage').dataset.tip = reportConfidence(conversation.relationship_stage_confidence || hero.confidence);
    const findings = asArray(hero.key_findings).filter(f => clean(getLegacyFindingText(f))).map(f =>
      typeof f === 'string' ? f : { ...f, text:getLegacyFindingText(f) });
    const actions = asArray(analysis.actions).filter(item => clean(item) || clean(item?.title) || clean(item?.text) || clean(item?.reason));
    const hasHistory = timeline.length || hasRows(analysis.topic_summary?.emotional_phases) ||
      hasRows(analysis.topic_summary?.main_topics) || hasRows(analysis.topic_summary?.unresolved_questions) || hasRows(report.emotionTrend);
    renderOverview(analysis, report, timeline, findings, actions);
    window.PortraitPage?.render(session, analysis, myName, otherName);
    renderCompare(observable);
    renderDetails(session, report);

    $('reportTimeline').innerHTML = renderReportTimeline(timeline);
    show('timelineSheet', timeline.length);
    timelineMode();
    const topics = analysis.topic_summary || {};
    $('emotionTrend').innerHTML = renderReportEmotionTrend(topics.emotional_phases, report.emotionTrend);
    show('phaseSheet', hasRows(topics.emotional_phases) || hasRows(report.emotionTrend));
    const topicContent = renderReportTopics(topics);
    $('reportTopics').innerHTML = hasRows(topics.main_topics) ? topicContent.topicsHtml : '';
    $('reportQuestions').innerHTML = topicContent.questionHtml;
    show('topicSheet', hasRows(topics.main_topics) || topicContent.questionHtml);

    const raw = analysis.contribution_analysis || report.contribution_analysis || {};
    const contribution = applyContributionScoreShares({ ...raw, dimensions:normalizeContributionDimensions(raw.dimensions) });
    const overall = contribution.pk || contribution.overall || {};
    const bars = renderInvestment(contribution, myName, otherName);
    $('investmentBars').innerHTML = bars.overallHtml + bars.rowsHtml;
    content('investmentNote', plainReportNote(clean(raw.note)));
    const radar = normalizeRadarAxes(analysis.radar_chart || report.radarChart, contribution);
    const validAxes = radar.axes.filter(axis => axis.my_value != null || axis.other_value != null);
    $('reportRadar').innerHTML = validAxes.length >= 3 ? renderRadarChart({ ...radar, axes:validAxes,
      note: plainReportNote(clean(radar.note)) || '越靠外，聊天中这类表现越明显。' }, myName, otherName) : '';
    const evidence = [{ label:'综合说明', ...overall }, ...contribution.dimensions]
      .filter(item => clean(item.interpretation) || clean(item.confidence_reason) || hasRows(item.evidence_refs))
      .map(item => '<div class="investment-evidence-item"><b>' + escapeHtml(item.label) + '</b><span>' +
        escapeHtml(plainReportNote(clean(item.interpretation))) + reportConfidenceHtml(item) + '</span>' +
        reportRefs(item.evidence_refs) + '</div>').join('');
    $('investmentEvidence').innerHTML = evidence;
    show('investmentEvidence', state.investmentEvidenceOpen && evidence);
    const toggle = document.querySelector('[data-action="investment-evidence"]');
    if (toggle) {
      toggle.hidden = !evidence;
      toggle.setAttribute('aria-expanded', String(state.investmentEvidenceOpen));
      toggle.textContent = state.investmentEvidenceOpen ? '收起依据' : '展开依据';
    }
    const hasInvestment = bars.overallHtml || bars.rowsHtml || validAxes.length >= 3 || evidence;
    show('investmentSheet', hasInvestment);
    const patterns = asArray(analysis.interaction_patterns);
    $('reportPatterns').innerHTML = patterns.length ? renderReportPatterns(patterns) : '';
    show('patternSheet', patterns.length);
    const profile = mergeCommunicationProfiles(analysis.communication_profile, buildObservableCommunicationProfile(analysis));
    const hasProfile = hasRows(profile.my_style?.dimensions) || hasRows(profile.other_style?.dimensions) ||
      hasRows(profile.my_style_tags) || hasRows(profile.other_style_tags);
    show('reportCommunication', hasProfile);
    $('reportCommunicationContent').innerHTML = hasProfile ? renderReportCommunication(profile, {
      my: {name:myName, avatar:session.accountAvatar}, other: {name:otherName, avatar:session.avatar},
    }) : '';

    const qualityNotes = [
      quality.timestamp_coverage_percentage != null && '有发送时间 ' + reportPercent(quality.timestamp_coverage_percentage),
      quality.text_coverage_percentage != null && '有文字内容 ' + reportPercent(quality.text_coverage_percentage),
      quality.sender_identification_percentage != null && '能分清发言人 ' + reportPercent(quality.sender_identification_percentage),
      quality.excluded_message_count != null && '未计入的系统消息 ' + count(quality.excluded_message_count),
      messageStats.ordinary_text != null && '普通文本 ' + count(messageStats.ordinary_text),
      messageStats.non_text_event_count != null && '图片、语音等 ' + count(messageStats.non_text_event_count),
    ].filter(Boolean);
    content('reportQualityNote', qualityNotes.join(' · '));
    $('reportQualityLimitations').innerHTML = asArray(quality.limitations).map(plainReportNote).filter(Boolean).map(item => '<p>' + escapeHtml(item) + '</p>').join('');
    show('reportQuality', qualityNotes.length || $('reportQualityLimitations').textContent);
    const metrics = renderReportMetrics(analysis.metrics || {}, messageStats);
    $('reportMetrics').innerHTML = metrics;
    pickMetrics(metricGroup);
    show('metricsSheet', metrics);
    content('reportMetricsConfidence', session.localStats ? '根据本机记录整理' : '来自本次报告');

    const risks = { ...(analysis.risks || {}), safety_items:asArray(analysis.safety?.items) };
    const level = String(risks.level || 'none').toLowerCase();
    const alert = ['urgent','high'].includes(level) || risks.safety_items.length || asArray(risks.safety_flags).some(f => ['high','urgent'].includes(f?.severity));
    const riskText = alert ? (level === 'urgent' ? '优先关注现实安全' : '需要留意') : REPORT_RISK_LABELS[level] || '请结合实际情况判断';
    content('reportRiskLevel', riskText);
    show('reportAlert', alert);
    content('reportAlertText', riskText + ' · 查看提示与建议');
    $('tabNext').classList.toggle('has-alert', Boolean(alert));
    $('reportRiskSection').classList.toggle('is-risk', Boolean(alert));
    $('reportRisks').innerHTML = renderReportRisks({ ...risks, level });
    show('reportRiskSection', alert || level !== 'none' || hasRows(risks.items) || hasRows(risks.safety_flags));
    $('reportActions').innerHTML = actions.length ? renderReportActions(actions) : '';
    show('actionSheet', actions.length);
    const growth = analysis.growth_review;
    const hasGrowth = clean(growth) || clean(growth?.summary) || clean(report.growthReview) ||
      ['strengths','reflection_points','reflections','next_steps','recommended_followups'].some(k => hasRows(growth?.[k]));
    $('growthReview').innerHTML = hasGrowth ? renderGrowthReview(growth, report.growthReview) : '';
    show('growthSheet', hasGrowth);
    const hasNext = hasGrowth || actions.length || !$('reportRiskSection').classList.contains('hidden');
    $('tabHistory').hidden = !hasHistory;
    $('tabInteraction').hidden = !hasInvestment && !patterns.length && !hasProfile && !hasExchange();
    $('tabNext').hidden = !hasNext;
    $('tabData').hidden = !metrics && !source && !qualityNotes.length && !hasRows(quality.limitations);
    const dataLink = $('summaryCounts').querySelector('button');
    if (dataLink) dataLink.hidden = $('tabData').hidden;
    select(active);
  }

  return { bind, render, reset, clear, remember, offset: () => scroll, timelineMode };
})();
