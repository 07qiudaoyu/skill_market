/* ============================================================
   审核台
   流程：Move_zip 拉取 → Get_all_files 队列 → Read_look_allfiles 文件树
        → Read_one_file 逐文件读 → After_look_files 给结论
   全部接口走 Authorization: Bearer <token>，后端还会校验 developer=1
   ============================================================ */
(function () {
  'use strict';

  var API = {
    pull:    '/api/v1/skills/Move_zip',
    pending: '/api/v1/skills/Get_all_files',
    files:   '/api/v1/skills/Read_look_allfiles',
    file:    '/api/v1/skills/Read_one_file',
    decide:  '/api/v1/skills/After_look_files'
  };

  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';
  var LS_SIDE = 'skm_review_side_';

  var $ = function (id) { return document.getElementById(id); };

  var state = {
    queue: [],
    folder: '',
    files: [],
    visibleFiles: [],
    filePath: '',
    fileContent: '',
    view: 'preview',
    busy: false
  };

  var rejectArmed = false;
  var rejectTimer = null;

  /* ---------- 基础工具 ---------- */
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function apiError(data, fallback) {
    if (data && typeof data.detail === 'string') return data.detail;
    if (data && Array.isArray(data.detail)) {
      return data.detail.map(function (d) { return d.msg || ''; }).join('；');
    }
    return fallback;
  }

  function readApiResponse(res) {
    return res.text().then(function (text) {
      var data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
      return { ok: res.ok, status: res.status, data: data };
    });
  }

  var toastTimer = null;
  function toast(html) {
    var el = $('toast');
    el.innerHTML = html;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  }

  function getToken() { return localStorage.getItem(LS_TOKEN) || ''; }
  function clearSession() {
    localStorage.removeItem(LS_TOKEN);
    localStorage.removeItem(LS_NAME);
  }

  function decodeJwt(token) {
    try {
      var part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      while (part.length % 4) part += '=';
      return JSON.parse(decodeURIComponent(escape(atob(part))));
    } catch (e) { return null; }
  }

  function isTokenExpired(token) {
    var payload = decodeJwt(token);
    return !payload || (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now());
  }

  function authHeaders() {
    return { Authorization: 'Bearer ' + getToken() };
  }

  function gotoLogin() {
    var next = location.pathname + location.search;
    location.replace('index.html?login=1&next=' + encodeURIComponent(next));
  }

  function api(url, options) {
    var opts = options || {};
    opts.headers = Object.assign({}, authHeaders(), opts.headers || {});
    return fetch(url, opts).then(readApiResponse).then(function (r) {
      if (r.status === 401 || r.status === 403) {
        // 权限不足与 token 失效在后端都是 401，用 detail 区分
        var detail = apiError(r.data, '');
        if (/权限不足/.test(detail)) throw new Error('forbidden');
        clearSession();
        gotoLogin();
        throw new Error('auth');
      }
      return r;
    });
  }

  function renderAuthArea() {
    var area = $('auth-area');
    var name = localStorage.getItem(LS_NAME) || '';
    if (name) {
      area.innerHTML = '<span class="auth-name" title="管理员">' + escapeHtml(name) + '</span>' +
        '<button type="button" class="auth-logout" id="logout-btn">退出</button>';
    } else {
      area.innerHTML = '<a class="btn btn-ghost" href="index.html?login=1">登录</a>';
    }
  }

  function guard(title, message) {
    $('review-shell').hidden = true;
    $('guard').hidden = false;
    $('guard-title').textContent = title;
    $('guard-msg').textContent = message;
  }

  /* ---------- 操作记录 ---------- */
  function pushLog(text, warn) {
    var li = document.createElement('li');
    if (warn) li.className = 'is-warn';
    li.innerHTML = '<span class="t">' + new Date().toTimeString().slice(0, 8) + '</span>' +
      escapeHtml(text);
    $('op-log').prepend(li);
    $('log-empty').hidden = true;
  }

  /* ---------- 侧栏收起 ---------- */
  function setCollapsed(side, closed) {
    var rail = $(side === 'left' ? 'rail-left' : 'rail-right');
    var shell = $('review-shell');
    rail.dataset.state = closed ? 'closed' : 'open';
    shell.dataset[side] = closed ? 'closed' : 'open';
    var btn = rail.querySelector('.rail-collapse');
    if (side === 'left') btn.textContent = closed ? '›' : '‹';
    else btn.textContent = closed ? '‹' : '›';
    localStorage.setItem(LS_SIDE + side, closed ? '1' : '0');
  }

  function restoreCollapse() {
    setCollapsed('left', localStorage.getItem(LS_SIDE + 'left') === '1');
    setCollapsed('right', localStorage.getItem(LS_SIDE + 'right') === '1');
  }

  /* ---------- 队列 ---------- */
  function folderParts(folder) {
    var m = /^(\d+)AS(\d+)$/.exec(folder);
    return m ? { skill: m[1], version: m[2] } : { skill: '—', version: '—' };
  }

  function renderQueue() {
    var list = $('queue-list');
    $('queue-count').textContent = state.queue.length;
    $('queue-empty').hidden = state.queue.length > 0;
    list.innerHTML = state.queue.map(function (folder) {
      var p = folderParts(folder);
      return '<li><button type="button" class="queue-item' +
        (folder === state.folder ? ' is-active' : '') + '" data-folder="' +
        escapeHtml(folder) + '">' +
        '<span class="q-id">' + escapeHtml(folder) + '</span>' +
        '<span class="q-sub">技能 ' + p.skill + ' · 版本 ' + p.version + '</span>' +
        '<span class="q-dot" aria-hidden="true"></span>' +
        '</button></li>';
    }).join('');
  }

  function loadQueue(selectFirst) {
    return api(API.pending)
      .then(function (r) {
        if (!r.ok) throw new Error(apiError(r.data, '队列读取失败（HTTP ' + r.status + '）'));
        var raw = Array.isArray(r.data) ? r.data : [];
        var folders = [];
        raw.forEach(function (item) {
          var f = item && typeof item === 'object' ? item.folder : null;
          if (f && folders.indexOf(f) === -1) folders.push(f);
        });
        state.queue = folders;
        if (state.folder && folders.indexOf(state.folder) === -1) clearSelection();
        renderQueue();
        if (selectFirst && !state.folder && folders.length) selectFolder(folders[0]);
      })
      .catch(function (err) {
        if (err.message === 'auth') return;
        if (err.message === 'forbidden') {
          guard('需要管理员权限', '后端拒绝了这次请求：当前账号没有管理员权限。');
          return;
        }
        pushLog('队列读取失败：' + err.message, true);
      });
  }

  /* ---------- 文件树 ---------- */
  function comparePaths(a, b) {
    var pa = String(a.path).split('/');
    var pb = String(b.path).split('/');
    var min = Math.min(pa.length, pb.length);
    for (var i = 0; i < min - 1; i++) {
      if (pa[i] !== pb[i]) return pa[i].localeCompare(pb[i]);
    }
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    if (a.path === 'SKILL.md') return -1;
    if (b.path === 'SKILL.md') return 1;
    return pa[pa.length - 1].localeCompare(pb[pb.length - 1]);
  }

  function renderFiles() {
    var filter = $('file-filter').value.trim().toLowerCase();
    var rows;
    if (filter) {
      state.visibleFiles = state.files
        .filter(function (f) { return f.type === 'file' && f.path.toLowerCase().indexOf(filter) !== -1; });
      rows = state.visibleFiles.map(function (f) {
        return { path: f.path, type: 'file', name: f.path, depth: 0 };
      });
    } else {
      var sorted = state.files.slice().sort(comparePaths);
      rows = sorted.map(function (f) {
        var depth = String(f.path).split('/').length - 1;
        return { path: f.path, type: f.type, name: f.name, depth: depth };
      });
      state.visibleFiles = sorted.filter(function (f) { return f.type === 'file'; });
    }

    var fileCount = state.files.filter(function (f) { return f.type === 'file'; }).length;
    $('file-count').textContent = fileCount;
    if (!state.folder) {
      $('file-empty').hidden = false;
      $('file-empty').textContent = '先选一个待审目录。';
    } else if (!rows.length) {
      $('file-empty').hidden = false;
      $('file-empty').textContent = filter ? '没有匹配的文件。' : '这个目录是空的。';
    } else {
      $('file-empty').hidden = true;
    }

    $('file-tree').innerHTML = rows.map(function (row) {
      var isFile = row.type === 'file';
      return '<li class="tree-row ' + (isFile ? 'is-file' : 'is-dir') +
        (isFile && row.path === state.filePath ? ' is-active' : '') +
        '"' + (isFile ? ' data-path="' + escapeHtml(row.path) + '"' : '') +
        ' style="--depth:' + row.depth + '">' +
        '<span class="t-mark" aria-hidden="true">' + (isFile ? '·' : '▸') + '</span>' +
        '<span class="t-name">' + escapeHtml(row.name) + '</span>' +
        '</li>';
    }).join('');
  }

  /* ---------- 预览 ---------- */
  function resetPreview() {
    $('preview-content').hidden = true;
    $('preview-content').innerHTML = '';
    $('preview-empty').hidden = false;
    $('view-toggle').hidden = true;
    $('preview-path').textContent = state.folder ? '选左侧的文件' : '从左侧选择文件开始读';
  }

  function renderPreviewMessage(title, message) {
    $('preview-empty').hidden = false;
    $('preview-empty').innerHTML = '<strong>' + escapeHtml(title) + '</strong><p>' +
      escapeHtml(message) + '</p>';
    $('preview-content').hidden = true;
  }

  function isMarkdown(path) {
    return /\.(md|markdown|mdx)$/i.test(path);
  }

  function renderPreview() {
    var path = state.filePath;
    var content = state.fileContent;
    var markdown = isMarkdown(path);

    $('preview-empty').hidden = true;
    $('preview-content').hidden = false;
    $('view-toggle').hidden = !markdown;
    $('preview-path').textContent = path;
    $('preview-folder').textContent = state.folder;

    Array.prototype.slice.call($('view-toggle').querySelectorAll('button')).forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.view === state.view);
    });

    if (markdown && state.view === 'preview') {
      $('preview-content').innerHTML = '<div class="prose">' + SKM_MD.render(content) + '</div>';
      return;
    }

    var text = content;
    if (/\.json$/i.test(path)) {
      try { text = JSON.stringify(JSON.parse(content), null, 2); } catch (e) { /* 保留原文方便看错在哪 */ }
    }
    var pre = document.createElement('pre');
    pre.className = 'preview-text';
    pre.textContent = text;
    $('preview-content').innerHTML = '';
    $('preview-content').appendChild(pre);
  }

  function openFile(path) {
    if (!state.folder || !path) return;
    var folder = state.folder;
    state.filePath = path;
    state.view = 'preview';
    renderFiles();
    $('preview-folder').textContent = state.folder;
    $('preview-path').textContent = path;
    $('preview-empty').hidden = false;
    $('preview-empty').innerHTML = '<p class="preview-loading">正在读取 ' + escapeHtml(path) + ' …</p>';
    $('preview-content').hidden = true;

    api(API.file + '?folder=' + encodeURIComponent(state.folder) +
        '&path=' + encodeURIComponent(path))
      .then(function (r) {
        if (state.folder !== folder || state.filePath !== path) return;
        if (!r.ok) {
          renderPreviewMessage('这个文件读不了',
            apiError(r.data, r.status === 415
              ? '不是 UTF-8 文本，浏览器里没法预览。'
              : 'HTTP ' + r.status));
          return;
        }
        if (!r.data || typeof r.data.content !== 'string') {
          renderPreviewMessage('这个文件读不了', apiError(r.data, '后端没有返回文本内容。'));
          return;
        }
        state.fileContent = r.data.content;
        renderPreview();
      })
      .catch(function (err) {
        if (state.folder !== folder || state.filePath !== path) return;
        if (err.message === 'auth' || err.message === 'forbidden') return;
        renderPreviewMessage('读取失败', '后端未响应，稍后重试。');
      });
  }

  /* ---------- 选中一个待审目录 ---------- */
  var drafts = new Map();
  var summary = $('review-summary');
  function showDraft(folder) {
    summary.value = drafts.get(folder) || '';
    $('summary-count').textContent = summary.value.length + ' / 200';
    disarmReject();
    setDecisionEnabled(false);
  }
  summary.oninput = function () {
    drafts.set(state.folder, summary.value);
    $('summary-count').textContent = summary.value.length + ' / 200';
  };

  function clearSelection() {
    showDraft('');
    state.folder = '';
    state.files = [];
    state.visibleFiles = [];
    state.filePath = '';
    state.fileContent = '';
    resetPreview();
    renderFiles();
    renderMeta();
    renderQueue();
    setDecisionEnabled(false);
  }

  function renderMeta() {
    var p = folderParts(state.folder);
    $('meta-folder').textContent = state.folder || '—';
    $('meta-skill').textContent = state.folder ? p.skill : '—';
    $('meta-version').textContent = state.folder ? p.version : '—';
    var fileCount = state.files.filter(function (f) { return f.type === 'file'; }).length;
    $('meta-files').textContent = state.folder ? fileCount + ' 个文件' : '—';
  }

  function setDecisionEnabled(on) {
    on = on && state.files.length > 0;
    summary.disabled = !on || state.busy;
    $('pass-btn').disabled = !on || state.busy;
    $('reject-btn').disabled = !on || state.busy;
  }

  function autoPickFile() {
    var files = state.files.filter(function (f) { return f.type === 'file'; });
    if (!files.length) return;
    var picked = files.find(function (f) { return f.path === 'SKILL.md'; }) || files[0];
    openFile(picked.path);
  }

  function selectFolder(folder) {
    showDraft(folder);
    state.folder = folder;
    state.files = [];
    state.filePath = '';
    state.fileContent = '';
    $('file-filter').value = '';
    resetPreview();
    renderQueue();
    renderMeta();
    renderFiles();
    $('preview-folder').textContent = folder;

    api(API.files + '?folder=' + encodeURIComponent(folder))
      .then(function (r) {
        if (state.folder !== folder) return;
        if (!r.ok) {
          renderPreviewMessage('目录读不了',
            apiError(r.data, '这个目录可能已经被审核掉了，刷新队列看看。'));
          return;
        }
        if (!Array.isArray(r.data)) {
          renderPreviewMessage('目录读不了', apiError(r.data, '后端返回的不是文件列表。'));
          return;
        }
        state.files = r.data;
        renderMeta();
        renderFiles();
        setDecisionEnabled(true);
        autoPickFile();
      })
      .catch(function (err) {
        if (state.folder !== folder) return;
        if (err.message === 'auth' || err.message === 'forbidden') return;
        renderPreviewMessage('目录读不了', '后端未响应，稍后重试。');
      });
  }

  /* ---------- 拉取待审 ---------- */
  function pull() {
    var btn = $('pull-btn');
    if (state.busy) return;
    state.busy = true;
    setDecisionEnabled(false);
    btn.disabled = true;
    btn.textContent = '拉取中…';
    $('pull-note').textContent = '正在准备待审文件。';

    api(API.pull)
      .then(function (r) {
        if (!r.ok) throw new Error(apiError(r.data, 'HTTP ' + r.status));
        var d = r.data || {};
        var moved = d.moved || 0;
        var skipped = (d.skipped || []).length;
        var failed = d.failed || [];

        if (moved) {
          $('pull-note').textContent = '新增 ' + moved + ' 个待审目录：' +
            (d.moved_ids || []).join('、');
          toast('拉取完成：新增 <code>' + moved + '</code> 个待审目录。');
          pushLog('拉取完成，新增 ' + moved + ' 个待审目录');
        } else if (skipped) {
          $('pull-note').textContent = '没有新目录；' + skipped + ' 个已经在队列里。';
          toast('没有新的待审文件，队列里的那些还没审完。');
          pushLog('拉取：没有新目录，' + skipped + ' 个已存在', true);
        } else {
          $('pull-note').textContent = '暂时没有新提交。';
          toast('没有新的待审文件。');
          pushLog('拉取：没有待审版本');
        }

        failed.forEach(function (f) {
          pushLog('解压失败 ' + (f.review_id || '') + '：' + (f.reason || ''), true);
        });

        loadQueue(true);
      })
      .catch(function (err) {
        if (err.message === 'auth' || err.message === 'forbidden') return;
        $('pull-note').textContent = '拉取失败：' + err.message;
        toast('拉取失败：' + escapeHtml(err.message));
        pushLog('拉取失败：' + err.message, true);
      })
      .finally(function () {
        state.busy = false;
        setDecisionEnabled(!!state.folder);
        btn.disabled = false;
        btn.textContent = '拉取新的待审';
      });
  }

  /* ---------- 给结论 ---------- */
  function disarmReject() {
    rejectArmed = false;
    clearTimeout(rejectTimer);
    var btn = $('reject-btn');
    btn.classList.remove('is-confirm');
    btn.textContent = '拒绝并删除';
  }

  function decide(after) {
    if (!state.folder || state.busy || summary.disabled) return;
    var folder = state.folder;
    state.busy = true;
    setDecisionEnabled(false);
    $('decision-note').textContent = after ? '正在发布…' : '正在删除…';

    var params = new URLSearchParams({folder:folder, after:String(after)});
    if (after && summary.value.trim()) params.set('summary', summary.value.trim());
    api(API.decide + '?' + params)
      .then(function (r) {
        if (!r.ok) throw new Error(apiError(r.data, 'HTTP ' + r.status));

        pushLog((after ? '通过 ' : '拒绝 ') + folder, !after);
        toast(after
          ? '已通过 <code>' + escapeHtml(folder) + '</code>，该版本已发布。'
          : '已拒绝 <code>' + escapeHtml(folder) + '</code>，该版本已删除。');

        drafts.delete(folder);
        var index = state.queue.indexOf(folder);
        state.queue = state.queue.filter(function (f) { return f !== folder; });
        clearSelection();
        renderQueue();

        var next = state.queue[Math.min(index, state.queue.length - 1)];
        if (next) selectFolder(next);
        else {
          $('pull-note').textContent = '队列清空了。等下一批上传，或者再点拉取。';
        }

        loadQueue(false);
      })
      .catch(function (err) {
        if (err.message === 'auth' || err.message === 'forbidden') return;
        toast('操作失败：' + escapeHtml(err.message));
        pushLog('操作失败：' + err.message, true);
        setDecisionEnabled(true);
      })
      .finally(function () {
        state.busy = false;
        setDecisionEnabled(!!state.folder);
        $('decision-note').textContent = '通过后所有文件立即公开。拒绝会删除该版本，无法恢复。';
      });
  }

  function armReject() {
    if (!rejectArmed) {
      rejectArmed = true;
      var btn = $('reject-btn');
      btn.classList.add('is-confirm');
      btn.textContent = '再点一次确认拒绝';
      clearTimeout(rejectTimer);
      rejectTimer = setTimeout(disarmReject, 4000);
      return;
    }
    disarmReject();
    decide(false);
  }

  /* ---------- 事件 ---------- */
  function bindEvents() {
    $('pull-btn').addEventListener('click', pull);
    $('queue-refresh').addEventListener('click', function () { loadQueue(false); });

    $('queue-list').addEventListener('click', function (e) {
      var item = e.target.closest('[data-folder]');
      if (!item || state.busy) return;
      selectFolder(item.dataset.folder);
    });

    $('file-tree').addEventListener('click', function (e) {
      var row = e.target.closest('[data-path]');
      if (!row) return;
      if (row.dataset.path !== state.filePath) disarmReject();
      openFile(row.dataset.path);
    });

    $('file-filter').addEventListener('input', renderFiles);

    $('view-toggle').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-view]');
      if (!btn) return;
      state.view = btn.dataset.view;
      renderPreview();
    });

    $('pass-btn').addEventListener('click', function () { decide(true); });
    $('reject-btn').addEventListener('click', armReject);

    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-collapse="left"]')) {
        setCollapsed('left', $('rail-left').dataset.state !== 'closed');
        return;
      }
      if (e.target.closest('[data-collapse="right"]')) {
        setCollapsed('right', $('rail-right').dataset.state !== 'closed');
        return;
      }
      if (e.target.closest('#logout-btn')) {
        clearSession();
        location.href = 'index.html';
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      var tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
          (e.target && e.target.isContentEditable)) return;
      var key = String(e.key).toLowerCase();
      if (!state.folder) return;

      if (key === 'j' || key === 'k') {
        var list = state.visibleFiles;
        if (!list.length) return;
        var i = list.map(function (f) { return f.path; }).indexOf(state.filePath);
        var nextIndex = key === 'j' ? Math.min(i + 1, list.length - 1) : Math.max(i - 1, 0);
        e.preventDefault();
        openFile(list[nextIndex].path);
        return;
      }
      if (key === 'a' && !$('pass-btn').disabled) { e.preventDefault(); decide(true); return; }
      if (key === 'r' && !$('reject-btn').disabled) { e.preventDefault(); armReject(); }
    });
  }

  /* ---------- 启动 ---------- */
  function init() {
    var token = getToken();
    if (!token || isTokenExpired(token)) {
      clearSession();
      gotoLogin();
      return;
    }

    var payload = decodeJwt(token) || {};
    renderAuthArea();

    if (Number(payload.developer) !== 1) {
      guard('需要管理员权限', '当前账号不是管理员，看不到待审文件。换管理员账号登录后再进。');
      return;
    }

    bindEvents();
    restoreCollapse();
    setDecisionEnabled(false);
    loadQueue(true);
  }

  init();
})();
