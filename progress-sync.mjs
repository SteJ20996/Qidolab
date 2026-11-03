// Every open tab keeps its own copy of a collection's saved progress. Writing that
// copy back unchanged would erase rounds another tab finished in the meantime, so
// each write first merges with what is stored: rounds this tab has not touched take
// the stored version, and completion flags such as solved or helped, once set by any
// tab, are never cleared. Progress is an object of groups (arrays or objects of rounds).
export function createProgressSync(storage, key, load, flags) {
  // Per round: this tab's copy and the stored copy (as load() returns it) at the last sync.
  let base = new Map();
  const slots = progress => Object.entries(progress)
    .filter(([, rounds]) => rounds && typeof rounds === 'object')
    .flatMap(([group, rounds]) => Object.keys(rounds).map(id => [group + '/' + id, group, id]));
  const stored = () => { try { return load(JSON.parse(storage().getItem(key) || '{}')); } catch { return null; } };
  const keepFlags = (target, source) => {
    if (target && source && typeof target === 'object') for (const flag of flags) if (source[flag] === true) target[flag] = true;
  };
  // `saved` is the stored progress matching this copy; load() may reorder or tidy fields.
  function remember(progress, saved = load(JSON.parse(JSON.stringify(progress)))) {
    base = new Map(slots(progress).map(([path, group, id]) =>
      [path, {mine: JSON.stringify(progress[group][id]), stored: JSON.stringify(saved[group]?.[id])}]));
  }
  // Returns the paths ("group/id") whose rounds changed in this tab's copy.
  function merge(progress, latest = stored()) {
    const changed = new Set();
    if (!latest) return changed;
    for (const [path, group, id] of slots(progress)) {
      const theirs = latest[group]?.[id], text = JSON.stringify(theirs), last = base.get(path);
      if (theirs === undefined || !last || text === last.stored) continue;
      // Another tab saved this round since our last sync.
      const mine = progress[group][id], before = JSON.stringify(mine);
      if (before === last.mine) { keepFlags(theirs, mine); progress[group][id] = theirs; }
      else keepFlags(mine, theirs);
      base.set(path, {mine: JSON.stringify(progress[group][id]), stored: text});
      if (JSON.stringify(progress[group][id]) !== before) changed.add(path);
    }
    return changed;
  }
  function write(progress) {
    merge(progress);
    storage().setItem(key, JSON.stringify(progress));
    remember(progress);
  }
  // Show other tabs' saves here too; onChange receives the changed paths.
  function listen(win, progress, onChange) {
    const refresh = event => {
      if (event.type === 'storage' ? event.key !== key && event.key !== null : !event.persisted) return;
      const changed = merge(progress);
      if (changed.size) onChange(changed);
    };
    for (const type of ['storage', 'pageshow']) win.addEventListener(type, refresh);
    return () => { for (const type of ['storage', 'pageshow']) win.removeEventListener(type, refresh); };
  }
  return {remember, merge, write, listen};
}
