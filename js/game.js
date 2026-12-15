/**
 * game.js - Controls one running game: whose turn it is, human input, AI turns,
 * pausing and the end of the game. It connects rules.js and ai.js with ui.js.
 */

import { NEIGHBOURS } from './board.js';
import { chooseMove } from './ai.js';
import {
  BOTTOM, DRAW, EMPTY, TOP, applyMove, buildMoveFromPath, createInitialState, generateMoves,
  getNextJumps, getResult, isStepCountingActive, opponentOf,
} from './rules.js';
import { addToMoveLog, byId, clearMoveLog, showStatus, showTeams } from './ui.js';

/** Speed settings in milliseconds: pause before an AI move, and time per hop. */
const SPEEDS = {
  slow: { think: 1100, hop: 450 },
  normal: { think: 450, hop: 250 },
  fast: { think: 20, hop: 40 },
};

/** Time guard per AI move, so that a deep search cannot freeze the page. */
const AI_TIME_LIMIT_MS = 2000;

const SIDE_NAME = { [BOTTOM]: 'Bottom', [TOP]: 'Top' };

export class Game {
  /**
   * @param {object} settings
   * @param {number} settings.first BOTTOM or TOP: who moves first
   * @param {object[]} settings.players indexed by player (index 0 unused):
   *   { type: 'human' } or { type: 'ai', heuristic: 'H4', depth: 3 }
   * @param {import('./ui.js').BoardView} view
   * @param {(outcome:{result:object, moves:number, pieces:number[]}) => void} onFinish
   */
  constructor(settings, view, onFinish) {
    this.settings = settings;
    this.view = view;
    this.onFinish = onFinish;
    this.state = createInitialState(settings.first);
    this.path = []; //             points of the human move in progress
    this.waitingForHuman = false;
    this.stopped = false; //       true after Restart or Quit
    this.resumed = Promise.resolve(); // unfinished while the game is paused
    this.resume = () => {};
    this.setSpeed('normal');
  }

  /* ---------------------------- control ---------------------------- */

  /** Show the start position and begin. */
  start() {
    clearMoveLog();
    this.view.setPosition(this.state.board);
    this.nextTurn();
  }

  /** Stop for good: timers that are still running have no effect afterwards. */
  stop() {
    this.stopped = true;
    this.waitingForHuman = false;
    byId('end-turn').hidden = true;
  }

  /** Freeze the game (the quit dialog is open). Call resume() to continue. */
  pause() {
    this.resumed = new Promise((resolve) => {
      this.resume = resolve;
    });
  }

  /** @param {'slow'|'normal'|'fast'} name */
  setSpeed(name) {
    this.speed = SPEEDS[name];
    this.view.setHopTime(this.speed.hop);
  }

  /**
   * Wait, and then keep waiting while the game is paused.
   * @returns {Promise<boolean>} false if the game was stopped in the meantime
   */
  async wait(ms) {
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
    await this.resumed;
    return !this.stopped;
  }

  /* ----------------------------- turns ----------------------------- */

  /** Player name for messages, e.g. "You (Bottom)" or "H4 AI (Top)". */
  nameOf(player) {
    const { players } = this.settings;
    const side = SIDE_NAME[player];
    if (players[player].type === 'ai') return `${players[player].heuristic} AI (${side})`;
    return players[opponentOf(player)].type === 'ai' ? `You (${side})` : side;
  }

  /** Check for the end of the game, or let the next player move. */
  nextTurn() {
    const result = getResult(this.state);
    this.updateTeams(result ? 0 : this.state.turn);
    if (result) this.finish(result);
    else if (this.settings.players[this.state.turn].type === 'ai') this.playAiTurn();
    else this.startHumanTurn();
  }

  /** Play a finished move on the real state and pass the turn. */
  commit(move) {
    const player = this.state.turn;
    applyMove(this.state, move);
    this.view.setTrail(move.path);
    addToMoveLog(player, move);
    this.nextTurn();
  }

  /** Show the team rows; a chain in progress already counts its captures. */
  updateTeams(turn, capturedInChain = 0) {
    const { counts, steps } = this.state;
    const pieces = counts.slice();
    if (capturedInChain > 0) pieces[opponentOf(turn)] -= capturedInChain;

    let note = ''; // nothing to explain before the endgame
    if (turn !== 0 && (counts[BOTTOM] === 1 || counts[TOP] === 1)) {
      note = isStepCountingActive(this.state)
        ? 'Endgame: each move now counts as a step. The first team to 16 wins.'
        : 'Endgame: the step count is paused because a capture is possible.';
    }
    const names = [null, this.nameOf(BOTTOM), this.nameOf(TOP)];
    showTeams({ names, pieces, steps, turn, note });
  }

  finish(result) {
    this.view.setMarks();
    const title = result.winner === DRAW ? 'Draw' : `${this.nameOf(result.winner)} won`;
    showStatus(title, this.explain(result));
    this.onFinish({ result, moves: this.state.moveCount, pieces: this.state.counts.slice() });
  }

  /** Reason for the end of the game as a sentence. */
  explain({ winner, reason }) {
    const moves = `after ${this.state.moveCount} moves`;
    if (winner === DRAW) return `Nobody won ${moves}, which is the limit.`;
    const loser = SIDE_NAME[opponentOf(winner)];
    return {
      'all pieces captured': `All ${loser} pieces were captured ${moves}.`,
      'no legal moves': `${loser} has no legal move ${moves}.`,
      '16 endgame steps completed': `${SIDE_NAME[winner]} completed 16 endgame steps first, ${moves}.`,
    }[reason];
  }

  /* ---------------------------- AI turn ---------------------------- */

  async playAiTurn() {
    const { turn } = this.state;
    const { heuristic, depth } = this.settings.players[turn];
    this.view.setMarks();
    showStatus(`${this.nameOf(turn)} to move`, 'Thinking…');
    if (!(await this.wait(this.speed.think))) return;

    const { move } = chooseMove(this.state, {
      heuristic,
      depth,
      timeLimitMs: AI_TIME_LIMIT_MS,
      random: Math.random, // equally good moves are chosen at random, for variety
    });

    for (let i = 1; i < move.path.length; i++) {
      this.view.movePiece(move.path[i - 1], move.path[i], move.captured[i - 1]);
      if (!(await this.wait(this.speed.hop))) return;
    }
    this.commit(move);
  }

  /* --------------------------- human turn -------------------------- */

  startHumanTurn() {
    this.movable = [...new Set(generateMoves(this.state).map((move) => move.from))];
    this.waitingForHuman = true;
    this.path = [];
    this.view.setMarks({ movable: this.movable });
    showStatus(`${this.nameOf(this.state.turn)} to move`, 'Choose a piece with a yellow ring.');
  }

  /** A point of the board was clicked. */
  handlePoint(id) {
    if (!this.waitingForHuman) return;
    const jump = this.path.length > 0 && getNextJumps(this.state, this.path).find((j) => j.to === id);
    if (jump) {
      this.jump(jump);
    } else if (this.path.length > 1) {
      showStatus('Chain capture', 'Only the piece that jumped can continue. Choose a marked point or end your turn.');
    } else if (this.path.length === 1 && this.stepsFrom(this.path[0]).includes(id)) {
      this.view.movePiece(this.path[0], id);
      this.path.push(id);
      this.finishHumanMove();
    } else if (this.movable.includes(id) && id !== this.path[0]) {
      this.select(id);
    } else {
      this.startHumanTurn(); // clicked elsewhere, or on the selected piece: deselect
    }
  }

  /** Empty points next to a piece. */
  stepsFrom(id) {
    return NEIGHBOURS[id].filter((n) => this.state.board[n] === EMPTY);
  }

  /** Select a piece and show where it can go. */
  select(id) {
    this.path = [id];
    const jumps = getNextJumps(this.state, this.path);
    this.view.setMarks({ movable: this.movable, selected: id, steps: this.stepsFrom(id), jumps });
    showStatus(
      `${this.nameOf(this.state.turn)} to move`,
      jumps.length > 0 ? 'Dot: move. Dot in a ring: capture the crossed piece.' : 'Choose a yellow dot.',
    );
  }

  /** Make one jump. The turn ends by itself when no further jump is possible. */
  jump({ over, to }) {
    this.view.movePiece(this.path.at(-1), to, over);
    this.path.push(to);
    const jumps = getNextJumps(this.state, this.path);
    if (jumps.length === 0) {
      this.finishHumanMove();
      return;
    }
    this.updateTeams(this.state.turn, this.path.length - 1);
    this.view.setMarks({ selected: to, jumps });
    byId('end-turn').hidden = false;
    showStatus('Chain capture', 'Jump again with the same piece, or end your turn here.');
  }

  /** Turn the chosen points into a move. Also called by the "End turn" button. */
  finishHumanMove() {
    if (!this.waitingForHuman || this.path.length < 2) return;
    this.waitingForHuman = false;
    byId('end-turn').hidden = true;
    this.commit(buildMoveFromPath(this.state, this.path));
  }
}