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
    rating:   '/api/v1/skills/Rating',
    myRatings: '/api/v1/skills/get_user_can_rate',
    allTags:  '/api/v1/skills/All_Tags'
  };

  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';

  var $ = function (id) { return document.getElementById(id); };
  var publicId = new URLSearchParams(location.search).get('public_id') || '';
  var detail = null;
  var versions = [];
  var tagSlugByName = {}; // 详情接口给的是标签 name，首页筛选要 slug
  var skillId = null;     // public_id 形如 uuid-4，去掉 uuid- 就是 skills.id
  var RATE_MAX = 9.9;
  var rating = { avg: null, count: 0, picked: null, mine: null };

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
      area.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" id="login-btn">登录</button>';
    }
  }

  /* ---------- 渲染 ---------- */
  function renderMeta(d) {
    var parts = [];
    if (d.category_name) {
      parts.push('<a class="meta-cat" href="market.html?category=' +
        encodeURIComponent(d.category_slug || '') + '">' + escapeHtml(d.category_name) + '</a>');
    }
    if (d.owner_name) parts.push('<span>@' + escapeHtml(d.owner_name) + '</span>');
    parts.push('<span>↓ ' + (d.download_count != null ? d.download_count : 0) + ' 次下载</span>');
    if (d.rating_count > 0) {
      parts.push('<span class="meta-rating">' + Number(d.rating_avg).toFixed(1) +
        ' · ' + d.rating_count + ' 人</span>');
    }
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
        ? 'market.html?tag=' + encodeURIComponent(slug)
        : 'market.html?q=' + encodeURIComponent(t);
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

  /* ---------- 评分 ---------- */
  function skillIdFromPublicId(pid) {
    var m = /^uuid-(\d+)$/.exec(String(pid || ''));
    return m ? parseInt(m[1], 10) : null;
  }

  // 列是 decimal(2,1)，最高 9.9：第 10 颗星按 9.9 提交
  function starScore(n) { return n >= 10 ? RATE_MAX : n; }

  function buildStars() {
    var html = '';
    for (var i = 1; i <= 10; i++) {
      var tip = i === 10 ? '9.9（上限）' : i + ' 分';
      html += '<button type="button" class="star" role="radio" aria-checked="false" data-star="' +
        i + '" aria-label="' + tip + '" title="' + tip + '">★</button>';
    }
    $('star-picker').innerHTML = html;
  }

  function paintStars(filled) {
    var stars = $('star-picker').children;
    for (var i = 0; i < stars.length; i++) {
      stars[i].classList.toggle('is-on', filled != null && i < filled);
      stars[i].setAttribute('aria-checked', filled != null && i === filled - 1 ? 'true' : 'false');
    }
  }

  function paintRatingSummary() {
    var has = rating.count > 0 && rating.avg != null;
    $('rate-avg').textContent = has ? rating.avg.toFixed(1) : '—';
    $('rate-count').textContent = has ? rating.count + ' 人评分' : '暂无评分';
  }

  // 服务端存的是 0.0–9.9 的小数，星条只用来显示，按比例取整后点亮
  function myStarCount() {
    if (rating.mine == null) return null;
    return Math.max(1, Math.min(10, Math.round(rating.mine / RATE_MAX * 10)));
  }

  function currentStars() {
    return rating.picked != null ? rating.picked : myStarCount();
  }

  function paintPickerText() {
    if (rating.picked != null) {
      $('rate-picked').textContent = '你的评分 ' + starScore(rating.picked).toFixed(1);
    } else if (rating.mine != null) {
      $('rate-picked').textContent = '你打了 ' + rating.mine.toFixed(1) + ' 分';
    } else {
      $('rate-picked').textContent = '选择星星打分';
    }
  }

  function renderRating(d) {
    skillId = skillIdFromPublicId(d.public_id || publicId);
    if (!skillId) return; // 不是 uuid-N 形式就不显示评分卡片
    rating.avg = d.rating_avg != null ? Number(d.rating_avg) : 0;
    rating.count = Number(d.rating_count || 0);
    paintRatingSummary();
    $('rating-card').hidden = false;
    loadMyRating();
  }

  function loadMyRating() {
    var token = getToken();
    if (!token || isTokenExpired(token) || !skillId) return;
    fetch(API.myRatings, { headers: { Authorization: 'Bearer ' + token } })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401) {
          clearSession();
          renderAuthArea();
          return;
        }
        if (!r.ok || !r.data) return;
        var list = Array.isArray(r.data) ? r.data : (r.data.result || []);
        var mine = null;
        list.forEach(function (x) {
          if (x && Number(x.skill_id) === skillId) mine = x;
        });
        if (!mine) return; // 没下载过：保持默认提示，提交时后端也会拦
        if (Number(mine.status) === 1) {
          rating.mine = Number(mine.rate);
          paintStars(currentStars());
          paintPickerText();
          $('rate-note').textContent = '已评过，重新提交会覆盖上一次。';
        } else {
          $('rate-note').textContent = '你已经下载过这个技能，选星星就能评分。';
        }
      })
      .catch(function () { /* 拿不到不影响正常打分 */ });
  }

  function pickStar(n) {
    rating.picked = n;
    paintStars(n);
    paintPickerText();
    $('rate-submit').disabled = false;
    $('rate-note').textContent = '一个人只算一条，重新提交会覆盖上一次。';
  }

  function submitRating() {
    if (rating.picked == null || !skillId) return;
    var token = getToken();
    if (!token || isTokenExpired(token)) {
      clearSession();
      renderAuthArea();
      toast('登录后才能评分。');
      goLogin();
      return;
    }
    var btn = $('rate-submit');
    btn.disabled = true;
    btn.textContent = '提交中';
    fetch(API.rating + '?skill_id=' + encodeURIComponent(skillId) +
          '&rate=' + encodeURIComponent(starScore(rating.picked)), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token }
    })
      .then(readApiResponse)
      .then(function (r) {
        if (r.status === 401) {
          clearSession();
          renderAuthArea();
          toast('登录已过期，请重新登录。');
          goLogin();
          return;
        }
        if (!r.ok) {
          var msg = apiError(r.data, '评分没提交上，稍后再试。');
          $('rate-note').textContent = msg;
          toast(escapeHtml(msg));
          return;
        }
        rating.avg = Number(r.data.rating_avg);
        rating.count = Number(r.data.rating_count || rating.count);
        rating.mine = starScore(rating.picked);
        paintRatingSummary();
        if (detail) {
          detail.rating_avg = rating.avg;
          detail.rating_count = rating.count;
          renderMeta(detail);
        }
        $('rate-note').textContent = '已提交，重新选星星可以改分。';
        toast('评分已提交：' + rating.avg.toFixed(1) + ' 分');
      })
      .catch(function () {
        $('rate-note').textContent = '后端没有响应，稍后再试。';
      })
      .then(function () {
        btn.textContent = '提交';
        btn.disabled = rating.picked == null;
      });
  }

  function renderDetail() {
    var d = detail;
    document.title = d.display_name + ' — 技能市';
    $('crumb-name').textContent = d.display_name;
    var crumb = $('crumb-category');
    if (d.category_name) {
      crumb.textContent = d.category_name;
      crumb.href = 'market.html?category=' + encodeURIComponent(d.category_slug || '');
    } else {
      crumb.textContent = '全部技能';
      crumb.href = 'market.html';
    }

    $('d-slug').textContent = d.slug;
    $('d-name').textContent = d.display_name;
    $('d-summary').textContent = d.summary || '';
    renderMeta(d);
    renderRating(d);
    renderTags(d.tags);
    renderReadme(d.readme_html);

    $('detail-loading').hidden = true;
    $('detail-content').hidden = false;
    focusRatingIfNeeded();
  }

  // 从「我的」跳过来时（#rating-card），等详情渲染完再滚到评分卡并闪一下
  function focusRatingIfNeeded() {
    if (location.hash !== '#rating-card') return;
    var card = $('rating-card');
    if (!card || card.hidden) return;
    setTimeout(function () {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('is-flash');
      setTimeout(function () { card.classList.remove('is-flash'); }, 1800);
    }, 80);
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
        if (res.ok) return res.blob();
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
          if (res.status === 500) throw new Error('后端没起或内部出错（HTTP 500）。');
          throw new Error(apiError(data, '下载失败（HTTP ' + res.status + '）。'));
        });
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
        } else if (err && err.name === 'TypeError') {
          toast('后端没起或无法连接，请先启动后端后重试。');
        } else {
          toast('下载失败：' + escapeHtml(err.message || '后端未响应。'));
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

    var picker = $('star-picker');
    picker.addEventListener('mouseover', function (e) {
      var star = e.target.closest('button[data-star]');
      if (star) paintStars(Number(star.dataset.star));
    });
    picker.addEventListener('mouseleave', function () { paintStars(currentStars()); });
    picker.addEventListener('focusin', function (e) {
      var star = e.target.closest('button[data-star]');
      if (star) paintStars(Number(star.dataset.star));
    });
    picker.addEventListener('focusout', function () { paintStars(currentStars()); });
    picker.addEventListener('click', function (e) {
      var star = e.target.closest('button[data-star]');
      if (star) pickStar(Number(star.dataset.star));
    });
    $('rate-submit').addEventListener('click', submitRating);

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
    buildStars();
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
