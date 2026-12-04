// Shared by the pages and the account Worker: the sign-up rules, and the completion
// records an account keeps. Every record is a write-once fact, so combining two
// devices is simply their union and no device can undo another's progress.
// In-progress moves, notes and preferences are not facts and stay in the browser.
import {visibleActivities} from './catalog.mjs';

export const AGE_MINIMUM = 14;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
const EMAIL_MAX = 254;

export function normalizeEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= EMAIL_MAX && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email) ? email : '';
}

export function passwordAllowed(value) {
  if (typeof value !== 'string') return false;
  const length = [...value].length;
  return length >= PASSWORD_MIN && length <= PASSWORD_MAX;
}

// Only the birth month and year are asked, and never stored. Without the day, a
// birthday in the current month counts as not yet reached.
export function oldEnough(year, month, today = new Date()) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return false;
  const thisYear = today.getUTCFullYear(), thisMonth = today.getUTCMonth() + 1;
  if (year < thisYear - 120 || year > thisYear) return false;
  return thisYear - year - (thisMonth <= month ? 1 : 0) >= AGE_MINIMUM;
}

// Each original puzzle can be solved, extended (star), crowned, and have its extreme
// answer viewed; the golden bridge marks all eighteen solved.
const FLAG_KEYS = [...visibleActivities.flatMap(id => [
  `quidence-completed-${id}-v1`,
  `qidolab-branch-completed-${id}-v1`,
  `qidolab-extreme-completed-${id}-v1`,
  `qidolab-extreme-answer-viewed-${id}-v1`,
]), 'qidolab-golden-bridge-v1'];

// Saved rounds of the number games. A missing round gets the empty record its game
// accepts: Make 24 and Crack the code discard a record without moves or guesses.
const ROUNDS = {
  'qidolab-v2-progress-v1': {
    version: 1, flags: ['solved', 'usedHint', 'revealed'], groups: {twentyfour: 10, code: 10},
    blank: group => group === 'code' ? {guesses: [], draft: ''} : {moves: []},
  },
  'qidolab-two-experiments-v1': {flags: ['solved', 'helped', 'assisted'], groups: {patch: 6, borrow: 6}, blank: () => ({})},
  'qidolab-four-new-v1': {flags: ['solved', 'helped', 'assisted'], groups: {echo: 10, mixed: 10, tally: 10, both: 10}, blank: () => ({})},
};

const LISTS = {'qidolab-classics-completed': ['fox', 'river', 'hanoi', 'queens']};

// Facts are "key" for a flag key, "key#group.round.flag" for a round flag and
// "key#item" for a list entry.
export const FACTS = new Set([
  ...FLAG_KEYS,
  ...Object.entries(ROUNDS).flatMap(([key, {groups, flags}]) => Object.entries(groups).flatMap(([group, count]) =>
    Array.from({length: count}, (_, round) => flags.map(flag => `${key}#${group}.${round}.${flag}`)).flat())),
  ...Object.entries(LISTS).flatMap(([key, items]) => items.map(item => `${key}#${item}`)),
]);

const parse = text => { try { return JSON.parse(text); } catch { return null; } };

export function readFacts(storage) {
  const found = new Set(), get = key => { try { return storage.getItem(key); } catch { return null; } };
  for (const key of FLAG_KEYS) if (get(key) === '1') found.add(key);
  // The original collection's older combined list of solved puzzles.
  const legacy = parse(get('quidence-completed-v1'));
  if (Array.isArray(legacy)) for (const id of legacy) if (visibleActivities.includes(id)) found.add(`quidence-completed-${id}-v1`);
  for (const [key, {version, groups, flags}] of Object.entries(ROUNDS)) {
    const data = parse(get(key));
    if (!data || (version && data.version !== version)) continue;
    for (const [group, count] of Object.entries(groups)) for (let round = 0; round < count; round++)
      for (const flag of flags) if (data[group]?.[round]?.[flag] === true) found.add(`${key}#${group}.${round}.${flag}`);
  }
  for (const [key, items] of Object.entries(LISTS)) {
    const list = parse(get(key));
    if (Array.isArray(list)) for (const item of items) if (list.includes(item)) found.add(`${key}#${item}`);
  }
  return found;
}

// Adds facts to this browser's saved progress and returns the storage keys it changed,
// so open pages can be told (they listen for storage events) and re-read them.
export function applyFacts(storage, facts) {
  const changed = new Set(), paths = new Map();
  for (const fact of facts) {
    if (!FACTS.has(fact)) continue;
    const [key, path] = fact.split('#');
    if (!path) {
      if (storage.getItem(key) !== '1') { storage.setItem(key, '1'); changed.add(key); }
    } else paths.set(key, [...(paths.get(key) || []), path]);
  }
  for (const [key, list] of paths) {
    if (LISTS[key]) {
      const stored = parse(storage.getItem(key)), items = new Set(Array.isArray(stored) ? stored : []);
      const before = items.size;
      for (const item of list) items.add(item);
      if (items.size !== before) { storage.setItem(key, JSON.stringify(LISTS[key].filter(item => items.has(item)))); changed.add(key); }
      continue;
    }
    const {version, blank} = ROUNDS[key];
    let data = parse(storage.getItem(key)), dirty = false;
    if (!data || typeof data !== 'object' || Array.isArray(data) || (version && data.version !== version)) data = version ? {version} : {};
    for (const path of list) {
      const [group, index, flag] = path.split('.'), round = Number(index);
      if (!Array.isArray(data[group])) data[group] = [];
      let record = data[group][round];
      if (!record || typeof record !== 'object') record = data[group][round] = blank(group);
      if (record[flag] !== true) { record[flag] = true; dirty = true; }
    }
    if (dirty) { storage.setItem(key, JSON.stringify(data)); changed.add(key); }
  }
  return [...changed];
}
