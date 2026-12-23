'use strict';

// 浏览时只请求本地汇总。图表提问先填入可编辑草稿，用户点击发送后才会请求 AI。
const ChatCharts=(()=>{
  const el=id=>document.getElementById(id);
  const dialog=el('chatChartsDialog'), choices=el('chartChoices'), pane=el('chartPreview');
  const ask=el('askWithChart'), note=el('chartNote');
  const types={
    line:['折线图','聊天趋势','M3 18 9 10 14 14 21 5 M3 9 9 15 14 6 21 12','我们在什么时段聊得更多？'],
    stacked:['堆叠柱状图','消息类型','M5 20V9h3v11z M11 20V4h3v16z M17 20V7h3v13z M5 14h3m3-4h3m3 6h3','我们通常用哪些方式交流？'],
    donut:['环形图','发言占比','M12 3a9 9 0 1 0 9 9h-5a4 4 0 1 1-4-4z M15 3v6h6a9 9 0 0 0-6-6Z','双方的发言量有什么差异？'],
    radar:['雷达图','表达习惯','M12 2 3 9l3 11h12l3-11z M12 7l-5 3 2 6h6l2-6z','我们的表达习惯有什么不同？'],
    bubble:['气泡图','双向互动','M10 16a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M20 8a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M19 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0','我们聊天多的日子，双方的参与情况怎么样？'],
    heatmap:['热力图','活跃日历','M3 4h4v4H3z M10 4h4v4h-4z M17 4h4v4h-4z M3 11h4v4H3z M10 11h4v4h-4z M17 11h4v4h-4z M3 18h4 M10 18h4','我们通常在哪几天聊得多？'],
    funnel:['漏斗图','对话深度','M3 4h18l-3 5H6z M7 12h10l-2 4H9z M10 19h4','有多少天我们持续聊了好几个来回？'],
    rings:['进度环','互动频率','M12 3a9 9 0 1 1-9 9 M12 7a5 5 0 1 1-5 5 M12 11v2','有多少天双方都有回应？'],
  };
  let sequence=0,owner,selected,charts;
  function reset(){
    sequence++;
    owner=selected=charts=null;
    choices.replaceChildren();
    pane.replaceChildren();
    el('chatChartsName').textContent='';
    note.textContent='';
    ask.disabled=true;
  }
  function close(){
    if (dialog.open) dialog.close();
    reset();
  }
  function choose(key) {
    const chart=SessionCharts.create(charts[key]);
    if (!chart) return;
    selected=key;
    for (const button of choices.children) button.setAttribute('aria-pressed',String(button.dataset.kind===key));
    pane.replaceChildren(chart);
    pane.scrollTop=0;
    ask.disabled=false;
    note.textContent=types[key][3];
  }
  function buttonFor(key) {
    const [name,title,d]=types[key];
    const button=document.createElement('button');
    button.type='button';
    button.dataset.kind=key;
    button.dataset.tip=title+' · '+name;
    button.setAttribute('aria-label',button.dataset.tip);
    const glyph=document.createElementNS('http://www.w3.org/2000/svg','svg');
    glyph.setAttribute('viewBox','0 0 24 24');
    glyph.setAttribute('aria-hidden','true');
    const path=document.createElementNS(glyph.namespaceURI,'path');
    path.setAttribute('d',d);
    glyph.append(path);
    const label=document.createElement('span');
    label.textContent=title;
    button.append(glyph,label);
    button.onclick=()=>choose(key);
    return button;
  }
  async function open(){
    const profile=state.sessions.find(s=>s.id===state.selectedSessionId);
    const ref=getSessionSourceReference(profile);
    if (!ref || state.view!=='chat') return;
    const keep=owner===profile?selected:null;
    reset();
    owner=profile;
    const version=sequence;
    el('chatChartsName').textContent=(profile.remarkName || profile.displayName) || '对方';
    pane.textContent='正在整理会话记录…';
    if (!dialog.open) dialog.showModal();
    let result;
    try { result=await window.xuanwoApp.getReportActivity({...ref,analysisSnapshotId:profile.analysisSnapshotId,forChat:true}); }
    catch { result=null; }
    if (version!==sequence || !dialog.open || owner!==profile) return;
    charts=result?.charts || {};
    const available=Object.keys(types).filter(type=>SessionCharts.normalize(charts[type]));
    if (!available.length) {
      pane.textContent='暂无可统计的消息。请到报告页更新聊天记录。';
      return;
    }
    choices.replaceChildren(...available.map(buttonFor));
    choose(available.includes(keep)?keep:available[0]);
    choices.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  }
  choices.addEventListener('keydown',event=>{
    const step=['ArrowDown','ArrowRight'].includes(event.key)?1:['ArrowLeft','ArrowUp'].includes(event.key)?-1:0;
    if (!step || !choices.children.length) return;
    event.preventDefault();
    const items=[...choices.children];
    const next=items[(items.indexOf(document.activeElement)+step+items.length)%items.length];
    next.focus(); next.click();
  });
  ask.onclick=()=>{
    if (!selected || owner?.id!==state.selectedSessionId) return close();
    const input=el('chatInput');
    const [kind,,,question]=types[selected];
    const prefix='请用'+kind+'分析「'+charts[selected].title+'」。';
    const draft=prefix+(input.value.trim() || question);
    if (draft.length>input.maxLength) {note.textContent='请先缩短输入框里的文字。';return;}
    input.value=draft;
    input.dispatchEvent(new Event('input'));
    close();
    input.focus();
    input.setSelectionRange(prefix.length,input.value.length);
  };
  el('openChatCharts').onclick=open;
  el('chatChartsClose').onclick=close;
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('click',e=>{
    if (e.target!==dialog) return;
    const b=dialog.getBoundingClientRect();
    if (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom) close();
  });
  return {close,refresh(session){if (dialog.open && owner===session) void open();}};
})();
