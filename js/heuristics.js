/**
 * heuristics.js - Evaluation functions H1..H4 used by the search in ai.js.
 *
 * When the search reaches its depth limit it cannot look further, so it asks a
 * heuristic: "how good is this position for `player`?". A higher number is
 * better for `player`, 0 is balanced, and swapping the two teams only changes
 * the sign. Finished games never reach a heuristic: ai.js scores them itself.
 *
 * All weights are in WEIGHTS, so they can be tuned in one place.
 * Unit: one piece of material = 100 points.
 */

import { JUMPS, NEIGHBOURS, POINTS, POINT_COUNT } from './board.js';
import { BOTTOM, EMPTY, TOP, generateCaptureMoves, opponentOf } from './rules.js';

/* ------------------------------------------------------------------ */
/* Weights                                                             */
/* ------------------------------------------------------------------ */

export const WEIGHTS = Object.freeze({
  H1: Object.freeze({ material: 100 }),
  H2: Object.freeze({ material: 100, mobility: 4 }),
  H3: Object.freeze({ material: 100, safety: 30, position: 2 }),
  H4: Object.freeze({
    material: 100, //   per piece of difference
    conversion: 800, // times (difference / pieces left): rewards trades when ahead
    capture: 95, //     per piece the side to move can win right now (best chain)
    threat: 30, //      per piece the side that is NOT to move threatens
    mobility: 2, //     per legal move of difference
    position: 1, //     per line of connectivity
    advance: 6, //      per row a piece stands forward of its own back row
    endStep: 25, //     per step of lead in the 16-step race, Rule (c)
    endChase: 12, //    per point of distance between a lone piece and its hunters
  }),
});

/* ------------------------------------------------------------------ */
/* Precomputed tables                                                  */
/* ------------------------------------------------------------------ */

/** Connectivity of each point = number of lines that leave it (2 to 8). */
const CONNECTIVITY = NEIGHBOURS.map((list) => list.length);

/**
 * DISTANCE[a][b] = number of ordinary moves from a to b on an empty board
 * (breadth-first search from every point).
 */
const DISTANCE = NEIGHBOURS.map((_, start) => {
  const distance = new Array(POINT_COUNT).fill(-1);
  distance[start] = 0;
  const queue = [start];
  for (let head = 0; head < queue.length; head++) {
    for (const next of NEIGHBOURS[queue[head]]) {
      if (distance[next] !== -1) continue;
      distance[next] = distance[queue[head]] + 1;
      queue.push(next);
    }
  }
  return distance;
});

/** JUMPS_OVER[b] = every { from, to } that jumps over point b. */
const JUMPS_OVER = NEIGHBOURS.map(() => []);
JUMPS.forEach((list, from) => {
  for (const { over, to } of list) JUMPS_OVER[over].push({ from, to });
});

/**
 * ADVANCE[player][id] = rows between a point and the player's own back row
 * (0 to 8). Bottom starts at y = 6 and goes up; top starts at y = -2 and goes down.
 */
const ADVANCE = [];
ADVANCE[BOTTOM] = POINTS.map((p) => 6 - p.y);
ADVANCE[TOP] = POINTS.map((p) => p.y + 2);

/* ------------------------------------------------------------------ */
/* Features: small measurements that the heuristics combine            */
/* ------------------------------------------------------------------ */

/** Difference in number of pieces. */
const materialDifference = (state, player) =>
  state.counts[player] - state.counts[opponentOf(player)];

/**
 * Mobility: ordinary moves plus first jumps of a player. A chain is counted
 * once, by its first jump, which is much faster than listing every chain.
 */
function countMobility(board, player) {
  const opponent = opponentOf(player);
  let moves = 0;
  for (let from = 0; from < POINT_COUNT; from++) {
    if (board[from] !== player) continue;
    for (const to of NEIGHBOURS[from]) if (board[to] === EMPTY) moves++;
    for (const { over, to } of JUMPS[from]) {
      if (board[over] === opponent && board[to] === EMPTY) moves++;
    }
  }
  return moves;
}

/** Can a piece of `attacker` jump over point `over` in the current position? */
function canBeJumped(board, over, attacker) {
  for (const { from, to } of JUMPS_OVER[over]) {
    if (board[from] === attacker && board[to] === EMPTY) return true;
  }
  return false;
}

/** Safety: how many different pieces of `player` the opponent could jump now. */
function countCapturable(board, player) {
  const opponent = opponentOf(player);
  let capturable = 0;
  for (let over = 0; over < POINT_COUNT; over++) {
    if (board[over] === player && canBeJumped(board, over, opponent)) capturable++;
  }
  return capturable;
}

/**
 * Position: total of a per-point value table over all pieces of a player.
 * Used with CONNECTIVITY (good points) and ADVANCE (progress up the board).
 */
function sumTable(board, player, table) {
  let sum = 0;
  for (let id = 0; id < POINT_COUNT; id++) if (board[id] === player) sum += table[id];
  return sum;
}

/** Largest number of pieces that `player` can capture in one turn (0 if none). */
function bestCaptureSize(state, player) {
  let best = 0;
  for (const move of generateCaptureMoves(state, player)) {
    if (move.captured.length > best) best = move.captured.length;
  }
  return best;
}

/** Average distance from the lone piece of `loner` to all enemy pieces. */
function averageHunterDistance(state, loner) {
  const { board, counts } = state;
  const hunter = opponentOf(loner);
  const distances = DISTANCE[board.indexOf(loner)];
  let sum = 0;
  for (let id = 0; id < POINT_COUNT; id++) if (board[id] === hunter) sum += distances[id];
  return sum / counts[hunter];
}

/* ------------------------------------------------------------------ */
/* The heuristics                                                      */
/* ------------------------------------------------------------------ */

/**
 * H1 - Material only.
 * Measures: own pieces minus opponent pieces.
 * Looking ahead: every capture inside the search depth changes this number, so
 * the search finds winning exchanges. It sees nothing beyond the depth limit and
 * cannot tell quiet positions apart. It is the baseline for the comparison.
 */
export function h1Material(state, player) {
  return WEIGHTS.H1.material * materialDifference(state, player);
}

/**
 * H2 - Material + mobility.
 * Measures: H1 plus the difference in available moves.
 * Looking ahead: a team with few moves will soon be forced to make bad moves or
 * be blocked, which loses the game by Rule (b). Mobility shows that danger
 * several moves before it happens.
 */
export function h2Mobility(state, player) {
  const w = WEIGHTS.H2;
  const { board } = state;
  const mobility = countMobility(board, player) - countMobility(board, opponentOf(player));
  return w.material * materialDifference(state, player) + w.mobility * mobility;
}

/**
 * H3 - Material + safety + position.
 * Measures: H1, the pieces each team could lose next turn, and how well
 * connected the occupied points are (the centre has 8 lines, a corner 2 or 3).
 * Looking ahead: a piece that can be jumped now is a likely loss one move after
 * the depth limit. Well-connected points give more attacking and escaping lines
 * for the rest of the game.
 */
export function h3SafetyPosition(state, player) {
  const w = WEIGHTS.H3;
  const { board } = state;
  const opponent = opponentOf(player);
  const safety = countCapturable(board, opponent) - countCapturable(board, player);
  const position = sumTable(board, player, CONNECTIVITY) - sumTable(board, opponent, CONNECTIVITY);
  return w.material * materialDifference(state, player) + w.safety * safety + w.position * position;
}

/**
 * H4 - Advanced.
 * Measures: material, captures and threats, mobility, position and progress,
 * and the state of the endgame.
 * Looking ahead:
 *   - Captures: the side to move can really take pieces, so its best chain is
 *     worth almost full material. Threats of the other side can still be
 *     answered, so they count for less. H3 ignores whose turn it is.
 *   - Conversion: being 4 pieces up matters more with 8 pieces left than with 28,
 *     so the leading team is guided towards exchanges that finish the game.
 *   - Advance: captures are optional, so two careful teams can wait behind their
 *     lines until the move limit. A small reward for moving forward brings the
 *     teams into contact and avoids many of those draws.
 *   - Endgame, Rule (c): when a team has 1 piece, the 16-step race can decide the
 *     game many moves beyond the depth limit. The step lead shows who is winning
 *     it. The larger team must get close to the lone piece, because only a
 *     possible capture pauses the race.
 */
export function h4Advanced(state, player) {
  const w = WEIGHTS.H4;
  const { board, counts, steps, turn } = state;
  const opponent = opponentOf(player);
  const difference = materialDifference(state, player);

  let score = w.material * difference;
  score += (w.conversion * difference) / (counts[player] + counts[opponent]);
  score += w.mobility * (countMobility(board, player) - countMobility(board, opponent));
  score +=
    w.position * (sumTable(board, player, CONNECTIVITY) - sumTable(board, opponent, CONNECTIVITY));
  score +=
    w.advance * (sumTable(board, player, ADVANCE[player]) - sumTable(board, opponent, ADVANCE[opponent]));

  // Captures for the side to move, threats for the other side.
  const initiative =
    w.capture * bestCaptureSize(state, turn) - w.threat * countCapturable(board, turn);
  score += turn === player ? initiative : -initiative;

  // Endgame: only when a team is down to one piece.
  if (counts[player] === 1 || counts[opponent] === 1) {
    score += w.endStep * (steps[player] - steps[opponent]);
    if (counts[opponent] === 1) score -= w.endChase * averageHunterDistance(state, opponent);
    if (counts[player] === 1) score += w.endChase * averageHunterDistance(state, player);
  }
  return score;
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

/**
 * All heuristics by id. The menu, the experiment and the report tables read this
 * list, so a new heuristic only has to be added here.
 */
export const HEURISTICS = Object.freeze({
  H1: { id: 'H1', name: 'Material', evaluate: h1Material },
  H2: { id: 'H2', name: 'Material + mobility', evaluate: h2Mobility },
  H3: { id: 'H3', name: 'Material + safety + position', evaluate: h3SafetyPosition },
  H4: { id: 'H4', name: 'Advanced (threats + endgame)', evaluate: h4Advanced },
});
