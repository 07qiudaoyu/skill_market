/* ============================================================
   我的：下载与评分
   - GET /api/v1/skills/my_download_list（Authorization: Bearer）
   - GET /api/v1/skills/my_rate_list（Authorization: Bearer）
   - 联动：可评分/已评分 → skill.html?public_id=...#rating-card
   ============================================================ */
(function () {
  'use strict';

  var API = {
    downloads: '/api/v1/skills/my_download_list',
    rates: '/api/v1/skills/my_rate_list'
  };

  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';

  var $ = function (id) { return document.getElementById(id); };

  var data = { downloads: [], ratings: [] };
  var activeTab = 'downloads';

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
    // safeNext 只放行以 / 开头的站内路径，用 pathname 而不是相对文件名
    location.href = 'index.html?login=1&next=' + encodeURIComponent(location.pathname);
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
      area.innerHTML = '<button type="button" class="btn btn-ghost" id="login-btn">登录</button>';
    }
  }

  /* ---------- 状态切换 ---------- */
  function showState(which, message) {
    $('my-loading').hidden = which !== 'loading';
    $('my-gate').hidden = which !== 'gate';
    $('my-error').hidden = which !== 'error';
    $('my-content').hidden = which !== 'content';
    if (which === 'error' && message) $('my-error-msg').textContent = message;
  }

  function rateAvgText(row) {
    var avg = row.rating_avg != null ? Number(row.rating_avg) : null;
    var count = Number(row.rating_count || 0);
    if (avg == null || count <= 0) return '<span class="rate-avg is-empty">暂无评分</span>';
    return '<span class="rate-avg">' + avg.toFixed(1) + '<small> · ' + count + ' 人</small></span>';
  }

  function skillHref(publicId) {
    return 'skill.html?public_id=' + encodeURIComponent(publicId || '') + '#rating-card';
  }

  /* ---------- 列表渲染 ---------- */
  function downloadRow(row) {
    var rated = Number(row.rating_status) === 1 && row.my_rate != null;
    var badge = rated
      ? '<span class="rate-badge is-rated">已评 ' + Number(row.my_rate).toFixed(1) + '</span>'
      : '<span class="rate-badge is-open">可评分</span>';
    var action = rated ? '修改评分' : '去评分';

    var meta = [
      '<span class="shelf-slug">' + escapeHtml(row.slug) + '</span>',
      row.category_name ? '<span>' + escapeHtml(row.category_name) + '</span>' : '',
      '<span>下载过 ' + (row.version_count || 1) + ' 个版本</span>',
      row.last_version ? '<span>最近 v' + escapeHtml(row.last_version) + '</span>' : ''
    ].filter(Boolean).join('');

    return '<li class="shelf-item">' +
        '<div class="shelf-main">' +
          '<a class="shelf-name" href="' + escapeHtml(skillHref(row.public_id)) + '">' +
            escapeHtml(row.display_name || row.slug) + '</a>' +
          '<p class="shelf-meta">' + meta + '</p>' +
          (row.summary ? '<p class="shelf-summary">' + escapeHtml(row.summary) + '</p>' : '') +
        '</div>' +
        '<div class="shelf-side">' +
          rateAvgText(row) +
          badge +
          '<a class="btn btn-primary shelf-btn" href="' + escapeHtml(skillHref(row.public_id)) + '">' +
            action + '</a>' +
        '</div>' +
      '</li>';
  }

  function ratingRow(row) {
    var mine = row.my_rate != null ? Number(row.my_rate) : null;
    var meta = [
      '<span class="shelf-slug">' + escapeHtml(row.slug) + '</span>',
      row.category_name ? '<span>' + escapeHtml(row.category_name) + '</span>' : ''
    ].filter(Boolean).join('');

    return '<li class="shelf-item">' +
        '<div class="shelf-main">' +
          '<a class="shelf-name" href="' + escapeHtml(skillHref(row.public_id)) + '">' +
            escapeHtml(row.display_name || row.slug) + '</a>' +
          '<p class="shelf-meta">' + meta + '</p>' +
          (row.summary ? '<p class="shelf-summary">' + escapeHtml(row.summary) + '</p>' : '') +
        '</div>' +
        '<div class="shelf-side">' +
          '<span class="my-score">' + (mine != null ? mine.toFixed(1) : '—') +
            '<small>/9.9</small></span>' +
          rateAvgText(row) +
          '<a class="btn btn-ghost shelf-btn" href="' + escapeHtml(skillHref(row.public_id)) + '">' +
            '修改评分</a>' +
        '</div>' +
      '</li>';
  }

  function render() {
    var downloads = data.downloads || [];
    var ratings = data.ratings || [];

    $('tab-count-downloads').textContent = downloads.length;
    $('tab-count-ratings').textContent = ratings.length;

    $('list-downloads').innerHTML = downloads.map(downloadRow).join('');
    $('empty-downloads').hidden = downloads.length > 0;

    $('list-ratings').innerHTML = ratings.map(ratingRow).join('');
    $('empty-ratings').hidden = ratings.length > 0;

    switchTab(activeTab);
  }

  function switchTab(tab) {
    activeTab = tab === 'ratings' ? 'ratings' : 'downloads';
    var isDownloads = activeTab === 'downloads';

    $('panel-downloads').hidden = !isDownloads;
    $('panel-ratings').hidden = isDownloads;

    Array.prototype.slice.call($('my-tabs').querySelectorAll('button')).forEach(function (btn) {
      var on = btn.dataset.tab === activeTab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', String(on));
    });
  }

  /* ---------- 数据 ---------- */
  function fetchList(url, token) {
    return fetch(url, { headers: { Authorization: 'Bearer ' + token } })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401 || r.status === 403) {
          var err = new Error('auth');
          err.status = r.status;
          throw err;
        }
        if (!r.ok) throw new Error(apiError(r.data, 'HTTP ' + r.status));
        var items = r.data && Array.isArray(r.data.items) ? r.data.items : [];
        return items;
      });
  }

  function load() {
    var token = getToken();
    if (!token || isTokenExpired(token)) {
      clearSession();
      renderAuthArea();
      showState('gate');
      return;
    }

    showState('loading');
    Promise.all([
      fetchList(API.downloads, token),
      fetchList(API.rates, token)
    ])
      .then(function (results) {
        data.downloads = results[0];
        data.ratings = results[1];
        showState('content');
        render();
      })
      .catch(function (err) {
        if (err.message === 'auth') {
          clearSession();
          renderAuthArea();
          showState('gate');
          toast('登录已过期，请重新登录。');
          return;
        }
        showState('error', err.message || '后端没有响应，稍后再试。');
      });
  }

  /* ---------- 事件 ---------- */
  function bindEvents() {
    $('my-tabs').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-tab]');
      if (btn) switchTab(btn.dataset.tab);
    });

    document.addEventListener('click', function (e) {
      if (e.target.closest('#my-login') || e.target.closest('#login-btn')) {
        goLogin();
        return;
      }
      if (e.target.closest('#my-retry')) { load(); return; }
      if (e.target.closest('[data-goto="downloads"]')) { switchTab('downloads'); return; }
      if (e.target.closest('#logout-btn')) {
        clearSession();
        renderAuthArea();
        showState('gate');
        toast('已退出登录。');
      }
    });
  }

  function init() {
    if (getToken() && isTokenExpired(getToken())) clearSession();
    renderAuthArea();
    bindEvents();
    load();
  }

  init();
})();
