'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const assert=require('node:assert/strict');
const {createThemeIcons,render,makeIcon}=require('./theme_icons');
const source=path.join(__dirname,'../图标.png');
const core=path.resolve(__dirname,'..');
const sharp=require(path.join(core,'node_modules','sharp'));

async function bitmaps() {
  const png=await render(sharp,source,'#7252ad');
  const green=await render(sharp,source,'#137866');
  const pixels=await sharp(png).raw().toBuffer();
  const before=await sharp(green).raw().toBuffer();
  assert.equal(pixels[3],0);
  const idx=(128*256+128)*4;
  assert.ok(pixels[idx+2]>pixels[idx+1] && pixels[idx+2]>pixels[idx]);
  let whites=0;
  for(let i=0;i<pixels.length;i+=4) {
    assert.equal(pixels[i+3],before[i+3]);
    if(Math.min(before[i],before[i+1],before[i+2])>249) {
      assert.equal(pixels.readUInt32LE(i),before.readUInt32LE(i));
      whites++;
    }
  }
  assert.ok(whites>1000);
  const ico=await makeIcon(sharp,png);
  assert.equal(ico.readUInt16LE(2),1);
  assert.equal(ico.readUInt16LE(4),10);
  for(let i=6;i<166;i+=16) {
    const start=ico.readUInt32LE(i+12),size=ico.readUInt32LE(i+8);
    const {width,height,format}=await sharp(ico.subarray(start,start+size)).metadata();
    assert.equal(width,ico[i] || 256);
    assert.equal(height,width);
    assert.equal(format,'png');
  }
}

async function check(root,shell,nativeImage,win) {
  const desktop=path.join(root,'Desktop'),data=path.join(root,'profile');
  fs.mkdirSync(desktop);
  const app={isPackaged:true,getPath:k=>k==='desktop'?desktop:data};
  const BrowserWindow={getAllWindows:()=>[win]};
  const {registerShortcut}=require('./completion_alerts');
  assert.ok(registerShortcut(shell,root,process.execPath));
  const link=path.join(desktop,'漩涡情感分析.lnk');
  const start=path.join(root,'Microsoft','Windows','Start Menu','Programs','漩涡情感分析.lnk');
  const api=createThemeIcons({root,shell,app,nativeImage,BrowserWindow,getCoreRoot:()=>core,source,platform:'win32'});
  assert.equal((await api.apply('bad',true)).ok,false);
  const [stale,applied]=await Promise.all([api.apply('#485668'),api.apply('#7252ad')]);
  assert.ok(stale.stale && applied.ok);
  assert.match(applied.url,/^data:image\/png;base64,/);
  assert.ok(api.image());
  assert.ok(!fs.existsSync(link));
  assert.ok(shell.readShortcutLink(start).toastActivatorClsid);
  assert.match(shell.readShortcutLink(start).icon,/7252ad\.ico$/);
  assert.equal((await api.apply('#7252ad',true)).desktop,'synced');
  assert.equal(shell.readShortcutLink(link).target,process.execPath);
  assert.equal((await api.apply('#ac4664')).desktop,'synced');
  assert.match(shell.readShortcutLink(link).icon,/ac4664\.ico$/);
  assert.ok(fs.existsSync(shell.readShortcutLink(link).icon));
  assert.equal((await api.apply('#137866')).desktop,'synced');
  assert.match(shell.readShortcutLink(link).icon,/137866\.ico$/);
  const other=createThemeIcons({root,shell,app,nativeImage,BrowserWindow,getCoreRoot:()=>core,source,exe:path.join(root,'other.exe'),platform:'win32'});
  assert.equal((await other.apply('#3065af',true)).desktop,'conflict');
  assert.match(shell.readShortcutLink(link).icon,/137866\.ico$/);
  const dev=createThemeIcons({root,shell,app:{isPackaged:false},nativeImage,BrowserWindow,getCoreRoot:()=>core,source,platform:'win32'});
  assert.equal((await dev.apply('#3065af',true)).desktop,'unsupported');
}

async function main() {
  // 真实 Windows shell 仅在显式 electron scripts/test_theme_icons.js 时运行，所有路径指向一次性目录。
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'xuanwo-theme-icons-'));
  if(process.versions.electron) {
    const {app,BrowserWindow,shell,nativeImage}=require('electron');
    for(const key of ['appData','userData','sessionData']) app.setPath(key,root);
    await app.whenReady();
    const win=new BrowserWindow({show:false});
    try {
      await check(root,shell,nativeImage,win);
      console.log('Windows shell shortcut and BrowserWindow icon passed in isolated profile',root);
    } finally {win.destroy();}
    return;
  }
  try {
    await bitmaps();
    const links=new Map();
    let updates=0;
    const shell={readShortcutLink:file=>links.get(file),writeShortcutLink:(file,mode,fields)=>{
      assert.equal(mode,links.has(file)?'update':'create');
      fs.writeFileSync(file,'test');
      links.set(file,{...links.get(file),...fields});
      return true;
    }};
    const nativeImage={createFromBuffer:png=>({isEmpty:()=>false,toDataURL:()=>'data:image/png;base64,'+png.toString('base64')})};
    await check(root,shell,nativeImage,{isDestroyed:()=>false,setIcon(){updates++;}});
    assert.ok(updates>=3);
    console.log('主题色图标、透明边缘、ICO 多尺寸、同目标快捷方式与竞态检查通过');
  } finally {fs.rmSync(root,{force:true,recursive:true});}
}
main().then(()=>{if(process.versions.electron)require('electron').app.exit(0);}).catch(error=>{
  console.error(error);
  if(process.versions.electron)require('electron').app.exit(1);
  else process.exitCode=1;
});
