// The admin page's API, for answering players who write in. Cloudflare Access must sit in
// front of /admin/ and /api/admin/; this code also checks Access's signed token itself,
// so the API stays closed on any address Access does not cover (workers.dev, previews).
// Accounts are looked up by exact email only, and passwords can be reset, never read.
import {normalizeEmail} from '../account-shared.mjs';
import {removeUser} from './account.mjs';
import {randomToken, sha256} from './auth.mjs';
import {fail, json, readJson} from './http.mjs';

const DAY = 24 * 60 * 60 * 1000;
const encoder = new TextEncoder(), decoder = new TextDecoder();
const fromBase64Url = text =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=')), c => c.charCodeAt(0));

let cachedKeys = {team: '', at: 0, keys: []};
async function accessKeys(team, refresh) {
  if (!refresh && cachedKeys.team === team && Date.now() - cachedKeys.at < 10 * 60_000) return cachedKeys.keys;
  const response = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error('Access signing keys unavailable');
  cachedKeys = {team, at: Date.now(), keys: (await response.json()).keys || []};
  return cachedKeys.keys;
}

export async function adminIdentity(env, request) {
  const team = String(env.ACCESS_TEAM_DOMAIN || '').trim(), audience = String(env.ACCESS_AUD || '').trim();
  const admins = String(env.ADMIN_EMAILS || '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean);
  if (!team || !audience || !admins.length) return {error: 'unconfigured'};
  const parts = (request.headers.get('Cf-Access-Jwt-Assertion') || '').split('.');
  if (parts.length !== 3) return {error: 'access'};
  try {
    const header = JSON.parse(decoder.decode(fromBase64Url(parts[0])));
    const claims = JSON.parse(decoder.decode(fromBase64Url(parts[1])));
    if (header.alg !== 'RS256') return {error: 'access'};
    const jwk = (await accessKeys(team)).find(key => key.kid === header.kid) || (await accessKeys(team, true)).find(key => key.kid === header.kid);
    if (!jwk) return {error: 'access'};
    const key = await crypto.subtle.importKey('jwk', jwk, {name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256'}, false, ['verify']);
    const signed = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, fromBase64Url(parts[2]), encoder.encode(`${parts[0]}.${parts[1]}`));
    const now = Date.now() / 1000, email = String(claims.email || '').toLowerCase();
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const valid = signed && claims.iss === `https://${team}` && audiences.includes(audience) && claims.exp > now && !(claims.nbf > now + 60);
    return valid && admins.includes(email) ? {email} : {error: 'access'};
  } catch { return {error: 'access'}; }
}

const audit = (env, admin, action, userId, detail = '') =>
  env.DB.prepare('INSERT INTO audit_log (at, admin, action, user_id, detail) VALUES (?1, ?2, ?3, ?4, ?5)').bind(Date.now(), admin, action, userId, detail);

const iso = time => time ? new Date(time).toISOString() : null;

function summarize(facts) {
  const count = test => facts.filter(test).length;
  return {
    solved: count(fact => fact.startsWith('quidence-completed-')),
    extraSteps: count(fact => fact.startsWith('qidolab-branch-completed-')),
    crowns: count(fact => fact.startsWith('qidolab-extreme-completed-')),
    answersViewed: count(fact => fact.startsWith('qidolab-extreme-answer-viewed-')),
    goldenBridge: facts.includes('qidolab-golden-bridge-v1'),
    numberRounds: count(fact => /#[a-z]+\.\d+\.solved$/.test(fact)),
    classics: count(fact => fact.startsWith('qidolab-classics-completed#')),
  };
}

export async function overview(env) {
  const week = Date.now() - 7 * DAY;
  const row = await env.DB.prepare('SELECT COUNT(*) AS users, SUM(created_at > ?1) AS joined, SUM(last_login_at > ?1) AS active, SUM(disabled) AS disabled FROM users').bind(week).first();
  return json({users: row.users, joinedThisWeek: row.joined || 0, signedInThisWeek: row.active || 0, disabled: row.disabled || 0});
}

export async function findUser(env, request) {
  const email = normalizeEmail(new URL(request.url).searchParams.get('email'));
  if (!email) return fail('email', 400);
  const user = await env.DB.prepare('SELECT id, email, created_at, last_login_at, password_changed_at, disabled FROM users WHERE email = ?1').bind(email).first();
  if (!user) return json({user: null});
  const facts = (await env.DB.prepare('SELECT fact FROM facts WHERE user_id = ?1').bind(user.id).all()).results.map(row => row.fact);
  const devices = (await env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?1 AND expires_at > ?2').bind(user.id, Date.now()).first()).n;
  return json({user: {id: user.id, email: user.email, createdAt: iso(user.created_at), lastSignIn: iso(user.last_login_at),
    passwordChangedAt: iso(user.password_changed_at), disabled: Boolean(user.disabled), devicesSignedIn: devices, progress: summarize(facts)}});
}

async function targetUser(env, request) {
  const body = await readJson(request);
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id < 1) return {};
  return {body, user: await env.DB.prepare('SELECT id, email FROM users WHERE id = ?1').bind(id).first()};
}

// A one-time link, valid for a day. Send it only to the account's registered address.
export async function resetLink(env, request, admin) {
  const {user} = await targetUser(env, request);
  if (!user) return fail('missing', 404);
  const token = randomToken(), now = Date.now(), expiresAt = now + DAY;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM reset_tokens WHERE user_id = ?1 OR expires_at < ?2').bind(user.id, now),
    env.DB.prepare('INSERT INTO reset_tokens (id_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)').bind(await sha256(token), user.id, now, expiresAt),
    audit(env, admin, 'reset-link', user.id),
  ]);
  const origin = env.ACCOUNT_HOST ? `https://${env.ACCOUNT_HOST}` : new URL(request.url).origin;
  return json({url: `${origin}/account/reset/#${token}`, email: user.email, expiresAt: iso(expiresAt)});
}

export async function setDisabled(env, request, admin) {
  const {body, user} = await targetUser(env, request);
  if (!user) return fail('missing', 404);
  const disabled = body.disabled === true;
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET disabled = ?1 WHERE id = ?2').bind(disabled ? 1 : 0, user.id),
    ...(disabled ? [env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(user.id), env.DB.prepare('DELETE FROM reset_tokens WHERE user_id = ?1').bind(user.id)] : []),
    audit(env, admin, disabled ? 'disable' : 'enable', user.id),
  ]);
  return json({ok: true});
}

// Deleting asks for the email again, so the wrong account is not removed by a slip.
export async function remove(env, request, admin) {
  const {body, user} = await targetUser(env, request);
  if (!user) return fail('missing', 404);
  if (normalizeEmail(body.email) !== user.email) return fail('confirm', 400);
  await removeUser(env, user.id);
  await audit(env, admin, 'delete', user.id).run();
  return json({ok: true});
}

export async function auditLog(env) {
  const {results} = await env.DB.prepare('SELECT at, admin, action, user_id, detail FROM audit_log ORDER BY id DESC LIMIT 100').all();
  return json({entries: results.map(row => ({at: iso(row.at), admin: row.admin, action: row.action, userId: row.user_id, detail: row.detail}))});
}
