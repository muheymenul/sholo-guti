/**
 * ai.js - Adversarial search: depth-limited minimax with alpha-beta pruning.
 *
 * Game tree
 *   node   = a game state (board, turn, step counters, move count)
 *   edge   = one complete turn (a whole capture chain is one edge)
 *   leaf   = a finished game, or a state at the depth limit
 *   MAX    = the player the AI is choosing for; MIN = the opponent
 * Leaves get a value from MAX's point of view. MAX nodes take the largest child
 * value and MIN nodes the smallest, so the AI assumes a strong opponent.
 *
 * This module has no UI code and runs in the browser, a Web Worker and Node.js.
 */

import { HEURISTICS } from './heuristics.js';
import { DRAW, applyMove, cloneState, generateMoves, getResult, undoMove } from './rules.js';

/** Value of a won game. Must be larger than any heuristic value. */
export const WIN_SCORE = 1_000_000;

/** Search depth (number of turns) used when none is given. */
export const DEFAULT_DEPTH = 3;

/** The clock is read once per this many nodes, because reading it is slow. */
const NODES_PER_CLOCK_CHECK = 256;

/** Thrown inside the search when the time limit is reached. */
class SearchTimeout extends Error {}

/**
 * Value of a finished game from MAX's point of view. The distance from the root
 * (ply) makes a fast win better than a slow win, and a slow loss better than a
 * fast loss.
 */
function terminalScore(result, maxPlayer, ply) {
  if (result.winner === DRAW) return 0;
  return result.winner === maxPlayer ? WIN_SCORE - ply : -WIN_SCORE + ply;
}

/**
 * Move ordering. Alpha-beta prunes most when good moves are tried first:
 *   1. captures, the largest first
 *   2. the "killer" move: a quiet move that caused a cutoff in a sibling node
 *   3. all other moves
 * @param {object[]} moves sorted in place
 * @param {object} [killer] killer move of this ply
 */
function orderMoves(moves, killer) {
  const priority = (move) => {
    if (move.captured.length > 0) return move.captured.length + 1;
    return killer && move.from === killer.from && move.to === killer.to ? 1 : 0;
  };
  moves.sort((a, b) => priority(b) - priority(a)); // stable: equal moves keep their order
}

/** Value of a leaf: the game result if it is finished, otherwise the heuristic. */
function evaluateLeaf(search, state, ply) {
  const result = getResult(state);
  return result
    ? terminalScore(result, search.maxPlayer, ply)
    : search.evaluate(state, search.maxPlayer);
}

/**
 * Minimax with alpha-beta pruning.
 * @param {object} search shared data of this search (see chooseMove)
 * @param {object} state current node; changed and restored during the search
 * @param {number} depth turns left before the depth limit
 * @param {number} alpha best value MAX can already guarantee
 * @param {number} beta  best value MIN can already guarantee
 * @param {number} ply   distance from the root
 * @returns {number} value of the node from MAX's point of view
 */
function minimax(search, state, depth, alpha, beta, ply) {
  search.nodes++;
  if (search.nodes % NODES_PER_CLOCK_CHECK === 0 && performance.now() > search.deadline) {
    throw new SearchTimeout();
  }

  // Leaf at the depth limit: finished game or heuristic value.
  if (depth === 0) return evaluateLeaf(search, state, ply);

  const moves = generateMoves(state);
  const result = getResult(state, moves.length > 0);
  if (result) return terminalScore(result, search.maxPlayer, ply);
  orderMoves(moves, search.killers[ply]);

  const isMax = state.turn === search.maxPlayer;
  let best = isMax ? -Infinity : Infinity;

  for (const move of moves) {
    const undo = applyMove(state, move);
    const value = minimax(search, state, depth - 1, alpha, beta, ply + 1);
    undoMove(state, undo);

    if (isMax) {
      best = Math.max(best, value);
      alpha = Math.max(alpha, best);
    } else {
      best = Math.min(best, value);
      beta = Math.min(beta, best);
    }

    // Cutoff: the other player already has a better option elsewhere in the
    // tree and will never allow this node, so its other moves do not matter.
    if (search.pruning && alpha >= beta) {
      search.cutoffs++;
      if (move.captured.length === 0) search.killers[ply] = move;
      break;
    }
  }
  return best;
}

/**
 * Search every root move to a fixed depth.
 * @returns {{move:object, score:number}} the best move; the first one wins a tie
 */
function searchRoot(search, state, rootMoves, depth) {
  let best = { move: rootMoves[0], score: -Infinity };
  for (const move of rootMoves) {
    const undo = applyMove(state, move);
    const score = minimax(search, state, depth - 1, best.score, Infinity, 1);
    undoMove(state, undo);
    if (score > best.score) best = { move, score };
  }
  return best;
}

/** Shuffle a list in place (Fisher-Yates) with the given random function. */
function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
}

/**
 * Choose a move for the player whose turn it is.
 *
 * Without a time limit the search goes straight to `depth`, so the result is
 * reproducible. With a time limit it uses iterative deepening (depth 1, 2, 3...)
 * and returns the result of the deepest search that finished in time.
 *
 * @param {object} state not changed (the search works on a copy)
 * @param {object} [options]
 * @param {string} [options.heuristic]    key of HEURISTICS, e.g. "H4"
 * @param {number} [options.depth]        search depth in turns, at least 1
 * @param {number} [options.timeLimitMs]  time guard per move; 0 = no limit
 * @param {() => number} [options.random] if given, ties between equally good root
 *   moves are broken at random; use a seeded function for reproducible games
 * @param {boolean} [options.pruning]     false = plain minimax (for comparison)
 * @returns {{move:object|null, score:number, depth:number, nodes:number,
 *   cutoffs:number, timeMs:number, timedOut:boolean}} move is null if the game is over
 */
export function chooseMove(state, options = {}) {
  const {
    heuristic = 'H4',
    depth = DEFAULT_DEPTH,
    timeLimitMs = 0,
    random = null,
    pruning = true,
  } = options;
  if (!HEURISTICS[heuristic]) throw new Error(`Unknown heuristic: ${heuristic}`);
  if (!Number.isInteger(depth) || depth < 1) throw new Error(`Invalid search depth: ${depth}`);

  const start = performance.now();
  const search = {
    maxPlayer: state.turn,
    evaluate: HEURISTICS[heuristic].evaluate,
    pruning,
    killers: [], // killers[ply] = last quiet move that caused a cutoff there
    deadline: timeLimitMs > 0 ? start + timeLimitMs : Infinity,
    nodes: 0,
    cutoffs: 0,
  };

  const rootMoves = generateMoves(state);
  if (getResult(state, rootMoves.length > 0)) {
    return { move: null, score: 0, depth: 0, nodes: 0, cutoffs: 0, timeMs: 0, timedOut: false };
  }
  if (random) shuffle(rootMoves, random);
  orderMoves(rootMoves);

  let best = { move: rootMoves[0], score: 0 }; // used only if not even depth 1 finishes
  let reachedDepth = 0;
  let timedOut = false;

  try {
    for (let d = timeLimitMs > 0 ? 1 : depth; d <= depth; d++) {
      best = searchRoot(search, cloneState(state), rootMoves, d);
      reachedDepth = d;
      // Try the best move first at the next depth: this gives more cutoffs.
      rootMoves.splice(rootMoves.indexOf(best.move), 1);
      rootMoves.unshift(best.move);
    }
  } catch (error) {
    if (!(error instanceof SearchTimeout)) throw error;
    timedOut = true;
  }

  return {
    move: best.move,
    score: best.score,
    depth: reachedDepth,
    nodes: search.nodes,
    cutoffs: search.cutoffs,
    timeMs: performance.now() - start,
    timedOut,
  };
}
