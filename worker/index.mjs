// Qidolab's Worker. Pages and files are served as static assets before this code runs,
// so guests never reach it. It answers /api/ for the optional accounts only
// (see docs/accounts-setup.md); without a bound D1 database every API call is refused.
import * as account from './account.mjs';
import * as admin from './admin.mjs';
import {fail} from './http.mjs';
import {ensureSchema} from './schema.mjs';

const ROUTES = {
  'POST /api/account/register': account.register,
  'POST /api/account/login': account.login,
  'POST /api/account/logout': account.logout,
  'GET /api/account/me': account.me,
  'POST /api/account/password': account.changePassword,
  'POST /api/account/reset': account.reset,
  'POST /api/account/delete': account.deleteAccount,
  'GET /api/account/export': account.exportData,
  'GET /api/progress': account.readProgress,
  'POST /api/progress': account.saveProgress,
};

const ADMIN_ROUTES = {
  'GET /api/admin/overview': admin.overview,
  'GET /api/admin/user': admin.findUser,
  'POST /api/admin/reset-link': admin.resetLink,
  'POST /api/admin/disable': admin.setDisabled,
  'POST /api/admin/delete': admin.remove,
  'GET /api/admin/audit': admin.auditLog,
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', {status: 404});
    return api(request, env, url);
  },
};

async function api(request, env, url) {
  // ACCOUNT_HOST keeps accounts on the real site, away from preview and workers.dev addresses.
  if (!env.DB || (env.ACCOUNT_HOST && url.hostname !== env.ACCOUNT_HOST)) return fail('unavailable', 503);
  const key = `${request.method} ${url.pathname}`, route = ROUTES[key], adminRoute = ADMIN_ROUTES[key];
  if (!route && !adminRoute) return fail('notFound', 404);
  // Requests that change something must come from this site's own pages.
  if (request.method !== 'GET' && request.headers.get('Origin') !== url.origin) return fail('origin', 403);
  try {
    if (adminRoute) {
      const identity = await admin.adminIdentity(env, request);
      if (identity.error) return fail(identity.error, identity.error === 'unconfigured' ? 503 : 403);
      await ensureSchema(env.DB);
      return await adminRoute(env, request, identity.email);
    }
    await ensureSchema(env.DB);
    return await route(env, request);
  } catch (error) {
    console.error('account api error', error);
    return fail('unavailable', 503);
  }
}
