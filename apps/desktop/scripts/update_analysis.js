'use strict';

const {structuredRows}=require('./context_memory');
const {reportRows}=require('./advisor_history');

const {invalid,imported,makeSource}=require('./update_records');

function createUpdater({ai,confirmPatch,updated,progress=()=>{}}) {
  const inFlight = new Map();
  async function update(payload) {
    const {sessionId, sourceVersionId, analysisSnapshotId} = payload;
    const ref = {sessionId, sourceVersionId, analysisSnapshotId};
    if (inFlight.has(sessionId)) throw invalid('这段会话正在更新。');
    const job={ref,controller:new AbortController(),reading:payload.patch===undefined};
    const {signal}=job.controller;
    inFlight.set(sessionId,job);
    try {
      const entry = ai.getUpdateSource(ref);
      if (payload.contextOnly===true) {
        const rows=reportRows(entry).slice(-12).map(({side,at,kind,text,mediaType,quote})=>({side,at,kind,text:text.slice(0,6000),...(quote?{quote}:{}),...(mediaType?{mediaType}:{})}));
        return {status:'context',rows};
      }
      let fresh, added, count;
      const recheck=payload.recheck===true;
      if (recheck) {
        if (payload.rebuild || payload.patch!==undefined || ai.getSessionSource(ref).recordVersion)
          throw invalid('请先完成正在同步的记录。');
        fresh=entry;
        count=structuredRows(entry).length;
        added=0;
      } else if (payload.rebuild===true) {
        // 仅重读用户已经导入的这一版记录，不触发外部同步。
        const saved=ai.getSessionSource(ref);
        const rows=structuredRows(saved);
        fresh=saved.recordVersion ? makeSource(entry,rows) : entry;
        count=rows.length || Number(entry.conversation?.messageCount);
        if (!count || !fresh.chatText) throw invalid('未找到完整的本地聊天记录，请先更新。');
        added=0;
      } else if (payload.patch!==undefined) {
        const patch=imported(entry,payload.patch || {});
        if (payload.preview===true) return {status:'preview',rows:patch.extra,skipped:patch.skipped};
        added=patch.extra.length;
        count=structuredRows(entry).length+added;
        fresh=patch.build();
        if (!await confirmPatch(entry,added,count)) return {status:'cancelled'};
      } else {
        throw invalid('请选择补入记录，添加新消息。');
      }
      ai.getUpdateSource(ref);
      job.reading=false;
      progress(ref,'analyzing',added);
      const saved = await ai.refreshAnalysis(ref, {
        chatText:fresh.chatText, aiContext:fresh.aiContext, localStats:fresh.localStats,
        source:fresh.source, messageCount:count,
      }, String(payload.userSupplement || ''),info=>progress(ref,info.stage,undefined,info.message,info.details),payload.rebuild===true,recheck);
      updated(ref, saved);
      return {status:'completed', ...saved, localStats:fresh.localStats, added, count};
    } catch (error) {
      if (signal.aborted) return {status:'cancelled'};
      throw error;
    } finally { inFlight.delete(sessionId); }
  }
  update.cancel=ref=>{
    const job=inFlight.get(ref?.sessionId);
    if (!job?.reading || job.ref.sourceVersionId!==ref.sourceVersionId ||
        job.ref.analysisSnapshotId!==ref.analysisSnapshotId) return false;
    job.controller.abort();
    return true;
  };
  update.stopReading=sessionId=>{
    for (const job of inFlight.values()) {
      if (job.reading && (!sessionId || job.ref.sessionId===sessionId)) job.controller.abort();
    }
  };
  return update;
}
module.exports = {createUpdater, invalid};
