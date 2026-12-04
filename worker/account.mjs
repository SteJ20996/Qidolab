// The player-facing account API. Guests never call it; everything here needs either a
// sign-in form (checked by Turnstile and attempt limits) or a session cookie.
import {FACTS, normalizeEmail, oldEnough, passwordAllowed} from '../account-shared.mjs';
import {LIMITS, beginAttempt, checkPassword, clearCookie, endSession, forgetOldAttempts, hashPassword, readSession, sha256, startSession, verifyHuman} from './auth.mjs';
import {clientIp, fail, json, readJson} from './http.mjs';

async function human(env, request, body, action) {
  const result = await verifyHuman(env, request, body.turnstileToken, action);
  if (result === 'unavailable') return fail('unavailable', 503);
  if (result === 'failed') return fail('verification', 400);
  return null;
}

const signedIn = (data, setCookie) => json({ok: true, ...data}, 200, {'Set-Cookie': setCookie});

export async function register(env, request) {
  const body = await readJson(request);
  if (!body) return fail('invalid', 400);
  // The age answer is checked before anything else; an email is never kept for it.
  if (!oldEnough(Number(body.birthYear), Number(body.birthMonth))) return fail('age', 400);
  const email = normalizeEmail(body.email);
  if (!email) return fail('email', 400);
  if (!passwordAllowed(body.password)) return fail('password', 400);
  const blocked = await human(env, request, body, 'register');
  if (blocked) return blocked;
  const attempt = await beginAttempt(env, [[`signup|${clientIp(request)}`, LIMITS.signUp]]);
  if (attempt.lockedSec) return fail('locked', 429, {retryAfterSec: attempt.lockedSec});
  await forgetOldAttempts(env);
  if (await env.DB.prepare('SELECT id FROM users WHERE email = ?1').bind(email).first()) return fail('taken', 409);
  const now = Date.now();
  const user = await env.DB.prepare('INSERT INTO users (email, password_hash, created_at, last_login_at, password_changed_at, age_checked_at) VALUES (?1, ?2, ?3, ?3, ?3, ?3) ON CONFLICT(email) DO NOTHING RETURNING id')
    .bind(email, await hashPassword(body.password), now).first();
  if (!user) return fail('taken', 409);
  return signedIn({email}, await startSession(env, user.id));
}

export async function login(env, request) {
  const body = await readJson(request);
  if (!body) return fail('invalid', 400);
  const email = normalizeEmail(body.email);
  if (!email || typeof body.password !== 'string' || body.password.length > 1000) return fail('invalid', 401);
  const blocked = await human(env, request, body, 'login');
  if (blocked) return blocked;
  const attempt = await beginAttempt(env, [[`signin|${email}|${clientIp(request)}`, LIMITS.signInHere], [`signin|${email}`, LIMITS.signInAnywhere]]);
  if (attempt.lockedSec) return fail('locked', 429, {retryAfterSec: attempt.lockedSec});
  const user = await env.DB.prepare('SELECT id, password_hash, disabled FROM users WHERE email = ?1').bind(email).first();
  if (!(await checkPassword(body.password, user?.password_hash))) {
    const lockedSec = await attempt.failed();
    return lockedSec ? fail('locked', 429, {retryAfterSec: lockedSec}) : fail('invalid', 401);
  }
  await attempt.succeeded();
  if (user.disabled) return fail('disabled', 403);
  await env.DB.prepare('UPDATE users SET last_login_at = ?1 WHERE id = ?2').bind(Date.now(), user.id).run();
  await forgetOldAttempts(env);
  return signedIn({email}, await startSession(env, user.id));
}

export async function logout(env, request) {
  await endSession(env, request);
  return json({ok: true}, 200, {'Set-Cookie': clearCookie()});
}

export async function me(env, request) {
  const session = await readSession(env, request);
  return session ? json({email: session.email}) : fail('signedOut', 401);
}

export async function changePassword(env, request) {
  const session = await readSession(env, request);
  if (!session) return fail('signedOut', 401);
  const body = await readJson(request);
  if (!body || typeof body.current !== 'string') return fail('invalid', 400);
  if (!passwordAllowed(body.password)) return fail('password', 400);
  const attempt = await beginAttempt(env, [[`password|${session.userId}`, LIMITS.signInHere]]);
  if (attempt.lockedSec) return fail('locked', 429, {retryAfterSec: attempt.lockedSec});
  if (!(await checkPassword(body.current, session.passwordHash))) {
    const lockedSec = await attempt.failed();
    return lockedSec ? fail('locked', 429, {retryAfterSec: lockedSec}) : fail('invalid', 401);
  }
  await attempt.succeeded();
  // A new password signs out every other device.
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ?1, password_changed_at = ?2 WHERE id = ?3').bind(await hashPassword(body.password), Date.now(), session.userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1 AND id_hash <> ?2').bind(session.userId, session.idHash),
  ]);
  return json({ok: true});
}

// Completes a one-time link made in the admin page after the owner wrote in from their
// registered address.
export async function reset(env, request) {
  const body = await readJson(request);
  if (!body || typeof body.token !== 'string' || body.token.length > 100) return fail('invalid', 400);
  if (!passwordAllowed(body.password)) return fail('password', 400);
  const blocked = await human(env, request, body, 'reset');
  if (blocked) return blocked;
  const attempt = await beginAttempt(env, [[`reset|${clientIp(request)}`, LIMITS.reset]]);
  if (attempt.lockedSec) return fail('locked', 429, {retryAfterSec: attempt.lockedSec});
  const now = Date.now();
  const link = await env.DB.prepare('SELECT r.user_id, u.email FROM reset_tokens r JOIN users u ON u.id = r.user_id WHERE r.id_hash = ?1 AND r.expires_at > ?2 AND u.disabled = 0')
    .bind(await sha256(body.token), now).first();
  if (!link) return fail('expired', 400);
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_hash = ?1, password_changed_at = ?2 WHERE id = ?3').bind(await hashPassword(body.password), now, link.user_id),
    env.DB.prepare('DELETE FROM reset_tokens WHERE user_id = ?1').bind(link.user_id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(link.user_id),
  ]);
  return signedIn({email: link.email}, await startSession(env, link.user_id));
}

export async function deleteAccount(env, request) {
  const session = await readSession(env, request);
  if (!session) return fail('signedOut', 401);
  const body = await readJson(request);
  if (!body || typeof body.password !== 'string') return fail('invalid', 400);
  const attempt = await beginAttempt(env, [[`password|${session.userId}`, LIMITS.signInHere]]);
  if (attempt.lockedSec) return fail('locked', 429, {retryAfterSec: attempt.lockedSec});
  if (!(await checkPassword(body.password, session.passwordHash))) {
    const lockedSec = await attempt.failed();
    return lockedSec ? fail('locked', 429, {retryAfterSec: lockedSec}) : fail('invalid', 401);
  }
  await attempt.succeeded();
  await removeUser(env, session.userId);
  return json({ok: true}, 200, {'Set-Cookie': clearCookie()});
}

export const removeUser = (env, userId) => env.DB.batch([
  env.DB.prepare('DELETE FROM facts WHERE user_id = ?1').bind(userId),
  env.DB.prepare('DELETE FROM sessions WHERE user_id = ?1').bind(userId),
  env.DB.prepare('DELETE FROM reset_tokens WHERE user_id = ?1').bind(userId),
  env.DB.prepare('DELETE FROM users WHERE id = ?1').bind(userId),
]);

export async function exportData(env, request) {
  const session = await readSession(env, request);
  if (!session) return fail('signedOut', 401);
  const user = await env.DB.prepare('SELECT email, created_at, last_login_at FROM users WHERE id = ?1').bind(session.userId).first();
  const {results} = await env.DB.prepare('SELECT fact, created_at FROM facts WHERE user_id = ?1 ORDER BY created_at, fact').bind(session.userId).all();
  const data = {email: user.email, createdAt: new Date(user.created_at).toISOString(), lastSignIn: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
    completionRecords: results.map(row => ({record: row.fact, savedAt: new Date(row.created_at).toISOString()}))};
  return json(data, 200, {'Content-Disposition': 'attachment; filename="qidolab-account.json"'});
}

// Progress sync. `rev` counts changes to an account's records, so a device that is up to
// date reads one row instead of every record.
const allFacts = async (env, userId) =>
  (await env.DB.prepare('SELECT fact FROM facts WHERE user_id = ?1').bind(userId).all()).results.map(row => row.fact);
// A device that sends no revision, or a malformed one, gets everything.
const revision = value => /^\d{1,15}$/.test(String(value ?? '')) ? Number(value) : -1;

export async function readProgress(env, request) {
  const session = await readSession(env, request);
  if (!session) return fail('signedOut', 401);
  if (revision(new URL(request.url).searchParams.get('rev')) === session.factsRev) return json({rev: session.factsRev, unchanged: true});
  return json({rev: session.factsRev, facts: await allFacts(env, session.userId)});
}

export async function saveProgress(env, request) {
  const session = await readSession(env, request);
  if (!session) return fail('signedOut', 401);
  const body = await readJson(request, 40_000);
  if (!body || !Array.isArray(body.facts) || body.facts.length > FACTS.size) return fail('invalid', 400);
  const facts = [...new Set(body.facts)].filter(fact => FACTS.has(fact));
  const now = Date.now();
  let inserted = 0;
  // A first sync can carry every record; batches stay at 100 statements.
  for (let start = 0; start < facts.length; start += 100) {
    const results = await env.DB.batch(facts.slice(start, start + 100).map(fact =>
      env.DB.prepare('INSERT OR IGNORE INTO facts (user_id, fact, created_at) VALUES (?1, ?2, ?3)').bind(session.userId, fact, now)));
    inserted += results.reduce((sum, result) => sum + (result.meta?.changes || 0), 0);
  }
  let rev = session.factsRev;
  if (inserted) rev = (await env.DB.prepare('UPDATE users SET facts_rev = facts_rev + 1 WHERE id = ?1 RETURNING facts_rev').bind(session.userId).first()).facts_rev;
  // A device that missed another device's records gets the full list back, including
  // when another device saved between this request's read and its own write.
  const behind = revision(body.rev) !== session.factsRev || (inserted && rev !== session.factsRev + 1);
  return json(behind ? {rev, facts: await allFacts(env, session.userId)} : {rev});
}
