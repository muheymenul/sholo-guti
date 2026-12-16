/**
 * experiment-test.js - Stage 3 tests for experiment.js.
 *
 * Run:  node test/experiment-test.js
 */

import assert from 'node:assert/strict';
import { buildFiles, buildTables, checkConfig, createRandom, formatRatio, runExperiment } from '../js/experiment.js';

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

console.log('\nExperiment');

// A small experiment: 3 pairs x 6 games.
const config = { heuristics: ['H1', 'H2', 'H4'], gamesPerPair: 6, seed: 7 };
const progress = [];
const results = runExperiment(config, (p) => progress.push(p));

/** Results without the measured times, which differ in every run. */
const withoutTimes = ({ games }) => games.map(({ usage, ...game }) => game);

test('the round robin plays every pair and reports progress', () => {
  assert.deepEqual(results.pairs.map((p) => `${p.a}-${p.b}`), ['H1-H2', 'H1-H4', 'H2-H4']);
  assert.equal(results.games.length, 18);
  assert.equal(progress.length, 18);
  assert.deepEqual(progress.at(-1), { done: 18, total: 18, pair: 'H2 vs H4' });
});
test('each side moves first in half of the games', () => {
  for (const { a, b } of results.pairs) {
    const games = results.games.filter((g) => g.pair === `${a}-${b}`);
    assert.equal(games.filter((g) => g.first === a).length, 3);
    assert.equal(games.filter((g) => g.first === b).length, 3);
  }
});
test('two games share an opening, and the next two use another one', () => {
  for (let i = 0; i < results.games.length; i += 2) {
    assert.equal(results.games[i].openingSeed, results.games[i + 1].openingSeed);
  }
  assert.equal(new Set(results.games.map((g) => g.openingSeed)).size, 9);
});
test('the same seed gives the same games, another seed gives others', () => {
  assert.deepEqual(withoutTimes(runExperiment(config)), withoutTimes(results));
  assert.notDeepEqual(withoutTimes(runExperiment({ ...config, seed: 8 })), withoutTimes(results));
});
test('wins, losses and draws add up', () => {
  for (const row of [...results.pairs, ...results.totals]) {
    assert.equal(row.wins + row.losses + row.draws, row.games);
  }
  const sum = (key) => results.totals.reduce((total, row) => total + row[key], 0);
  assert.equal(sum('wins'), sum('losses'));
  assert.equal(sum('points'), results.games.length); // one point is shared per game
});
test('win-loss ratio handles zero losses', () => {
  assert.equal(formatRatio(30, 20), '1.50');
  assert.equal(formatRatio(5, 0), 'no losses');
  assert.equal(formatRatio(0, 0), '-');
});
test('tables and files are complete', () => {
  for (const { columns, rows } of buildTables(results)) {
    for (const row of rows) assert.equal(row.length, columns.length);
  }
  const files = Object.fromEntries(buildFiles(results).map((f) => [f.name, f.content]));
  assert.deepEqual(Object.keys(files), ['pairs.csv', 'heuristics.csv', 'games.csv', 'results.json']);
  assert.equal(files['games.csv'].trim().split('\n').length, 19);
  assert.equal(JSON.parse(files['results.json']).best, results.best);
});
test('wrong settings are rejected', () => {
  assert.throws(() => checkConfig({ gamesPerPair: 5 }), /even/);
  assert.throws(() => checkConfig({ depth: 0 }), /depth/);
  assert.throws(() => checkConfig({ heuristics: ['H1', 'H9'] }), /Unknown heuristic/);
  assert.throws(() => checkConfig({ heuristics: ['H1'] }), /two different/);
});
test('random numbers are in [0, 1) and evenly spread', () => {
  const random = createRandom(1);
  let sum = 0;
  for (let i = 0; i < 10000; i++) {
    const value = random();
    assert.ok(value >= 0 && value < 1);
    sum += value;
  }
  assert.ok(Math.abs(sum / 10000 - 0.5) < 0.02);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed > 0 ? 1 : 0;
