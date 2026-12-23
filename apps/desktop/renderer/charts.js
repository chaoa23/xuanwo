'use strict';

// 同一份数据供报告、聊聊和放大窗口使用。渲染只接受有限的数列和纯文本。
const SessionCharts=(()=>{
  const palette=['#DB6487','#4D92D7','#E9A33F','#9680D7','#329F91','#617B98','#BE8659','#A6AC6B'];
  const ink='#1B403D', muted='#5B7474', rule='#DFE9E7';
  const limits={
    line:[2,24,6],stacked:[1,24,6],donut:[1,8,1],radar:[3,8,4],
    bubble:[],heatmap:[1,24,12],funnel:[2,8,1],rings:[1,6,1],
  };
  const valid=n=>Number.isFinite(n) && Math.abs(n)<=1e12 && (!n || Math.abs(n)>=1e-6);
  const clean=(s,n=32)=>typeof s==='string' || valid(s) ?
    String(s).slice(0,n*2).replace(/[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g,' ').trim().slice(0,n) : '';
  function normalize(raw) {
    if (!raw || typeof raw!=='object' || typeof raw.type!=='string' || !Object.hasOwn(limits,raw.type)) return null;
    const type=raw.type,title=clean(raw.title,60);
    if (!title) return null;
    const out={type,title,subtitle:clean(raw.subtitle,100),unit:clean(raw.unit,12),
      xLabel:clean(raw.xLabel),yLabel:clean(raw.yLabel)};
    if (type==='bubble') {
      if (!Array.isArray(raw.points) || !raw.points.length || raw.points.length>60) return null;
      out.points=[];
      for (const p of raw.points) {
        if (!p || !valid(p.x) || !valid(p.y) || !valid(p.size) || p.size<0) return null;
        out.points.push({name:clean(p.name),x:p.x,y:p.y,size:p.size});
      }
      return out;
    }
    const [min,max,groups]=limits[type];
    if (!Array.isArray(raw.labels) || raw.labels.length<min || raw.labels.length>max ||
        !Array.isArray(raw.series) || !raw.series.length || raw.series.length>groups) return null;
    out.labels=Array.from(raw.labels,l=>clean(l));
    if (out.labels.some(l=>!l)) return null;
    out.series=[];
    let highest=-Infinity;
    for (const item of raw.series) {
      if (!Array.isArray(item?.values) || item.values.length!==out.labels.length) return null;
      const row={name:clean(item.name),values:[]};
      for (const value of item.values) {
        if (type==='heatmap' && value===null) { row.values.push(null); continue; }
        if (!valid(value) || (type!=='line' && value<0) || (type==='rings' && value>100)) return null;
        if (type==='funnel' && value>row.values.at(-1)) return null;
        highest=Math.max(highest,value);
        row.values.push(value);
      }
      if (type==='heatmap' && Array.isArray(item.cellLabels) && item.cellLabels.length===out.labels.length)
        row.cellLabels=item.cellLabels.map(t=>clean(t));
      if (!row.name && (groups>1 && raw.series.length>1 || type==='heatmap')) return null;
      out.series.push(row);
    }
    if (highest===-Infinity || (['donut','funnel','radar'].includes(type) && !highest)) return null;
    // 同一张雷达图的所有轴和双方共用实际峰值。旧版保存的固定上限不参与缩放。
    if (type==='radar') out.max=highest;
    else if (valid(raw.max) && raw.max>0 && raw.max>=highest) out.max=raw.max;
    if (type==='rings' && Array.isArray(raw.ratios) && raw.ratios.length===out.labels.length)
      out.ratios=raw.ratios.map(v=>clean(v,20));
    return out;
  }

  function html(tag,css,value) {
    const node=document.createElement(tag);
    if (css) node.className=css;
    if (value!==undefined) node.textContent=value;
    return node;
  }
  function svg(parent,tag,attrs={},value) {
    const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,v] of Object.entries(attrs)) node.setAttribute(key,v);
    if (value!==undefined) node.textContent=value;
    parent?.append(node);
    return node;
  }
  function text(parent,x,y,value,anchor='middle',size=12,fill=muted,weight=400) {
    return svg(parent,'text',{x,y,'text-anchor':anchor,'dominant-baseline':'central',
      'font-size':size,'font-weight':weight,fill},value);
  }
  const line=(parent,x1,y1,x2,y2,color=rule)=>svg(parent,'line',{x1,y1,x2,y2,stroke:color});
  const rect=(parent,x,y,width,height,fill,rx=0)=>svg(parent,'rect',{x,y,width,height,fill,rx});
  const circle=(parent,cx,cy,r,fill,stroke='none',sw=0)=>svg(parent,'circle',{cx,cy,r,fill,stroke,'stroke-width':sw});
  const sum=items=>items.reduce((n,v)=>n+v,0);
  const fmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3});
  const number=n=>Math.abs(n)<0.001 && n!==0 ? +n.toPrecision(3)+'' : fmt.format(n);
  const radarNumber=n=>n.toLocaleString('zh-CN',{maximumSignificantDigits:12});
  const compact=n=>Math.abs(n)>=1e8 ? number(+(n/1e8).toFixed(1))+'亿' :
    Math.abs(n)>=10000 ? number(+(n/10000).toFixed(1))+'万' : number(n);
  const shorten=(s,len)=>s.length<=len?s:s.slice(0,Math.max(1,len-1))+'…';
  // 数字与半角标点明显窄于汉字，按可见宽度保留日期、分数、单位。
  const lengthEm=s=>Array.from(s).reduce((v,ch)=>v+(ch===' ' ? .29:ch.charCodeAt(0)<128 ? .58:1),0);
  function fit(s,em) {
    if (lengthEm(s)<=em) return s;
    let result='';
    for (const ch of s) {
      if (lengthEm(result+ch)>em-1) break;
      result+=ch;
    }
    return result+'…';
  }
  const polar=(cx,cy,r,angle)=>[cx+Math.sin(angle)*r,cy-Math.cos(angle)*r];
  const tau=Math.PI*2;
  function arc(parent,cx,cy,r,color,sw,start,amount,rounded=false) {
    if (!(amount>0)) return;
    const c=circle(parent,cx,cy,r,'none',color,sw);
    c.setAttribute('transform','rotate('+(start*360-90)+' '+cx+' '+cy+')');
    c.setAttribute('stroke-dasharray',r*tau*amount+' '+r*tau);
    if (rounded && amount<1) c.setAttribute('stroke-linecap','round');
  }
  function scale(values,unit) {
    const a=Math.min(0,...values),b=Math.max(0,...values);
    const span=b-a||1,base=10**Math.floor(Math.log10(span/4));
    const tick=base*[1,1.5,2,2.5,3,4,5,6,8,10].find(v=>v*base>=span/4);
    const step=/^(条|天|人|个|次|份|张|轮|日|组|周|月|段|笔|件|封|场|数)$/.test(unit) &&
      values.every(Number.isInteger)?Math.ceil(tick):tick;
    const lo=Math.floor(a/step),hi=Math.ceil((b||(!a?1:0))/step);
    const marks=Array.from({length:hi-lo+1},(_,i)=>+((lo+i)*step).toPrecision(10));
    return {marks,ratio:n=>(n/step-lo)/(hi-lo)};
  }
  function ticks(g,raw,w,step,x,base,size) {
    const labels=raw.map(t=>t.replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,(_,year,m,d)=>year.slice(2)+'/'+m+'/'+d));
    const labelWidth=Math.min(6,Math.max(...labels.map(lengthEm)))*size+6;
    const interval=Math.max(1,Math.ceil(labelWidth/step));
    let lastRight=-Infinity;
    labels.forEach((name,i)=>{
      if (i%interval && i!==labels.length-1) return;
      const v=fit(name,6),half=lengthEm(v)*size/2;
      const cx=Math.max(half,Math.min(w-half,x(i)));
      if (lastRight+half+5>cx) return;
      text(g,cx,base,v,'middle',size);
      lastRight=cx+half;
    });
  }
  function axes({s,g,w,big,font,hit}) {
    const scatter=s.type==='bubble',stack=s.type==='stacked';
    const totals=stack?s.labels.map((_,i)=>sum(s.series.map(r=>r.values[i]))):[];
    const ys=scatter?s.points.map(p=>p.y):stack?totals:s.series.flatMap(r=>r.values);
    const scaleY=scale(s.max?[...ys,s.max]:ys,s.unit);
    const size=big?14:font;
    const axisText=scaleY.marks.map(compact);
    const margin=scatter?Math.min(23,w/18):0;
    const left=Math.min(w*.3,Math.max(20,...axisText.map(t=>t.length*size*.56))+8)+margin;
    const right=w-(scatter?12+margin:stack?4:Math.min(32,w*.075));
    const top=(s.yLabel?size+12:0)+(stack?22:12)+margin;
    const h=big?320:Math.max(142,Math.min(w*.41,220));
    const bottom=top+h,span=right-left;
    const y=v=>bottom-scaleY.ratio(v)*h;
    if (s.yLabel) text(g,3,size/2+2,shorten(s.yLabel,Math.floor(w/size)),'start',size);
    scaleY.marks.forEach((v,i)=>{
      line(g,left-margin,y(v),right+margin,y(v),v===0?'#C4D5D2':rule);
      text(g,left-margin-8,y(v),axisText[i],'end',size);
    });
    const base=bottom+margin+size+5;
    if (s.xLabel) text(g,w-3,base+size+9,shorten(s.xLabel,Math.floor(w/size)),'end',size);
    if (scatter) {
      const sx=scale(s.points.map(p=>p.x),s.unit);
      const x=v=>left+span*sx.ratio(v);
      let last=-Infinity;
      for (const tick of sx.marks) {
        const val=compact(tick),half=val.length*size*.3;
        const cx=Math.min(w-half,x(tick));
        if (last+half+6<=cx) { text(g,cx,base,val,'middle',size); last=cx+half; }
      }
      const max=Math.max(...s.points.map(p=>p.size)) || 1;
      for (const p of [...s.points].sort((a,b)=>b.size-a.size)) {
        const cx=x(p.x),cy=y(p.y),r=Math.max(4,Math.sqrt(p.size/max)*Math.min(23,w/18));
        const dot=svg(g,'g');
        circle(dot,cx,cy,Math.max(r,9),'transparent');
        circle(dot,cx,cy,r,'#DB648751',palette[0],1.65);
        hit(dot,p.name||s.title,[(s.xLabel||'X')+' '+number(p.x)+s.unit,(s.yLabel||'Y')+' '+number(p.y)+s.unit,
          '气泡大小 '+number(p.size)+s.unit],cx,cy);
      }
    } else {
      const count=s.labels.length,step=span/(count-(stack?0:1));
      const x=i=>left+step*(i+(stack ? .5 : 0));
      ticks(g,s.labels,w,step,x,base,size);
      if (!stack) {
        s.series.forEach((row,j)=>{
          const coords=row.values.map((v,i)=>[x(i),y(v)]);
          svg(g,'polyline',{points:coords.join(' '),fill:'none',stroke:palette[j],
            'stroke-linejoin':'round','stroke-linecap':'round','stroke-width':big?3:2.35});
          coords.forEach(([cx,cy])=>circle(g,cx,cy,step<16?2.25:big?4.6:3.4,'#fff',palette[j],2));
        });
      }
      const bw=Math.min(70,step*.59);
      let lastSum=-Infinity;
      s.labels.forEach((label,i)=>{
        const cx=x(i),mark=svg(g,'g');
        const values=s.series.map(r=>r.values[i]);
        const info=s.series.map((r,j)=>(r.name?r.name+' ':'')+number(values[j])+s.unit);
        if (stack) {
          let running=0;
          values.forEach((v,j)=>{
            if (v>0) rect(mark,cx-bw/2,y(running+v),bw,y(running)-y(running+v),palette[j]);
            running+=v;
          });
          const val=compact(running),half=val.length*size*.3;
          if (cx>lastSum+half+4 && cx+half<w) {
            text(mark,cx,y(running)-size*.7-3,val,'middle',size,ink,600);
            lastSum=cx+half;
          }
          if (s.series.length>1) info.push('合计 '+number(running)+s.unit);
        }
        const guide=line(mark,cx,top,cx,bottom,'#698E87');
        guide.setAttribute('class','sc-guide');
        guide.setAttribute('stroke-dasharray','3 4');
        const a=Math.max(left,cx-step/2);
        rect(mark,a,top-6,Math.min(right,cx+step/2)-a,h+12,'transparent');
        hit(mark,label,info,cx,y(stack?totals[i]:Math.max(...values)));
      });
    }
    return base+size+(s.xLabel?size+10:0);
  }


  function donut({s,g,w,big,font,hit}) {
    const values=s.series[0].values,total=sum(values),n=values.length;
    const stacked=w<325,step=big?38:28,size=big?15:font+1;
    const diameter=stacked?146:Math.min(big?270:192,w*.43);
    const h=stacked?diameter+20+n*step:Math.max(n*step,diameter)+12;
    const cx=stacked?w/2:w*.247,cy=stacked?diameter/2+6:h/2;
    const sw=diameter*.145,r=(diameter-sw)/2;
    const labelX=stacked?6:w*.52,startY=stacked?diameter+16:(h-n*step)/2;
    const cap=Math.max(3,Math.floor((w-labelX-size*5.5-25)/size));
    let a=0;
    values.forEach((v,i)=>{
      const group=svg(g,'g');
      const fraction=v/total,gap=Math.min(.004,fraction*.15);
      arc(group,cx,cy,r,palette[i],sw,a+gap/2,fraction===1?1:fraction-gap);
      a+=fraction;
      const y=startY+step*(i+.5);
      rect(group,labelX-5,y-step/2,w-labelX+5,step,'transparent',5);
      rect(group,labelX,y-5,10,10,palette[i],3);
      text(group,labelX+18,y,shorten(s.labels[i],cap),'start',size,ink);
      const pct=number(+(fraction*100).toFixed(1))+'%';
      text(group,w-4,y,pct,'end',size,ink,600);
      hit(group,s.labels[i],[number(v)+s.unit+' · '+pct],labelX+12,y);
    });
    const value=compact(total);
    text(g,cx,cy-7,value,'middle',Math.min(big?34:24,diameter*.99/value.length),ink,650);
    text(g,cx,cy+15,s.unit?'合计 · '+shorten(s.unit,4):'合计','middle',font);
    return h;
  }
  function radar({s,g,w,big,font,hit}) {
    const n=s.labels.length,size=big?15:font;
    const max=s.max;
    const r=Math.min(big?200:128,w*(w<400 ? .28 : .305));
    const cx=w/2,cy=r+size+14;
    const point=(i,k)=>polar(cx,cy,r*k,i*tau/n);
    const grid=Array.from({length:n},(_,i)=>point(i,1));
    for (let k=5;k>=1;k--) {
      svg(g,'polygon',{points:s.labels.map((_,i)=>point(i,k/5)).join(' '),stroke:rule,fill:k%2?'#F6FAF9':'#FFFFFF'});
    }
    grid.forEach(([x,y])=>line(g,cx,cy,x,y));
    s.series.forEach((row,j)=>{
      const dots=row.values.map((v,i)=>point(i,v/max));
      svg(g,'polygon',{points:dots.join(' '),fill:palette[j],'fill-opacity':.15,stroke:palette[j],'stroke-width':2});
      dots.forEach(([x,y])=>circle(g,x,y,big?4:3,'white',palette[j],2));
    });
    grid.forEach(([x,y],i)=>{
      const [a,b]=point(i,1+11/r),vertical=Math.abs(x-cx)<2;
      const anchor=vertical?'middle':x<cx?'end':'start';
      const maxChars=Math.floor((vertical?w*.6:Math.min(a,w-a))/size);
      const group=svg(g,'g');
      const prev=polar(cx,cy,r+10,(i-.5)*tau/n),next=polar(cx,cy,r+10,(i+.5)*tau/n);
      svg(group,'polygon',{points:[[cx,cy],prev,[a,b],next].join(' '),fill:'transparent'});
      text(group,a,b+(vertical?(y<cy?-4:4):0),fit(s.labels[i],Math.max(2,maxChars)),anchor,size,ink,500);
      hit(group,s.labels[i],s.series.map(row=>[row.name,radarNumber(row.values[i])+s.unit].filter(Boolean).join(' ')),x,y);
    });
    return cy+r+size+14;
  }
  function heatmap({s,g,w,big,font,hit}) {
    const cols=s.labels.length,rows=s.series.length;
    const high=Math.max(1,...s.series.flatMap(r=>r.values));
    const left=Math.min(w*.21,Math.max(...s.series.map(r=>lengthEm(r.name)))*font+10);
    const step=(w-left)/cols,gap=Math.min(5,step*.12);
    const rowH=Math.min(big?49:37,Math.max(font+6,step*.64)),top=font+10;
    const timed=s.unit==='分钟';
    const label=v=>{
      if (!timed) return number(v)+s.unit;
      if (v<1) return v===0?'不到1秒':Math.max(1,Math.round(v*60))+'秒';
      const seconds=Math.round(v*60);
      const mins=Math.round(v);
      if (mins>=60) return Math.floor(mins/60)+'小时'+(mins%60?mins%60+'分':'');
      return Math.floor(seconds/60)+'分'+(seconds%60?seconds%60+'秒':'钟');
    };
    const levels=['#EEF2F1','#FADEE6','#F3B9CA','#E888A5','#D5537E','#AC365F'];
    ticks(g,s.labels,w,step,i=>left+(i+.5)*step,font*.55,font);
    s.series.forEach((row,j)=>{
      const y=top+(j+.5)*rowH;
      text(g,left-9,y,fit(row.name,(left-5)/font),'end',font);
      row.values.forEach((v,i)=>{
        if (v===null) return;
        const x=left+(i+.5)*step;
        const cell=rect(g,x-(step-gap)/2,y-(rowH-gap)/2,step-gap,rowH-gap,
          levels[Math.ceil(v/high*5)],Math.min(5,step*.16));
        const item=row.cellLabels?.[i] || row.name;
        let caption=timed?label(v).replace('分钟','分'):number(v);
        if (timed && lengthEm(caption)*(font-1)+7>step-gap)
          caption=v>=60?'≈'+Math.round(v/60)+'时':v>=1?'≈'+Math.round(v)+'分':caption;
        if ((big || cols<=12) && rowH-gap>=font+4 && lengthEm(caption)*(font-1)+7<=step-gap) {
          text(g,x,y,caption,'middle',font-1,v/high>.8?'#fff':'#47182c',550).setAttribute('pointer-events','none');
        }
        hit(cell,item+' · '+s.labels[i],[label(v)],x,y);
      });
    });
    const y=top+rows*rowH+14;
    const width=levels.length*16;
    text(g,w-width-12,y,'0','end',font);
    levels.forEach((color,i)=>rect(g,w-width-3+i*16,y-5,12,10,color,2));
    const max=Math.max(...s.series.flatMap(r=>r.values));
    text(g,2,y,fit(timed?'最长 '+label(max):'最多 '+compact(max)+s.unit,(w-width-35)/font),'start',font);
    return y+font;
  }
  function funnel({s,g,w,big,font,hit}) {
    const values=s.series[0].values,high=values[0];
    const size=big?15:font+1;
    const margin=Math.min(w*.31,size*Math.max(...s.labels.map(lengthEm))+12);
    const suffix=shorten(s.unit,3);
    const right=Math.min(w*.31,size*(compact(high).length*.65+suffix.length+1.9));
    const span=w-margin-right,cx=margin+span/2,step=big?54:37;
    values.forEach((v,i)=>{
      const y=step*i+3,h=step-3;
      const half=v/high*span*.5,base=(values[i+1]??v)/high*span*.5;
      const group=svg(g,'g');
      rect(group,0,y,w,h,'transparent');
      svg(group,'polygon',{points:[[cx-half,y],[cx+half,y],[cx+base,y+h],[cx-base,y+h]].join(' '),
        fill:'hsl(341 61% '+(69-31*i/(values.length-1))+'%)'});
      text(group,margin-10,y+h/2,fit(s.labels[i],(margin-10)/size),'end',size,ink);
      text(group,w-right+10,y+h/2,fit(compact(v)+suffix,(right-8)/size),'start',size,ink,600);
      hit(group,s.labels[i],[number(v)+s.unit,'占首项 '+number(+(v/high*100).toFixed(1))+'%'],cx,y+h/2);
    });
    return values.length*step+3;
  }
  function rings({s,g,w,big,font,hit}) {
    const count=s.labels.length,cols=Math.min(count,count===4 && w<500?2:count<=3?3:w>=680?count:3);
    const step=w/cols,diameter=Math.min(step*.8,big?190:135);
    const sw=diameter*.106,r=(diameter-sw)/2;
    const height=diameter+(s.ratios?63:40),size=big?15:font+1;
    s.series[0].values.forEach((v,i)=>{
      const x=step*(i%cols+.5),y=height*Math.floor(i/cols)+diameter*.5+9;
      const group=svg(g,'g');
      circle(group,x,y,r,'transparent','#EAF0EF',sw);
      arc(group,x,y,r,palette[i],sw,0,v*.01,true);
      const pct=number(+v.toFixed(1))+'%';
      text(group,x,y,pct,'middle',Math.min(diameter*.228,diameter*1.04/pct.length),ink,650);
      const labelY=y+diameter*.5+size+5;
      text(group,x,labelY,fit(s.labels[i],(step-4)/size),'middle',size,ink,550);
      if (s.ratios) text(group,x,labelY+size+5,fit(s.ratios[i],(step-4)/font),'middle',font);
      hit(group,s.labels[i],[number(v)+'%',s.ratios?.[i]].filter(Boolean),x,y);
    });
    return Math.ceil(count/cols)*height;
  }


  const draw={line:axes,stacked:axes,bubble:axes,donut,radar,heatmap,funnel,rings};
  function stage(spec,big) {
    const box=html('div','sc-stage');
    const tip=html('div','sc-tip');
    tip.hidden=true;
    let priorWidth=0;
    function paint(width) {
      if (width===priorWidth || width<=0) return;
      priorWidth=width;
      const w=Math.max(242,width),font=big?14:w>=510?13:11.5;
      const g=svg(null,'svg',{role:'group','aria-label':spec.title,'class':'sc-plot',width:'100%'});
      const marks=[];
      let selected,locked;
      function clear() {
        selected?.classList.remove('sc-active');
        selected=null;
        tip.hidden=true;
      }
      function hit(node,name,items,x,y) {
        const index=marks.length;
        marks.push(node);
        node.setAttribute('tabindex',index===0?'0':'-1');
        node.setAttribute('role','button');
        node.setAttribute('aria-label',[name,...items].join('，'));
        node.classList.add('sc-point');
        function show() {
          if (selected===node) return;
          clear();
          selected=node;
          node.classList.add('sc-active');
          tip.replaceChildren(html('div','sc-tip-name',name),...items.map(t=>html('div','',t)));
          tip.hidden=false;
          const ratio=box.clientWidth/w;
          const max=box.clientWidth-tip.offsetWidth;
          tip.style.left=Math.max(0,Math.min(max,x*ratio-tip.offsetWidth*.5))+'px';
          const above=y*ratio-tip.offsetHeight-12;
          tip.style.top=(above>=0?above:Math.min(box.clientHeight-tip.offsetHeight,y*ratio+12))+'px';
        }
        function pin() {
          if (locked===node) {locked=null; clear();}
          else {locked=node; show();}
        }
        node.addEventListener('pointerenter',()=>{if (!locked) show();});
        node.addEventListener('pointerleave',()=>{if (!locked && selected===node) clear();});
        node.addEventListener('click',pin);
        node.addEventListener('focus',()=>{
          marks.forEach(m=>m.setAttribute('tabindex',m===node?'0':'-1'));
          if (node.matches(':focus-visible')) {locked=null;show();}
        });
        node.addEventListener('blur',()=>{locked=null;clear();});
        node.addEventListener('keydown',e=>{
          const offset=spec.type==='heatmap'?spec.labels.length:1;
          const target={ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index-offset,ArrowDown:index+offset,Home:0,End:marks.length-1}[e.key];
          if (Number.isInteger(target)) marks[Math.min(marks.length-1,Math.max(0,target))]?.focus();
          else if (e.key==='Enter' || e.key===' ') pin();
          else if (e.key==='Escape' && !tip.hidden) {locked=null;clear();}
          else return;
          e.preventDefault();
          e.stopPropagation();
        });
      }
      const height=draw[spec.type]({s:spec,g,w,font,big,hit});
      g.setAttribute('viewBox','0 0 '+w+' '+height);
      g.setAttribute('height',height*width/w);
      tip.hidden=true;
      box.replaceChildren(g,tip);
    }
    // 隐藏标签页、窄气泡及窗口缩放都用实际可用宽度重新排轴，不拉伸文字。
    if (typeof ResizeObserver!=='undefined') {
      let frame=0;
      new ResizeObserver(([entry])=>{
        const width=Math.floor(entry.contentRect.width);
        if (frame) cancelAnimationFrame(frame);
        frame=0;
        if (width<=0 || width===priorWidth || !box.isConnected) return;
        frame=requestAnimationFrame(()=>{
          frame=0;
          if (box.isConnected) paint(Math.floor(box.getBoundingClientRect().width));
        });
      }).observe(box);
    }
    paint(big?760:380);
    return box;
  }
  function build(s,dialog) {
    const root=html('div','session-chart sc-'+s.type);
    root.dataset.chartType=s.type;
    root.setAttribute('role','group');
    root.setAttribute('aria-label',s.title);
    const head=html('div','sc-head'),title=html('div','sc-title',s.title);
    const tools=html('button','sc-zoom',dialog?'关闭':'放大');
    tools.type='button';
    tools.setAttribute('aria-label',dialog?'关闭大图':'放大图表');
    const icon=svg(null,'svg',{width:14,height:14,viewBox:'0 0 16 16',fill:'none',stroke:'currentColor','stroke-width':1.65,
      'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'});
    svg(icon,'path',{d:dialog?'M3 3L13 13M3 13L13 3':'M2 6V2H6M10 2H14V6M14 10V14H10M6 14H2V10'});
    tools.prepend(icon);
    tools.addEventListener('click',e=>{
      e.stopPropagation();
      if (dialog) return dialog.close();
      const viewer=html('dialog','sc-dialog');
      viewer.setAttribute('aria-label',s.title);
      viewer.append(build(s,viewer));
      viewer.addEventListener('close',()=>viewer.remove(),{once:true});
      viewer.addEventListener('click',event=>{
        if (event.target!==viewer) return;
        const b=viewer.getBoundingClientRect();
        if (event.clientX<b.left || event.clientX>b.right || event.clientY<b.top || event.clientY>b.bottom) viewer.close();
      });
      document.body.append(viewer);
      viewer.showModal();
    });
    head.append(title,tools);
    root.append(head);
    const legend=html('div','sc-key');
    const unit=(s.type==='heatmap' && s.unit==='分钟') || ['rings','donut','bubble'].includes(s.type) || !s.unit || s.subtitle.includes(s.unit) ? '' : '单位 '+s.unit;
    const note=[s.subtitle,s.type==='radar'?'外圈 '+radarNumber(s.max)+s.unit:unit].filter(Boolean).join(' · ');
    if (note) legend.append(html('span','sc-note',note));
    if (['line','stacked','radar'].includes(s.type)) {
      s.series.forEach((row,i)=>{
        if (!row.name) return;
        const marker=html('span','sc-series',row.name);
        marker.style.setProperty('--series',palette[i]);
        legend.append(marker);
      });
    }
    if (legend.childElementCount) root.append(legend);
    root.append(stage(s,!!dialog));
    return root;
  }
  function create(raw) {
    const s=normalize(raw);
    return s?build(s):null;
  }
  return {normalize,create};
})();
if (typeof module!=='undefined' && module.exports) module.exports=SessionCharts;
