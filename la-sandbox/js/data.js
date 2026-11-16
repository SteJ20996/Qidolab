// Loading helpers: gzip'd binary bundles ("LAS1": JSON header + typed arrays) and images.

const TYPES = {
  uint8: Uint8Array, int8: Int8Array, uint16: Uint16Array, int16: Int16Array,
  uint32: Uint32Array, int32: Int32Array, float32: Float32Array, float64: Float64Array,
};

export const DATA_ROOT = new URL('../data/', import.meta.url);

export function dataUrl(path) {
  return new URL(path, DATA_ROOT).href;
}

// Some hosts serve no application/octet-stream. A page can then ship each bundle as base64 text
// ("terrain.bin.txt") and say so with <meta name="la-bundle-format" content="base64">.
const TEXT_BUNDLES = typeof document !== 'undefined' && !!document.querySelector('meta[name="la-bundle-format"][content="base64"]');

const B64 = (() => {
  const t = new Int8Array(128).fill(-1);
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < 64; i++) t[abc.charCodeAt(i)] = i;
  return t;
})();

// Decode base64 held as ASCII bytes (whitespace and padding tolerated) without building a string.
export function fromBase64(a) {
  let n = a.length;
  while (n > 0 && (a[n - 1] === 61 || a[n - 1] === 10 || a[n - 1] === 13 || a[n - 1] === 32)) n--;
  const out = new Uint8Array(Math.floor((n * 3) / 4));
  let o = 0, acc = 0, bits = 0;
  for (let i = 0; i < n; i++) {
    const v = a[i] < 128 ? B64[a[i]] : -1;
    if (v < 0) continue;
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 255; }
  }
  return o === out.length ? out : out.subarray(0, o);
}

async function gunzip(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('此瀏覽器不支援 DecompressionStream，請改用較新的 Chrome、Edge、Firefox 或 Safari。');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function fetchBytes(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`無法載入 ${url}（HTTP ${res.status}）`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!onProgress || !res.body || !total) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

export function parseBundle(raw) {
  if (raw[0] !== 0x4c || raw[1] !== 0x41 || raw[2] !== 0x53 || raw[3] !== 0x31) throw new Error('資料檔格式不符');
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const hl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + hl)));
  const base = raw.byteOffset + 8 + hl;
  const arrays = {};
  for (const name in head.arrays) {
    const a = head.arrays[name];
    const Ctor = TYPES[a.type];
    if (a.split) {
      // two byte planes (all low bytes, then all high bytes) -> interleave back into 16-bit values
      const n = a.len;
      const src = new Uint8Array(raw.buffer, base + a.off, n * 2);
      const dst = new Uint8Array(n * 2);
      for (let i = 0; i < n; i++) { dst[2 * i] = src[i]; dst[2 * i + 1] = src[n + i]; }
      arrays[name] = new Ctor(dst.buffer);
    } else if ((base + a.off) % Ctor.BYTES_PER_ELEMENT === 0) {
      arrays[name] = new Ctor(raw.buffer, base + a.off, a.len);
    } else {
      arrays[name] = new Ctor(raw.buffer.slice(base + a.off, base + a.off + a.len * Ctor.BYTES_PER_ELEMENT));
    }
  }
  delete head.arrays;
  return { meta: head, arrays };
}

export async function loadBundle(path, onProgress) {
  let bytes = await fetchBytes(dataUrl(TEXT_BUNDLES ? path + '.txt' : path), onProgress);
  if (TEXT_BUNDLES) bytes = fromBase64(bytes);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
  return parseBundle(bytes);
}

export async function loadJSON(path) {
  const res = await fetch(dataUrl(path));
  if (!res.ok) throw new Error(`無法載入 ${path}（HTTP ${res.status}）`);
  return res.json();
}

// Decode off the main thread where possible. `scale` < 1 downsizes at decode time (low-memory tiers).
export async function loadBitmap(path, scale = 1) {
  const res = await fetch(dataUrl(path));
  if (!res.ok) throw new Error(`無法載入 ${path}（HTTP ${res.status}）`);
  const blob = await res.blob();
  if (typeof createImageBitmap === 'function') {
    try {
      const opts = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
      if (scale !== 1) {
        const probe = await createImageBitmap(blob);
        opts.resizeWidth = Math.max(1, Math.round(probe.width * scale));
        opts.resizeHeight = Math.max(1, Math.round(probe.height * scale));
        opts.resizeQuality = 'medium';
        probe.close();
      }
      return await createImageBitmap(blob, opts);
    } catch (e) { /* fall through to <img> */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`無法解碼 ${path}`)); };
    img.src = url;
  });
}

// Read an image into raw pixels (for CPU-side masks).
export async function loadPixels(path) {
  const bmp = await loadBitmap(path);
  const w = bmp.width, h = bmp.height;
  const cv = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
  if (bmp.close) bmp.close();
  return { w, h, data: out };
}
