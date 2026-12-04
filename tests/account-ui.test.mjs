import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';
import worker from '../worker/index.mjs';
import {memoryD1} from './d1-memory.mjs';
import {startAccounts} from '../account-ui.mjs';
import {createApp as createV2} from '../2/app.mjs';
import {ROUNDS24, initialCards, solve24} from '../2/engine.mjs';
import {translate} from '../2/copy.mjs';

const SITE = 'https://qidolab.test';
const html = readFileSync(new URL('../2/index.html', import.meta.url), 'utf8');
const config = {enabled: true, turnstileSiteKey: 'site-key', supportEmail: 'hello@quidence.com'};
const thisYear = new Date().getUTCFullYear();
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (String(input) === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const token = JSON.parse(init.body).response;
    return Response.json(token.startsWith('ok:') ? {success: true, hostname: 'qidolab.test', action: token.slice(3)} : {success: false});
  }
  return realFetch(input, init);
};
const open = [];
after(() => { for (const close of open) close(); globalThis.fetch = realFetch; });
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, what) {
  for (let i = 0; i < 200; i++) { if (check()) return; await tick(5); }
  assert.fail('timed out waiting for ' + what);
}

// One browser on one device: its own storage and cookie, the real /2/ game, the account
// dialog, and the real Worker on a shared in-memory database.
function device(env, path = '/2/?lang=en#24/1') {
  const dom = new JSDOM(html, {url: SITE + path, pretendToBeVisual: true, virtualConsole: new VirtualConsole()});
  const w = dom.window, d = w.document, calls = [];
  let cookie = '';
  w.fetch = async (input, init = {}) => {
    const url = new URL(String(input), w.location.href), method = init.method || 'GET';
    calls.push(`${method} ${url.pathname}`);
    const headers = new Headers(init.headers || {});
    headers.set('CF-Connecting-IP', '203.0.113.5');
    if (cookie) headers.set('Cookie', cookie);
    if (method !== 'GET') headers.set('Origin', url.origin);
    const response = await worker.fetch(new Request(url, {method, headers, body: init.body}), env);
    const set = response.headers.get('Set-Cookie');
    if (set) cookie = /Max-Age=0/.test(set) ? '' : set.split(';')[0];
    return response;
  };
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new w.Event('close')); };
  const human = {renders: [], resets: 0};
  // Like the real widget: a token soon after rendering, and a fresh one after reset().
  w.turnstile = {render(slot, options) { human.renders.push(options); setTimeout(() => options.callback(`ok:${options.action}`)); return 'widget'; },
    reset() { human.resets++; const options = human.renders.at(-1); setTimeout(() => options.callback(`ok:${options.action}`)); }, remove() {}};
  const app = createV2(d), ui = startAccounts(d, config);
  open.push(() => { ui.sync.stop(); app.destroy(); w.close(); });
  const $ = selector => d.querySelector(selector);
  const status = () => ui.sync.snapshot().status;
  return {w, d, $, ui, app, calls, human, status, cookie: () => cookie,
    click: selector => { const el = $(selector); assert.ok(el, selector); el.click(); },
    async submit(form, values = {}) {
      for (const [name, value] of Object.entries(values)) form.elements.namedItem(name).value = value;
      await tick(5);
      form.dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
      await until(() => !form.isConnected || !form.hasAttribute('aria-busy'), 'form');
    },
    solve(round) {
      for (const move of solve24(initialCards(ROUNDS24[round]))) {
        this.click(`[data-card="${move.left}"]`); this.click(`[data-card="${move.right}"]`); this.click(`[data-op="${move.op}"]`);
      }
    },
  };
}

test('the account button sits beside the language menu and opens a guest-first dialog', async () => {
  const one = device({DB: memoryD1(), ACCOUNT_HOST: 'qidolab.test', TURNSTILE_SECRET_KEY: 'live'});
  const button = one.$('.account-button');
  assert.equal(button.nextElementSibling, one.$('#language').closest('label'));
  assert.equal(button.textContent, 'Sign in');
  assert.equal(one.$('.account-dot').getAttribute('aria-hidden'), 'true');
  button.click();
  assert.equal(one.ui.dialog.open, true);
  assert.match(one.ui.dialog.textContent, /playing as a guest: your progress is saved in this browser only/);
  assert.equal(one.d.activeElement, one.$('[data-go="signIn"]'));
  assert.deepEqual(one.calls, [], 'a guest sends nothing, even with the dialog open');
  one.d.documentElement.lang = 'zh-TW';
  await tick();
  assert.equal(button.textContent, '登入');
  assert.match(one.ui.dialog.querySelector('#account-title').textContent, /在每台裝置接著玩/);
});

test('a player too young for an account sends nothing and gets the same answer again', async () => {
  const one = device({DB: memoryD1(), ACCOUNT_HOST: 'qidolab.test', TURNSTILE_SECRET_KEY: 'live'});
  one.click('.account-button');
  one.click('[data-go="birth"]');
  const form = one.$('form[data-form="birth"]');
  assert.equal(form.elements.namedItem('month').value, '', 'no month is chosen in advance');
  assert.equal(form.elements.namedItem('year').value, '', 'no year is chosen in advance');
  assert.ok(form.elements.namedItem('year').querySelector(`option[value="${thisYear}"]`), 'any birth year can be entered');
  assert.doesNotMatch(one.ui.dialog.textContent, /\b14\b/, 'the age limit is not stated before the answer');
  await one.submit(form, {month: '', year: ''});
  assert.equal(form.querySelector('.account-error').textContent, 'Choose a month and a year.');
  await one.submit(form, {month: '3', year: String(thisYear - 10)});
  assert.match(one.ui.dialog.textContent, /An account isn’t available for you\. You can keep playing as a guest/);
  assert.deepEqual(one.calls, []);
  one.click('[data-close]');
  one.click('.account-button');
  one.click('[data-go="birth"]');
  assert.equal(one.$('form[data-form="birth"]'), null, 'the form is not offered again on this browser');
  assert.match(one.ui.dialog.textContent, /keep playing as a guest/);
});

test('progress follows a player from one device to another', async () => {
  const env = {DB: memoryD1(), ACCOUNT_HOST: 'qidolab.test', TURNSTILE_SECRET_KEY: 'live'};
  const phone = device(env);
  phone.solve(0);
  assert.equal(phone.$('#progress').textContent, translate('progress', 'en', {n: 1}));

  phone.click('.account-button');
  phone.click('[data-go="birth"]');
  await phone.submit(phone.$('form[data-form="birth"]'), {month: '1', year: String(thisYear - 30)});
  const create = phone.$('form[data-form="create"]');
  assert.equal(phone.human.renders.at(-1).action, 'register');
  assert.equal(phone.human.renders.at(-1).sitekey, 'site-key');
  assert.match(phone.ui.dialog.textContent, /Puzzles you completed in this browser will be added to your account/);
  await phone.submit(create, {email: 'player@example.com', emailAgain: 'player@exmaple.com', password: 'correct horse'});
  assert.equal(create.querySelector('.account-error').textContent, 'The two email addresses don’t match.');
  await phone.submit(create, {emailAgain: 'player@example.com'});
  await until(() => phone.status() === 'synced', 'first sync');
  assert.match(phone.ui.dialog.textContent, /Signed in as player@example\.com/);
  assert.equal(phone.$('.account-button').dataset.status, 'synced');
  assert.ok(phone.cookie().startsWith('__Host-qidolab_session='));
  assert.ok(!phone.w.localStorage.getItem('qidolab-account-v1').includes('correct horse'), 'no password in storage');

  // A second device signs in and sees round 1 solved, without reloading.
  const laptop = device(env);
  assert.equal(laptop.$('#progress').textContent, translate('progress', 'en', {n: 0}));
  laptop.click('.account-button');
  laptop.click('[data-go="signIn"]');
  const signIn = laptop.$('form[data-form="signIn"]');
  await tick();
  assert.equal(laptop.human.renders.at(-1).action, 'login');
  await laptop.submit(signIn, {email: 'player@example.com', password: 'wrong password'});
  assert.equal(signIn.querySelector('.account-error').textContent, 'Email or password is incorrect.');
  assert.equal(laptop.human.resets, 1, 'a refused try asks for a fresh human check');
  await laptop.submit(signIn, {password: 'correct horse'});
  await until(() => laptop.status() === 'synced', 'laptop sync');
  assert.equal(laptop.$('#progress').textContent, translate('progress', 'en', {n: 1}));

  // Round 2 on the laptop reaches the phone on its next sync.
  laptop.click('[data-round="1"]');
  laptop.solve(1);
  await laptop.ui.sync.sync();
  await phone.ui.sync.sync();
  assert.equal(phone.$('#progress').textContent, translate('progress', 'en', {n: 2}));
  assert.ok(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM facts").get().n >= 2);
});

test('signing out can clear this browser, and deleting the account keeps local progress', async () => {
  const env = {DB: memoryD1(), ACCOUNT_HOST: 'qidolab.test', TURNSTILE_SECRET_KEY: 'live'};
  const one = device(env);
  one.click('.account-button');
  one.click('[data-go="birth"]');
  await one.submit(one.$('form[data-form="birth"]'), {month: '6', year: String(thisYear - 40)});
  await one.submit(one.$('form[data-form="create"]'), {email: 'a@example.com', emailAgain: 'a@example.com', password: 'correct horse'});
  await until(() => one.status() === 'synced', 'sync');
  one.solve(0);
  await one.ui.sync.sync();

  const remove = one.$('form[data-form="delete"]');
  await one.submit(remove, {password: 'not it'});
  assert.equal(remove.querySelector('.account-error').textContent, 'Email or password is incorrect.');
  await one.submit(remove, {password: 'correct horse'});
  assert.match(one.ui.dialog.textContent, /Your account was deleted\./);
  assert.equal(env.DB.sqlite.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(one.$('.account-button').textContent, 'Sign in');
  assert.match(one.w.localStorage.getItem('qidolab-v2-progress-v1'), /"solved":true/, 'progress in this browser stays');

  const two = device(env);
  two.click('.account-button');
  two.click('[data-go="birth"]');
  await two.submit(two.$('form[data-form="birth"]'), {month: '6', year: String(thisYear - 40)});
  await two.submit(two.$('form[data-form="create"]'), {email: 'b@example.com', emailAgain: 'b@example.com', password: 'correct horse'});
  await until(() => two.status() === 'synced', 'sync');
  two.solve(0);
  const language = two.w.localStorage.getItem('quidence-locale-v1');
  assert.ok(language);
  const signOut = two.$('form[data-form="signOut"]');
  signOut.elements.namedItem('clearDevice').checked = true;
  await two.submit(signOut);
  assert.equal(two.w.localStorage.getItem('qidolab-v2-progress-v1'), null, 'progress removed from this browser');
  assert.equal(two.w.localStorage.getItem('qidolab-account-v1'), null);
  assert.equal(two.w.localStorage.getItem('quidence-locale-v1'), language, 'the language choice stays');
  assert.equal(two.cookie(), '', 'the session cookie is cleared');
});

test('with accounts turned off, pages get no button and send nothing', async () => {
  const dom = new JSDOM('<header class="topbar"><a href="/">Q</a><label><select id="language"></select></label></header>', {url: SITE + '/'});
  globalThis.document = dom.window.document;
  await import('../account.mjs');
  assert.equal(dom.window.document.querySelector('.account-button, link[href*="account.css"]'), null);
  delete globalThis.document;
  dom.window.close();
});
