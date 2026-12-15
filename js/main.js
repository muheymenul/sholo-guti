/**
 * main.js - Start of the web page: the menu, starting, restarting and quitting
 * games, and navigation between the screens.
 */

import { DEFAULT_DEPTH } from './ai.js';
import { initExperiment } from './experiment-page.js';
import { Game } from './game.js';
import { HEURISTICS } from './heuristics.js';
import { BOTTOM, DRAW, TOP, createInitialState } from './rules.js';
import { addScore, initScores, showScores } from './scores.js';
import { BoardView, byId, showScreen } from './ui.js';

const MAX_DEPTH = 5;
const SIDE = { bottom: BOTTOM, top: TOP };

const view = new BoardView(byId('game-board'), (id) => game?.handlePoint(id));
let game = null; //  the running game, or null
let menu = null; //  menu settings of the current game, reused by Restart

/* ------------------------------------------------------------------ */
/* Menu                                                                */
/* ------------------------------------------------------------------ */

/** Fill the heuristic and depth lists, so they always match heuristics.js. */
function fillSelects() {
  for (const select of document.querySelectorAll('[data-fill="heuristics"]')) {
    for (const { id, name } of Object.values(HEURISTICS)) select.add(new Option(`${id}: ${name}`, id));
    select.value = select.dataset.default;
  }
  for (const select of document.querySelectorAll('[data-fill="depths"]')) {
    for (let depth = 1; depth <= MAX_DEPTH; depth++) select.add(new Option(depth, depth));
    select.value = DEFAULT_DEPTH;
  }
}

/** Show only the parts of the menu that belong to the chosen mode. */
function updateMenu() {
  const { mode } = readMenu();
  for (const part of document.querySelectorAll('[data-modes]')) {
    part.hidden = !part.dataset.modes.split(' ').includes(mode);
  }
}

/** @returns {object} all menu values by field name */
const readMenu = () => Object.fromEntries(new FormData(byId('menu-form')));

/** Turn the menu values into the two players (index = BOTTOM or TOP). */
function createPlayers(values) {
  const human = { type: 'human' };
  const ai = (prefix) => ({
    type: 'ai',
    heuristic: values[`${prefix}Heuristic`],
    depth: Number(values[`${prefix}Depth`]),
  });
  if (values.mode === 'hvh') return [null, human, human];
  if (values.mode === 'ava') return [null, ai('bottom'), ai('top')];
  return values.humanSide === 'bottom' ? [null, human, ai('ai')] : [null, ai('ai'), human];
}

/* ------------------------------------------------------------------ */
/* Game                                                                */
/* ------------------------------------------------------------------ */

/** Start a game with the settings in `menu`. Also used by Restart. */
function startGame() {
  game?.stop();
  // "Random" is drawn again for every game, also after Restart.
  const firstSide = menu.first === 'random' ? (Math.random() < 0.5 ? 'bottom' : 'top') : menu.first;
  const settings = { first: SIDE[firstSide], players: createPlayers(menu) };

  byId('result-actions').hidden = true;
  byId('quit').disabled = false;
  byId('speed-field').hidden = menu.mode === 'hvh';
  showScreen('game');
  game = new Game(settings, view, (outcome) => finishGame(outcome, firstSide));
  game.setSpeed(byId('speed').value);
  game.start();
}

/** A game ended normally: offer a new one, and log Human vs AI results. */
function finishGame({ result, moves, pieces }, firstSide) {
  byId('result-actions').hidden = false;
  byId('quit').disabled = true; // there is nothing left to quit; "Start menu" leaves
  if (menu.mode !== 'hva') return;

  const human = SIDE[menu.humanSide];
  const ai = human === BOTTOM ? TOP : BOTTOM;
  let outcome = 'draw';
  if (result.winner !== DRAW) outcome = result.winner === human ? 'win' : 'loss';
  addScore({
    heuristic: menu.aiHeuristic,
    depth: Number(menu.aiDepth),
    humanSide: menu.humanSide,
    first: firstSide === menu.humanSide ? 'human' : 'AI',
    result: outcome,
    reason: result.reason,
    moves,
    humanPieces: pieces[human],
    aiPieces: pieces[ai],
  });
}

/** Stop the current game and show another screen. */
function leaveGame(screen) {
  game?.stop();
  game = null;
  showScreen(screen);
}

/** Ask before quitting. The game is paused while the dialog is open. */
function openQuitDialog() {
  const dialog = byId('quit-dialog');
  dialog.returnValue = ''; // the Escape key closes the dialog without a value = Cancel
  game.pause();
  dialog.showModal();
}

/* ------------------------------------------------------------------ */
/* Start of the page                                                   */
/* ------------------------------------------------------------------ */

function init() {
  fillSelects();
  updateMenu();
  initScores();
  initExperiment();
  new BoardView(byId('menu-board')).setPosition(createInitialState().board);

  byId('menu-form').addEventListener('change', updateMenu);
  byId('menu-form').addEventListener('submit', (event) => {
    event.preventDefault();
    menu = readMenu();
    startGame();
  });
  for (const button of document.querySelectorAll('[data-open]')) {
    button.addEventListener('click', () => {
      if (button.dataset.open === 'scores') showScores();
      showScreen(button.dataset.open);
    });
  }

  byId('restart').addEventListener('click', startGame);
  byId('play-again').addEventListener('click', startGame);
  byId('result-menu').addEventListener('click', () => leaveGame('menu'));
  byId('end-turn').addEventListener('click', () => game.finishHumanMove());
  byId('speed').addEventListener('change', (event) => game.setSpeed(event.target.value));
  byId('show-labels').addEventListener('change', (event) => view.showNames(event.target.checked));
  byId('quit').addEventListener('click', openQuitDialog);
  byId('quit-dialog').addEventListener('close', (event) => {
    if (event.target.returnValue === 'quit') leaveGame('closed');
    else game.resume();
  });

  byId('load-warning').remove();
  showScreen('menu');
}

init();