// 首页、市场、随笔和我的空间共用同一个 QQ 频道入口。
(function () {
  'use strict';
  document.body.insertAdjacentHTML('beforeend', `
  <dialog id="community" aria-labelledby="community-title" aria-describedby="community-description">
    <div class="radio-case">
      <div class="radio-panel">
        <b>CH 07</b> COMMUNITY
        <i class="vent" aria-hidden="true"></i>
        <button type="button" class="radio-close" aria-label="关闭 QQ 频道" autofocus>×</button>
      </div>
      <div class="radio-screen">
        <div class="radio-title">
          <img src="assets/fish.svg" alt="" width="51" height="27">
          <i aria-hidden="true"></i>
          <h2 id="community-title">QQ 频道</h2>
          <i aria-hidden="true"></i>
          <img src="assets/fish.svg" alt="" width="51" height="27">
        </div>
        <p id="community-description">提问讨论 · 分享经验 · 工单反馈</p>
        <div class="channel-qr">
          <img src="assets/community-qr.png" width="920" height="920" loading="lazy" alt="skill market QQ 频道二维码">
        </div>
        <p class="scan-tip">用 QQ 扫码加入 <b>skill market</b></p>
      </div>
      <button class="copy-channel" type="button">
        频道号 <code id="channel-number">pd58524822</code>
        <span aria-live="polite">复制频道号</span>
      </button>
      <div class="radio-actions">
        <a href="assets/community-qr.png" download="skill-market-QQ.png">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2v11m-5-5 5 5 5-5M2 13v4h16v-4"/></svg>
          保存二维码
        </a>
        <a href="https://pd.qq.com/s/f89uhcv982?b=5" target="_blank" rel="noopener noreferrer">
          前往 QQ 频道
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16 16 4M5 4h11v11"/></svg>
        </a>
      </div>
    </div>
  </dialog>`);
  var dialog = document.getElementById('community');
  var number = document.getElementById('channel-number');
  var copy = dialog.querySelector('.copy-channel');
  var label = copy.querySelector('span');
  var prompt = label.textContent;
  var reset;

  document.querySelectorAll('[aria-controls="community"]').forEach(function (button) {
    button.addEventListener('click', function () {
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
})();
