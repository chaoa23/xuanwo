'use strict';

// 按来源和发言人选取原话。模型回声不能混进微信原始记录。
function speakerFor(entry, name) {
  const label = String(name || '').trim();
  if (!label || /^(系统|系统消息|未知|unknown)$/i.test(label)) return '';
  if (label === '我') return '我';
  if (label === '对方') return '对方';
  const me = [entry.account?.displayName, entry.account?.wxid].includes(label);
  const peer = [entry.conversation?.displayName, entry.conversation?.username].includes(label);
  return me === peer ? '' : me ? '我' : '对方';
}

function structuredRows(entry) {
  if (!entry?.aiContext) return [];
  const rows = [];
  for (const line of entry.aiContext.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { return []; }
    if (!row || row.ref !== 'm' + (rows.length + 1) ||
        !(row.type === 'text' ? typeof row.quoted_text === 'string' :
          row.type === 'message_event' && typeof row.message_type === 'string')) return [];
    rows.push(row);
  }
  return rows;
}

function terms(text) {
  const set = new Set();
  for (const match of text.toLowerCase().matchAll(/(?=([\p{Script=Han}]{2}))|([a-z0-9]{2,})/gu)) {
    set.add(match[1] || match[2]);
    if (set.size === 48) break;
  }
  return set;
}

function overlap(words, text) {
  let score = 0;
  const haystack = text.toLowerCase();
  for (const word of words) if (haystack.includes(word)) score++;
  return score;
}
function memoryFor(entry, query, now = Date.now()) {
  const rows = structuredRows(entry);
  if (!rows.length) return;
  const transcript = [];
  for (const item of rows) {
    const voice = item.type === 'message_event' && item.message_type === 'voice' && typeof item.transcription === 'string';
    if (!voice && item.type !== 'text') continue;
    const speaker = speakerFor(entry, item.sender);
    const text = (voice ? item.transcription : item.quoted_text).trim();
    if (!speaker || !text) continue;
    transcript.push({ speaker, ...(voice ? {source:'语音转写，可能有误'} : {}), time: String(item.timestamp || '').slice(0, 40) || null, text: text.slice(0, 360) });
  }
  if (!transcript.length) return;
  const recent = transcript.slice(-36);
  const peer = transcript.filter(r=>r.speaker==='对方');
  const words = terms(query);
  const earlier = transcript.slice(0, -recent.length);
  const hits = earlier.map((row,i)=>({row, i, score:overlap(words,row.text)}))
    .filter(item=>item.score).sort((a,b)=>b.score-a.score || b.i-a.i).slice(0, 6);
  const indexes = new Set(hits.flatMap(hit=>[hit.i-1,hit.i]));
  const related = earlier.filter((_, i)=>indexes.has(i));
  const activities = peer.slice(-80).filter(row =>
    /正在|我在|上班|下班|开会|散会|加班|忙完|吃饭|吃完|去睡|睡了|起床|路上|到家|出门|刚到|等会|待会|一会/.test(row.text)
  ).slice(-4).map(row => {
    const ts = Date.parse(row.time);
    const minutesAgo = Number.isFinite(ts) ? Math.floor((now-ts)/60000) : null;
    return {...row, minutesAgo};
  });
  const sample = peer.filter(row=>!row.source).slice(-240);
  const unique = new Set();
  const examples = [];
  for (const row of sample.slice().reverse()) {
    if (row.text.length > 64 || unique.has(row.text) || row.text.includes('↪')) continue;
    unique.add(row.text);
    examples.push(row.text);
    if (examples.length === 10) break;
  }
  return {
    localTime: new Date(now).toLocaleString('zh-CN',{hour12:false}),
    recent, related, lastPeerActivities:activities,
    peerStyle: sample.length ? {
      medianLength:sample.map(r=>Array.from(r.text).length).sort((a,b)=>a-b)[Math.floor(sample.length/2)],
      examples:examples.reverse(),
    } : undefined,
  };
}

// 长期只存当前会话中用户的原话摘录，回声生成的回复不进入事实记忆。
const CORRECTION = /更正|说错|记错|不是.{0,24}是|改成|改到|取消|其实|已经|不用再/;
const BOUNDARY = /别再|别联系|不想|不要|不愿|拒绝|不联系|不接受|不能|只做朋友|分手/;
const PLAN = /打算|希望|想要|约好|记住|喜欢|讨厌|下次|明天|后天|周[一二三四五六日末]|下个|月\d+日|点钟/;

function earlierTurns(entry) {
  if (Array.isArray(entry.earlierTurns)) return entry.earlierTurns;
  // 旧版只有「从当前状态开始」会记录已移出窗口的用户发言。
  return entry.continuity==='from_current' && Array.isArray(entry.practiceMemory) ? entry.practiceMemory : [];
}
function extractTurn(row) {
  const text=row.content.trim();
  const time=row.time || null;
  if (text.length<=240) return {text,time};
  // 保留开头、结尾以及中间最值得记住的一段，省略处明确标注。
  const middle=text.slice(72,-84);
  const pos=[CORRECTION,BOUNDARY,PLAN].map(pattern=>middle.search(pattern)).find(i=>i>=0);
  const detail=pos===undefined ? '' : middle.slice(Math.max(0,pos-18),pos+58)+'…';
  return {text:(text.slice(0,72)+'…'+detail+text.slice(-84)).toWellFormed(),time};
}
function rememberTurns(entry) {
  const memory=earlierTurns(entry);
  const old=entry.messages[0];
  if (entry.messages.length<80 || old?.role!=='user') return memory;
  const next=extractTurn(old);
  return [...memory.filter(item=>item.text!==next.text),next].slice(-256);
}
function recallTurns(entry,query,before,limit=Infinity) {
  const older=entry.messages.slice(0,before).filter(item=>item.role==='user').map(extractTurn);
  const rows=earlierTurns(entry).concat(older);
  const words=terms(query);
  const seen=new Set();
  const candidates=[];
  for (let i=rows.length-1;i>=0;i--) {
    const row=rows[i];
    if (!row?.text || seen.has(row.text)) continue;
    seen.add(row.text);
    candidates.push({i,row,score:overlap(words,row.text)});
  }
  // 先选最新纠正和边界，再找用户追问的事、上个话题和原先的打算。送出时仍按时间排序。
  const latest=pattern=>candidates.find(item=>pattern.test(item.row.text));
  const matches=candidates.filter(item=>item.score).sort((a,b)=>b.score-a.score || b.i-a.i);
  const chosen=new Set([latest(CORRECTION),latest(BOUNDARY),...matches.slice(0,3),
    candidates[0],latest(PLAN),candidates.at(-1),candidates[1]].filter(Boolean));
  const picked=[];
  for (const item of chosen) {
    // 按优先级分配空间，避免长篇闲聊挤掉更早的改期或拒绝。
    const size=Buffer.byteLength(JSON.stringify(JSON.stringify(item.row)))+1;
    if (size>limit) continue;
    picked.push(item);
    limit-=size;
    if (picked.length===8) break;
  }
  return picked.sort((a,b)=>a.i-b.i).map(item=>item.row);
}
module.exports = { memoryFor, structuredRows, speakerFor, rememberTurns, recallTurns };
