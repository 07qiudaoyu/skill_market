/* ============================================================
   技能详情页
   - GET /api/v1/skills/detail?public_id=
   - GET /api/v1/skills/find_versions?public_id=
   - GET /api/v1/skills/Download_file?id=（Authorization: Bearer）
   登录不在本页做：跳回首页登录，登录成功后按 next 参数回到这里
   ============================================================ */
(function () {
  'use strict';

  var API = {
    detail:   '/api/v1/skills/detail',
    versions: '/api/v1/skills/find_versions',
    download: '/api/v1/skills/Download_file',
    allTags:  '/api/v1/skills/All_Tags'
  };

  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';

  var $ = function (id) { return document.getElementById(id); };
  var publicId = new URLSearchParams(location.search).get('public_id') || '';
  var detail = null;
  var versions = [];
  var tagSlugByName = {}; // 详情接口给的是标签 name，首页筛选要 slug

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

  function formatSize(bytes) {
    if (bytes == null) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }

  function formatDate(iso) {
    return String(iso || '').slice(0, 10) || '—';
  }

  function semverDesc(a, b) {
    var pa = String(a.version).split('.').map(Number);
    var pb = String(b.version).split('.').map(Number);
    for (var i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
    }
    return 0;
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
  function isTokenExpired(token) {
    try {
      var part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var payload = JSON.parse(decodeURIComponent(escape(atob(part))));
      return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now();
    } catch (e) { return true; }
  }
  function clearSession() {
    localStorage.removeItem(LS_TOKEN);
    localStorage.removeItem(LS_NAME);
  }

  function goLogin() {
    var next = location.pathname + location.search;
    location.href = 'index.html?login=1&next=' + encodeURIComponent(next);
  }

  function renderAuthArea() {
    var area = $('auth-area');
    var name = localStorage.getItem(LS_NAME) || '';
    if (name) {
      area.innerHTML = '<span class="auth-name" title="已登录">' + escapeHtml(name) + '</span>' +
        '<button type="button" class="auth-logout" id="logout-btn">退出</button>';
    } else {
      area.innerHTML = '<button type="button" class="btn btn-ghost" id="login-btn">登录</button>';
    }
  }

  /* ---------- 渲染 ---------- */
  function renderMeta(d) {
    var parts = [];
    if (d.category_name) {
      parts.push('<a class="meta-cat" href="index.html?category=' +
        encodeURIComponent(d.category_slug || '') + '">' + escapeHtml(d.category_name) + '</a>');
    }
    if (d.owner_name) parts.push('<span>@' + escapeHtml(d.owner_name) + '</span>');
    parts.push('<span>↓ ' + (d.download_count != null ? d.download_count : 0) + ' 次下载</span>');
    if (d.rating_avg != null) parts.push('<span class="meta-rating">' + Number(d.rating_avg).toFixed(1) + '</span>');
    parts.push('<span>发布于 ' + escapeHtml(formatDate(d.created_at)) + '</span>');
    $('d-meta').innerHTML = parts.join('');
  }

  function renderTags(tags) {
    var wrap = $('d-tags');
    if (!tags || !tags.length) {
      wrap.innerHTML = '';
      $('tags-empty').hidden = false;
      return;
    }
    $('tags-empty').hidden = true;
    wrap.innerHTML = tags.map(function (t) {
      var slug = tagSlugByName[t];
      var href = slug
        ? 'index.html?tag=' + encodeURIComponent(slug)
        : 'index.html?q=' + encodeURIComponent(t);
      return '<a href="' + href + '">' + escapeHtml(t) + '</a>';
    }).join('');
  }

  function loadTagMap() {
    return fetch(API.allTags)
      .then(readApiResponse)
      .then(function (r) {
        if (!r.ok || !Array.isArray(r.data)) return;
        r.data.forEach(function (t) {
          if (t && t.name && t.slug) tagSlugByName[t.name] = t.slug;
        });
      })
      .catch(function () { /* 拿不到就用搜索兜底 */ });
  }

  function renderReadme(raw) {
    var src = String(raw == null ? '' : raw);
    if (!src.trim()) {
      $('readme-empty').hidden = false;
      $('readme-prose').innerHTML = '';
      $('readme-toggle').hidden = true;
      return;
    }
    $('readme-empty').hidden = true;
    $('readme-prose').innerHTML = SKM_MD.render(src);
    $('readme-raw').textContent = src;
    $('readme-toggle').hidden = false;
  }

  function renderVersions() {
    var list = $('version-list');
    if (!versions.length) {
      list.innerHTML = '';
      $('version-empty').hidden = false;
      return;
    }
    $('version-empty').hidden = true;
    list.innerHTML = versions.slice().sort(semverDesc).map(function (v, i) {
      return '<li class="version-item' + (i === 0 ? ' is-latest' : '') + '">' +
        '<div>' +
          '<span class="v-ver">v' + escapeHtml(v.version) + '</span>' +
          '<div class="v-dir">' + escapeHtml(formatDate(v.created_at)) + ' · ' +
            escapeHtml(formatSize(v.size_bytes)) + '</div>' +
        '</div>' +
        '<button type="button" class="dl-link" data-vid="' + escapeHtml(v.id) +
          '" data-fname="' + escapeHtml(v.file_name || '') + '">下载</button>' +
        '</li>';
    }).join('');
  }

  function renderDetail() {
    var d = detail;
    document.title = d.display_name + ' — 技能市';
    $('crumb-name').textContent = d.display_name;
    var crumb = $('crumb-category');
    if (d.category_name) {
      crumb.textContent = d.category_name;
      crumb.href = 'index.html?category=' + encodeURIComponent(d.category_slug || '');
    } else {
      crumb.textContent = '全部技能';
      crumb.href = 'index.html';
    }

    $('d-slug').textContent = d.slug;
    $('d-name').textContent = d.display_name;
    $('d-summary').textContent = d.summary || '';
    renderMeta(d);
    renderTags(d.tags);
    renderReadme(d.readme_html);

    $('detail-loading').hidden = true;
    $('detail-content').hidden = false;
  }

  function showError(title, message) {
    $('detail-loading').hidden = true;
    $('detail-content').hidden = true;
    $('detail-error-title').textContent = title;
    $('detail-error-msg').textContent = message;
    $('detail-error').hidden = false;
  }

  /* ---------- 下载 ---------- */
  function downloadVersion(id, fileName) {
    if (!getToken() || isTokenExpired(getToken())) {
      clearSession();
      renderAuthArea();
      toast('登录后才能下载。');
      goLogin();
      return;
    }
    fetch(API.download + '?id=' + encodeURIComponent(id), {
      headers: { Authorization: 'Bearer ' + getToken() }
    })
      .then(function (res) {
        if (res.status === 401 || res.status === 403) throw new Error('auth');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.blob();
      })
      .then(function (blob) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName || 'skill.zip';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        toast('已开始下载 <code>' + escapeHtml(fileName || 'skill.zip') + '</code>');
      })
      .catch(function (err) {
        if (err.message === 'auth') {
          clearSession();
          renderAuthArea();
          toast('登录已过期，请重新登录。');
          goLogin();
        } else {
          toast('下载失败：后端未响应或文件缺失。');
        }
      });
  }

  function downloadLatest() {
    var latest = versions.slice().sort(semverDesc)[0];
    if (!latest) { toast('这个技能还没有可下载的版本。'); return; }
    downloadVersion(latest.id, latest.file_name);
  }

  /* ---------- 事件 ---------- */
  function bindEvents() {
    $('readme-toggle').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-view]');
      if (!btn) return;
      var isRaw = btn.dataset.view === 'raw';
      Array.prototype.slice.call(this.querySelectorAll('button')).forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
      });
      $('readme-prose').hidden = isRaw;
      $('readme-raw').hidden = !isRaw;
    });

    $('dl-latest').addEventListener('click', downloadLatest);

    $('version-list').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-vid]');
      if (btn) downloadVersion(btn.dataset.vid, btn.dataset.fname);
    });

    document.addEventListener('click', function (e) {
      if (e.target.closest('#login-btn')) { goLogin(); return; }
      if (e.target.closest('#logout-btn')) {
        clearSession();
        renderAuthArea();
        toast('已退出登录。');
      }
    });
  }

  /* ---------- 启动 ---------- */
  function init() {
    if (!publicId) {
      showError('链接不完整', '这个地址缺少 public_id，请从技能市点进来。');
      return;
    }
    if (getToken() && isTokenExpired(getToken())) clearSession();
    renderAuthArea();
    bindEvents();

    fetch(API.detail + '?public_id=' + encodeURIComponent(publicId))
      .then(readApiResponse)
      .then(function (r) {
        if (!r.ok) {
          showError(
            r.status === 404 ? '该技能不存在或尚未发布' : '详情没取到',
            r.status === 404
              ? '它可能还在审核队列里，或者已被移除。'
              : apiError(r.data, '后端返回 HTTP ' + r.status + '，请稍后再试。')
          );
          return;
        }
        detail = r.data;
        renderDetail();
        loadVersions();
        // 标签接口回来后再把标签链接换成 slug，失败则保留搜索兜底
        loadTagMap().then(function () {
          if (detail) renderTags(detail.tags);
        });
      })
      .catch(function () {
        showError('后端没有响应', '确认 FastAPI 已经启动，再刷新这一页。');
      });
  }

  function loadVersions() {
    fetch(API.versions + '?public_id=' + encodeURIComponent(publicId))
      .then(readApiResponse)
      .then(function (r) {
        if (!r.ok) throw new Error('bad');
        versions = (r.data && r.data.versions) || [];
        renderVersions();
        var latest = versions.slice().sort(semverDesc)[0];
        var btn = $('dl-latest');
        if (latest) {
          btn.disabled = false;
          btn.textContent = '下载 v' + latest.version;
        } else {
          btn.disabled = true;
          btn.textContent = '暂无可下载版本';
        }
      })
      .catch(function () {
        $('version-empty').hidden = false;
        $('version-empty').textContent = '版本列表没取到，后端未启动或接口不可用。';
        $('dl-latest').disabled = true;
        $('dl-latest').textContent = '暂无可下载版本';
      });
  }

  init();
})();
