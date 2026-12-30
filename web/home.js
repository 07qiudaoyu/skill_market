(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  function render(user) {
    $('join-notice').hidden = $('login').hidden = $('join').hidden = !!user;
    $('signed-in').hidden = $('greeting').hidden = $('return-daily').hidden = !user;
    $('review').hidden = !user?.admin;
    $('daily-nav').href = user ? 'daily.html' : '#daily';
    $('hello').textContent = user ? '欢迎回来，' + user.name : '';
    $('number').textContent = user?.number ? '成员 ' + user.number : '';
  }
  $('login').onclick = () => Members.open('login');
  $('join').onclick = () => Members.open('join');
  $('logout').onclick = () => {
    Members.clearSession();
    render(null);
  };
  Members.init(render);

  // 游客只读取公开预览，登录后原路回到刚才选的日报。
  document.querySelectorAll('a[href="daily.html"], #latest').forEach(link => {
    link.addEventListener('click', event => {
      if (link.hash || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || Members.current()) return;
      event.preventDefault();
      Members.open('login', () => location.assign(link.href), '登录后可以读日报全文，给喜欢的文章点赞。');
    });
  });

  fetch('/api/v1/daily_reports/preview_latest').then(res => res.ok ? res.json() : null)
    .then(data => {
      const item = data?.item;
      if (!Number.isSafeInteger(item?.id) || item.id < 1 || !item.title) return;
      $('daily-title').textContent = item.title;
      $('daily-date').textContent = item.report_date;
      $('daily-date').hidden = !item.report_date;
      $('excerpt').textContent = item.excerpt || '';
      $('latest').href = 'daily-detail.html?id=' + item.id;
      $('latest').hidden = false;
    }).catch(() => { /* 保留往期日报入口，不虚构日报内容。 */ });
})();
