/* ============================================================
   每日一报 · 列表
   - GET  /api/v1/daily_reports/list（Authorization: Bearer）
   - POST /api/v1/daily_reports/create   仅开发者（JWT developer=1）
   - 游客直接踢回首页登录，next 回跳到本页
   - 点一条进 daily-detail.html?id=
   ============================================================ */
(function () {
  'use strict';

  var API = {
    list: '/api/v1/daily_reports/list',
    create: '/api/v1/daily_reports/create'
  };
  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';

  var $ = function (id) { return document.getElementById(id); };
  var creating = false;

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function apiError(payload, fallback) {
    if (payload && typeof payload.detail === 'string') return payload.detail;
    if (payload && Array.isArray(payload.detail)) {
      return payload.detail.map(function (d) { return d.msg || ''; }).join('；');
    }
    return fallback;
  }

  function readApiResponse(res) {
    return res.text().then(function (text) {
      var payload = null;
      try { payload = text ? JSON.parse(text) : null; } catch (e) { payload = null; }
      return { ok: res.ok, status: res.status, data: payload };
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

  /* 只用来决定是否显示「发布日报」入口，权限仍以后端 403 为准 */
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

  function showState(which, message) {
    $('daily-loading').hidden = which !== 'loading';
    $('daily-error').hidden = which !== 'error';
    $('daily-content').hidden = which !== 'content';
    if (which === 'error' && message) $('daily-error-msg').textContent = message;
  }

  function itemHtml(row) {
    var likers = Array.isArray(row.top_likers) ? row.top_likers : [];
    var likersText = likers.length
      ? escapeHtml(likers.join('、')) + ' 赞了'
      : '还没有人点赞';
    return '<li class="daily-item">' +
        '<a class="daily-item-link" href="daily-detail.html?id=' + encodeURIComponent(row.id) + '">' +
          '<div class="daily-item-main">' +
            '<span class="daily-date">' + escapeHtml(row.report_date) + '</span>' +
            '<h2 class="daily-item-title">' + escapeHtml(row.title) + '</h2>' +
          '</div>' +
          '<div class="daily-item-side">' +
            '<span class="daily-like-count">' + Number(row.like_count || 0) + '</span>' +
            '<span class="daily-top-likers">' + likersText + '</span>' +
          '</div>' +
        '</a>' +
      '</li>';
  }

  function render(items) {
    $('daily-list').innerHTML = items.map(itemHtml).join('');
    $('daily-empty').hidden = items.length > 0;
  }

  function load() {
    var token = getToken();
    if (!token || isTokenExpired(token)) {
      clearSession();
      renderAuthArea();
      goLogin();
      return;
    }

    showState('loading');
    fetch(API.list, { headers: { Authorization: 'Bearer ' + token } })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401 || r.status === 403) {
          clearSession();
          goLogin();
          return;
        }
        if (!r.ok) throw new Error(apiError(r.data, 'HTTP ' + r.status));
        var items = r.data && Array.isArray(r.data.items) ? r.data.items : [];
        showState('content');
        render(items);
      })
      .catch(function (err) {
        showState('error', err && err.message ? err.message : '后端没有响应，稍后再试。');
      });
  }

  /* ---------- 发布日报（仅开发者） ---------- */
  function todayStr() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }

  function showCreateError(message) {
    $('create-error').textContent = message;
    $('create-error').hidden = false;
  }

  function resetCreateButton() {
    $('create-submit').disabled = false;
    $('create-submit').textContent = '发布';
  }

  function openCreate() {
    if (!isDeveloper()) return;
    $('create-form').reset();
    $('create-error').hidden = true;
    $('create-date').value = todayStr();
    resetCreateButton();
    $('create-modal').hidden = false;
    $('create-title-input').focus();
  }

  function closeCreate() {
    if (creating) return;
    $('create-modal').hidden = true;
  }

  function submitCreate(e) {
    e.preventDefault();
    if (creating) return;
    var reportDate = $('create-date').value;
    var title = $('create-title-input').value.trim();
    var content = $('create-content').value;
    if (!reportDate) { showCreateError('请选择日期。'); return; }
    if (!title) { showCreateError('标题不能为空。'); return; }
    if (title.length > 100) { showCreateError('标题不能超过 100 个字。'); return; }
    if (!content.trim()) { showCreateError('正文不能为空。'); return; }

    creating = true;
    $('create-error').hidden = true;
    $('create-submit').disabled = true;
    $('create-submit').textContent = '发布中…';

    fetch(API.create, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + getToken(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ report_date: reportDate, title: title, content: content })
    })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401) { authFailed(); return; }
        if (!r.ok) {
          creating = false;
          resetCreateButton();
          showCreateError(apiError(r.data, r.status === 409 ? '该日期的日报已存在。' : '发布没成功，稍后再试。'));
          return;
        }
        creating = false;
        $('create-modal').hidden = true;
        toast('日报发布成功');
        load();
      })
      .catch(function (err) {
        creating = false;
        resetCreateButton();
        showCreateError(err && err.name !== 'TypeError' && err.message
          ? err.message
          : '后端没有响应，稍后再试。');
      });
  }

  function bindEvents() {
    document.addEventListener('click', function (e) {
      if (e.target.closest('#daily-retry')) { load(); return; }
      if (e.target.closest('#login-btn')) { goLogin(); return; }
      if (e.target.closest('#logout-btn')) {
        clearSession();
        toast('已退出登录，请重新登录。');
        goLogin();
        return;
      }
      if (e.target.closest('#create-open')) { openCreate(); return; }
      if (e.target.closest('[data-close-create]')) closeCreate();
    });

    $('create-form').addEventListener('submit', submitCreate);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('create-modal').hidden) closeCreate();
    });
  }

  function init() {
    renderAuthArea();
    bindEvents();
    $('create-open').hidden = !isDeveloper();
    load();
  }

  init();
})();
