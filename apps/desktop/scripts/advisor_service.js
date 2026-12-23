'use strict';

const crypto = require('node:crypto');
const {replyBoundary,possibleHarm}=require('./advisor_prompt');
const {setTimeout:delay}=require('node:timers/promises');
const MessageDisplay=require('../renderer/message_display');
const {reportRows, combine, page, selectedRows, forSelection} = require('./advisor_history');

function createAdvisor({ai, send, reader:createReader, now=Date.now, pollMs=1000, debounceMs=180}) {
  let current;
  function sessionRows(entry) {
    const rows=(ai.getRecordRows || reportRows)(entry);
    ai.observeCareRows?.(rows,entry.account?.wxid);
    // 转写只需要这条语音在同一秒内的位置，不需要重新导出历史。
    const byTime=new Map();
    for (const row of rows) {
      if (row.kind!=='voice' || !['self','peer'].includes(row.side) || !row.at) continue;
      const key=row.side+':'+Math.floor(row.at/1000);
      if (!byTime.has(key)) byTime.set(key,[]);
      byTime.get(key).push(row);
    }
    for (const list of byTime.values()) list.forEach((row,index)=>{
      if (!row.text) {
        row.unavailable=false;
        row.voice={side:row.side,sec:Math.floor(row.at/1000),index,total:list.length};
      }
    });
    return rows;
  }

  function publish(s, kind, fields={}) {
    if (s!==current) return;
    const incoming=fields.incoming;
    const batch=s.live && incoming?.length && {messages:incoming,newCount:incoming.length};
    const suppress=batch && (replyBoundary(batch) || possibleHarm(batch));
    send({token:s.token, kind, ...(s.round?{roundId:s.round.id}:{}), ...(suppress?{suppressDrafts:true}:{}), ...fields});
  }
  function cancelSpeech(s) {
    if (!s.voiceTasks.size) return;
    const ids=[...s.voiceTasks.keys()];
    s.voiceTasks.clear();
    s.reader?.cancelVoice?.();
    publish(s,'voiceReset',{ids});
  }

  // 本机听写和建议的生命周期独立。收到自己的回复只撤回建议，继续回填对方的语音。
  const receivedSpeech=new WeakMap();
  function receiveVoices(s,rows) {
    for (const row of rows) {
      if (row.side!=='peer' || row.kind!=='voice' || row.text || row.unavailable || !(row.at>0 && row.at<=now())) continue;
      const task=transcribeRow(s,row);
      // 如果听写在连续来信合并前已经失败，生成建议时沿用该结果，直到用户主动重试。
      receivedSpeech.set(row,task);
      void task.catch(()=>{});
    }
  }
  function transcribeRow(s,row) {
    if (row.text) return Promise.resolve(row.text);
    const {id}=row;
    if (s.voiceTasks.has(id)) return s.voiceTasks.get(id);
    let reader;
    try { reader=s.reader ||= createReader(s.entry); }
    catch (error) {
      publish(s,'voiceMissing',{id});
      return Promise.reject(error);
    }
    const valid=()=>s===current && s.reader===reader && s.voiceTasks.get(id)===task;
    const task=Promise.resolve().then(()=>{
      if (!valid()) throw new Error('已停止转写');
      return reader.transcribe(id,row.voice);
    }).then(text=>{
      if (!valid() || typeof text!=='string' || !text.trim()) throw new Error('语音未识别');
      row.text=text.trim();
      const visible=s.rows.find(item=>item.id===id);
      if (visible) visible.text=row.text;
      publish(s,'transcript',{id,text:row.text});
      return row.text;
    }).catch(error=>{
      if (valid()) publish(s,'voiceMissing',{id});
      throw error;
    }).finally(()=>{if (s.voiceTasks.get(id)===task) s.voiceTasks.delete(id);});
    s.voiceTasks.set(id,task);
    publish(s,'voiceStart',{id});
    return task;
  }

  function cancelUltimate(s) {
    s.ultimate?.abort();
    s.ultimate=null;
  }

  function cancel(s) {
    cancelUltimate(s);
    clearTimeout(s.timer);
    s.task?.abort();
    s.task=null;
    s.pending=null;
    s.question=null;
    s.retry=null;
    s.transcribing=false;
  }
  function stop(reason='') {
    const s=current;
    if (!s) return;
    current=null;
    clearInterval(s.watch);
    cancel(s);
    cancelSpeech(s);
    s.reader?.close();
    s.refreshReader?.close();
    send({token:s.token,kind:'stopped',reason});
  }
  function consent(s,data) {
    if (data.consent!==true) throw new Error('请先确认本次使用的 AI 服务和资料范围。');
    const profile=ai.getAdvisorContext(s.ref);
    if (profile.model!==s.model || profile.name!==s.name) throw new Error('设置已变更，请重新打开漩涡军师。');
    s.search=data.search===true;
    s.notes=ai.saveAdvisorNotes(s.ref, data.notes || '');
  }
  function ensureCurrent(s) {
    if (s!==current) throw new Error('连接已结束，请重新打开漩涡军师。');
  }
  async function readRows(s,reader,limit) {
    const rows=await reader.read({limit});
    ensureCurrent(s);
    if (rows===null && s.tail.length) return null;
    if (!Array.isArray(rows) || !rows.length || new Set(rows.map(row=>row.id)).size!==rows.length) {
      throw new Error('本机记录不完整。');
    }
    if (Math.max(s.archive.at(-1)?.at || 0,s.tail.at(-1)?.at || 0)>rows.at(-1).at) {
      throw new Error('本机记录早于当前显示的消息。');
    }
    ai.observeCareRows?.(rows,s.entry.account?.wxid);
    return rows;
  }
  async function load(s,limit) {
    const rows=await readRows(s,s.reader ||= createReader(s.entry),limit);
    if (rows) s.tail=rows;
    return rows;
  }

  // 一次手动刷新只在本窗口替换临时尾页。读取或核对失败时，旧消息和语音定位仍然有效。
  async function refreshRecords(s) {
    if (!s.source) throw new Error('请先载入会话记录。');
    cancelSpeech(s);
    try {
      const reader=s.refreshReader=createReader(s.entry);
      const rows=await readRows(s,reader,1000);
      ensureCurrent(s);
      if (rows) {
        const previous=new Map(s.rows.filter(r=>r.kind==='voice' && r.text).map(r=>[r.id,r.text]));
        for (const row of rows) {
          if (row.kind==='voice' && !row.text && previous.has(row.id)) row.text=previous.get(row.id);
        }
        const merged=combine(s.archive,rows);
        s.reader?.close();
        s.reader=reader;
        s.refreshReader=null;
        s.tail=rows;
        s.rows=merged;
        s.source='temporary';
        s.retry=null;
      }
      s.updatedAt=now();
      return {...page(s.rows,'',50),source:s.source,updatedAt:s.updatedAt,warning:''};
    } catch (error) {
      ensureCurrent(s);
      throw new Error(error?.code==='ADVISOR_RECORDS_BUSY'
        ? '本机记录正在同步，已保留当前消息，请稍后再刷新。'
        : '本次刷新未能确认更新的私聊记录，已保留当前消息。');
    } finally {
      s.refreshReader?.close();
      s.refreshReader=null;
    }
  }
  function records(s,data) {
    const before=typeof data.before==='string' ? data.before : '';
    if (!before) {
      const entry=ai.getSessionSource(s.ref);
      if (entry.recordVersion!==s.entry.recordVersion || entry.sourceVersionId!==s.entry.sourceVersionId) {
        s.reader?.close();
        s.reader=null;
        s.entry=entry;
        s.archive=sessionRows(entry);
        s.tail=[];
        s.retry=null;
        s.source=null;
      }
      if (!s.source) {
        s.rows=s.archive;
        s.source='session';
        s.updatedAt=entry.recordsUpdatedAt || entry.createdAt;
      }
    }
    return {...page(s.rows,before,data.limit),source:s.source,updatedAt:s.updatedAt,warning:''};
  }

  function liveUpdate(batch) {
    return batch.previousCount>0 ? {followUpCount:batch.incoming.length-batch.previousCount} : {};
  }
  function queue(s,batch) {
    cancel(s);
    s.round ??= {id:crypto.randomUUID(),guidance:''};
    batch.completed=false;
    s.round.batch=batch;
    s.pending=batch;
    publish(s,'pending',{incoming:batch.incoming,...liveUpdate(batch)});
    s.timer=setTimeout(()=>void suggest(s,batch),debounceMs);
  }

  function accept(s,previous,rows) {
    const last=previous.at(-1);
    const anchor=rows.findIndex(r=>r.id===last.id);
    if (anchor<0) return stop('本机记录已替换，无法区分新旧消息，请重新开启。');
    const added=rows.slice(anchor+1);
    if (!added.length) return;
    if (added.some(row=>!row.at || row.at>now() || row.at<last.at)) {
      return stop('新消息时间无法核对，请刷新聊天记录。');
    }
    publish(s,'recordsChanged',{rows:added, latestAt:added.at(-1).at,updatedAt:now()});
    const own=added.findLastIndex(r=>r.side==='self');
    if (own>=0) {
      cancel(s);
      s.round=null;
      publish(s,'answered');
    }
    receiveVoices(s,added);
    const since=added.slice(own+1);
    if (!since.length) return;
    if (since.some(r=>r.side==='unknown' && r.kind!=='other')) return stop('有消息无法确认发送人，已停止自动建议。');
    const incoming=since.filter(row=>row.side==='peer' && (row.kind==='voice' || (row.kind==='text' && row.text)));
    if (!incoming.length) return;
    // 转写尚未发起请求时直接接着处理，避免连发消息反复重启本地模型。
    // 已生成但本人还没回的短时连发，保留上一批的问题。失败、暂停或过久的来信只作前文。
    const prior=s.round?.batch;
    const continuing=prior?.completed && incoming[0].at-prior.incoming.at(-1).at<=5*60*1000 &&
      rows.some(row=>row.id===prior.incoming[0].id);
    const staleQuestion=s.question && incoming[0].at-prior.incoming.at(-1).at>5*60*1000;
    const previousBatch=staleQuestion ? null : s.pending || (continuing ? prior : null);
    if (!previousBatch && s.round) delete s.round.clarification;
    const waiting=previousBatch?.incoming || [];
    if (s.transcribing && waiting.length+incoming.length<=80) {
      waiting.push(...incoming);
      publish(s,'transcribing',{incoming:waiting,...liveUpdate(s.pending)});
      return;
    }
    // 持续来信时只保留当前窗口能核对的最近消息，不因数量停止监听。
    const batch=[...waiting,...incoming].slice(-80);
    const index=rows.findIndex(r=>r.id===batch[0].id);
    if (index<0) return stop('找不到上一条消息，请重新开启。');
    // 记录上次实际提交到模型的边界。合并期间又收到的消息都属于本轮补充。
    const dropped=waiting.length+incoming.length-batch.length;
    const previousCount=Math.max(0,(previousBatch?.sentCount || previousBatch?.previousCount || 0)-dropped);
    queue(s,{mode:'live', incoming:batch, previousCount, recent:rows.slice(Math.max(0,index-40),index)});
  }

  // 只监测当前账号和私聊。基准之后按记录 id 取新增，文字相同的不同消息不会互相覆盖。
  function poll(s) {
    if (s.reading) return s.reading;
    if (s!==current || !s.live) return;
    const previous=s.tail;
    s.reading=load(s,160).then(rows=>{
      if (current!==s) return;
      if (s.failures>=3) publish(s,'recordsBusy',{busy:false});
      s.failures=0;
      if (rows) accept(s,previous,rows);
    }).catch(error=>{
      if (s!==current) return;
      // 副本写入期间保留原来的位置，下次仍按同一账号和消息编号核对。
      if (error?.code==='ADVISOR_RECORDS_BUSY') {
        if (++s.failures===3) publish(s,'recordsBusy',{busy:true});
        return;
      }
      stop('本机记录暂时不可读，已停止监听。请检查可读副本后重新开启。');
    }).finally(()=>{ s.reading=null; });
    return s.reading;
  }

  // 前三条已交付。追加任务不占用 s.pending，也不能让旧轮次覆盖新回复。
  async function appendUltimate(s,result,id) {
    const controller=s.ultimate=new AbortController();
    const valid=()=>current===s && s.ultimate===controller;
    const timer=setTimeout(()=>controller.abort(),120000);
    let reply=null;
    try {
      const draft=await ai.adviseUltimate(result,controller.signal);
      if (valid() && draft && s.live) await poll(s);
      if (valid() && !controller.signal.aborted && !s.failures) reply=draft;
    } catch { /* 第四条失败时保留已交付的建议 */ }
    finally {
      clearTimeout(timer);
      if (valid()) {
        s.ultimate=null;
        publish(s,'ultimate',{id,reply});
      }
    }
  }

  async function suggest(s,batch) {
    if (current!==s || s.pending!==batch) return;
    const {mode, incoming, recent, alreadyReplied=false}=batch;
    const controller=s.task=new AbortController();
    const valid=()=>current===s && s.task===controller && s.pending===batch;
    let timer;
    let voice=false;
    const check = async () => {
      if (mode==='live' && valid()) {
        await poll(s);
        // 监听定时器会继续读取。核对前暂不提交请求或显示最终建议。
        while (valid() && s.failures) {
          await delay(pollMs,undefined,{signal:controller.signal});
          if (valid()) await poll(s);
        }
      }
      return valid();
    };
    try {
      for (const row of batch.selection?.map(item=>item.row) || incoming) {
        if (row.kind!=='voice' || row.text) continue;
        voice=s.transcribing=true;
        publish(s,'transcribing',{incoming,...liveUpdate(batch)});
        const speech=mode==='live' && receivedSpeech.get(row);
        receivedSpeech.delete(row);
        const transcript=await (speech || transcribeRow(s,row));
        if (!valid()) return;
        row.text=transcript;
        voice=s.transcribing=false;
      }
      if (!await check() || !valid()) return;
      const usable=recent.filter(row=>['peer','self'].includes(row.side) && row.text &&
        ['voice','text'].includes(row.kind) && row.at>0 && row.at<=now()).slice(-12);
      const picked=batch.selection?.map(({row,skippedBefore})=>({...row,skippedBefore}));
      const messages=[...usable,...(picked || incoming)].map(row=>({
        side:row.side, at:row.at, kind:row.kind==='other'?row.mediaType:row.kind, timeSource:row.timeSource || 'record',
        text:row.kind==='other'?MessageDisplay.describe(row.mediaType,row.text):row.text, ...(row.quote?{quote:row.quote}:{}), ...(row.ref?{ref:row.ref}:{}),...(row.skippedBefore?{skippedBefore:row.skippedBefore}:{}),
      }));
      const update=liveUpdate(batch);
      if (mode==='live') batch.sentCount=incoming.length;
      publish(s,'thinking',{incoming,...update});
      timer=setTimeout(()=>controller.abort(),60000);
      const result=await ai.adviseReply({...s.ref,...update,mode,messages,newCount:incoming.length,alreadyReplied,
        ...(picked?{selectionCount:picked.length}:{}),
        clarification:batch.clarification || s.round?.clarification,
        ...(mode==='live' && s.round?.guidance?{guidance:s.round.guidance}:{}),
        ...(s.search?{search:true,remarkName:s.remarkName}:{}),
        actionId:s.actionId,notes:s.notes,supplement:s.supplement,now:now()},controller.signal,preview=>{
        if (valid() && !controller.signal.aborted && !s.failures) publish(s,'preview',{preview});
      });
      clearTimeout(timer);
      if (!await check() || !valid()) return;
      if (controller.signal.aborted) throw new Error('生成超时');
      s.task=null;
      if (result?.question) {
        // 不占用网络流或超时计时器。继续轮询，来信、回复、停止都会使本次问题失效。
        s.question={id:crypto.randomUUID(),text:result.question};
        if (s.round) s.round.clarification={skipped:true};
        batch.clarification={skipped:true};
        publish(s,'question',{incoming,question:s.question,...update});
        return;
      }
      s.pending=null;
      if (mode==='live') batch.completed=!result?.hold;
      const ultimateId=!result?.hold && result?.replies?.length===3 && ai.adviseUltimate ? crypto.randomUUID() : null;
      publish(s,'ready',{incoming,result,...update,...(ultimateId?{ultimateId}:{})});
      if (ultimateId && current===s) void appendUltimate(s,result,ultimateId);
    } catch(error) {
      if (!valid()) return;
      s.transcribing=false;
      s.retry=batch;
      s.pending=s.task=null;
      const reason=voice ? '暂时无法转写这条语音，请确认本机已有音频后重试。未发送给 AI。' :
        controller.signal.aborted ? '生成超时，可以重试。' :
        /^AI_|^CHAT_CONTEXT/.test(error?.code || '') ? error.message : '生成失败，请检查记录和 AI 设置后重试。';
      publish(s,'failed',{incoming,reason,...liveUpdate(batch)});
    } finally {
      clearTimeout(timer);
      if (s.task===controller) s.task=null;
    }
  }

  async function command(action,data={}) {
    if (action==='open') {
      const {sessionId,sourceVersionId,analysisSnapshotId}=data;
      const ref={sessionId,sourceVersionId,analysisSnapshotId};
      const profile=ai.getAdvisorContext(ref);
      const entry=ai.getSessionSource(ref);
      const supplement=String(data.supplement || '').slice(0,4000);
      stop();
      current={ref,entry,remarkName:data.remarkName,actionId:profile.actionId || '',token:crypto.randomUUID(),model:profile.model,name:profile.name,supplement,
        archive:sessionRows(entry), rows:[],tail:[],voiceTasks:new Map(),live:false,failures:0};
      return {token:current.token, ...profile, supplement, context:ai.getAdvisorSummary(ref)};
    }
    const s=current;
    if (!s || data.token!==s.token) throw new Error('这次连接已结束，请重新打开漩涡军师。');
    if (action==='stop') return stop();
    if (action==='preferences') {
      const prefs=ai.saveAdvisorPreferences(s.ref,data);
      s.actionId=prefs.actionId;
      return prefs;
    }
    if (action==='visibleVoice') {
      if (s.loading) return;
      const row=s.rows.find(item=>item.id===data.id);
      if (['peer','self'].includes(row?.side) && row.kind==='voice' && !row.text && !row.unavailable && row.at>0 && row.at<=now()) {
        void transcribeRow(s,row).catch(()=>{});
      }
      return;
    }
    if (action==='clarify') {
      const question=s.question, batch=s.pending;
      if (!question || !batch || question.id!==data.id) throw new Error('这次提问已经结束。');
      const answer=typeof data.text==='string'?data.text.trim():'';
      if (data.skip!==true && (!answer || answer.length>600)) throw new Error('请填写 1 至 600 字，或跳过这个问题。');
      const profile=ai.getAdvisorContext(s.ref);
      if (profile.model!==s.model || profile.name!==s.name) throw new Error('设置已变更，请重新打开漩涡军师。');
      const clarification=data.skip===true?{skipped:true}:{question:question.text,answer};
      if (!clarification.skipped) ai.observeCareInput?.(answer,s.ref.sessionId+'-advisor-clarify');
      s.question=null;
      batch.clarification=clarification;
      if (s.round) s.round.clarification=clarification;
      void suggest(s,batch);
      return true;
    }
    if (action==='guide') {
      // 只修改仍未回复的这一轮，不能把迟到的操作套到下一条来信上。
      const round=s.round;
      if (!s.live || !round || data.roundId!==round.id) throw new Error('这一轮已经结束。');
      if (typeof data.text!=='string' || data.text.length>1200) throw new Error('补充内容请控制在 1200 字以内。');
      const guidance=data.text.trim();
      if (guidance===round.guidance) return;
      ai.observeCareInput?.(guidance,s.ref.sessionId+'-advisor-live');
      round.guidance=guidance;
      // 转写、合并或请求前核对期间直接取最新输入。已发出的流失效后才重新起草。
      if (!s.pending || s.pending.sentCount) {
        const {sentCount,...batch}=round.batch;
        queue(s,batch);
      }
      return;
    }
    if (s.loading || s.pending) throw new Error('请等当前操作完成。');
    if (action==='retry') {
      if (!s.retry) throw new Error('没有待重试的消息。');
      s.pending=s.retry;
      s.retry=null;
      void suggest(s,s.pending);
      return;
    }
    if (s.live) throw new Error('请先停止监听，再选择聊天记录。');
    if (action==='dismissUltimate') return cancelUltimate(s);
    if (action==='selectVoices') {
      const chosen=Array.isArray(data.ids) && !data.ids.length ? [] : selectedRows(s.rows,data.ids,now()).map(item=>item.row);
      const voices=chosen.filter(row=>row.kind==='voice' && !row.text);
      // 取消勾选只改变本次提问范围，已收到的语音仍然需要显示文字。
      for (const row of voices) void transcribeRow(s,row).catch(()=>{}); // 失败由 voiceMissing 显示，稍后可重试。
      return;
    }
    if (action==='refreshRecords') {
      cancelUltimate(s);
      s.loading=true;
      try { return await refreshRecords(s); }
      finally { s.loading=false; }
    }
    if (action==='records') {
      if (!data.before) cancelSpeech(s);
      s.loading=true;
      try { return await records(s,data); }
      finally { s.loading=false; }
    }
    if (action==='manual' || action==='history') {
      let batch;
      if (action==='manual') {
        const text=String(data.text || '').trim();
        const at=Number(data.at || now());
        if (!text || text.length>3000 || !Number.isSafeInteger(at) || at>now() || at<=0) throw new Error('请检查消息和收到时间。');
        batch={mode:'manual',recent:s.rows.filter(row=>row.at<=at).slice(-40),
          incoming:[{side:'peer',kind:'text',text,at,timeSource:data.at?'provided':'observed'}]};
      } else {
        batch={mode:'history',...forSelection(s.rows,data.ids,now())};
      }
      consent(s,data);
      cancelUltimate(s);
      s.retry=null;
      s.pending=batch;
      void suggest(s,batch);
      return;
    }
    if (action==='activate') {
      if (!s.source) throw new Error('请先载入会话记录。');
      consent(s,data);
      cancelUltimate(s);
      cancelSpeech(s);
      s.loading=true;
      try {
        // 用开启瞬间的完整尾部作基准，不把之前已有的消息当作刚收到的。
        await load(s,160);
        ensureCurrent(s);
        const merged=combine(s.archive,s.tail);
        s.rows=merged;
        publish(s,'baseline',{...page(merged,'',100),updatedAt:now()});
        s.live=true;
        s.retry=null;
        s.watch=setInterval(()=>void poll(s),pollMs);
        publish(s,'listening',{latestAt:s.tail.at(-1).at});
      } catch {
        if (s.source!=='temporary') {
          s.reader?.close();
          s.reader=null;
          s.tail=[];
        }
        throw new Error('未能确认当前私聊，仍可使用已保存的会话记录。');
      } finally { s.loading=false; }
      return;
    }
    throw new Error('不支持此操作。');
  }
  function refreshedActions(s) {
    const {actions=[],actionId=''}=ai.getAdvisorContext(s.ref);
    s.actionId=actionId;
    return {actions,actionId};
  }
  function refresh(previous,next) {
    const s=current;
    if (!s || s.ref.sessionId!==previous.sessionId) return;
    if (s.ref.sourceVersionId!==previous.sourceVersionId ||
        s.ref.analysisSnapshotId!==previous.analysisSnapshotId) return stop('已更新分析，正在载入新的聊天记录。');
    const ref={sessionId:next.sessionId,sourceVersionId:next.sourceVersionId,analysisSnapshotId:next.analysisSnapshotId};
    const entry=ai.getSessionSource(ref);
    if (!s.live) {
      // 一份记录从暂存转为正式报告时，保留当前选中项、输入和转写。
      if (entry.aiContext!==s.entry.aiContext) return stop('已更新分析，正在载入新的聊天记录。');
      s.ref=ref;
      s.entry=entry;
      publish(s,'updated',{...refreshedActions(s),context:ai.getAdvisorSummary(ref),supplement:s.supplement});
      return;
    }
    const pending=s.pending;
    cancel(s);
    s.ref=ref;
    s.entry=entry;
    s.archive=sessionRows(s.entry);
    s.supplement=String(next.supplement ?? s.supplement).slice(0,4000);
    publish(s,'updated',{...refreshedActions(s),context:ai.getAdvisorSummary(s.ref),supplement:s.supplement});
    if (pending) queue(s,pending);
    else {s.round=null;publish(s,'listening');}
  }
  function recordsReady(ref) {
    const s=current;
    if (!s || s.live || s.ref.sessionId!==ref.sessionId || s.ref.sourceVersionId!==ref.sourceVersionId ||
        s.ref.analysisSnapshotId!==ref.analysisSnapshotId) return;
    const entry=ai.getSessionSource(ref);
    if (s.entry.recordVersion===entry.recordVersion) return;
    if (s.loading || s.pending) return stop('会话记录已更新。');
    cancel(s);
    cancelSpeech(s);
    publish(s,'reload');
  }
  return {command,stop,refresh,recordsReady, isLive:()=>Boolean(current?.live),
    updateSummary(ref,supplement,remarkName){
      if (current && current.ref.sessionId===ref.sessionId && current.ref.analysisSnapshotId===ref.analysisSnapshotId) {
        if (supplement!==undefined) current.supplement=supplement;
        if (remarkName!==undefined) current.remarkName=remarkName;
        publish(current,'updated',{context:ai.getAdvisorSummary(ref),supplement:current.supplement,remarkName});
      }
    },
    stopFor:id=>{ if (current?.ref.sessionId===id) stop('会话已更新或删除。'); }};
}

module.exports={createAdvisor};
