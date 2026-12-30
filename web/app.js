/* ============================================================
   07秋刀鱼 Skill 市场 · 首页逻辑
   - 数据优先来自 FastAPI（同源 /api/v1/*），后端不可用时
     自动降级到仓库内真实样例数据
   - 分类/标签：从 All_categories / All_Tags 拉取，
     界面显示中文 name，提交给后端的是 slug
   - 鉴权：上传/下载统一用请求头 Authorization: Bearer <token>；
     不调用 /auth/user_data，登录态由 localStorage + JWT exp 本地判定
   ============================================================ */
(function () {
  'use strict';

  var API = {
    search:         '/api/v1/skills/search',
    playerCount:    '/api/v1/skills/get_all_users_count',
    versions:       '/api/v1/skills/find_versions',
    download:       '/api/v1/skills/Download_file',
    login:          '/api/v1/auth/login',
    register:       '/api/v1/auth/register',
    upload:         '/api/v1/skills/upload_zip',
    github:         '/api/v1/skills/GitHub_post',
    allTags:        '/api/v1/skills/All_Tags',
    allCategories:  '/api/v1/skills/All_categories',
    dailyPreview:   '/api/v1/daily_reports/preview_latest',
    recommend:      '/api/v1/skills/recommend',
    recommendUsage: '/api/v1/skills/recommend_usage'
  };

  var LS_TOKEN = 'skm_token';
  var LS_NAME = 'skm_name';

  /* ---------- 样例数据（与仓库 data/skills、try/*_insert_try.py 对齐） ---------- */
  var SEED = {
    skills: [
      {
        public_id: 'uuid-001',
        slug: 'auto-email-sender',
        display_name: '邮件自动发送工具',
        summary: '根据模板自动发送邮件，支持 SMTP 配置、HTML 模板渲染和附件发送。',
        category_name: 'Web开发',
        category_slug: 'web-dev',
        tags: ['email', 'automation', 'smtp', 'attachment'],
        download_count: 12,
        rating_avg: 4.5,
        created_at: '2026-09-01',
        excerpt: '1. 读取邮件模板和收件人列表。\n2. 通过 SMTP 连接发送邮件。\n3. 支持附件发送。\n4. 记录发送日志。',
        versions: [
          { id: 2, version: '1.1.0', size_bytes: 153600, extract_file_bytes: 129700, file_name: 'auto-email-sender_v1.1.0.zip', created_at: '2026-09-01', founder_name: 'admin' },
          { id: 1, version: '1.0.0', size_bytes: 102400, extract_file_bytes: 92400, file_name: 'auto-email-sender_v1.0.0.zip', created_at: '2026-08-20', founder_name: 'admin' }
        ]
      },
      {
        public_id: 'uuid-002',
        slug: 'daily-report-generator',
        display_name: '日报自动生成器',
        summary: '自动读取数据源并生成 Excel/PDF 格式的日报。',
        category_name: '自动化工具',
        category_slug: 'automation',
        tags: ['report', 'excel', 'pdf', 'automation'],
        download_count: 8,
        rating_avg: 4.0,
        created_at: '2026-08-28',
        excerpt: '1. 连接数据源（数据库/CSV/Excel）。\n2. 按日汇总数据。\n3. 生成 Excel 或 PDF 报告。',
        versions: [
          { id: 3, version: '1.0.0', size_bytes: 204800, extract_file_bytes: 187300, file_name: 'daily-report-generator_v1.0.0.zip', created_at: '2026-08-28', founder_name: 'admin' }
        ]
      },
      {
        public_id: 'uuid-003',
        slug: 'web-data-crawler',
        display_name: '网页数据采集器',
        summary: '输入 URL 自动抓取网页内容并导出为结构化数据。',
        category_name: 'Web开发',
        category_slug: 'web-dev',
        tags: ['crawler', 'api', 'automation'],
        download_count: 25,
        rating_avg: 4.8,
        created_at: '2026-08-25',
        excerpt: '1. 接收目标 URL。\n2. 解析 HTML 内容。\n3. 提取结构化数据。\n4. 导出为 JSON/CSV。',
        versions: [
          { id: 4, version: '1.0.0', size_bytes: 307200, extract_file_bytes: 269800, file_name: 'web-data-crawler_v1.0.0.zip', created_at: '2026-08-25', founder_name: 'admin' }
        ]
      }
    ]
  };

  /* 枚举降级数据（与数据库 categories / tags 表对齐） */
  var ENUM_SEED = {
    categories: [
      { slug: 'web-dev', name: 'Web开发' },
      { slug: 'data-ai', name: '数据与AI' },
      { slug: 'automation', name: '自动化工具' },
      { slug: 'productivity', name: '效率工具' },
      { slug: 'devops', name: '运维与部署' }
    ],
    tags: [
      { slug: 'python', name: 'Python' },
      { slug: 'javascript', name: 'JavaScript' },
      { slug: 'email', name: '邮件' },
      { slug: 'crawler', name: '爬虫' },
      { slug: 'api', name: 'API' },
      { slug: 'ai', name: '人工智能' },
      { slug: 'webhook', name: 'Webhook' },
      { slug: 'report', name: '报表' },
      { slug: 'excel', name: 'Excel' },
      { slug: 'pdf', name: 'PDF' },
      { slug: 'automation', name: '自动化' },
      { slug: 'smtp', name: 'SMTP' },
      { slug: 'attachment', name: '附件' }
    ]
  };

  var state = {
    q: '',
    category: 'all',   // 存 slug，'all' 表示全部
    tag: '',           // 存 slug，'' 表示全部
    sort: 'downloads', // 与「最抢手」标题一致；下拉仍可切回最新/评分
    total: 0,          // 最近一次 search 返回的总数（live 时用于首屏统计）
    source: 'seed',    // 'seed' | 'live'
    liveLocked: false,
    openDrawers: {},
    pendingAction: null, // 游客触发鉴权操作时暂存，登录成功后自动续做
    uploadMode: 'zip'    // 'zip' 本地压缩包 | 'gh' GitHub 仓库导入
  };

  /* 枚举：显示用 name，提交用 slug */
  var enums = {
    categories: [],            // [{slug, name}]
    tags: [],                  // [{slug, name}]
    catNameBySlug: {},
    catSlugByName: {},
    tagNameBySlug: {},
    tagSlugByName: {},
    live: false
  };

  var versionsCache = {};
  var lastItems = [];
  var nextUrl = ''; // 从详情页/审核台跳来登录时，登录成功后回到原页

  var $ = function (id) { return document.getElementById(id); };

  /* ---------- 工具函数 ---------- */
  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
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

  function apiError(data, fallback) {
    if (data && typeof data.detail === 'string') return data.detail;
    if (data && Array.isArray(data.detail)) {
      return data.detail.map(function (d) { return d.msg || ''; }).join('；');
    }
    return fallback;
  }

  /* 未捕获异常时 FastAPI 返回的是纯文本 "Internal Server Error"，不能直接 res.json() */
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
  function getName() { return localStorage.getItem(LS_NAME) || ''; }

  /* 鉴权请求头：后端 header_token 基于 HTTPBearer，读 Authorization: Bearer <token> */
  function authHeaders() {
    var token = getToken();
    return token ? { Authorization: 'Bearer ' + token } : {};
  }

  /* 页面登录状态沿用 JWT 的过期时间，接口权限由后端校验。 */
  function isTokenExpired(token) {
    var payload = decodeJwt(token);
    return !payload || !Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now();
  }

  function clearSession() {
    localStorage.removeItem(LS_TOKEN);
    localStorage.removeItem(LS_NAME);
  }

  /* 只接受站内绝对路径，挡掉 //evil.com 这类跳转 */
  function safeNext(raw) {
    if (!raw) return '';
    if (!/^\/(?!\/)/.test(raw)) return '';
    if (raw.indexOf('\\') !== -1) return '';
    return raw;
  }

  /* 只用于页面的过期时间判断和「审核台」入口显示 */
  function decodeJwt(token) {
    try {
      var part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      while (part.length % 4) part += '=';
      return JSON.parse(decodeURIComponent(escape(atob(part))));
    } catch (e) { return null; }
  }

  function isAdmin() {
    var payload = decodeJwt(getToken());
    return !!payload && Number(payload.developer) === 1;
  }

  /* ---------- 枚举加载（All_categories / All_Tags，失败降级） ---------- */
  function fetchJson(url) {
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    });
  }

  /* ---------- 首屏每日一报入口：游客可见最新一报开头 ---------- */
  function loadDailyPromo() {
    if (!$('daily-promo')) return;
    fetchJson(API.dailyPreview).then(function (data) {
      var item = data && data.item;
      if (!item) return;
      if (Number.isInteger(item.id) && item.id > 0) {
        $('daily-promo').href = 'daily-detail.html?id=' + item.id;
        $('daily-promo').querySelector('.daily-promo-cta').textContent = '读本期 →';
      }
      if (item.report_date) $('daily-promo-date').textContent = item.report_date;
      if (item.title) $('daily-promo-title').textContent = item.title;
      if (item.excerpt) {
        var excerpt = $('daily-promo-excerpt');
        excerpt.textContent = item.excerpt;
        excerpt.hidden = false;
      }
    }).catch(function () { /* 接口不可用时保留默认文案 */ });
  }

  /* ---------- AI 帮你挑 Skill（POST /skills/recommend，需登录） ---------- */
  var aiPickLoading = false;
  var aiPickReqId = 0;
  var AI_PICK_DEFAULT_LIMIT = 20;
  var aiPickUsage = { limit: AI_PICK_DEFAULT_LIMIT, used: 0, remaining: AI_PICK_DEFAULT_LIMIT, resetDate: '' };
  var aiPickUsageKnown = false;
  var aiPickUsageVersion = 0;

  function formatAiPickReset(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return '';
    return Number(m[2]) + ' 月 ' + Number(m[3]) + ' 日重置';
  }

  function renderAiPickUsage() {
    var token = getToken();
    var loggedIn = !!token && !isTokenExpired(token);
    if (!loggedIn) aiPickUsageKnown = false;
    var quota = $('ai-pick-quota');
    if (quota) {
      quota.textContent = loggedIn && aiPickUsageKnown
        ? '本月剩 ' + aiPickUsage.remaining + '/' + aiPickUsage.limit + ' 次'
        : '每月 ' + aiPickUsage.limit + ' 次';
      quota.title = '每个账号每月 ' + aiPickUsage.limit + ' 次机会，每月 1 日重置';
    }
    var note = $('ai-pick-usage-note');
    if (note) {
      var resetText = formatAiPickReset(aiPickUsage.resetDate);
      note.textContent = loggedIn && aiPickUsageKnown
        ? '本月还剩 ' + aiPickUsage.remaining + ' / ' + aiPickUsage.limit + ' 次' +
          (resetText ? ' · ' + resetText : ' · 每月 1 日重置')
        : '每个账号每月 ' + aiPickUsage.limit + ' 次机会 · 每月 1 日重置';
    }
  }

  function applyAiPickUsage(usage) {
    if (!usage || typeof usage !== 'object') return;
    var limit = Number(usage.limit);
    var used = Number(usage.used);
    var remaining = Number(usage.remaining);
    if (!(limit > 0) || !(used >= 0) || !(remaining >= 0)) return;
    aiPickUsage.limit = limit;
    aiPickUsage.used = used;
    aiPickUsage.remaining = remaining;
    if (typeof usage.reset_date === 'string') aiPickUsage.resetDate = usage.reset_date;
    aiPickUsageKnown = true;
    renderAiPickUsage();
  }

  function loadAiPickUsage() {
    renderAiPickUsage();
    if (!$('ai-pick-quota')) return;
    var token = getToken();
    if (!token || isTokenExpired(token)) return;
    var version = ++aiPickUsageVersion;
    fetch(API.recommendUsage, {
      headers: { 'Authorization': 'Bearer ' + token }
    })
      .then(readApiResponse)
      .then(function (r) {
        if (version !== aiPickUsageVersion || !r.ok) return;
        applyAiPickUsage(r.data && r.data.usage);
      })
      .catch(function () {});
  }

  function setAiPickLoading(on) {
    aiPickLoading = on;
    $('ai-pick-submit').disabled = on;
    $('ai-pick-submit').textContent = on ? 'AI 正在挑…' : 'AI 帮我选';
    $('ai-pick-input').disabled = on;
    $('ai-pick-loading').hidden = !on;
  }

  function showAiPickError(message) {
    $('ai-pick-error').textContent = message;
    $('ai-pick-error').hidden = false;
  }

  function openAiPickModal(question) {
    $('ai-pick-question').textContent = '你问：' + question;
    $('ai-pick-error').hidden = true;
    $('ai-pick-results').hidden = true;
    $('ai-pick-list').innerHTML = '';
    openModal('ai-pick-modal');
  }

  function closeAiPickModal() {
    aiPickReqId += 1;
    if (aiPickLoading) setAiPickLoading(false);
    closeModal('ai-pick-modal');
  }

  function aiPickCardHtml(item) {
    var href = 'skill.html?public_id=' + encodeURIComponent(item.public_id || '');
    return '<article class="ai-pick-card">' +
        '<div class="ai-pick-card-head">' +
          '<h3><a href="' + href + '">' + escapeHtml(item.display_name || '未命名技能') + '</a></h3>' +
          '<a class="ai-pick-go" href="' + href + '">看详情 →</a>' +
        '</div>' +
        '<p class="ai-pick-reason"><span>推荐理由</span>' + escapeHtml(item.reason || '') + '</p>' +
        (item.summary ? '<p class="ai-pick-summary">' + escapeHtml(item.summary) + '</p>' : '') +
      '</article>';
  }

  function renderAiPickResult(data) {
    var items = data && Array.isArray(data.items) ? data.items : [];
    var msg = data && typeof data.message === 'string' ? data.message : '';
    var messageEl = $('ai-pick-message');
    var listEl = $('ai-pick-list');
    if (items.length) {
      messageEl.classList.remove('is-empty');
      messageEl.textContent = '为你挑到 ' + items.length + ' 个技能：';
      listEl.innerHTML = items.map(aiPickCardHtml).join('');
    } else {
      messageEl.classList.add('is-empty');
      messageEl.textContent = msg || '没找到合适的技能，可以再说具体点。';
      listEl.innerHTML = '';
    }
    $('ai-pick-results').hidden = false;
  }

  function submitAiPick(rawQuestion) {
    if (aiPickLoading) return;
    var input = $('ai-pick-input');
    var question = String(rawQuestion == null ? input.value : rawQuestion).trim();
    if (!question) { toast('先说说你想让 AI 帮你做什么。'); input.focus(); return; }
    if (question.length > 500) { toast('问题有点长，控制在 500 字以内。'); input.focus(); return; }

    var token = getToken();
    if (!token || isTokenExpired(token)) {
      if (token) {
        clearSession();
        renderAuthArea();
      }
      requireLogin('登录后才能让 AI 帮你挑技能。', function () { submitAiPick(question); });
      return;
    }

    input.value = question;
    openAiPickModal(question);
    setAiPickLoading(true);
    var reqId = ++aiPickReqId;
    aiPickUsageVersion += 1;

    fetch(API.recommend, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ question: question })
    })
      .then(readApiResponse)
      .then(function (r) {
        if (reqId !== aiPickReqId) return;
        if (r.status === 401 || r.status === 403) {
          closeAiPickModal();
          clearSession();
          renderAuthArea();
          requireLogin('登录已过期，请重新登录。', function () { submitAiPick(question); });
          return;
        }
        setAiPickLoading(false);
        if (!r.ok) {
          showAiPickError(apiError(r.data,
            r.status === 422 ? '问题不能为空，也不能超过 500 字。' :
            r.status === 429 ? '这个月的推荐次数用完了，下个月再来。' :
            'AI 没接住这个问题，稍后再试。'));
          if (r.status === 429) loadAiPickUsage();
          return;
        }
        applyAiPickUsage(r.data && r.data.usage);
        renderAiPickResult(r.data);
      })
      .catch(function (err) {
        if (reqId !== aiPickReqId) return;
        setAiPickLoading(false);
        showAiPickError(err && err.name === 'TypeError'
          ? '后端没起或无法连接，稍后再试。'
          : 'AI 没接住这个问题，稍后再试。');
      });
  }

  function applyEnums(categories, tags, live) {
    enums.categories = categories;
    enums.tags = tags;
    enums.live = live;
    enums.catNameBySlug = {};
    enums.catSlugByName = {};
    categories.forEach(function (c) {
      enums.catNameBySlug[c.slug] = c.name;
      enums.catSlugByName[c.name] = c.slug;
    });
    enums.tagNameBySlug = {};
    enums.tagSlugByName = {};
    tags.forEach(function (t) {
      enums.tagNameBySlug[t.slug] = t.name;
      enums.tagSlugByName[t.name] = t.slug;
    });
  }

  function loadEnums() {
    return Promise.all([
      fetchJson(API.allCategories),
      fetchJson(API.allTags)
    ])
      .then(function (results) {
        var cats = Array.isArray(results[0]) && results[0].length
          ? results[0].map(function (c) { return { slug: c.slug, name: c.name }; })
          : ENUM_SEED.categories;
        var tags = Array.isArray(results[1]) && results[1].length
          ? results[1].map(function (t) { return { slug: t.slug, name: t.name }; })
          : ENUM_SEED.tags;
        applyEnums(cats, tags, true);
      })
      .catch(function () {
        applyEnums(ENUM_SEED.categories, ENUM_SEED.tags, false);
      });
  }

  /* ---------- 数据获取 ---------- */
  function fetchLiveItems() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category); // slug
    if (state.tag) params.set('tags', state.tag);                        // slug
    params.set('sort', state.sort);
    params.set('page', '1');
    params.set('size', '50');

    return fetchJson(API.search + '?' + params.toString())
      .then(function (data) {
        if (!data || !Array.isArray(data.items)) throw new Error('bad payload');
        state.total = typeof data.total === 'number' ? data.total : data.items.length;
        return data.items;
      });
  }

  function fetchVersions(publicId) {
    if (versionsCache[publicId]) return Promise.resolve(versionsCache[publicId]);
    return fetchJson(API.versions + '?public_id=' + encodeURIComponent(publicId))
      .then(function (data) {
        var versions = (data && data.versions) || [];
        versionsCache[publicId] = versions;
        return versions;
      });
  }

  function seedItems() {
    var q = state.q.trim().toLowerCase();
    var list = SEED.skills.filter(function (s) {
      if (state.category !== 'all' && s.category_slug !== state.category) return false;
      if (state.tag && (s.tags || []).indexOf(state.tag) === -1) return false;
      if (q) {
        var hay = [s.display_name, s.slug, s.summary, (s.tags || []).join(' ')]
          .join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      if (state.sort === 'downloads') return b.download_count - a.download_count;
      if (state.sort === 'rating') return b.rating_avg - a.rating_avg;
      return String(b.created_at).localeCompare(String(a.created_at));
    });
    return list;
  }

  /* ---------- 渲染：分类 chips + 标签下拉（显示 name，提交 slug） ---------- */
  function renderFilterSelects() {
    var chips = $('filter-chips');
    if (chips) {
      chips.innerHTML =
        '<button type="button" class="chip' + (state.category === 'all' ? ' active' : '') + '" data-cat="all">全部</button>' +
        enums.categories.map(function (c) {
          return '<button type="button" class="chip' + (state.category === c.slug ? ' active' : '') +
            '" data-cat="' + escapeHtml(c.slug) + '" role="tab" aria-selected="' +
            (state.category === c.slug) + '">' + escapeHtml(c.name) + '</button>';
        }).join('');
    }

    var tag = $('filter-tag');
    tag.innerHTML = '<option value="">全部标签</option>' +
      enums.tags.map(function (t) {
        return '<option value="' + escapeHtml(t.slug) + '">' + escapeHtml(t.name) + '</option>';
      }).join('');
    tag.value = state.tag;
  }

  function renderActiveFilter() {
    var el = $('active-filter');
    if (!state.q && !state.tag && state.category === 'all') {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    var label = [];
    if (state.q) label.push('“' + state.q + '”');
    if (state.category !== 'all') {
      label.push(enums.catNameBySlug[state.category] || state.category);
    }
    if (state.tag) label.push('#' + (enums.tagNameBySlug[state.tag] || state.tag));
    el.innerHTML = '筛选：' + escapeHtml(label.join(' ')) +
      ' <button type="button" id="filter-clear" aria-label="清除筛选">×</button>';
    el.hidden = false;
  }

  var lastStats = {};
  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function animateStat(id, value) {
    var el = $(id);
    if (!el || lastStats[id] === value) return;
    lastStats[id] = value;
    var from = parseInt(String(el.textContent).replace(/[^\d]/g, ''), 10) || 0;
    if (prefersReducedMotion() || from === value) { el.textContent = value; return; }
    var start = performance.now();
    var dur = 520;
    function step(now) {
      var t = Math.min(1, (now - start) / dur);
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(from + (value - from) * eased);
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
    setTimeout(function () { el.textContent = value; }, dur + 120);
  }

  // 注册人数独立于卡带搜索。取不到数字时不展示示例值。
  var playerCountRequest = 0;
  function loadPlayerCount() {
    var request = ++playerCountRequest;
    fetchJson(API.playerCount).then(function (data) {
      if (request !== playerCountRequest) return;
      var valid = data && Number.isSafeInteger(data.count) && data.count >= 0;
      $('players').hidden = !valid;
      if (valid) animateStat('player-count', data.count);
    }).catch(function () {
      if (request === playerCountRequest) $('players').hidden = true;
    });
  }

  function renderStats(items) {
    var live = state.source === 'live';
    var skillCount = live ? (state.total || items.length) : SEED.skills.length;
    animateStat('stat-skills', skillCount);
    animateStat('stat-cats', enums.categories.length);
    animateStat('stat-tags', enums.tags.length);
    $('source-badge').textContent = live ? '后端在线' : '示例数据';
    $('source-badge').classList.toggle('is-live', live);
    $('footer-source').textContent = live ? '后端 API' : '示例数据';
  }

  function catSlugOf(s) {
    return s.category_slug || enums.catSlugByName[s.category_name] || '';
  }

  /* 卡片标签：live 数据里是 name，种子数据里是 slug，统一换算 */
  function tagChip(t) {
    var display = state.source === 'live' ? t : (enums.tagNameBySlug[t] || t);
    var slug = state.source === 'live' ? (enums.tagSlugByName[t] || t) : t;
    return '<button type="button" class="card-tag" data-tagslug="' + escapeHtml(slug) + '">' +
      escapeHtml(display) + '</button>';
  }

  function cardHtml(s, index) {
    var versions = s.versions || versionsCache[s.public_id] || [];
    var latest = versions.slice().sort(semverDesc)[0];
    var verLabel = latest ? latest.version : '';
    var tags = (s.tags || []).map(tagChip).join('');
    var rating = s.rating_avg != null
      ? '<span class="skill-rating">★ ' + Number(s.rating_avg).toFixed(1) + '</span>'
      : '';
    var drawer = state.openDrawers[s.public_id]
      ? '<div class="version-drawer" data-drawer="' + escapeHtml(s.public_id) + '">' +
        '<p class="drawer-loading">正在取版本列表…</p></div>'
      : '';

    var detailHref = 'skill.html?public_id=' + encodeURIComponent(s.public_id);
    return (
      '<article class="skill-card" data-public-id="' + escapeHtml(s.public_id) +
        '" data-cat="' + escapeHtml(catSlugOf(s)) + '">' +
        '<div class="skill-top">' +
          '<button class="insert-cart" type="button" aria-pressed="false" aria-label="载入 ' + escapeHtml(s.display_name) + '">' +
            '<canvas width="20" height="16"></canvas><span><small>NO. ' + String(index+1).padStart(2,'0') +
            ' / ' + escapeHtml(s.category_name || '技能') + '</small><strong>' + escapeHtml(s.display_name) + '</strong></span></button>' +
          (verLabel ? '<span class="card-version skill-price free">v' + escapeHtml(verLabel) + '</span>' : '') +
        '</div>' +

        '<p>' + escapeHtml(s.summary) + '</p>' +
        (tags ? '<div class="skill-tags">' + tags + '</div>' : '') +
        '<div class="skill-meta">' +
          (s.category_name ? '<span class="skill-cat">' + escapeHtml(s.category_name) + '</span>' : '') +
          rating +
          '<span class="skill-date">' + escapeHtml(formatDate(s.created_at)) + '</span>' +
          '<span class="skill-installs">↓ ' + (s.download_count != null ? s.download_count : '—') + ' 下载</span>' +
        '</div>' +
        '<div class="card-actions">' +
          '<button type="button" class="btn btn-primary btn-sm" data-dl="' + escapeHtml(s.public_id) + '">' +
            (verLabel ? '下载 v' + escapeHtml(verLabel) : '下载最新版') + '</button>' +
          '<button type="button" class="versions-toggle btn btn-ghost btn-sm" data-ver="' + escapeHtml(s.public_id) + '">' +
            '全部版本' + (versions.length ? '（' + versions.length + '）' : '') + '</button>' +
          '<a class="card-detail" href="' + detailHref + '">详情 →</a>' +
        '</div>' +
        drawer +
      '</article>'
    );
  }

  function renderItems(items) {
    lastItems = items;
    var grid = $('skill-grid');
    $('empty-state').hidden = items.length > 0;
    grid.innerHTML = items.map(cardHtml).join('');
    SkillArcade.load(items, state.source === 'live', requireLogin);
    if (state.q || state.category !== 'all' || state.tag) {
      SkillArcade.filters(true);
    }
    var total = state.source === 'live' && state.total ? state.total : items.length;
    $('grid-count').textContent = '/ ' + total;
    renderStats(items);
    renderActiveFilter();

    Object.keys(state.openDrawers).forEach(function (pid) {
      var s = items.filter(function (x) { return x.public_id === pid; })[0];
      if (s) fillDrawer(s);
    });

    if (state.source === 'live') hydrateVersions(items);
  }

  function hydrateVersions(items) {
    items.forEach(function (s) {
      fetchVersions(s.public_id)
        .then(function (versions) {
          if (!versions.length) return;
          var card = document.querySelector(
            '.skill-card[data-public-id="' + CSS.escape(s.public_id) + '"]');
          if (!card) return;
          var top = card.querySelector('.skill-top');
          if (top && !top.querySelector('.card-version')) {
            var latest = versions.slice().sort(semverDesc)[0];
            var pill = document.createElement('span');
            pill.className = 'card-version skill-price free';
            pill.textContent = 'v' + latest.version;
            top.appendChild(pill);
          }
          var btn = card.querySelector('[data-dl]');
          if (btn) btn.textContent = '下载 v' + versions.slice().sort(semverDesc)[0].version;
          var toggle = card.querySelector('.versions-toggle');
          if (toggle && !toggle.textContent.match(/（/)) {
            toggle.textContent = '全部版本（' + versions.length + '）';
          }
        })
        .catch(function () { /* 静默，点击时再提示 */ });
    });
  }

  function refresh() {
    if (state.liveLocked) {
      state.source = 'seed';
      renderItems(seedItems());
      return;
    }
    fetchLiveItems()
      .then(function (items) {
        state.source = 'live';
        renderItems(items);
      })
      .catch(function () {
        state.liveLocked = true;
        state.source = 'seed';
        renderItems(seedItems());
      });
  }

  /* ---------- 版本抽屉 ---------- */
  function drawerTable(versions) {
    var rows = versions.slice().sort(semverDesc).map(function (v, i) {
      return (
        '<tr>' +
          '<td class="' + (i === 0 ? 'ver-latest' : '') + '">v' + escapeHtml(v.version) + '</td>' +
          '<td>' + escapeHtml(formatSize(v.size_bytes)) + '</td>' +
          '<td>' + (v.extract_file_bytes != null ? escapeHtml(formatSize(v.extract_file_bytes)) : '—') + '</td>' +
          '<td>' + escapeHtml(v.founder_name || '—') + '</td>' +
          '<td>' + escapeHtml(formatDate(v.created_at)) + '</td>' +
          '<td><button type="button" class="dl-link" data-dlid="' + escapeHtml(v.id) +
            '" data-fname="' + escapeHtml(v.file_name || '') + '">下载 zip</button></td>' +
        '</tr>'
      );
    });
    return (
      '<table>' +
        '<thead><tr><th>版本</th><th>压缩包</th><th>解压后</th><th>上传者</th><th>发布日期</th><th></th></tr></thead>' +
        '<tbody>' + rows.join('') + '</tbody>' +
      '</table>'
    );
  }

  function fillDrawer(skill) {
    var drawer = document.querySelector('[data-drawer="' + CSS.escape(skill.public_id) + '"]');
    if (!drawer) return;
    var seedVersions = skill.versions || versionsCache[skill.public_id];
    if (state.source === 'seed' && seedVersions) {
      drawer.innerHTML = drawerTable(seedVersions);
      return;
    }
    fetchVersions(skill.public_id)
      .then(function (versions) {
        if (!versions.length) throw new Error('empty');
        drawer.innerHTML = drawerTable(versions);
      })
      .catch(function () {
        drawer.innerHTML = '<p class="drawer-loading">版本列表拿不到 —— 后端未启动或接口不可用。</p>';
      });
  }

  function toggleDrawer(pid) {
    var skill = lastItems.filter(function (x) { return x.public_id === pid; })[0] ||
      SEED.skills.filter(function (x) { return x.public_id === pid; })[0];
    if (state.openDrawers[pid]) delete state.openDrawers[pid];
    else state.openDrawers[pid] = true;
    renderItems(state.source === 'live' ? lastItems : seedItems());
    if (state.openDrawers[pid] && skill) fillDrawer(skill);
  }

  /* ---------- 下载（Download_file 走 Authorization 请求头） ---------- */
  function requireLogin(message, retry) {
    state.pendingAction = typeof retry === 'function' ? retry : null;
    toast(escapeHtml(message));
    switchAuthTab('login');
    openModal('auth-modal');
  }

  function downloadZip(id, fileName) {
    if (!getToken()) {
      requireLogin('登录后才能下载技能。', function () { downloadZip(id, fileName); });
      return;
    }
    var url = API.download + '?id=' + encodeURIComponent(id);
    fetch(url, { headers: authHeaders() })
      .then(function (res) {
        // 未带 header 时 HTTPBearer 直接 403，token 无效时 header_token 返回 401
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
          requireLogin('登录已过期或 token 无效，请重新登录。');
        } else if (err && err.name === 'TypeError') {
          toast('后端没起或无法连接，请先启动后端后重试。');
        } else {
          toast('下载失败：' + escapeHtml(err.message || '后端未响应。'));
        }
      });
  }

  function downloadLatest(pid) {
    var skill = lastItems.filter(function (x) { return x.public_id === pid; })[0];
    var latest = skill && (skill.versions || versionsCache[pid] || []).slice().sort(semverDesc)[0];
    if (latest && latest.id != null) {
      downloadZip(latest.id, latest.file_name);
      return;
    }
    fetchVersions(pid)
      .then(function (versions) {
        var v = versions.slice().sort(semverDesc)[0];
        if (v && v.id != null) downloadZip(v.id, v.file_name);
        else toast('该技能暂时没有可下载的版本。');
      })
      .catch(function () {
        toast('后端未响应，暂时无法下载。');
      });
  }

  /* ---------- 登录区 ---------- */
  var expiryTimer;
  function renderAuthArea() {
    clearTimeout(expiryTimer);
    var token = getToken();
    if (token && isTokenExpired(token)) {
      clearSession();
      token = '';
    }
    if (token) {
      var remaining = decodeJwt(token).exp * 1000 - Date.now();
      expiryTimer = setTimeout(renderAuthArea, Math.min(remaining, 2147483647));
    }
    SkillArcade.setPower(!!token);
    var area = $('auth-area');
    var name = token && (getName() || '玩家');
    var myLink = '<a class="top-link" href="my.html">我的</a>';
    if (name) {
      area.innerHTML = (isAdmin() ? '<a class="top-link admin-link" href="review.html">审核台</a>' : '') +
        myLink +
        '<span class="auth-name" title="已登录">' + escapeHtml(name) + '</span>' +
        '<button type="button" class="auth-logout" id="logout-btn">退出</button>';
    } else {
      area.innerHTML = myLink + '<button type="button" class="btn btn-ghost btn-sm" id="login-btn">登录</button>';
    }
    loadAiPickUsage();
  }

  function openModal(id) { $(id).hidden = false; }
  function closeModal(id) {
    $(id).hidden = true;
    // 关掉登录弹窗即放弃这次待续动作，避免之后被动触发
    if (id === 'auth-modal') state.pendingAction = null;
  }

  function openWhyPanel() {
    var panel = $('why-panel');
    var trigger = $('why-trigger');
    if (!panel || !trigger) return;
    panel.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
  }

  function closeWhyPanel() {
    var panel = $('why-panel');
    var trigger = $('why-trigger');
    if (!panel || !trigger || panel.hidden) return;
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  function toggleWhyPanel() {
    var panel = $('why-panel');
    if (!panel) return;
    if (panel.hidden) openWhyPanel(); else closeWhyPanel();
  }

  function switchAuthTab(which) {
    var isLogin = which === 'login';
    $('auth-title').textContent = isLogin ? '登录 Skill 市场' : '注册 Skill 市场';
    $('tab-login').classList.toggle('is-active', isLogin);
    $('tab-register').classList.toggle('is-active', !isLogin);
    $('tab-login').setAttribute('aria-selected', String(isLogin));
    $('tab-register').setAttribute('aria-selected', String(!isLogin));
    $('login-form').hidden = !isLogin;
    $('register-form').hidden = isLogin;
    $('login-error').hidden = true;
    $('register-error').hidden = true;
  }

  function showError(id, message) {
    var el = $(id);
    el.textContent = message;
    el.hidden = false;
  }

  function handleLogin(e) {
    e.preventDefault();
    $('login-error').hidden = true;
    fetch(API.login, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: $('login-email').value.trim(),
        password: $('login-password').value
      })
    })
      .then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(apiError(r.data, '登录失败，请检查邮箱和密码。'));
        localStorage.setItem(LS_TOKEN, r.data.token || '');
        localStorage.setItem(LS_NAME, r.data.name || '');
        var pending = state.pendingAction;
        state.pendingAction = null;
        renderAuthArea();
        closeModal('auth-modal');
        $('login-password').value = '';
        if (nextUrl) { location.href = nextUrl; return; }
        if (pending) {
          toast('登录成功。');
          pending();
          return;
        }
        toast('登录成功，街机已启动。');
      })
      .catch(function (err) {
        showError('login-error', err.message || '登录失败，后端未响应。');
      });
  }

  function handleRegister(e) {
    e.preventDefault();
    $('register-error').hidden = true;
    fetch(API.register, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: $('reg-email').value.trim(),
        name: $('reg-name').value.trim(),
        password: $('reg-password').value
      })
    })
      .then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
      .then(function (r) {
        if (!r.ok) throw new Error(apiError(r.data, '注册失败。'));
        loadPlayerCount();
        toast('注册成功，请登录。');
        switchAuthTab('login');
        $('login-email').value = $('reg-email').value;
        $('login-password').focus();
      })
      .catch(function (err) {
        showError('register-error', err.message || '注册失败，后端未响应。');
      });
  }

  /* ---------- 上传：spec 对照表 ---------- */
  function renderUploadEnums() {
    // slug↔name 对照表（为上传者打包 skill.json 服务；zip 与 GitHub 两个表单共用）
    var catRows = enums.categories.map(function (c) {
      return '<tr><td>' + escapeHtml(c.name) + '</td><td><code>' + escapeHtml(c.slug) + '</code></td></tr>';
    }).join('');
    var tagRows = enums.tags.map(function (t) {
      return '<tr><td>' + escapeHtml(t.name) + '</td><td><code>' + escapeHtml(t.slug) + '</code></td></tr>';
    }).join('');
    ['spec-categories-tbody', 'gh-spec-categories-tbody'].forEach(function (id) {
      var el = $(id);
      if (el) el.innerHTML = catRows;
    });
    ['spec-tags-tbody', 'gh-spec-tags-tbody'].forEach(function (id) {
      var el = $(id);
      if (el) el.innerHTML = tagRows;
    });
  }

  function toggleSpecBox(toggleId, bodyId) {
    var body = $(bodyId);
    var willOpen = body.hidden;
    body.hidden = !willOpen;
    $(toggleId).setAttribute('aria-expanded', String(willOpen));
  }

  /* ---------- 发布方式：上传 zip / 从 GitHub 导入 ---------- */
  function switchUploadMode(mode) {
    var isGh = mode === 'gh';
    state.uploadMode = isGh ? 'gh' : 'zip';
    $('upload-form').hidden = isGh;
    $('github-form').hidden = !isGh;
    $('mode-tab-zip').classList.toggle('is-active', !isGh);
    $('mode-tab-gh').classList.toggle('is-active', isGh);
    $('mode-tab-zip').setAttribute('aria-selected', String(!isGh));
    $('mode-tab-gh').setAttribute('aria-selected', String(isGh));
    $('upload-title').textContent = isGh ? '从 GitHub 导入' : '上传技能';
    $('upload-error').hidden = true;
    $('gh-error').hidden = true;
  }

  function openUpload() {
    if (!getToken()) {
      requireLogin('登录后才能发布技能。', openUpload);
      return;
    }
    renderUploadEnums();
    switchUploadMode(state.uploadMode);
    openModal('upload-modal');
  }

  function handleUpload(e) {
    e.preventDefault();
    $('upload-error').hidden = true;

    if (!getToken() || isTokenExpired(getToken())) {
      clearSession();
      renderAuthArea();
      requireLogin('登录状态已失效，请重新登录后上传。', openUpload);
      return;
    }

    var form = $('upload-form');
    var zipInput = $('up-zip');
    if (!zipInput.files.length) {
      showError('upload-error', '请选择 zip 文件。');
      return;
    }
    var fd = new FormData();
    fd.append('upload_zip', zipInput.files[0]);

    var submitBtn = $('upload-submit');
    submitBtn.disabled = true;
    submitBtn.textContent = '上传中…';

    fetch(API.upload, { method: 'POST', headers: authHeaders(), body: fd })
      .then(readApiResponse)
      .then(function (r) {
        if (!r.ok) {
          // 401/403 说明 header 里的 token 失效，清掉本地登录态并引导重新登录
          if (r.status === 401 || r.status === 403) {
            clearSession();
            renderAuthArea();
            closeModal('upload-modal');
            requireLogin('登录已过期或 token 无效，请重新登录后上传。', openUpload);
            return;
          }
          if (r.status === 500) throw new Error('后端没起或内部出错（HTTP 500）。');
          throw new Error(apiError(r.data, '上传失败（HTTP ' + r.status + '）。'));
        }
        closeModal('upload-modal');
        form.reset();
        toast('上传成功，审核通过：<code>' + escapeHtml(r.data.file_name || '') + '</code>');
        versionsCache = {};
        state.liveLocked = false;
        refresh();
      })
      .catch(function (err) {
        showError('upload-error', err && err.name === 'TypeError'
          ? '后端没起或无法连接，请先启动后端后重试。'
          : (err.message || '上传失败，后端未响应。'));
      })
      .finally(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = '上传';
      });
  }

  /* ---------- 从 GitHub 导入（POST /skills/GitHub_post?url1=…） ---------- */
  function normalizeGithubUrl(raw) {
    return String(raw || '').trim()
      .replace(/\/+$/, '')     // 末尾斜杠
      .replace(/\.git$/i, ''); // .git 后缀
  }

  function isValidGithubUrl(url) {
    return /^https?:\/\/github\.com\/[^/\s]+\/[^/\s]+$/.test(url);
  }

  function handleGithubImport(e) {
    e.preventDefault();
    $('gh-error').hidden = true;

    if (!getToken() || isTokenExpired(getToken())) {
      clearSession();
      renderAuthArea();
      switchUploadMode('gh');
      requireLogin('登录状态已失效，请重新登录后导入。', openUpload);
      return;
    }

    var url = normalizeGithubUrl($('gh-url').value);
    if (!isValidGithubUrl(url)) {
      showError('gh-error', '地址格式不对：只接受 https://github.com/{owner}/{repo}。');
      return;
    }

    var submitBtn = $('gh-submit');
    submitBtn.disabled = true;
    submitBtn.textContent = '导入中… 正在拉取仓库';

    fetch(API.github + '?url1=' + encodeURIComponent(url), {
      method: 'POST',
      headers: authHeaders()
    })
      .then(function (res) { return readApiResponse(res); })
      .then(function (r) {
        if (!r.ok) {
          var detail = apiError(r.data, r.status === 500
            ? '后端没起或内部出错（HTTP 500）。'
            : '导入失败（HTTP ' + r.status + '）。');
          // 401 里只有 token 类错误才需要重新登录；地址不合规也返回 401，直接展示原因
          if (r.status === 401 && /token/i.test(String(detail))) {
            clearSession();
            renderAuthArea();
            switchUploadMode('gh');
            requireLogin('登录已过期或 token 无效，请重新登录后导入。', openUpload);
            return;
          }
          throw new Error(detail);
        }
        $('gh-url').value = '';
        state.uploadMode = 'zip';
        closeModal('upload-modal');
        var limit = r.data && r.data.limit;
        toast('导入成功，仓库已入库。' +
          (limit ? ' GitHub 剩余配额 <code>' + escapeHtml(limit) + '</code>' : ''));
        versionsCache = {};
        state.liveLocked = false;
        refresh();
      })
      .catch(function (err) {
        showError('gh-error', err && err.name === 'TypeError'
          ? '后端没起或无法连接，请先启动后端后重试。'
          : (err.message || '导入失败，后端未响应。'));
      })
      .finally(function () {
        submitBtn.disabled = false;
        submitBtn.textContent = '导入';
      });
  }

  /* ---------- 进场动效与导航高亮 ---------- */
  function setupReveal() {
    if (!('IntersectionObserver' in window) || prefersReducedMotion()) return;
    var els = document.querySelectorAll('.section-head, .feature-card, .step, .cta-band, .format-note');
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('in-view');
          io.unobserve(en.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    els.forEach(function (el) {
      el.classList.add('reveal');
      io.observe(el);
    });
  }

  function setupNavSpy() {
    if (!('IntersectionObserver' in window)) return;
    var links = {};
    document.querySelectorAll('.topbar nav a[href^="#"]').forEach(function (a) {
      links[a.getAttribute('href').slice(1)] = a;
    });
    var sections = ['why', 'skills', 'how', 'creator']
      .map(function (id) { return $(id); })
      .filter(Boolean);
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        Object.keys(links).forEach(function (id) {
          links[id].classList.toggle('is-current', id === en.target.id);
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(function (s) { io.observe(s); });
  }

  function setupCommunity() {
    var dialog = $('community');
    var number = $('channel-number');
    var copy = dialog.querySelector('.copy-channel');
    var label = copy.querySelector('span');
    var prompt = label.textContent;
    var reset;

    document.querySelectorAll('[aria-controls="community"]').forEach(function (button) {
      button.addEventListener('click', function () {
        closeWhyPanel();
        dialog.showModal();
      });
    });
    dialog.querySelector('.radio-close').addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('click', function (event) {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', function () {
      clearTimeout(reset);
      label.textContent = prompt;
    });
    copy.addEventListener('click', async function () {
      clearTimeout(reset);
      try {
        await navigator.clipboard.writeText(number.textContent);
        label.textContent = '已复制 ✓';
      } catch (error) {
        // 非 HTTPS 或剪贴板权限关闭时，保留可手动复制的频道号。
        var range = document.createRange();
        range.selectNodeContents(number);
        var selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        label.textContent = '请手动复制';
      }
      reset = setTimeout(function () { label.textContent = prompt; }, 2400);
    });
  }

  /* ---------- 事件 ---------- */
  function bindEvents() {
    setupCommunity();
    $('search-form').addEventListener('submit', function (e) {
      e.preventDefault();
      state.q = $('search-input').value.trim();
      refresh();
      var target = $('skills');
      if (target) target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    });

    $('filter-tag').addEventListener('change', function (e) {
      state.tag = e.target.value;
      refresh();
    });

    $('sort-select').addEventListener('change', function (e) {
      state.sort = e.target.value;
      refresh();
    });

    /* 上传规范折叠 */
    $('spec-toggle').addEventListener('click', function () { toggleSpecBox('spec-toggle', 'spec-body'); });
    $('gh-spec-toggle').addEventListener('click', function () { toggleSpecBox('gh-spec-toggle', 'gh-spec-body'); });

    /* 发布方式切换 */
    $('mode-tab-zip').addEventListener('click', function () { switchUploadMode('zip'); });
    $('mode-tab-gh').addEventListener('click', function () { switchUploadMode('gh'); });

    document.addEventListener('click', function (e) {
      if (!e.target.closest('#why-wrap') && !e.target.closest('#why-panel')) closeWhyPanel();

      // 分类 chip → 按 slug 筛选
      var catChip = e.target.closest('.chip[data-cat]');
      if (catChip) {
        state.category = catChip.dataset.cat;
        renderFilterSelects();
        refresh();
        return;
      }

      // 卡片标签 → 按slug筛选
      var chip = e.target.closest('.card-tag');
      if (chip) {
        state.tag = state.tag === chip.dataset.tagslug ? '' : chip.dataset.tagslug;
        renderFilterSelects();
        refresh();
        return;
      }

      // 清除筛选
      if (e.target.closest('#filter-clear') || e.target.closest('#clear-filters')) {
        state.q = '';
        state.tag = '';
        state.category = 'all';
        state.openDrawers = {};
        $('search-input').value = '';
        renderFilterSelects();
        refresh();
        return;
      }

      // 版本抽屉
      var ver = e.target.closest('.versions-toggle');
      if (ver) { toggleDrawer(ver.dataset.ver); return; }

      // 下载最新版
      var dl = e.target.closest('[data-dl]');
      if (dl) { downloadLatest(dl.dataset.dl); return; }

      // 抽屉里指定版本下载
      var dlid = e.target.closest('[data-dlid]');
      if (dlid) { downloadZip(dlid.dataset.dlid, dlid.dataset.fname); return; }

      // 点击卡片空白处 → 进详情页
      var cardEl = e.target.closest('.skill-card');
      if (cardEl && !e.target.closest('a, button')) {
        var cardLink = cardEl.querySelector('.card-detail');
        if (cardLink) location.href = cardLink.getAttribute('href');
        return;
      }

      // 登录 / 退出
      if (e.target.closest('#login-btn, .start-game')) {
        switchAuthTab('login');
        openModal('auth-modal');
        $('login-email').focus();
        return;
      }
      if (e.target.closest('#logout-btn')) {
        clearSession();
        state.pendingAction = null;
        renderAuthArea();
        toast('已退出登录。');
        return;
      }
      if (e.target.closest('#upload-btn') || e.target.closest('[data-open-upload]')) { openUpload(); return; }

      // 弹窗关闭
      if (e.target.closest('[data-close-auth]')) { closeModal('auth-modal'); return; }
      if (e.target.closest('[data-close-upload]')) { closeModal('upload-modal'); return; }
      if (e.target.closest('[data-close-ai]')) { closeAiPickModal(); return; }
      if (e.target.closest('[data-close-why]')) { closeWhyPanel(); return; }

      // CLI 工具侧边抽屉
      if (e.target.closest('[data-open-cli]')) { closeWhyPanel(); openModal('cli-drawer'); return; }
      if (e.target.closest('[data-close-cli]')) { closeModal('cli-drawer'); return; }

      // AI 选 Skill 示例问题 → 填入输入框
      var aiExample = e.target.closest('[data-ai-example]');
      if (aiExample) {
        var aiInput = $('ai-pick-input');
        aiInput.value = aiExample.getAttribute('data-ai-example') || '';
        if (!$('ai-pick-modal').hidden) closeAiPickModal();
        aiInput.focus();
        return;
      }
    });

    $('tab-login').addEventListener('click', function () { switchAuthTab('login'); });
    $('tab-register').addEventListener('click', function () { switchAuthTab('register'); });

    $('login-form').addEventListener('submit', handleLogin);
    $('register-form').addEventListener('submit', handleRegister);
    $('ai-pick-form').addEventListener('submit', function (e) {
      e.preventDefault();
      submitAiPick();
    });
    if ($('why-trigger')) {
      $('why-trigger').addEventListener('click', toggleWhyPanel);
    }
    $('upload-form').addEventListener('submit', handleUpload);
    $('github-form').addEventListener('submit', handleGithubImport);

    document.addEventListener('keydown', function (e) {
      if ($('community').open) return;
      if (e.key === 'Escape') {
        closeModal('auth-modal');
        closeModal('upload-modal');
        closeAiPickModal();
        closeWhyPanel();
        closeModal('cli-drawer');
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        var input = $('search-input');
        if (input) {
          e.preventDefault();
          input.focus();
          input.select();
        }
      }
    });
  }

  /* ---------- 启动 ---------- */
  function init() {
    renderAuthArea();
    window.addEventListener('storage', function (event) {
      if (!event.key || event.key === LS_TOKEN || event.key === LS_NAME) renderAuthArea();
    });
    window.addEventListener('pageshow', function (event) {
      if (event.persisted) renderAuthArea();
    });
    loadPlayerCount();

    // 深链：详情页的标签/分类、审核台/详情页回来登录
    var params = new URLSearchParams(location.search);
    nextUrl = safeNext(params.get('next'));
    if (params.get('q')) {
      state.q = params.get('q');
      $('search-input').value = state.q;
    }
    if (params.get('category')) state.category = params.get('category');
    if (params.get('tag')) state.tag = params.get('tag');
    if (params.get('login') === '1') {
      params.delete('login');
      params.delete('next');
      var rest = params.toString();
      history.replaceState(null, '', location.pathname + (rest ? '?' + rest : ''));
      switchAuthTab('login');
      openModal('auth-modal');
      if (nextUrl) toast('登录后会自动回到刚才那一页。');
    }

    bindEvents();
    $('sort-select').value = state.sort;
    setupReveal();
    setupNavSpy();
    loadDailyPromo();
    loadEnums().then(function () {
      // 深链里的 slug 不存在时退回全部，避免下拉空着
      if (state.category !== 'all' && !enums.catNameBySlug[state.category]) state.category = 'all';
      if (state.tag && !enums.tagNameBySlug[state.tag]) state.tag = '';
      renderFilterSelects();
      refresh();
    });
  }

  init();
})();
