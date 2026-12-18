/* ============================================================
   每日一报 · 列表
   - GET /api/v1/daily_reports/list（Authorization: Bearer）
   - 游客直接踢回首页登录，next 回跳到本页
   - 点一条进 daily-detail.html?id=
   ============================================================ */
(function () {
  'use strict';

  var API = '/api/v1/daily_reports/list';
  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';

  var $ = function (id) { return document.getElementById(id); };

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
    location.replace('index.html?login=1&next=' + encodeURIComponent(next));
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
    fetch(API, { headers: { Authorization: 'Bearer ' + token } })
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

  function bindEvents() {
    document.addEventListener('click', function (e) {
      if (e.target.closest('#daily-retry')) { load(); return; }
      if (e.target.closest('#login-btn')) { goLogin(); return; }
      if (e.target.closest('#logout-btn')) {
        clearSession();
        toast('已退出登录，请重新登录。');
        goLogin();
      }
    });
  }

  function init() {
    renderAuthArea();
    bindEvents();
    load();
  }

  init();
})();
