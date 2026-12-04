// JSON responses for the account API. Nothing here is cached or framed.
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex',
};

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {status, headers: {...HEADERS, ...extra}});
}

export const fail = (error, status, more = {}) => json({error, ...more}, status);

// A small JSON object body, or null when it is missing, too big or not JSON.
export async function readJson(request, maxBytes = 20_000) {
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json' || Number(request.headers.get('Content-Length') || 0) > maxBytes) return null;
  const text = await request.text();
  if (!text || text.length > maxBytes) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}

export const clientIp = request => request.headers.get('CF-Connecting-IP') || '';
export const isLocalHost = url => url.hostname === 'localhost' || url.hostname === '127.0.0.1';
