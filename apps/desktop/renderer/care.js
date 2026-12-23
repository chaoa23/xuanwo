'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const icon = name => `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-${name}"/></svg>`;
  const sun = `<svg class="care-sun" aria-hidden="true" viewBox="0 0 36 36">
    <circle cx="18" cy="18" r="18" fill="#faeedb"/>
    <circle cx="18" cy="16.8" r="7.4" fill="#ef9758"/>
    <path d="M4 20Q12 16 20 20T32 20Q29 32 18 32T4 20" fill="#fff8eb"/>
    <path d="M5 21Q11 17 18 21T31 21M11 26Q15 24 20 26" stroke="#438575" fill="none" stroke-width="1.9" stroke-linecap="round"/></svg>`;
  const sunrise = `<svg class="care-land" aria-hidden="true" viewBox="0 0 490 106" preserveAspectRatio="xMidYMax slice">
    <circle cx="348" cy="66" r="65" fill="#ffedc8" opacity=".42"/>
    <circle cx="348" cy="66" r="43" fill="#ffdda7" opacity=".58"/><circle cx="348" cy="66" r="27" fill="#ffb578"/>
    <path d="M0 49Q53 42 111 66T230 77Q272 68 304 74T384 69Q429 45 490 31V106H0" fill="#d4e4d6"/>
    <path d="M0 60Q48 48 108 69T213 84T336 79Q395 78 432 62T490 51V106H0" fill="#96bdad"/>
    <path d="M0 70Q32 63 115 84L290 83Q392 81 490 79V106H0" fill="#e7f2ed"/>
    <path d="M0 69Q30 65 117 84Q128 87 195 90Q199 92 105 92Q73 93 183 99L275 106H0M490 61Q465 60 435 72Q415 82 378 86Q373 88 436 87Q463 88 405 97L342 106H490" fill="#669d8d"/>
    <path d="M310 85h62m-42 4h24m-10 4h19m-34 4h18" fill="none" stroke="#fff7da" stroke-width="2" stroke-linecap="round"/>
    <path d="M222 43q6-1 9 4q4-8 12-8m-39 15q4 0 6 3q2-5 8-6m26 7q4 0 6 3q2-5 8-6" fill="none" stroke="#66817a" stroke-width="1.65" stroke-linecap="round"/></svg>`;
  const disclosure = 'AI 提供情绪支持，不能代替医生或紧急救援，也不会实时监护。';
  const help = violence => violence
    ? '请先与对方拉开距离，放下并远离危险物品。立即联系当地紧急服务，也请可信的人在安全的地方协助你。'
    : '请先远离危险物品和地点，立即联系当地紧急服务。请身边可信的人过来陪你，或陪你去最近的急诊。';
  const close = label => `<button type="button" class="care-x" aria-label="${label}">${icon('close')}</button>`;
  const number = '<div class="care-contact"><span>求助电话<small>号码未经核实</small></span><b></b></div>';
  function create({api, openView, back, toast}) {
    let state = {messages:[]}, active = false, sending = false, currentAlert, markingRead = false;
    const messageLog = () => $('careMessages');
    const input = () => $('careInput');
    function syncButton() {
      // 紧急来信可打断正在生成的回复，由主进程判别。
      $('careSend').disabled = sending || !input().value.trim();
    }
    async function call(action,payload) {
      try {
        const next = await api(action,payload || {});
        if (next) render(next);
        return true;
      } catch (error) {
        const message = error?.message || '未能完成操作，请稍后再试。';
        if ($('careSheet').open) $('careError').textContent = message;
        else toast(message);
        return false;
      }
    }
    async function open() {
      $('careSheet').close();
      if ($('careAlert').open) dismiss();
      if (await call('open')) openView();
    }
    function dismiss() {
      const id = currentAlert;
      $('careAlert').close();
      if (id != null) void call('dismiss',{id});
    }
    function onView(view) {
      if (!$('careOpen')) return;
      const enter = !active && view === 'care';
      active = view === 'care';
      $('careOpen').setAttribute('aria-current',active ? 'page' : 'false');
      if (enter) {
        messageLog().scrollTop = messageLog().scrollHeight;
        input().focus({preventScroll:true});
      }
    }
    function setNumber(container, show = true) {
      const block = container.querySelector('.care-contact');
      if (!block) return;
      block.hidden = !show || !state.contact;
      block.querySelector('b').textContent = block.hidden ? '' : state.contact;
    }
    function alertUser(alert) {
      const dialog = $('careAlert');
      if (!alert) {
        dialog.close();
        $('careWords').textContent = $('careSteps').textContent = '';
        currentAlert = null;
        return;
      }
      const distress = alert.kind === 'distress';
      const urgent = !distress && alert.level === 'urgent';
      dialog.classList.toggle('is-urgent', urgent);
      $('careHeading').textContent = urgent ? '请先确保此刻的安全' : '先停一停，照顾一下自己';
      const violence = alert.kind === 'violence';
      $('careWords').textContent = urgent
        ? (violence ? '如果很难开口，可以直接说「我怕自己会失控，请帮我和对方保持距离，一起联系紧急救援。」'
          : '你不用把所有事解释清楚。可以把这句话发给信任的人「我现在不太安全，能马上来陪我，帮我联系急救吗？」')
        : alert.message;
      $('careSteps').textContent = distress ? '' : urgent ? help(violence) :
        (alert.message.includes('紧急服务') ? '' : '如果眼下有危险，' + help(violence));
      $('careSteps').hidden = !$('careSteps').textContent;
      setNumber(dialog,!distress);
      $('careNext').hidden = !state.scheduled;
      if (currentAlert === alert.id) return;
      currentAlert = alert.id;
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
      $('careHeading').focus({preventScroll:true});
    }
    async function toggleFollowup(event) {
      const button = event.currentTarget;
      if (button.id === 'careMenuFollow') $('careMenu').hidePopover();
      button.disabled = true;
      const resume = Boolean(state.stopped);
      if (await call(resume ? 'resume' : 'stop')) {
        if (button.id === 'careMenuFollow') toast(resume ? '已恢复主动问候' : '已停止主动问候');
        else $(resume ? 'careStop' : 'careResume')?.focus({preventScroll:true});
      }
      button.disabled = false;
    }
    function followupControl() {
      const row = document.createElement('div');
      row.className = 'care-followup';
      row.innerHTML = state.stopped
        ? '<span id="careStop" role="status">已停止主动问候</span><button id="careResume" type="button">恢复</button>'
        : '<button id="careStop" type="button">不再主动发消息</button>';
      row.querySelector('button').onclick = toggleFollowup;
      return row;
    }
    function render(next) {
      const last = state;
      state = next;
      $('careRecent').hidden = !state.visible;
      if (state.visible) $('sidebarRecent').classList.remove('hidden');
      else if (!$('sidebarSessions').childElementCount) $('sidebarRecent').classList.add('hidden');
      $('careDot').hidden = !state.unread || active;
      if (active && state.unread && !state.alert && !markingRead && document.hasFocus()) {
        markingRead = true;
        void call('open').finally(() => { markingRead = false; });
      }
      $('careOpen').setAttribute('aria-label',$('careDot').hidden ? 'AI 心理援助' : 'AI 心理援助，有新消息');
      if (last.visible && !state.visible) {
        input().value = '';
        if (active) back();
      }
      $('careMenuFollow').lastElementChild.textContent = state.stopped ? '恢复主动问候' : '不再主动发消息';
      $('careIntro').hidden = Boolean(state.messages.length);
      if (JSON.stringify(last.messages) !== JSON.stringify(state.messages) || last.busy !== state.busy || last.stopped !== state.stopped) {
        const log = messageLog(), stick = !active || log.scrollHeight - log.scrollTop - log.clientHeight < 70;
        const frag = document.createDocumentFragment();
        const followup = state.messages.findLast(m => m.kind === 'followup' && m.role === 'assistant');
        for (const m of state.messages) {
          const mine = m.role === 'user', article = document.createElement('article');
          article.className = mine ? 'care-mine' : 'care-theirs';
          article.innerHTML = (mine ? '' : sun) + '<div><small></small><p></p></div>';
          const time = m.at ? new Date(m.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}) : '';
          article.querySelector('small').textContent = (mine ? '你' : 'AI 心理援助') + '  ·  ' + time;
          article.querySelector('p').textContent = m.text;
          if (m === followup) article.lastElementChild.append(followupControl());
          frag.append(article);
        }
        if (state.busy) {
          const wait = document.createElement('div');
          wait.className = 'care-wait';
          wait.textContent = '正在整理回复…';
          frag.append(wait);
        }
        log.replaceChildren(frag);
        if (stick || sending) log.scrollTop = log.scrollHeight;
      }
      syncButton();
      alertUser(state.alert);
    }
    async function send() {
      const text = input().value.trim();
      if (!text || sending) return;
      sending = true;
      syncButton();
      const original = input().value;
      if (await call('send',{text}) && input().value === original) input().value = '';
      sending = false;
      syncButton();
      if (active && !$('careAlert').open) input().focus({preventScroll:true});
    }
    function sheet(mode) {
      const dialog = $('careSheet');
      const content = $('careSheetBody'), footer = $('careFooter');
      $('careError').textContent = '';
      $('careSheetTitle').textContent = {memory:'援助记忆',help:'现在需要帮助',remove:'删除这段援助会话？',forget:'清空援助记忆？'}[mode];
      const cancel = '<button type="button" class="button soft" id="careCancel">取消</button>';
      if (mode === 'memory') {
        content.innerHTML = '<p id="careMemory"></p><small>已配置的模型会参考这段摘要和分析报告中你的特点。</small>';
        $('careMemory').textContent = state.memory || '还没有记录下来的重点。';
        footer.innerHTML = (state.memory ? '<button class="text-button" id="careForget">清空记忆</button>' : '') +
          '<button class="button primary" id="careCancel">知道了</button>';
        if (state.memory) $('careForget').onclick = () => sheet('forget');
      } else if (mode === 'remove') {
        content.innerHTML = '<p>聊天记录和最近会话入口将从本机删除，已安排的问候也会取消。以后仍可收到新的安全提醒。</p>' +
          (state.memory ?
            '<label class="care-keep"><input type="checkbox" id="careKeep" checked>保留以下摘要，供下次援助聊天使用</label><p id="careExcerpt"></p>' :
            '');
        if ($('careExcerpt')) $('careExcerpt').textContent = state.memory;
        footer.innerHTML = cancel + '<button class="button danger" id="careRemove">删除会话</button>';
        $('careRemove').onclick = event => submit(event,'remove',{keepMemory:Boolean($('careKeep')?.checked)});
      } else if (mode === 'forget') {
        content.innerHTML = '<p>这会删除当前摘要，保留援助聊天记录。继续聊天时，AI 可以重新整理摘要。</p>';
        footer.innerHTML = cancel + '<button class="button danger" id="careClear">清空记忆</button>';
        $('careClear').onclick = event => submit(event,'forget');
      } else {
        content.innerHTML = '<p>如果你或他人正处于危险中，请立即联系当地紧急服务。远离危险物品，与可能发生冲突的人保持距离。请可信的人协助你，必要时去最近的急诊。</p>' + number +
          '<p>需要向身边的人开口时，可以把这句话发给对方。</p><p id="careAsk">我现在有点撑不住，需要有人帮我。你能马上给我打个电话，陪我一起找帮助吗？</p>';
        setNumber(content);
        footer.innerHTML = '<button class="button primary" id="careCancel">知道了</button>';
      }
      $('careCancel').onclick = () => dialog.close();
      if (!dialog.open) dialog.showModal();
      content.scrollTop = 0;
      $('careSheetTitle').focus({preventScroll:true});
    }
    async function submit(event,action,payload) {
      const button = event.currentTarget;
      button.disabled = true;
      const success = await call(action,payload);
      if (success && button.isConnected) $('careSheet').close();
      button.disabled = false;
    }
    function init() {
      const recent = $('careRecent');
      recent.innerHTML = `<button type="button" id="careOpen" aria-haspopup="menu">${sun}<span>AI 心理援助</span><i id="careDot" hidden></i></button>`;
      $('careView').innerHTML = `<header class="care-tools">
        <button id="careBack"><svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg>返回</button>
        <button id="careHelp">${icon('shield')}紧急求助</button>
      </header>
      <div id="careIntro">${sunrise}<h2>今天，最想说的是什么？</h2><p>一两句话也可以，慢慢来。</p></div>
      <div id="careMessages" tabindex="0" role="log" aria-label="援助对话"></div>
      <footer class="care-compose">
        <div><textarea id="careInput" maxlength="4000" aria-label="给 AI 心理援助发消息" placeholder="在这里写下你的感受…"></textarea>
        <div><span>发送给已配置的模型　·　Shift + Enter 换行</span><button class="button primary" id="careSend" disabled>发送</button></div></div>
        <small>${disclosure}</small>
      </footer>`;
      document.body.insertAdjacentHTML('beforeend',`
        <dialog id="careSheet" class="care-modal" aria-labelledby="careSheetTitle">
          <header><h2 id="careSheetTitle" tabindex="-1"></h2>${close('关闭')}</header>
          <div id="careSheetBody"></div><small role="alert" id="careError"></small><footer id="careFooter"></footer>
        </dialog>
        <dialog id="careAlert" class="care-modal" aria-labelledby="careHeading" aria-describedby="careSteps careWords">
          ${sunrise}${close('稍后再说')}<div class="care-note">
          <h2 id="careHeading" tabindex="-1"></h2>
          <p id="careWords"></p><p id="careSteps"></p>${number}
          <small id="careNext" hidden>若 5 分钟没回复，会再问候一次。右键点击最近会话里的「AI 心理援助」可停用。</small>
          <small>${disclosure}</small></div>
          <footer><button class="button soft" id="careLater">稍后再说</button>
          <button class="button primary" id="careStart">和 AI 聊聊</button></footer>
        </dialog>
        <div id="careMenu" popover="auto" role="menu" aria-label="援助会话操作">
          <button id="careMenuMemory" role="menuitem">${icon('context')}查看援助记忆</button>
          <button id="careMenuFollow" role="menuitem">${icon('clock')}<span>不再主动发消息</span></button>
          <button id="careMenuRemove" role="menuitem">${icon('delete')}删除会话</button>
        </div>`);
      $('careOpen').onclick = $('careStart').onclick = open;
      $('careBack').onclick = back;
      $('careHelp').onclick = () => sheet('help');
      $('careSheet').querySelector('.care-x').onclick = () => $('careSheet').close();
      $('careSheet').addEventListener('close',() => {
        if (!$('careSheet').open) $('careSheetBody').replaceChildren();
      });
      $('careAlert').querySelector('.care-x').onclick = $('careLater').onclick = dismiss;
      $('careAlert').oncancel = e => { e.preventDefault(); dismiss(); };
      $('careSend').onclick = send;
      input().oninput = syncButton;
      input().onkeydown = e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); }
      };
      $('careOpen').oncontextmenu = e => {
        e.preventDefault();
        const menu = $('careMenu'), rect = e.currentTarget.getBoundingClientRect();
        menu.showPopover();
        menu.style.left = Math.min(e.clientX || rect.left,innerWidth - menu.offsetWidth - 8) + 'px';
        menu.style.top = Math.min(e.clientY || rect.bottom,innerHeight - menu.offsetHeight - 8) + 'px';
        $('careMenuMemory').focus();
      };
      $('careMenu').onkeydown = event => {
        if (!['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const items = [...event.currentTarget.querySelectorAll('button:enabled')];
        const delta = event.key === 'ArrowUp' ? -1 : 1;
        const i = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
          (items.indexOf(document.activeElement) + delta + items.length) % items.length;
        items[i]?.focus();
      };
      $('careMenuFollow').onclick = toggleFollowup;
      $('careMenuMemory').onclick = () => { $('careMenu').hidePopover(); sheet('memory'); };
      $('careMenuRemove').onclick = () => { $('careMenu').hidePopover(); sheet('remove'); };
      window.xuanwoApp.onCareUpdate(render);
      return call('get');
    }
    return {init,onView,open};
  }
  window.XuanwoCare = Object.freeze({create});
})();
