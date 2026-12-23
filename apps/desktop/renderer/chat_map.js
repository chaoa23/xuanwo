'use strict';

// 模型只负责节点文字。图形、颜色、路径和点击行为都由本地组件生成。
const ChatMap=(()=>{
  const kinds={cycle:'循环图',flow:'流程图',map:'思维导图'};
  const palette=['#c48630','#d97540','#cc5862','#a35e9b','#7165bd','#4e77bb','#258598','#188778'];
  const heading=/^\s*[:：]{3}\s*(cycle|flow|map|svg|html)(?:(?:\s+|[：:])(.+))?\s*$/i;
  const directive=/^\s*:::(?:cycle|flow|map|svg|html)\b/i;
  const blank=/^(?:\s*>)*\s*$/;
  const chain=/^(?:↓|⇩|⬇️?|→|⇒|⤵️?|->|=>)$/;
  const plain=line=>line.trim().replace(/^(?:>\s*)+/,'').replace(/^(?:[-+*]\s+|\d{1,2}[、.）)]\s*)/,'').replace(/(\*\*|__|~{2}|[\x60])/g,'').trim();
  const element=(tag,name,text='')=>{
    const node=document.createElement(tag);
    node.className=name;
    node.textContent=text;
    return node;
  };
  const marker=/^(?:[-+*•]|\d{1,2}[.)、）])\s*/;
  // 卡片兼容模型常用的中文冒号、编号与加粗标签；只取文字，不执行任何标签。
  function entry(line) {
    let text=plain(line.replace(/^•\s*/,'')).replace(/^[-+]\s*/,'');
    const badge=/^\[([a-z]{1,12})\]\s*/i.exec(text);
    if (badge) text=text.slice(badge[0].length);
    const pair=/^(.{1,26}?)\s*(?:[|｜：]|:\s+|[—–]{1,2})\s*(.+)$/.exec(text);
    const label=(pair?pair[1]:text).trim();
    return {label,detail:pair?pair[2].trim():'',icon:badge?.[1].toLowerCase()};
  }

  // 明确想看图时，即使模型改用 Markdown 说明，也能复用它写出的要点。
  function explanation(lines,i,streaming,policy) {
    const items=[];
    let next=i;
    for (;next<lines.length;) {
      const line=lines[next].trim();
      if (!line && items.length) { next++;continue; }
      if (!line || line.startsWith('>') || line.startsWith('|') || directive.test(line)) break;
      const heading=/^#{1,5}\s+(.{1,22})$/.exec(line);
      const row=entry(heading?heading[1]:line);
      let after=next+1;
      if (heading && !row.detail) {
        while (after<lines.length && !lines[after].trim()) after++;
        const following=lines[after]?.trim();
        if (!following || /^(?:[-+#*>|]|:::)/.test(following)) break;
        row.detail=plain(following);
        after++;
      }
      if (!row.detail || row.label.length>20 || /[。？！?!]/.test(row.label) ||
          (!heading && !marker.test(line) && !/[：]|:\s/.test(line))) break;
      if (items.length===6 || row.detail.length>240) break;
      items.push(row);
      next=after;
    }
    if (items.length<2) return;
    const pending=streaming && next>=lines.length-1;
    const count=items.length-(pending && next===lines.length && lines.at(-1).trim()?1:0);
    return {kind:policy.kind,title:policy.title,items,next:pending?lines.length:next,pending,closed:true,count};
  }

  const part=line=>{
    const [label,...explain]=plain(line).split(/[|｜]/);
    return {label:label.trim(),detail:explain.join(' · ').trim()};
  };

  function parse(lines,i,streaming) {
    const line=lines[i],last=lines.length-1;
    const head=heading.exec(line);
    if (head) {
      const kind=head[1].toLowerCase();
      const insert=kind==='html' || kind==='svg';
      const items=[];
      let next=i+1;
      let closed=false,count=0;
      while (next<lines.length) {
        const value=lines[next].trim();
        if (/^[:：]{3}$/.test(value)) {next++;closed=true;break;}
        if (directive.test(value)) break;
        if (value) {
          const item=insert?entry(value):part(value);
          if (!(insert ? marker.test(value) || item.detail : /^[-+*]\s+/.test(value))) {
            if (streaming && next===last) next++;
            break;
          }
          items.push(item);
          if (next<last) count++;
        }
        next++;
      }
      const pending=streaming && !closed && next===lines.length;
      return {kind,title:plain(head[2] || ''),items,next,pending,closed,count};
    }
    if (streaming && i===last && line.trim() && [':::flow',':::cycle',':::map',':::svg',':::html'].some(prefix=>prefix.startsWith(line.trim().toLowerCase()))) {
      return {items:[],pending:true,next:i+1};
    }
    // 兼容旧回复中逐行引用的箭头序列，以及同一行的连续箭头。普通 Markdown 引用仍按原样排版。
    if (!line.trim() || /[\x60]/.test(line)) return;
    const first=plain(line);
    if (!first || chain.test(first)) return;
    let next=i+1;
    const labels=first.split(/[→⇒↓]|->|=>/).map(text=>text.trim());
    if (labels.length<3) {
      if (labels.length>1 || first.length>48) return;
      while (next<lines.length) {
        let arrow=next;
        while (arrow<lines.length && blank.test(lines[arrow])) arrow++;
        if (!chain.test(plain(lines[arrow] || ''))) break;
        let after=arrow+1;
        while (after<lines.length && blank.test(lines[after])) after++;
        if (after>=lines.length || !lines[after].trim() || directive.test(lines[after])) break;
        const label=plain(lines[after]);
        if (!label || chain.test(label)) break;
        labels.push(label);
        next=after+1;
      }
    }
    if (labels.length<3 || labels.length>12 || labels.some(t=>!t || t.length>48)) return;
    const lead=lines.slice(Math.max(i-3,0),i).join(' ');
    const loop=/循环|反复|回到原点|回到起点|周而复始/.test(lead+' '+labels.at(-1)) || labels[0]===labels.at(-1);
    if (loop && labels.length>3 && (labels.at(-1)===labels[0] || /^(?:又)?回到(?:原点|起点)/.test(labels.at(-1)))) labels.pop();
    return {kind:loop?'cycle':'flow',title:loop?'互动中的循环':'事情的经过',items:labels.map(label=>({label})),next};
  }

  function paths(side,count,colors) {
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    svg.setAttribute('class','map-'+side);
    svg.setAttribute('viewBox','0 0 100 100');
    svg.setAttribute('aria-hidden','true');
    svg.setAttribute('preserveAspectRatio','none');
    function draw(d,color) {
      const path=document.createElementNS(ns,'path');
      path.setAttribute('d',d);
      path.setAttribute('fill','none');
      path.setAttribute('vector-effect','non-scaling-stroke');
      path.setAttribute('stroke',color);
      svg.append(path);
    }
    const gap=50/count;
    if (side==='fork') {
      colors.forEach((color,i)=>{
        const y=gap*(2*i+1);
        draw('M0 50 C50 50 38 '+y+' 100 '+y,color);
      });
    } else {
      draw('M0 '+(100-gap)+' H45 Q75 '+(100-gap)+' 75 '+(97-gap)+' V'+(gap+3)+' Q75 '+gap+' 45 '+gap+' H0','#41887e');
    }
    return svg;
  }
  function chart(data,large=false) {
    const {items,title,kind}=data;
    const figure=element('figure','chat-map map-kind-'+kind);
    figure.setAttribute('aria-label',title || kinds[kind]);
    const tools=element('div','map-tools');
    const label=element('span','map-type','思维导图');
    label.prepend(RecordThread.icon('report-pattern'));
    const zoom=element('button','map-zoom',large?'关闭':'放大');
    zoom.type='button';
    zoom.prepend(RecordThread.icon(large?'ico-close':'ico-fullscreen'));
    zoom.onclick=()=>{
      const dialog=document.getElementById('chatMapDialog');
      if (large) {dialog.close();return;}
      dialog.replaceChildren(chart(data,true));
      dialog.onclose=()=>dialog.replaceChildren();
      dialog.showModal();
    };
    tools.append(label,element('strong','map-compact-title',title || kinds[kind]),zoom);
    const stage=element('div','map-stage');
    const root=element('div','map-root',title || kinds[kind]);
    const branch=element('div','map-branches');
    const detail=element('figcaption','map-detail');
    detail.hidden=true;
    const colors=items.map((_,i)=>palette[Math.round(i*(palette.length-1)/(items.length-1))]);
    stage.append(root,paths('fork',items.length,colors),branch);
    if (kind==='cycle') stage.append(paths('loop',items.length,colors));
    items.forEach((item,i)=>{
      const slot=element('div','map-slot');
      slot.style.setProperty('--node-color',colors[i]);
      const node=element(item.detail?'button':'div','map-node');
      const text=element('span','map-label',item.label);
      node.append(element('span','map-index',String(i+1)),text);
      if (item.detail) {
        node.type='button';
        node.dataset.tip=item.detail;
        node.setAttribute('aria-expanded','false');
        node.append(RecordThread.icon('ico-bubble'));
        node.onclick=()=>{
          const open=node.getAttribute('aria-expanded')!=='true';
          branch.querySelectorAll('button').forEach(el=>el.setAttribute('aria-expanded',String(open && el===node)));
          detail.replaceChildren();
          detail.hidden=!open;
          if (open) {
            detail.append(element('b','',item.label),element('span','',item.detail));
            detail.style.setProperty('--node-color',colors[i]);
            detail.scrollIntoView({block:'nearest'});
          }
        };
      }
      slot.append(node);
      branch.append(slot);
    });
    figure.append(tools,stage,detail);
    return figure;
  }
  // 同一条回答继续补字时复用已经画好的图，保留用户展开的说明。
  const figures=new WeakMap();
  function render(node,lines,i,streaming,message=node,budget={}) {
    const data=parse(lines,i,streaming) || (!budget.used && budget.policy?.requested &&
      !budget.explicit && explanation(lines,i,streaming,budget.policy));
    if (!data) return i;
    const {items,pending}=data;
    const insert=data.kind==='svg' || data.kind==='html';
    // 即使模型忽略纯文字要求，也只展示可读内容。已有统计图的气泡不再叠加图卡。
    // 仅明确同时要求 SVG 和 HTML 时放开第二个位置，且每种只画一次。
    const other=insert && budget.policy?.paired && budget.firstInsert && budget.firstInsert!==data.kind;
    const allowed=(!budget.used || other) && !budget.policy?.textOnly && (!insert || budget.policy?.allow!==false);

    // 仅有开始标记、单行或未写完的节点时保留思考尾标，不预告可能落空的图。
    // 预览和最终渲染使用同一组判断；过长的尾项退回正文，不撤掉已经成立的图。
    const invalid=items.findIndex(x=>!x.label || x.label.length>48 || x.detail?.length>240);
    const count=Math.min(invalid<0?items.length:invalid,insert?6:12);
    const longRoute=data.kind==='svg' && (count>4 || items.slice(0,count).some(x=>x.label.length>16 || x.detail.length>60));
    if (longRoute) data.kind='html';
    const drawable=allowed && (!budget.used || data.kind!==budget.firstInsert) && count>=2 && (data.title || '').length<=48;
    if (pending) {
      if (drawable && data.count>=2) node.appendChild(ChatInserts.placeholder(data.kind,message,i));
      return data.next;
    }
    if (insert && data.closed===false && message.status!=='completed') {
      node.appendChild(element('small','insert-missed','这部分没有生成完整。'));
      return data.next;
    }
    const extra=drawable ? items.splice(count) : [];
    if (insert) {
      data.title ||= budget.policy?.title || (data.kind==='svg'?'事件经过':'要点对照');
      if (data.kind==='html') items.forEach((item,index)=>{
        if (!item.detail) {item.detail=item.label;item.label=String(index+1).padStart(2,'0');}
        item.icon=budget.policy?.icons===false?'':item.icon || ChatInserts.iconFor(item.label);
      });
    }
    const title=data.title;
    if (drawable) {
      if (!figures.has(message)) figures.set(message,new Map());
      const cache=figures.get(message);
      const key=JSON.stringify([data.kind,title,items]);
      budget.firstInsert=!budget.used && insert ? data.kind : null;
      budget.used=true;
      if (cache.get(i)?.key!==key) cache.set(i,{key,figure:insert?ChatInserts.create(data):chart(data)});
      node.appendChild(cache.get(i).figure);
    } else {
      if (title) node.appendChild(element('p','',title));
    }
    for (const item of drawable?extra:items) node.appendChild(element('p','',[item.label,item.detail].filter(Boolean).join(' · ')));
    return data.next;
  }
  return {render,parse};
})();
if (typeof module!=='undefined') module.exports=ChatMap;
