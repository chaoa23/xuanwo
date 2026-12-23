'use strict';

// 微信预览、报告依据和两种对话共用布局。只接收显示字段，绝不解析消息中的 HTML。
const ConversationUI = (() => {
  function element(tag, className, text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function getSide(message, session) {
    if (message.role) return message.role === 'user' ? 'user' : 'assistant';
    if (message.side) return message.side;
    const sender = String(message.sender || '').trim();
    if (/^\[?(系统消息|系统|system)\]?$/i.test(sender)) return 'system';
    if (!sender || /^\[?(未知|unknown)\]?$/i.test(sender)) return 'unknown';
    if (sender === '我' || sender === session.accountWxid) return 'user';
    if (sender === session.displayName || sender === session.sourceUsername || sender === '对方') return 'assistant';
    if (sender === session.accountDisplayName || /^(me|self|mine)$/i.test(sender)) return 'user';
    // 旧记录的联系人可能已改名，保留当时的称呼，不用另一个人的头像。
    return 'unknown';
  }

  function makeAvatar(side, name, source, useLogo) {
    const initial = Array.from(name)[0] || (side === 'user' ? '我' : '?');
    const avatar = element('span', 'thread-avatar', initial);
    avatar.dataset.tip = name;
    avatar.role = 'img';
    avatar.ariaLabel = name;
    // 微信头像只加载本机的图片数据，不跟随联系人字段中的外部地址。
    if (useLogo || /^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,/i.test(source)) {
      const image = document.createElement('img');
      image.alt = '';
      image.onerror = () => { avatar.textContent = initial; };
      image.src = useLogo ? '../图标.png' : source;
      avatar.replaceChildren(image);
    }
    return avatar;
  }

  function formatTime(value, previous) {
    if (!value) return '';
    const now = new Date(value);
    if (!Number.isFinite(now.getTime())) return String(value);
    const before = previous ? new Date(previous) : null;
    const sameDay = before && before.toDateString() === now.toDateString();
    if (sameDay && now >= before && now - before < 300000) return '';
    const two = n => String(n).padStart(2, '0');
    const time = two(now.getHours()) + ':' + two(now.getMinutes());
    if (sameDay || now.toDateString() === new Date().toDateString()) return time;
    return now.getFullYear() + '年' + (now.getMonth() + 1) + '月' + now.getDate() + '日 ' + time;
  }

  // 只给聊聊中的 AI 正文排版。所有内容通过文本节点写入，不执行 HTML，
  // 也不根据模型输出创建链接、图片或加载外部资源。
  // 已匹配的标记成对排版。仅在还会收到内容的行尾预测未闭合样式，
  // 既不改动原文，也不把半个闭合标记（如 **重点*）当作斜体开头。
  function inlineMarkdown(parent, value, partial = false) {
    const tags = { '**': 'strong', '__': 'strong', '~~': 'del', '*': 'em', '_': 'em' };
    const tokens = /\\([\\*_~#|>\[\]`])|`([^`\n]+)(`|$)|!?\[([^\]\n]{1,256})\]\(([^()\n]{0,1024})(?:\)|$)|\*{1,3}|_{1,3}|~~|[~`\\]/g;
    const parts = [];
    const open = [];
    function format(mark, before, after) {
      const match = open.findIndex(item => item.mark === mark);
      if (match >= 0 && !(mark === '_' && /\w/.test(after))) {
        parts[open[match].index] = { tag: tags[mark] };
        parts.push({ close: true });
        open.length = match;
      } else if (!partial || after) {
        // 单独的、可能还在生成的前缀暂不显示。转义字符和代码不经过这里。
        if (match < 0 && tags[mark] && after && (mark.length > 1 || !/\s/.test(after))
            && !(mark === '_' && /\w/.test(before))
            && !(mark === '*' && /\d/.test(before) && /\d/.test(after))) {
          open.push({ mark, index: parts.length });
        }
        parts.push(mark);
      }
    }
    let start = 0;
    for (const token of value.matchAll(tokens)) {
      const [mark, escaped, code, end, title, url] = token;
      if (token.index > start) parts.push(value.slice(start, token.index));
      start = token.index + mark.length;
      if (escaped) parts.push(escaped);
      else if (code) parts.push(end || partial ? { code } : mark);
      else if (title) {
        if (!mark.endsWith(')')) parts.push(partial ? title : mark);
        else parts.push(mark.startsWith('!') || !url ? title : title + '（' + url + '）');
      } else {
        const before = value[token.index - 1] || '';
        const after = value[start] || '';
        // 粗斜体同时结束时，优先闭合内层。流尾可能还剩第三颗星号没收到。
        const inner = open.at(-1)?.mark;
        if (mark.length === 3) {
          const marks = [mark[0], mark.slice(1)];
          if (inner !== marks[0]) marks.reverse();
          for (const m of marks) format(m, before, after);
        } else if (partial && !after && mark.length === 2 && inner === mark[0] && open.at(-2)?.mark === mark) {
          format(inner, before, after);
        } else format(mark, before, after);
      }
    }
    if (!start) { parent.textContent = value; return; }
    if (start < value.length) parts.push(value.slice(start));
    if (partial) for (const item of open) parts[item.index] = { tag: tags[item.mark] };
    const stack = [parent];
    for (const part of parts) {
      if (typeof part === 'string') stack.at(-1).append(part);
      else if (part.code) stack.at(-1).appendChild(element('code', '', part.code));
      else if (part.close) stack.pop();
      else stack.push(stack.at(-1).appendChild(element(part.tag, '')));
    }
  }

  function tableCells(line) {
    return line.trim().replace(/^\||(?<!\\)\|$/g, '').split(/(?<!\\)\|/).map(v => v.trim());
  }

  function markdownTable(node, lines, i, streaming) {
    if (!lines[i].includes('|')) return 0;
    const labels = tableCells(lines[i]);
    const rule = lines[i + 1] || '';
    const columns = tableCells(rule);
    const complete = columns.length >= 2 && labels.length === columns.length
      && columns.every(c => /^:?-+:?$/.test(c));
    // 表头、对齐线或最后一个单元格可能还没写完。让已收到的内容在原位出现。
    const pending = streaming && i >= lines.length - 2 && /^\s*\|/.test(lines[i]) && /^[\s|:-]*$/.test(rule);
    if (!complete && !pending) return 0;
    if (!labels.some(Boolean)) return i + 1;
    const wrap = element('div', 'chat-table');
    const table = wrap.appendChild(element('table', ''));
    const head = table.appendChild(element('thead', ''));
    const body = table.appendChild(element('tbody', ''));
    function addRow(cells, header, partial) {
      const row = (header ? head : body).appendChild(element('tr', ''));
      cells.forEach((value, index) => {
        const cell = row.appendChild(element(header ? 'th' : 'td', ''));
        if (header) cell.scope = 'col';
        const align = columns[index] || '';
        if (align.endsWith(':')) cell.style.textAlign = align.startsWith(':') ? 'center' : 'right';
        inlineMarkdown(cell, value, partial && index === cells.length - 1);
        if (header) return;
        const percent = /^(\d{1,3}(?:\.\d+)?)\s*[%％]$/.exec(cell.textContent);
        if (percent && Number(percent[1]) <= 100) {
          cell.className = 'chat-percentage';
          const track = cell.appendChild(element('span', 'chat-meter'));
          track.setAttribute('aria-hidden', 'true');
          track.appendChild(element('span', '')).style.width = Number(percent[1]) + '%';
        }
      });
    }
    addRow(labels, true, streaming && i === lines.length - 1);
    let next = i + 2;
    while (next < lines.length && lines[next].includes('|')) {
      const cells = tableCells(lines[next]);
      const partial = streaming && next === lines.length - 1;
      if (cells.length !== columns.length && !(partial && cells.length < columns.length)) break;
      if (!partial || cells.some(Boolean)) addRow(cells, false, partial);
      next++;
    }
    node.appendChild(wrap);
    return next;
  }

  function renderReply(node, text, streaming = false, message = node, policy) {
    // 每个增量都重新解析正文，但让「正在思考」留在 DOM，保持渐变动画连续。
    const thinking = streaming && node.lastElementChild?.classList.contains('chat-thinking') ? node.lastElementChild : null;
    if (thinking) {
      while (node.firstChild !== thinking) node.firstChild.remove();
    } else node.replaceChildren();
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const budget = {used:!!message.charts?.length,policy,
      explicit:policy?.requested && /^\s*[:：]{3}\s*(?:svg|html|flow|cycle|map)/im.test(text)};
    const item = /^\s*(?:[-+*]|(\d{1,9})[.)])\s+(.+)/;
    for (let i = 0; i < lines.length;) {
      const line = lines[i];
      const partial = streaming && i === lines.length - 1;
      if (!line.trim()) { i++; continue; }
      if (typeof ChatMap !== 'undefined') {
        const nextLine = ChatMap.render(node, lines, i, streaming, message, budget);
        if (nextLine > i) { i = nextLine; continue; }
      }
      if (partial && /^\s*(?:#{1,6}|[-+>]|\*{1,3}|_{1,3}|~{1,3}|-{2}|\d{1,9}[.)]|`{1,2})\s*$/.test(line)) break;
      const fence = /^ {0,3}(```|~~~)/.exec(line);
      if (fence) {
        const start = ++i;
        while (i < lines.length && lines[i].trim() !== fence[1]) i++;
        let end = i;
        if (streaming && end === lines.length && end > start && fence[1].startsWith(lines[end - 1].trim())) end--;
        if (end > start || i < lines.length || !streaming) {
          const pre = node.appendChild(element('pre', ''));
          pre.appendChild(element('code', '', lines.slice(start, end).join('\n')));
        }
        i++;
        continue;
      }
      const next = markdownTable(node, lines, i, streaming);
      if (next) { i = next; continue; }
      const heading = /^ {0,3}(#{1,6})\s+(.+)/.exec(line);
      const list = item.exec(line);
      if (list) {
        const ordered = !!list[1];
        const group = node.appendChild(element(ordered ? 'ol' : 'ul', ''));
        if (ordered) group.start = Number(list[1]);
        while (i < lines.length) {
          const match = item.exec(lines[i]);
          if (!match || !!match[1] !== ordered) break;
          inlineMarkdown(group.appendChild(element('li', '')), match[2], streaming && i === lines.length - 1);
          i++;
        }
        continue;
      }
      if (heading) {
        const title = element('h' + Math.min(6, heading[1].length + 2), '');
        inlineMarkdown(title, heading[2], partial);
        node.appendChild(title);
      } else if (/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        node.appendChild(element('hr', ''));
      } else if (/^ {0,3}>/.test(line)) {
        inlineMarkdown(node.appendChild(element('blockquote', '')), line.replace(/^ {0,3}> ?/, ''), partial);
      } else {
        inlineMarkdown(node.appendChild(element('p', '')), line, partial);
      }
      i++;
    }
    if (!streaming && message.charts?.length && typeof SessionCharts!=='undefined') {
      const anchor=node.firstElementChild?.nextSibling || null;
      for (const spec of message.charts.slice(0,2)) {
        const chart=SessionCharts.create(spec);
        if (chart) node.insertBefore(chart,anchor);
      }
    }
    if (thinking) {
      // 只调整正文的顺序，避免中断尾标的 CSS 动画。
      if (node.moveBefore) node.moveBefore(thinking, null);
      else while (thinking.nextSibling) node.insertBefore(thinking.nextSibling, thinking);
    } else if (streaming) node.appendChild(element('span', 'chat-thinking', '正在思考'));
  }

  function makeRow(message, session, mode, separator, policy) {
    const side = getSide(message, session);
    const mine = side === 'user';
    const assistant = side === 'assistant';
    const logo = assistant && mode === 'chat';
    const simulation = assistant && mode === 'echo';
    const name = String(mine ? session.accountDisplayName || '我'
      : logo ? '漩涡' : !assistant ? message.sender || '未知'
      : session.displayName || message.sender || '对方').trim();
    const row = element('article', 'thread-row is-' + side + (message.isTarget ? ' is-target' : ''));
    const stamp = message.timestamp ? new Date(message.timestamp) : null;
    const preciseTime = stamp && Number.isFinite(stamp.getTime())
      ? stamp.toLocaleString('zh-CN', { hour12: false }) : message.timestamp;
    const who = simulation ? name + ' · AI 模拟' : name;
    row.dataset.tip = [who, preciseTime].filter(Boolean).join('  ');
    if (message.ref) row.dataset.ref = message.ref;
    if (message.type) row.dataset.messageType = message.type;
    if (message.subtype) row.dataset.messageSubtype = message.subtype;
    if (side !== 'system') {
      row.appendChild(makeAvatar(side, name, mine ? session.accountAvatar : assistant ? session.avatar : '', logo));
    }

    const pending = message.status === 'streaming' && !message.text;
    const text = String(message.displayText || message.text || (pending && !logo ? '正在输入…' : ''));
    const rich = logo && !message.isNonText;
    const bubble = element(rich ? 'div' : 'p', 'thread-bubble ' + mode + '-message-text', rich ? '' : text);
    if (rich) {
      bubble.className += ' chat-markdown';
      renderReply(bubble, text, message.status === 'streaming', message, policy);
    }
    if (pending) bubble.className += ' is-pending';
    if (message.type==='voip' || message.mediaType==='voip') window.RecordThread.callBubble(bubble,text);
    if (simulation) bubble.ariaLabel = 'AI 模拟回复，' + text;
    if (mine && mode === 'chat' && message.quotes?.length && typeof ChatQuotes !== 'undefined') {
      ChatQuotes.attach(bubble, message.quotes, session);
    }
    const record = mode === 'preview' || mode === 'evidence';
    row.appendChild(record ? window.RecordThread.replyBubble(bubble,text,message.quote) : bubble);

    const notes = [];
    if (side === 'unknown') notes.push(name);
    if (message.truncated) notes.push('内容较长，仅展示开头部分。');
    if (simulation && message.isProactive) notes.push('AI 模拟主动消息');
    if (mode === 'echo' && message.status === 'interrupted') notes.push(assistant ? '回复中断' : '未收到完整回复');
    if (notes.length) row.appendChild(element('small', 'thread-note', notes.join(' · ')));
    if (message.isTarget) row.appendChild(element('span', 'thread-target', '本条依据'));
    if (simulation && text && message.status !== 'streaming') {
      const copy = element('button', 'echo-copy-button', '复制草稿');
      copy.type = 'button';
      copy.dataset.tip = '复制草稿';
      copy.dataset.echoCopyId = String(message.id || '');
      row.appendChild(copy);
    }
    if (separator) row.appendChild(element('time', 'thread-time', separator));
    return row;
  }

  // 流式补字只更新当前气泡，避免重新加载历史头像或打断用户选字。
  const previousRender = new WeakMap();
  function render(target, messages, session, mode) {
    const policyAt=i=>mode==='chat' && messages[i-1]?.role==='user' && typeof ChatInserts!=='undefined'
      ? ChatInserts.intent(messages[i-1].text || '') : undefined;
    const last = messages.at(-1);
    const active = mode === 'chat' || mode === 'echo';
    const cached = previousRender.get(target.lastElementChild);
    const sameView = active && cached?.session === session && cached.first === messages[0];
    const stick = !sameView || target.scrollHeight - target.scrollTop - target.clientHeight < 72;
    if (sameView && last?.status === 'streaming' && cached.last === last && cached.streaming &&
        cached.avatar === session.avatar && cached.selfAvatar === session.accountAvatar &&
        cached.proactive === last.isProactive && target.lastElementChild?.querySelector) {
      const bubble = target.lastElementChild.querySelector('.thread-bubble');
      const text = last.displayText || last.text || (mode === 'chat' ? '' : '正在输入…');
      if (bubble.classList.contains('chat-markdown')) renderReply(bubble, text, true, last, policyAt(messages.length-1));
      else bubble.textContent = text;
      bubble.classList.toggle('is-pending', !last.text);
      if (mode === 'echo') bubble.ariaLabel = 'AI 模拟回复，' + text;
    } else {
      const rows = messages.map((message, i) =>
        makeRow(message, session, mode, formatTime(message.timestamp, messages[i - 1]?.timestamp),policyAt(i)));
      target.replaceChildren(...rows);
      if (active && target.lastElementChild && target.clientHeight) previousRender.set(target.lastElementChild, {
        session, first: messages[0], last, streaming: last?.status === 'streaming',
        avatar: session.avatar, selfAvatar: session.accountAvatar, proactive: last?.isProactive,
      });
    }
    if (mode === 'preview') target.scrollTop = target.scrollHeight;
    if (active && stick) requestAnimationFrame(() => { target.scrollTop = target.scrollHeight; });
  }

  function echoAvatar(session) {
    return makeAvatar('assistant', String(session.displayName || '对方'), session.avatar, false);
  }

  return { render, renderReply, echoAvatar };
})();
