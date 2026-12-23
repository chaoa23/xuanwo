'use strict';

const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {createAdvisor} = require('./advisor_service');
const {createAdvisorFloat} = require('./advisor_float');

function createAdvisorWindow({BrowserWindow, screen, ipcMain, host, ai, alerts, icon, root}) {
  let panel, binding;
  const html = path.join(root, 'renderer', 'advisor.html');
  const url = pathToFileURL(html).href;
  const alive = () => panel && !panel.isDestroyed();
  function show() {
    if (!alive()) return;
    if (panel.isMinimized()) panel.restore();
    panel.show();
    panel.focus();
  }
  const floating = createAdvisorFloat({BrowserWindow, screen, ipcMain, host:()=>alive()?panel:host(),
    writeText:text=>require('electron').clipboard.writeText(text),
    clarify:data=>service.command('clarify',data),
    stop:()=>service.stop('漩涡军师已停止')});
  const service = createAdvisor({
    ai, reader() { throw new Error('请在报告页补入文字记录。'); },
    send(packet) {
      floating.receive(packet);
      if (!alive()) return;
      const target=panel;
      if (packet.kind==='listening' && binding?.showFloat!==false) {
        void floating.setVisible({token:packet.token,visible:true}).catch(()=>false).then(ok=>{
          if (!ok && target===panel && service.isLive()) {
            show();
            service.stop('悬浮窗未能打开，已停止监听。');
          }
        });
      }
      if (packet.kind==='stopped' && !target.isVisible() && !target.isMinimized()) {
        destroy();
        return;
      }
      if (!target.webContents.isDestroyed()) target.webContents.send('advisor-event',packet);
      if (packet.kind==='question' || packet.kind==='ready' && packet.result) {
        if (!target.isFocused()) target.flashFrame(true);
        alerts?.advisor(()=>{ if (target===panel) show(); },binding?.avatar,packet.kind==='question');
      }
      if (['stopped','answered','replied','pending','thinking'].includes(packet.kind)) alerts?.clearAdvisor();
    },
  });

  function destroy() {
    alerts?.clearAdvisor();
    const win=panel;
    panel=null;
    binding=null;
    service.stop();
    floating.destroy();
    if (win && !win.isDestroyed()) win.destroy();
  }
  const dataImage = value => typeof value==='string' && value.length<=4000000 &&
    /^data:image\/(?:webp|gif|jpeg|png);base64,/i.test(value) ? value : '';
  function updateNotes(payload) {
    if (!binding || binding.ref.sessionId!==payload.sessionId) return;
    binding.supplement=String(payload.supplement || '').slice(0,4000);
    binding.remarkName=String(payload.remarkName || '').trim().slice(0,40);
    if (alive() && panel.webContents.getURL()===url) service.updateSummary(binding.ref,binding.supplement,binding.remarkName);
  }
  ipcMain.handle('update-advisor-session-notes',(event,payload={})=>{
    if (event.sender!==host()?.webContents || event.senderFrame!==event.sender.mainFrame) return {ok:false};
    if (payload.supplementChanged===true) ai.observeCareInput?.(payload.supplement,payload.sessionId+'-supplement');
    updateNotes(payload);
    return {ok:true};
  });
  async function open(payload) {
    const {sessionId,sourceVersionId,analysisSnapshotId}=payload;
    const ref={sessionId,sourceVersionId,analysisSnapshotId};
    ai.getAdvisorContext(ref);
    if (alive() && Object.keys(ref).every(key=>binding.ref[key]===ref[key])) {
      binding.avatar=dataImage(payload.avatar);
      updateNotes(payload);
      show();
      return;
    }
    if (alive() && service.isLive()) {
      show();
      throw new Error('正在监听另一份报告。请先停止，再切换联系人。');
    }
    destroy();
    binding={ref,remarkName:String(payload.remarkName || '').trim().slice(0,40),supplement:String(payload.supplement||'').slice(0,4000),
      avatar:dataImage(payload.avatar), accountAvatar:dataImage(payload.accountAvatar)};
    const area=screen.getDisplayMatching(host().getBounds()).workArea;
    const width=Math.max(820,Math.min(1040,area.width-40));
    const height=Math.max(560,Math.min(740,area.height-76));
    const win=panel=new BrowserWindow({
      title:'漩涡军师', icon:icon(), width, height, useContentSize:true,
      minWidth:820, minHeight:560, show:false, frame:false, backgroundColor:'#ffffff',
      x:area.x+Math.max(0,Math.round((area.width-width)/2)), y:area.y+Math.max(0,Math.round((area.height-height)/2)),
      webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,preload:path.join(root,'advisor_preload.js')},
    });
    win.removeMenu();
    const inset=win.getSize().map((n,i)=>n-win.getContentSize()[i]);
    win.setMinimumSize(820+inset[0],560+inset[1]);
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',event=>event.preventDefault());
    win.webContents.on('did-start-navigation',(_event,href,inPlace,main)=>{
      if (main && !inPlace && win===panel && win.webContents.getURL()) service.stop();
    });
    win.webContents.on('render-process-gone',()=>{if (panel===win) destroy();});
    win.on('focus',()=>win.flashFrame(false));
    // 双击拖动区和系统快捷键也会切换原生窗口状态。
    const syncMaximize=()=>{
      if (!win.isDestroyed() && !win.webContents.isDestroyed())
        win.webContents.send('advisor-maximized',win.isMaximized());
    };
    win.on('maximize',syncMaximize);
    win.on('unmaximize',syncMaximize);
    win.webContents.on('did-finish-load',syncMaximize);
    win.on('close',event=>{
      if (panel===win && service.isLive()) {
        event.preventDefault();
        if (floating.isVisible()) win.hide();
        else win.minimize();
      }
    });
    win.on('closed',()=>{if (panel===win) destroy();});
    try { await win.loadFile(html); }
    catch {
      if (panel===win) destroy();
      throw new Error('漩涡军师窗口未能打开。');
    }
    if (panel===win) show();
  }

  function failure(error) {
    const message=String(error?.message||'');
    return {ok:false,error:{message:/^[\u4e00-\u9fff]/.test(message)?message.slice(0,140):'漩涡军师暂时不可用。'}};
  }
  ipcMain.handle('open-advisor-window', async (event,payload={})=>{
    if (event.sender!==host()?.webContents || event.senderFrame!==event.sender.mainFrame) return {ok:false};
    try { await open(payload); return {ok:true}; }
    catch(error) {return failure(error);}
  });
  ipcMain.handle('advisor-command',async(event,action,data={})=>{
    if (!alive() || event.sender!==panel.webContents || event.senderFrame!==event.sender.mainFrame ||
        event.sender.getURL()!==url) return {ok:false};
    try {
      if (action==='open') {
        const info=binding;
        const ref=info.ref;
        await ai.prepareAdvisorQuotes(ref);
        if (binding!==info || binding.ref!==ref || !alive()) return {ok:false};
        const data=await service.command('open',{...info.ref,supplement:info.supplement,remarkName:info.remarkName});
        if (binding!==info) return {ok:false};
        return {ok:true,data:{...data,remarkName:info.remarkName,supplement:info.supplement,avatar:info.avatar,accountAvatar:info.accountAvatar}};
      }
      if (action==='float') {
        if (typeof data.visible!=='boolean' || !service.isLive() || !await floating.setVisible(data))
          throw new Error('未能切换悬浮窗，请重试。');
        binding.showFloat=data.visible;
        return {ok:true,data:data.visible};
      }
      if (action==='activate' && !service.isLive()) binding.showFloat=data.showFloat!==false;
      if (['activate','refreshRecords'].includes(action)) throw new Error('文本会话只支持手动补入记录。');
      return {ok:true,data:await service.command(action,data)};
    } catch(error) {return failure(error);}
  });

  function refresh(previous,next) {
    if (!binding || previous.sessionId!==binding.ref.sessionId) return;
    const {sessionId,sourceVersionId,analysisSnapshotId}=next;
    binding.ref={sessionId,sourceVersionId,analysisSnapshotId};
    service.refresh(previous,{...binding.ref,supplement:binding.supplement});
  }
  return {destroy,refresh,recordsReady:service.recordsReady,stop:destroy,stopFor(id){if (binding?.ref.sessionId===id) destroy();}};
}
module.exports={createAdvisorWindow};
