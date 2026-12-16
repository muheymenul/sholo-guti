/**
 * experiment-worker.js - Runs the experiment in a Web Worker (browser only), so
 * the page stays responsive during hundreds of games.
 *
 * Create it with: new Worker('js/experiment-worker.js', { type: 'module' })
 *
 * Message to the worker:    the experiment settings (see DEFAULT_CONFIG)
 * Messages from the worker: { type: 'progress', done, total, pair }
 *                           { type: 'done', results }
 *                           { type: 'error', message }
 * To cancel a running experiment, the page calls worker.terminate().
 */

import { runExperiment } from './experiment.js';

self.onmessage = ({ data: config }) => {
  try {
    const results = runExperiment(config, (progress) => {
      self.postMessage({ type: 'progress', ...progress });
    });
    self.postMessage({ type: 'done', results });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  }
};
