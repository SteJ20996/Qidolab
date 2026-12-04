import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import worker from '../worker/index.mjs';
import {memoryD1} from './d1-memory.mjs';

// The admin page, against the real Worker. Cloudflare Access adds a signed token to each
// request at the edge; here the test's network layer adds one made with a local key.
const SITE = 'https://qidolab.test';
const keys = await crypto.subtle.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign', 'verify']);
const jwk = {...await crypto.subtle.exportKey('jwk', keys.publicKey), kid: 'k1', alg: 'RS256', use: 'sig'};
const b64url = data => Buffer.from(typeof data === 'string' ? data : new Uint8Array(data)).toString('base64url');
const head = b64url(JSON.stringify({alg: 'RS256', kid: 'k1'}));
const body = b64url(JSON.stringify({iss: 'https://team.cloudflareaccess.com', aud: ['aud'], email: 'admin@quidence.com', exp: Date.now() / 1000 + 600}));
const token = `${head}.${body}.${b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${head}.${body}`)))}`;

const env = {DB: memoryD1(), ACCOUNT_HOST: 'qidolab.test', TURNSTILE_SECRET_KEY: 'live', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud', ADMIN_EMAILS: 'admin@quidence.com'};
const dom = new JSDOM(readFileSync(new URL('../admin/index.html', import.meta.url), 'utf8'), {url: SITE + '/admin/'});
const w = dom.window, d = w.document;
const copied = [];
globalThis.document = d;
Object.defineProperty(globalThis, 'navigator', {value: {clipboard: {writeText: async text => { copied.push(text); }}}, configurable: true});
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input), SITE);
  if (url.href === 'https://team.cloudflareaccess.com/cdn-cgi/access/certs') return Response.json({keys: [jwk]});
  if (url.href === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') return Response.json({success: true, hostname: 'qidolab.test', action: JSON.parse(init.body).response});
  const headers = new Headers(init.headers || {});
  headers.set('Cf-Access-Jwt-Assertion', token);
  if ((init.method || 'GET') !== 'GET') headers.set('Origin', SITE);
  return worker.fetch(new Request(url, {method: init.method || 'GET', headers, body: init.body}), env);
};
const register = email => worker.fetch(new Request(SITE + '/api/account/register', {method: 'POST', headers: {'Content-Type': 'application/json', Origin: SITE},
  body: JSON.stringify({email, password: 'correct horse', birthYear: 1990, birthMonth: 1, turnstileToken: 'register'})}), env);
const settle = () => new Promise(resolve => setTimeout(resolve, 30));
const $ = selector => d.querySelector(selector);

test('the admin page looks up an account, makes a reset link, turns it off and deletes it', async () => {
  await register('player@example.com');
  await import('../admin/admin.mjs');
  await settle();
  assert.equal($('[data-stat="users"]').textContent, '1');
  assert.equal($('#admin-error').hidden, true);

  const lookup = $('#lookup');
  lookup.elements.namedItem('email').value = 'nobody@example.com';
  lookup.dispatchEvent(new w.Event('submit', {cancelable: true}));
  await settle();
  assert.match($('#result').textContent, /找不到使用這個 Email 的帳號/);

  lookup.elements.namedItem('email').value = 'Player@Example.com';
  lookup.dispatchEvent(new w.Event('submit', {cancelable: true}));
  await settle();
  assert.match($('#result h3').textContent, /player@example\.com/);
  assert.match($('#result').textContent, /原題 0\/18/);
  assert.doesNotMatch($('#result').innerHTML, /pbkdf2|correct horse/);

  $('[data-act="reset-link"]').click();
  await settle();
  assert.match($('#link-output strong').textContent, /只寄到：player@example\.com/);
  const link = $('#link-output input').value;
  assert.match(link, /^https:\/\/qidolab\.test\/account\/reset\/#[\w-]{40,}$/);
  assert.ok($('#link-output textarea').value.includes(link));
  $('[data-copy="link"]').click();
  await settle();
  assert.deepEqual(copied, [link]);

  $('[data-act="toggle"]').click();
  await settle();
  assert.match($('#result').textContent, /已停用/);
  assert.equal($('[data-stat="disabled"]').textContent, '1');

  const remove = $('#delete-form');
  remove.elements.namedItem('email').value = 'someone-else@example.com';
  remove.dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await settle();
  assert.match($('#admin-error').textContent, /輸入的 Email 和這個帳號不符/);
  remove.elements.namedItem('email').value = 'player@example.com';
  remove.dispatchEvent(new w.Event('submit', {cancelable: true, bubbles: true}));
  await settle();
  assert.match($('#result').textContent, /已刪除/);
  assert.equal($('[data-stat="users"]').textContent, '0');
  assert.deepEqual([...d.querySelectorAll('#audit td:nth-child(3)')].map(td => td.textContent), ['刪除帳號', '停用帳號', '產生重設連結']);
  dom.window.close();
});
