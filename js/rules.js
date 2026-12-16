/**
 * rules.js - Game state, move generation, applying moves and end-of-game checks.
 *
 * Pure game logic with no UI and no AI. Rule references such as "Rule (c)" point
 * to the winning rules listed in the assignment specification:
 *   (a) all opponent pieces captured   (b) player to move is blocked
 *   (c) 16-step endgame                (d) total move limit -> draw
 *
 * A move object describes one complete TURN, including a whole chain capture:
 *   { from, to, path: [from, ..., to], captured: [ids of removed pieces] }
 */

import { JUMPS, NEIGHBOURS, POINTS, POINT_COUNT, renderBoard } from './board.js';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const EMPTY = 0;
export const BOTTOM = 1;
export const TOP = 2;

/** Value of result.winner when nobody wins. */
export const DRAW = 0;

/** Rule (c): number of endgame steps a team must complete to win. */
export const STEPS_TO_WIN = 16;

/** Rule (d): total moves (both teams together) after which the game is a draw. */
export const MAX_TOTAL_MOVES = 300;

/** Why a game ended. */
export const REASON = Object.freeze({
  ALL_CAPTURED: 'all pieces captured',
  NO_MOVES: 'no legal moves',
  STEPS: '16 endgame steps completed',
  MOVE_LIMIT: 'move limit reached',
});

/** Shared empty list, so ordinary moves do not allocate a new array each time. */
const NO_CAPTURES = Object.freeze([]);

/**
 * @param {number} player BOTTOM or TOP
 * @returns {number} the other player
 */
export const opponentOf = (player) => 3 - player;

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

/**
 * Create a state from explicit piece positions (used by the start position and
 * by tests).
 *
 * State fields:
 *   board     Int8Array(37)  EMPTY, BOTTOM or TOP for every point
 *   turn      player to move
 *   counts    pieces left,       indexed by player (index 0 is unused)
 *   steps     endgame counters,  indexed by player (index 0 is unused)
 *   moveCount total moves played by both teams
 *   maxMoves  draw limit for this game
 *
 * @param {{bottom:number[], top:number[], turn?:number, maxMoves?:number}} setup
 */
export function createState({ bottom, top, turn = BOTTOM, maxMoves = MAX_TOTAL_MOVES }) {
  const board = new Int8Array(POINT_COUNT);
  for (const id of bottom) board[id] = BOTTOM;
  for (const id of top) board[id] = TOP;
  return {
    board,
    turn,
    counts: [0, bottom.length, top.length],
    steps: [0, 0, 0],
    moveCount: 0,
    maxMoves,
  };
}

/**
 * Create the start position: 16 pieces per team, middle grid row empty.
 * @param {number} [firstPlayer] BOTTOM or TOP
 * @param {number} [maxMoves] draw limit, Rule (d)
 */
export function createInitialState(firstPlayer = BOTTOM, maxMoves = MAX_TOTAL_MOVES) {
  const idsWhere = (test) => POINTS.filter(test).map((p) => p.id);
  return createState({
    bottom: idsWhere((p) => p.y >= 3), // grid rows 3, 4 and the bottom triangle
    top: idsWhere((p) => p.y <= 1), // grid rows 0, 1 and the top triangle
    turn: firstPlayer,
    maxMoves,
  });
}

/** @returns an independent copy of a state. */
export function cloneState(state) {
  return {
    ...state,
    board: state.board.slice(),
    counts: state.counts.slice(),
    steps: state.steps.slice(),
  };
}

/* ------------------------------------------------------------------ */
/* Move generation                                                     */
/* ------------------------------------------------------------------ */

/**
 * Ordinary moves: one piece goes along a line to an adjacent empty point.
 * @returns {object[]} list of moves
 */
export function generateStepMoves(state, player = state.turn) {
  const { board } = state;
  const moves = [];
  for (let from = 0; from < POINT_COUNT; from++) {
    if (board[from] !== player) continue;
    for (const to of NEIGHBOURS[from]) {
      if (board[to] === EMPTY) moves.push({ from, to, path: [from, to], captured: NO_CAPTURES });
    }
  }
  return moves;
}

/**
 * Capture moves. Continuing a chain is optional, so every stopping point of a
 * chain is its own move. Moves that lead to the same position are listed once.
 *
 * Method: depth-first search over jumps. The board is changed while searching
 * and restored before returning; a captured piece is really removed during the
 * search, so it can never be jumped twice in one chain.
 *
 * @returns {object[]} list of moves
 */
export function generateCaptureMoves(state, player = state.turn) {
  const { board } = state;
  const opponent = opponentOf(player);
  const moves = [];
  const closedLoops = new Set(); // captured sets of chains that end where they began

  for (let from = 0; from < POINT_COUNT; from++) {
    if (board[from] !== player) continue;

    // For one moving piece, the position is fully described by its current point
    // and the set of captured pieces. A repeated pair needs no second visit.
    const visited = new Set();
    const path = [from];
    const captured = [];

    const extendChain = (at, capturedMask) => {
      for (const { over, to } of JUMPS[at]) {
        if (board[over] !== opponent || board[to] !== EMPTY) continue;

        const mask = capturedMask + 2 ** over; // set of captured points as a 37-bit number
        const key = mask * POINT_COUNT + to; // below 2^53, so it is exact
        if (visited.has(key)) continue;
        visited.add(key);

        board[over] = EMPTY;
        path.push(to);
        captured.push(over);

        // Two different pieces can only produce the same position when both
        // return to their own starting point after capturing the same pieces.
        const duplicateLoop = to === from && closedLoops.has(mask);
        if (!duplicateLoop) {
          if (to === from) closedLoops.add(mask);
          moves.push({ from, to, path: path.slice(), captured: captured.slice() });
        }
        extendChain(to, mask);

        captured.pop();
        path.pop();
        board[over] = opponent;
      }
    };

    board[from] = EMPTY; // the moving piece leaves its starting point
    extendChain(from, 0);
    board[from] = player;
  }
  return moves;
}

/**
 * All legal turns of a player. Captures come first, which also helps alpha-beta.
 * Capturing is optional, so ordinary moves are always included.
 * @returns {object[]} list of moves
 */
export function generateMoves(state, player = state.turn) {
  return generateCaptureMoves(state, player).concat(generateStepMoves(state, player));
}

/** @returns {boolean} true if the player has at least one capture (early exit). */
export function hasCapture(state, player) {
  const { board } = state;
  const opponent = opponentOf(player);
  for (let from = 0; from < POINT_COUNT; from++) {
    if (board[from] !== player) continue;
    for (const { over, to } of JUMPS[from]) {
      if (board[over] === opponent && board[to] === EMPTY) return true;
    }
  }
  return false;
}

/** @returns {boolean} true if the player has any legal move (early exit). */
export function hasAnyMove(state, player = state.turn) {
  const { board } = state;
  for (let from = 0; from < POINT_COUNT; from++) {
    if (board[from] !== player) continue;
    for (const to of NEIGHBOURS[from]) if (board[to] === EMPTY) return true;
  }
  return hasCapture(state, player);
}

/* ------------------------------------------------------------------ */
/* Playing and undoing moves                                           */
/* ------------------------------------------------------------------ */

/**
 * Rule (c): do ordinary moves count as endgame steps in this position?
 * True when at least one team has exactly 1 piece and neither team can capture.
 * @returns {boolean}
 */
export function isStepCountingActive(state) {
  const [, bottom, top] = state.counts;
  if (bottom !== 1 && top !== 1) return false;
  return !hasCapture(state, BOTTOM) && !hasCapture(state, TOP);
}

/**
 * Play a legal move. The state is changed IN PLACE for speed.
 * @param {object} state
 * @param {object} move a move from generateMoves() or buildMoveFromPath()
 * @returns {object} undo record for undoMove()
 */
export function applyMove(state, move) {
  const { board, counts, steps } = state;
  const player = state.turn;
  const opponent = opponentOf(player);
  const undo = { move, bottomSteps: steps[BOTTOM], topSteps: steps[TOP] };

  if (move.captured.length > 0) {
    // Rule (c): a capture resets both counters.
    steps[BOTTOM] = 0;
    steps[TOP] = 0;
  } else if (isStepCountingActive(state)) {
    // Checked on the position BEFORE the move.
    steps[player] += 1;
  }

  board[move.from] = EMPTY; // cleared first, because a chain may end where it began
  for (const id of move.captured) board[id] = EMPTY;
  board[move.to] = player;

  counts[opponent] -= move.captured.length;
  state.moveCount += 1;
  state.turn = opponent;
  return undo;
}

/**
 * Take back the last move played with applyMove().
 * @param {object} state
 * @param {object} undo the record that applyMove() returned
 */
export function undoMove(state, undo) {
  const { board, counts, steps } = state;
  const { move } = undo;
  const opponent = state.turn; // applyMove() passed the turn to the opponent
  const player = opponentOf(opponent);

  board[move.to] = EMPTY;
  board[move.from] = player;
  for (const id of move.captured) board[id] = opponent;

  counts[opponent] += move.captured.length;
  steps[BOTTOM] = undo.bottomSteps;
  steps[TOP] = undo.topSteps;
  state.moveCount -= 1;
  state.turn = player;
}

/* ------------------------------------------------------------------ */
/* End of the game                                                     */
/* ------------------------------------------------------------------ */

/**
 * Check whether the game is over. A win is checked before the draw limit, so a
 * winning final move still wins.
 * @param {object} state
 * @param {boolean} [canMove] pass this if you already generated the moves
 * @returns {{winner:number, reason:string} | null} null while the game continues
 */
export function getResult(state, canMove) {
  const { counts, steps, turn } = state;
  for (const player of [BOTTOM, TOP]) {
    if (counts[opponentOf(player)] === 0) return { winner: player, reason: REASON.ALL_CAPTURED }; // (a)
    if (steps[player] >= STEPS_TO_WIN) return { winner: player, reason: REASON.STEPS }; // (c)
  }
  if (!(canMove ?? hasAnyMove(state))) {
    return { winner: opponentOf(turn), reason: REASON.NO_MOVES }; // (b)
  }
  if (state.moveCount >= state.maxMoves) return { winner: DRAW, reason: REASON.MOVE_LIMIT }; // (d)
  return null;
}

/* ------------------------------------------------------------------ */
/* Helpers for the user interface                                      */
/* ------------------------------------------------------------------ */

/**
 * Jumps available after a partial chain. The UI uses this to let a human play a
 * chain one jump at a time. The state itself is not changed.
 * @param {object} state position at the start of the turn
 * @param {number[]} path points visited so far; [from] means no jump yet
 * @returns {{over:number, to:number}[]} empty if the path is not a legal chain
 */
export function getNextJumps(state, path) {
  const player = state.turn;
  const opponent = opponentOf(player);
  const board = state.board.slice();
  if (board[path[0]] !== player) return [];
  board[path[0]] = EMPTY;

  const legalFrom = (at) =>
    JUMPS[at].filter((j) => board[j.over] === opponent && board[j.to] === EMPTY);

  for (let i = 1; i < path.length; i++) {
    const jump = legalFrom(path[i - 1]).find((j) => j.to === path[i]);
    if (!jump) return [];
    board[jump.over] = EMPTY;
  }
  return legalFrom(path[path.length - 1]);
}

/**
 * Turn the points clicked by a human into a move object.
 * @param {object} state position at the start of the turn
 * @param {number[]} path [from, to] or a capture chain [from, landing, landing, ...]
 * @returns {object | null} null if the path is not legal
 */
export function buildMoveFromPath(state, path) {
  if (path.length < 2 || state.board[path[0]] !== state.turn) return null;
  const from = path[0];
  const to = path[path.length - 1];

  if (path.length === 2 && NEIGHBOURS[from].includes(to)) {
    return state.board[to] === EMPTY ? { from, to, path: path.slice(), captured: NO_CAPTURES } : null;
  }

  const captured = [];
  for (let i = 1; i < path.length; i++) {
    const jump = getNextJumps(state, path.slice(0, i)).find((j) => j.to === path[i]);
    if (!jump) return null;
    captured.push(jump.over);
  }
  return { from, to, path: path.slice(), captured };
}

/**
 * Text form of a move for the move log, e.g. "3,2 - 2,2" or "3,2 x 1,2 x 1,4".
 * @returns {string}
 */
export function formatMove(move) {
  const separator = move.captured.length > 0 ? ' x ' : ' - ';
  return move.path.map((id) => POINTS[id].label).join(separator);
}

/** @returns {string} the position as text: B = bottom, T = top, o = empty. */
export function renderState(state) {
  return renderBoard((id) => 'oBT'[state.board[id]]);
}
