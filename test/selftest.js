/**
 * selftest.js - Stage 1 tests for board.js and rules.js.
 *
 * Run:  node test/selftest.js           tests only
 *       node test/selftest.js --board   also print the full adjacency table
 */

import assert from 'node:assert/strict';
import { ALLOW_APEX_BEND_JUMPS, JUMPS, NEIGHBOURS, POINTS, debugBoard, idOf, validateBoard } from '../js/board.js';
import {
  BOTTOM, DRAW, EMPTY, REASON, STEPS_TO_WIN, TOP,
  applyMove, buildMoveFromPath, cloneState, createInitialState, createState, formatMove,
  generateCaptureMoves, generateMoves, generateStepMoves, getNextJumps, getResult,
  isStepCountingActive, renderState, undoMove,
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

/** Convert "2,2 TNL" to a list of point ids. */
const ids = (text) => text.split(' ').filter(Boolean).map(idOf);

/** Build a position from labels. */
const position = (bottom, top, turn = BOTTOM, maxMoves) =>
  createState({ bottom: ids(bottom), top: ids(top), turn, maxMoves });

/** Check the neighbours of a point, ignoring order. */
const expectNeighbours = (label, expected) =>
  assert.deepEqual(NEIGHBOURS[idOf(label)].map((id) => POINTS[id].label).sort(), expected.split(' ').sort());

/** All capture moves as sorted text. */
const captureTexts = (state) => generateCaptureMoves(state).map(formatMove).sort();

/** Play a move given by labels; fails if it is illegal. */
function play(state, text) {
  const move = buildMoveFromPath(state, ids(text));
  assert.ok(move, `illegal move: ${text}`);
  applyMove(state, move);
}

/** Small seeded random generator (mulberry32), so failures are reproducible. */
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ----------------------------- board ------------------------------ */

if (process.argv.includes('--board')) debugBoard();

console.log('\nBoard geometry');

test('37 points, 76 edges, 104 directed jumps, board is valid', () => {
  const { ok, errors, stats } = validateBoard();
  assert.ok(ok, errors.join('; '));
  assert.deepEqual(stats, { points: 37, edges: 76, jumps: ALLOW_APEX_BEND_JUMPS ? 112 : 104 });
});
test('corner (0,0) has a diagonal', () => expectNeighbours('0,0', '0,1 1,0 1,1'));
test('odd point (0,1) has no diagonal', () => expectNeighbours('0,1', '0,0 0,2 1,1'));
test('odd point (1,2) has no diagonal', () => expectNeighbours('1,2', '0,2 2,2 1,1 1,3'));
test('centre (2,2) has 8 neighbours', () => expectNeighbours('2,2', '1,1 1,2 1,3 2,1 2,3 3,1 3,2 3,3'));
test('top apex (0,2) joins grid and triangle', () => expectNeighbours('0,2', '0,1 0,3 1,1 1,2 1,3 TNL TNC TNR'));
test('bottom apex (4,2) joins grid and triangle', () => expectNeighbours('4,2', '4,1 4,3 3,1 3,2 3,3 BNL BNC BNR'));
test('near-left triangle point', () => expectNeighbours('TNL', '0,2 TNC TFL'));
test('near-centre triangle point', () => expectNeighbours('TNC', '0,2 TNL TNR TFC'));
test('far-centre triangle point', () => expectNeighbours('BFC', 'BNC BFL BFR'));
test('far corner triangle point', () => expectNeighbours('BFR', 'BNR BFC'));
test('board is the same when flipped top/bottom', () => {
  const flip = (id) => {
    const { label } = POINTS[id];
    if (label[0] === 'T') return idOf(`B${label.slice(1)}`);
    if (label[0] === 'B') return idOf(`T${label.slice(1)}`);
    return idOf(`${4 - Number(label[0])},${label[2]}`);
  };
  for (const { id } of POINTS) {
    assert.deepEqual(NEIGHBOURS[id].map(flip).sort(), NEIGHBOURS[flip(id)].slice().sort());
    const jumpKeys = (list, map) => list.map((j) => `${map(j.over)}>${map(j.to)}`).sort();
    assert.deepEqual(jumpKeys(JUMPS[id], flip), jumpKeys(JUMPS[flip(id)], (x) => x));
  }
});

/* ------------------------- start position ------------------------- */

console.log('\nStart position');

test('16 pieces each, 5 empty points, all in the middle row', () => {
  const { board, counts } = createInitialState();
  assert.deepEqual(counts, [0, 16, 16]);
  assert.equal(board.filter((v) => v === BOTTOM).length, 16);
  assert.equal(board.filter((v) => v === TOP).length, 16);
  const empty = POINTS.filter((p) => board[p.id] === EMPTY).map((p) => p.label);
  assert.deepEqual(empty, ['2,0', '2,1', '2,2', '2,3', '2,4']);
});
test('each side has 9 first moves and no capture', () => {
  for (const player of [BOTTOM, TOP]) {
    const state = createInitialState(player);
    assert.equal(generateMoves(state).length, 9);
    assert.equal(generateCaptureMoves(state).length, 0);
  }
});

/* ---------------------------- captures ---------------------------- */

console.log('\nCaptures');

test('single capture removes the jumped piece', () => {
  const state = position('3,2', '2,2 0,0');
  play(state, '3,2 1,2');
  assert.equal(state.board[idOf('2,2')], EMPTY);
  assert.equal(state.board[idOf('1,2')], BOTTOM);
  assert.equal(state.counts[TOP], 1);
  assert.equal(state.turn, TOP);
});
test('capture is optional: ordinary moves stay legal', () => {
  const state = position('3,2', '2,2 0,0');
  assert.deepEqual(captureTexts(state), ['3,2 x 1,2']);
  assert.equal(generateStepMoves(state).length, 3);
});
test('cannot jump two pieces in a row', () => {
  assert.deepEqual(captureTexts(position('4,0', '3,0 2,0')), []);
});
test('cannot jump an own piece', () => {
  assert.deepEqual(captureTexts(position('4,0 3,0', '0,4')), []);
});
test('cannot jump diagonally where no diagonal is drawn', () => {
  assert.deepEqual(captureTexts(position('3,2', '2,1')), []);
});
test('capture along the centre line through the apex', () => {
  assert.deepEqual(captureTexts(position('1,2', '0,2')), ['1,2 x TNC']);
});
test('capture along a triangle side and a triangle row', () => {
  assert.deepEqual(captureTexts(position('0,2', 'TNL')), ['0,2 x TFL']);
  assert.deepEqual(captureTexts(position('BFL', 'BFC')), ['BFL x BFR']);
});
test('no capture around the bend at the apex (unless enabled)', () => {
  const expected = ALLOW_APEX_BEND_JUMPS ? ['1,1 x TNR'] : [];
  assert.deepEqual(captureTexts(position('1,1', '0,2')), expected);
});

/* ------------------------------ chains ---------------------------- */

console.log('\nChain captures');

test('chain may change direction and may stop after any jump', () => {
  const state = position('4,0', '3,0 2,1 0,4');
  assert.deepEqual(captureTexts(state), ['4,0 x 2,0', '4,0 x 2,0 x 2,2']);
  play(state, '4,0 2,0 2,2');
  assert.equal(state.counts[TOP], 1);
  assert.equal(state.turn, TOP);
});
test('getNextJumps guides a human through the same chain', () => {
  const state = position('4,0', '3,0 2,1 0,4');
  const landings = (text) => getNextJumps(state, ids(text)).map((j) => POINTS[j.to].label);
  assert.deepEqual(landings('4,0'), ['2,0']);
  assert.deepEqual(landings('4,0 2,0'), ['2,2']);
  assert.deepEqual(landings('4,0 2,0 2,2'), []);
});
test('a captured piece cannot be jumped twice', () => {
  const state = position('4,0', '3,0 0,4');
  assert.deepEqual(captureTexts(state), ['4,0 x 2,0']);
  assert.equal(buildMoveFromPath(state, ids('4,0 2,0 4,0')), null);
});
test('a full loop returns to its start and is listed only once', () => {
  // Clockwise and anticlockwise loops give the same position.
  const state = position('0,0', '0,1 1,2 2,1 1,0 4,4');
  const loops = generateCaptureMoves(state).filter((m) => m.from === m.to);
  assert.equal(loops.length, 1);
  assert.equal(loops[0].captured.length, 4);
  const before = cloneState(state);
  const undo = applyMove(state, loops[0]);
  assert.equal(state.board[idOf('0,0')], BOTTOM);
  assert.equal(state.counts[TOP], 1);
  undoMove(state, undo);
  assert.deepEqual(state, before);
});

/* --------------------------- end of game -------------------------- */

console.log('\nEnd of the game');

test('(a) capturing the last piece wins', () => {
  const state = position('3,2', '2,2');
  play(state, '3,2 1,2');
  assert.deepEqual(getResult(state), { winner: BOTTOM, reason: REASON.ALL_CAPTURED });
});
test('(b) a blocked player to move loses', () => {
  const state = position('TFL', 'TNL TFC 0,2 TFR');
  assert.deepEqual(getResult(state), { winner: TOP, reason: REASON.NO_MOVES });
});
test('(c) first team to 16 steps wins', () => {
  const state = position('BFL', '0,0 0,4');
  for (let i = 0; i < STEPS_TO_WIN; i++) {
    assert.equal(getResult(state), null);
    play(state, i % 2 === 0 ? 'BFL BFC' : 'BFC BFL');
    if (i < STEPS_TO_WIN - 1) play(state, i % 2 === 0 ? '0,0 0,1' : '0,1 0,0');
  }
  assert.deepEqual(state.steps, [0, 16, 15]);
  assert.deepEqual(getResult(state), { winner: BOTTOM, reason: REASON.STEPS });
});
test('(c) no counting while both teams have 2 or more pieces', () => {
  const state = position('BFL BFR', '0,0 0,4');
  play(state, 'BFL BFC');
  assert.deepEqual(state.steps, [0, 0, 0]);
});
test('(c) counters pause while a capture is possible, and reset on a capture', () => {
  const state = position('3,2', '2,2 0,0 0,4');
  state.steps = [0, 5, 6];
  assert.equal(isStepCountingActive(state), false);
  const other = cloneState(state);
  play(other, '3,2 4,2'); // declines the capture
  assert.deepEqual(other.steps, [0, 5, 6]);
  play(state, '3,2 1,2'); // takes it
  assert.deepEqual(state.steps, [0, 0, 0]);
});
test('(d) draw at the move limit', () => {
  const state = position('BFL BFR', '0,0 0,4', BOTTOM, 2);
  play(state, 'BFL BFC');
  assert.equal(getResult(state), null);
  play(state, '0,0 0,1');
  assert.deepEqual(getResult(state), { winner: DRAW, reason: REASON.MOVE_LIMIT });
});

/* ---------------------------- random games ------------------------ */

console.log('\nRandom games');

test('200 random games keep every invariant', () => {
  const random = seededRandom(4383);
  for (let game = 0; game < 200; game++) {
    const state = createInitialState(game % 2 === 0 ? BOTTOM : TOP);
    while (getResult(state) === null) {
      const before = cloneState(state);
      const moves = generateMoves(state);
      assert.deepEqual(state, before, 'move generation must not change the state');

      const positions = new Set();
      for (const move of moves) {
        assert.deepEqual(buildMoveFromPath(state, move.path), move);
        const undo = applyMove(state, move);
        positions.add(state.board.join(''));
        for (const player of [BOTTOM, TOP]) {
          assert.equal(state.board.filter((v) => v === player).length, state.counts[player]);
        }
        undoMove(state, undo);
        assert.deepEqual(state, before, 'undoMove must restore the state');
      }
      assert.equal(positions.size, moves.length, 'every move must give a different position');

      applyMove(state, moves[Math.floor(random() * moves.length)]);
    }
  }
});

/* ------------------------------ summary --------------------------- */

console.log('\nStart position (B = bottom, T = top, o = empty):\n');
console.log(renderState(createInitialState()));
console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed > 0 ? 1 : 0;
