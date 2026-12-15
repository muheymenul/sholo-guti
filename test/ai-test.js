/**
 * ai-test.js - Stage 2 tests for heuristics.js and ai.js.
 *
 * Run:  node test/ai-test.js
 */

import assert from 'node:assert/strict';
import { idOf } from '../js/board.js';
import { HEURISTICS } from '../js/heuristics.js';
import { WIN_SCORE, chooseMove } from '../js/ai.js';
import {
  BOTTOM, TOP, applyMove, cloneState, createInitialState, createState, formatMove,
  generateMoves, getResult,
} from '../js/rules.js';

/* ---------------------------- helpers ----------------------------- */

let passed = 0;
let failed = 0;

/** Run one named test and report it. */
function test(name, body) {
  try {
    body();
    passed++;
    console.log(`  ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${error.message}`);
  }
}

/** Build a position from labels. */
const position = (bottom, top, turn = BOTTOM) =>
  createState({ bottom: bottom.split(' ').map(idOf), top: top.split(' ').map(idOf), turn });

/** Small seeded random generator (mulberry32), so failures are reproducible. */
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Collect positions from random games: every 7th position of each game. */
function samplePositions(games) {
  const random = seededRandom(4383);
  const samples = [];
  for (let game = 0; game < games; game++) {
    const state = createInitialState(game % 2 === 0 ? BOTTOM : TOP);
    while (getResult(state) === null) {
      if (state.moveCount % 7 === 0) samples.push(cloneState(state));
      const moves = generateMoves(state);
      applyMove(state, moves[Math.floor(random() * moves.length)]);
    }
  }
  return samples;
}

const samples = samplePositions(10);
const ids = Object.keys(HEURISTICS);

/* --------------------------- heuristics --------------------------- */

console.log('\nHeuristics');

test('swapping the two teams only changes the sign', () => {
  for (const state of samples) {
    for (const id of ids) {
      const { evaluate } = HEURISTICS[id];
      assert.ok(Math.abs(evaluate(state, BOTTOM) + evaluate(state, TOP)) < 1e-6, id);
    }
  }
});
test('a heuristic value is always far below a real win', () => {
  for (const state of samples) {
    for (const id of ids) {
      assert.ok(Math.abs(HEURISTICS[id].evaluate(state, BOTTOM)) < WIN_SCORE / 10, id);
    }
  }
});
test('the start position is equal for H1, H2 and H3', () => {
  for (const id of ['H1', 'H2', 'H3']) {
    assert.equal(HEURISTICS[id].evaluate(createInitialState(), BOTTOM), 0);
  }
});
test('H4 prefers the team that leads the 16-step race', () => {
  const state = position('BFL', '0,0 0,4');
  const before = HEURISTICS.H4.evaluate(state, BOTTOM);
  state.steps[BOTTOM] = 5;
  assert.ok(HEURISTICS.H4.evaluate(state, BOTTOM) > before);
});

/* ----------------------------- search ----------------------------- */

console.log('\nSearch');

test('alpha-beta gives exactly the same value as plain minimax', () => {
  for (const state of samples.filter((_, i) => i % 5 === 0)) {
    for (const heuristic of ids) {
      for (const depth of [1, 2, 3]) {
        const fast = chooseMove(state, { heuristic, depth });
        const full = chooseMove(state, { heuristic, depth, pruning: false });
        assert.equal(fast.score, full.score);
        assert.ok(fast.nodes <= full.nodes);
      }
    }
  }
});
test('searching does not change the given state', () => {
  const state = createInitialState();
  const before = cloneState(state);
  chooseMove(state, { depth: 3 });
  assert.deepEqual(state, before);
});
test('every heuristic takes the longest free chain', () => {
  const state = position('4,0 BFL BFR', '3,0 2,1 TFL TFR');
  for (const heuristic of ids) {
    assert.equal(formatMove(chooseMove(state, { heuristic, depth: 1 }).move), '4,0 x 2,0 x 2,2');
  }
});
test('depth 2 avoids a capture that depth 1 takes and that loses two pieces', () => {
  // 4,1 x 4,3 wins a piece, but then 2,4 x 2,2 x 0,0 takes two pieces back.
  const state = position('4,1 2,3 1,1', '4,2 2,4 4,0');
  const greedy = chooseMove(state, { heuristic: 'H1', depth: 1 });
  const careful = chooseMove(state, { heuristic: 'H1', depth: 2 });
  assert.equal(formatMove(greedy.move), '4,1 x 4,3');
  assert.equal(careful.move.captured.length, 0);
  assert.equal(careful.score, 0); // the quiet move keeps the material equal
});
test('a win in one move is found, and preferred to a slower win', () => {
  const state = position('3,2 BFL', '2,2');
  for (const heuristic of ids) {
    for (const depth of [1, 2, 3, 4]) {
      const result = chooseMove(state, { heuristic, depth });
      assert.equal(formatMove(result.move), '3,2 x 1,2');
      assert.equal(result.score, WIN_SCORE - 1);
    }
  }
});
test('the same seed gives the same moves', () => {
  const play = (seed) => {
    const random = seededRandom(seed);
    const state = createInitialState();
    const log = [];
    for (let i = 0; i < 20; i++) {
      const { move } = chooseMove(state, { heuristic: 'H2', depth: 2, random });
      log.push(formatMove(move));
      applyMove(state, move);
    }
    return log.join(' | ');
  };
  assert.equal(play(1), play(1));
  assert.notEqual(play(1), play(2));
});
test('the time guard stops a deep search and still returns a legal move', () => {
  const state = createInitialState();
  const result = chooseMove(state, { depth: 30, timeLimitMs: 100 });
  assert.ok(result.timedOut && result.depth >= 1 && result.timeMs < 1000);
  assert.ok(generateMoves(state).some((m) => formatMove(m) === formatMove(result.move)));
});
test('no move is returned when the game is over', () => {
  assert.equal(chooseMove(position('TFL', 'TNL TFC 0,2 TFR')).move, null);
});

/* ---------------------- effect of pruning -------------------------- */

console.log('\nNodes searched with H4 (total over 6 middle-game positions):');
console.log('  depth   plain minimax   alpha-beta   saved');
for (const depth of [1, 2, 3, 4]) {
  let [full, fast] = [0, 0];
  for (const state of samples.filter((s) => s.moveCount === 28).slice(0, 6)) {
    full += chooseMove(state, { depth, pruning: false }).nodes;
    fast += chooseMove(state, { depth }).nodes;
  }
  const saved = `${((1 - fast / full) * 100).toFixed(1)}%`;
  console.log(`  ${String(depth).padStart(5)}   ${String(full).padStart(13)}   ${String(fast).padStart(10)}   ${saved.padStart(5)}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed > 0 ? 1 : 0;
