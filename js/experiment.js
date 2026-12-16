/**
 * experiment.js - Batch runner for AI vs AI games (the comparative study).
 *
 * Every pair of heuristics plays a match (round robin). The module has no UI,
 * file or network code, so the same experiment runs in a Web Worker
 * (js/experiment-worker.js) and in the terminal (experiment-cli.js).
 *
 * How a match is kept fair:
 *   - Games are played in twos. Both games start with the same random opening,
 *     and the heuristics swap seats, so a lucky opening helps both equally.
 *   - The first mover always plays the bottom team. In a 100-game match each
 *     heuristic therefore moves first in exactly 50 games.
 *   - The number of random opening moves is even. With 3, the first mover would
 *     make 2 of them and start with a small handicap.
 *   - All randomness comes from one seed. The same settings always give the same
 *     wins, losses and draws; only the measured times differ between computers.
 */

import { DEFAULT_DEPTH, chooseMove } from './ai.js';
import { HEURISTICS } from './heuristics.js';
import {
  BOTTOM, DRAW, MAX_TOTAL_MOVES, applyMove, createInitialState, generateMoves, getResult,
} from './rules.js';

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

export const DEFAULT_CONFIG = Object.freeze({
  heuristics: Object.keys(HEURISTICS),
  gamesPerPair: 100, //    must be even
  depth: DEFAULT_DEPTH, // search depth of both players
  openingMoves: 2, //      random moves at the start; even = the same number per team
  seed: 4383,
  maxMoves: MAX_TOTAL_MOVES, // draw limit, Rule (d)
});

/**
 * Fill in missing settings and reject wrong ones.
 * @param {object} [config] any subset of DEFAULT_CONFIG
 * @returns {object} complete settings
 */
export function checkConfig(config = {}) {
  const full = { ...DEFAULT_CONFIG, ...config };
  const requireInteger = (name, min) => {
    if (!Number.isInteger(full[name]) || full[name] < min) {
      throw new Error(`${name} must be a whole number of at least ${min}`);
    }
  };
  requireInteger('gamesPerPair', 2);
  requireInteger('depth', 1);
  requireInteger('openingMoves', 0);
  requireInteger('seed', 0);
  requireInteger('maxMoves', 1);
  if (full.gamesPerPair % 2 !== 0) {
    throw new Error('gamesPerPair must be even, so that each side moves first equally often');
  }
  for (const id of full.heuristics) {
    if (!HEURISTICS[id]) throw new Error(`Unknown heuristic: ${id}`);
  }
  if (new Set(full.heuristics).size !== full.heuristics.length || full.heuristics.length < 2) {
    throw new Error('Choose at least two different heuristics');
  }
  return full;
}

/* ------------------------------------------------------------------ */
/* Seeded random numbers                                               */
/* ------------------------------------------------------------------ */

/**
 * Seeded random generator (mulberry32).
 * @param {number} seed whole number
 * @returns {() => number} function that returns numbers in [0, 1) like Math.random
 */
export function createRandom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Combine whole numbers into one new seed (FNV-1a style mixing). */
function mixSeed(...parts) {
  let hash = 0x811c9dc5;
  for (const part of parts) {
    hash = Math.imul(hash ^ part, 0x01000193);
    hash ^= hash >>> 15;
  }
  return hash >>> 0;
}

/**
 * Play random legal moves, so that games do not all start in the same way.
 * @param {object} state changed in place
 * @param {number} count number of moves (both teams together)
 * @param {() => number} random
 */
export function playRandomOpening(state, count, random) {
  for (let i = 0; i < count && getResult(state) === null; i++) {
    const moves = generateMoves(state);
    applyMove(state, moves[Math.floor(random() * moves.length)]);
  }
}

/* ------------------------------------------------------------------ */
/* Playing                                                             */
/* ------------------------------------------------------------------ */

/**
 * Play one complete AI vs AI game.
 * @param {string} first  heuristic that moves first (bottom team)
 * @param {string} second heuristic that moves second (top team)
 * @param {object} config complete settings
 * @param {number} openingSeed seed of the random opening
 * @param {number} tieSeed     seed for choosing between equally good moves
 * @returns {{first:string, second:string, openingSeed:number, winner:string|null,
 *   reason:string, moves:number, usage:object}} winner is null for a draw;
 *   usage[id] = { moves, timeMs, nodes } spent by each heuristic
 */
export function playGame(first, second, config, openingSeed, tieSeed) {
  const state = createInitialState(BOTTOM, config.maxMoves);
  playRandomOpening(state, config.openingMoves, createRandom(openingSeed));

  const random = createRandom(tieSeed);
  const usage = {
    [first]: { moves: 0, timeMs: 0, nodes: 0 },
    [second]: { moves: 0, timeMs: 0, nodes: 0 },
  };

  let result = getResult(state);
  while (result === null) {
    const heuristic = state.turn === BOTTOM ? first : second;
    const choice = chooseMove(state, { heuristic, depth: config.depth, random });
    usage[heuristic].moves += 1;
    usage[heuristic].timeMs += choice.timeMs;
    usage[heuristic].nodes += choice.nodes;
    applyMove(state, choice.move);
    result = getResult(state);
  }

  let winner = null;
  if (result.winner !== DRAW) winner = result.winner === BOTTOM ? first : second;
  return { first, second, openingSeed, winner, reason: result.reason, moves: state.moveCount, usage };
}

/**
 * List all pairs of the round robin, e.g. H1-H2, H1-H3, H2-H3.
 * @param {string[]} ids
 * @returns {[string, string][]}
 */
export function listPairs(ids) {
  return ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b]));
}

/**
 * Run the complete round robin. This call blocks until it is finished, so a web
 * page must run it in a Web Worker.
 * @param {object} [config] any subset of DEFAULT_CONFIG
 * @param {(progress:{done:number, total:number, pair:string}) => void} [onProgress]
 *   called after every game
 * @returns {object} results; see summarise()
 */
export function runExperiment(config, onProgress = () => {}) {
  const settings = checkConfig(config);
  const pairs = listPairs(settings.heuristics);
  const total = pairs.length * settings.gamesPerPair;
  const games = [];

  pairs.forEach(([a, b], pairIndex) => {
    for (let i = 0; i < settings.gamesPerPair; i++) {
      const openingIndex = Math.floor(i / 2); // games 0+1, 2+3, ... share an opening
      const openingSeed = mixSeed(settings.seed, pairIndex, openingIndex);
      const tieSeed = mixSeed(settings.seed, pairIndex, openingIndex, i % 2, 1);
      const [first, second] = i % 2 === 0 ? [a, b] : [b, a];
      const game = playGame(first, second, settings, openingSeed, tieSeed);
      games.push({ pair: `${a}-${b}`, game: i + 1, ...game });
      onProgress({ done: games.length, total, pair: `${a} vs ${b}` });
    }
  });
  return summarise(settings, games);
}

/* ------------------------------------------------------------------ */
/* Statistics                                                          */
/* ------------------------------------------------------------------ */

const sumOf = (list, valueOf) => list.reduce((sum, item) => sum + valueOf(item), 0);
const average = (total, count) => (count === 0 ? 0 : total / count);

/** Wins, losses and draws of one heuristic in a list of games it played. */
function countScore(games, id) {
  const wins = games.filter((g) => g.winner === id).length;
  const draws = games.filter((g) => g.winner === null).length;
  return { wins, losses: games.length - wins - draws, draws };
}

/**
 * Calculate all statistics from the list of games.
 * @returns {{config:object, pairs:object[], totals:object[], best:string,
 *   reasons:object, firstMover:object, games:object[]}}
 */
function summarise(config, games) {
  const pairs = listPairs(config.heuristics).map(([a, b]) => {
    const played = games.filter((g) => g.pair === `${a}-${b}`);
    return {
      a,
      b,
      games: played.length,
      ...countScore(played, a), // seen from heuristic a
      averageMoves: average(sumOf(played, (g) => g.moves), played.length),
    };
  });

  const totals = config.heuristics.map((id) => {
    const played = games.filter((g) => g.first === id || g.second === id);
    const score = countScore(played, id);
    const searched = sumOf(played, (g) => g.usage[id].moves);
    return {
      id,
      games: played.length,
      ...score,
      points: score.wins + score.draws / 2, // win = 1, draw = 0.5, loss = 0
      averageMoves: average(sumOf(played, (g) => g.moves), played.length),
      averageTimeMs: average(sumOf(played, (g) => g.usage[id].timeMs), searched),
      averageNodes: average(sumOf(played, (g) => g.usage[id].nodes), searched),
    };
  });

  // Best heuristic: most points, then most wins.
  const ranking = [...totals].sort((x, y) => y.points - x.points || y.wins - x.wins);

  const reasons = {};
  for (const { reason } of games) reasons[reason] = (reasons[reason] ?? 0) + 1;

  const firstWins = games.filter((g) => g.winner === g.first).length;
  const secondWins = games.filter((g) => g.winner === g.second).length;
  const firstMover = {
    wins: firstWins,
    losses: secondWins,
    draws: games.length - firstWins - secondWins,
  };

  return { config, pairs, totals, best: ranking[0].id, reasons, firstMover, games };
}

/**
 * Win-loss ratio as text. Without losses the division is impossible, so the
 * table says "no losses" instead of showing infinity.
 */
export function formatRatio(wins, losses) {
  if (losses > 0) return (wins / losses).toFixed(2);
  return wins > 0 ? 'no losses' : '-';
}

/* ------------------------------------------------------------------ */
/* Tables and files (shared by the terminal and the browser page)      */
/* ------------------------------------------------------------------ */

const percent = (part, whole) => `${average(100 * part, whole).toFixed(1)}%`;

/**
 * Turn the results into plain tables.
 * @param {object} results from runExperiment()
 * @returns {{id:string, title:string, columns:string[], rows:(string|number)[][]}[]}
 */
export function buildTables(results) {
  const { pairs, totals, reasons, firstMover, games } = results;
  return [
    {
      id: 'pairs',
      title: 'Matches (wins and losses are seen from heuristic A)',
      columns: ['A', 'B', 'Games', 'A wins', 'A losses', 'Draws', 'A win-loss ratio', 'Avg moves'],
      rows: pairs.map((p) => [
        p.a, p.b, p.games, p.wins, p.losses, p.draws,
        formatRatio(p.wins, p.losses), p.averageMoves.toFixed(1),
      ]),
    },
    {
      id: 'heuristics',
      title: 'Total per heuristic (win = 1 point, draw = 0.5)',
      columns: [
        'Heuristic', 'Name', 'Games', 'Wins', 'Losses', 'Draws', 'Win-loss ratio',
        'Win rate', 'Points', 'Avg moves', 'Avg ms per move', 'Avg nodes per move',
      ],
      rows: totals.map((t) => [
        t.id, HEURISTICS[t.id].name, t.games, t.wins, t.losses, t.draws,
        formatRatio(t.wins, t.losses), percent(t.wins, t.games), t.points,
        t.averageMoves.toFixed(1), t.averageTimeMs.toFixed(3), t.averageNodes.toFixed(0),
      ]),
    },
    {
      id: 'endings',
      title: 'How the games ended',
      columns: ['Reason', 'Games', 'Share'],
      rows: Object.entries(reasons)
        .sort((x, y) => y[1] - x[1])
        .map(([reason, count]) => [reason, count, percent(count, games.length)]),
    },
    {
      id: 'first-mover',
      title: 'Effect of moving first (all games)',
      columns: ['First mover wins', 'First mover losses', 'Draws'],
      rows: [[firstMover.wins, firstMover.losses, firstMover.draws]],
    },
  ];
}

/** Convert one table to CSV text. */
function toCsv(columns, rows) {
  const cell = (value) => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return `${[columns, ...rows].map((row) => row.map(cell).join(',')).join('\n')}\n`;
}

/**
 * Create the contents of all result files. The caller saves or downloads them.
 * @param {object} results from runExperiment()
 * @returns {{name:string, type:string, content:string}[]}
 */
export function buildFiles(results) {
  const tables = buildTables(results).filter((t) => t.id === 'pairs' || t.id === 'heuristics');
  const csvFiles = tables.map((t) => ({
    name: `${t.id}.csv`,
    type: 'text/csv',
    content: toCsv(t.columns, t.rows),
  }));
  const gameRows = results.games.map((g) => [
    g.pair, g.game, g.first, g.second, g.winner ?? 'draw', g.reason, g.moves, g.openingSeed,
  ]);
  return [
    ...csvFiles,
    {
      name: 'games.csv',
      type: 'text/csv',
      content: toCsv(
        ['Pair', 'Game', 'Moves first', 'Moves second', 'Winner', 'Reason', 'Moves', 'Opening seed'],
        gameRows,
      ),
    },
    { name: 'results.json', type: 'application/json', content: `${JSON.stringify(results, null, 2)}\n` },
  ];
}
