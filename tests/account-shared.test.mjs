import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {FACTS, readFacts, applyFacts, oldEnough, normalizeEmail, passwordAllowed, AGE_MINIMUM} from '../account-shared.mjs';
import {ROUNDS24, CODES, restoreProgress} from '../2/engine.mjs';
import {PATCH, BORROW} from '../playtest/puzzles.mjs';
import {PUZZLES} from '../next/puzzles.mjs';
import {visibleActivities} from '../catalog.mjs';
import {createApp as createExperiments} from '../playtest/app.mjs';
import {createApp as createNext} from '../next/app.mjs';

const memory = () => { const values = new Map(); return {getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k), values}; };

test('the fact list covers every original puzzle and every numbered round', () => {
  const rounds = ROUNDS24.length + CODES.length + PATCH.length + BORROW.length + Object.values(PUZZLES).reduce((n, list) => n + list.length, 0);
  assert.equal(FACTS.size, visibleActivities.length * 4 + 1 + rounds * 3 + 4);
  for (const fact of FACTS) assert.match(fact, /^(quidence|qidolab)-[a-z0-9-]+(#[a-z0-9]+(\.\d+\.[a-zA-Z]+)?)?$/);
});

test('facts written to a new device survive each game\'s own restore', () => {
  const storage = memory();
  const facts = ['quidence-completed-water-v1', 'qidolab-extreme-answer-viewed-coins-v1', 'qidolab-golden-bridge-v1',
    'qidolab-v2-progress-v1#twentyfour.3.solved', 'qidolab-v2-progress-v1#code.9.usedHint', 'qidolab-v2-progress-v1#code.9.solved',
    'qidolab-two-experiments-v1#borrow.5.solved', 'qidolab-four-new-v1#tally.0.solved', 'qidolab-four-new-v1#both.9.helped',
    'qidolab-classics-completed#queens', 'not-a-fact', 'qidolab-v2-progress-v1#twentyfour.10.solved'];
  assert.deepEqual(applyFacts(storage, facts).sort(), ['qidolab-classics-completed', 'qidolab-extreme-answer-viewed-coins-v1', 'qidolab-four-new-v1', 'qidolab-golden-bridge-v1', 'qidolab-two-experiments-v1', 'qidolab-v2-progress-v1', 'quidence-completed-water-v1']);
  assert.deepEqual([...readFacts(storage)].sort(), facts.filter(f => FACTS.has(f)).sort());
  assert.deepEqual(applyFacts(storage, facts), [], 'applying again changes nothing');

  const v2 = restoreProgress(storage.getItem('qidolab-v2-progress-v1'));
  assert.equal(v2.twentyfour[3].solved, true);
  assert.equal(v2.code[9].solved, true);
  assert.equal(v2.code[9].usedHint, true);
  assert.equal(v2.twentyfour[2].solved, false);

  for (const [create, file, url, check] of [
    [createExperiments, '2/experiments/index.html', 'https://qidolab.test/2/experiments/#borrow/6', state => state.progress.borrow[5].solved],
    [createNext, 'next/index.html', 'https://qidolab.test/next/#tally/1', state => state.progress.tally[0].solved && state.progress.both[9].helped],
  ]) {
    const dom = new JSDOM(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), {url});
    for (const [key, value] of storage.values) dom.window.localStorage.setItem(key, value);
    const app = create(dom.window.document);
    assert.equal(check(app.getState()), true, file);
    app.destroy(); dom.window.close();
  }
});

test('facts merge into progress a device already has, without dropping its moves', () => {
  const storage = memory();
  storage.setItem('qidolab-v2-progress-v1', JSON.stringify({version: 1, twentyfour: [{moves: [{left: 0, right: 1, op: '+'}]}], code: [], free: {}}));
  storage.setItem('qidolab-classics-completed', '["fox"]');
  storage.setItem('quidence-completed-v1', '["lights","not-a-puzzle"]');
  applyFacts(storage, ['qidolab-v2-progress-v1#twentyfour.0.revealed', 'qidolab-classics-completed#hanoi']);
  const saved = JSON.parse(storage.getItem('qidolab-v2-progress-v1'));
  assert.deepEqual(saved.twentyfour[0], {moves: [{left: 0, right: 1, op: '+'}], revealed: true});
  assert.deepEqual(JSON.parse(storage.getItem('qidolab-classics-completed')), ['fox', 'hanoi']);
  assert.ok(readFacts(storage).has('quidence-completed-lights-v1'), 'the older combined list still counts');
});

test('sign-up rules: month-and-year age check, email and password', () => {
  const today = new Date(Date.UTC(2026, 11, 4));
  assert.equal(oldEnough(2026 - AGE_MINIMUM, 11, today), true, 'birthday last month');
  assert.equal(oldEnough(2026 - AGE_MINIMUM, 12, today), false, 'birthday this month may not have passed');
  assert.equal(oldEnough(2026 - AGE_MINIMUM + 1, 1, today), false);
  for (const [year, month] of [[1990, 0], [1990, 13], [1800, 5], [2030, 1], ['1990', 5], [1990.5, 5]]) assert.equal(oldEnough(year, month, today), false);
  assert.equal(normalizeEmail('  Player@Example.COM '), 'player@example.com');
  for (const bad of ['player', 'a@b', 'a@b.', 'a b@c.de', '@c.de', 'x'.repeat(250) + '@c.de', 7]) assert.equal(normalizeEmail(bad), '');
  assert.equal(passwordAllowed('1234567'), false);
  assert.equal(passwordAllowed('密碼密碼密碼密碼'), true, 'length counts characters, not bytes');
  assert.equal(passwordAllowed('x'.repeat(129)), false);
});
