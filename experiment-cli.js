/**
 * experiment-cli.js - Run the heuristic experiment in the terminal.
 *
 *   node experiment-cli.js                          full experiment (600 games)
 *   node experiment-cli.js --games 10               quick test
 *   node experiment-cli.js --heuristics H1,H4       only some heuristics
 *   node experiment-cli.js --help                   all options
 *
 * Prints the tables and saves pairs.csv, heuristics.csv, games.csv and
 * results.json in the results folder.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_CONFIG, buildFiles, buildTables, checkConfig, runExperiment } from './js/experiment.js';

const HELP = `
Usage: node experiment-cli.js [options]

  --games <n>         games per pair, even number   (default ${DEFAULT_CONFIG.gamesPerPair})
  --depth <n>         search depth                  (default ${DEFAULT_CONFIG.depth})
  --opening <n>       random moves at the start     (default ${DEFAULT_CONFIG.openingMoves})
  --seed <n>          random seed                   (default ${DEFAULT_CONFIG.seed})
  --max-moves <n>     draw after this many moves    (default ${DEFAULT_CONFIG.maxMoves})
  --heuristics <ids>  comma-separated list          (default ${DEFAULT_CONFIG.heuristics.join(',')})
  --out <folder>      folder for the result files   (default results)
  --help              show this text
`;

/** Read the command line. @returns {{config:object, out:string} | null} null for --help */
function readOptions() {
  const text = { type: 'string' };
  const { values } = parseArgs({
    options: {
      games: text,
      depth: text,
      opening: text,
      seed: text,
      'max-moves': text,
      heuristics: text,
      out: { type: 'string', default: 'results' },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return null;

  const config = {};
  const setNumber = (option, name) => {
    if (values[option] !== undefined) config[name] = Number(values[option]);
  };
  setNumber('games', 'gamesPerPair');
  setNumber('depth', 'depth');
  setNumber('opening', 'openingMoves');
  setNumber('seed', 'seed');
  setNumber('max-moves', 'maxMoves');
  if (values.heuristics) {
    config.heuristics = values.heuristics.split(',').map((id) => id.trim().toUpperCase());
  }
  return { config: checkConfig(config), out: values.out };
}

/** Print a table with aligned columns: numbers to the right, text to the left. */
function printTable({ title, columns, rows }) {
  const cells = [columns, ...rows].map((row) => row.map(String));
  const widths = columns.map((_, i) => Math.max(...cells.map((row) => row[i].length)));
  const isNumeric = columns.map((_, i) => rows.every((row) => /^(-?[\d.]+%?|-|no losses)$/.test(String(row[i]))));
  const line = (row) =>
    row.map((text, i) => (isNumeric[i] ? text.padStart(widths[i]) : text.padEnd(widths[i]))).join('  ');

  console.log(`\n${title}`);
  console.log(line(cells[0]));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of cells.slice(1)) console.log(line(row));
}

/** Show progress on one line that is updated in place (only in a real terminal). */
function showProgress({ done, total, pair }) {
  if (!process.stdout.isTTY) return;
  process.stdout.write(`\r${pair}: game ${done} of ${total} (${Math.floor((100 * done) / total)}%)   `);
  if (done === total) process.stdout.write('\n');
}

/** Run the experiment, print the tables and save the files. */
function main() {
  const options = readOptions();
  if (options === null) {
    console.log(HELP);
    return;
  }
  const { config, out } = options;
  console.log(
    `Sholo Goti experiment: ${config.heuristics.join(', ')} | ${config.gamesPerPair} games per pair | ` +
      `depth ${config.depth} | ${config.openingMoves} random opening moves | seed ${config.seed}`,
  );

  const start = performance.now();
  const results = runExperiment(config, showProgress);
  const seconds = ((performance.now() - start) / 1000).toFixed(0);

  buildTables(results).forEach(printTable);
  console.log(`\nBest heuristic: ${results.best}`);

  mkdirSync(out, { recursive: true });
  for (const { name, content } of buildFiles(results)) writeFileSync(join(out, name), content);
  console.log(`Finished in ${seconds} seconds. Files saved in "${out}".`);
}

try {
  main();
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
