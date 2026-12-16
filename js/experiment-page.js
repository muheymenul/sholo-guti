/**
 * experiment-page.js - The "Experiment" page: reads the settings, runs the batch
 * in a Web Worker, and shows progress, result tables and download buttons.
 */

import { DEFAULT_CONFIG, buildFiles, buildTables, checkConfig } from './experiment.js';
import { HEURISTICS } from './heuristics.js';
import { byId, createTable, downloadFile } from './ui.js';

let worker = null; //  the running worker, or null
let startTime = 0; //  for the estimate of the remaining time

/** Fill the form with the default settings and connect the buttons. */
export function initExperiment() {
  const form = byId('experiment-form');
  for (const { id, name } of Object.values(HEURISTICS)) {
    const label = Object.assign(document.createElement('label'), { className: 'check' });
    const input = Object.assign(document.createElement('input'), {
      type: 'checkbox', name: 'heuristics', value: id, checked: true,
    });
    label.append(input, `${id}: ${name}`);
    byId('experiment-heuristics').append(label);
  }
  for (const name of ['gamesPerPair', 'depth', 'openingMoves', 'seed']) {
    form.elements[name].value = DEFAULT_CONFIG[name];
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(readConfig(form));
  });
  byId('experiment-cancel').addEventListener('click', () => {
    finish('Experiment cancelled.');
  });
}

/** Read the settings from the form. */
function readConfig(form) {
  const data = new FormData(form);
  return {
    heuristics: data.getAll('heuristics'),
    gamesPerPair: Number(data.get('gamesPerPair')),
    depth: Number(data.get('depth')),
    openingMoves: Number(data.get('openingMoves')),
    seed: Number(data.get('seed')),
  };
}

/** Start the worker. */
function run(config) {
  byId('experiment-progress').hidden = false;
  byId('experiment-results').hidden = true;
  byId('experiment-bar').value = 0;
  try {
    checkConfig(config);
  } catch (error) {
    finish(`Check the settings: ${error.message}.`);
    return;
  }

  byId('experiment-run').disabled = true;
  byId('experiment-cancel').hidden = false;
  byId('experiment-status').textContent = 'Starting…';
  startTime = performance.now();

  worker = new Worker(new URL('./experiment-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.type === 'progress') showProgress(data);
    else if (data.type === 'done') {
      const seconds = Math.round((performance.now() - startTime) / 1000);
      finish(`${data.results.games.length} games finished in ${seconds} seconds.`);
      showResults(data.results);
    } else finish(`The experiment stopped: ${data.message}.`);
  };
  worker.onerror = () => finish('The experiment could not start. Reload the page and try again.');
  worker.postMessage(config);
}

/** End the worker (if it runs) and make the form usable again. */
function finish(message) {
  worker?.terminate();
  worker = null;
  byId('experiment-run').disabled = false;
  byId('experiment-cancel').hidden = true;
  byId('experiment-status').textContent = message;
}

function showProgress({ done, total, pair }) {
  const bar = byId('experiment-bar');
  bar.max = total;
  bar.value = done;
  const secondsLeft = ((performance.now() - startTime) / done) * (total - done) / 1000;
  byId('experiment-status').textContent =
    `${pair}: game ${done} of ${total}, about ${Math.ceil(secondsLeft)} seconds left`;
}

/** Show the tables and one download button per file. */
function showResults(results) {
  byId('experiment-results').hidden = false;
  byId('experiment-best').textContent =
    `Best heuristic: ${results.best} (${HEURISTICS[results.best].name})`;
  byId('experiment-tables').replaceChildren(...buildTables(results).map(createTable));
  byId('experiment-downloads').replaceChildren(
    ...buildFiles(results).map((file) => {
      const button = Object.assign(document.createElement('button'), {
        type: 'button', className: 'button', textContent: file.name,
      });
      button.addEventListener('click', () => downloadFile(file));
      return button;
    }),
  );
}
