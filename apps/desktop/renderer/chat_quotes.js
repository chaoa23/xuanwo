'use strict';

// 候选和草稿仅留在当前窗口。历史气泡按原聊天会话与编号回读原话。
const ChatQuotes=(()=>{
  const el=id=>document.getElementById(id);
  const dialog=el('chatQuotesDialog');
  const search=el('chatQuotesSearch');
  const chosen=el('chatQuotesChosen');
  const confirm=el('chatQuotesConfirm');
  const count=el('chatQuotesCount');
  const more=el('chatQuotesMore');
  const scroll=el('chatQuotesScroll');
  const rows=el('chatQuotesRows');
  const {element,icon,message,dateLabel,formatTime}=RecordThread;
  const MAX=MessageDisplay.selectionLimit;
  const ordered=items=>[...items].sort((a,b)=>Number(a.ref.slice(1))-Number(b.ref.slice(1)));
  const who=(row,profile)=>row.side==='self'?'我':row.side==='peer'?(profile.remarkName || profile.displayName):'未知';
  const line=(row,profile)=>who(row,profile)+' · '+String(RecordThread.description(row)).replace(/\s+/g,' ').slice(0,140);
  let picker,version=0,timer;

  function update() {
    const {selected,only,readOnly}=picker;
    chosen.setAttribute('aria-pressed',String(only));
    chosen.textContent=only?'全部消息':'已选 '+selected.size;
    chosen.disabled=!only && !selected.size;
    count.textContent=readOnly?'共 '+picker.refs.length+' 条原话':
      selected.size?'已选 '+selected.size+' / '+MAX+' 条':'单击选择，长按拖动可多选，最多 '+MAX+' 条';
    if (!readOnly && [...selected.values()].some(row=>['image','sticker'].includes(row.mediaType))) {
      count.textContent+=' · 图片和表情仅引用类型';
    }
    const clear=!selected.size && picker.chat.quoteDraft?.length;
    confirm.textContent=readOnly?'关闭':selected.size?'引用 '+selected.size+' 条':clear?'移除引用':'引用';
    confirm.disabled=!readOnly && !selected.size && !clear;
  }
  function mark(button,on) {
    button.setAttribute('aria-pressed',String(on));
    button.querySelector('.quote-check').replaceChildren(...(on?[icon('check')]:[]));
  }
  function paint(reset=true) {
    const {profile,selected,only,readOnly,items,hasMore}=picker;
    const list=only?ordered(selected.values()):items;
    const oldHeight=scroll.scrollHeight;
    const oldTop=scroll.scrollTop;
    const fragment=document.createDocumentFragment();
    more.hidden=only || !hasMore;
    more.disabled=false;
    more.textContent='查看更早的消息';
    if (!list.length) fragment.append(element('p','quote-empty',only?'还没有选中消息':search.value.trim()?'没有找到相关消息':'暂无可引用的消息'));
    const people={name:(profile.remarkName || profile.displayName),selfName:profile.accountDisplayName,avatar:profile.avatar,accountAvatar:profile.accountAvatar};
    list.forEach((row,i)=>{
      const stamp=dateLabel(list[i-1],row);
      if (stamp) fragment.append(stamp);
      const button=message(row,people,{interactive:!readOnly});
      button.dataset.quoteRef=row.ref;
      if (!readOnly) {
        const check=element('span','quote-check');
        check.setAttribute('aria-hidden','true');
        button.prepend(check);
        button.setAttribute('aria-label',who(row,profile)+'，'+formatTime(row.at)+'，'+RecordThread.description(row));
        mark(button,selected.has(row.ref));
      }
      fragment.append(button);
    });
    rows.replaceChildren(fragment);
    if (reset) scroll.scrollTop=readOnly || only?0:scroll.scrollHeight;
    else scroll.scrollTop=oldTop+scroll.scrollHeight-oldHeight;
    update();
  }
  function checkedRow(old,result) {
    if ((old.recordVersion || '')===(result.recordVersion || '')) return old;
    const fresh=result.checked?.find(item=>item.ref===old.ref);
    if (!fresh || !['at','side','kind','text','mediaType'].every(key=>fresh[key]===old[key])) return null;
    return result.recordVersion ? {...fresh,recordVersion:result.recordVersion} : fresh;
  }
  async function load(older=false) {
    clearTimeout(timer);
    const current=picker;
    const id=++version;
    const before=older?current.items[0]?.ref:undefined;
    const checkRefs=older || current.readOnly ? [] : [...current.selected.keys()];
    more.disabled=true;
    more.textContent='读取中…';
    if (!older) {
      stopRange();
      more.hidden=true;
      rows.replaceChildren(element('p','quote-empty','正在读取聊天记录…'));
    }
    try {
      const result=await window.xuanwoApp.getChatQuotes({
        chatSessionId:current.chatSessionId,
        ...(current.readOnly?{refs:current.refs,recordVersion:current.recordVersion}:{query:search.value.trim(),before,limit:50,checkRefs}),
      });
      if (id!==version || picker!==current || !dialog.open) return;
      if (!current.readOnly) {
        const version=result.recordVersion || '';
        if (older && version!==current.recordVersion) return void load();
        const notice=el('chatQuotesSynced');
        notice.hidden=!version;
        notice.textContent=version ? '已同步'+(result.latestAt?' · 最新 '+formatTime(result.latestAt):'') : '';
        current.recordVersion=version;
        if (version) for (const row of result.rows) row.recordVersion=version;
        if (!older) {
          for (const [ref,old] of current.selected) {
            const fresh=checkedRow(old,result);
            if (fresh) current.selected.set(ref,fresh);
            else current.selected.delete(ref);
          }
        }
      }
      if (older && current.rangeRows) for (const row of result.rows) current.rangeRows.set(row.ref,row);
      current.items=older?result.rows.concat(current.items):result.rows;
      current.hasMore=result.hasMore;
      paint(!older);
    } catch (error) {
      if (id!==version || picker!==current || !dialog.open) return;
      if (!older) rows.replaceChildren(element('p','quote-empty',error.message || '读取失败，请重新打开。'));
      else {
        more.disabled=false;
        more.textContent='读取失败，重试';
      }
    }
  }
  function open(profile,quoted) {
    if (!profile || dialog.open) return;
    const chat=state.chat;
    const readOnly=!!quoted;
    const selected=new Map((chat.quoteDraft || []).map(row=>[row.ref,row]));
    picker={chat,profile,selected,items:[],only:false,readOnly,
      chatSessionId:quoted?.chatSessionId || chat.chatSessionId,refs:quoted?.refs,recordVersion:quoted?.recordVersion || ''};
    dialog.classList.toggle('view-quotes',readOnly);
    el('chatQuotesTitle').textContent=readOnly?'引用的原话':'引用聊天记录';
    el('chatQuotesName').textContent=(profile.remarkName || profile.displayName);
    search.value='';
    update();
    dialog.showModal();
    if (readOnly) el('chatQuotesClose').focus();
    else search.focus();
    void load();
  }
  function close() {
    stopRange();
    if (dialog.open) dialog.close();
    picker=null;
    clearTimeout(timer);
    version++;
    search.value='';
    el('chatQuotesName').textContent='';
    el('chatQuotesSynced').hidden=true;
    el('chatQuotesSynced').textContent='';
    rows.replaceChildren();
  }
  function render(chat,session) {
    const draft=chat.quoteDraft || [];
    el('openChatQuotes').disabled=!chat.chatSessionId || !chat.contextReady || chat.connectionState==='connecting';
    el('chatQuoteDraft').hidden=!draft.length;
    const edit=el('editChatQuotes');
    edit.replaceChildren();
    if (!draft.length) return;
    edit.append(icon('report-quote'),element('b','',draft.length+' 条原话'),element('span','',line(draft[0],session)));
  }
  function attach(bubble,quotes,profile) {
    const button=element('button','sent-quotes');
    button.type='button';
    button.dataset.tip='查看引用的聊天记录';
    button.append(icon('report-quote'),element('b','',quotes.length+' 条原话'));
    if (quotes[0].text) button.append(element('span','',line(quotes[0],profile)));
    button.onclick=()=>open(profile,{chatSessionId:quotes[0].chatSessionId,recordVersion:quotes[0].recordVersion,refs:quotes.map(q=>q.ref)});
    const question=bubble.textContent;
    bubble.replaceChildren(button);
    if (question) bubble.append(element('span','quote-question',question));
  }
  function start() {
    const profile=state.sessions.find(s=>s.id===state.chat.sessionRecordId);
    if (profile && state.chat.chatSessionId) open(profile);
  }
  // “已选”视图延迟到松手再移除行，避免拖选时列表突然缩短或跳动。
  const stopRange=RecordThread.bindRangeSelection({
    list:rows,scroll,key:button=>button.dataset.quoteRef,max:MAX,
    start() {
      picker.rangeRows=new Map(picker.items.map(row=>[row.ref,row]));
      for (const [ref,row] of picker.selected) picker.rangeRows.set(ref,row);
      return picker.selected.keys();
    },
    apply(ids,full) {
      const {selected,rangeRows}=picker;
      const next=new Map(ids.map(ref=>[ref,rangeRows.get(ref)]));
      for (const button of rows.querySelectorAll('button[data-quote-ref]')) {
        const ref=button.dataset.quoteRef;
        if (selected.has(ref)!==next.has(ref)) mark(button,next.has(ref));
      }
      picker.selected=next;
      update();
      if (full) count.textContent='已选满 '+MAX+' 条';
    },
    finish() {
      delete picker.rangeRows;
      if (picker.only) paint();
      else update();
    },
    older() {
      if (!picker.only && picker.hasMore && !more.disabled) void load(true);
    },
  });
  rows.addEventListener('click',event=>{
    const button=event.target.closest('button[data-quote-ref]');
    if (!button || !picker || picker.readOnly) return;
    const ref=button.dataset.quoteRef;
    const {selected,items}=picker;
    if (!selected.delete(ref)) {
      if (selected.size>=MAX) {
        count.textContent='已选满 '+MAX+' 条，请先取消一条。';
        return;
      }
      const row=items.find(item=>item.ref===ref);
      if (!row) return;
      selected.set(ref,row);
    }
    if (picker.only) paint();
    else {mark(button,selected.has(ref)); update();}
  });
  more.onclick=()=>load(true);
  chosen.onclick=()=>{
    stopRange();
    clearTimeout(timer);
    version++;
    picker.only=!picker.only;
    if (picker.only) {search.value='';paint();}
    else {update();void load();}
  };
  search.oninput=()=>{
    if (!picker || picker.readOnly) return;
    stopRange();
    version++;
    more.hidden=true;
    picker.only=false;
    update();
    clearTimeout(timer);
    timer=setTimeout(()=>load(),160);
  };
  confirm.onclick=()=>{
    if (picker?.readOnly) return close();
    if (!picker || picker.chat!==state.chat || picker.chatSessionId!==state.chat.chatSessionId) return close();
    state.chat.quoteDraft=ordered(picker.selected.values());
    render(state.chat,picker.profile);
    close();
    el('chatInput').focus();
  };
  el('openChatQuotes').onclick=start;
  el('editChatQuotes').onclick=start;
  el('clearChatQuotes').onclick=()=>{
    state.chat.quoteDraft=[];
    render(state.chat);
    el('chatInput').focus();
  };
  el('chatQuotesCancel').onclick=el('chatQuotesClose').onclick=close;
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('click',event=>{
    const box=dialog.getBoundingClientRect();
    if (event.target===dialog && (event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom)) close();
  });
  function refresh(chat) {
    const draft=chat.quoteDraft;
    if (chat.chatSessionId && draft?.length) {
      void window.xuanwoApp.getChatQuotes({chatSessionId:chat.chatSessionId,checkRefs:draft.map(row=>row.ref),limit:1}).then(result=>{
        if (state.chat!==chat || chat.quoteDraft!==draft) return;
        const checked=draft.map(row=>checkedRow(row,result));
        if (checked.every(Boolean)) chat.quoteDraft=checked;
        else showToast('记录顺序已变化，请重新核对引用');
      }).catch(()=>showToast('请重新打开引用列表核对原话'));
    }
    if (picker?.chat!==chat || picker.readOnly) return;
    picker.only=false;
    confirm.disabled=true;
    chosen.disabled=true;
    void load();
  }
  return {render,attach,close,refresh};
})();
