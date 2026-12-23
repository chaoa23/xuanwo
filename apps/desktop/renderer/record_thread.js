'use strict';

// 军师选消息和报告补录使用相同的对话行，只由调用方决定是否可选或可编辑。
window.RecordThread=(()=>{
const element = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
};
const icon = name => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS(svg.namespaceURI,'use');
  svg.setAttribute('class','adv-icon');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  use.setAttribute('href','#'+name);
  svg.append(use);
  return svg;
};
const pad = n => String(n).padStart(2,'0');
function formatTime(ms, full=false) {
  const d = new Date(ms);
  if (!ms || !Number.isFinite(d.getTime())) return '时间不详';
  const now = new Date();
  const today = d.toDateString()===now.toDateString();
  const year = full || d.getFullYear()!==now.getFullYear() ? d.getFullYear()+'年' : '';
  const day = !full && today ? '今天 ' : year+(d.getMonth()+1)+'月'+d.getDate()+'日 ';
  return day+pad(d.getHours())+':'+pad(d.getMinutes())+(full?':'+pad(d.getSeconds()):'');
}

function avatar(profile,mine=false) {
  const name = mine ? profile.selfName || '我' : profile.name || '对方';
  const source = mine ? profile.accountAvatar : profile.avatar;
  const box = element('span','adv-avatar',Array.from(name)[0]);
  box.setAttribute('aria-hidden','true');
  if (/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(source)) {
    const image = element('img');
    image.alt = '';
    image.draggable = false;
    image.onerror = () => box.replaceChildren(Array.from(name)[0]);
    image.src = source;
    box.replaceChildren(image);
  }
  return box;
}

function quoteLine(quote) {
  return element('span','wx-quote',quote.sender+'：'+quote.text);
}

// 回复和引用共用同一行、同一选择按钮。引用只作为上下文，不再增加消息编号。
function replyBubble(value, text, quote) {
  const reply=MessageDisplay.reply(text,quote);
  if (!reply) return value;
  value.textContent=reply.text;
  const group=element('span','wx-reply');
  group.append(value,quoteLine(reply.quote));
  return group;
}
function description(row) {
  if (row.kind==='other') return MessageDisplay.describe(row.mediaType,row.text);
  const reply=row.kind==='text' && MessageDisplay.reply(row.text,row.quote);
  return reply ? reply.text+'，引用'+reply.quote.sender+'：'+reply.quote.text : row.text;
}

function callBubble(value,text) {
  const call=MessageDisplay.describe('voip',text);
  // 仅简化气泡文案，原始通话类型和设备状态仍供引用及分析使用。
  const detail=call.replace(/^\[[^\]]+\]\s*/,'');
  value.classList.add('adv-call');
  value.classList.toggle('is-video',call.startsWith('[视频通话]'));
  value.textContent=detail.replace(/^时长 /,'通话时长 ')
    .replace(/^已在其[他它]设备(?:上)?拒绝$/,'已拒绝')
    .replace(/(?:语音|视频)(?=通话|邀请)/,'') || '通话';
}

function bubble(row, voiceLabel='[语音消息]', voiceIcon='voice') {
  const value = element('span','adv-bubble');
  if (row.kind==='voice' && !MessageDisplay.voiceText(row.text)) {
    const label = element('span','adv-voice');
    label.append(icon(voiceIcon),voiceLabel);
    value.append(label);
  } else if (row.kind==='voice') {
    value.textContent=MessageDisplay.describe('voice',row.text);
  } else if (row.kind==='other' && row.mediaType==='voip') {
    callBubble(value,row.text);
  } else if (row.kind==='other') {
    value.textContent=MessageDisplay.describe(row.mediaType);
  } else {
    value.textContent=row.text || '';
    if (row.kind==='text') return replyBubble(value,row.text,row.quote);
  }
  return value;
}

function message(row,profile,{interactive=false,voiceLabel,voiceIcon}={}) {
  const el=element(interactive?'button':'div','adv-message '+row.side);
  if (interactive) el.type='button';
  const sender = row.side==='self' ? '你' : row.side==='peer' ? profile.name || '对方' : '未知发送者';
  el.dataset.tip = sender + '  ' + formatTime(row.at,true);
  el.dataset.kind = row.kind;

  if (row.side==='self'||row.side==='peer') el.append(avatar(profile,row.side==='self'));
  el.append(bubble(row,voiceLabel,voiceIcon));
  return el;
}
function dateLabel(previous,row) {
  if (!previous || !previous.at || !row.at || row.at-previous.at>=300000 ||
      new Date(row.at).toDateString()!==new Date(previous.at).toDateString()) {
    return element('time','adv-date',formatTime(row.at));
  }
}
// 长按后以起点和当前行之间的区间计算选择。折返时只撤回本次手势的改动。
// 指针由稳定的列表容器捕获，向前翻页替换消息节点时仍可继续拖动。
function bindRangeSelection({list,scroll,key,start,apply,finish,older,max=12}) {
  let press, swallow=null;
  const buttons='button.adv-message[aria-pressed]';
  function measure(p) {
    p.nodes=[...list.querySelectorAll(buttons)];
    p.from=p.nodes.findIndex(node=>key(node)===p.id);
    p.anchor=p.nodes[p.from];
  }
  function select(p) {
    if (!p.anchor?.isConnected) measure(p);
    if (!p.anchor) return false;
    const {nodes,from,y}=p;
    const up=y<p.anchor.getBoundingClientRect().top;
    // 跳过时间标签和不可选行。快速跨过多条消息也要选中中间的每一条。
    let lo=up ? 0 : from, hi=up ? from : nodes.length-1;
    while (lo<hi) {
      const mid=up ? Math.floor((lo+hi)/2) : Math.ceil((lo+hi)/2);
      const box=nodes[mid].getBoundingClientRect();
      if (up) {
        if (box.bottom<=y) lo=mid+1;
        else hi=mid;
      } else {
        if (box.top<=y) lo=mid;
        else hi=mid-1;
      }
    }
    if (nodes[lo]===p.last) return true;
    p.last=nodes[lo];
    const next=new Set(p.base);
    const step=up ? -1 : 1;
    for (let i=from;i!==lo+step;i+=step) {
      const id=key(nodes[i]);
      if (p.remove) next.delete(id);
      else if (next.size<max) next.add(id);
      if (p.remove ? !next.size : next.size>=max) break;
    }
    p.full=!p.remove && next.size>=max;
    p.blocked=step;
    apply([...next],p.full);
    return true;
  }
  function frame(now) {
    const p=press;
    if (!p?.active) return;
    if (!select(p)) return stop();
    const dt=Math.min(40,Math.max(0,now-p.time));
    p.time=now;
    if (p.moved) {
      const rect=scroll.getBoundingClientRect();
      const zone=Math.min(64,rect.height/4);
      const edge=p.y<rect.top+zone ? Math.max(-1,(p.y-rect.top)/zone-1) :
        p.y>rect.bottom-zone ? Math.min(1,1-(rect.bottom-p.y)/zone) : 0;
      // 贴近边缘时加速。停在边缘也持续滚动，折返时能立即往相反方向滚。
      if (edge) {
        const direction=Math.sign(edge);
        if (!p.full || direction!==p.blocked) {
          scroll.scrollTop+=direction*dt*(0.09+0.63*edge*edge);
          if (edge<0 && scroll.scrollTop<=1 && !p.full && p.first!==p.nodes[0]) {
            p.first=p.nodes[0];
            older();
          }
        }
      }
    }
    p.frame=requestAnimationFrame(frame);
  }
  function stop() {
    const p=press;
    if (!p) return;
    press=null;
    clearTimeout(p.timer);
    if (!p.active) return;
    cancelAnimationFrame(p.frame);
    list.classList.remove('is-range-selecting');
    if (list.hasPointerCapture(p.pointer)) list.releasePointerCapture(p.pointer);
    finish();
  }
  list.addEventListener('pointerdown',event=>{
    swallow=null;
    const row=event.target.closest(buttons);
    if (!row || row.disabled || !event.isPrimary || event.button!==0 || press) return;
    const p=press={pointer:event.pointerId,x:event.clientX,y:event.clientY,id:key(row)};
    p.timer=setTimeout(()=>{
      if (!row.isConnected || row.disabled || !list.checkVisibility()) return stop();
      try { list.setPointerCapture(p.pointer); } catch { return stop(); }
      p.base=new Set(start());
      p.remove=p.base.has(p.id);
      p.origin=p.y;
      p.active=true;
      swallow=p.pointer;
      list.classList.add('is-range-selecting');
      p.time=performance.now();
      frame(p.time);
    },320);
  });
  window.addEventListener('pointermove',event=>{
    const p=press;
    if (!p || event.pointerId!==p.pointer) return;
    if (!p.active) {
      if (Math.hypot(event.clientX-p.x,event.clientY-p.y)>7) stop();
      return;
    }
    if (Math.abs(event.clientY-p.origin)>4) p.moved=true;
    p.y=event.clientY;
  });
  window.addEventListener('pointerup',event=>{
    const p=press;
    if (!p || event.pointerId!==p.pointer) return;
    if (p.active) {
      p.y=event.clientY;
      select(p);
    }
    stop();
  });
  for (const type of ['pointercancel','lostpointercapture']) {
    window.addEventListener(type,event=>{
      if (press?.pointer===event.pointerId && (type==='pointercancel' || event.target===list)) stop();
    });
  }
  // 保留短按、键盘选择及普通触屏滑动。仅在长按生效后接管手势。
  list.addEventListener('touchmove',event=>{
    if (press?.active && event.cancelable) event.preventDefault();
  },{passive:false});
  list.addEventListener('contextmenu',event=>{ if (press?.active) event.preventDefault(); });
  list.addEventListener('click',event=>{
    if (swallow!==null && event.detail && event.pointerId===swallow) {
      swallow=null;
      event.stopImmediatePropagation();
      event.preventDefault();
    }
  },true);
  window.addEventListener('blur',stop);
  window.addEventListener('keydown',event=>{
    if (press && event.key==='Escape') {
      event.preventDefault();
      stop();
    }
  });
  document.addEventListener('visibilitychange',stop);
  return stop;
}
return {bindRangeSelection,avatar,bubble,callBubble,message,dateLabel,formatTime,element,icon,replyBubble,quoteLine,description};
})();
