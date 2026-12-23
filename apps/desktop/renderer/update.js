'use strict';

window.RecordUpdate=(()=>{
  const el=id=>document.getElementById(id);
  const dialog=el('recordDialog'), noticeBox=el('updateNotice'), log=el('patchLog');
  const input=el('patchText'), batch=el('patchBatch'), day=el('patchDay'), clock=el('patchTime');
  const update=el('patchAction'), add=el('patchAdd'), thread=window.RecordThread;
  let selected, snapshot, profile, side, rows=[], editIndex=-1, busy=false, bulk=false, skipped=0, revision=0;
  function valid() {
    return selected && selected.analysisSnapshotId===snapshot && state.selectedSessionId===selected.id &&
      state.sessions.includes(selected) && state.view==='report';
  }
  function request(data) {
    return window.xuanwoApp.updateAnalysis({...getSessionSourceReference(selected),analysisSnapshotId:snapshot,...data});
  }
  function place() {
    if (!noticeBox.matches(':popover-open')) return;
    const button=el('updateAnalysis').getBoundingClientRect();
    const left=button.left+(button.width-noticeBox.offsetWidth)/2;
    noticeBox.style.left=Math.max(10,Math.min(left,innerWidth-noticeBox.offsetWidth-10))+'px';
    noticeBox.style.top=button.bottom+9+'px';
  }
  let noticeTimer;
  function notice(session,result) {
    const last=result.scannedAt || result.latestAt || '';
    const warning=result.mismatch || result.keptHistory || result.unavailable || result.stale || result.failed || result.exportOnly;
    noticeBox.classList.toggle('waiting',!!warning);
    el('recordNoticeTitle').textContent=result.reason==='conflict'?'不同来源的新增消息有冲突':
      result.reason==='older'?'本机记录比上次同步的记录更早':
      result.mismatch?'找不到可靠的聊天衔接位置':
      result.keptHistory?'已保留原记录，未发现可追加的消息':
      result.failed?'本次未能完整扫描会话':
      result.unavailable?'暂时读不到这段私聊':result.stale?'已复扫，本机副本可能还没同步':
      result.exportOnly?'现有导出未发现新增':'已复扫，本机可读记录没有新增';
    const shown=last.startsWith(result.day+' ')?'今天 '+last.slice(11,16):last.slice(0,16);
    const label=result.scannedAt?'这段私聊读到 ':'报告已读到 ';
    const detail=shown?label+shown:'';
    el('recordNoticeTime').textContent=result.mismatch?[detail,'原报告已保留'].filter(Boolean).join(' · '):detail || '原报告已保留';
    noticeBox.showPopover();
    place();
    clearTimeout(noticeTimer);
    noticeTimer=setTimeout(()=>noticeBox.hidePopover(),warning?5500:3300);
  }
  function error(message='') {
    el('patchError').textContent=message;
    el('patchError').hidden=!message;
  }
  function now() {
    const date=new Date();
    return new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
  }
  function setTime(stamp) {
    day.max=now().slice(0,10);
    day.value=stamp.slice(0,10);
    clock.step=stamp.length>16?'1':'60';
    clock.value=stamp.slice(11);
  }
  function choose(who) {
    side=who;
    el('patchSelf').setAttribute('aria-pressed',String(who==='我'));
    el('patchPeer').setAttribute('aria-pressed',String(who==='对方'));
  }
  const rowDay=row=>row?.timestamp.slice(0,10);
  const oneDay=()=>rows.length && rowDay(rows[0])===rowDay(rows.at(-1));
  const dateLabel=at=>thread.formatTime(at).split(' ')[0];
  const rowTime=row=>Date.parse(row.timestamp.replace(' ','T'));
  function paint() {
    const editing=editIndex>=0;
    const typed=Boolean(input.value.trim());
    const discard=!el('patchDiscard').hidden;
    const locked=busy || discard;
    el('patchEditor').dataset.mode=bulk?'batch':editing?'edit':'add';
    el('patchBack').hidden=!(bulk || editing);
    el('patchDelete').hidden=!editing;
    el('patchSides').hidden=clock.hidden=clock.disabled=input.hidden=bulk;
    el('patchBatchTitle').hidden=batch.hidden=!bulk;
    el('patchBulk').setAttribute('aria-expanded',String(bulk));
    el('patchBulk').disabled=locked || typed || editing;
    for (const id of ['patchPeer','patchSelf','patchBack','patchDelete','patchClose']) el(id).disabled=locked;
    for (const field of [day,clock,input,batch]) field.readOnly=locked;
    update.disabled=locked || !rows.length || editing || bulk || typed;
    add.disabled=locked || !day.value || (bulk?!batch.value.trim():!typed || !clock.value);
    add.textContent=bulk?'添加消息':editing?'保存':'添加';
    el('patchTip').textContent=bulk?'未标日期的消息使用上方日期':editing?'正在编辑消息':rows.length?'点气泡可修改':'';
    const date=oneDay()?dateLabel(rowTime(rows[0]))+' · ':'';
    el('patchSummary').textContent=rows.length?date+'待补入 '+rows.length+' 条'+(skipped?' · 已跳过 '+skipped+' 条重复消息':''):'从这里补入新消息';
  }
  function renderRows() {
    const fragment=document.createDocumentFragment();
    let previous;
    const showDates=!oneDay();
    rows.forEach((draft,i)=>{
      const row={side:draft.sender==='我'?'self':'peer',kind:'text',at:rowTime(draft),text:draft.quoted_text};
      if (showDates && rowDay(previous)!==rowDay(draft)) {
        fragment.append(thread.element('time','adv-date',dateLabel(row.at)));
      }
      const node=thread.message(row,profile,{interactive:true});
      node.dataset.patchIndex=i;
      node.dataset.tip+=' · 点击修改';
      node.setAttribute('aria-label','修改 '+node.dataset.tip.split(' · ')[0]+' 的消息 '+row.text.slice(0,80));
      const time=thread.element('time','patch-stamp',draft.timestamp.slice(11,draft.precision==='minute'?16:19));
      node.append(time);
      fragment.append(node);
      previous=draft;
    });
    el('patchRows').replaceChildren(fragment);
  }
  async function open() {
    noticeBox.hidePopover();
    selected=state.sessions.find(item=>item.id===state.selectedSessionId);
    snapshot=selected?.analysisSnapshotId;
    if (!valid() || !snapshot || reportUpdates.has(selected)) return;
    el('patchWho').textContent='补入聊天记录';
    const ticket=++revision;
    profile={selfName:selected.accountDisplayName || '我',name:selected.displayName || '对方',
      accountAvatar:selected.accountAvatar,avatar:selected.avatar};
    el('patchTitle').textContent=profile.name;
    el('patchAvatar').replaceChildren(thread.avatar(profile));
    const peerName=profile.name===profile.selfName || profile.name==='我'?'对方':profile.name;
    el('patchPeer').replaceChildren(thread.avatar(profile),thread.element('span','',peerName));
    el('patchSelf').replaceChildren(thread.avatar(profile,true),thread.element('span','','我'));
    el('patchPeer').dataset.tip='对方 · '+profile.name;
    el('patchSelf').dataset.tip='我 · '+profile.selfName;
    choose('对方');
    setTime(now());
    error();
    paint();
    dialog.showModal();
    input.focus();
    try {
      const context=await request({contextOnly:true});
      if (!dialog.open || ticket!==revision || !valid()) return;
      const fragment=document.createDocumentFragment();
      let previous;
      for (const row of context.rows || []) {
        const date=thread.dateLabel(previous,row);
        if (date) fragment.append(date);
        fragment.append(thread.message(row,profile,{voiceIcon:'report-voice'}));
        previous=row;
      }
      el('patchHistory').replaceChildren(fragment);
      log.scrollTop=log.scrollHeight;
    } catch {
      if (dialog.open && ticket===revision) error('之前的消息暂时无法显示，仍可补入新消息。');
    }
  }
  function back(resetTime=true) {
    el('patchRows').querySelector('.editing')?.classList.remove('editing');
    bulk=false;
    editIndex=-1;
    input.value=batch.value='';
    if (resetTime) setTime(now());
    error();
    paint();
    input.focus();
  }
  function edit(i) {
    if (busy || bulk || !rows[i] || !el('patchDiscard').hidden) return;
    if (i===editIndex) return input.focus();
    if (input.value.trim() || editIndex>=0) return error('请先完成当前输入。');
    error();
    editIndex=i;
    choose(rows[i].sender);
    setTime(rows[i].timestamp.slice(0,rows[i].precision==='minute'?16:19));
    input.value=rows[i].quoted_text;
    el('patchRows').querySelector('[data-patch-index="'+i+'"]').classList.add('editing');
    paint();
    input.focus();
  }
  function showBulk(text='') {
    if (busy || editIndex>=0 || input.value.trim()) return;
    if (bulk) return batch.focus();
    bulk=true;
    error();
    batch.value=text;
    paint();
    batch.focus();
  }
  async function stage(event) {
    event.preventDefault();
    if (add.disabled || !valid() || busy) return;
    const draft={sender:side,timestamp:day.value+' '+clock.value,quoted_text:input.value};
    const patch={rows:rows.slice()};
    if (bulk) Object.assign(patch,{day:day.value,text:batch.value});
    else if (editIndex>=0) patch.rows[editIndex]=draft;
    else patch.rows.push(draft);
    busy=true;
    error();
    paint();
    try {
      const data=await request({preview:true,patch});
      if (!valid()) return dialog.close();
      if (!data?.rows?.length) throw new Error('没有可添加的新消息。');
      if (!bulk && data.skipped) throw new Error('这条消息已在原记录中，请核对时间。');
      const editing=editIndex>=0;
      rows=data.rows;
      skipped=data.skipped;
      renderRows();
      back(false);
      if (!editing) log.scrollTop=log.scrollHeight;
    } catch(e) { error(e.message || '请核对消息后再试。'); }
    finally {busy=false;paint();}
  }
  async function save() {
    if (update.disabled || !valid()) return;
    busy=true;
    update.textContent='更新中…';
    error();
    paint();
    try { if (await updateSelectedReport({rows})) dialog.close(); }
    catch(e) { error(e.message || '更新失败，原报告已保留。'); }
    finally {
      busy=false;update.textContent='更新分析';paint();
      if (dialog.open && !update.disabled) update.focus({preventScroll:true});
    }
  }
  function requestClose() {
    if (busy) return;
    if (!rows.length && !input.value.trim() && !batch.value.trim()) return dialog.close();
    el('patchDiscard').hidden=false;
    paint();
    el('patchKeep').focus();
  }
  const voiceDialog=el('updateVoiceDialog');
  let voice=null;
  function closeVoice(session) {
    if (!voice || voice.session!==session) return;
    voice=null;
    if (voiceDialog.open) voiceDialog.close();
  }
  function paintVoice() {
    const {packet,exit}=voice;
    const {details,added,stage}=packet;
    const {current,total,count,missing,available}=details;
    const running=stage==='transcribing';
    const skip=el('updateVoiceSkip'),confirm=el('updateVoiceConfirm');
    el('updateVoiceMeta').textContent=running?'本机语音转写':'新增 '+added+' 条消息';
    el('updateVoiceTitle').textContent=exit?'停止转写并退出漩涡？':
      running?'正在转写 '+current+' / '+total+' 条语音':
      missing?missing+' 条语音未能转写':available?'将 '+count+' 条新语音转为文字？':'新增 '+count+' 条语音';
    el('updateVoiceHint').textContent=exit?'退出会取消本次更新，原报告仍然保留。':
      running?'只处理新增语音，完成后自动更新报告。':
      missing?(missing===count?'可以保留语音标记，继续分析其他消息。':'已转写的内容会用于分析，剩余语音保留为标记。'):
      available?'在本机转写，分析时只发送文字。跳过时保留语音标记。':
        '本次导出缺少可用音频，可以保留语音标记，继续分析文字消息。';
    const bar=el('updateVoiceBar');
    bar.hidden=!running;
    if (running) {bar.max=Math.max(1,total);bar.value=current;}
    skip.hidden=running && !exit;
    skip.textContent=exit?'停止并退出':available?'仅用文字':'取消更新';
    confirm.textContent=exit?'继续转写':running?'取消更新':available?'转为文字':'继续分析';
    confirm.classList.toggle('primary',!running || !!exit);
    confirm.classList.toggle('soft',running && !exit);
    skip.disabled=confirm.disabled=!!voice.sent && !exit;
    el('updateVoiceClose').hidden=running && !exit;
    el('updateVoiceClose').setAttribute('aria-label',exit?'继续转写':'取消本次更新');
    if (!voiceDialog.open) voiceDialog.showModal();
  }
  function voiceProgress(session,packet) {
    if (!['voice-choice','transcribing'].includes(packet.stage)) return closeVoice(session);
    if (voice && voice.session!==session) {
      void window.xuanwoApp.cancelRecordRefresh(packet);
      return;
    }
    if (!voice) voice={session};
    voice.packet=packet;
    voice.sent=false;
    paintVoice();
  }
  async function decideVoice(button) {
    if (!voice) return;
    const choice=voice;
    if (choice.exit) {
      window.xuanwoApp.answerVoiceLeave(choice.exit,button==='secondary');
      choice.exit=null;
      paintVoice();
      return;
    }
    if (choice.sent) return;
    const {sessionId,details,stage}=choice.packet;
    const action=button==='cancel'?'cancel':button==='primary'?
      (details.available?'transcribe':'skip'):(details.available?'skip':'cancel');
    choice.sent=true;
    paintVoice();
    try {
      if (stage==='transcribing') await window.xuanwoApp.cancelRecordRefresh(choice.packet);
      else await window.xuanwoApp.chooseUpdateVoice({sessionId,ticket:details.ticket,action});
    } catch {
      if (voice===choice) {choice.sent=false;paintVoice();showToast('未能提交选择，请重试');}
    }
  }
  function bind() {
    window.xuanwoApp.onRecordPatchPrompt(async ({added,count,sessionId,sourceVersionId})=>{
      const current=()=>dialog.open && busy && valid() && selected.serverSessionId===sessionId &&
        selected.sourceVersionId===sourceVersionId;
      if (!current()) return false;
      const name=selected.remarkName || selected.displayName || '对方';
      const approved=await window.askDecision({
        title:'补入 '+added+' 条消息并更新报告？',icon:'ico-report',
        detail:'与「'+name+'」的记录将增至 '+count+' 条。补入的文字仅用于本次分析，不会写回微信。',
        hint:'新消息、必要原话、分析要点和给 AI 的补充会发给已配置的 AI 服务。顺序追加只修订相关内容。大量新增时可能分段处理并多次计费。',
        action:'更新分析',back:'继续编辑',
      });
      return approved && current();
    });
    window.addEventListener('resize',place);
    voiceDialog.addEventListener('cancel',event=>{event.preventDefault();void decideVoice('cancel');});
    el('updateVoiceClose').addEventListener('click',()=>void decideVoice('cancel'));
    el('updateVoiceSkip').addEventListener('click',()=>void decideVoice('secondary'));
    el('updateVoiceConfirm').addEventListener('click',()=>void decideVoice('primary'));
    window.xuanwoApp.onVoiceLeavePrompt?.(({token,close})=>{
      if (!voice) {
        if (!close) window.xuanwoApp.answerVoiceLeave(token,false);
        return;
      }
      if (close && voice.exit!==token) return;
      voice.exit=close?null:token;
      paintVoice();
      if (!close) el('updateVoiceConfirm').focus();
    });
    el('openRecordPatch').addEventListener('click',open);
    dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
    dialog.addEventListener('close',()=>{
      revision++;
      input.value=batch.value=day.value=clock.value='';
      for (const id of ['patchHistory','patchRows','patchPeer','patchSelf','patchAvatar','patchTitle','patchWho']) el(id).replaceChildren();
      el('patchDiscard').hidden=true;
      selected=snapshot=profile=null;
      rows=[]; skipped=0; editIndex=-1; busy=bulk=false;
      el('openRecordPatch').focus({preventScroll:true});
    });
    el('patchClose').addEventListener('click',requestClose);
    el('patchDrop').addEventListener('click',()=>dialog.close());
    el('patchKeep').addEventListener('click',()=>{el('patchDiscard').hidden=true;paint();(bulk?batch:input).focus();});
    el('patchPeer').addEventListener('click',()=>{choose('对方');input.focus();});
    el('patchSelf').addEventListener('click',()=>{choose('我');input.focus();});
    el('patchBulk').addEventListener('click',()=>showBulk());
    el('patchRows').addEventListener('click',event=>{
      const item=event.target.closest('[data-patch-index]');
      if (item) edit(Number(item.dataset.patchIndex));
    });
    el('patchBack').addEventListener('click',()=>back());
    el('patchDelete').addEventListener('click',()=>{
      if (busy || editIndex<0) return;
      rows.splice(editIndex,1);
      renderRows();
      back();
    });
    input.addEventListener('keydown',handleComposerKey);
    input.addEventListener('paste',event=>{
      if (input.value || editIndex>=0 || busy) return;
      const text=event.clipboardData?.getData('text/plain') || '';
      if (!text.includes('\n') || text.length>batch.maxLength) return;
      const headers=text.split(/\r?\n/).filter(line=>/^\s*.{0,100}?\b\d{1,2}[:：]\d{2}/.test(line));
      if (headers.length<2) return;
      event.preventDefault();
      showBulk(text);
    });
    el('patchEditor').addEventListener('submit',stage);
    update.addEventListener('click',save);
    for (const field of [input,batch,day,clock]) field.addEventListener('input',()=>{error();paint();});
  }
  return {bind,notice,voiceProgress,closeVoice};
})();
