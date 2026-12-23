'use strict';
const path = require('node:path');
const {draftParts}=require('../renderer/message_display');

const labels = {listening:'监听中', answered:'监听中', pending:'收到新消息', transcribing:'正在转写语音',
  question:'等你回答', thinking:'正在想回复', ready:'建议就绪', failed:'生成失败'};
const compactWidth=306,header=50,gap=10,radius=24;

// 顶栏始终居中。普通屏幕一行最多四条，窄屏改用单列，不让卡片挤成竖向文字。
function geometry(count,area) {
  const available=Math.max(compactWidth,area.width-24);
  const columns=count>1 && available>=count*216+(count-1)*gap?count:1;
  const rows=count?count/columns:0;
  const cardWidth=Math.min(columns===1?compactWidth:columns===2?300:284,
    2*Math.floor((available-(columns-1)*gap)/(2*columns)));
  const width=columns*cardWidth+(columns-1)*gap;
  const limit=rows?Math.max(24,Math.min(120,Math.floor((area.height-header-24)/rows)-gap-60)):120;
  return {columns,rows,width,cardWidth,limit,compactWidth,header,gap,radius};
}

// 将顶栏与每条建议裁成互不相连的原生区域。区域之间没有背景，也不拦截桌面的点击。
function roundedBounds(left,top,width,height) {
  const r=radius;
  const rects=[{x:left,y:top+r,width,height:height-2*r}];
  for (let y=0;y<r;y++) {
    const x=Math.round(r-Math.sqrt(r*r-(r-y-.5)**2));
    for (const offset of [y,height-y-1]) rects.push({x:left+x,y:top+offset,width:width-2*x,height:1});
  }
  return rects;
}

function questionGeometry(area) {
  const width=Math.min(380,Math.max(compactWidth,area.width-24));
  return {...geometry(0,area),rows:2,width,cardWidth:width};
}
function createAdvisorFloat({BrowserWindow, screen, ipcMain, host, stop, writeText, clarify}) {
  let bar,token,kind,ready,visible,folded,previous,hold,question,ultimateId;
  let drafts=[],version=0,metrics,shapeKey,layoutWidth,layoutScale;
  function destroy() {
    token=question=ultimateId=null;
    visible=ready=folded=previous=hold=false;
    drafts=[];
    metrics=shapeKey=null;
    version++;
    const win=bar;
    bar=null;
    if (win && !win.isDestroyed()) win.destroy();
  }
  function layout(win,heights) {
    const bounds=win.getBounds();
    const display=screen.getDisplayMatching(bounds);
    const area=display.workArea;
    const {width,columns,rows,cardWidth}=metrics;
    const height=header+rows*gap+(columns===1?heights.reduce((a,b)=>a+b,0):Math.max(...heights));
    // 125% 等缩放下 Windows 以物理像素向外取整，读回的宽度可多 1–2 DIP。
    // 按上一次请求的宽度居中；否则连续生成或折叠时会逐次偏移。
    const x=Math.max(area.x,Math.min(area.x+area.width-width,bounds.x+(layoutWidth-width)/2));
    const y=Math.max(area.y,Math.min(area.y+area.height-height,bounds.y));
    const key=[width,...heights,columns,display.scaleFactor].join('/');
    const resize=key!==shapeKey;
    layoutWidth=width;
    layoutScale=display.scaleFactor;
    if (resize || x!==bounds.x || y!==bounds.y) win.setBounds({x,y,width,height});
    if (!resize) return;
    shapeKey=key;
    const shape=roundedBounds((width-compactWidth)/2,0,compactWidth,header);
    let top=header+gap;
    for (const [i,h] of heights.entries()) {
      shape.push(...roundedBounds((i%columns)*(cardWidth+gap),top,cardWidth,h));
      if (columns===1) top+=h+gap;
    }
    if (process.platform==='win32') win.setShape(shape);
  }
  function paint() {
    version++;
    if (!bar || bar.isDestroyed() || !ready) return;
    if (!visible) {
      bar.hide();
      bar.webContents.send('float-clear');
      return;
    }
    const status=hold?'建议暂不回复':kind==='ready' && drafts.length?drafts.length+' 条建议':labels[kind];
    // 白名单传输。浮窗不接收联系人、原始来信、建议理由、会话标识或任何接口配置。
    // 推荐方案在最前面占位，等待期间普通方案仍然可以复制。
    const replies=folded || question?[]:ultimateId ?
      [{label:'推荐方案',text:'正在换个角度想…',ultimate:true,pending:true},...drafts] : drafts;
    const area=screen.getDisplayMatching(bar.getBounds()).workArea;
    metrics=question ? questionGeometry(area) : geometry(replies.length,area);
    bar.webContents.send('float-state',{version,status,kind,previous,folded,count:question?0:drafts.length,replies,metrics,
      ...(question?{question:question.text}:{})});
  }
  function receive(packet) {
    if (packet.kind==='listening' && packet.token!==token) {
      destroy();
      token=packet.token;
    }
    if (!token || packet.token!==token) return;
    const event=packet.kind;
    if (event==='stopped') return destroy();
    if (event==='ultimate') {
      if (!ultimateId || packet.id!==ultimateId || kind!=='ready') return;
      ultimateId=null;
      const [reply]=texts({replies:[packet.reply]});
      if (reply) drafts.unshift({...reply,ultimate:true});
    } else if (event==='preview') {
      if (kind!=='thinking') return;
      const replies=texts(packet.preview);
      if (!replies.length && !packet.preview?.hold) return;
      drafts=replies;
      previous=false;
    } else if (Object.hasOwn(labels,event)) {
      kind=event;
      ultimateId=kind==='ready' && packet.ultimateId;
      question=kind==='question'?packet.question:null;
      hold=!!packet.result?.hold;
      if (kind==='listening' || kind==='answered' || packet.suppressDrafts || hold) {
        drafts=[];
        folded=previous=false;
      }
      if (kind==='ready') {
        drafts=texts(packet.result);
        previous=false;
      } else if (drafts.length) previous=true;
    } else return;
    paint();
  }
  function texts(result) {
    if (result?.hold || !Array.isArray(result?.replies)) return [];
    return result.replies.slice(0,3)
      .filter(item=>typeof item?.text==='string' && item.text.trim() && item.text.length<=500)
      .map(item=>({text:item.text,parts:draftParts(item.text),label:typeof item.label==='string'?item.label.trim().slice(0,24):''}));
  }
  async function setVisible(data) {
    if (!token || data.token!==token) return false;
    visible=data.visible===true;
    if (visible && bar && !bar.isDestroyed() && bar.webContents.isCrashed()) {
      const broken=bar;
      bar=null;
      ready=false;
      broken.destroy();
    }
    if (visible && (!bar || bar.isDestroyed())) {
      shapeKey=layoutScale=null;
      layoutWidth=compactWidth;
      const {workArea:area}=screen.getDisplayMatching(host().getBounds());
      const win=bar=new BrowserWindow({
        title:'漩涡军师',width:compactWidth,height:header,frame:false,transparent:true,
        backgroundColor:'#00000000',roundedCorners:false,thickFrame:false,
        x:area.x+Math.round((area.width-compactWidth)/2),
        y:area.y+Math.max(0,Math.min(32,area.height-header)),
        resizable:false,maximizable:false,fullscreenable:false,minimizable:false,
        show:false,alwaysOnTop:true,skipTaskbar:true,hasShadow:false,
        webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,
          preload:path.join(__dirname,'..','float_preload.js')},
      });
      win.setAlwaysOnTop(true,'floating');
      if (process.platform==='win32' && !win.isAlwaysOnTop()) win.setAlwaysOnTop(true,'normal');
      win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      win.webContents.on('will-navigate',e=>e.preventDefault());
      win.on('moved',()=>{
        if (win!==bar || !ready || !visible) return;
        const b=win.getBounds(),{workArea:area,scaleFactor}=screen.getDisplayMatching(b);
        const next=question ? questionGeometry(area) : geometry(folded?0:drafts.length+Number(!!ultimateId),area);
        if (scaleFactor!==layoutScale || next.width!==metrics?.width || next.limit!==metrics?.limit || b.x<area.x || b.y<area.y ||
            b.x+b.width>area.x+area.width || b.y+b.height>area.y+area.height) paint();
      });
      win.on('closed',()=>{
        if (bar!==win) return;
        shapeKey=null;
        bar=null;
        ready=false;
        if (token && visible) stop();
      });
      win.webContents.on('render-process-gone',()=>{if (bar===win && visible) stop();});
      try { await win.loadFile(path.join(__dirname,'..','renderer','advisor_float.html')); }
      catch {
        if (win===bar) {bar=null;visible=false;win.destroy();}
        return false;
      }
      if (win!==bar) return false;
      ready=true;
    }
    paint();
    return true;
  }
  const trusted=event=>token && visible && ready && bar && !bar.isDestroyed() &&
    event.sender===bar.webContents && event.senderFrame===event.sender.mainFrame;
  ipcMain.on('float-height',(event,id,heights)=>{
    if (!trusted(event) || id!==version || !Array.isArray(heights) || heights.length!==metrics.rows*metrics.columns ||
        !heights.every(h=>Number.isInteger(h) && h>=(question?50:80) && h<=200)) return;
    layout(bar,heights);
    if (!bar.isVisible()) bar.showInactive();
  });
  ipcMain.handle('float-clarify',async(event,id,text,skip)=>{
    if (!trusted(event) || !question || id!==version || typeof text!=='string' || text.length>600) return false;
    try {return await clarify({token,id:question.id,text,skip:skip===true});}
    catch {return false;}
  });
  ipcMain.handle('float-copy',(event,id,index,part)=>{
    if (!trusted(event) || question || folded || id!==version || !Number.isInteger(index)) return false;
    // 等待中的推荐只占展示位置，不在可复制的草稿数组内。
    const draft=drafts[ultimateId ? index-1 : index];
    if (!draft) return false;
    const {parts}=draft;
    if (part!==undefined && (!Number.isInteger(part) || !parts[part])) return false;
    try { writeText(part===undefined?parts.join('\n'):parts[part]);return true; } catch { return false; }
  });
  ipcMain.on('float-action',(event,action)=>{
    if (!trusted(event)) return;
    if (action==='stop') return stop();
    if (action==='fold' && !question && drafts.length) {folded=!folded;paint();return;}
    const main=host();
    if (!main || main.isDestroyed() || action!=='open') return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
    main.webContents.send('advisor-event',{kind:'expand',token});
  });
  return {receive,setVisible,destroy,isVisible:()=>!!visible};
}
module.exports={createAdvisorFloat};
