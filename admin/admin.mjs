// The account admin page. Cloudflare Access signs the admin in before this page loads,
// and the Worker checks Access's token again on every request below.
const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const when = iso => iso ? new Intl.DateTimeFormat('zh-TW', {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(iso)) : '—';
const MESSAGES = {
  unconfigured: '管理頁還沒設定完成：請在 wrangler.jsonc 填好 ACCESS_TEAM_DOMAIN、ACCESS_AUD 和 ADMIN_EMAILS（見 docs/accounts-setup.md）。',
  access: '沒有權限。請透過 Cloudflare Access，用名單上的管理員信箱登入後再試。',
  unavailable: '帳號服務暫時無法使用：資料庫尚未連接，或發生錯誤。',
  email: '請輸入完整的 Email。',
  missing: '找不到這個帳號，可能已被刪除。',
  confirm: '輸入的 Email 和這個帳號不符，沒有刪除。',
  // A lapsed Access sign-in turns API calls into a redirect the page cannot follow.
  network: '連不上伺服器。請檢查網路；如果這個頁面開了很久，Cloudflare Access 的登入可能已過期，請重新整理頁面再登入一次。',
};
const ACTIONS = {'reset-link': '產生重設連結', disable: '停用帳號', enable: '重新啟用', delete: '刪除帳號'};

async function api(method, path, body) {
  try {
    const response = await fetch(path, {method, credentials: 'same-origin', headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});
    let data = {};
    try { data = await response.json(); } catch {}
    return {ok: response.ok, data};
  } catch {
    return {ok: false, data: {error: 'network'}};
  }
}

function problem(error) {
  const box = $('#admin-error');
  box.hidden = !error;
  box.textContent = error ? MESSAGES[error] || MESSAGES.unavailable : '';
}

async function refresh() {
  const overview = await api('GET', '/api/admin/overview');
  if (!overview.ok) return problem(overview.data.error);
  for (const el of document.querySelectorAll('[data-stat]')) el.textContent = overview.data[el.dataset.stat];
  const audit = await api('GET', '/api/admin/audit');
  if (audit.ok) $('#audit').innerHTML = audit.data.entries.map(entry =>
    `<tr><td>${esc(when(entry.at))}</td><td>${esc(entry.admin)}</td><td>${esc(ACTIONS[entry.action] || entry.action)}</td><td>#${esc(entry.userId)}</td></tr>`).join('') || '<tr><td colspan="4">還沒有操作紀錄。</td></tr>';
}

let current = null;
function renderUser(user) {
  current = user;
  if (!user) { $('#result').innerHTML = '<p>找不到使用這個 Email 的帳號。</p>'; return; }
  const p = user.progress;
  $('#result').innerHTML = `<h3>${esc(user.email)}（#${esc(user.id)}）</h3>
    <dl class="admin-facts"><dt>建立時間</dt><dd>${esc(when(user.createdAt))}</dd><dt>最近登入</dt><dd>${esc(when(user.lastSignIn))}</dd>
    <dt>密碼最近變更</dt><dd>${esc(when(user.passwordChangedAt))}</dd><dt>狀態</dt><dd>${user.disabled ? '已停用' : '使用中'}</dd><dt>已登入的裝置</dt><dd>${esc(user.devicesSignedIn)}</dd>
    <dt>十八般腦洞</dt><dd>原題 ${esc(p.solved)}/18 · 再走一步 ${esc(p.extraSteps)} · 皇冠 ${esc(p.crowns)}（看過答案 ${esc(p.answersViewed)}）· 金橋 ${p.goldenBridge ? '已點亮' : '未點亮'}</dd>
    <dt>數字不打烊</dt><dd>${esc(p.numberRounds)} 關</dd><dt>經典換個玩</dt><dd>${esc(p.classics)}/4</dd></dl>
    <div class="admin-actions"><button type="button" data-act="reset-link">產生重設密碼連結</button>
    <button type="button" class="secondary" data-act="toggle">${user.disabled ? '重新啟用帳號' : '停用帳號'}</button></div>
    <div id="link-output"></div>
    <details><summary>刪除帳號</summary><p class="admin-note">會永久刪除帳號和帳號裡的完成紀錄，無法復原。用戶瀏覽器裡的進度不受影響。</p>
    <form id="delete-form" class="admin-row"><label>再輸入一次這個帳號的 Email<input name="email" type="email" autocomplete="off" required></label><button class="danger">永久刪除</button></form></details>`;
}

async function lookup(email) {
  const result = await api('GET', `/api/admin/user?email=${encodeURIComponent(email)}`);
  if (!result.ok) return problem(result.data.error);
  problem('');
  renderUser(result.data.user);
}

function showLink({url, email, expiresAt}) {
  const template = `您好：\n\n我們收到重設 Qidolab 帳號密碼的請求。請在 ${when(expiresAt)} 前打開下面的連結設定新密碼，連結只能使用一次：\n${url}\n\n如果這不是你本人提出的，請忽略這封信，密碼不會改變。\n\nHello,\n\nWe received a request to reset the password of your Qidolab account. Open this link before ${new Date(expiresAt).toUTCString()} to set a new one. It works once:\n${url}\n\nIf you did not ask for this, ignore this email; your password stays the same.\n\nQidolab`;
  $('#link-output').innerHTML = `<div class="admin-link"><strong>只寄到：${esc(email)}</strong>
    <input readonly value="${esc(url)}" aria-label="重設密碼連結"><textarea readonly aria-label="回信範本">${esc(template)}</textarea>
    <div class="admin-actions"><button type="button" class="secondary" data-copy="link">複製連結</button><button type="button" class="secondary" data-copy="template">複製回信範本</button></div></div>`;
  $('#link-output [data-copy="link"]').dataset.value = url;
  $('#link-output [data-copy="template"]').dataset.value = template;
}

$('#lookup').addEventListener('submit', event => {
  event.preventDefault();
  lookup(event.target.elements.namedItem('email').value.trim());
});

$('#result').addEventListener('click', async event => {
  const button = event.target.closest('button[data-act], button[data-copy]');
  if (!button || !current) return;
  if (button.dataset.copy) {
    try { await navigator.clipboard.writeText(button.dataset.value); button.textContent = '已複製'; } catch { button.textContent = '請手動選取複製'; }
    return;
  }
  if (button.dataset.act === 'reset-link') {
    const result = await api('POST', '/api/admin/reset-link', {id: current.id});
    if (!result.ok) return problem(result.data.error);
    showLink(result.data);
  } else {
    const result = await api('POST', '/api/admin/disable', {id: current.id, disabled: !current.disabled});
    if (!result.ok) return problem(result.data.error);
    await lookup(current.email);
  }
  refresh();
});

$('#result').addEventListener('submit', async event => {
  if (event.target.id !== 'delete-form') return;
  event.preventDefault();
  const result = await api('POST', '/api/admin/delete', {id: current.id, email: event.target.elements.namedItem('email').value});
  if (!result.ok) return problem(result.data.error);
  problem('');
  $('#result').innerHTML = `<p>帳號 #${esc(current.id)} 已刪除。</p>`;
  current = null;
  refresh();
});

refresh();
