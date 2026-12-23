'use strict';

const path=require('node:path');
const fs=require('node:fs');
const appId='Xuanwo.Public.Desktop';
const activator='{F467974E-9218-4CAB-8C94-B6290075D93D}';

// 便携版没有安装器。只维护本应用拥有的开始菜单项，换版本后更新目标路径。
function registerShortcut(shell,root,exe) {
  const dir=path.join(root,'Microsoft','Windows','Start Menu','Programs');
  const link=path.join(dir,'漩涡情感分析.lnk');
  fs.mkdirSync(dir,{recursive:true});
  let mode='create';
  if (fs.existsSync(link)) {
    if (fs.lstatSync(link).isSymbolicLink()) return false;
    const old=shell.readShortcutLink(link);
    if (old.appUserModelId!==appId) return false;
    if (old.target===exe && old.toastActivatorClsid?.toLowerCase()===activator.toLowerCase()) return true;
    mode='update';
  }
  return shell.writeShortcutLink(link,mode,{target:exe,cwd:path.dirname(exe),args:'',icon:exe,iconIndex:0,
    description:'漩涡',appUserModelId:appId,toastActivatorClsid:activator});
}

// 只接受本机已有的位图。先限制字节和像素，再裁成透明圆角图，避免通知读取路径或下载网址。
async function avatarIcon(value,nativeImage,getCoreRoot) {
  if (!nativeImage || !getCoreRoot || typeof value!=='string' || value.length>4000000 ||
      !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)) return null;
  const bytes=Buffer.from(value.slice(value.indexOf(',')+1),'base64');
  const format=bytes.toString('latin1',0,4);
  if (!format.startsWith('\x89PNG') && !format.startsWith('\xff\xd8\xff') &&
      !format.startsWith('GIF8') && !(format==='RIFF' && bytes.toString('latin1',8,12)==='WEBP')) return null;
  // Electron 的原生解码器不读取 WebP，统一使用便携包内的 sharp 转成 PNG。
  const sharp=require(path.join(getCoreRoot(),'node_modules','sharp'));
  const mask=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><circle cx="48" cy="48" r="48"/></svg>');
  const png=await sharp(bytes,{limitInputPixels:4096*4096}).rotate().resize(96,96,{fit:'cover'})
    .ensureAlpha().composite([{input:mask,blend:'dest-in'}]).png().toBuffer();
  const image=nativeImage.createFromBuffer(png);
  return image.isEmpty()?null:image;
}

function createCompletionAlerts({app,Notification,shell,root,icon,nativeImage,getCoreRoot,preferences=()=>({})}) {
  const windows=process.platform==='win32';
  const active=new Map();
  if (windows) app.setAppUserModelId?.(appId);
  function register() {
    if (!windows || !app.isPackaged) return;
    try { registerShortcut(shell,root,process.execPath); }
    catch { /* 受限系统仍可尝试发送，失败时保留应用内提示。 */ }
  }
  function dismiss(key) {
    const existing=active.get(key);
    active.delete(key);
    try { existing?.close?.(); } catch {}
  }
  async function send(key,title,body,open,avatar) {
    // 仅发送固定文案，通知中心和锁屏均不包含对方姓名、原话、建议或会话标识。
    dismiss(key);
    const options=preferences();
    if (key!=='care' && options[key==='advisor'?'advisor':'report']===false) return;
    const silent=options.sound===false;
    const beep=()=>{try {if (!silent) shell?.beep?.();} catch {}};
    try {
      if (!Notification?.isSupported()) return beep();
      let portrait=null;
      if (avatar) {
        // 头像转换期间，可能已收到下一条来信、切换会话或退出应用。
        const pending={};
        active.set(key,pending);
        try { portrait=await avatarIcon(avatar,nativeImage,getCoreRoot); } catch {}
        if (active.get(key)!==pending) return;
      }
      const notice=new Notification({title,body,icon:portrait || icon(),silent});
      active.set(key,notice);
      const current=()=>active.get(key)===notice;
      notice.once('click',()=>{
        if (!current()) return;
        dismiss(key);
        open();
      });
      notice.once('close',()=>{ if (current()) active.delete(key); });
      notice.once('failed',()=>{ if (current()) { active.delete(key);beep(); } });
      notice.show();
    } catch {
      active.delete(key);
      beep();
    }
  }
  return {
    register,
    report(id,updated,open,avatar) {
      if (id) return send('report:'+id,updated?'分析报告已更新':'分析完成','点击查看完整的关系报告。',open,avatar);
    },
    advisor(open,avatar,question=false) {
      return send('advisor','漩涡军师',question?'你的军师想问你个问题，点击回答。':'回复建议已生成，点击查看。',open,avatar);
    },
    care(open) {return send('care','漩涡','有一条新消息，点击查看。',open);},
    clearCare(){dismiss('care');},
    clearAdvisor(){dismiss('advisor');},
    dispose(){for (const key of active.keys()) dismiss(key);},
  };
}

module.exports={createCompletionAlerts,registerShortcut};
