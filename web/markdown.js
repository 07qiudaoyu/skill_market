/* ============================================================
   技能市 · 轻量 Markdown 渲染
   - 不依赖 CDN：先整体转义，再按块/行内规则生成标签，源头就断了 XSS
   - 后端的 readme_html 有两种历史形态：markdown 原文、
     markdown.markdown() 渲染后的 HTML。这里自动识别，
     HTML 形态走 allowlist 清洗后再插入。
   - 对外：SKM_MD.render(raw) / SKM_MD.markdown(src) / SKM_MD.sanitize(html)
   ============================================================ */
(function (global) {
  'use strict';

  var ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ENTITY[c]; });
  }

  function safeUrl(url, forImage) {
    var u = String(url == null ? '' : url).trim();
    if (/^(javascript|vbscript):/i.test(u)) return '';
    if (/^data:/i.test(u) && !(forImage && /^data:image\//i.test(u))) return '';
    return u;
  }

  /* ---------------- 行内 ---------------- */
  function inline(text) {
    var codes = [];

    // 行内代码先摘出来，避免里面的 * _ 被当成强调
    text = text.replace(/`([^`]+)`/g, function (_, code) {
      codes.push('<code>' + code + '</code>');
      return '\u0000' + (codes.length - 1) + '\u0000';
    });

    // 图片
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
      function (_, alt, src, title) {
        var url = safeUrl(src, true);
        if (!url) return alt;
        return '<img src="' + url + '" alt="' + alt + '"' +
          (title ? ' title="' + title + '"' : '') + ' loading="lazy">';
      });

    // 链接
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
      function (_, label, href, title) {
        var url = safeUrl(href, false);
        if (!url) return label;
        return '<a href="' + url + '" target="_blank" rel="noopener noreferrer"' +
          (title ? ' title="' + title + '"' : '') + '>' + label + '</a>';
      });

    // 强调
    text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    text = text.replace(/(^|[\s（(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    text = text.replace(/(^|[\s（(])_([^_\n]+)_/g, '$1<em>$2</em>');
    text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    text = text.replace(/  \n/g, '<br>\n');

    // 还原行内代码
    text = text.replace(/\u0000(\d+)\u0000/g, function (_, i) { return codes[+i]; });
    return text;
  }

  /* ---------------- 表格 ---------------- */
  function splitRow(line) {
    var s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    return s.split('|').map(function (c) { return c.trim(); });
  }

  function isAlignRow(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
  }

  function alignClass(cell) {
    if (/^:-+:$/.test(cell)) return ' class="align-center"';
    if (/^-+:$/.test(cell)) return ' class="align-right"';
    return '';
  }

  function table(lines, i) {
    var head = splitRow(lines[i]);
    var aligns = splitRow(lines[i + 1]).map(alignClass);
    var body = [];
    var j = i + 2;
    while (j < lines.length && /\|/.test(lines[j]) && lines[j].trim()) {
      body.push(splitRow(lines[j]));
      j++;
    }
    var html = '<div class="md-table-wrap"><table><thead><tr>';
    head.forEach(function (c, k) { html += '<th' + (aligns[k] || '') + '>' + inline(c) + '</th>'; });
    html += '</tr></thead><tbody>';
    body.forEach(function (row) {
      html += '<tr>';
      head.forEach(function (_, k) {
        html += '<td' + (aligns[k] || '') + '>' + inline(row[k] || '') + '</td>';
      });
      html += '</tr>';
    });
    html += '</tbody></table></div>';
    return { html: html, next: j };
  }

  /* ---------------- 列表 ---------------- */
  var RE_UL = /^(\s*)[-*+]\s+(.*)$/;
  var RE_OL = /^(\s*)\d+[.)]\s+(.*)$/;

  function listItem(inner) {
    var task = /^\[([ xX])\]\s+/.exec(inner);
    if (task) {
      return '<li class="task-item"><span class="task-box" aria-hidden="true">' +
        (task[1].toLowerCase() === 'x' ? '✓' : '') + '</span>' +
        '<span>' + inline(inner.replace(/^\[[ xX]\]\s+/, '')) + '</span></li>';
    }
    return '<li>' + inline(inner) + '</li>';
  }

  // 只做一层嵌套：缩进 >= 2 视为子列表，够 README 用了
  function list(lines, i, ordered) {
    var re = ordered ? RE_OL : RE_UL;
    var baseIndent = re.exec(lines[i])[1].length;
    var html = ordered ? '<ol>' : '<ul>';
    var j = i;

    while (j < lines.length) {
      var m = re.exec(lines[j]);
      if (!m || m[1].length < baseIndent) break;

      if (m[1].length > baseIndent) {
        // 子列表：交给递归，再塞进上一个 li
        var sub = list(lines, j, RE_OL.test(lines[j]));
        html = html.replace(/<\/li>$/, sub.html + '</li>');
        j = sub.next;
        continue;
      }

      html += listItem(m[2]);
      j++;

      // 列表项续行（缩进 2 格以上、非新条目）
      while (j < lines.length && /^\s{2,}\S/.test(lines[j]) &&
             !RE_UL.test(lines[j]) && !RE_OL.test(lines[j])) {
        html = html.replace(/<\/li>$/, '<br>' + inline(lines[j].trim()) + '</li>');
        j++;
      }
    }

    html += ordered ? '</ol>' : '</ul>';
    return { html: html, next: j };
  }

  /* ---------------- 块级 ---------------- */
  // 识别开头的 YAML frontmatter：每行都是 key: value / 缩进续行 / 列表项
  function splitFrontmatter(raw) {
    var m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(raw);
    if (!m) return { front: '', body: raw };
    var lines = m[1].split('\n').filter(function (l) { return l.trim(); });
    if (!lines.length) return { front: '', body: raw };
    var isYaml = lines.every(function (l) {
      return /^[A-Za-z0-9_.-]+\s*:/.test(l) || /^\s+/.test(l) || /^-\s/.test(l);
    });
    if (!isYaml) return { front: '', body: raw };
    return { front: m[1], body: raw.slice(m[0].length) };
  }

  function markdown(src) {
    var split = splitFrontmatter(String(src == null ? '' : src).replace(/\r\n?/g, '\n'));
    var text = escapeHtml(split.body);
    var lines = text.split('\n');
    var out = [];
    var i = 0;

    if (split.front) {
      out.push('<pre class="md-frontmatter"><code>' + escapeHtml(split.front) + '</code></pre>');
    }

    while (i < lines.length) {
      var line = lines[i];

      // 空行
      if (!line.trim()) { i++; continue; }

      // 围栏代码块
      var fence = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/.exec(line);
      if (fence) {
        var mark = fence[1];
        var lang = fence[2];
        var buf = [];
        i++;
        while (i < lines.length && !new RegExp('^\\s*' + mark + '\\s*$').test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        i++; // 吃掉结束围栏
        out.push('<pre class="md-code"><code' +
          (lang ? ' class="lang-' + escapeHtml(lang) + '"' : '') + '>' +
          buf.join('\n') + '</code></pre>');
        continue;
      }

      // 标题
      var h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
      if (h) {
        var level = h[1].length;
        out.push('<h' + level + '>' + inline(h[2]) + '</h' + level + '>');
        i++;
        continue;
      }

      // 分隔线
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }

      // 引用
      if (/^\s*&gt;\s?/.test(line)) {
        var quote = [];
        while (i < lines.length && /^\s*&gt;\s?/.test(lines[i])) {
          quote.push(lines[i].replace(/^\s*&gt;\s?/, ''));
          i++;
        }
        out.push('<blockquote>' + markdown(unescape(quote.join('\n'))) + '</blockquote>');
        continue;
      }

      // 表格
      if (/\|/.test(line) && i + 1 < lines.length && isAlignRow(lines[i + 1])) {
        var t = table(lines, i);
        out.push(t.html);
        i = t.next;
        continue;
      }

      // 列表
      if (RE_UL.test(line) || RE_OL.test(line)) {
        var l = list(lines, i, RE_OL.test(line));
        out.push(l.html);
        i = l.next;
        continue;
      }

      // 段落：连续非空行，遇到块级起点就断
      var para = [];
      while (i < lines.length && lines[i].trim()) {
        if (/^\s*(```|~~~)/.test(lines[i])) break;
        if (/^(#{1,6})\s+/.test(lines[i])) break;
        if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])) break;
        if (/^\s*&gt;\s?/.test(lines[i])) break;
        if (RE_UL.test(lines[i]) || RE_OL.test(lines[i])) break;
        if (/\|/.test(lines[i]) && i + 1 < lines.length && isAlignRow(lines[i + 1])) break;
        para.push(lines[i]);
        i++;
      }
      if (para.length) out.push('<p>' + inline(para.join('\n')) + '</p>');
      else i++; // 防御：避免死循环
    }

    return out.join('\n');
  }

  // blockquote 递归时，内容已被转义过一次，先还原再重新转义
  function unescape(s) {
    return String(s)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
  }

  /* ---------------- 已渲染 HTML 的清洗 ---------------- */
  var ALLOWED = {
    p: 1, br: 1, hr: 1, div: 1, span: 1,
    h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    ul: 1, ol: 1, li: 1, dl: 1, dt: 1, dd: 1,
    blockquote: 1, pre: 1, code: 1,
    strong: 1, b: 1, em: 1, i: 1, del: 1, s: 1, u: 1, sub: 1, sup: 1,
    a: 1, img: 1,
    table: 1, thead: 1, tbody: 1, tfoot: 1, tr: 1, th: 1, td: 1, caption: 1,
    details: 1, summary: 1
  };
  var DROP = { script: 1, style: 1, iframe: 1, object: 1, embed: 1, form: 1, input: 1, link: 1, meta: 1 };
  var ATTRS = { href: 1, src: 1, alt: 1, title: 1, class: 1, start: 1, colspan: 1, rowspan: 1, align: 1 };

  function sanitize(html) {
    if (typeof DOMParser === 'undefined') return '';
    var doc = new DOMParser().parseFromString(
      '<div id="__md_root">' + String(html == null ? '' : html) + '</div>', 'text/html');
    var root = doc.getElementById('__md_root');
    if (!root) return '';

    var nodes = Array.prototype.slice.call(root.querySelectorAll('*'));
    nodes.forEach(function (el) {
      var tag = el.tagName.toLowerCase();

      if (DROP[tag]) { el.remove(); return; }

      if (!ALLOWED[tag]) {
        // 未知标签直接拆掉，保留可读文本
        while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
        el.remove();
        return;
      }

      Array.prototype.slice.call(el.attributes).forEach(function (attr) {
        var name = attr.name.toLowerCase();
        var bad = name.indexOf('on') === 0 || name === 'style' || name === 'srcset' || !ATTRS[name];
        if (bad) { el.removeAttribute(attr.name); return; }
        if (name === 'href' || name === 'src') {
          var url = safeUrl(attr.value, tag === 'img');
          if (!url) el.removeAttribute(attr.name);
        }
      });

      if (tag === 'a') {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
      }
    });

    return root.innerHTML;
  }

  /* ---------------- 对外 ---------------- */
  function looksLikeHtml(src) {
    var t = String(src).replace(/^\s+/, '');
    return /^</.test(t) && /<\/[a-z][^>]*>/i.test(t);
  }

  function render(raw) {
    var s = String(raw == null ? '' : raw);
    if (!s.trim()) return '';
    return looksLikeHtml(s) ? sanitize(s) : markdown(s);
  }

  global.SKM_MD = {
    render: render,
    markdown: markdown,
    sanitize: sanitize,
    escapeHtml: escapeHtml
  };
})(window);
