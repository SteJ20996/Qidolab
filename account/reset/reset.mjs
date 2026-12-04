// Completes a one-time password link from the admin page. The token is in the URL
// fragment, so it never reaches server logs, and it leaves the address bar at once.
import {ACCOUNTS} from '../../account-config.mjs';
import {LANGUAGES, text} from '../../account-copy.mjs';
import {passwordAllowed} from '../../account-shared.mjs';
import {createAccountSync} from '../../account-sync.mjs';
import {TURNSTILE_LANGUAGE, errorText, humanCheck, post} from '../../account-ui.mjs';

const doc = document, win = window, select = doc.getElementById('reset-language'), body = doc.getElementById('reset-body');
const token = location.hash.slice(1);
if (token) history.replaceState(null, '', location.pathname + location.search);

let language = new URL(location.href).searchParams.get('lang');
if (!LANGUAGES.includes(language)) { try { language = localStorage.getItem('quidence-locale-v1'); } catch {} }
if (!LANGUAGES.includes(language)) language = 'en';
const t = key => text(language, key, {support: ACCOUNTS.supportEmail});

function fill() {
  doc.documentElement.lang = language;
  select.value = language;
  doc.title = `Qidolab · ${t('resetTitle')}`;
  for (const el of doc.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  const privacy = doc.querySelector('[data-privacy-link]');
  privacy.href = `/privacy/?lang=${language}#accounts`;
  privacy.textContent = t('privacy');
}

const back = () => `<p><a class="account-action-link" href="/?lang=${language}" data-t="backToGames"></a></p>`;
let human = null;
function render() {
  human?.remove();
  if (!token || !ACCOUNTS.enabled) {
    body.innerHTML = `<p data-t="${token ? 'error.unavailable' : 'resetMissing'}"></p>${back()}`;
    return fill();
  }
  body.innerHTML = `<form data-form="reset" novalidate>
    <label class="account-field"><span data-t="newPassword"></span><input name="password" type="password" autocomplete="new-password" aria-describedby="reset-hint"></label>
    <p class="account-note" id="reset-hint" data-t="passwordHint"></p>
    <label class="account-field"><span data-t="passwordAgain"></span><input name="again" type="password" autocomplete="new-password"></label>
    <div class="account-human"></div><p class="account-error" role="alert"></p><button class="account-primary" data-t="save"></button></form>`;
  fill();
  human = humanCheck(win, body.querySelector('.account-human'), {siteKey: ACCOUNTS.turnstileSiteKey, action: 'reset', language: TURNSTILE_LANGUAGE[language]});
}

body.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target, error = code => { form.querySelector('.account-error').textContent = errorText(language, code, {}, ACCOUNTS.supportEmail); };
  if (form.dataset.busy) return;
  if (!passwordAllowed(form.elements.namedItem('password').value)) return error('password');
  if (form.elements.namedItem('password').value !== form.elements.namedItem('again').value) return error('passwordMismatch');
  if (!human?.token()) return error('verification');
  form.dataset.busy = '1';
  const result = await post(win, '/api/account/reset', {token, password: form.elements.namedItem('password').value, turnstileToken: human.token()});
  delete form.dataset.busy;
  if (!result.ok) { human.reset(); return error(result.data.error); }
  human.remove();
  createAccountSync(win).signIn(result.data.email);
  body.innerHTML = `<p class="account-notice" role="status" data-t="resetDone"></p>${back()}`;
  fill();
});

select.addEventListener('change', () => {
  language = select.value;
  try { localStorage.setItem('quidence-locale-v1', language); } catch {}
  fill();
});

render();
