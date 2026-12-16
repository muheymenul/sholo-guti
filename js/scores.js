/**
 * scores.js - Log of finished Human vs AI games, saved in localStorage, and the
 * "Score log" page with its summary table and CSV export.
 */

import { HEURISTICS } from './heuristics.js';
import { formatRatio } from './experiment.js';
import { byId, createTable, downloadFile } from './ui.js';

const STORAGE_KEY = 'sholo-goti-scores';

const COLUMNS = [
  'Date', 'Heuristic', 'Depth', 'Human team', 'Moved first', 'Result for human',
  'Reason', 'Moves', 'Human pieces left', 'AI pieces left',
];

/** All saved games, oldest first. Each game is one row with the COLUMNS above. */
let rows = load();

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? [];
  } catch {
    return []; // storage is blocked or damaged: start with an empty log
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {
    byId('scores-warning').hidden = false; // the log now only lives in memory
  }
}

/**
 * Add a finished game.
 * @param {{heuristic:string, depth:number, humanSide:string, first:string,
 *   result:'win'|'loss'|'draw', reason:string, moves:number, humanPieces:number,
 *   aiPieces:number}} game
 */
export function addScore(game) {
  const date = new Date().toLocaleString('sv-SE').slice(0, 16); // 2026-12-31 18:30, local time
  rows.push([
    date, game.heuristic, game.depth, game.humanSide, game.first, game.result,
    game.reason, game.moves, game.humanPieces, game.aiPieces,
  ]);
  save();
}

/** Human score against each heuristic. */
function summarise() {
  return Object.values(HEURISTICS).map(({ id, name }) => {
    const results = rows.filter((row) => row[1] === id).map((row) => row[5]);
    const count = (result) => results.filter((r) => r === result).length;
    const [wins, losses, draws] = [count('win'), count('loss'), count('draw')];
    return [id, name, results.length, wins, losses, draws, formatRatio(wins, losses)];
  });
}

/** Draw both tables. */
export function showScores() {
  byId('scores-summary').replaceChildren(
    createTable({
      title: 'Human against each heuristic',
      columns: ['Heuristic', 'Name', 'Games', 'Human wins', 'Human losses', 'Draws', 'Win-loss ratio'],
      rows: summarise(),
    }),
  );
  const games = byId('scores-games');
  if (rows.length === 0) games.textContent = 'No games yet. Finish a Human vs AI game and it appears here.';
  else games.replaceChildren(createTable({ title: 'All games, newest first', columns: COLUMNS, rows: rows.toReversed() }));
  byId('scores-export').disabled = rows.length === 0;
  byId('scores-clear').disabled = rows.length === 0;
}

/** Connect the buttons of the page. */
export function initScores() {
  byId('scores-export').addEventListener('click', () => {
    // No value contains a comma or a quote, so the CSV needs no escaping.
    const content = `${[COLUMNS, ...rows].map((row) => row.join(',')).join('\n')}\n`;
    downloadFile({ name: 'human-vs-heuristics.csv', type: 'text/csv', content });
  });
  byId('scores-clear').addEventListener('click', () => {
    if (!window.confirm(`Delete all ${rows.length} saved games? This cannot be undone.`)) return;
    rows = [];
    save();
    showScores();
  });
}
