import test from 'node:test';
import assert from 'node:assert/strict';
import {ANSWERS} from '../scripts/guides/answers.mjs';
import * as en from '../scripts/guides/en.mjs';
import * as zhCN from '../scripts/guides/zh-CN.mjs';
import * as zhTW from '../scripts/guides/zh-TW.mjs';
import * as esMX from '../scripts/guides/es-MX.mjs';
import {visibleActivities} from '../catalog.mjs';
import {step, solved, solution} from '../engine.mjs';
import {LIGHT_INITIAL, flipLights, balanceResult, candidatesAfter, evaluateGenerator} from '../activities-engine.mjs';
import {clockPosition, clockSolution, TILE_MODES, placeDomino, tileCounts, tilingSolution, triangleSolutions} from '../more-engine.mjs';
import {BRIDGE_TIMES, bridgeState, bridgeSolution, takeawayState, pathState, PATH_NODES} from '../extra-engine.mjs';
import {searchState, searchMidpoint, logicSolutions, LOGIC_ITEMS, PROBABILITY_EVENT, PROBABILITY_CELLS} from '../explore-a-engine.mjs';
import {sortingState, sortingSolution, scheduleState, coloringState, coloringSolution} from '../explore-b-engine.mjs';
import {fractionsState, fractionsSolutions} from '../explore-c-engine.mjs';
import {TOPOLOGY_ROUNDS, topologyTarget} from '../topology-engine.mjs';
import {toTaiwanText} from '../zh-tw-copy.mjs';

const guides = {en, 'zh-CN': zhCN, 'zh-TW': zhTW, 'es-MX': esMX};
const words = value => typeof value === 'string' ? [value] : Object.values(value).flatMap(words);
const on = state => state.flatMap((lit, index) => lit ? [index + 1] : []);

test('every puzzle has a complete guide in all four languages, with the same answer in each', () => {
  for (const [language, {LABELS, GUIDES}] of Object.entries(guides)) {
    assert.deepEqual(Object.keys(GUIDES), [...visibleActivities], language);
    assert.deepEqual(Object.keys(LABELS).filter(key => !['names', 'privacy'].includes(key)).sort(), Object.keys(en.LABELS).filter(key => !['names', 'privacy'].includes(key)).sort(), language);
    for (const id of visibleActivities) {
      const guide = GUIDES[id];
      assert.deepEqual(Object.keys(guide), ['name', 'title', 'description', 'puzzle', 'rules', 'hints', 'solution', 'why'], language + ' ' + id);
      for (const part of ['puzzle', 'rules', 'hints', 'solution', 'why']) assert.equal(guide[part].length, en.GUIDES[id][part].length, `${language} ${id} ${part}`);
      for (const text of words(guide)) assert.equal(text, text.trim());
      for (const shown of ANSWERS[id].shown) assert.ok([...guide.solution, ...guide.why].join(' ').includes(shown), `${language} ${id}: ${shown}`);
    }
    for (const field of ['name', 'title', 'description']) assert.equal(new Set(visibleActivities.map(id => GUIDES[id][field])).size, 18, language + ' ' + field);
  }
});

test('Chinese guides use the right script, and the English guide has no Chinese', () => {
  // The converter maps every Simplified character it knows; a finished Taiwan text is already stable.
  for (const text of words([zhTW.LABELS, zhTW.GUIDES])) {assert.equal(toTaiwanText(text), text); assert.doesNotMatch(text, /[“”]|概率|信息|屏幕|網絡|計算機|質量/);}
  assert.doesNotMatch(words(zhCN.GUIDES).join(''), /[過燈題個這嗎與圖]/);
  for (const guide of [en, esMX]) assert.doesNotMatch(words([guide.LABELS, guide.GUIDES]).join(''), /[\u3400-\u9fff]/);
});

test('printed solutions solve the real puzzles: pouring, lights, coins, primes, clock and tiles', () => {
  let state = [0, 0];
  ANSWERS.water.actions.forEach((action, index) => {state = step(state, action); assert.deepEqual(state, ANSWERS.water.states[index]);});
  assert.ok(solved(state)); assert.equal(solution([0, 0]).length, ANSWERS.water.actions.length, 'the guide calls this the shortest route');
  for (const presses of [ANSWERS.lights.presses, ...ANSWERS.lights.others]) assert.deepEqual(on(presses.map(n => n - 1).reduce(flipLights, [...LIGHT_INITIAL])), []);
  assert.deepEqual(on(LIGHT_INITIAL), [2, 4, 6]);
  assert.deepEqual(on(flipLights([...LIGHT_INITIAL], 0)), [1, 4]);
  assert.deepEqual(on([0, 1].reduce(flipLights, [...LIGHT_INITIAL])), [2, 3, 4]);
  let solutions = 0;
  for (let mask = 0; mask < 64; mask++) if (!on([0, 1, 2, 3, 4, 5].filter(i => mask >> i & 1).reduce(flipLights, [...LIGHT_INITIAL])).length) solutions++;
  assert.equal(solutions, 4);
  assert.deepEqual(on([0, 1, 3, 4].reduce(flipLights, [0, 0, 0, 0, 0, 0])), []);
  const [left, right] = ANSWERS.coins.first.map(side => side.map(n => n - 1));
  for (let heavy = 0; heavy < 8; heavy++) {
    const suspects = candidatesAfter([0, 1, 2, 3, 4, 5, 6, 7], left, right, balanceResult(left, right, heavy));
    assert.ok(suspects.length <= 3);
    assert.deepEqual(candidatesAfter(suspects, [suspects[0]], [suspects[1]], balanceResult([suspects[0]], [suspects[1]], heavy)), [heavy]);
  }
  for (let n = 0; n < ANSWERS.numbers.n; n++) assert.ok(evaluateGenerator(n).prime, String(n));
  assert.deepEqual(evaluateGenerator(ANSWERS.numbers.n).factors, ANSWERS.numbers.factors);
  assert.deepEqual(evaluateGenerator(11).factors, [11, 13]);
  for (const [target, moves] of Object.entries(ANSWERS.clock.routes)) assert.equal(clockPosition(moves), Number(target));
  for (const odd of [1, 3, 5, 7, 9, 11]) assert.equal(clockSolution(0, odd), null);
  const boards = Object.values(TILE_MODES).map(mode => mode.removed ?? mode);
  const adjacent = boards.find(removed => removed.includes(1)), corners = boards.find(removed => removed.includes(15));
  const covered = ANSWERS.tiles.possible.reduce((dominoes, [a, b]) => placeDomino(adjacent, dominoes, a, b), []);
  assert.equal(covered.length, 7); assert.deepEqual(tileCounts(adjacent, covered), [0, 0]);
  assert.equal(tilingSolution(corners), null); assert.deepEqual([...tileCounts(corners)].sort(), [6, 8]);
});

test('printed solutions solve the real puzzles: sums, bridge, stones, paths, search and clues', () => {
  for (const [target, corners] of Object.entries(ANSWERS.sums.solutions)) assert.ok(triangleSolutions(Number(target)).some(values => [0, 3, 5].map(slot => values[slot]).sort((a, b) => a - b).join() === corners.join()), target);
  const travellers = moves => moves.map(minutes => minutes.map(minute => BRIDGE_TIMES.indexOf(minute)));
  const crossing = bridgeState(travellers(ANSWERS.bridge.moves));
  assert.ok(crossing.won); assert.equal(crossing.total, 17); assert.equal(bridgeSolution().minutes, 17);
  assert.equal(bridgeState(travellers([[1, 2], [1], [1, 5], [1], [1, 10]])).total, 19);
  const moves = [ANSWERS.takeaway.first];
  for (let game = takeawayState(moves); !game.winner; game = takeawayState(moves)) {assert.equal((game.remaining + game.turns.at(-1).count) % 4, 0); moves.push(4 - game.turns.at(-1).count);}
  assert.equal(takeawayState(moves).winner, 'human');
  assert.ok(pathState([...ANSWERS.path.route]).won);
  const trails = [];
  const extend = route => {const now = pathState(route); if (now.won) trails.push(route.join('')); else for (const next of new Set(now.options)) extend([...route, next]);};
  for (const {id} of PATH_NODES) extend([id]);
  assert.equal(trails.length, 3); assert.ok(trails.every(trail => trail[0] === 'A' && trail.at(-1) === 'D'));
  for (let secret = 1; secret <= 64; secret++) {
    const cuts = [];
    while (!searchState(secret, cuts).won) cuts.push(searchMidpoint(secret, cuts));
    assert.equal(cuts.length, ANSWERS.search.questions);
  }
  const orders = logicSolutions(); assert.equal(orders.length, 1);
  assert.deepEqual(orders[0].map(item => typeof item === 'number' ? LOGIC_ITEMS[item] : item), ANSWERS.logic.order);
});

test('printed solutions solve the real puzzles: dice, sorting, tasks, colors, fractions and surfaces', () => {
  assert.equal(PROBABILITY_EVENT.length, ANSWERS.probability.favorable); assert.equal(PROBABILITY_CELLS.length, ANSWERS.probability.total);
  assert.ok(sortingState(ANSWERS.sorting.network.map(pair => pair.map(line => line - 1))).won); assert.equal(sortingSolution().length, 5);
  const plan = scheduleState(Object.entries(ANSWERS.schedule.plan).map(([id, [machine, start]]) => ({id, machine: machine - 1, start})));
  assert.ok(plan.won); assert.equal(plan.makespan, ANSWERS.schedule.finish); assert.equal(plan.work, 14);
  assert.ok(coloringState(Object.values(ANSWERS.coloring.colors).map(color => color - 1)).won); assert.equal(coloringSolution(undefined, 3), null);
  assert.ok(fractionsState(ANSWERS.fractions.denominators).won); assert.deepEqual(fractionsSolutions(), [ANSWERS.fractions.denominators]);
  assert.deepEqual(TOPOLOGY_ROUNDS.map((_, round) => topologyTarget(round)).map(({V, E, F, genus}) => [V, E, F, genus]), [[1, 2, 1, 1], [3, 4, 1, 1], [1, 4, 1, 2]]);
  assert.deepEqual(ANSWERS.reflection.handles, [1, 1, 2]);
});
