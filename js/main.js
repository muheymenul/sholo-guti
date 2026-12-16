/**
 * main.js - Start of the web page: the menu, starting, restarting and quitting
 * games, and navigation between the screens.
 */

import { createAiPicker, fillAiHelp } from './ai-info.js';
import { DEFAULT_DEPTH } from './ai.js';
import { initExperiment } from './experiment-page.js';
import { Game } from './game.js';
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

/** Create the choices that depend on the list of heuristics and depths. */
function fillChoices() {
  document.querySelectorAll('[data-ai-picker]').forEach(createAiPicker);
  fillAiHelp(byId('ai-help-styles'));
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

  byId('play-again').hidden = true;
  byId('quit').disabled = false;
  byId('speed-field').hidden = menu.mode === 'hvh';
  showScreen('game');
  game = new Game(settings, view, (outcome) => finishGame(outcome, firstSide));
  game.setSpeed(byId('speed').value);
  game.start();
}

/** A game ended normally: offer a new one, and save Human vs AI results. */
function finishGame({ result, moves, pieces }, firstSide) {
  byId('play-again').hidden = false;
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
  if (!byId('play-again').hidden) { // the game is already over: nothing to lose
    leaveGame('menu');
    return;
  }
  const dialog = byId('quit-dialog');
  dialog.returnValue = ''; // the Escape key closes the dialog without a value = Cancel
  game.pause();
  dialog.showModal();
}

/* ------------------------------------------------------------------ */
/* Start of the page                                                   */
/* ------------------------------------------------------------------ */

function init() {
  fillChoices();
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

  for (const button of document.querySelectorAll('[data-dialog]')) {
    button.addEventListener('click', () => {
      game?.pause(); // a running game waits while the player reads
      byId(button.dataset.dialog).showModal();
    });
  }
  for (const id of ['rules-dialog', 'ai-dialog']) {
    byId(id).addEventListener('close', () => game?.resume());
  }

  byId('restart').addEventListener('click', startGame);
  byId('play-again').addEventListener('click', startGame);
  byId('end-turn').addEventListener('click', () => game.finishHumanMove());
  byId('speed').addEventListener('change', (event) => game.setSpeed(event.target.value));
  byId('show-labels').addEventListener('change', (event) => view.showNames(event.target.checked));
  byId('quit').addEventListener('click', openQuitDialog);
  byId('quit-dialog').addEventListener('close', (event) => {
    if (event.target.returnValue === 'quit') leaveGame('closed');
    else game.resume();
  });

  byId('result-dialog').addEventListener('close', (event) => {
    if (event.target.returnValue === 'again') startGame();
    if (event.target.returnValue === 'menu') leaveGame('menu');
  });

  // On a phone the options and the move log open on top of the board.
  byId('open-panel').addEventListener('click', () => byId('panel').classList.add('open'));
  byId('close-panel').addEventListener('click', () => byId('panel').classList.remove('open'));

  byId('load-warning').remove();
  showScreen('menu');
}

init();
