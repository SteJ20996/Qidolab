import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import worker from '../worker/index.mjs';
import {SCHEMA} from '../worker/schema.mjs';
import {memoryD1} from './d1-memory.mjs';

const SITE = 'https://qidolab.test';
const year = new Date().getUTCFullYear();
const adult = {birthYear: year - 30, birthMonth: 1};

// Turnstile tokens in these tests name their action: "ok:login" passes for login only.
// Access signing keys come from a key pair made here.
const keyPair = await crypto.subtle.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign', 'verify']);
const publicJwk = {...await crypto.subtle.exportKey('jwk', keyPair.publicKey), kid: 'test-key', alg: 'RS256', use: 'sig'};
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
    const token = JSON.parse(init.body).response;
    return Response.json(token.startsWith('ok:') ? {success: true, hostname: 'qidolab.test', action: token.slice(3)} : {success: false});
  }
  if (url === 'https://team.cloudflareaccess.com/cdn-cgi/access/certs') return Response.json({keys: [publicJwk]});
  return realFetch(input, init);
};
const b64url = data => Buffer.from(typeof data === 'string' ? data : new Uint8Array(data)).toString('base64url');
async function accessToken(claims) {
  const head = b64url(JSON.stringify({alg: 'RS256', kid: 'test-key'}));
  const body = b64url(JSON.stringify({iss: 'https://team.cloudflareaccess.com', aud: ['aud-tag'], exp: Date.now() / 1000 + 300, ...claims}));
  return `${head}.${body}.${b64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, new TextEncoder().encode(`${head}.${body}`)))}`;
}

function site(extra = {}) {
  const env = {DB: memoryD1(), ACCOUNT_HOST: 'qidolab.test', TURNSTILE_SECRET_KEY: 'live-secret', ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud-tag', ADMIN_EMAILS: 'Admin@Quidence.com', ...extra};
  async function call(method, path, {body, cookie, ip = '203.0.113.1', origin = SITE, host = SITE, access} = {}) {
    const headers = {'CF-Connecting-IP': ip};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (cookie) headers.Cookie = cookie;
    if (method !== 'GET' && origin) headers.Origin = origin;
    if (access) headers['Cf-Access-Jwt-Assertion'] = access;
    const response = await worker.fetch(new Request(host + path, {method, headers, body: body === undefined ? undefined : JSON.stringify(body)}), env);
    const setCookie = response.headers.get('Set-Cookie') || '';
    return {status: response.status, data: await response.json(), setCookie, cookie: setCookie.split(';')[0], headers: response.headers};
  }
  const register = (email, password = 'correct horse', more = {}) =>
    call('POST', '/api/account/register', {body: {email, password, ...adult, turnstileToken: 'ok:register', ...more}});
  const login = (email, password, more = {}) => call('POST', '/api/account/login', {body: {email, password, turnstileToken: 'ok:login'}, ...more});
  const admin = async (method, path, body, email = 'admin@quidence.com') => call(method, path, {body, access: await accessToken({email})});
  return {env, call, register, login, admin, rows: sql => env.DB.sqlite.prepare(sql).all()};
}

test('the API stays closed without a database, off the real host, and to other origins', async () => {
  const closed = site({DB: undefined});
  assert.equal((await closed.call('GET', '/api/account/me')).status, 503);
  const s = site();
  assert.equal((await s.call('GET', '/api/account/me', {host: 'https://qidolab.example.workers.dev'})).data.error, 'unavailable');
  assert.equal((await s.call('POST', '/api/account/login', {body: {}, origin: 'https://evil.test'})).status, 403);
  assert.equal((await s.call('POST', '/api/account/login', {body: {}, origin: null})).status, 403);
  assert.equal((await s.call('GET', '/api/account/login')).status, 404);
  const page = await worker.fetch(new Request(SITE + '/missing'), {ASSETS: {fetch: async () => new Response('asset', {status: 404})}});
  assert.equal(await page.text(), 'asset', 'non-API paths go to static assets');
});

test('sign-up checks age before anything is stored, then Turnstile, and keeps only a password hash', async () => {
  const s = site();
  for (const [birth, error] of [[{birthYear: year - 10, birthMonth: 1}, 'age'], [{birthYear: undefined, birthMonth: undefined}, 'age']]) {
    const response = await s.register('kid@example.com', 'correct horse', birth);
    assert.equal(response.data.error, error);
  }
  assert.equal((await s.register('not-an-email')).data.error, 'email');
  assert.equal((await s.register('a@example.com', 'short')).data.error, 'password');
  assert.equal((await s.register('a@example.com', 'correct horse', {turnstileToken: 'ok:login'})).data.error, 'verification');
  assert.equal((await s.register('a@example.com', 'correct horse', {turnstileToken: 'robot'})).data.error, 'verification');
  assert.equal(s.rows('SELECT * FROM users').length, 0, 'nothing stored for refused sign-ups');

  const ok = await s.register(' Player@Example.com ');
  assert.equal(ok.status, 200);
  assert.equal(ok.data.email, 'player@example.com');
  assert.match(ok.setCookie, /^__Host-qidolab_session=[\w-]{40,}; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=15552000$/);
  assert.deepEqual((await s.call('GET', '/api/account/me', {cookie: ok.cookie})).data, {email: 'player@example.com'});
  const [user] = s.rows('SELECT * FROM users');
  assert.match(user.password_hash, /^pbkdf2_sha256\$100000\$/);
  assert.ok(!JSON.stringify(user).includes('correct horse'));
  assert.ok(!Object.keys(user).some(column => /birth/.test(column)), 'the birth date is not stored');
  assert.notEqual(s.rows('SELECT id_hash FROM sessions')[0].id_hash, ok.cookie.split('=')[1], 'only a hash of the session token is stored');
  assert.equal((await s.register('player@example.com')).data.error, 'taken');
});

test('Turnstile test keys and the local bypass work on localhost only', async () => {
  const bypass = site({ACCOUNT_HOST: '', TURNSTILE_TEST_BYPASS: 'true'});
  const body = {email: 'dev@example.com', password: 'correct horse', ...adult, turnstileToken: 'anything'};
  assert.equal((await bypass.call('POST', '/api/account/register', {body})).data.error, 'verification', 'not on the real site');
  assert.equal((await bypass.call('POST', '/api/account/register', {body, host: 'http://localhost:8787', origin: 'http://localhost:8787'})).status, 200);
  const test = site({ACCOUNT_HOST: '', TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA'});
  assert.equal((await test.call('POST', '/api/account/register', {body})).data.error, 'unavailable', 'a test secret on the real site is refused');
});

test('sign-up is limited per network', async () => {
  const s = site();
  for (let i = 0; i < 10; i++) assert.equal((await s.register(`p${i}@example.com`)).status, 200);
  assert.equal((await s.register('p10@example.com')).data.error, 'locked');
  assert.equal((await s.register('p10@example.com', 'correct horse', {})).status, 429);
  assert.equal((await s.call('POST', '/api/account/register', {ip: '198.51.100.9', body: {email: 'p10@example.com', password: 'correct horse', ...adult, turnstileToken: 'ok:register'}})).status, 200);
});

test('sign-in locks after five wrong tries from a network, even when they arrive at once', async () => {
  const s = site();
  await s.register('player@example.com');
  assert.equal((await s.login('player@example.com', 'wrong', {})).data.error, 'invalid');
  assert.equal((await s.login('nobody@example.com', 'wrong')).data.error, 'invalid', 'an unknown email looks the same');
  const burst = await Promise.all(Array.from({length: 8}, () => s.login('player@example.com', 'wrong')));
  assert.ok(burst.some(response => response.data.error === 'locked'));
  assert.equal((await s.login('player@example.com', 'correct horse')).data.error, 'locked');
  assert.equal((await s.login('player@example.com', 'correct horse', {ip: '198.51.100.9'})).status, 200, 'the owner elsewhere is not locked out');
  assert.equal((await s.call('POST', '/api/account/login', {body: {email: 'player@example.com', password: 'correct horse', turnstileToken: 'ok:register'}, ip: '192.0.2.7'})).data.error, 'verification');
});

test('progress sync stores only known records and tells a device when it fell behind', async () => {
  const s = site();
  const phone = (await s.register('player@example.com')).cookie;
  const laptop = (await s.login('player@example.com', 'correct horse')).cookie;
  assert.deepEqual((await s.call('GET', '/api/progress', {cookie: phone})).data, {rev: 0, facts: []});
  assert.deepEqual((await s.call('GET', '/api/progress?rev=0', {cookie: phone})).data, {rev: 0, unchanged: true});
  const saved = await s.call('POST', '/api/progress', {cookie: phone, body: {rev: 0, facts: ['quidence-completed-water-v1', 'qidolab-classics-completed#fox', 'made-up', 'quidence-completed-water-v1']}});
  assert.deepEqual(saved.data, {rev: 1});
  assert.deepEqual(s.rows('SELECT fact FROM facts ORDER BY fact').map(row => row.fact), ['qidolab-classics-completed#fox', 'quidence-completed-water-v1']);
  // The laptop still thinks rev 0: it gets every record back with its own save.
  const behind = await s.call('POST', '/api/progress', {cookie: laptop, body: {rev: 0, facts: ['qidolab-four-new-v1#tally.0.solved']}});
  assert.equal(behind.data.rev, 2);
  assert.deepEqual(behind.data.facts.sort(), ['qidolab-classics-completed#fox', 'qidolab-four-new-v1#tally.0.solved', 'quidence-completed-water-v1']);
  assert.deepEqual((await s.call('POST', '/api/progress', {cookie: laptop, body: {rev: 2, facts: ['quidence-completed-water-v1']}})).data, {rev: 2}, 'nothing new, nothing written');
  assert.equal((await s.call('GET', '/api/progress?rev=1', {cookie: phone})).data.facts.length, 3);
  assert.equal((await s.call('GET', '/api/progress')).status, 401);
  assert.equal((await s.call('POST', '/api/progress', {cookie: phone, body: {facts: 'all'}})).status, 400);
});

test('a first sync can carry every record at once', async () => {
  const s = site();
  const cookie = (await s.register('player@example.com')).cookie;
  const {FACTS} = await import('../account-shared.mjs');
  const saved = await s.call('POST', '/api/progress', {cookie, body: {rev: 0, facts: [...FACTS]}});
  assert.deepEqual(saved.data, {rev: 1});
  assert.equal(s.rows('SELECT COUNT(*) AS n FROM facts')[0].n, FACTS.size);
  assert.equal((await s.call('POST', '/api/progress', {cookie, body: {rev: 1, facts: [...FACTS, 'extra']}})).status, 400, 'no more than every record');
});

test('a save that races another device still brings back that device\'s records', async () => {
  const s = site();
  const cookie = (await s.register('player@example.com')).cookie;
  // Another device saves after this request read the account and before it writes.
  const prepare = s.env.DB.prepare;
  s.env.DB.prepare = sql => {
    if (sql.startsWith('UPDATE users SET facts_rev')) {
      s.env.DB.prepare = prepare;
      s.env.DB.sqlite.exec("INSERT INTO facts VALUES (1, 'quidence-completed-lights-v1', 0); UPDATE users SET facts_rev = facts_rev + 1");
    }
    return prepare(sql);
  };
  const response = await s.call('POST', '/api/progress', {cookie, body: {rev: 0, facts: ['quidence-completed-water-v1']}});
  assert.equal(response.data.rev, 2);
  assert.deepEqual(response.data.facts.sort(), ['quidence-completed-lights-v1', 'quidence-completed-water-v1']);
});

test('changing the password signs out other devices; deleting removes everything', async () => {
  const s = site();
  const phone = (await s.register('player@example.com')).cookie;
  const laptop = (await s.login('player@example.com', 'correct horse')).cookie;
  await s.call('POST', '/api/progress', {cookie: phone, body: {rev: 0, facts: ['quidence-completed-water-v1']}});
  assert.equal((await s.call('POST', '/api/account/password', {cookie: phone, body: {current: 'nope', password: 'new password'}})).data.error, 'invalid');
  assert.equal((await s.call('POST', '/api/account/password', {cookie: phone, body: {current: 'correct horse', password: 'new'}})).data.error, 'password');
  assert.equal((await s.call('POST', '/api/account/password', {cookie: phone, body: {current: 'correct horse', password: 'new password'}})).status, 200);
  assert.equal((await s.call('GET', '/api/account/me', {cookie: laptop})).status, 401);
  assert.equal((await s.call('GET', '/api/account/me', {cookie: phone})).status, 200);
  assert.equal((await s.login('player@example.com', 'new password', {ip: '198.51.100.2'})).status, 200);

  const exported = await s.call('GET', '/api/account/export', {cookie: phone});
  assert.match(exported.headers.get('Content-Disposition'), /attachment/);
  assert.equal(exported.data.email, 'player@example.com');
  assert.deepEqual(exported.data.completionRecords.map(row => row.record), ['quidence-completed-water-v1']);

  assert.equal((await s.call('POST', '/api/account/delete', {cookie: phone, body: {password: 'correct horse'}})).data.error, 'invalid');
  const deleted = await s.call('POST', '/api/account/delete', {cookie: phone, body: {password: 'new password'}});
  assert.equal(deleted.status, 200);
  assert.match(deleted.setCookie, /Max-Age=0/);
  for (const table of ['users', 'facts', 'sessions', 'reset_tokens']) assert.equal(s.rows(`SELECT * FROM ${table}`).length, 0, table);
});

test('the admin API needs a valid Access token for an allowed email', async () => {
  const s = site();
  assert.equal((await site({ACCESS_AUD: ''}).admin('GET', '/api/admin/overview')).status, 503);
  assert.equal((await s.call('GET', '/api/admin/overview')).status, 403);
  assert.equal((await s.admin('GET', '/api/admin/overview', undefined, 'someone@example.com')).status, 403);
  assert.equal((await s.call('GET', '/api/admin/overview', {access: await accessToken({email: 'admin@quidence.com', aud: ['other']})})).status, 403);
  assert.equal((await s.call('GET', '/api/admin/overview', {access: await accessToken({email: 'admin@quidence.com', exp: Date.now() / 1000 - 1})})).status, 403);
  const forged = (await accessToken({email: 'someone@example.com'})).split('.');
  forged[1] = b64url(JSON.stringify({iss: 'https://team.cloudflareaccess.com', aud: ['aud-tag'], exp: Date.now() / 1000 + 300, email: 'admin@quidence.com'}));
  assert.equal((await s.call('GET', '/api/admin/overview', {access: forged.join('.')})).status, 403, 'an edited token fails the signature');
  assert.deepEqual((await s.admin('GET', '/api/admin/overview')).data, {users: 0, joinedThisWeek: 0, signedInThisWeek: 0, disabled: 0});
});

test('admin: look up one account, reset its password by link, turn it off, delete it', async () => {
  const s = site();
  const player = (await s.register('player@example.com')).cookie;
  await s.call('POST', '/api/progress', {cookie: player, body: {rev: 0, facts: ['quidence-completed-water-v1', 'qidolab-extreme-completed-water-v1', 'qidolab-four-new-v1#both.2.solved', 'qidolab-four-new-v1#both.2.helped']}});
  assert.deepEqual((await s.admin('GET', '/api/admin/user?email=nobody@example.com')).data, {user: null});
  const {user} = (await s.admin('GET', '/api/admin/user?email=Player@example.com')).data;
  assert.equal(user.email, 'player@example.com');
  assert.deepEqual(user.progress, {solved: 1, extraSteps: 0, crowns: 1, answersViewed: 0, goldenBridge: false, numberRounds: 1, classics: 0});
  assert.equal(user.devicesSignedIn, 1);
  assert.ok(!('password_hash' in user) && !JSON.stringify(user).includes('pbkdf2'));

  const link = (await s.admin('POST', '/api/admin/reset-link', {id: user.id})).data;
  assert.match(link.url, /^https:\/\/qidolab\.test\/account\/reset\/#[\w-]{40,}$/);
  const token = link.url.split('#')[1];
  assert.equal((await s.call('POST', '/api/account/reset', {body: {token, password: 'brand new pass', turnstileToken: 'ok:login'}})).data.error, 'verification');
  const reset = await s.call('POST', '/api/account/reset', {body: {token, password: 'brand new pass', turnstileToken: 'ok:reset'}});
  assert.equal(reset.status, 200);
  assert.equal((await s.call('GET', '/api/account/me', {cookie: player})).status, 401, 'a reset signs out every device');
  assert.equal((await s.call('POST', '/api/account/reset', {body: {token, password: 'another pass', turnstileToken: 'ok:reset'}})).data.error, 'expired', 'links work once');
  assert.equal((await s.login('player@example.com', 'brand new pass')).status, 200);

  assert.equal((await s.admin('POST', '/api/admin/disable', {id: user.id, disabled: true})).status, 200);
  assert.equal((await s.call('GET', '/api/account/me', {cookie: reset.cookie})).status, 401);
  assert.equal((await s.login('player@example.com', 'brand new pass', {ip: '198.51.100.3'})).data.error, 'disabled');
  await s.admin('POST', '/api/admin/disable', {id: user.id, disabled: false});
  assert.equal((await s.login('player@example.com', 'brand new pass', {ip: '198.51.100.4'})).status, 200);

  assert.equal((await s.admin('POST', '/api/admin/delete', {id: user.id, email: 'wrong@example.com'})).data.error, 'confirm');
  assert.equal((await s.admin('POST', '/api/admin/delete', {id: user.id, email: 'player@example.com'})).status, 200);
  assert.equal(s.rows('SELECT * FROM users').length + s.rows('SELECT * FROM facts').length, 0);
  const {entries} = (await s.admin('GET', '/api/admin/audit')).data;
  assert.deepEqual(entries.map(entry => entry.action), ['delete', 'enable', 'disable', 'reset-link']);
  assert.ok(entries.every(entry => entry.admin === 'admin@quidence.com' && entry.userId === user.id && !entry.detail.includes('@')));
});

test('the migration file and the Worker create the same tables', () => {
  const sql = readFileSync(new URL('../worker/migrations/0001_accounts.sql', import.meta.url), 'utf8');
  const statements = sql.split('\n').filter(line => line && !line.startsWith('--')).map(line => line.replace(/;$/, ''));
  assert.deepEqual(statements, SCHEMA);
});
