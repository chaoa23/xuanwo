'use strict';

// 近期动态只展示当前范围返回的资料。更换会话、版本或日期后丢弃迟到的请求。
window.RecentReport=(()=>{
  const ranges=[['update','本次更新'],['today','今天'],['3d','近 3 天'],['7d','近 7 天'],['30d','近 30 天']];
  const plots=[['messages','发言量'],['starts','主动联系'],['replies','回复用时'],['heatmap','活跃日历'],['share','发言占比']];
  const metrics=[['messages','消息数','条'],['starts','先开口','次'],['replyMinutes','一般多久回',''],['withinFive','5 分钟内回复',''],['activeDays','发言天数','天']];
  const kinds=new Map([['发现','spark'],['印证','check'],['修正','timeline'],['待观察','hour']]);
  const root=()=>document.getElementById('recentReport');
  const str=value=>typeof value==='string'?value.trim():'';
  const list=value=>Array.isArray(value)?value:[];
  const refs=value=>[...new Set(list(value).filter(ref=>/^m[1-9]\d{0,9}$/.test(ref)))].slice(0,3);
  const format=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:1});
  const count=n=>Number.isFinite(n) && n>=0?n:0;
  const person=side=>side==='self'?'你':side==='peer'?'对方':'未知';
  const pad=n=>String(n).padStart(2,'0');
  let owner='',currentSession,request=0,today='',ref,range='update',plot='messages',bar,content,date;
  function el(tag,cls,value) {
    const e=document.createElement(tag);
    if (cls) e.className=cls;
    if (value!==undefined) e.textContent=value;
    return e;
  }
  function icon(name) {
    const ns='http://www.w3.org/2000/svg';
    const glyph=document.createElementNS(ns,'svg'),use=document.createElementNS(ns,'use');
    glyph.setAttribute('class','ui-icon report-glyph');
    glyph.setAttribute('aria-hidden','true');
    use.setAttribute('href','#report-'+name);
    glyph.append(use);
    return glyph;
  }
  function button(cls,title,fn) {
    const b=el('button',cls,title);
    b.type='button';
    if (fn) b.addEventListener('click',fn);
    return b;
  }
  function segment(options,label,dataKey,activate) {
    const nav=el('div','recent-switch');
    nav.setAttribute('role','group');
    nav.setAttribute('aria-label',label);
    for (const [key,title] of options) {
      const b=button('',title,()=>activate(key));
      b.dataset[dataKey]=key;
      nav.append(b);
    }
    nav.addEventListener('keydown',e=>{
      const active=[...nav.children].filter(b=>!b.disabled);
      const index=active.indexOf(e.target);
      const next={Home:0,End:active.length-1,ArrowLeft:(index+active.length-1)%active.length,ArrowRight:(index+1)%active.length}[e.key];
      if (index<0 || !Number.isInteger(next)) return;
      e.preventDefault();
      active[next].focus({preventScroll:true});
      active[next].click();
    });
    return nav;
  }
  function choose(nav,key) {
    for (const b of nav.children) {
      const on=(b.dataset.recentRange || b.dataset.recentChart)===key;
      b.setAttribute('aria-pressed',String(on));
      b.tabIndex=on?0:-1;
    }
  }
  function heading(glyph,title) {
    const h=el('h3','',title);
    h.prepend(icon(glyph));
    return h;
  }
  function note(text) {
    const n=el('p','recent-note',text);
    n.setAttribute('role','status');
    return n;
  }
  function duration(n) {
    if (n===0) return '不足 1 秒';
    if (n<1) return Math.max(1,Math.round(n*60))+' 秒';
    const seconds=Math.round(n*60),mins=Math.round(n);
    if (mins>=60) return Math.floor(mins/60)+' 小时'+(mins%60?mins%60+' 分':'');
    return Math.floor(seconds/60)+' 分'+(seconds%60?seconds%60+' 秒':'钟');
  }
  function time(at) {
    const d=new Date(at);
    return at && Number.isFinite(+d) ? (d.getMonth()+1)+'月'+d.getDate()+'日 '+pad(d.getHours())+':'+pad(d.getMinutes()) : '';
  }
  function citations(container,items) {
    if (!items.length) return;
    const row=el('div','recent-refs');
    for (const ref of items) {
      const b=button('report-evidence-ref','原话 '+ref.slice(1));
      b.dataset.reportEvidenceRef=ref;
      b.dataset.tip='查看聊天原文和前后消息';
      row.append(b);
    }
    container.append(row);
  }

  function readingAction(copy) {
    const task=request, payload={...ref,range},session=owner;
    const row=el('div','recent-request'),status=el('small','','会调用已配置的 AI，可能产生费用');
    status.setAttribute('role','status');
    const ask=button('report-link','生成关系概况',async()=>{
      if (task!==request || ask.disabled) return;
      ask.disabled=true;
      ask.textContent='正在解读…';
      status.textContent='正在对照此前和这段时间的聊天';
      try {
        const result=await window.xuanwoApp.analyzeRecent({...payload,userSupplement:currentSession?.userSupplement || ''});
        if (task!==request) {
          if (session===owner && range===payload.range && result?.current) void load(range);
          return;
        }
        if (result?.current) { show(result);return; }
        status.textContent=result?.error || '暂时无法生成，请重试。';
      } catch { status.textContent='暂时无法生成，请重试。'; }
      ask.textContent='重新生成';
      ask.disabled=false;
    });
    ask.dataset.tip='仅解读已保存的所选记录和此前最多 30 条原话，长记录可能分段计费';
    row.append(ask,status);
    copy.append(row);
  }

  function revisionStatus(copy,data) {
    if (range!=='update' || !data.hasUpdate) return;
    const names={timeline:'关系时间线','topic_summary.emotional_phases':'情绪变化',
      'topic_summary.main_topics':'聊天话题','topic_summary.unresolved_questions':'未决问题',
      summary:'关系摘要',hero_summary:'关系概览',actions:'行动建议',portrait:'双方画像',
      risks:'风险提示',growth_review:'成长回顾',communication_profile:'沟通风格',
      interaction_patterns:'互动模式',contribution_analysis:'双方投入'};
    const labels=fields=>[...new Set(list(fields).map(f=>names[f]||names[f.split('.')[0]]).filter(Boolean))].join('、');
    const revision=data.revision;
    const changed=labels(revision?.fields),missing=labels(revision?.missing);
    const row=el('div','recent-request recent-revision');
    if (revision) row.append(el('small','',changed?'已修订 · '+changed:'本次仅更新近期动态和统计'));
    if (missing) row.append(el('small','','尚未修订 · '+missing));
    if (data.canRecheck) {
      const session=currentSession;
      const retry=button('report-link','复核本次更新',async()=>{
        if (retry.disabled || session!==currentSession) return;
        retry.disabled=true;
        retry.textContent='复核中…';
        try { await window.recheckReportUpdate(session); }
        finally { retry.disabled=false; retry.textContent='复核本次更新'; }
      });
      retry.dataset.tip='使用本次新增、相邻原话和报告要点核对遗漏，不重新读取微信';
      row.append(retry,el('small','','调用 API，可能产生费用'));
    }
    if (row.childElementCount) copy.append(row);
  }

  function overview(data) {
    const {current:c,previous:p,insight:s}=data;
    const wrap=el('section','recent-lead'),copy=el('div','recent-copy');
    const title=el('div','recent-eyebrow','近期关系概况');
    title.prepend(icon('timeline'));
    const before=str(s?.before),now=str(s?.now);
    const finding=list(s?.changes).find(r=>str(r.text) && r.type!=='待观察');
    const summary=str(s?.overview) || str(finding?.text);
    const fallback=!c.sharedDays ? '这段时间没有同一天互相发言的记录' :
      p && p.sharedDays!==c.sharedDays ? '双方都有发言的日子'+(p.sharedDays<c.sharedDays?'变多了':'变少了') :
      '这段时间有 '+format(c.sharedDays)+' 天双方都发过消息';
    const headline=str(s?.headline) || (s?.now?'最近的相处方式':fallback);
    copy.append(title,el('h3','recent-headline',headline));
    copy.append(el('p','',summary || '仅凭聊天次数还看不出关系是否改变。可以结合这段时间的原话，看看双方的态度和相处方式有什么不同。'));
    const evidence=refs(s?.evidence_refs);
    if (!now && !evidence.length && typeof window.xuanwoApp.analyzeRecent==='function') readingAction(copy);
    else citations(copy,evidence.length?evidence:refs(finding?.evidence_refs));
    revisionStatus(copy,data);
    wrap.append(copy);
    if (now || (finding && str(finding.text)!==summary)) {
      const track=el('div','recent-shift');
      function step(label,line) {
        const item=el('div');
        item.append(el('b','',label),el('p','',line));
        track.append(item);
      }
      if (now && before) step('此前',before);
      step(now?'现在':'观察',now || str(finding.text));
      wrap.append(track);
    }
    return wrap;
  }

  function totals({current:c,previous:p}) {
    const self=count(c.self.messages),peer=count(c.peer.messages),total=c.total;
    const wrap=el('section','report-sheet recent-facts');
    const split=el('div','recent-split'),numbers=el('div','recent-numbers'),ribbon=el('div','recent-ribbon');
    function fact(parent,name,value,unit) {
      const label=el('div','recent-fact',name);
      label.append(el('strong','',format(value)),unit);
      parent.append(label);
    }
    fact(split,'共发消息',total,'条');
    if (p) {
      const diff=total-p.total;
      split.firstChild.append(el('small','',diff?'比上期'+(diff>0?'多 ':'少 ')+format(Math.abs(diff))+' 条':'与上期持平'));
    }
    for (const [role,title,value] of [['self','你',self],['peer','对方',peer]]) {
      const item=el('span','is-'+role,title+' '+format(value)+' 条 · '+format(value/total*100)+'%');
      numbers.append(item);
      if (value) {
        const stripe=el('span','is-'+role);
        stripe.style.flexGrow=String(value);
        ribbon.append(stripe);
      }
    }
    split.append(ribbon,numbers);
    const days=el('div'),turns=el('div');
    fact(days,'双方都发言',c.sharedDays,'天');
    days.append(el('p','', '共聊 '+c.activeDays+' 天，'+(c.sharedDays===c.activeDays?'每天双方都发言':(c.activeDays-c.sharedDays)+' 天仅一方发言')));
    const n=c.self.starts+c.peer.starts;
    fact(turns,'重新开聊',n,'次');
    turns.append(el('p','',n?'你先开口 '+c.self.starts+' 次，对方 '+c.peer.starts+' 次':'未出现间隔 6 小时后重新开聊的记录'));
    wrap.append(split,days,turns);
    return wrap;
  }

  function comparisons(data) {
    const {current,previous,previousRange}=data;
    const panel=el('section','report-sheet recent-compare');
    panel.append(heading('pair',previous?'和上期相比':'双方互动明细'));
    const info=previous ? '上期 · '+str(previousRange) :
      data.coverage==='partial'?'记录仅覆盖部分时段，暂不比较变化':'没有可对照的完整时段';
    panel.append(el('div','recent-caption',info));
    const table=el('table','recent-table'),header=table.createTHead().insertRow();
    for (const [name,cls] of [['指标',''],['你','is-self'],['对方','is-peer']]) {
      const th=el('th',cls,name);
      th.scope='col';
      header.append(th);
    }
    const body=table.createTBody();
    for (const [key,title,unit] of metrics) {
      const tr=body.insertRow(),th=el('th','',title);
      th.scope='row';
      tr.append(th);
      if (key==='withinFive' && !current.withinFive) {tr.remove();continue;}
      const hint={starts:'间隔至少 6 小时',replyMinutes:'回复用时中位数',withinFive:'次数 / 总回复'}[key];
      if (hint) th.append(el('small','',hint));
      for (const side of ['self','peer']) {
        const rapid=key==='withinFive';
        const value=period=>rapid ? (period?.[side]?.replies && period.withinFive ?
          100*period.withinFive[side]/period[side].replies : null) : period?.[side]?.[key];
        const now=value(current),past=value(previous);
        const cell=tr.insertCell();
        const show=n=>rapid?format(n)+'%':key==='replyMinutes'?duration(n):format(n)+' '+unit;
        if (!Number.isFinite(now)) {
          cell.textContent='暂无回复';
          cell.dataset.tip='没有可计算的回复';
          continue;
        }
        cell.append(el('b','',show(now)));
        if (rapid) cell.append(el('span','',current.withinFive[side]+' / '+current[side].replies+' 次'));
        else if (Number.isFinite(past)) {
          const change=now-past;
          const direction=key==='replyMinutes'?(change>0?'慢':'快'):(change>0?'多':'少');
          const delta=el('span','recent-delta',!change?'与上期持平':'原 '+show(past)+' · '+direction+' '+show(Math.abs(change)));
          delta.dataset.tip='此前 '+show(past);
          delta.setAttribute('aria-label',delta.dataset.tip+'，'+(!change?'持平':(change>0?'增加':'减少')+show(Math.abs(change))));
          cell.append(delta);
        } else if (previous) cell.append(el('span','recent-no-baseline','上期无回复'));
        else if (key==='replyMinutes') cell.append(el('span','','共 '+current[side].replies+' 次回复'));
        if (key==='replyMinutes') cell.dataset.tip='基于 '+count(current[side].replies)+' 次回复';
      }
    }
    panel.append(table);
    return panel;
  }

  function graph({charts,current:c}) {
    if (typeof SessionCharts==='undefined') return null;
    const options=plots.filter(([key])=>SessionCharts.normalize(charts?.[key]));
    if (!options.length) return null;
    const panel=el('section','report-sheet report-visual recent-plot');
    const body=el('div','report-chart-body');
    body.setAttribute('aria-live','polite');
    const nav=segment(options,'近期图表','recentChart',draw);
    const caption=el('div','recent-readout');
    caption.setAttribute('aria-live','polite');
    function takeAway(key,chart) {
      if (key==='starts') return '隔了至少 6 小时再开聊，第一条消息算一次主动联系。整份记录开头的第一条不计入。';
      if (key==='replies') return '从一方最后一句算到另一方第一句，超过 24 小时不计。你回复了 '+c.self.replies+' 次，对方回复了 '+c.peer.replies+' 次。';
      if (key==='share') {
        const gap=c.self.messages-c.peer.messages;
        return gap?(gap>0?'你比对方':'对方比你')+'多发了 '+format(Math.abs(gap))+' 条消息。连续发出的短句会分开计数。':'双方发言一样多，各发了 '+format(c.self.messages)+' 条。';
      }
      if (key==='heatmap') {
        const days=chart.series.flatMap(s=>s.values.map((v,i)=>({day:s.cellLabels[i],v}))).sort((a,b)=>b.v-a.v);
        return '日历中最活跃的一天是 '+days[0].day+'，共 '+format(days[0].v)+' 条消息。颜色越深，当天消息越多。';
      }
      const totals=chart.labels.map((_,i)=>chart.series.reduce((sum,s)=>sum+s.values[i],0));
      const max=Math.max(...totals),idx=totals.indexOf(max);
      const peak=chart.labels.length===1?'本时段':chart.labels[idx]+(chart.subtitle==='每 1 天'?' 这天':' 起的时段');
      const tied=totals.filter(n=>n===max).length;
      const lead=totals.length===1?'本时段':tied===totals.length?'每个时段的消息数相同，'+peak:peak+(tied>1?'并列最活跃，':'最活跃，');
      return lead+'共 '+format(max)+' 条消息。你发了 '+format(chart.series[0].values[idx])+' 条，对方发了 '+format(chart.series[1].values[idx])+' 条。';
    }
    function draw(key) {
      const chart=SessionCharts.create(charts[key]);
      if (!chart) return;
      plot=key;
      caption.textContent=takeAway(key,charts[key]);
      caption.prepend(icon('spark'));
      body.replaceChildren(chart);
      choose(nav,key);
    }
    draw(options.some(([key])=>key===plot)?plot:options[0][0]);
    panel.append(body);
    if (options.length>1) panel.append(nav);
    panel.append(caption);
    return panel;
  }

  function moments(data) {
    const lines=list(data.clues).filter(q=>q && refs([q.ref]).length && str(q.text));
    const byId=new Map(lines.map(q=>[q.ref,q]));
    const items=[],used=new Set();
    for (const item of list(data.insight?.highlights)) {
      const evidence=refs(item?.evidence_refs);
      const line=evidence.map(id=>byId.get(id)).find(q=>q && !used.has(q.ref));
      if (!line) continue;
      used.add(line.ref);
      items.push({line,text:str(item.text),reason:str(item.reason),more:evidence.filter(id=>id!==line.ref)});
    }
    const explained=items.length>0;
    if (!explained) for (const line of lines.slice(-4)) items.push({line});
    if (!items.length) return null;
    const panel=el('section','report-sheet recent-clues');
    panel.append(heading('quote',explained?'值得留意的原话':'原话线索'));
    for (const {line,text,reason,more} of items.slice(0,4)) {
      const row=el('article','recent-moment');
      const b=button('recent-clue '+(line.side==='self'?'is-self':line.side==='peer'?'is-peer':'is-unknown'));
      b.dataset.reportEvidenceRef=line.ref;
      b.dataset.tip='查看聊天原文与前后消息';
      const meta=el('span','recent-byline',person(line.side));
      if (line.kind==='voice') meta.append(el('span','','语音转写'));
      meta.append(el('time','',time(line.at)),el('span','recent-open','看上下文 ›'));
      b.append(meta,el('span','recent-original',line.text));
      row.append(b);
      if (text && text!==line.text.trim() && text!==reason) row.append(el('strong','recent-topic',text));
      if (reason) row.append(el('p','recent-why',reason));
      citations(row,more || []);
      panel.append(row);
    }
    return panel;
  }

  function discoveries(insight) {
    const rows=list(insight?.changes).filter(item=>kinds.has(item?.type) && str(item.text));
    const advice=str(insight?.advice);
    if (!rows.length && !advice) return null;
    const panel=el('section','report-sheet recent-findings');
    if (rows.length) panel.append(heading('spark','这次的新发现'));
    for (const row of rows.slice(0,5)) {
      const entry=el('article','recent-change');
      const kind=el('span','recent-kind',row.type);
      kind.dataset.kind=row.type;
      kind.prepend(icon(kinds.get(row.type)));
      const body=el('div');
      body.append(el('p','',row.text));
      citations(body,refs(row.evidence_refs));
      entry.append(kind,body);
      panel.append(entry);
    }
    if (advice) {
      const action=el('div','recent-action');
      action.append(heading('leaf','近期建议'),el('p','',advice));
      panel.append(action);
    }
    return panel;
  }

  function show(data) {
    const {current,hasUpdate}=data;
    if (!current || !current.self || !current.peer || !Number.isFinite(current.total)) throw new Error('invalid range');
    range=data.key || range;
    bar.firstElementChild.disabled=hasUpdate===false;
    bar.firstElementChild.dataset.tip=hasUpdate===false?'更新报告并获得新增消息后可用':'只看上一次更新时新增的记录';
    choose(bar,range);
    date.textContent=str(data.range);
    date.prepend(icon('calendar'));
    if (!current.total) {
      const empty=el('section','report-sheet recent-empty');
      empty.append(icon('calendar'),el('h3','',range==='update'?'本次更新没有新增消息':'这段时间没有可用的聊天记录'));
      empty.append(el('p','','换一个时间范围，或点击报告上方的「更新」。'));
      const back=button('report-link','查看关系概览');
      back.dataset.reportLink='pageOverview';
      empty.append(back);
      content.replaceChildren(empty);
      return;
    }
    const lead=overview(data),pair=el('div','recent-pair'),chart=graph(data);
    if (chart) pair.append(chart);
    pair.append(comparisons(data));
    const insights=el('div','recent-pair recent-insights');
    const clues=moments(data),findings=discoveries(data.insight);
    if (clues) insights.append(clues);
    if (findings) insights.append(findings);
    content.replaceChildren(lead,totals(data),pair);
    if (insights.childElementCount) content.append(insights);
    const notes=list(data.notes).filter(str);
    if (notes.length) {
      const details=el('details','report-footnote recent-method');
      details.append(el('summary','','统计说明'));
      for (const text of notes) details.append(el('p','',text));
      content.append(details);
    }
  }

  async function load(key) {
    const task=++request;
    range=key;
    choose(bar,key);
    date.textContent='';
    content.setAttribute('aria-busy','true');
    content.replaceChildren(note('正在整理近期聊天…'));
    try {
      const data=await window.xuanwoApp.getRecentActivity({...ref,range:key});
      if (task!==request) return;
      show(data);
    } catch {
      if (task!==request) return;
      const error=note('暂时无法读取这段记录。');
      error.append(button('report-link','重试',()=>void load(key)));
      content.replaceChildren(error);
    } finally {
      if (task===request) content.removeAttribute('aria-busy');
    }
  }
  function clear() {
    ++request;
    owner=today='';
    currentSession=null;
    range='update';
    plot='messages';
    bar=content=date=ref=null;
    root()?.replaceChildren();
  }
  function render(session) {
    if (!root()) return;
    const source=getSessionSourceReference(session);
    if (!session?.analysisSnapshotId || !source) {
      clear();
      root().append(note('这份报告没有可读取的聊天记录。'));
      return;
    }
    const id=JSON.stringify([source.sessionId,source.sourceVersionId,session.analysisSnapshotId]);
    const localDay=new Date().toDateString();
    if (id===owner && content?.isConnected) {
      currentSession=session;
      if (today!==localDay) {today=localDay;void load(range);}
      return;
    }
    clear();
    owner=id;
    currentSession=session;
    today=localDay;
    ref={...source,analysisSnapshotId:session.analysisSnapshotId};
    bar=segment(ranges,'查看时间范围','recentRange',key=>{if (key!==range) void load(key);});
    date=el('span','recent-date');
    const tools=el('div','recent-tools');
    tools.append(bar,date);
    content=el('div','recent-content');
    root().replaceChildren(tools,content);
    void load(range);
  }
  return {render,clear};
})();
