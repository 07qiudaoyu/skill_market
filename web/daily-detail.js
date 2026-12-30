/* ============================================================
   每日一报 · 详情
   - GET  /api/v1/daily_reports/detail?id=
   - POST /api/v1/daily_reports/like?id=        赞 / 取消赞
   - PUT  /api/v1/daily_reports/content?id=     仅开发者（JWT developer=1）
   游客直接踢回首页登录，next 回跳到本页
   ============================================================ */
(function () {
  'use strict';

  var API = {
    detail: '/api/v1/daily_reports/detail',
    like: '/api/v1/daily_reports/like',
    content: '/api/v1/daily_reports/content'
  };

  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';

  var $ = function (id) { return document.getElementById(id); };
  var reportId = new URLSearchParams(location.search).get('id') || '';
  var detail = null;
  var busy = false;     // 点赞请求进行中，防连点
  var editing = false;
  var saving = false;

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

  function getToken() { return localStorage.getItem(LS_TOKEN) || ''; }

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

  /* 只用来决定是否显示「修改正文」入口，权限仍以后端 403 为准 */
  function isDeveloper() {
    var payload = decodeJwt(getToken());
    return !!payload && Number(payload.developer) === 1;
  }

  function clearSession() {
    localStorage.removeItem(LS_TOKEN);
    localStorage.removeItem(LS_NAME);
  }

  function goLogin() {
    var next = location.pathname + location.search;
    location.replace('index.html?login=1&next=' + encodeURIComponent(next));
  }

  function authFailed() {
    clearSession();
    goLogin();
  }

  var toastTimer = null;
  function toast(html) {
    var el = $('toast');
    el.innerHTML = html;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  }

  function renderAuthArea() {
    var area = $('auth-area');
    var name = localStorage.getItem(LS_NAME) || '';
    if (name) {
      area.innerHTML = '<span class="auth-name" title="已登录">' + escapeHtml(name) + '</span>' +
        '<button type="button" class="auth-logout" id="logout-btn">退出</button>';
    } else {
      area.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" id="login-btn">登录</button>';
    }
  }

  /* ---------- 渲染 ---------- */
  function renderLikeState() {
    var liked = !!detail.liked;
    var count = detail.like_count != null ? detail.like_count : 0;
    var btn = $('like-btn');
    btn.classList.toggle('is-liked', liked);
    btn.setAttribute('aria-pressed', String(liked));
    btn.title = liked ? '再点一次取消点赞' : '点个赞';
    $('like-btn-text').textContent = liked ? '已点赞' : '点赞';
    $('like-count').textContent = count;
    var meta = $('d-like-meta');
    if (meta) meta.textContent = count + ' 人点赞';
  }

  function renderLikers() {
    var names = Array.isArray(detail.likers) ? detail.likers : [];
    $('likers-note').textContent = names.length
      ? names.join('、') + ' 赞了'
      : '还没有人点赞，来做第一个。';
  }

  function renderContent() {
    var raw = String(detail.content == null ? '' : detail.content);
    if (!raw.trim()) {
      $('report-empty').hidden = false;
      $('report-prose').innerHTML = '';
      return;
    }
    $('report-empty').hidden = true;
    $('report-prose').innerHTML = SKM_MD.render(raw);
  }

  function renderDetail() {
    var d = detail;
    document.title = d.title + ' — 每日一报 — 07秋刀鱼';
    $('crumb-title').textContent = d.title;
    $('d-date').textContent = d.report_date;
    $('d-title').textContent = d.title;
    $('d-meta').innerHTML =
      '<span>' + escapeHtml(d.report_date) + '</span>' +
      '<span class="daily-meta-likes" id="d-like-meta"></span>';

    if (!editing) {
      $('report-prose').hidden = false;
      renderContent();
    }
    renderLikeState();
    renderLikers();
    $('edit-open').hidden = !isDeveloper() || editing;

    $('detail-loading').hidden = true;
    $('detail-error').hidden = true;
    $('detail-content').hidden = false;
    $('like-btn').disabled = busy;
  }

  function showError(title, message) {
    $('detail-loading').hidden = true;
    $('detail-content').hidden = true;
    $('detail-error-title').textContent = title;
    $('detail-error-msg').textContent = message;
    $('detail-error').hidden = false;
  }

  /* ---------- 数据 ---------- */
  function fetchDetail() {
    return fetch(API.detail + '?id=' + encodeURIComponent(reportId), {
      headers: { Authorization: 'Bearer ' + getToken() }
    })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401 || r.status === 403) {
          var authErr = new Error('auth');
          authErr.auth = true;
          throw authErr;
        }
        if (!r.ok) {
          var err = new Error(apiError(r.data, r.status === 404 ? '这篇日报不存在。' : 'HTTP ' + r.status));
          err.status = r.status;
          throw err;
        }
        return r.data;
      });
  }

  function loadDetail() {
    return fetchDetail()
      .then(function (data) {
        detail = data;
        renderDetail();
      })
      .catch(function (err) {
        if (err && err.auth) { authFailed(); return; }
        showError(
          err && err.status === 404 ? '这篇日报不存在' : '日报详情没取到',
          err && err.message ? err.message : '后端没有响应，稍后再试。'
        );
      });
  }

  /* ---------- 点赞 ---------- */
  function toggleLike() {
    if (busy || !detail) return;
    busy = true;
    $('like-btn').disabled = true;
    fetch(API.like + '?id=' + encodeURIComponent(reportId), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + getToken() }
    })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401) { authFailed(); return; }
        if (!r.ok) throw new Error(apiError(r.data, '点赞没成功，稍后再试。'));
        detail.liked = !!r.data.liked;
        detail.like_count = Number(r.data.like_count != null ? r.data.like_count : detail.like_count);
        renderLikeState();
        // 点赞接口不返回名单，点完重新 GET 一次详情来刷新 likers
        return fetchDetail()
          .then(function (fresh) {
            detail.likers = fresh.likers;
            renderLikers();
          })
          .catch(function (err) {
            if (err && err.auth) { authFailed(); return; }
            toast('名单没刷新到，重进这一页试试。');
          });
      })
      .catch(function (err) {
        toast(escapeHtml(err && err.message ? err.message : '后端没有响应，稍后再试。'));
      })
      .then(function () {
        busy = false;
        if (detail) $('like-btn').disabled = false;
      });
  }

  /* ---------- 开发者修改正文 ---------- */
  function showEditError(message) {
    $('edit-error').textContent = message;
    $('edit-error').hidden = false;
    $('edit-save').disabled = false;
    $('edit-save').textContent = '保存';
  }

  function openEdit() {
    if (!detail || editing || !isDeveloper()) return;
    editing = true;
    $('edit-error').hidden = true;
    $('edit-content').value = detail.content == null ? '' : detail.content;
    $('edit-open').hidden = true;
    $('report-prose').hidden = true;
    $('report-empty').hidden = true;
    $('report-editor').hidden = false;
    $('edit-save').disabled = false;
    $('edit-save').textContent = '保存';
    $('edit-content').focus();
  }

  function exitEdit() {
    editing = false;
    saving = false;
    $('report-editor').hidden = true;
    $('edit-error').hidden = true;
    $('edit-save').disabled = false;
    $('edit-save').textContent = '保存';
    $('report-prose').hidden = false;
    if (detail) renderContent();
    if (detail) $('edit-open').hidden = !isDeveloper();
  }

  function saveEdit() {
    if (saving || !detail) return;
    var content = $('edit-content').value;
    if (!content.trim()) {
      showEditError('正文不能为空。');
      return;
    }
    saving = true;
    $('edit-error').hidden = true;
    $('edit-save').disabled = true;
    $('edit-save').textContent = '保存中…';
    fetch(API.content + '?id=' + encodeURIComponent(reportId), {
      method: 'PUT',
      headers: {
        Authorization: 'Bearer ' + getToken(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ content: content })
    })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401) { authFailed(); return; }
        if (!r.ok) {
          saving = false;
          showEditError(apiError(r.data, '保存没成功，稍后再试。'));
          return;
        }
        saving = false;
        toast('日报内容修改成功');
        exitEdit();
        loadDetail();
      })
      .catch(function (err) {
        saving = false;
        showEditError(err && err.message ? err.message : '后端没有响应，稍后再试。');
      });
  }

  /* ---------- 事件 ---------- */
  function bindEvents() {
    $('like-btn').addEventListener('click', toggleLike);
    $('edit-open').addEventListener('click', openEdit);
    $('edit-save').addEventListener('click', saveEdit);
    $('edit-cancel').addEventListener('click', exitEdit);

    document.addEventListener('click', function (e) {
      if (e.target.closest('#login-btn')) { goLogin(); return; }
      if (e.target.closest('#logout-btn')) {
        clearSession();
        toast('已退出登录，请重新登录。');
        goLogin();
      }
    });
  }

  /* ---------- 启动 ---------- */
  function init() {
    var token = getToken();
    if (!token || isTokenExpired(token)) {
      clearSession();
      renderAuthArea();
      goLogin();
      return;
    }
    renderAuthArea();
    bindEvents();

    if (!reportId) {
      showError('链接不完整', '这个地址缺少 id，请从「每日一报」列表点进来。');
      return;
    }
    loadDetail();
  }

  init();
})();
