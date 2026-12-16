/**
 * game.js - Controls one running game: whose turn it is, human input, AI turns,
 * pausing and the end of the game. It connects rules.js and ai.js with ui.js.
 */

import { AI_INFO } from './ai-info.js';
import { chooseMove } from './ai.js';
import { NEIGHBOURS } from './board.js';
import {
  BOTTOM, DRAW, EMPTY, REASON, TOP, applyMove, buildMoveFromPath, createInitialState, generateMoves,
  getNextJumps, getResult, isStepCountingActive, opponentOf,
} from './rules.js';
import { addToMoveLog, byId, clearMoveLog, showResult, showStatus, showTeams } from './ui.js';

/** Speed settings in milliseconds: pause before an AI move, and time per hop. */
const SPEEDS = {
  slow: { think: 1100, hop: 450 },
  normal: { think: 450, hop: 250 },
  fast: { think: 20, hop: 40 },
};

/** Time guard per AI move, so that a deep search cannot freeze the page. */
const AI_TIME_LIMIT_MS = 2000;

/** Pause between the last move and the result popup, so the move can be seen. */
const RESULT_DELAY_MS = 800;

const COLOUR = { [BOTTOM]: 'White', [TOP]: 'Black' };

export class Game {
  /**
   * @param {object} settings
   * @param {number} settings.first BOTTOM or TOP: who moves first
   * @param {object[]} settings.players indexed by player (index 0 unused):
   *   { type: 'human' } or { type: 'ai', heuristic: 'H4', depth: 3 }
   * @param {import('./ui.js').BoardView} view
   * @param {(outcome:object) => void} onFinish called when the game is over with
   *   { result, moves, pieces, kind, celebrate, title, reason }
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

  isHuman(player) {
    return this.settings.players[player].type === 'human';
  }

  /** Player name for messages: "You", "AI", "White" or "White AI". */
  nameOf(player) {
    const colour = COLOUR[player];
    const sameKind = this.isHuman(BOTTOM) === this.isHuman(TOP);
    if (this.isHuman(player)) return sameKind ? colour : 'You';
    return sameKind ? `${colour} AI` : 'AI';
  }

  /** Small text below the name: the colour, or the settings of an AI. */
  detailOf(player) {
    const { heuristic, depth } = this.settings.players[player];
    if (heuristic) return `${heuristic} ${AI_INFO[heuristic].nickname}, depth ${depth}`;
    return this.nameOf(player) === 'You' ? COLOUR[player] : 'Human';
  }

  /** "Your turn" or "White's turn". */
  turnText() {
    const name = this.nameOf(this.state.turn);
    return name === 'You' ? 'Your turn' : `${name}'s turn`;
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
    // from, jumped point, landing, ... so the trail follows the lines of the board
    this.view.setTrail(move.path.flatMap((id, i) => (i in move.captured ? [id, move.captured[i]] : [id])));
    addToMoveLog(player, move);
    this.nextTurn();
  }

  /** Show the team rows; a chain in progress already counts its captures. */
  updateTeams(turn, capturedInChain = 0) {
    const { counts, steps } = this.state;
    const pieces = counts.slice();
    if (capturedInChain > 0) pieces[opponentOf(turn)] -= capturedInChain;

    const players = [BOTTOM, TOP];
    showTeams({
      names: [null, ...players.map((p) => this.nameOf(p))],
      details: [null, ...players.map((p) => this.detailOf(p))],
      pieces,
      steps,
      showSteps: counts[BOTTOM] === 1 || counts[TOP] === 1,
      turn,
    });
  }

  /** Hint for the 16-step endgame, or an empty text before the endgame. */
  endgameHint() {
    const { counts } = this.state;
    if (counts[BOTTOM] !== 1 && counts[TOP] !== 1) return '';
    return isStepCountingActive(this.state)
      ? 'Last piece: first team to 16 steps wins.'
      : 'Last piece: steps are paused, a capture is possible.';
  }

  /** Show the result, first in the status line and then in the popup. */
  async finish(result) {
    const { winner } = result;
    const humanPlays = this.isHuman(BOTTOM) || this.isHuman(TOP);
    const humanWon = winner !== DRAW && this.isHuman(winner);

    let kind = 'win';
    let title = `${this.nameOf(winner)} won!`;
    if (winner === DRAW) {
      kind = 'draw';
      title = "It's a draw";
    } else if (humanWon) {
      title = `Congratulations! ${title}`;
    } else if (humanPlays) {
      kind = 'loss';
      title = 'The AI won. Try again!';
    }
    const reason = this.explain(result);

    this.view.setMarks();
    showStatus(title, reason);
    const outcome = {
      result, kind, title, reason, celebrate: humanWon,
      moves: this.state.moveCount, pieces: this.state.counts.slice(),
    };
    this.onFinish(outcome);
    if (await this.wait(RESULT_DELAY_MS)) showResult(outcome);
  }

  /** Why the game ended, in a sentence for the player. */
  explain({ winner, reason }) {
    if (winner === DRAW) return `Nobody won in ${this.state.maxMoves} moves, which is the limit.`;
    const name = this.nameOf(winner).replace(/^AI$/, 'The AI');
    const loser = COLOUR[opponentOf(winner)];
    return {
      [REASON.ALL_CAPTURED]: `${name} captured all 16 ${loser.toLowerCase()} pieces.`,
      [REASON.NO_MOVES]:
        `${loser} is stuck: no ${loser.toLowerCase()} piece can move, and there is no empty point to jump to. A team that cannot move loses.`,
      [REASON.STEPS]: `${name} completed 16 steps first in the last-piece endgame.`,
    }[reason];
  }

  /* ---------------------------- AI turn ---------------------------- */

  async playAiTurn() {
    const { turn } = this.state;
    const { heuristic, depth } = this.settings.players[turn];
    this.view.setMarks();
    showStatus(`${this.nameOf(turn)} is thinking…`, this.endgameHint());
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
    showStatus(this.turnText(), this.endgameHint() || 'Tap a piece with a yellow ring.');
  }

  /** A point of the board was clicked. */
  handlePoint(id) {
    if (!this.waitingForHuman) return;
    const jump = this.path.length > 0 && getNextJumps(this.state, this.path).find((j) => j.to === id);
    if (jump) {
      this.jump(jump);
    } else if (this.path.length > 1) {
      showStatus('Jump again?', 'Only this piece can continue. Tap a ringed dot or end your turn.');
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
      this.turnText(),
      jumps.length > 0 ? 'Tap the ringed dot to capture the crossed piece.' : 'Tap a yellow dot to move there.',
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
    showStatus('Jump again?', 'Tap a ringed dot to capture more, or end your turn.');
  }

  /** Turn the chosen points into a move. Also called by the "End turn" button. */
  finishHumanMove() {
    if (!this.waitingForHuman || this.path.length < 2) return;
    this.waitingForHuman = false;
    byId('end-turn').hidden = true;
    this.commit(buildMoveFromPath(this.state, this.path));
  }
}
