// Sign-in building blocks: random tokens, password hashes, sessions, attempt limits
// and the Cloudflare Turnstile check. Only hashes of tokens and passwords are stored,
// so neither the database nor the admin page can reveal a password.
import {isLocalHost} from './http.mjs';

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const encoder = new TextEncoder();
const base64 = bytes => btoa(String.fromCharCode(...bytes));
const unbase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

export function randomToken(bytes = 32) {
  return base64(crypto.getRandomValues(new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(text) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

// Compares in time that does not depend on where the bytes differ.
function sameBytes(a, b) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

// Workers allow at most 100,000 PBKDF2 iterations. One hash takes roughly 15 ms of CPU,
// more than the Workers Free plan's 10 ms per request: see docs/accounts-setup.md.
const ITERATIONS = 100_000;
async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt, iterations}, key, 256));
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2_sha256$${ITERATIONS}$${base64(salt)}$${base64(await derive(password, salt, ITERATIONS))}`;
}

// An unknown email is checked against this, so it takes as long as a wrong password.
const NOBODY = `pbkdf2_sha256$${ITERATIONS}$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=`;
export async function checkPassword(password, stored) {
  const [scheme, rounds, salt, hash] = (stored || NOBODY).split('$');
  const iterations = Number(rounds);
  if (scheme !== 'pbkdf2_sha256' || !Number.isInteger(iterations) || iterations < 1 || iterations > ITERATIONS) return false;
  const matches = sameBytes(await derive(String(password), unbase64(salt), iterations), unbase64(hash));
  return Boolean(stored) && matches;
}

// __Host- cookies can only be set by this exact host over HTTPS. A session lasts while it
// is used at least every 60 days, and at most 180 days.
const COOKIE = '__Host-qidolab_session';
const SESSION_MAX = 180 * DAY, SESSION_IDLE = 60 * DAY;
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
export const clearCookie = () => cookie('', 0);

function readCookie(request) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE) return value.join('=');
  }
  return '';
}

export async function startSession(env, userId) {
  const token = randomToken(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?1').bind(now),
    env.DB.prepare('INSERT INTO sessions (id_hash, user_id, created_at, last_seen, expires_at) VALUES (?1, ?2, ?3, ?3, ?4)')
      .bind(await sha256(token), userId, now, now + SESSION_IDLE),
  ]);
  return cookie(token, SESSION_MAX / 1000);
}

// The signed-in account, or null. A session is touched at most once a day to save writes.
export async function readSession(env, request) {
  const token = readCookie(request);
  if (!token || token.length > 100) return null;
  const idHash = await sha256(token), now = Date.now();
  const row = await env.DB.prepare('SELECT s.user_id, s.created_at, s.last_seen, s.expires_at, u.email, u.disabled, u.facts_rev, u.password_hash FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?1')
    .bind(idHash).first();
  if (!row) return null;
  if (row.expires_at < now || row.disabled) {
    await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?1').bind(idHash).run();
    return null;
  }
  if (now - row.last_seen > DAY) {
    await env.DB.prepare('UPDATE sessions SET last_seen = ?1, expires_at = ?2 WHERE id_hash = ?3')
      .bind(now, Math.min(row.created_at + SESSION_MAX, now + SESSION_IDLE), idHash).run();
  }
  return {userId: row.user_id, email: row.email, factsRev: row.facts_rev, passwordHash: row.password_hash, idHash};
}

export async function endSession(env, request) {
  const token = readCookie(request);
  if (token && token.length <= 100) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?1').bind(await sha256(token)).run();
}

// Every try is counted before the password is checked, in one statement, so a burst of
// parallel requests cannot slip past a limit. A limit keyed on email and network stops
// guessing without letting a stranger elsewhere lock the owner out.
export const LIMITS = {
  signInHere: {max: 5, forgetMs: 15 * MINUTE, lockMs: 15 * MINUTE},
  signInAnywhere: {max: 30, forgetMs: HOUR, lockMs: HOUR},
  signUp: {max: 10, forgetMs: HOUR, lockMs: HOUR},
  reset: {max: 10, forgetMs: HOUR, lockMs: HOUR},
};

async function claim(env, key, rule, now) {
  const row = await env.DB.prepare(
    'INSERT INTO attempts (key, count, locked_until, updated_at) VALUES (?1, 1, 0, ?2) ON CONFLICT(key) DO UPDATE SET ' +
    'count = CASE WHEN attempts.locked_until > ?2 THEN attempts.count WHEN ?2 - attempts.updated_at < ?3 THEN attempts.count + 1 ELSE 1 END, ' +
    'updated_at = CASE WHEN attempts.locked_until > ?2 THEN attempts.updated_at ELSE ?2 END RETURNING count, locked_until',
  ).bind(key, now, rule.forgetMs).first();
  return {count: row?.count ?? 1, lockedUntil: row?.locked_until ?? 0};
}

async function lock(env, key, rule, now) {
  await env.DB.prepare('UPDATE attempts SET count = 0, locked_until = ?2, updated_at = ?3 WHERE key = ?1').bind(key, now + rule.lockMs, now).run();
  return Math.ceil(rule.lockMs / 1000);
}

// entries: [key, rule] pairs. lockedSec > 0 means this try must stop.
export async function beginAttempt(env, entries) {
  const now = Date.now(), states = [];
  let lockedSec = 0;
  for (const [key, rule] of entries) {
    const state = await claim(env, key, rule, now);
    states.push([key, rule, state]);
    if (state.lockedUntil > now) lockedSec = Math.max(lockedSec, Math.ceil((state.lockedUntil - now) / 1000));
    else if (state.count > rule.max) lockedSec = Math.max(lockedSec, await lock(env, key, rule, now));
  }
  return {
    lockedSec,
    async failed() {
      let started = 0;
      for (const [key, rule, state] of states) if (state.count >= rule.max) started = Math.max(started, await lock(env, key, rule, Date.now()));
      return started;
    },
    async succeeded() {
      await env.DB.batch(states.map(([key]) => env.DB.prepare('DELETE FROM attempts WHERE key = ?1').bind(key)));
    },
  };
}

// Counters older than a day are no longer needed; they hold networks' IP addresses.
export const forgetOldAttempts = env =>
  env.DB.prepare('DELETE FROM attempts WHERE updated_at < ?1 AND locked_until < ?1').bind(Date.now() - DAY).run();

// Server-side Turnstile check. Cloudflare's test keys always pass and report another
// hostname, so they are accepted on localhost only. TURNSTILE_TEST_BYPASS, for local
// development, also works on localhost only: never set it in the Cloudflare dashboard.
const TEST_SECRET = /^[123]x0{8}/;
export async function verifyHuman(env, request, token, action) {
  const secret = env.TURNSTILE_SECRET_KEY || '', url = new URL(request.url);
  if (env.TURNSTILE_TEST_BYPASS === 'true' && isLocalHost(url)) return 'ok';
  const testing = TEST_SECRET.test(secret);
  if (!secret || (testing && !isLocalHost(url))) return 'unavailable';
  if (typeof token !== 'string' || !token || token.length > 2048) return 'failed';
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({secret, response: token, remoteip: request.headers.get('CF-Connecting-IP') || undefined}),
    });
    if (!response.ok) return 'unavailable';
    const result = await response.json();
    if (result.success !== true) return 'failed';
    return testing || (result.hostname === url.hostname && result.action === action) ? 'ok' : 'failed';
  } catch { return 'unavailable'; }
}
