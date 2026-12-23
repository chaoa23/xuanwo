'use strict';

const $ = id => document.getElementById(id);
const api = window.xuanwoApp;
const put = (id, value) => { $(id).textContent = value || ''; };
const show = (id, on) => { $(id).hidden = !on; };
const click = (id, fn) => $(id).addEventListener('click', fn);
const {element,icon,formatTime}=window.RecordThread;
function localMinute(ms) {
  const date = new Date(ms);
  return new Date(ms-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}

const {selectionLimit}=MessageDisplay;
const log = $('advisorHistory');
const recordList = $('advisorRecords');
const pane = $('advisorScroll');
// Keep the cards aligned with the footer even with overlay scrollbars or display scaling.
new ResizeObserver(() => {
  pane.style.setProperty('--scroll-width', (pane.offsetWidth - pane.clientWidth) + 'px');
}).observe(pane);
const tabs = {history:'advisorRecord', manual:'advisorManual', live:'advisorLive'};
const status = {
  listening:'正在等待新消息', answered:'你已回复，等待下一条', pending:'收到新消息',
  transcribing:'语音转写中', thinking:'正在想回复', question:'等你回答', ready:'建议已就绪', failed:'未能生成建议',
};
let profile, source, mode, step, lastAt, followUpCount=0;
let rows=[], selected=[], index=new Map();
let loading=false, sending=false, active=false, more=false, revision=0;
const floatKey='xuanwo.advisor.showFloat';
let showFloat=true,switchingFloat=false,queuedFloat;
try { showFloat=localStorage.getItem(floatKey)!=='off'; } catch {}
const voiceStates=new Map();
const call = (action, data={}) => api.advisor(action, {token:profile.token,...data});
const pending = () => sending || ['pending','thinking','transcribing','question'].includes(step);
const locked = () => active || pending() || loading;
const selectable = row => !row.unavailable && row.at>0 && row.at<=Date.now() &&
  ['peer','self'].includes(row.side) && (row.kind==='voice' || row.kind==='text' && row.text?.trim() ||
    row.kind==='other' && MessageDisplay.selectableMedia(row.mediaType));
function notice(text='') {
  put('advisorError', text);
  show('advisorError', !!text);
  if (text) pane.scrollTop = 0;
}
// 本地备注只用于军师窗口展示，消息正文、引用作者和发送给模型的资料仍保留原样。
function showContact() {
  profile.name=profile.remarkName || profile.originalName || '对方';
  put('advisorName',profile.name);
  $('advisorAvatar').replaceChildren(RecordThread.avatar(profile));
  for (const row of rows) {
    const node=index.get(row.id);
    if (!node || row.side!=='peer') continue;
    node.dataset.tip=profile.name+'  '+formatTime(row.at,true);
    if (node.hasAttribute('aria-label')) node.setAttribute('aria-label',profile.name+'，'+formatTime(row.at)+'，'+(RecordThread.description(row) || '语音消息'));
    if (!profile.avatar) node.querySelector('.adv-avatar')?.replaceChildren(Array.from(profile.name)[0]);
  }
}
function context() {
  const {headline, selfTraits, otherTraits} = profile.context || {};
  put('advisorHeadline',headline || '结合你们的相处方式和最近聊天');
  const wrap = $('advisorTraits');
  wrap.replaceChildren();
  for (const [name, traits] of [['你',selfTraits],[profile.name || '对方',otherTraits]]) {
    if (!Array.isArray(traits) || !traits.length) continue;
    const line = element('div');
    const text = traits.join(' · ');
    line.dataset.tip = name+'  '+text;
    line.append(element('b','',name),element('span','',text));
    wrap.append(line);
  }
  put('advisorBasisText','模型 '+profile.model+' 会参考时间、关系画像、相关聊天和你的补充，并用你在这段聊天里的短句、标点和常用语气来拟回复。');
  put('advisorSupplement',profile.supplement ? '给 AI 的补充 · '+profile.supplement : '');
}
// 保存选择的方向和所在页面。消息、同意状态、监听状态只属于当前窗口。
let panel='settings', actionId='', savingPreferences=false, preferenceRevision=0;
const pages={settings:'advisorSettingsTab',review:'advisorReviewTab'};
const picker=$('advisorActionPicker');
const actionList=()=>profile?.actions || [];
function showPreference() {
  const selected=actionList().find(item=>item.id===actionId);
  actionId=selected?.id || '';
  put('advisorActionName',selected?.title || '自动参考报告');
  for (const option of $('advisorActions').querySelectorAll('input')) option.checked=option.value===actionId;
  for (const item of $('advisorActionReview').children) {
    item.setAttribute('aria-current',String(item.dataset.action===actionId));
  }
}
function buildActions() {
  const list=$('advisorActions'), review=$('advisorActionReview');
  list.replaceChildren();
  review.replaceChildren();
  const actions=actionList();
  show('advisorNextSteps',actions.length>0);
  const auto={id:'',title:'自动参考报告',detail:actions.length?'根据当前聊天和报告中的建议选择合适的回应。':'当前报告没有单独的行动建议，将结合关系分析和最近的聊天拟回复。'};
  for (const {id,title,detail} of [auto,...actions]) {
    const label=element('label'), radio=element('input'), copy=element('span');
    radio.type='radio';
    radio.name='advisorAction';
    radio.value=id;
    copy.append(element('b','',title));
    if (detail) copy.append(element('small','',detail));
    label.append(radio,copy);
    list.append(label);
    if (id) {
      const row=element('li');
      row.dataset.action=id;
      row.append(element('b','',title));
      if (detail) row.append(element('p','',detail));
      review.append(row);
    }
  }
  showPreference();
}
async function savePreferences() {
  if (!profile) return;
  const request=++preferenceRevision;
  const preferences={actionId,panel,preferredMode:mode};
  savingPreferences=true;
  render();
  try {
    const saved=await call('preferences',preferences);
    if (request!==preferenceRevision) return;
    Object.assign(profile,preferences,saved);
    actionId=profile.actionId;
  } catch (error) {
    if (request!==preferenceRevision) return;
    actionId=profile.actionId || '';
    notice(error.message || '未能保存军师设置，请重试。');
  } finally {
    if (request===preferenceRevision) {
      savingPreferences=false;
      showPreference();
      render();
    }
  }
}
function switchPage(next) {
  if (!profile || sending || step!=='setup' || panel===next) return;
  panel=next;
  picker.open=false;
  pane.scrollTop=0;
  void savePreferences();
  $(pages[next]).focus();
}
for (const [key,id] of Object.entries(pages)) {
  click(id,()=>switchPage(key));
  $(id).addEventListener('keydown',event=>{
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    switchPage(event.key==='Home'?'settings':event.key==='End'?'review':key==='settings'?'review':'settings');
  });
}
click('advisorBackToSettings',()=>switchPage('settings'));
$('advisorActions').addEventListener('change',event=>{
  if (event.target.name!=='advisorAction' || !profile || sending) return;
  actionId=event.target.value;
  showPreference();
  void savePreferences();
});
function closePicker() {
  picker.open=false;
  picker.querySelector('summary').focus({preventScroll:true});
}
picker.addEventListener('keydown',event=>{
  if (picker.open && ['Escape','Enter'].includes(event.key) && event.target.type==='radio') {
    event.preventDefault();
    closePicker();
  }
});
picker.addEventListener('click',event=>{
  if (event.target.type==='radio' && !event.target.matches(':focus-visible')) closePicker();
});
// 只听写当前屏幕里的旧语音，避免打开一段长会话就处理全部历史。
const voiceObserver=new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) {
    if (!isIntersecting) continue;
    voiceObserver.unobserve(target);
    const id=target.dataset.advisorRow;
    if (!profile || index.get(id)!==target || voiceStates.has(id)) continue;
    void call('visibleVoice',{id}).catch(()=>{});
  }
},{root:log});
function voiceLabel(row) {
  if (!selectable(row)) return '[语音消息]';
  return voiceStates.get(row.id) || '[语音消息]';
}
function bubble(row) { return RecordThread.bubble(row,voiceLabel(row)); }
function message(row) {
  const choice=selectable(row);
  const el=RecordThread.message(row,profile,{interactive:choice,voiceLabel:voiceLabel(row)});
  if (choice) {
    el.dataset.advisorRow = row.id;
    el.setAttribute('aria-label',(row.side==='self'?'我':profile.name || '对方')+'，'+formatTime(row.at)+'，'+(RecordThread.description(row) || '语音消息'));
    el.setAttribute('aria-pressed',String(selected.includes(row.id)));
    const mark = element('span','adv-mark');
    mark.append(icon('check'));
    el.prepend(mark);
    el.disabled = locked();
    if (row.kind==='voice' && !row.text && !active) voiceObserver.observe(el);
  }
  index.set(row.id,el);
  return el;
}
function appendMessages(additions) {
  const fragment = document.createDocumentFragment();
  let previous = rows.at(-1);
  for (const row of additions) {
    if (index.has(row.id)) continue;
    const date=RecordThread.dateLabel(previous,row);
    if (date) fragment.append(date);
    rows.push(row);
    fragment.append(message(row));
    previous = row;
  }
  recordList.append(fragment);
}
function showSource() {
  put('advisorSource',lastAt ? '最后更新 '+formatTime(lastAt) : '');
  show('advisorEmpty',!rows.length);
  put('advisorEmpty','还没有可用记录。可以刷新或使用手动输入。');
}
// 最大化后所有消息可能恰好放得下。还原时仅为原本在底部的人跟随最新消息。
let followLatest=true;
let viewHeight=0, contentHeight=0;
function scrollState() {
  const distance=log.scrollHeight-log.clientHeight-log.scrollTop;
  show('advisorLatest',distance>80);
  return distance;
}
function alignHistory() {
  viewHeight=log.clientHeight;
  contentHeight=log.scrollHeight;
  if (viewHeight && followLatest) log.scrollTop=contentHeight;
  scrollState();
}
// 还原窗口时，滚动事件可能先于尺寸变化通知。只在布局稳定后记录用户的翻阅位置。
const historyLayout=new ResizeObserver(alignHistory);
historyLayout.observe(log);
historyLayout.observe(recordList);
window.addEventListener('resize',alignHistory);
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) alignHistory(); });
async function loadRecords({earlier=false,refresh=false}={}) {
  if (!profile || locked()) return;
  if (!earlier) stopRange();
  const id = revision;
  const before = earlier && rows[0]?.id;
  loading = true;
  if (refresh) {
    put('advisorConnect','刷新中…');
    $('advisorConnect').setAttribute('aria-busy','true');
  }
  notice();
  render();
  try {
    const response = await call(refresh?'refreshRecords':'records',before?{before}:{});
    if (id!==revision) return;
    const anchor = before ? index.get(before) : null;
    const offset = anchor?.getBoundingClientRect().top;
    const previous = before ? rows : [];
    source = response.source;
    lastAt = response.updatedAt || response.latestAt;
    more = !!response.hasMore && response.rows.length>0;
    put('advisorWarning',response.warning);
    show('advisorWarning',!!response.warning);
    if (!before) {
      if (refresh && step!=='setup') {
        mode='history';
        step='setup';
        clearOutput();
        pane.scrollTop=0;
      }
      selected=[];
      voiceStates.clear();
      $('advisorConsent').checked=false;
    }
    rows=[];
    voiceObserver.disconnect();
    index.clear();
    recordList.replaceChildren();
    appendMessages(response.rows);
    appendMessages(previous);
    showSource();
    show('advisorMore',more);
    if (anchor && index.has(before)) {
      followLatest=false;
      log.scrollTop += index.get(before).getBoundingClientRect().top-offset;
    } else {
      followLatest=true;
      log.scrollTop=log.scrollHeight;
    }
  } catch (error) {
    if (id!==revision) return;
    notice(error.message);
    if (!before && !refresh) {
      source = '';
      put('advisorSource','记录暂时不可用');
    }
  } finally {
    if (refresh) {
      put('advisorConnect','刷新记录');
      $('advisorConnect').removeAttribute('aria-busy');
    }
    if (id===revision) {
      loading = false;
      render();
    }
  }
}

function clearOutput() {
  clearPrevious();
  displayQuestion();
  followUpCount=0;
  for (const id of ['advisorOptions','advisorApproach','advisorTiming','advisorCaution','previewApproach','previewTiming','previewReplies']) $(id).replaceChildren();
}
function configure(next) {
  if (locked()) return;
  if (step==='ready' && $('advisorExtra').dataset.id) void call('dismissUltimate').catch(()=>{});
  if (next==='manual' && !$('advisorText').value.trim()) $('advisorAt').value=localMinute(Date.now());
  const clear=mode==='history' && selected.length;
  const changed=mode!==next;
  mode=next;
  if (changed) void savePreferences();
  step='setup';
  clearOutput();
  selected=[];
  if (clear) syncVoices();
  $('advisorConsent').checked=false;
  notice();
  render();
  pane.scrollTop=0;
}
function syncVoices() {
  const id=revision;
  const ids=rows.filter(r=>r.kind==='voice' && !r.text && selected.includes(r.id)).map(r=>r.id);
  void call('selectVoices',{ids}).catch(error=>{
    if (id===revision && mode==='history' && step==='setup') notice(error.message);
  });
}
function choose(id, extend) {
  if (locked()) return;
  const i=rows.findIndex(row=>row.id===id);
  if (i<0 || !selectable(rows[i])) return;
  if (step!=='setup' || mode!=='history') configure('history');
  notice();
  if (selected.includes(id)) {
    selected=selected.filter(value=>value!==id);
  } else {
    const start=extend ? rows.findIndex(row=>row.id===selected.at(-1)) : -1;
    const range=start<0 ? [] : rows.slice(Math.min(start,i),Math.max(start,i)+1).filter(selectable);
    const next=[...new Set([...selected,...range.filter(row=>row.id!==id).map(row=>row.id),id])];
    if (next.length>selectionLimit) return notice(`最多选择 ${selectionLimit} 条，请先取消部分选择。`);
    selected=next;
  }
  syncVoices();
  render();
}

// 补充独立于长期保存的会话信息。来信、流式预览和完成事件都不能覆盖正在编辑的文字。
let roundId='', applied='', applying=false;
const guidance=$('advisorGuidance');
let questionId='';
const questionInput=$('questionInput');
function questionControls(busy=false) {
  questionInput.readOnly=$('questionSkip').disabled=busy;
  $('questionSend').disabled=busy || !questionInput.value.trim();
}
function displayQuestion(question) {
  questionId=question?.id || '';
  put('questionText',question?.text || '');
  questionInput.value='';
  questionControls();
  show('advisorQuestion',!!question);
}
async function answerQuestion(skip=false) {
  if (!questionId || step!=='question' || questionInput.readOnly || !skip && !questionInput.value.trim()) return;
  const id=questionId;
  questionControls(true);
  try {
    await call('clarify',{id,text:skip?'':questionInput.value.trim(),skip});
  } catch(error) {
    if (id===questionId) {
      questionControls();
      notice(error.message);
    }
  }
}
questionInput.addEventListener('input',()=>questionControls());
questionInput.addEventListener('keydown',event=>{
  if (event.key==='Enter' && !event.isComposing && event.keyCode!==229 && !event.repeat && !event.shiftKey) {
    event.preventDefault();
    void answerQuestion();
  }
});
click('questionSend',()=>void answerQuestion());
click('questionSkip',()=>void answerQuestion(true));
function setRound(id='') {
  if (roundId===id) return;
  clearPrevious();
  roundId=id;
  applied=guidance.value='';
  applying=false;
}
function guideState() {
  const dirty=guidance.value.trim()!==applied;
  $('advisorApply').disabled=!dirty || applying || !roundId;
  put('advisorApply',applying?'提交中…':dirty && !guidance.value.trim()?'撤销补充':'更新建议');
  put('advisorGuideStatus',applied && !dirty?'已应用 · 仅本轮':'仅本轮');
}
async function applyGuidance() {
  if (!active || !roundId || $('advisorApply').disabled) return;
  const id=roundId, text=guidance.value.trim();
  applying=true;
  guideState();
  notice();
  try {
    await call('guide',{roundId:id,text});
    if (id===roundId) applied=text;
  } catch (error) {
    if (id===roundId) notice(error.message);
  } finally {
    if (id===roundId) {
      applying=false;
      guideState();
    }
  }
}

function floatState() {
  $('advisorFloat').setAttribute('aria-checked',String(showFloat));
  $('advisorFloat').dataset.tip=showFloat?'隐藏桌面悬浮窗，保留监听和通知':'在桌面置顶显示状态和回复草稿';
  $('advisorFloat').disabled=switchingFloat || !profile || (!active && sending);
  $('advisorClose').dataset.tip=active?(showFloat?'收起到悬浮窗':'最小化并继续监听'):'关闭';
  $('advisorClose').setAttribute('aria-label',$('advisorClose').dataset.tip);
}

function render() {
  const setup = step==='setup';
  const history = mode==='history', live = mode==='live', manual = mode==='manual';
  const failed = step==='failed', ready = step==='ready';
  const authorized = $('advisorConsent').checked;
  const available = ['session','temporary','local'].includes(source);
  const wanted = selected.length ? rows.filter(row=>selected.includes(row.id)) : [];
  const voice = wanted.filter(row=>row.kind==='voice' && !row.text).length;
  const missing=wanted.some(row=>voiceStates.get(row.id)==='转写失败');
  const asking=step==='question';
  const waiting = pending();
  const count = selected.length;
  const peerCount=wanted.filter(row=>row.side==='peer').length;
  const hasGaps=count>1 && rows.indexOf(wanted.at(-1))-rows.indexOf(wanted[0])+1>count;
  const disabled = locked();
  document.body.dataset.busy = String(waiting);
  $('advisorState').dataset.active = String(active);
  const liveStatus=active && waiting ? '监听中 · '+(followUpCount && !asking && step!=='transcribing'?'更新建议中':status[step]) : status[step];
  put('advisorState', setup ? (loading ? '读取记录中' : sending ? '准备中…' : '参考本次分析') : liveStatus);
  show('advisorSetup',setup);
  const review=setup && panel==='review';
  show('advisorTabs',setup);
  for (const [key,id] of Object.entries(pages)) {
    $(id).setAttribute('aria-selected',String(key===panel));
    $(id).tabIndex=key===panel?0:-1;
    $(id).disabled=!profile || sending;
  }
  show('advisorReviewPanel',review);
  show('advisorSettingsPanel',!review);
  show('advisorBackToSettings',review);
  show('advisorPermission',setup && !review);
  document.querySelector('.adv-bottom').hidden=asking;
  show('advisorGuide',active && !!roundId && !asking);
  show('advisorControls',!review && (!active || !roundId || failed));
  guideState();
  show('advisorOutput',!setup);
  show('advisorStop',active);
  show('advisorFloat',live);
  floatState();
  show('advisorRecordSetup',history);
  show('advisorLiveSetup',live);
  show('advisorManualSetup',manual);
  show('advisorWait',!asking && !setup && !failed && !ready && $('advisorPrevious').hidden);
  put('previousStatus',waiting && !asking ? (step==='transcribing'?'正在转写语音':'正在更新建议…') : '');
  show('advisorAnswer',ready);
  show('advisorPreview',false);
  show('advisorEdit',!active && (ready||failed));
  show('advisorSubmit',setup||failed||(!active&&ready));
  show('advisorClear',setup && history && count>0);
  show('advisorConnect',!active);
  show('advisorMore',!active && more);
  $('advisorConnect').disabled = disabled;
  $('advisorMore').disabled = disabled;
  $('advisorClear').disabled = disabled;
  $('advisorNotes').disabled = !profile || sending;
  $('advisorSearch').disabled = !profile || sending || active;
  show('advisorSearchHint',$('advisorSearch').checked);
  for (const [key,id] of Object.entries(tabs)) {
    $(id).setAttribute('aria-pressed',String(key===mode));
    $(id).disabled = loading || sending;
  }
  for (const button of recordList.querySelectorAll('[data-advisor-row]')) {
    const on = history && selected.includes(button.dataset.advisorRow);
    if (button.getAttribute('aria-pressed')!==String(on)) button.setAttribute('aria-pressed',String(on));
    if (button.disabled!==disabled) button.disabled = disabled;
  }
  put('advisorSelection',active ? '正在监听本机记录 · 新语音自动转文字' :
    count ? `已选 ${count} / ${selectionLimit} · 对方 ${peerCount} 条`+(hasGaps?' · 跨段':'') : '可选文字、语音、通话、图片和动画表情');
  put('advisorHow',!count ? `单击选择或取消，长按上下拖动可连续多选，最多 ${selectionLimit} 条。` :
    !peerCount ? '你的话用作上下文，请再选一条对方的消息。' :
    missing ? '有语音未能转写，生成建议时会重试。' :
    voice ? '正在本机转写 '+voice+' 条语音，完成后会显示在气泡里。' :
    wanted.some(r=>r.kind==='other' && ['image','sticker'].includes(r.mediaType)) ? '图片和动画表情仅发送类型，军师看不到画面。' :
    (hasGaps?'将标出消息间隔，按时间排序。':'')+(peerCount<count?'你的话只作上下文。':'')+'针对最后选中的对方消息给出建议。');
  $('advisorRecordSetup').querySelector('h3').textContent = count ? '已选 '+count+' 条消息' : '想回复哪句话？';
  put('advisorLiveHint',available ? '生成时继续监听。对方补发消息会合并重拟，你回复后会撤回建议。' :
    '当前只有历史记录。请刷新本机可读副本后再开启监听。');
  const content = live?'自动将新消息及语音转写':history?'将所选消息及语音转写':'将本条消息';
  put('advisorConsentText','同意'+content+'、相关聊天、你的表达习惯、关系分析和补充发给已配置的 AI 服务。生成三个方案后会单独请求推荐方案。'+(live?'自动请求不限次数，可能按次计费。':'可能产生费用。'));
  $('advisorConsent').disabled = !profile || sending || loading || live && !available;
  const submittable = history ? peerCount>0 : manual ? !!$('advisorText').value.trim() : available;
  $('advisorSubmit').disabled = !profile || loading || waiting || savingPreferences || review || (setup && (!authorized || !submittable));
  put('advisorSubmit',failed?'重试':ready?'再问一条':live?'开启监听':'生成建议');
  put('advisorEdit',history?'修改补充':'修改消息');
  put('advisorFoot',active ? '仅生成草稿' :
    ready ? '草稿可编辑' : '不会自动发到微信');
  put('advisorWaitTitle',step==='transcribing'?'正在将语音转成文字':waiting?(followUpCount?'正在结合新消息调整回复':'正在想怎么回'):step==='answered'?'你已经回复了':'等待新的聊天记录');
  put('advisorWaitHint',step==='transcribing'?'在本机完成转写，音频不会发给 AI 服务。':waiting?'结合消息时间、关系、双方的表达习惯和补充。':'监听时会在后台重新解密并扫描会话；暂时读不到时会自动重试。');
  scrollState();
}

function clearPrevious() {
  $('previousReplies').replaceChildren();
  show('advisorPrevious',false);
}
function retainPrevious() {
  const previous=$('advisorPrevious'), target=$('previousReplies');
  const saved=$('advisorOptions');
  if (saved.childElementCount) {
    // 移动原控件，保留用户编辑的文字和复制操作。
    previous.hidden=false;
    previous.open=true;
    put('previousLabel','上一版建议');
    target.replaceChildren();
    for (const card of [...saved.children]) target.moveBefore(card,null);
  } else if (!target.childElementCount && $('previewReplies').childElementCount) {
    put('previousLabel','上一版草稿 · 未生成完');
    for (const card of $('previewReplies').children) {
      target.append(choice({label:card.querySelector('b').textContent,text:draftText(card)}));
    }
    previous.hidden=false;
    previous.open=true;
  } else if (target.childElementCount) previous.open=true;
}
function showLatest() {
  const previous=$('advisorPrevious');
  if (!previous.contains(document.activeElement)) previous.open=false;
}

function draftText(card) {
  return [...card.querySelectorAll('textarea,p')].map(field=>(field.value ?? field.textContent).trim()).filter(Boolean).join('\n');
}

function copyState(button,state='') {
  button.toggleAttribute('data-done',state==='已复制');
  button.toggleAttribute('data-error',state.startsWith('按 ') || state.startsWith('请'));
  button.querySelector('span').textContent=state || button.dataset.caption || '复制';
}
function copyButton(read,part=false) {
  const button=element('button',part?'adv-part-copy':'');
  const label=element('span','','复制');
  button.type='button';
  button.append(icon('copy'),icon('check'),label);
  if (part) button.dataset.tip='复制这条消息';
  let feedback;
  const reset=()=>copyState(button);
  button.addEventListener('click',async()=>{
    const text=read();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (read()!==text) return;
      copyState(button,'已复制');
    } catch {
      const fields=button.closest(part?'.adv-part':'.adv-choice').querySelectorAll('textarea,p');
      if (fields.length===1) {
        const field=fields[0];
        if (field.tagName==='P') window.getSelection().selectAllChildren(field);
        else { field.focus(); field.select(); }
        copyState(button,'按 Ctrl+C');
      } else copyState(button,'请分条复制');
    }
    clearTimeout(feedback);
    feedback=setTimeout(reset,1600);
  });
  return button;
}

function setDraft(card,reply,preview) {
  const parts=MessageDisplay.draftParts(reply.text);
  const title=card.firstElementChild, list=card.lastElementChild;
  const name=reply.label || '回复草稿';
  const whole=title.querySelector('button');
  const caption=parts.length>1?'复制全部':'复制';
  title.querySelector('b').textContent=name;
  whole.dataset.caption=caption;
  if (!preview || draftText(card)!==parts.join('\n')) copyState(whole);
  whole.setAttribute('aria-label',caption+' · '+name);
  card.classList.toggle('adv-multi',parts.length>1);
  parts.forEach((text,i)=>{
    let line=list.children[i];
    if (!line) {
      line=element('div','adv-part');
      const field=element(preview?'p':'textarea');
      if (!preview) {
        field.rows=1;
        field.maxLength=2000;
        field.addEventListener('input',()=>{
          copyState(whole);
          const button=line.querySelector('button');
          if (button) copyState(button);
        });
      }
      line.append(field);
      list.append(line);
    }
    const field=line.firstElementChild;
    const read=()=> (field.value ?? field.textContent).trim();
    const changed=read()!==text;
    if (preview) {
      if (changed) field.textContent=text;
    } else {
      field.value=text;
      field.setAttribute('aria-label','编辑'+name+'回复'+(parts.length>1?'，第'+(i+1)+'条':''));
    }
    let button=line.querySelector('button');
    if (parts.length>1) {
      if (!button) {
        button=copyButton(read,true);
        button.setAttribute('aria-label','复制'+name+'的第'+(i+1)+'条消息');
        line.append(button);
      }
      if (changed) copyState(button);
    } else button?.remove();
  });
  while (list.childElementCount>parts.length) list.lastElementChild.remove();
}

function choice(reply,preview=false) {
  const card=element('div',reply.ultimate?'adv-choice adv-ultimate':'adv-choice');
  const title=element('div');
  title.append(element('b'),copyButton(()=>draftText(card)));
  card.append(title,element('section','adv-parts'));
  setDraft(card,reply,preview);
  return card;
}
function answer(result) {
  const web=result.web, details=$('advisorSources');
  details.open=false;
  details.hidden=!web;
  details.querySelector('div').replaceChildren();
  if(web) {
    details.querySelector('summary').textContent='查了「'+web.term+'」 · '+(web.items.length?web.items.length+' 个来源':'未找到可靠结果');
    if(!web.items.length) details.querySelector('div').textContent='本次仅参考聊天上下文。';
    for(const {title,summary,site} of web.items) {
      const source=document.createElement('article');
      for(const [tag,value] of [['small',site],['strong',title],['p',summary]]) {
        const part=document.createElement(tag);
        part.textContent=value;
        source.append(part);
      }
      details.querySelector('div').append(source);
    }
  }
  put('advisorApproach',result.approach);
  put('advisorTiming',result.timing);
  put('advisorCaution',result.caution);
  $('advisorOptions').replaceChildren(...result.replies.map(reply=>choice(reply)));
}
function handle(packet) {
  if (!profile || packet.token!==profile.token) return;
  const kind=packet.kind;
  const extra=$('advisorExtra');
  if (kind==='ultimate') {
    if (step!=='ready' || !packet.id || packet.id!==extra.dataset.id) return;
    delete extra.dataset.id;
    extra.hidden=!!packet.reply;
    if (packet.reply) $('advisorOptions').prepend(choice(packet.reply));
    else extra.textContent='这次没有合适的独立推荐，下面的方案仍可使用。';
    return;
  }
  if (kind==='preview') {
    if (step!=='thinking') return;
    const {approach,timing,replies}=packet.preview;
    show('advisorWait',false);
    show('advisorPreview',true);
    put('advisorState',active ? (followUpCount?'监听中 · 更新建议中':'监听中 · 正在生成') : '正在生成建议');
    put('previewApproach',approach);
    put('previewTiming',timing);
    const list=$('previewReplies');
    if (packet.preview.hold) clearPrevious();
    if (!list.childElementCount && replies.length) showLatest();
    // 流式追加时保留同一按钮，按下和松开之间到达新片段也能正常复制。
    replies.forEach((reply,i)=>{
      const card=list.children[i];
      if (!card) list.append(choice(reply,true));
      else setDraft(card,reply,true);
    });
    while (list.childElementCount>replies.length) list.lastChild.remove();
    return;
  }
  if (kind==='stopped') {
    void open(packet.reason);
    return;
  }
  if (kind==='reload') {
    if (step!=='setup') configure(mode);
    voiceStates.clear();
    void loadRecords();
    return;
  }
  if (kind==='updated') {
    Object.assign(profile,{context:packet.context,supplement:packet.supplement});
    if (packet.remarkName!==undefined) profile.remarkName=packet.remarkName;
    if (packet.actions) {
      profile.actions=packet.actions;
      if (!savingPreferences) profile.actionId=actionId=packet.actionId || '';
      buildActions();
    }
    showContact();
    context();
    return;
  }
  if (kind==='recordsBusy') {
    put('advisorWarning',packet.busy?'本机记录正在同步，军师会自动重新检查。':'');
    show('advisorWarning',packet.busy);
    return;
  }
  if (kind==='baseline') {
    stopRange();
    voiceStates.clear();
    rows=[];
    voiceObserver.disconnect();
    index.clear();
    recordList.replaceChildren();
    selected=[];
    more=false;
    show('advisorMore',false);
    source='local';
    lastAt=packet.updatedAt || packet.latestAt;
    appendMessages(packet.rows);
    showSource();
    followLatest=true;
    log.scrollTop=log.scrollHeight;
    return;
  }
  if (kind==='recordsChanged') {
    const atEnd=log.scrollHeight-log.clientHeight-log.scrollTop<80;
    appendMessages(packet.rows);
    lastAt=packet.updatedAt || packet.latestAt;
    showSource();
    if (atEnd) log.scrollTop=log.scrollHeight;
    scrollState();
    return;
  }
  if (['voiceStart','voiceMissing','voiceReset','transcript'].includes(kind)) {
    const atEnd=log.scrollHeight-log.clientHeight-log.scrollTop<80;
    for (const id of packet.ids || [packet.id]) {
      if (kind==='voiceStart') voiceStates.set(id,'正在转写…');
      else if (kind==='voiceMissing') voiceStates.set(id,'转写失败');
      else voiceStates.delete(id);
      const row=rows.find(row=>row.id===id);
      if (!row) continue;
      if (kind==='transcript') {
        row.text=packet.text;
        index.get(id)?.setAttribute('aria-label',(row.side==='self'?'我':profile.name || '对方')+'，'+formatTime(row.at)+'，语音消息，'+row.text);
      }
      index.get(id)?.querySelector('.adv-bubble')?.replaceWith(bubble(row));
    }
    if (atEnd) log.scrollTop=log.scrollHeight;
    if (step==='setup') render();
    return;
  }
  if (!Object.hasOwn(status,kind)) return;
  if (active) setRound(packet.roundId);
  if (packet.suppressDrafts || packet.result?.hold) clearPrevious();
  else if (active && roundId && kind==='pending') retainPrevious();
  else if (kind==='ready' && !$('previewReplies').childElementCount) showLatest();
  else if (kind==='failed' && !$('advisorPrevious').hidden) $('advisorPrevious').open=true;
  if (kind==='listening') {
    active=true;
    showSource();
  }
  sending=false;
  step=kind;
  extra.hidden=!packet.ultimateId;
  extra.dataset.id=packet.ultimateId || '';
  if (packet.ultimateId) extra.replaceChildren(element('b','','推荐方案'),element('p','','正在换个角度想…'));
  displayQuestion(kind==='question'?packet.question:null);
  put('previewApproach','');
  put('previewTiming','');
  $('previewReplies').replaceChildren();
  followUpCount=packet.followUpCount || 0;
  notice(packet.reason);
  render();
  if (packet.result) answer(packet.result);
  else $('advisorOptions').replaceChildren();
  if (!$('advisorPrevious').contains(document.activeElement)) pane.scrollTop=0;
  if (kind==='question') {
    if (document.hasFocus()) questionInput.focus({preventScroll:true});
    $('advisorQuestion').scrollIntoView({block:'nearest'});
  }
}
async function open(reason='') {
  stopRange();
  const id=++revision;
  loading=true;
  active=sending=more=false;
  setRound();
  source='';
  profile=null;
  preferenceRevision++;
  savingPreferences=false;
  panel='settings';
  actionId='';
  picker.open=false;
  buildActions();
  $('advisorAvatar').replaceChildren();
  $('advisorTraits').replaceChildren();
  put('advisorHeadline','正在载入关系分析…');
  put('advisorSupplement','');
  put('advisorName','聊天记录');
  notice();
  rows=[];
  selected=[];
  voiceStates.clear();
  voiceObserver.disconnect();
  index.clear();
  recordList.replaceChildren();
  clearOutput();
  step='setup';
  mode='history';
  $('advisorConsent').checked=false;
  $('advisorText').value='';
  $('advisorNotes').value='';
  $('advisorSearch').checked=false;
  $('advisorAt').value=localMinute(Date.now());
  $('advisorBasis').open=false;
  show('advisorWarning',false);
  show('advisorEmpty',false);
  put('advisorSource','正在读取本机记录…');
  render();
  try {
    const value=await api.advisor('open',{});
    if (id!==revision) return;
    profile={...value,originalName:value.name};
    panel=profile.panel==='review'?'review':'settings';
    mode=profile.preferredMode==='manual'?'manual':'history';
    actionId=profile.actionId || '';
    buildActions();
    showContact();
    $('advisorNotes').value=profile.notes || '';
    context();
    loading=false;
    await loadRecords();
    if (id===revision && reason && $('advisorError').hidden) notice(reason);
  } catch (error) {
    if (id!==revision) return;
    loading=false;
    put('advisorSource','暂时无法加载');
    notice(error.message);
    render();
  }
}
async function submit() {
  if (!profile || pending() || loading || savingPreferences || panel==='review' && step==='setup') return;
  picker.open=false;
  if (step==='ready') {
    configure(mode);
    if (mode==='manual') $('advisorText').value='';
    if (mode==='manual') $('advisorAt').value=localMinute(Date.now());
    render();
    return;
  }
  if (step!=='failed' && (!$('advisorConsent').checked || active)) return;
  const id=revision;
  notice();
  sending=true;
  render();
  try {
    const consent={consent:true,notes:$('advisorNotes').value,search:$('advisorSearch').checked};
    if (step==='failed') await call('retry');
    else if (mode==='manual') {
      const at = new Date($('advisorAt').value).getTime();
      if (!at || at>Date.now()) throw new Error('请选择不晚于现在的收到时间。');
      await call('manual',{...consent,text:$('advisorText').value,at});
    } else if (mode==='live') {
      await call('activate',{...consent,showFloat});
    } else {
      await call('history',{...consent,ids:selected});
    }
  } catch (error) {
    if (id!==revision) return;
    sending=false;
    notice(error.message);
    render();
  }
}

for (const [key,id] of Object.entries(tabs)) {
  click(id,()=>{
    if (mode!==key) configure(key);
  });
}
const stopRange=RecordThread.bindRangeSelection({
  list:recordList,scroll:log,key:row=>row.dataset.advisorRow,max:selectionLimit,
  start() {
    if (step!=='setup' || mode!=='history') configure('history');
    notice();
    return selected;
  },
  apply(ids,full) {
    selected=ids;
    render();
    if (full) put('advisorSelection',`已选满 ${selectionLimit} 条`);
  },
  finish() {
    syncVoices();
    render();
  },
  older() {
    if (more && !locked()) void loadRecords({earlier:true});
  },
});
recordList.addEventListener('click',event=>{
  const target=event.target.closest('[data-advisor-row]');
  if (target) choose(target.dataset.advisorRow,event.shiftKey);
});
log.addEventListener('scroll',()=>{
  const distance=scrollState();
  if (!viewHeight || log.clientHeight!==viewHeight || log.scrollHeight!==contentHeight || contentHeight<=viewHeight) return;
  if (distance<=2) followLatest=true;
  else if (distance>16) followLatest=false;
},{passive:true});
click('advisorLatest',()=>{ followLatest=true; alignHistory(); });
click('advisorConnect',()=>{
  if (!profile) return void open();
  void loadRecords({refresh:true});
});
click('advisorMore',()=>void loadRecords({earlier:true}));
click('advisorClear',()=>{ selected=[]; syncVoices(); notice(); render(); });
guidance.addEventListener('input',guideState);
guidance.addEventListener('keydown',event=>{
  if (event.key==='Enter' && event.ctrlKey && !event.isComposing) {
    event.preventDefault();
    void applyGuidance();
  }
});
click('advisorApply',()=>void applyGuidance());
click('advisorSubmit',()=>void submit());
async function changeFloat(next){
  if (switchingFloat) { queuedFloat=next;return; }
  if (next===showFloat) return;
  const id=revision;
  switchingFloat=true;
  $('advisorFloat').disabled=true;
  try {
    if (active) await call('float',{visible:next});
    if (id!==revision) return;
    showFloat=next;
    if (queuedFloat===undefined) {
      try { localStorage.setItem(floatKey,next?'on':'off'); } catch {}
    }
  } catch (error) {
    if (id===revision) {
      notice(error.message);
      if (queuedFloat===undefined) {
        try { localStorage.setItem(floatKey,showFloat?'on':'off'); } catch {}
      }
    }
  } finally {
    switchingFloat=false;
    floatState();
    if (queuedFloat!==undefined) {
      const requested=queuedFloat;
      queuedFloat=undefined;
      void changeFloat(requested);
    }
  }
}
click('advisorFloat',()=>void changeFloat(!showFloat));
window.addEventListener('storage',event=>{
  if (event.key===floatKey) void changeFloat(event.newValue!=='off');
});
click('advisorStop',()=>void call('stop').catch(error=>notice(error.message)));
click('advisorEdit',()=>{
  if (mode==='manual') {
    configure(mode);
    $('advisorText').focus();
  } else {
    const previous=selected;
    configure(mode);
    selected=previous;
    render();
    $('advisorNotes').focus();
  }
});
$('advisorSearch').addEventListener('change',render);
$('advisorConsent').addEventListener('change',render);
$('advisorText').addEventListener('input',render);
$('advisorBasis').addEventListener('toggle',()=>{
  if ($('advisorBasis').open) $('advisorBasis').scrollIntoView({block:'nearest'});
});
api.onAdvisorEvent(handle);
void open();
