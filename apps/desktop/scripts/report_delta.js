'use strict';

const {isDeepStrictEqual}=require('node:util');
const {structuredRows,speakerFor}=require('./context_memory');
const {readObject,isReport,createFieldReader}=require('./analysis_recovery');
const {review,recentDigest}=require('./report_scope');

const plain=v=>v!==null && typeof v==='object' && !Array.isArray(v);
const text=v=>typeof v==='string' && !!v.trim() && v.length<=900;
const invalid=()=>Object.assign(new Error('未能核对本次修改，已保留原报告。请重试。'),{code:'AI_REPORT_INVALID'});

// 只有原编号仍然对应同一条消息时才能复用判断。补录被真实记录替代时允许来源标记变化。
function canRevise(scope,entry,previous,prior) {
  if (!scope.updated.length || !isReport(prior) || prior.coverage?.scope!=='all') return false;
  const old=structuredRows(previous);
  if (!old.length || old.length!==prior.coverage.count || old.length+scope.updated.length!==scope.rows.length) return false;
  return old.every((a,i)=>{
    const b=scope.rows[i];
    const who=(src,row)=>speakerFor(src,row.sender)||row.sender;
    return a.ref===b.ref && who(previous,a)===who(entry,b) && (a.timestamp===b.timestamp ||
      (a.origin==='user_import' && a.precision==='minute' && Math.floor(Date.parse(a.timestamp)/60000)===Math.floor(Date.parse(b.timestamp)/60000))) &&
      a.type===b.type && a.message_type===b.message_type && a.quoted_text===b.quoted_text &&
      a.transcription===b.transcription && isDeepStrictEqual(a.quote,b.quote);
  }) && scope.updated.every((ref,i)=>scope.rows[old.length+i].ref===ref);
}

// 每次只允许改一个标量或一条列表记录。统计、版本、账号、引用原文和消息范围均由本机维护。
const strings=['summary','hero_summary.headline','hero_summary.overview','hero_summary.relationship_status',
  'hero_summary.emotional_tone','hero_summary.confidence','hero_summary.confidence_reason','risks.level','contribution_analysis.note',
  'communication_profile.note','portrait.advice'];
const single=new Map([['contribution_analysis.pk','interpretation']]);
const arrays=new Map(Object.entries({
  'hero_summary.key_findings':'type text','timeline':'title description event_type',
  'topic_summary.main_topics':'topic description','topic_summary.emotional_phases':'phase tone description',
  'topic_summary.unresolved_questions':'','interaction_patterns':'label description possible_impact',
  'risks.items':'title description','actions':'title text',
  'contribution_analysis.dimensions':'label interpretation',
  'communication_profile.my_style.dimensions':'label description',
  'communication_profile.other_style.dimensions':'label description',
  'communication_profile.my_style_tags':'','communication_profile.other_style_tags':'',
  'growth_review.strengths':'','growth_review.next_steps':'',
  'growth_review.reflection_points':'behavior possible_impact alternative_action',
  'portrait.comparisons':'dimension match self other reason',
}));
for (const side of ['self','other']) {
  for (const key of ['traits','habits','values','interests']) arrays.set('portrait.'+side+'.'+key,'text kind');
  single.set('portrait.'+side+'.affection','level reason');
  single.set('portrait.'+side+'.mbti','text kind');
}
// 历史不截断。模型只看首个节点与最近若干项，索引映射回完整列表。
const historyFields=new Set(['timeline','topic_summary.emotional_phases']);
const limits={'hero_summary.key_findings':3,actions:3,'portrait.comparisons':6};
const allowed=new Set([...strings,...single.keys(),...arrays.keys()]);
const compact=value=>JSON.parse(JSON.stringify(value,(k,v)=>{
  if (['confidence_reason','strength','friction','connection','compatibility','similarity'].includes(k)) return undefined;
  if (typeof v==='string') return v.slice(0,k==='overview'||k==='summary'?600:160);
  return Array.isArray(v)?v.slice(0,12):v;
}));
function digest(prior,indices) {
  const out={};
  for (const field of allowed) {
    const value=field.split('.').reduce((v,key)=>v?.[key],prior);
    if (historyFields.has(field) && Array.isArray(value) && value.length>8) {
      const positions=[0,...Array.from({length:7},(_,i)=>value.length-7+i)];
      indices.set(field,positions);
      out[field]=compact(positions.map(i=>value[i]));
    } else if (value!=null) out[field]=compact(value);
  }
  return out;
}

const instructions=[
  '只修订原报告。只输出 JSON {"recent":{"headline":"近期关系有何变化或延续","overview":"对照此前和现在的一两句话","before":"","now":"","evidence_refs":["新增编号"],"highlights":[{"text":"","reason":"","evidence_refs":[]}],"changes":[],"advice":""},"affected":[],"edits":[]}。先写 recent，只分析本次新增，优先引用关键原话。没有变化就如实写，未转写的语音不能猜内容。',
  'previous 是原报告各字段摘要，preceding 和 lastUpdate 仅供衔接，quotedConversation 是新增原话或其分段笔记和引文。表格按 columns 还原。以原编号 m 开头引用。只把新增材料真正改变的结论写进 edits，普通寒暄只写 recent，edits 留空。不要返回整篇报告。避免因最近一件事重写共同经历。',
  '逐项核对关系定位、边界、风险、建议、未决问题、双方画像与关键事件。明确转折须同步修正受影响的旧判断和过期建议。全局概览和 summary 保留早期到现在的主线。不要把玩笑或一次表现推断成性格、好感或长期趋势。',
  '先在 affected 列出需改的完整字段路径，再逐项给 edits，核对二者一致。认真读到最后一条。区分当事人的真实经历、转述、引用、假设与玩笑。即使后来解释清楚、长期关系没变，双方实际经历的重要误会、争执、澄清、和好、边界或约定变化也要进入 timeline。有情绪转折则同时写 topic_summary.emotional_phases（phase 短阶段名、tone 情绪、description 描述前后及依据、time_range 含 start/end 真实日期或 null）。不能只写进 recent。无依据不造转折。新事件和新阶段直接追加，已有同一件事则按索引补齐过程并保留起因及原编号。历史可能仅展示首项和最近七项，索引以展示顺序为准。',
  '再核对 topic_summary.main_topics、unresolved_questions（已澄清就删除对应旧问题）、interaction_patterns、双方沟通方式和投入、画像与合拍、风险、actions、growth_review。分开核对页面上的 hero_summary 与 summary，结论变化须同步，避免旧建议与新事实矛盾。仅改有证据的字段。即使原列表为空也可新增。',
  '每项格式 {"field":"字段名","index":0,"value":新值,"evidence_refs":["真实新增编号"]}。标量不写 index。列表只改一项，index 从0开始，追加省略 index，删除用原 index 与 value:null。每项都须有新增依据。不要修改统计。字段必须是 previous 或 emptyFields 里的完整路径。',
  '标量为短文字。列表项沿用原结构，给完整一项，引用用 evidence_refs，判断含 confidence(low/medium/high/null) 和中文 confidence_reason。timeline 节点含 time(真实日期或null)、event_type(start/turning_point/conflict/reconciliation/boundary/ending/other)、title、description。hero_summary.key_findings 最多3项，含 type(fact/pattern/uncertainty)、text。actions 最多3项，含 title、text。risks.level 取 none/low/medium/high，risks.items 含 title、description。',
  '除时间线和情绪阶段外，已有列表满时只更新有关索引，保留其他内容。删除只限 actions、risks.items、topic_summary.unresolved_questions 和 growth_review.next_steps。其他情况禁止删除。其他列表最多12项，画像各类最多4项、合拍最多6项。不得据一次新对话改写早期事件。未变化的全局概况不要重写。',
  '空字段格式同样适用。main_topics 含 topic、description，interaction_patterns 含 label、description、possible_impact，contribution_analysis.dimensions 含 key、label、my_score、other_score、interpretation，pk 含双方分和 interpretation。communication_profile 的 my_style/other_style.dimensions 含 label、score、description。分数0到100或null。growth_review.reflection_points 含 behavior、possible_impact、alternative_action，strengths/next_steps、双方风格标签和未决问题用字符串。portrait.comparisons 含 dimension(values/communication/pace/interests/lifestyle/conflict)、match(similar/different)、self、other、reason、self_refs、other_refs。',
  '画像只引用本人原话。portrait.self 是我，portrait.other 是对方，traits/values/interests/habits 单项含 text、kind(stated/observed) 和 evidence_refs。affection 含 level(explicit/warm/friendly/reserved/boundary/unknown)、reason 和 evidence_refs。保留已有 MBTI，除非本人明确自述新类型，此时 mbti 填 text、kind:stated、evidence_refs。未知则不改。'
].join('\n');

function validateItem(field,value,refs,known) {
  if (field==='hero_summary.confidence') {
    if (![null,'low','medium','high'].includes(value)) throw invalid();
    return value;
  }
  const required=single.get(field)??arrays.get(field);
  if (!required) {
    if (!text(value) || (field==='risks.level' && !['none','low','medium','high'].includes(value))) throw invalid();
    return value;
  }
  if (!plain(value) || required.split(' ').some(k=>!text(value[k]))) throw invalid();
  const out={};
  for (const [key,v] of Object.entries(value)) {
    if (key.endsWith('_refs')) {
      if (!Array.isArray(v) || v.length>8 || v.some(ref=>!known.has(ref))) throw invalid();
    } else if (key==='time_range') {
      if (!plain(v) || Object.keys(v).some(k=>!['start','end'].includes(k) || (v[k]!=null && !text(v[k])))) throw invalid();
    } else if (['score','my_score','other_score'].includes(key)) {
      if (v!==null && !(Number.isFinite(v) && v>=0 && v<=100)) throw invalid();
    } else if (key==='confidence') {
      if (![null,'low','medium','high'].includes(v)) throw invalid();
    } else if (!/^[a-z][a-z_]*$/.test(key) || key==='constructor' || !(typeof v==='string' && v.length<=900 || key==='time' && v===null)) throw invalid();
    out[key]=v;
  }
  if (field==='timeline' && !['start','turning_point','conflict','reconciliation','boundary','ending','other'].includes(out.event_type)) throw invalid();
  if (field==='hero_summary.key_findings' && !['fact','pattern','uncertainty'].includes(out.type)) throw invalid();
  if (!['actions','portrait.comparisons'].includes(field)) {
    if (!out.evidence_refs?.length) out.evidence_refs=refs;
    if (!out.evidence_refs.some(ref=>refs.includes(ref))) throw invalid();
  }
  return out;
}

function preserveScores(previous,next) {
  for (const k of ['key','score','my_score','other_score']) {
    if (previous && Object.hasOwn(previous,k) && !Object.hasOwn(next,k)) next[k]=previous[k];
  }
}

function applyEdits(prior,edits,newRefs,known,indices) {
  if (!Array.isArray(edits) || edits.length>64) throw invalid();
  const report=structuredClone(prior),changed=new Set(),targets=new Set(),removed=new Set(),bounded=new Map();
  for (const edit of edits) {
    if (!plain(edit) || !allowed.has(edit.field)) throw invalid();
    const {field,value}=edit;
    let index=edit.index;
    if (index!=null && (!Number.isInteger(index) || index<0)) throw invalid();
    if (index!=null && indices.has(field)) {
      index=indices.get(field)[index];
      if (index==null) throw invalid();
    }
    const refs=edit.evidence_refs??value?.evidence_refs;
    if (!Array.isArray(refs) || refs.length>8 || refs.some(ref=>!known.has(ref)) || !refs.some(ref=>newRefs.has(ref))) throw invalid();
    const path=field.split('.'),key=path.pop();
    let parent=report;
    for (const part of path) {
      if (parent[part]==null) parent[part]={};
      if (!plain(parent[part])) throw invalid();
      parent=parent[part];
    }
    const list=arrays.has(field);
    // 复核或模型重复输出同一项时，更新原项。不同原话可以有相同的短标题。
    if (list && index==null && Array.isArray(parent[key])) {
      const same=parent[key].findIndex(item=>isDeepStrictEqual(item,value) ||
        (historyFields.has(field) && plain(item) && plain(value) &&
          item[field==='timeline'?'title':'phase']===value[field==='timeline'?'title':'phase'] &&
          item.evidence_refs?.some(ref=>refs.includes(ref) && newRefs.has(ref))));
      if (same>=0) {
        if (isDeepStrictEqual(parent[key][same],value)) continue;
        index=same;
      }
    }
    const id=field+'#'+(index??'');
    if (!list || index!=null) {
      if (targets.has(id)) throw invalid();
      targets.add(id);
    }
    if (!list) {
      if (index!=null) throw invalid();
      const item=validateItem(field,value,refs,known);
      if (field.endsWith('.affection') && parent[key]?.counter && !Object.hasOwn(item,'counter') && !Object.hasOwn(item,'counter_refs')) {
        item.counter=parent[key].counter;
        item.counter_refs=parent[key].counter_refs;
      }
      if (field==='contribution_analysis.pk') preserveScores(parent[key],item);
      parent[key]=item;
    } else {
      const items=parent[key]??=[];
      if (!Array.isArray(items)) throw invalid();
      if (index==null) items.push(validateItem(field,value,refs,known));
      else {
        const original=field.split('.').reduce((obj,k)=>obj?.[k],prior);
        if (!Array.isArray(original) || index>=original.length) throw invalid();
        if (value===null) {
          if (!['topic_summary.unresolved_questions','actions','risks.items','growth_review.next_steps'].includes(field)) throw invalid();
          removed.add(items);
          items[index]=null;
        } else {
          const item=validateItem(field,value,refs,known);
          if (field.endsWith('.dimensions') && original[index]?.label===item.label) preserveScores(original[index],item);
          items[index]=item;
        }
      }
      const max=limits[field]??(field.startsWith('portrait.')?4:12);
      if (!historyFields.has(field) && index==null) bounded.set(items,max);
    }
    const revised=list ? parent[key][index??(parent[key].length-1)] : parent[key];
    if (plain(revised) && field!=='actions') {
      const cited=field==='portrait.comparisons'?[...(revised.self_refs||[]),...(revised.other_refs||[])]:revised.evidence_refs;
      if (!cited.some(ref=>newRefs.has(ref))) throw invalid();
    }
    changed.add(field.split('.')[0]);
  }
  for (const items of removed) for (let i=items.length-1;i>=0;i--) if (items[i]===null) items.splice(i,1);
  for (const [items,max] of bounded) if (items.length>max) throw invalid();
  if (changed.has('contribution_analysis') && edits.some(e=>e.field==='contribution_analysis.dimensions')) {
    // 旧版副本可能自带派生图，维度修改后改由当前分数重绘。
    delete report.radar_chart;
  }
  if (!isReport(report)) throw invalid();
  return {report,changed:[...changed]};
}

async function revise({scope,prior,snapshot,ask,progress,userSupplement,names,parse,entry,recheck=false}) {
  const start=scope.count-scope.updated.length;
  const rows=scope.rows.slice(start);
  const indices=new Map();
  const previous=digest(prior,indices);
  const preceding=[];
  for (let i=start-1;i>=Math.max(start-12,0);i--) {
    if (Buffer.byteLength(JSON.stringify([scope.rows[i],...preceding]))>6000) break;
    preceding.unshift(scope.rows[i]);
  }
  const newRefs=new Set(scope.updated),known=new Set([...newRefs,...preceding.map(row=>row.ref)]);
  // 历史编号仅来自已展示给模型的资料，不能用模型猜出的编号替换旧证据。
  function collect(item) {
    if (!item || typeof item!=='object') return;
    for (const [key,value] of Object.entries(item)) {
      if (key.endsWith('_refs') && Array.isArray(value)) {
        for (const ref of value) if (/^m[1-9]\d*$/.test(ref) && Number(ref.slice(1))<=start) known.add(ref);
      } else collect(value);
    }
  }
  collect(previous);
  const last=snapshot.recent?.insights?.update;
  const {raw}=await review({context:rows.map(row=>JSON.stringify(row)).join('\n'),rows,records:scope.records},{
    ask,progress,updating:true,
    finalize:quotedConversation=>{
      progress?.({stage:'revising'});
      return ask(instructions,{...names,userSupplement,previous,
        ...(recheck?{recheck:'复核这批已同步原话遗漏的变化，特别核对时间线、情绪和已解决的问题。已有事件不要重复添加。'}:{lastUpdate:last?.overview}),
        emptyFields:[...allowed].filter(field=>!(field in previous)),preceding,quotedConversation,
        changes:{newCount:rows.length,firstNewRef:rows[0].ref}},()=>{
          const reader=createFieldReader();
          return chunk=>{
            for (const [key] of reader.push(chunk)) if (key==='recent') progress?.({stage:'sections',details:{current:1,total:2}});
          };
        });
    },
  });
  const update=readObject(raw);
  if (!plain(update?.recent) || !text(update.recent.headline) || !text(update.recent.overview) ||
      Object.keys(update).some(k=>!['recent','edits','affected'].includes(k))) throw invalid();
  const recent=recentDigest({recent_updates:{update:update.recent}},scope);
  if (scope.available.update && !recent.insights.update) throw invalid();
  const {report,changed}=applyEdits(prior,update.edits,newRefs,known,indices);
  const fields=[...new Set(update.edits.map(edit=>edit.field))].filter(field=>{
    const read=obj=>field.split('.').reduce((value,k)=>value?.[k],obj);
    return !isDeepStrictEqual(read(prior),read(report));
  });
  const expected=new Set(Array.isArray(update.affected)?update.affected:[]);
  // 复用已有画像时仍让本机校验新增的明确自述与拒绝。推测类型标为沿用。
  const {result}=parse(JSON.stringify(report),entry);
  if (prior.portrait && !result.portrait) throw invalid();
  if (prior.portrait?.typesOnly && result.portrait && !changed.includes('portrait')) result.portrait.typesOnly=true;
  // 画像校验会过滤错人或重复的条目，不能让一次无效替换删除已存在的内容。
  for (const {field} of update.edits) {
    if (!field.startsWith('portrait.')) continue;
    const path=field.split('.');
    const raw=path.reduce((obj,k)=>obj?.[k],report);
    const normalized=path.reduce((obj,k)=>obj?.[k],result);
    if (Array.isArray(raw)) {
      if (normalized?.length!==raw.length) throw invalid();
    } else if (field.endsWith('.mbti') && (raw.kind!=='stated' || normalized?.kind!=='stated' || normalized.text!==raw.text.toUpperCase())) throw invalid();
    else if (field.endsWith('.affection') && normalized?.level==='unknown' && raw.level!=='unknown') throw invalid();
  }
  for (const side of ['self','other']) {
    const old=prior.portrait?.[side]?.mbti,current=result.portrait?.[side]?.mbti;
    if (old?.kind==='inferred' && current?.text===old.text) current.carried=true;
  }
  if (!changed.includes('portrait') && ['self','other'].some(side=>{
    const old=prior.portrait?.[side],next=result.portrait?.[side];
    return old?.mbti?.text!==next?.mbti?.text || old?.affection?.level!==next?.affection?.level;
  })) changed.push('portrait');
  const range=entry.localStats?.conversation?.data_quality?.date_range;
  if (range) result.conversation.time_range=range;
  result.coverage={...prior.coverage,count:scope.count};
  const {portrait,...body}=result;
  progress?.({stage:'sections',details:{current:2,total:2}});
  if (changed.includes('portrait') && !fields.some(field=>field.startsWith('portrait.'))) fields.push('portrait');
  const missing=[...expected].filter(field=>allowed.has(field) && !fields.includes(field));
  const revision={changed:changed.filter(key=>!isDeepStrictEqual(prior[key],result[key])),fields,missing};
  recent.revision=revision;
  return {result,recent,answer:JSON.stringify(body),cache:snapshot.segmentCache,revision};
}

module.exports={canRevise,revise};
