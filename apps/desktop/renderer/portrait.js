'use strict';

window.PortraitPage = (() => {
  const dimensions = {values:'恋爱观', communication:'表达方式', pace:'相处节奏', interests:'兴趣爱好', lifestyle:'日常习惯', conflict:'处理分歧'};
  const signals = {explicit:'直接表达喜欢', warm:'有主动靠近的迹象', friendly:'友好回应', reserved:'有所保留', boundary:'明确了界限', unknown:'暂时看不出'};
  const fit = {aligned:'有不少合拍之处', mixed:'有共鸣，也有差异', different:'相处方式有差异', boundary:'先尊重彼此的界限', unknown:'还需要多了解'};
  const categories = [
    ['traits','性格特点','spark'], ['values','恋爱观','heart'], ['habits','相处习惯','calendar'],
    ['interests','兴趣爱好','star'],
  ];
  const text = value => escapeHtml(typeof value === 'string' ? value.trim() : '');
  const rows = value => Array.isArray(value) ? value : [];
  const refs = list => reportRefs(rows(list).filter(r=>typeof r === 'string' && /^m[1-9][0-9]*$/.test(r)).slice(0,3));
  const board = () => document.getElementById('portraitBoard');
  const pending = new Set();
  const checked = new WeakMap();
  let key = '', current = null, panel = 'people';
  function identity(session) {
    return JSON.stringify([session.id, session.serverSessionId, session.sourceVersionId, session.analysisSnapshotId]);
  }
  function clear() {
    board().replaceChildren();
    key = '';
    current = null;
    topic=reading='';
    panel = 'people';
  }

  function face(session, name, mine) {
    const src = mine ? session.accountAvatar : session.avatar;
    const avatar = /^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(src) ? src : '';
    return renderSessionAvatar({displayName:name, avatar}, 'portrait-avatar', name);
  }
  function person(session, name, data, mine) {
    const words = rows(data?.traits).filter(item=>refs(item?.evidence_refs)).slice(0,2).map(item=>text(item?.text)).filter(Boolean);
    return '<div class="portrait-person ' + (mine ? 'mine' : 'other') + '">' +
      face(session,name,mine) + '<div><h3 data-tip="' + text(name) + '">' + text(name) + '</h3>' +
      (words.length ? '<p>' + words.join(' · ') + '</p>' : '') + '</div></div>';
  }

  // 六个方向等权，没法对照的方向不进分母。小样本保留项数，避免只有一项就显示 100%。
  function dial(comparisons) {
    const total = comparisons.length;
    const same = comparisons.filter(c=>c.match==='similar').length;
    const n = total >= 2 ? Math.round(same / total * 100) : null;
    const ratio = !n ? '' : '<circle class="match-value" cx="65" cy="65" r="55" pathLength="100" stroke-dasharray="' + n + ' 100"/>';
    return '<div class="match-dial" data-tip="相似的方面占可对照方面的比例">' +
      '<svg viewBox="0 0 130 130" aria-hidden="true"><circle cx="65" cy="65" r="55"/>' + ratio + '</svg>' +
      '<b>' + (n==null ? '待了解' : n + '<small>%</small>') + '</b><span>相似度</span></div>' +
      '<span class="match-count">' + (total ? total+' 项可比 · '+same+' 项相似' : '缺少双方的描述') + '</span>';
  }
  function ripples() {
    let lines = '';
    for(let i=0;i<11;i++) {
      lines+='<path d="M-10 ' + (108+i*8) + ' C 190 '+(20+i*7)+' 300 '+(244-i*7)+' 510 '+(105+i*2)+
        ' S 840 '+(10+i*11)+' 1030 '+(74+i*8)+'"/>';
    }
    return '<svg class="portrait-ripples" viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden="true">' + lines + '</svg>';
  }
  function signalCard(data, who, peer, mine) {
    const s = data || {};
    const level = Object.hasOwn(signals,s.level) ? s.level : 'unknown';
    const icon = level==='boundary' ? 'shield' : level==='unknown' ? 'question' : level==='friendly' ? 'smile' : 'heart';
    const name = who === peer ? (mine ? '你对对方' : '对方对你') : text(who)+' 对 '+text(peer);
    const counter = s.counter && refs(s.counter_refs) ? '<div class="signal-counter"><small>也要留意</small> '+text(s.counter)+refs(s.counter_refs)+'</div>' : '';
    return '<article class="signal-card '+ (mine?'mine':'other') +'"><header>' + reportGlyph(icon) +
      '<span data-tip="'+name+'">'+name+'</span><b>'+signals[level]+'</b></header>' +
      '<p>'+ (text(s.reason) || '这段聊天里没有足够的表达。')+'</p>'+refs(s.evidence_refs)+counter+'</article>';
  }
  // 两幅风景分别沿着左右两位联系人的主题色绘制，文字区域留出渐隐的水面。
  function landscape(mine) {
    const paint = mine ? ['#c5e5d9','#9ecfbf','#70b3a5','#338d80','#196b60','#ffcb76'] :
      ['#fae3c6','#f5c49d','#e89671','#c96950','#984e40','#f7a25a'];
    const [far,middle,near,bank,pine,sun]=paint;
    const trees=(x,y,h,n,step,dir)=>Array.from({length:n},(_,i)=>{
      const height=h*(.38+.62*Math.abs(Math.sin(5+i*2.16)));
      return '<path transform="translate('+(x+i*step)+' '+(y+i*dir)+') scale('+height/40+')" d="M0 0v-40l-4 12 2-1-5 10 3-1-6 11 8-2L-1 0Z M0-40l5 13-3-2 6 12-4-1 6 10-9-3L1 0Z"/>';
    }).join('');
    const water=Array.from({length:22},(_,i)=>{
      const w=3+(i*19)%39;
      const x=154+(i*59)%140;
      return '<path opacity="'+(.25+.45*(i%3)/2)+'" d="M'+x+' '+(110+(i*11)%41)+'h'+w+'"/>';
    }).join('');
    const hills = mine
      ? '<path fill="'+far+'" d="M0 113Q50 96 106 87l34-21 16 3 24-15q8-7 16-2l27 15 33-34 20 13 40-17v82Z"/>'+
        '<path fill="'+middle+'" d="M35 110l51-15 44-16 15 1 27-11 12 1 20 11 19-4 14-8 34-17 5 1 38-23v82Z"/>'+
        '<path fill="'+near+'" d="M96 108q52-21 83-16c31 1 46-11 68-15 28-6 46-18 72-30v62Z"/>'
      : '<path fill="'+far+'" d="M0 108q48-15 97-31 27-15 62-28c39-10 54 38 81 23s33-42 76-44v83Z"/>'+
        '<path fill="'+middle+'" d="M5 110q49-11 102-32c61-31 88 34 140-1 18-13 44-34 74-35v67Z"/>'+
        '<path fill="'+near+'" d="M45 109c73-7 77-40 138-22s82-4 135-28v51Z"/>';
    const x=mine?186:216;
    return '<svg class="landscape" viewBox="0 0 310 158" preserveAspectRatio="none" aria-hidden="true">'+
      '<circle cx="'+x+'" cy="45" r="33" fill="#fffefa" opacity=".3"/><circle cx="'+x+'" cy="45" r="23" fill="'+sun+'"/>'+
      '<path d="M96 46h87l-60 3H89zm93 8h51l-64 3h-25Z" fill="#fff" opacity=".65"/>'+hills+
      '<path d="M0 108h310v50H0Z" fill="'+far+'"/>'+
      '<path d="M124 109l61 8-30 5 109 9 46 9v-32Z" fill="'+middle+'" opacity=".6"/>'+
      '<g stroke="#fff9e8" fill="none" stroke-width="1.6" stroke-linecap="round">'+water+'</g>'+
      '<path d="M123 110q58-2 100-14l87-14v25l-90 2Z" fill="'+bank+'"/>'+
      '<g fill="'+bank+'">'+trees(212,101,23,18,6,-.92)+'</g>'+
      '<path d="M142 153q38-8 57-9 26-4 48-14 44-11 63-12v40H97Z" fill="'+bank+'"/>'+
      '<path d="M181 158q53-12 83-19t46-16v35Z" fill="'+pine+'"/>'+
      '<g fill="'+pine+'">'+trees(249,143,66,9,8,-2.3)+'</g>'+
      '<g stroke="'+pine+'" stroke-width="1.6" stroke-linecap="round" fill="none"><path d="M123 40q5-1 8 3 1-5 7-6m4-11q6 0 9 4 3-6 8-6m87 9q4-1 6 2 1-4 6-5"/></g>'+
      '<path fill="'+pine+'" d="M170 131h25q-4 6-10 5h-8Z"/><path d="M183 130v-16l-10 15Z" fill="#fffdf5"/><path d="m185 116 7 13h-7Z" fill="'+sun+'"/></svg>';
  }
  const typeNames = {
    INFP:'调停者', INFJ:'提倡者', ENFP:'竞选者', ENFJ:'主人公',
    ISTJ:'物流师', ISFJ:'守护者', ESTJ:'总经理', ESFJ:'执政官',
    INTJ:'建筑师', INTP:'逻辑学家', ENTJ:'指挥官', ENTP:'辩论家',
    ISTP:'鉴赏家', ISFP:'探险家', ESTP:'企业家', ESFP:'表演者'
  };
  const letters={I:'内向', E:'外向', S:'实感', N:'直觉', T:'思考', F:'情感', J:'判断', P:'感知'};
  const validType=person=>/^[EI][SN][TF][JP]$/.test(person?.mbti?.text) && refs(person.mbti.evidence_refs) ? person.mbti : null;
  const provenance=t=>(t.carried?'沿用上次 · ':'')+(t.kind==='inferred'?'AI 推测':'本人提到');
  function profileCard(data,session,name,side) {
    const mine=side==='self';
    const type=validType(data);
    const words=rows(data?.traits).filter(t=>refs(t.evidence_refs)).slice(0,2).map(t=>t.text).join(' · ');
    const summary=text(type?.overview || words);
    return '<article class="profile '+(mine?'mine':'other')+'">'+
      '<div class="profile-art">'+landscape(mine)+'<div class="profile-who">'+face(session,name,mine)+
      '<h3 data-tip="'+text(name)+'">'+text(name)+'</h3></div>'+
      (type?'<div class="type-name"><b>'+type.text+'</b>'+typeNames[type.text]+'</div>'+
        '<div class="letter-keys">'+[...type.text].map(l=>'<span>'+letters[l]+'</span>').join('')+'</div>':
        '<div class="type-empty">MBTI 暂未确定</div>')+'</div>'+
      '<div class="profile-body"><p>'+(summary || '还需要一些能看出个人偏好的聊天。')+'</p>'+
      (type?'<div class="type-actions"><span>MBTI · '+provenance(type)+'</span><button type="button" class="read-type" data-read-type="'+side+
        '" aria-expanded="false" aria-controls="typeInsights">'+reportGlyph('book')+'性格解读</button></div>':'')+'</div></article>';
  }
  function insight(data,name,mine) {
    const t=validType(data);
    if(!t)return '';
    const sections=[['strength','相处中的长处','spark'],['friction','容易产生的误会','topic'],['connection','怎样回应更贴心','dialogue']];
    const parts=sections.map(([k,title,icon])=>!text(t[k])?'':'<article><h4>'+reportGlyph(icon)+title+'</h4><p>'+text(t[k])+'</p></article>').join('');
    return '<div class="reading '+(mine?'mine':'other')+'"><div class="reading-top"><h3>'+text(name)+' · '+t.text+' '+typeNames[t.text]+'</h3>'+
      '<button type="button" data-close-type>关闭</button></div>'+
      '<div class="preference-pairs">'+['IE','NS','FT','JP'].map((pair,i)=>'<div><small>'+['精力来源','关注的信息','决策偏好','生活方式'][i]+'</small>'+[...pair].map(l=>'<span class="'+(t.text.includes(l)?'chosen':'')+'">'+l+' '+letters[l]+'</span>').join('')+'</div>').join('')+'</div>'+
      (parts?'<div class="reading-parts">'+parts+'</div>':'<p>'+text(t.overview || '这份旧画像只记录了类型，可以在上方补充性格解读。')+'</p>')+
      '<div class="reading-sources">'+(t.kind==='inferred'?'推测参考':'类型自述')+refs(t.evidence_refs)+'</div></div>';
  }
  function sourceIcons(item) {
    const ids=[...new Set(rows(item.evidence_refs).filter(r=>typeof r==='string' && /^m[1-9][0-9]*$/.test(r)))].slice(0,3);
    return '<span class="habit-refs">'+ids.map(id=>{
      const caption='查看原话 '+id.slice(1)+' 和前后消息';
      return '<button type="button" data-tip="'+caption+'" aria-label="'+caption+'" data-report-evidence-ref="'+id+'">'+reportGlyph('quote')+'</button>';
    }).join('')+'</span>';
  }
  function ledger(p,a,b) {
    const group=([field,label,icon])=>{
      const content=(person,side,name)=>{
        const list=rows(person?.[field]).filter(t=>t?.text && refs(t.evidence_refs));
        const items=list.map(item=>'<div class="habit"><span>'+text(item.text)+'</span>'+sourceIcons(item)+'</div>').join('');
        return '<div class="'+side+'" aria-label="'+text(name)+'">'+(items||'<small>还没聊到</small>')+'</div>';
      };
      if(!rows(p.self?.[field]).length && !rows(p.other?.[field]).length)return '';
      return '<section class="habit-group"><h4>'+reportGlyph(icon)+label+'</h4><div class="habit-pair">'+content(p.self,'mine',a)+content(p.other,'other',b)+'</div></section>';
    };
    const cards=categories.map(group).join('');
    if(!cards)return '';
    return '<section class="report-sheet preferences"><header><h3>'+reportGlyph('pair')+'性格与偏好</h3><div class="habit-legend"><span class="mine">'+text(a)+'</span><span class="other">'+text(b)+'</span></div></header>'+cards+'</section>';
  }
  const icons={values:'heart', communication:'dialogue', pace:'clock',interests:'star',lifestyle:'calendar', conflict:'peace'};
  let topic='', reading='';
  function compare(comparisons,a,b,p) {
    const same=comparisons.filter(c=>c.match==='similar');
    const diff=comparisons.filter(c=>c.match==='different');
    const missing=Object.keys(dimensions).filter(d=>!comparisons.some(c=>c.dimension===d));
    const items=[...same,...diff];
    if (!items.some(d=>d.dimension===topic)) topic=items[0]?.dimension || '';
    const cards=items.map(c=>'<button type="button" class="match-item '+c.match+'" data-compare="'+c.dimension+
      '" aria-pressed="'+(c.dimension===topic)+'">'+reportGlyph(icons[c.dimension])+'<b>'+dimensions[c.dimension]+
      '</b><span class="match-result">'+(c.match==='similar'?'相似':'有差异')+'</span></button>').join('');
    const quote=(name,side,words,lines)=>'<div class="quote-side '+side+'"><b>'+text(name)+'</b><p>'+text(words)+'</p>'+refs(lines)+'</div>';
    const detail=items.map(c=>'<article class="match-reading" data-comparison="'+c.dimension+'" '+(topic!==c.dimension?'hidden':'')+'>'+
      '<h3>'+reportGlyph(icons[c.dimension])+dimensions[c.dimension]+'</h3>'+
      '<div class="quote-pair">'+quote(a,'mine',c.self,c.self_refs)+quote(b,'other',c.other,c.other_refs)+'</div>'+
      '<div class="match-why">'+reportGlyph('spark')+'<p>'+text(c.reason)+'</p></div></article>').join('');
    return (cards?'<section class="report-sheet compare-sheet"><header><h3>'+reportGlyph('pattern')+'合拍的地方与差异</h3>'+
      '<span>'+same.length+' 项相似 · '+diff.length+' 项不同</span></header><div class="match-grid">'+cards+'</div>'+detail+
      (missing.length?'<div class="not-yet">还没聊到足够细节<span>'+missing.map(k=>dimensions[k]).join('、')+'</span></div>':'')+'</section>':'')+
      (text(p.advice)?'<div class="portrait-advice">'+reportGlyph('leaf')+'<b>相处建议</b><p>'+text(p.advice)+'</p></div>':'');
  }
  function select(next,scroll=false) {
    panel=next;
    for(const button of board().querySelectorAll('[data-portrait-tab]'))button.setAttribute('aria-pressed',String(button.dataset.portraitTab===panel));
    for(const section of board().querySelectorAll('[data-portrait-section]'))section.hidden=section.dataset.portraitSection!==panel;
    if(scroll) {
      const stack=document.querySelector('.view-stack');
      if(stack)stack.scrollTop=0;
    }
  }
  function setReading(side,scroll=false) {
    reading=side;
    const container=board().querySelector('#typeInsights');
    if(!container)return;
    for(const button of board().querySelectorAll('[data-read-type]'))button.setAttribute('aria-expanded',String(side===button.dataset.readType));
    container.hidden=!side;
    for(const detail of container.children)detail.hidden=detail.dataset.typeSide!==side;
    if(side && scroll) {
      container.scrollIntoView({block:'nearest',behavior:'instant'});
      container.querySelector('[data-type-side="'+side+'"] [data-close-type]').focus({preventScroll:true});
    }
  }
  function render(session, analysis, myName, otherName) {
    const nextKey=identity(session);
    if (nextKey!==key) {panel='people';topic=reading='';}
    key=nextKey;
    current={session,analysis,myName,otherName};
    const p = analysis.portrait;
    // 旧版可能只留下两人的完整 MBTI，其他画像字段却为空。每份本地副本核对一次。
    const version=key+JSON.stringify(p);
    if (session.serverSessionId && session.sourceVersionId && session.analysisSnapshotId &&
        !pending.has(key) && checked.get(session)!==version) {
      checked.set(session,version);
      void restore(current,key);
    }
    const comparisons = rows(p?.comparisons).filter(c=>c && Object.hasOwn(dimensions,c.dimension) &&
      ['similar','different'].includes(c.match) && refs(c.self_refs) && refs(c.other_refs))
      .filter((c,i,list)=>list.findIndex(v=>v.dimension===c.dimension)===i);
    const a=myName===otherName?myName+'（你）':myName;
    const b=myName===otherName?otherName+'（对方）':otherName;
    const hero='<div class="portrait-cover">'+ripples()+person(session,a,p?.self,true)+
      '<div class="portrait-link">'+(p?dial(comparisons):reportGlyph('heart'))+'</div>'+person(session,b,p?.other,false)+'</div>';
    if (!p) {
      const busy=pending.has(key);
      const available = session.serverSessionId && session.sourceVersionId && session.analysisSnapshotId;
      board().innerHTML = '<section class="portrait-intro">'+hero+'<div class="portrait-invite"><h3>你们有哪些地方合拍？</h3><p>'+
        (available ? '从这份聊天记录中，分别看两个人的性格、恋爱观、兴趣和好感信号。' : '这份旧报告缺少原始聊天记录，请重新导入后分析。')+'</p>'+
        (available ? '<button type="button" class="button primary" data-portrait-generate '+(busy?'disabled':'')+'>'+(busy?'正在整理画像…':'生成双方画像')+'</button>'+
          '<small>会将这份聊天记录发给已配置的 AI 服务，可能产生费用。</small>' : '')+
        '<p role="status" class="portrait-error"></p></div></section>';
      return;
    }
    const grade=Object.hasOwn(fit,p.compatibility?.level)?p.compatibility.level:'unknown';
    const message=text(p.compatibility?.summary);
    const ready=!!(session.serverSessionId && session.sourceVersionId && session.analysisSnapshotId);
    const needsType=ready && (p.typesOnly || [p.self,p.other].some(person=>!validType(person)?.overview));
    const busy=pending.has(key);
    board().innerHTML='<div class="portrait-toolbar"><div class="portrait-nav" role="group" aria-label="画像视图">'+
      '<button type="button" data-portrait-tab="people">'+reportGlyph('pair')+'个人画像</button>'+
      '<button type="button" data-portrait-tab="match">'+reportGlyph('pattern')+'合拍对照</button></div>'+
      (needsType?'<button class="enrich-type" type="button" data-enrich '+(busy?'disabled':'')+'>'+reportGlyph('spark')+
        (busy?'分析中…':p.typesOnly?'补充完整画像':'补充性格解读')+'</button>':'')+'</div>'+
      '<div class="type-consent" hidden><span>会把这份会话的文字发给已配置的 AI 服务，可能产生费用。</span>'+
        '<button type="button" data-cancel-enrich>取消</button><button type="button" class="button primary" data-portrait-generate>开始分析</button></div>'+
      '<p role="status" class="portrait-error"></p>'+
      '<div data-portrait-section="people" class="traits-sheet"><div class="profile-pair">'+
        profileCard(p.self,session,a,'self')+profileCard(p.other,session,b,'other')+'</div>'+
      '<section class="report-sheet" id="typeInsights" hidden>'+
        '<div data-type-side="self">'+insight(p.self,a,true)+'</div><div data-type-side="other">'+insight(p.other,b,false)+'</div></section>'+
      '<section class="report-sheet signals-sheet"><header><h3>'+reportGlyph('heart')+'双向好感</h3></header>'+
      '<div class="signal-pair">'+signalCard(p.self?.affection,a,b,true)+signalCard(p.other?.affection,b,a,false)+'</div></section>'+
      ledger(p,a,b)+'</div><div data-portrait-section="match"><section class="portrait-intro">'+hero+
      '<div class="match-summary"><b>'+fit[grade]+'</b>'+(message?'<p>'+message+'</p>':'')+'</div></section>'+
      compare(comparisons,a,b,p)+'</div>';
    select(panel);
    setReading(reading);
  }
  async function restore({session,analysis,myName,otherName},requestKey) {
    const before=session.report?.analysisResult;
    try {
      const portrait=await window.xuanwoApp.restorePortrait({sessionId:session.serverSessionId,
        sourceVersionId:session.sourceVersionId,analysisSnapshotId:session.analysisSnapshotId});
      if (!portrait || requestKey!==identity(session) || pending.has(requestKey) || !state.sessions.includes(session) ||
          session.report?.analysisResult!==before || JSON.stringify(portrait)===JSON.stringify(analysis.portrait)) return;
      session.report.analysisResult={...(before || analysis),portrait};
      checked.set(session,requestKey+JSON.stringify(portrait));
      saveUserSessions();
      if (requestKey===key && current?.session===session) render(session,session.report.analysisResult,myName,otherName);
    } catch { checked.delete(session); }
  }
  async function generate() {
    const {session,analysis,myName,otherName}=current;
    const requestKey=key;
    if(pending.has(requestKey))return;
    pending.add(requestKey);
    render(session,analysis,myName,otherName);
    let error='';
    try {
      const portrait=await window.xuanwoApp.generatePortrait({sessionId:session.serverSessionId,
        sourceVersionId:session.sourceVersionId,analysisSnapshotId:session.analysisSnapshotId,enrichTypes:!!analysis.portrait && !analysis.portrait.typesOnly});
      if (requestKey!==identity(session) || !state.sessions.includes(session)) return;
      if (!portrait) throw new Error('还没有足够的聊天内容。');
      session.report.analysisResult={...(session.report.analysisResult || analysis), portrait};
      saveUserSessions();
    } catch(e) { error=e.message||'这次没能生成画像，请稍后再试。'; }
    finally {
      pending.delete(requestKey);
      if(requestKey===key && current?.session===session && requestKey===identity(session)) {
        render(session,session.report.analysisResult || analysis,myName,otherName);
        const note=board().querySelector('.portrait-error');
        if(note)note.textContent=error;
      }
    }
  }
  function bind() {
    board().addEventListener('click',e=>{
      const button=e.target.closest('button');
      if (!button) return;
      if (button.hasAttribute('data-portrait-generate')) void generate();
      if (button.dataset.portraitTab) select(button.dataset.portraitTab,true);
      if (button.hasAttribute('data-enrich')) {
        const notice=board().querySelector('.type-consent');
        notice.hidden=false;
        notice.querySelector('[data-portrait-generate]').focus();
      }
      if (button.hasAttribute('data-cancel-enrich')) {
        board().querySelector('.type-consent').hidden=true;
        board().querySelector('[data-enrich]').focus();
      }
      if (button.dataset.readType) setReading(button.dataset.readType===reading?'':button.dataset.readType,true);
      if (button.hasAttribute('data-close-type')) {
        const old=reading;
        setReading('');
        board().querySelector('[data-read-type="'+old+'"]')?.focus();
      }
      if (button.dataset.compare) {
        topic=button.dataset.compare;
        for (const item of board().querySelectorAll('[data-compare]'))item.setAttribute('aria-pressed',String(item.dataset.compare===topic));
        for (const detail of board().querySelectorAll('[data-comparison]'))detail.hidden=detail.dataset.comparison!==topic;
        board().querySelector('[data-comparison="'+topic+'"]').scrollIntoView({block:'nearest',behavior:'instant'});
      }
    });
  }
  return {bind,clear,render};
})();
