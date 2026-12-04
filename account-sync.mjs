// Keeps a signed-in player's completion records in step with their account. Progress is
// saved in the browser first, as always; the account copy follows when the network
// allows, so the games keep working when it does not. Records from other devices are
// written into this browser and announced with storage events, which every game already
// listens to, so open pages update in place.
import {applyFacts, readFacts} from './account-shared.mjs';

// Which email this browser is signed in as, and what it last synced. Not a credential:
// the session itself is an HttpOnly cookie that scripts cannot read.
const MARK = 'qidolab-account-v1';
const KEEP = new Set(['quidence-locale-v1']);

export function clearDeviceProgress(storage) {
  const keys = [];
  for (let i = 0; i < storage.length; i++) keys.push(storage.key(i));
  for (const key of keys) if (/^(quidence|qidolab)-/.test(key) && !KEEP.has(key)) storage.removeItem(key);
}

export function createAccountSync(win = globalThis.window, {every = 15_000} = {}) {
  const doc = win.document;
  const storage = () => win.localStorage;
  let state = load(), status = state ? 'idle' : 'signedOut', running = null, timer = 0, soon = 0;

  function load() {
    try {
      const saved = JSON.parse(storage().getItem(MARK));
      if (saved && typeof saved.email === 'string') return {email: saved.email, rev: Number.isInteger(saved.rev) ? saved.rev : -1, synced: new Set(Array.isArray(saved.synced) ? saved.synced : []), at: Number(saved.at) || 0};
    } catch {}
    return null;
  }
  function save() {
    try {
      if (state) storage().setItem(MARK, JSON.stringify({email: state.email, rev: state.rev, synced: [...state.synced], at: state.at}));
      else storage().removeItem(MARK);
    } catch {}
  }
  const snapshot = () => ({status, email: state?.email || '', at: state?.at || 0});
  function setStatus(next) {
    status = next;
    win.dispatchEvent(new win.CustomEvent('qidolabaccount', {detail: snapshot()}));
  }

  async function call(method, path, body, keepalive = false) {
    const response = await win.fetch(path, {method, keepalive, credentials: 'same-origin',
      headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined});
    let data = {};
    try { data = await response.json(); } catch {}
    if (response.status === 401 && path.startsWith('/api/progress')) { state = null; save(); throw Object.assign(new Error('signedOut'), {signedOut: true}); }
    if (!response.ok) throw new Error(data.error || 'unavailable');
    return data;
  }

  function adopt(facts) {
    let changed = [];
    try { changed = applyFacts(storage(), facts); } catch {}
    for (const key of changed) win.dispatchEvent(new win.StorageEvent('storage', {key}));
    state.synced = new Set(facts);
  }

  const unsent = () => [...readFacts(storage())].filter(fact => !state.synced.has(fact));

  async function run({pull, keepalive}) {
    if (pull) {
      const data = await call('GET', `/api/progress?rev=${state.rev}`);
      if (!data.unchanged) adopt(data.facts);
      state.rev = data.rev;
    }
    const missing = unsent();
    if (missing.length) {
      const data = await call('POST', '/api/progress', {rev: state.rev, facts: missing}, keepalive);
      for (const fact of missing) state.synced.add(fact);
      if (data.facts) adopt(data.facts);
      state.rev = data.rev;
    }
    state.at = Date.now();
    save();
  }

  function sync({pull = true, keepalive = false} = {}) {
    if (!state) return Promise.resolve();
    running ??= (async () => {
      setStatus('syncing');
      try {
        await run({pull, keepalive});
        setStatus('synced');
      } catch (error) {
        setStatus(error.signedOut ? 'expired' : 'offline');
      } finally {
        running = null;
      }
    })();
    return running;
  }

  // New records are sent soon after they appear; nothing is sent when nothing changed.
  function check() {
    win.clearTimeout(soon);
    soon = win.setTimeout(() => { if (state && unsent().length) sync({pull: false}); }, 800);
  }
  const onStorage = event => {
    if (event.key === MARK) { state = load(); setStatus(state ? 'idle' : 'signedOut'); if (state) sync(); return; }
    if (state && (!event.key || /^(quidence|qidolab)-/.test(event.key))) check();
  };
  const onVisibility = () => {
    if (!state) return;
    if (doc.visibilityState === 'hidden') sync({pull: false, keepalive: true});
    else sync();
  };
  const onHide = () => { if (state && unsent().length) sync({pull: false, keepalive: true}); };
  const progressEvents = ['branchcompletion', 'extremecompletion', 'extremeanswerreveal'];

  return {
    snapshot,
    sync,
    start() {
      win.addEventListener('storage', onStorage);
      win.addEventListener('pagehide', onHide);
      doc.addEventListener('visibilitychange', onVisibility);
      for (const type of progressEvents) win.addEventListener(type, check);
      timer = win.setInterval(() => { if (state && doc.visibilityState !== 'hidden' && unsent().length) sync({pull: false}); }, every);
      if (state) sync();
      else setStatus('signedOut');
    },
    stop() {
      win.removeEventListener('storage', onStorage);
      win.removeEventListener('pagehide', onHide);
      doc.removeEventListener('visibilitychange', onVisibility);
      for (const type of progressEvents) win.removeEventListener(type, check);
      win.clearInterval(timer);
      win.clearTimeout(soon);
    },
    // After a successful sign-in: this device's records join the account's.
    signIn(email) {
      state = {email, rev: -1, synced: new Set(), at: 0};
      save();
      return sync();
    },
    async signOut({clearDevice = false} = {}) {
      try { await call('POST', '/api/account/logout', {}); } catch {}
      state = null;
      save();
      if (clearDevice) { try { clearDeviceProgress(storage()); } catch {} }
      setStatus('signedOut');
    },
    // The account was deleted or its session ended: stop syncing, keep local progress.
    forget() { state = null; save(); setStatus('signedOut'); },
    call,
  };
}
