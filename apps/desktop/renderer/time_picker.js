'use strict';

// 保留原输入框的键盘编辑、精度和校验规则，日历与时刻选择器统一绘制。
(()=>{
  const pad=n=>String(n).padStart(2,'0');
  const dateKey=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-');
  const dialog=document.createElement('dialog');
  dialog.id='xwTime';
  dialog.setAttribute('aria-labelledby','xwTimeTitle');
  dialog.innerHTML=`<header><strong id="xwTimeTitle"></strong><button type="button" data-now>现在</button></header>
    <section><div class="xw-month"><button type="button" data-prev aria-label="上个月"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
    <b aria-live="polite"></b><button type="button" data-next aria-label="下个月"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button></div>
    <div class="xw-days"></div></section>
    <div class="xw-clock"></div><div class="xw-invalid" role="alert"></div>
    <footer><button type="button" data-cancel>取消</button><button type="button" data-accept>确定</button></footer>`;
  document.body.append(dialog);
  const find=s=>dialog.querySelector(s);
  const days=find('.xw-days'),clock=find('.xw-clock'),error=find('.xw-invalid');
  let source,month,day,showDay,showTime;
  function calendar() {
    days.replaceChildren();
    const year=month.getFullYear(),m=month.getMonth();
    find('.xw-month b').textContent=year+' 年 '+(m+1)+' 月';
    for (const label of '一二三四五六日') {
      const el=document.createElement('span');
      el.textContent=label;
      days.append(el);
    }
    const today=dateKey(new Date());
    const last=new Date(year,m+1,0).getDate();
    for (let i=1;i<=last;i++) {
      const value=dateKey(new Date(year,m,i));
      const el=document.createElement('button');
      el.type='button';
      el.textContent=i;
      el.setAttribute('aria-label',value);
      el.setAttribute('aria-pressed',String(day===value));
      if (i===1) el.style.gridColumnStart=(month.getDay()+6)%7+1;
      el.classList.toggle('today',value===today);
      el.disabled=!!((source.min && value<source.min.slice(0,10)) || (source.max && value>source.max.slice(0,10)));
      el.onclick=()=>{
        day=value;
        error.textContent='';
        days.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
        el.setAttribute('aria-pressed','true');
      };
      days.append(el);
    }
  }
  function load(value) {
    const now=new Date();
    day=showDay && value ? value.slice(0,10) : dateKey(now);
    month=new Date(day.slice(0,7)+'-01T12:00');
    if (showDay) calendar();
    const stamp=value ? value.split('T').at(-1).split(':') : [now.getHours(),now.getMinutes(),now.getSeconds()];
    clock.replaceChildren();
    if (showTime) {
      const labels=['时','分','秒'].slice(0,source.step==='1'?3:2);
      labels.forEach((unit,i)=>{
        const field=document.createElement('input');
        field.type='number';
        field.min='0';
        field.max=i?'59':'23';
        field.value=pad(Number(stamp[i] || 0));
        field.setAttribute('aria-label',unit);
        field.onfocus=()=>field.select();
        field.onblur=()=>{if(field.value && field.validity.valid)field.value=pad(Number(field.value));};
        clock.append(field,unit);
      });
    }
    error.textContent='';
  }
  function open(input) {
    if (dialog.open || input.readOnly || input.disabled) return;
    source=input;
    showDay=source.type!=='time';
    showTime=source.type!=='date';
    find('section').hidden=!showDay;
    clock.hidden=!showTime;
    find('[data-now]').textContent=showTime?'现在':'今天';
    find('strong').textContent=showDay?(showTime?'收到时间':'消息日期'):'选择时间';
    load(source.value);
    dialog.showModal();
    ((showDay && days.querySelector('[aria-pressed=true]')) || clock.firstElementChild || find('[data-now]')).focus();
  }
  function accept() {
    const fields=[...clock.querySelectorAll('input')];
    const bad=fields.find(field=>!field.value || !field.validity.valid);
    if (bad) {
      error.textContent='请输入 0 到 '+bad.max+' 之间的整数';
      return bad.focus();
    }
    const time=fields.map(field=>pad(Number(field.value))).join(':');
    const value=[showDay?day:'',time].filter(Boolean).join('T');
    const probe=source.cloneNode();
    probe.value=value;
    if (!probe.value || !probe.validity.valid) {
      error.textContent='请选择有效范围内的日期和时间';
      return;
    }
    dialog.close();
    if (source.readOnly || source.disabled || !source.isConnected) return;
    source.value=value;
    for (const type of ['input','change']) source.dispatchEvent(new Event(type,{bubbles:true}));
  }
  find('[data-prev]').onclick=()=>{month.setMonth(month.getMonth()-1);calendar();};
  find('[data-next]').onclick=()=>{month.setMonth(month.getMonth()+1);calendar();};
  find('[data-now]').onclick=()=>load('');
  find('[data-accept]').onclick=accept;
  find('[data-cancel]').onclick=()=>dialog.close();
  dialog.addEventListener('keydown',event=>{
    event.stopPropagation();
    if (event.key==='Enter' && event.target.tagName==='INPUT') {event.preventDefault();accept();}
  });
  dialog.addEventListener('click',event=>{
    event.stopPropagation();
    if (event.target!==dialog) return;
    const b=dialog.getBoundingClientRect();
    if (event.clientX<b.left || event.clientX>b.right || event.clientY<b.top || event.clientY>b.bottom) dialog.close();
  });
  for (const field of document.querySelectorAll('input:is([type=date],[type=time],[type=datetime-local])')) {
    const wrapper=document.createElement('span'),trigger=document.createElement('button');
    wrapper.className='xw-when';
    trigger.type='button';
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-label',field.type==='time'?'选择时间':'选择日期');
    trigger.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+(field.type==='time'?
      '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>':
      '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18m-14 5h2m3 0h2"/>')+'</svg>';
    trigger.onclick=e=>{e.preventDefault();open(field);};
    field.addEventListener('keydown',e=>{
      if ((e.altKey && e.key==='ArrowDown') || e.key==='F4') {e.preventDefault();open(field);}
    });
    field.before(wrapper);
    wrapper.append(field,trigger);
  }
})();
