/**
 * ui.js - Everything that draws on the page: the SVG board, the game panel,
 * tables, downloads, the result popup and switching between screens.
 *
 * This module contains no game logic. It is told what to show, and it reports
 * clicks on the board through a callback.
 */

import { LINES, POINTS } from './board.js';
import { BOTTOM, EMPTY, TOP, formatMove } from './rules.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SCALE_X = 100; // SVG units per board column
const SCALE_Y = 84; //  SVG units per row; a little less, so the board fits on a phone
const PIECE_RADIUS = 27;

/** CSS class of each player. */
const TEAM_CLASS = { [BOTTOM]: 'bottom', [TOP]: 'top' };

/** Shorthand for document.getElementById. */
export const byId = (id) => document.getElementById(id);

/**
 * Show one screen and hide the others.
 * @param {string} name menu, game, closed, scores or experiment
 */
export function showScreen(name) {
  for (const screen of document.querySelectorAll('.screen')) {
    screen.hidden = screen.id !== `screen-${name}`;
  }
  window.scrollTo(0, 0);
}

/** Create a drawing from the icons at the top of index.html. */
export function createIcon(name) {
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  addSvg(icon, 'use', { href: `#${name}` });
  return icon;
}

/* ------------------------------------------------------------------ */
/* Board                                                               */
/* ------------------------------------------------------------------ */

/** Create an SVG element with attributes and append it to a parent. */
function addSvg(parent, tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  parent.append(element);
  return element;
}

/** Drawing position of a point in SVG units. */
const positionOf = (id) => ({ x: POINTS[id].x * SCALE_X, y: POINTS[id].y * SCALE_Y });

/** A list of points as text for an SVG polyline. */
const toPolyline = (ids) => ids.map((id) => `${positionOf(id).x},${positionOf(id).y}`).join(' ');

/** Draws the board and its pieces, and reports which point was clicked. */
export class BoardView {
  /**
   * @param {SVGElement} svg empty <svg> element
   * @param {(id:number) => void} [onPoint] called when a point is clicked or
   *   activated with the keyboard; leave it out for a picture without input
   */
  constructor(svg, onPoint) {
    svg.setAttribute('viewBox', '-42 -210 484 756');
    this.svg = svg;
    this.pieces = new Map(); // point id -> piece element
    this.board = null; //       last shown position, used for the spoken labels

    const lines = addSvg(svg, 'g');
    for (const line of LINES) addSvg(lines, 'polyline', { class: 'line', points: toPolyline(line) });
    for (const { id } of POINTS) {
      const { x, y } = positionOf(id);
      addSvg(lines, 'circle', { class: 'point', cx: x, cy: y, r: 7 });
    }
    this.trail = addSvg(svg, 'polyline', { class: 'trail' });
    this.pieceLayer = addSvg(svg, 'g');
    this.markLayer = addSvg(svg, 'g');
    this.nameLayer = addSvg(svg, 'g');
    for (const { id, label } of POINTS) {
      const { x, y } = positionOf(id);
      addSvg(this.nameLayer, 'text', { class: 'name', x, y: y + 40 }).textContent = label;
    }
    this.showNames(false);
    if (onPoint) this.addHitAreas(onPoint);
  }

  /** Invisible circles above everything else: comfortable targets for a finger. */
  addHitAreas(onPoint) {
    const layer = addSvg(this.svg, 'g');
    this.hits = POINTS.map(({ id, zone }) => {
      const { x, y } = positionOf(id);
      const hit = addSvg(layer, 'circle', {
        class: 'hit', cx: x, cy: y, r: zone === 'grid' ? 42 : 33, role: 'button', tabindex: -1,
      });
      hit.addEventListener('click', () => onPoint(id));
      hit.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onPoint(id);
      });
      return hit;
    });
  }

  /** Show a complete position without animation. */
  setPosition(board) {
    this.board = board.slice();
    this.pieces.clear();
    this.pieceLayer.replaceChildren();
    board.forEach((player, id) => {
      if (player === EMPTY) return;
      const piece = addSvg(this.pieceLayer, 'g', { class: `piece ${TEAM_CLASS[player]}` });
      addSvg(piece, 'circle', { class: 'body', r: PIECE_RADIUS });
      addSvg(piece, 'circle', { class: 'ring', r: PIECE_RADIUS * 0.55 });
      this.pieces.set(id, piece);
      this.placePiece(piece, id);
    });
    this.setTrail([]);
    this.setMarks();
  }

  placePiece(piece, id) {
    const { x, y } = positionOf(id);
    piece.style.transform = `translate(${x}px, ${y}px)`;
  }

  /**
   * Move a piece one hop, with animation.
   * @param {number} from
   * @param {number} to
   * @param {number} [captured] point of the piece that is jumped over
   */
  movePiece(from, to, captured) {
    const piece = this.pieces.get(from);
    this.pieceLayer.append(piece); // draw the moving piece above the others
    piece.getBoundingClientRect(); // apply the old position first, so the move is animated
    this.pieces.delete(from);
    this.pieces.set(to, piece);
    this.placePiece(piece, to);
    this.board[to] = this.board[from];
    this.board[from] = EMPTY;

    if (captured === undefined) return;
    const victim = this.pieces.get(captured);
    this.pieces.delete(captured);
    this.board[captured] = EMPTY;
    victim.classList.add('captured');
    setTimeout(() => victim.remove(), 500);
  }

  /** Duration of one hop in milliseconds. */
  setHopTime(ms) {
    this.svg.style.setProperty('--hop-ms', `${ms}ms`);
  }

  /** Show the path of the last move, including the points it jumped over. */
  setTrail(path) {
    this.trail.setAttribute('points', toPolyline(path));
  }

  /** Show or hide the name of every point (the labels used in the move log). */
  showNames(visible) {
    this.nameLayer.style.display = visible ? '' : 'none';
  }

  /**
   * Highlight what the player can do. Call without arguments to clear.
   * @param {object} [marks]
   * @param {number[]} [marks.movable]  pieces that can be selected
   * @param {number} [marks.selected]   selected piece
   * @param {number[]} [marks.steps]    points for an ordinary move
   * @param {{over:number, to:number}[]} [marks.jumps] possible captures
   */
  setMarks({ movable = [], selected, steps = [], jumps = [] } = {}) {
    this.markLayer.replaceChildren();
    const ring = (id, className, r) => {
      const { x, y } = positionOf(id);
      addSvg(this.markLayer, 'circle', { class: `mark ${className}`, cx: x, cy: y, r });
    };
    for (const id of movable) if (id !== selected) ring(id, 'movable', PIECE_RADIUS + 5);
    if (selected !== undefined) ring(selected, 'selected', PIECE_RADIUS + 5);
    for (const id of steps) ring(id, 'step', 13);
    for (const { over, to } of jumps) {
      ring(to, 'landing', 23);
      ring(to, 'landing-dot', 10);
      const { x, y } = positionOf(over); // a cross on the piece that would be captured
      addSvg(this.markLayer, 'path', {
        class: 'mark target',
        d: `M${x - 13} ${y - 13} L${x + 13} ${y + 13} M${x + 13} ${y - 13} L${x - 13} ${y + 13}`,
      });
    }
    if (this.hits) this.updateHitAreas(movable, steps, jumps.map((jump) => jump.to));
  }

  /** Update cursor, keyboard order and spoken label of every point. */
  updateHitAreas(movable, steps, landings) {
    this.hits.forEach((hit, id) => {
      const actions = [];
      if (movable.includes(id)) actions.push('can move');
      if (steps.includes(id)) actions.push('move here');
      if (landings.includes(id)) actions.push('capture and land here');
      const content = ['empty', 'white piece', 'black piece'][this.board[id]];
      hit.setAttribute('aria-label', [POINTS[id].label, content, ...actions].join(', '));
      hit.setAttribute('tabindex', actions.length > 0 ? 0 : -1);
      hit.classList.toggle('active', actions.length > 0);
    });
  }
}

/* ------------------------------------------------------------------ */
/* Game panel                                                          */
/* ------------------------------------------------------------------ */

/**
 * Show the large status line and the hint below it.
 * @param {string} text
 * @param {string} [hint]
 */
export function showStatus(text, hint = '') {
  byId('status-text').textContent = text;
  byId('status-hint').textContent = hint;
}

/**
 * Update the two team rows.
 * @param {object} info
 * @param {string[]} info.names    indexed by player, e.g. "You"
 * @param {string[]} info.details  indexed by player, e.g. "H4 Master, depth 3"
 * @param {number[]} info.pieces   indexed by player
 * @param {number[]} info.steps    indexed by player
 * @param {boolean} info.showSteps true when a team is down to its last piece
 * @param {number} info.turn       player to move; 0 when the game is over
 */
export function showTeams({ names, details, pieces, steps, showSteps, turn }) {
  for (const row of document.querySelectorAll('.team')) {
    const player = Number(row.dataset.player);
    const part = (name) => row.querySelector(`[data-part="${name}"]`);
    row.classList.toggle('to-move', player === turn);
    part('name').textContent = names[player];
    part('detail').textContent = details[player];
    part('pieces').textContent = pieces[player];
    part('steps').textContent = steps[player];
    row.querySelector('.team-steps').hidden = !showSteps;
  }
}

/** Remove all entries from the move log. */
export function clearMoveLog() {
  byId('move-log').replaceChildren();
}

/** Add one move to the log and scroll to it. */
export function addToMoveLog(player, move) {
  const stone = document.createElement('span');
  stone.className = `dot ${TEAM_CLASS[player]}`;
  const item = document.createElement('li');
  item.append(stone, formatMove(move));
  item.classList.toggle('capture', move.captured.length > 0);
  const log = byId('move-log');
  log.append(item);
  log.scrollTop = log.scrollHeight;
}

/* ------------------------------------------------------------------ */
/* End of a game                                                       */
/* ------------------------------------------------------------------ */

/** Drawing shown for each kind of result. */
const RESULT_ART = { win: 'icon-trophy', loss: 'face-ai', draw: 'icon-shield' };
const CONFETTI_COLOURS = ['#f7bd26', '#8c2b23', '#1e5b47', '#1b2622', '#ffffff'];

/**
 * Open the result popup in the middle of the screen.
 * @param {object} outcome
 * @param {'win'|'loss'|'draw'} outcome.kind  decides the picture
 * @param {boolean} outcome.celebrate         true = confetti
 * @param {string} outcome.title
 * @param {string} outcome.reason why the game ended
 * @param {number} outcome.moves
 */
export function showResult({ kind, celebrate, title, reason, moves }) {
  const dialog = byId('result-dialog');
  dialog.className = `result ${kind}`;
  byId('result-art').firstElementChild.setAttribute('href', `#${RESULT_ART[kind]}`);
  byId('result-title').textContent = title;
  byId('result-reason').textContent = reason;
  byId('result-moves').textContent = `Moves played: ${moves}`;

  const pieces = Array.from({ length: celebrate ? 70 : 0 }, (_, i) => {
    const piece = document.createElement('i');
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = CONFETTI_COLOURS[i % CONFETTI_COLOURS.length];
    piece.style.animationDelay = `${Math.random() * 1.2}s`;
    piece.style.animationDuration = `${2 + Math.random() * 1.5}s`;
    return piece;
  });
  byId('confetti').replaceChildren(...pieces);

  dialog.returnValue = '';
  dialog.showModal();
}

/* ------------------------------------------------------------------ */
/* Tables and downloads                                                */
/* ------------------------------------------------------------------ */

/**
 * Create an HTML table. Columns that contain only numbers are right-aligned.
 * @param {{title:string, columns:string[], rows:(string|number)[][]}} table
 * @returns {HTMLElement}
 */
export function createTable({ title, columns, rows }) {
  const isNumber = columns.map((_, i) => rows.every((row) => /^(-|no losses|[\d.]+%?)$/.test(row[i])));
  const table = document.createElement('table');
  table.createCaption().textContent = title;

  const addRow = (section, tag, values) => {
    const row = section.insertRow();
    values.forEach((value, i) => {
      const cell = document.createElement(tag);
      cell.textContent = value;
      if (tag === 'th') cell.scope = 'col';
      if (isNumber[i]) cell.className = 'number';
      row.append(cell);
    });
  };
  addRow(table.createTHead(), 'th', columns);
  const body = table.createTBody();
  for (const row of rows) addRow(body, 'td', row);

  const wrapper = document.createElement('div'); // wide tables scroll sideways on a phone
  wrapper.className = 'table-wrap';
  wrapper.append(table);
  return wrapper;
}

/** Let the browser download a text file. */
export function downloadFile({ name, type, content }) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
