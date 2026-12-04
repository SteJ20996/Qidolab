// The account button and dialog, loaded only when accounts are turned on. Sign-up asks
// for the date of birth first, neutrally, and sends nothing for a player who is too young;
// they keep playing as a guest. Every form that signs in carries a Turnstile check.
import {normalizeEmail, oldEnough, passwordAllowed} from './account-shared.mjs';
import {createAccountSync} from './account-sync.mjs';
import {COPY, LANGUAGES, text} from './account-copy.mjs';

const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
export const TURNSTILE_LANGUAGE = {en: 'en', 'zh-CN': 'zh-cn', 'zh-TW': 'zh-tw', 'es-MX': 'es'};
// After a date of birth that is too young, this browser gives the same answer for 30 days
// rather than letting the form be tried again with another year.
const AGE_ANSWER = 'qidolab-account-age-v1', AGE_ANSWER_MS = 30 * 24 * 60 * 60 * 1000;

let turnstileScript = null;
function loadTurnstile(win) {
  if (win.turnstile) return Promise.resolve(win.turnstile);
  turnstileScript ??= new Promise((resolve, reject) => {
    const script = win.document.createElement('script');
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.addEventListener('load', () => win.turnstile ? resolve(win.turnstile) : reject(new Error('turnstile')));
    script.addEventListener('error', () => { turnstileScript = null; reject(new Error('turnstile')); });
    win.document.head.append(script);
  });
  return turnstileScript;
}

// One Turnstile widget. Tokens work once, so a refused submit resets it.
export function humanCheck(win, slot, {siteKey, action, language}) {
  let token = '', widget = null, removed = false;
  loadTurnstile(win).then(turnstile => {
    if (removed) return;
    widget = turnstile.render(slot, {sitekey: siteKey, action, language,
      callback: value => { token = value; }, 'expired-callback': () => { token = ''; }, 'error-callback': () => { token = ''; }});
  }).catch(() => {});
  return {
    token: () => token,
    reset() { token = ''; if (widget !== null) win.turnstile?.reset(widget); },
    remove() { removed = true; if (widget !== null) win.turnstile?.remove(widget); widget = null; },
  };
}

export async function post(win, path, body) {
  try {
    const response = await win.fetch(path, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    let data = {};
    try { data = await response.json(); } catch {}
    return {ok: response.ok, status: response.status, data};
  } catch {
    return {ok: false, status: 0, data: {error: 'network'}};
  }
}

export function errorText(language, code, data = {}, support = '') {
  const key = COPY.en[`error.${code}`] ? `error.${code}` : 'error.unavailable';
  return text(language, key, {support, minutes: Math.max(1, Math.ceil((data.retryAfterSec || 60) / 60))});
}

const input = (form, name) => form.elements.namedItem(name);
const field = (name, type, autocomplete, extra = '') =>
  `<label class="account-field"><span data-t="${name}"></span><input name="${name}" type="${type}" autocomplete="${autocomplete}" ${extra}></label>`;
const ERROR = '<p class="account-error" role="alert"></p>';
const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4.5 4.5-6.5 8-6.5s6.5 2 8 6.5"/></svg>';

function template(view, thisYear) {
  const years = Array.from({length: 101}, (_, i) => `<option value="${thisYear - i}">${thisYear - i}</option>`).join('');
  const months = Array.from({length: 12}, (_, i) => `<option value="${i + 1}"></option>`).join('');
  return {
    choose: `<p data-t="intro"></p>
      <div class="account-actions"><button type="button" class="account-primary" data-go="signIn" data-t="toSignIn" data-focus></button><button type="button" data-go="birth" data-t="toCreate"></button></div>
      <p class="account-note" data-t="guest"></p>`,
    signIn: `<form data-form="signIn" novalidate>${field('email', 'email', 'email', 'data-focus')}${field('password', 'password', 'current-password')}
      <div class="account-human"></div>${ERROR}<button class="account-primary" data-t="toSignIn"></button></form>
      <details class="account-more"><summary data-t="forgot"></summary><p data-t="forgotHelp"></p><p><a data-support></a></p></details>
      <p class="account-switch"><button type="button" class="account-link" data-go="birth" data-t="toCreate"></button></p>`,
    birth: `<form data-form="birth" novalidate><fieldset><legend data-t="birthTitle"></legend><div class="account-birth">
      <label class="account-field"><span data-t="month"></span><select name="month" data-focus><option value="">—</option>${months}</select></label>
      <label class="account-field"><span data-t="year"></span><select name="year"><option value="">—</option>${years}</select></label></div>
      <p class="account-note" data-t="birthHelp"></p></fieldset>${ERROR}<button class="account-primary" data-t="continue"></button></form>
      <p class="account-switch"><button type="button" class="account-link" data-go="signIn" data-t="toSignIn"></button></p>`,
    create: `<form data-form="create" novalidate>${field('email', 'email', 'email', 'data-focus')}${field('emailAgain', 'email', 'off')}
      ${field('password', 'password', 'new-password', 'aria-describedby="account-password-hint"')}<p class="account-note" id="account-password-hint" data-t="passwordHint"></p>
      <label class="account-check"><input type="checkbox" data-show-password> <span data-t="show"></span></label>
      <p class="account-note" data-t="merge"></p><div class="account-human"></div>${ERROR}<button class="account-primary" data-t="create"></button></form>
      <p class="account-switch"><a data-privacy data-t="privacy"></a></p>`,
    blocked: `<p data-t="blocked"></p><div class="account-actions"><button type="button" class="account-primary" data-close data-t="keepPlaying" data-focus></button></div>`,
    account: `<p class="account-who"></p><p class="account-status" role="status"></p><p class="account-note" data-t="whatSyncs"></p>
      <div class="account-actions"><button type="button" data-sync data-t="syncNow" data-focus></button><a class="account-action-link" href="/api/account/export" download data-t="download"></a></div>
      <details class="account-more"><summary data-t="changePassword"></summary><form data-form="password" novalidate>
        ${field('currentPassword', 'password', 'current-password')}${field('newPassword', 'password', 'new-password')}${ERROR}<button data-t="save"></button></form></details>
      <form data-form="signOut" class="account-signout"><label class="account-check"><input type="checkbox" name="clearDevice"> <span data-t="clearDevice"></span></label>
        <button class="account-primary" data-t="signOut"></button></form>
      <details class="account-more account-danger"><summary data-t="delete"></summary><form data-form="delete" novalidate><p data-t="deleteHelp"></p>
        ${field('password', 'password', 'current-password')}${ERROR}<button class="account-delete" data-t="deleteConfirm"></button></form></details>
      <p class="account-switch"><a data-privacy data-t="privacy"></a></p>`,
  }[view];
}

export function startAccounts(doc, config) {
  const win = doc.defaultView, sync = createAccountSync(win);
  const language = () => LANGUAGES.includes(doc.documentElement.lang) ? doc.documentElement.lang : 'en';
  const t = (key, values = {}) => text(language(), key, {support: config.supportEmail, ...values});
  const monthName = month => new Intl.DateTimeFormat(language(), {month: 'long', timeZone: 'UTC'}).format(Date.UTC(2000, month - 1, 1));
  const when = time => new Intl.DateTimeFormat(language(), {dateStyle: 'medium', timeStyle: 'short'}).format(time);

  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'account-button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.innerHTML = `${PERSON}<span class="account-button-label"></span><span class="account-dot" aria-hidden="true"></span>`;
  const languageSelect = doc.querySelector('#language-select, #language, #privacy-language');
  const anchor = languageSelect?.closest('label') || languageSelect;
  if (anchor) anchor.before(button);
  else (doc.querySelector('.topbar, header') || doc.body).append(button);

  const dialog = doc.createElement('dialog');
  dialog.className = 'account-dialog';
  dialog.setAttribute('aria-labelledby', 'account-title');
  dialog.innerHTML = '<div class="account-panel"><div class="account-head"><h2 id="account-title"></h2><button type="button" class="account-close" data-close><span aria-hidden="true">×</span></button></div><div class="account-body"></div></div>';
  doc.body.append(dialog);
  const body = dialog.querySelector('.account-body');
  let view = 'choose', human = null, birth = null;

  const ageAnswered = () => { try { return Date.now() - Number(win.localStorage.getItem(AGE_ANSWER)) < AGE_ANSWER_MS; } catch { return false; } };
  const rememberAge = () => { try { win.localStorage.setItem(AGE_ANSWER, String(Date.now())); } catch {} };

  function showStatus() {
    const {status, email, at} = sync.snapshot();
    const who = body.querySelector('.account-who'), line = body.querySelector('.account-status');
    if (who) who.textContent = t('signedInAs', {account: email});
    if (line) line.textContent = status === 'syncing' ? t('syncing') : status === 'offline' ? t('offline') : at ? t('synced', {time: when(at)}) : '';
    button.querySelector('.account-button-label').textContent = email ? t('account') : t('signIn');
    button.setAttribute('aria-label', email ? `${t('account')}: ${email}` : t('signIn'));
    button.dataset.status = email ? status : 'guest';
  }

  function fill() {
    for (const el of dialog.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
    dialog.querySelector('#account-title').textContent = t(view === 'account' ? 'account' : 'title');
    dialog.querySelector('.account-close').setAttribute('aria-label', t('close'));
    for (const link of dialog.querySelectorAll('[data-privacy]')) link.href = `/privacy/?lang=${language()}#accounts`;
    for (const link of dialog.querySelectorAll('[data-support]')) {
      link.href = `mailto:${config.supportEmail}?subject=${encodeURIComponent('Qidolab account')}`;
      link.textContent = config.supportEmail;
    }
    for (const option of dialog.querySelectorAll('select[name="month"] option[value]:not([value=""])')) option.textContent = monthName(Number(option.value));
    showStatus();
  }

  function show(next, notice = '') {
    human?.remove();
    human = null;
    if (next === 'birth' && ageAnswered()) next = 'blocked';
    view = next;
    body.innerHTML = (notice ? `<p class="account-notice" role="status" data-t="${notice}"></p>` : '') + template(next, new Date().getUTCFullYear());
    fill();
    const slot = body.querySelector('.account-human');
    if (slot) {
      if (config.turnstileSiteKey) human = humanCheck(win, slot, {siteKey: config.turnstileSiteKey, action: next === 'create' ? 'register' : 'login', language: TURNSTILE_LANGUAGE[language()]});
      else fail(slot.closest('form'), 'unavailable');
    }
    body.querySelector('[data-focus]')?.focus();
  }

  function fail(form, code, data) {
    form.querySelector('.account-error').textContent = errorText(language(), code, data, config.supportEmail);
  }

  // A refused request whose session is gone means the account was signed out elsewhere.
  const sessionGone = result => result.status === 401 && result.data.error === 'signedOut';

  const handlers = {
    async signIn(form) {
      const email = normalizeEmail(input(form, 'email').value);
      if (!email) return fail(form, 'email');
      if (!human?.token()) return fail(form, 'verification');
      const result = await post(win, '/api/account/login', {email, password: input(form, 'password').value, turnstileToken: human.token()});
      if (!result.ok) { human.reset(); return fail(form, result.data.error, result.data); }
      sync.signIn(result.data.email || email);
      show('account');
    },
    birth(form) {
      const month = Number(input(form, 'month').value), year = Number(input(form, 'year').value);
      if (!month || !year) return fail(form, 'birth');
      if (!oldEnough(year, month)) { rememberAge(); return show('blocked'); }
      birth = {year, month};
      show('create');
    },
    async create(form) {
      if (!birth) return show('birth');
      const email = normalizeEmail(input(form, 'email').value);
      if (!email) return fail(form, 'email');
      if (normalizeEmail(input(form, 'emailAgain').value) !== email) return fail(form, 'mismatch');
      if (!passwordAllowed(input(form, 'password').value)) return fail(form, 'password');
      if (!human?.token()) return fail(form, 'verification');
      const result = await post(win, '/api/account/register', {email, password: input(form, 'password').value, birthYear: birth.year, birthMonth: birth.month, turnstileToken: human.token()});
      if (result.data.error === 'age') { rememberAge(); return show('blocked'); }
      if (!result.ok) { human.reset(); return fail(form, result.data.error, result.data); }
      birth = null;
      sync.signIn(result.data.email || email);
      show('account');
    },
    async password(form) {
      if (!passwordAllowed(input(form, 'newPassword').value)) return fail(form, 'password');
      const result = await post(win, '/api/account/password', {current: input(form, 'currentPassword').value, password: input(form, 'newPassword').value});
      if (sessionGone(result)) { sync.forget(); return show('signIn', 'expired'); }
      if (!result.ok) return fail(form, result.data.error, result.data);
      show('account', 'passwordChanged');
    },
    async signOut(form) {
      const clearDevice = input(form, 'clearDevice').checked;
      await sync.signOut({clearDevice});
      if (clearDevice) win.location.reload();
      else show('choose');
    },
    async delete(form) {
      const result = await post(win, '/api/account/delete', {password: input(form, 'password').value});
      if (sessionGone(result)) { sync.forget(); return show('signIn', 'expired'); }
      if (!result.ok) return fail(form, result.data.error, result.data);
      sync.forget();
      show('choose', 'deleted');
    },
  };

  button.addEventListener('click', () => {
    show(sync.snapshot().email ? 'account' : 'choose');
    if (!dialog.open) dialog.showModal();
  });
  dialog.addEventListener('close', () => { human?.remove(); human = null; });
  dialog.addEventListener('click', event => {
    const target = event.target.closest('[data-go], [data-close], [data-sync]');
    if (!target) return;
    if (target.dataset.go) show(target.dataset.go);
    else if (target.hasAttribute('data-close')) dialog.close();
    else sync.sync();
  });
  dialog.addEventListener('change', event => {
    if (!event.target.matches('[data-show-password]')) return;
    for (const input of event.target.form.querySelectorAll('input[name="password"]')) input.type = event.target.checked ? 'text' : 'password';
  });
  dialog.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    if (form.dataset.busy) return;
    form.dataset.busy = '1';
    form.setAttribute('aria-busy', 'true');
    try { await handlers[form.dataset.form]?.(form); }
    finally { delete form.dataset.busy; form.removeAttribute('aria-busy'); }
  });
  win.addEventListener('qidolabaccount', event => {
    if (event.detail.status === 'expired' && dialog.open && view === 'account') show('signIn', 'expired');
    else showStatus();
  });
  new win.MutationObserver(fill).observe(doc.documentElement, {attributes: true, attributeFilter: ['lang']});

  fill();
  sync.start();
  return {button, dialog, sync, show};
}
