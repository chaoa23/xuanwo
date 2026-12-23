'use strict';

const {setTimeout:delay}=require('node:timers/promises');

// 只把固定的中文分类传给界面。上游错误原文可能包含请求正文、账号或 API Key。
function providerFailure(payload, status=0, partial=false) {
  const detail=payload?.error || payload || {};
  const fields=[detail.code,detail.type,detail.message,detail.detail,detail, payload?.code,payload?.message];
  const text=fields.filter(value=>typeof value==='string').map(value=>value.slice(0,1500)).join(' ').toLowerCase();
  const http=[status,detail.status,detail.status_code,detail.code,payload?.status]
    .map(n=>Number(n)).find(n=>Number.isInteger(n) && n>=400 && n<=599);
  const make=(code,message,temporary=false)=>Object.assign(new Error(message),{code,temporary});
  if (http===401 || /invalid[_ ]api[_ ]key|unauthorized|authentication_error|无效的令牌/.test(text))
    return make('AI_HTTP_401','API 密钥无效或已过期，请在设置中检查密钥。');
  if (http===402 || /insufficient[_ ](quota|balance|funds|credit)|billing|quota[_ ]exceeded|credit balance|out of credits|余额不足|额度不足|额度已用完|欠费/.test(text))
    return make('AI_BILLING','AI 服务的可用额度不足，请检查服务商账户。');
  if (http===413 || /context[_ ](length|window)|maximum context|prompt is too long|input too long|too many input tokens|上下文.{0,6}(超|长)|输入过长/.test(text))
    return make('AI_CONTEXT_LIMIT','这段聊天超过了模型能读取的长度，请换用支持更长上下文的模型。');
  if (/content[_ ](policy|filter)|safety[_ ](filter|violation)|内容审核/.test(text))
    return make('AI_CONTENT_FILTER','AI 服务因内容限制停止了生成。');
  if (http===403 || /permission[_ ]denied|access[_ ]denied/.test(text))
    return make('AI_HTTP_403','当前账户没有使用权限，请检查模型权限。');
  if (http===404 || /model[_ ]not[_ ]found|unknown model|模型不存在/.test(text))
    return make('AI_HTTP_404','找不到模型或接口，请检查设置里的服务地址和模型名称。');
  if (http===429 || /rate[_ -]?limit|too many requests|请求过于频繁|限流/.test(text))
    return make('AI_HTTP_429','AI 服务暂时限制了请求频率。',true);
  if (http===408 || http===504 || /timed?[_ ]?out|timeout|超时/.test(text))
    return make(http?'AI_HTTP_'+http:'AI_UPSTREAM_TIMEOUT','AI 服务响应超时。',true);
  if ([500,502,503,520,521,522,523,524,529].includes(http) ||
      /overloaded|server[_ ]error|temporarily unavailable|service_unavailable|bad gateway|upstream.*(reset|eof)|connection (reset|closed)|服务繁忙|暂时不可用/.test(text))
    return make(http?'AI_HTTP_'+http:'AI_UPSTREAM_BUSY','AI 服务暂时不可用。',true);
  if (http || /invalid_request|bad_request|invalid_parameter|unsupported/.test(text))
    return make(http?'AI_HTTP_'+http:'AI_REQUEST_INVALID',http?'AI 服务拒绝了请求（HTTP '+http+'）。':'AI 服务不支持当前请求，请检查模型和接口设置。');
  // 已经输出部分文字的无分类错误只重试一次，避免无限重复付费请求。
  return make('AI_PROVIDER_ERROR','AI 服务中途返回错误，没有说明具体原因。',partial);
}

function retryAfter(value) {
  if (!value) return 0;
  const ms=/^\d+(?:\.\d+)?$/.test(value.trim())?Number(value)*1000:Date.parse(value)-Date.now();
  return Number.isNaN(ms)?0:Math.max(0,ms);
}

// 这里仅处理报告生成。聊天的恢复策略见 local_ai_runtime.js 的 dialogCompletion。
async function recoverAnalysis({run,signal,onRetry,delays=[2000,6000],maxDurationMs=1800000}) {
  const end=Date.now()+maxDurationMs;
  let retries=0;
  const cancelled=()=>Object.assign(new Error('已停止生成'),{code:'AI_CANCELLED'});
  for (;;) {
    if (signal?.aborted) throw cancelled();
    const remaining=end-Date.now();
    if (remaining<=0) throw Object.assign(new Error('生成报告超过总时限，请缩小聊天范围后再试。'),{code:'AI_PROVIDER_TIMEOUT'});
    try {
      return await run(retries,remaining);
    } catch(error) {
      if (signal?.aborted) throw cancelled();
      const transient=error.temporary || ['AI_NETWORK_ERROR','AI_STREAM_INTERRUPTED'].includes(error.code);
      const limit=error.code==='AI_PROVIDER_ERROR'?Math.min(1,delays.length):delays.length;
      const waitMs=Math.max(delays[retries] || 0,error.retryAfterMs || 0);
      if (!transient || retries>=limit || waitMs>60000 || Date.now()+waitMs>=end) {
        if (retries && error.code?.startsWith('AI_')) error.message='已自动重试 '+retries+' 次。'+error.message;
        throw error;
      }
      retries++;
      const seconds=Math.ceil(waitMs/1000);
      onRetry?.({stage:'reconnecting',retry:retries,limit,seconds,code:error.code,
        message:error.message+' '+seconds+(error.repair?' 秒后补全剩余部分。':' 秒后重新请求报告。')});
      try { await delay(waitMs,undefined,{signal}); }
      catch (err) { if (signal?.aborted) throw cancelled(); throw err; }
    }
  }
}

// 只收集完整的顶层字段。每次只扫描本次新增的字符，避免长报告每个字都重读全文。
function createFieldReader() {
  let started=false, ended=false, depth=0, quoted=false, escaped=false, part='';
  const fields=new Map();
  function push(chunk) {
    const completed=[];
    for (const ch of chunk) {
      if (ended) break;
      if (!started) {
        if (ch==='{') started=true;
        continue;
      }
      if (quoted) {
        if (escaped) escaped=false;
        else if (ch==='\\') escaped=true;
        else if (ch==='"') quoted=false;
      } else if (ch==='"') quoted=true;
      else if (depth===0 && (ch===',' || ch==='}')) {
        try {
          const pairs=Object.entries(JSON.parse('{'+part+'}'));
          if (pairs.length===1 && !fields.has(pairs[0][0])) {
            fields.set(...pairs[0]);
            completed.push(pairs[0]);
          }
        } catch { /* 半截或格式错误的字段不参与恢复 */ }
        part='';
        if (ch==='}') ended=true;
        continue;
      } else if (ch==='{' || ch==='[') depth++;
      else if (ch==='}' || ch===']') depth--;
      part+=ch;
    }
    return completed;
  }
  return {
    push,
    values() {
      // 断在最后一个完整区块和外层右括号之间时，也可以取出这个区块。
      if (!ended && started && !quoted && depth===0 && part.trim()) push('}');
      return Object.fromEntries(fields);
    },
  };
}

function completedFields(text) {
  const reader=createFieldReader();
  reader.push(text);
  return reader.values();
}

const objectFields=['hero_summary','conversation','contribution_analysis','topic_summary',
  'metrics','risks','communication_profile','growth_review'];
const arrayFields=['timeline','interaction_patterns','actions'];
const reportKeys=['schema_version','summary',...objectFields,...arrayFields];
const isObject=value=>value!==null && typeof value==='object' && !Array.isArray(value);
function validField(key,value) {
  if (key==='schema_version') return value==='2.0';
  if (key==='summary') return typeof value==='string';
  if (arrayFields.includes(key)) return Array.isArray(value);
  return (key==='portrait' || key==='recent_updates' || objectFields.includes(key)) && isObject(value);
}
function isReport(value) {
  return isObject(value) && reportKeys.every(key=>validField(key,value[key]));
}

function readObject(text) {
  try {
    const value=JSON.parse(text.replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,''));
    if (isObject(value)) return value;
  } catch { /* 断流时另外检查已经结束的区块 */ }
  return null;
}

function patchMessages(messages,saved) {
  const keys=[...reportKeys,'recent_updates','portrait'].filter(key=>!Object.hasOwn(saved,key));
  // 只把预定义字段名放入指令。原始聊天、时间、用户备注和更新范围保持不变。
  const suffix='\n本次请求仅用于补齐同一份报告。只输出以下顶层字段组成的 JSON 对象，忽略前文输出整份报告的要求：'
    +keys.join('、')+'。每个字段仍按原来的类型和格式，沿用原消息编号。简短作答，不要复述已完成的部分。';
  return [{...messages[0],content:messages[0].content+suffix},...messages.slice(1)];
}

// 恢复范围仅限同一轮报告、本次进程和同一个数据快照。不能把其他会话或旧请求的内容带进来。
function reportAttemptState() {
  let saved=null;
  return {
    get repairing() { return saved!==null; },
    get savedKeys() { return Object.keys(saved || {}); },
    messages:original=>saved?patchMessages(original,saved):original,
    finish(text,error) {
      const interrupted=error?.code==='AI_STREAM_INTERRUPTED'
        || (error?.code==='AI_PROVIDER_TIMEOUT' && error.temporary);
      const limited=error?.code==='AI_RESPONSE_TRUNCATED';
      // 明确被拒、取消、超过总时限或内容受限时，绝不通过部分解析绕过失败。
      if (error && !interrupted && !limited && !error.temporary && error.code!=='AI_STREAM_INVALID') throw error;
      const parsed=readObject(text);
      if (!saved && !error && isReport(parsed)) return text;
      if (!saved && interrupted && isReport(parsed)) return JSON.stringify(parsed);
      if (limited && !saved && isReport(parsed)) throw error;

      const received=parsed || completedFields(text);
      if (Object.hasOwn(received,'schema_version') && received.schema_version!=='2.0') {
        throw error || Object.assign(new Error('AI 返回的报告版本不匹配，请重试。'),{code:'AI_REPORT_INVALID'});
      }
      const fields={...saved};
      for (const key of [...reportKeys,'recent_updates','portrait']) {
        if (!Object.hasOwn(fields,key) && validField(key,received[key])) fields[key]=received[key];
      }
      const all=isReport(fields);
      if (all && (!error || interrupted || (limited && !parsed))) {
        // 画像可以在报告里单独生成。正文齐全、画像断在半途时只保存已通过检查的正文。
        const result=JSON.stringify(fields);
        if (result.length>2*1024*1024)
          throw Object.assign(new Error('AI 回复超过本地显示上限'),{code:'AI_RESPONSE_TOO_LARGE'});
        return result;
      }
      const failure=error || Object.assign(new Error('AI 返回的报告不完整，请重试或更换模型。'),{code:'AI_REPORT_INVALID'});
      if (!all && fields.schema_version==='2.0' && fields.hero_summary && fields.summary?.trim()
          && Object.keys(fields).length>=5) {
        saved=fields;
        failure.temporary=true;
        failure.repair=true;
        if (limited) failure.message='本次输出达到模型长度上限。';
        if (!error) failure.message='报告还缺少部分内容。';
      }
      throw failure;
    },
  };
}

// 统计报告中已完整收到的必填正文区块。重连补全时沿用已保留的区块。
function createReportProgress(emit) {
  const keys=reportKeys.filter(key=>key!=='schema_version');
  let fields, done;
  const publish=()=>emit({stage:'sections',details:{current:done.size,total:keys.length}});
  return {
    reset(saved) {
      fields=createFieldReader();
      done=new Set(saved.filter(key=>keys.includes(key)));
      if (done.size) publish();
    },
    push(delta) {
      const before=done.size;
      for (const [key,value] of fields.push(delta)) {
        if (keys.includes(key) && validField(key,value)) done.add(key);
      }
      if (done.size!==before) publish();
    },
  };
}

module.exports={createReportProgress,providerFailure,retryAfter,recoverAnalysis,createFieldReader,completedFields,isReport,readObject,reportAttemptState};
