'use strict';

// 所有页面在首次绘制前读取同一份本机配色。只接受六位十六进制颜色。
(()=>{
  const key='xuanwo.theme.v1';
  const presets=[
    ['碧潭','#137866'],['远山蓝','#3065af'],['藤紫','#7252ad'],
    ['蔷薇','#ac4664'],['琥珀','#a5541b'],['石墨','#485668'],
  ];
  const defaultColor=presets[0][1];
  const valid=value=>typeof value==='string' && /^#[a-f0-9]{6}$/i.test(value);
  const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const hex=values=>'#'+values.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
  function contrastColor(raw) {
    const base=rgb(raw);
    for (let k=100;k>=0;k--) {
      const scaled=base.map(n=>Math.round(n*k/100));
      const [r,g,b]=scaled.map(n=>n<=10?n/3294.6:((n/255+.055)/1.055)**2.4);
      if (.2126*r+.7152*g+.0722*b<=.1833) return hex(scaled);
    }
  }
  function hue(raw) {
    const [r,g,b]=rgb(raw),high=Math.max(r,g,b),delta=high-Math.min(r,g,b);
    if (!delta) return 0;
    return (Math.round(60*(high===r?(g-b)/delta:high===g?(b-r)/delta+2:(r-g)/delta+4))+360)%360;
  }
  function fromHue(angle) {
    const value=n=>{
      const k=(n+angle/30)%12;
      return 255*(.39-.24*Math.max(-1,Math.min(k-3,9-k,1)));
    };
    return hex([value(0),value(8),value(4)]);
  }
  let current;
  function apply(raw) {
    current=valid(raw)?raw.toLowerCase():defaultColor;
    const root=document.documentElement;
    root.style.setProperty('--theme-color',contrastColor(current));
    root.style.setProperty('--theme-hue',hue(current)+'deg');
    root.toggleAttribute('data-tinted',current!==defaultColor);
    window.dispatchEvent(new Event('xuanwo-theme'));
  }
  function select(color) {
    if (!valid(color)) return false;
    try { localStorage.setItem(key,color.toLowerCase()); } catch { return false; }
    apply(color);
    return true;
  }
  let saved;
  try { saved=localStorage.getItem(key); } catch {}
  apply(saved);
  window.addEventListener('storage',event=>{if (event.key===key || !event.key) apply(event.newValue);});
  window.XuanwoTheme={presets,select,hue,fromHue,contrastColor,valid,get current(){return current;}};
})();