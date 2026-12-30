// 首页、市场共用同一份会话。编号取账号 ID，站点人数只用于显示总数。
const Members = (() => {
  'use strict';
  const TOKEN = 'skm_token';
  const NAME = 'skm_name';
  const getToken = () => localStorage.getItem(TOKEN) || '';
  const $ = id => document.getElementById(id);
  let expiry, onChange, dialog, afterLogin, countRequest = 0;

  // 只用于显示。权限和身份仍由后端校验。
  function claims(token) {
    try {
      const data = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(data));
    } catch { return null; }
  }
  function activeSession(token) {
    const user = claims(token);
    return Number.isFinite(user?.exp) && user.exp * 1000 > Date.now() ? user : null;
  }
  function isTokenExpired(token) {
    return !activeSession(token);
  }
  function clearSession() {
    localStorage.removeItem(TOKEN);
    localStorage.removeItem(NAME);
  }
  function current() {
    const token = getToken();
    if (!token) return null;
    const session = activeSession(token);
    if (!session) {
      clearSession();
      return null;
    }
    const { id, developer, exp } = session;
    return {
      name: localStorage.getItem(NAME) || '伙伴',
      number: Number.isSafeInteger(id) && id > 0 ? '#' + String(id).padStart(4, '0') : '',
      admin: Number(developer) === 1,
      expires: exp * 1000
    };
  }
  function refresh() {
    clearTimeout(expiry);
    const user = current();
    if (user) expiry = setTimeout(refresh, Math.min(user.expires - Date.now(), 2147483647));
    onChange(user);
  }
  async function refreshCount() {
    if (!$('players')) return;
    const serial = ++countRequest;
    try {
      const res = await fetch('/api/v1/skills/get_all_users_count', {cache:'no-store'});
      const {count} = await res.json();
      if (serial !== countRequest) return;
      const valid = res.ok && Number.isSafeInteger(count) && count >= 0;
      $('players').hidden = !valid;
      if (valid) $('player-count').textContent = count.toLocaleString('zh-CN');
    } catch {
      if (serial === countRequest) $('players').hidden = true;
    }
  }

  async function post(path, body, signal) {
    const res = await fetch('/api/v1/auth/' + path, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      const detail = data?.detail;
      throw new Error(typeof detail === 'string' ? detail : '请检查填写的信息，稍后再试。');
    }
    return data;
  }

  function createDialog() {
    document.body.insertAdjacentHTML('beforeend', `
      <dialog id="auth-modal" aria-labelledby="member-title">
        <div class="member-inner">
          <button type="button" id="member-close" aria-label="关闭">×</button>
          <img src="assets/fish.svg" width="51" height="27" alt="">
          <h2 id="member-title"></h2>
          <p id="member-tip"></p>
          <form id="member-form">
            <fieldset>
              <label id="member-nickname">昵称
                <input name="nickname" autocomplete="nickname" minlength="2" maxlength="20" placeholder="怎么称呼你？" required>
              </label>
              <label>邮箱<input name="email" type="email" autocomplete="email" placeholder="you@example.com" required></label>
              <label>密码<input name="password" type="password" required></label>
              <p id="member-error" role="alert" hidden></p>
              <button class="member-primary" type="submit"></button>
              <button type="button" id="member-switch"></button>
            </fieldset>
          </form>
          <div id="member-welcome" hidden>
            <strong id="member-number"></strong>
            <p>很高兴认识你！有问题就来 QQ 频道聊聊，也欢迎分享你的第一次尝试。</p>
            <button class="member-primary" type="button" id="member-start">开始探索 →</button>
          </div>
        </div>
      </dialog>`);
    dialog = $('auth-modal');
    const form = $('member-form');
    const {nickname, password, email} = form.elements;
    const fields = form.querySelector('fieldset');
    const submit = form.querySelector('[type=submit]');
    const error = $('member-error');
    let registering, request, signedIn;

    function mode(join, tip) {
      registering = join;
      $('member-title').textContent = join ? '加入秋刀鱼' : '欢迎回来';
      $('member-tip').textContent = tip || (join ? '不用收验证码。可以自己编一个格式正确、没被注册过的邮箱地址，记得留着下次登录用。' : '用你的成员账号登录秋刀鱼。');
      $('member-nickname').hidden = nickname.disabled = !join;
      password.autocomplete = join ? 'new-password' : 'current-password';
      password.minLength = join ? 8 : 1;
      if (join) password.maxLength = 32;
      else password.removeAttribute('maxlength');
      password.placeholder = join ? '8–32 位' : '输入密码';
      password.value = '';
      submit.textContent = join ? '加入并登录' : '登录';
      $('member-switch').textContent = join ? '已有账号？去登录' : '第一次来？加入秋刀鱼';
      error.hidden = true;
    }
    dialog.start = (join, tip) => {
      signedIn = false;
      fields.disabled = form.hidden = $('member-tip').hidden = false;
      $('member-welcome').hidden = true;
      mode(join, tip);
      dialog.showModal();
      (join ? nickname : email).focus();
    };
    $('member-switch').onclick = () => mode(!registering);
    $('member-close').onclick = () => dialog.close();
    $('member-start').onclick = () => dialog.close();
    dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
    dialog.onclose = () => {
      request?.abort();
      form.reset();
      const resume = afterLogin;
      afterLogin = null;
      if (signedIn && resume) resume();
    };

    form.onsubmit = async event => {
      event.preventDefault();
      if (fields.disabled) return;
      error.hidden = true;
      const credentials = { email:email.value.trim(), password:password.value };
      fields.disabled = true;
      request = new AbortController();
      const {signal} = request;
      let joined = false;
      try {
        if (registering) {
          await post('register', {...credentials, name:nickname.value.trim()}, signal);
          joined = true;
          refreshCount();
        }
        const data = await post('login', credentials, signal);
        if (signal.aborted) return;
        if (isTokenExpired(data.token)) throw new Error('登录已失效，请重新登录。');
        localStorage.setItem(NAME, data.name || '');
        localStorage.setItem(TOKEN, data.token);
        password.value = '';
        signedIn = true;
        refresh();
        if (!joined) return dialog.close();
        const user = current();
        $('member-title').textContent = '欢迎加入，' + user.name + '！';
        $('member-tip').hidden = form.hidden = true;
        $('member-number').textContent = user.number ? '秋刀鱼成员 ' + user.number : '秋刀鱼成员';
        $('member-welcome').hidden = false;
        $('member-start').focus();
      } catch (err) {
        if (signal.aborted) return;
        if (joined) mode(false, '账号已创建。请用刚才的邮箱和密码登录。');
        error.textContent = err instanceof TypeError ? '连接失败，请稍后再试。' : err.message;
        error.hidden = false;
      } finally {
        if (!signal.aborted) fields.disabled = false;
      }
    };
  }

  function open(mode, resume, tip) {
    if (!dialog) createDialog();
    if (dialog.open) return;
    afterLogin = resume;
    dialog.start(mode === 'join', tip);
  }
  function init(render) {
    onChange = render;
    refresh();
    refreshCount();
    window.addEventListener('storage', e => {
      if (!e.key || e.key === TOKEN || e.key === NAME) refresh();
    });
    window.addEventListener('pageshow', e => {
      if (e.persisted) { refresh(); refreshCount(); }
    });
    const url = new URL(location.href);
    if (url.searchParams.get('login') !== '1') return;
    const next = url.searchParams.get('next');
    url.searchParams.delete('login');
    url.searchParams.delete('next');
    history.replaceState(null, '', url);
    let target;
    if (next?.startsWith('/')) {
      try { target = new URL(next, location.origin); } catch { /* 无效地址只登录，不回跳。 */ }
    }
    const resume = target?.origin === location.origin ? () => location.assign(target.href) : null;
    open('login', resume, resume ? '登录后，继续浏览刚才的页面。' : '');
  }
  return {init, open, current, clearSession, getToken, isTokenExpired};
})();
