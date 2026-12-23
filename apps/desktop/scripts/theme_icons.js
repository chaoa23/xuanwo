'use strict';

const fs=require('node:fs');
const path=require('node:path');
const DEFAULT='#137866';
const APP_ID='Xuanwo.Public.Desktop';
const clamp=x=>Math.max(0,Math.min(1,x));

// 只处理原标志渐变的色层。用绿红通道差估算半透明白色漩涡的覆盖率，
// 保留白色笔触、原有明暗和边缘透明度。中性色不额外加饱和。
function colorize(pixels,color) {
  if (color===DEFAULT) return pixels;
  const channels=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
  const high=Math.max(...channels),low=Math.min(...channels);
  const strength=high ? (high-low)/high : 0;
  const base=Math.max(68,Math.min(188,high));
  const dark=channels.map(c=>base*(1-strength+(c-low)/(high||1)));
  const bright=dark.map(c=>Math.min(248,c*.74+87));
  for(let i=0;i<pixels.length;i+=4) {
    const r=pixels[i],g=pixels[i+1];
    if(!pixels[i+3] || g-r<8) continue;
    const tint=clamp((g-r-8)/129);
    const t=clamp((g-186)/48);
    for(let j=0;j<3;j++) {
      const tone=dark[j]+(bright[j]-dark[j])*t;
      pixels[i+j]=Math.round(tint*tone+(1-tint)*pixels[i+j]);
    }
  }
  return pixels;
}

// 多分辨率的 PNG 帧。从源图生成小尺寸，避免 Explorer 在高 DPI 下放大 16px 图标。
async function makeIcon(sharp,png) {
  const sizes=[16,20,24,32,40,48,64,96,128,256];
  const pages=await Promise.all(sizes.map(n=>sharp(png).resize(n,n).png().toBuffer()));
  const header=Buffer.alloc(6+pages.length*16);
  header.writeUInt16LE(1,2);
  header.writeUInt16LE(pages.length,4);
  let offset=header.length;
  pages.forEach((page,index)=>{
    const start=6+16*index;
    header[start]=header[start+1]=sizes[index]%256;
    header.writeUInt16LE(1,start+4);
    header.writeUInt16LE(32,start+6);
    header.writeUInt32LE(page.length,start+8);
    header.writeUInt32LE(offset,start+12);
    offset+=page.length;
  });
  return Buffer.concat([header,...pages]);
}

async function render(sharp,source,color) {
  const {data,info}=await sharp(source).resize(256,256).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  return sharp(colorize(data,color),{raw:{width:info.width,height:info.height,channels:info.channels}}).png().toBuffer();
}

function createThemeIcons({app,BrowserWindow,nativeImage,shell,getCoreRoot,source,root,exe=process.execPath,platform=process.platform}) {
  let sequence=0, active;
  const windows=platform==='win32' && app.isPackaged;
  const same=(a,b)=>typeof a==='string' && path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
  function shortcut(file,icon,folder,desktop,explicit) {
    const exists=fs.existsSync(file);
    if(!exists && !explicit) return;
    let mode='create';
    if(exists) {
      const stat=fs.lstatSync(file);
      if(stat.isSymbolicLink() || !stat.isFile() || stat.nlink!==1) return 'conflict';
      const old=shell.readShortcutLink(file);
      if(!same(old.target,exe) || old.args || (old.appUserModelId && old.appUserModelId!==APP_ID)) return 'conflict';
      if(!explicit && (old.appUserModelId!==APP_ID ||
        (desktop && (!old.icon || !same(path.dirname(old.icon),folder))))) return;
      if(same(old.icon,icon) && old.appUserModelId===APP_ID) return 'synced';
      mode='update';
    }
    const fields=exists?{}:{target:exe,cwd:path.dirname(exe),description:'漩涡'};
    Object.assign(fields,{icon,iconIndex:0,appUserModelId:APP_ID});
    return shell.writeShortcutLink(file,mode,fields)?'synced':'failed';
  }

  async function apply(value,desktop=false) {
    if(typeof value!=='string' || !/^#[0-9a-f]{6}$/i.test(value)) return {ok:false};
    const token=++sequence;
    const color=value.toLowerCase();
    let sharp;
    try {
      sharp=require(path.join(getCoreRoot(),'node_modules','sharp'));
      if(active?.color!==color) {
        const png=await render(sharp,source,color);
        if(token!==sequence) return {ok:false,stale:true};
        const image=nativeImage.createFromBuffer(png);
        if(image.isEmpty()) throw new Error();
        active={color,png,image};
        for(const window of BrowserWindow.getAllWindows()) {
          try { if(!window.isDestroyed()) window.setIcon(image); } catch {}
        }
      }
    } catch {return {ok:false};}
    const result={ok:true,url:active.image.toDataURL()};
    if(!windows) return {...result,desktop:'unsupported'};
    try {
      const dir=path.join(app.getPath('userData'),'theme-icons');
      const file=path.join(dir,'v1-'+color.slice(1)+'.ico');
      fs.mkdirSync(dir,{recursive:true});
      if(fs.lstatSync(dir).isSymbolicLink()) throw new Error();
      if(!fs.existsSync(file)) {
        const ico=await makeIcon(sharp,active.png);
        if(token!==sequence) return {ok:false,stale:true};
        fs.writeFileSync(file,ico,{flag:'wx'});
      }
      const stat=fs.lstatSync(file);
      if(stat.isSymbolicLink() || !stat.isFile()) throw new Error();
      const start=path.join(root,'Microsoft','Windows','Start Menu','Programs','漩涡情感分析.lnk');
      try {shortcut(start,file,dir,false,false);} catch {}
      result.desktop=shortcut(path.join(app.getPath('desktop'),'漩涡情感分析.lnk'),file,dir,true,desktop===true);
    } catch {result.desktop='failed';}
    return result;
  }
  return {apply,image:()=>active?.image};
}
module.exports={createThemeIcons,render,makeIcon};
