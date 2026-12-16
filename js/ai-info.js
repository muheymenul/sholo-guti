/**
 * ai-info.js - Plain-language descriptions of the heuristics and search depths,
 * and the part of the menu in which the player chooses them.
 *
 * The heuristics themselves are in heuristics.js. This file only explains them.
 */

import { DEFAULT_DEPTH } from './ai.js';
import { HEURISTICS } from './heuristics.js';
import { createIcon } from './ui.js';

/**
 * strength: 1 (weakest) to 4 (strongest) = the ranking by points in the AI vs AI
 * experiment (100 games per pair, depth 3, seed 4383).
 */
export const AI_INFO = {
  H1: { nickname: 'Counter', icon: 'icon-count', strength: 2, summary: 'Only counts the pieces. It captures when it can.' },
  H2: { nickname: 'Runner', icon: 'icon-moves', strength: 1, summary: 'Counts the pieces and tries to keep many moves open.' },
  H3: { nickname: 'Guard', icon: 'icon-shield', strength: 3, summary: 'Keeps its pieces safe and takes the good points.' },
  H4: { nickname: 'Master', icon: 'icon-crown', strength: 4, summary: 'Sees danger, chances to capture and the end of the game.' },
};

/** What each search depth means for the player. */
const DEPTH_INFO = {
  1: 'Looks 1 move ahead: only its own move. Easy to trap.',
  2: 'Looks 2 moves ahead: its move and the reply.',
  3: 'Looks 3 moves ahead: its move, the reply and its next move.',
  4: 'Looks 4 moves ahead. Plays very carefully.',
  5: 'Looks 5 moves ahead. Needs the most time to think.',
};

/** Create an element with a class and content. */
function create(tag, className, ...content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...content);
  return element;
}

/** Four small bars that show the strength of a heuristic. */
function createStrength(strength) {
  const bars = create('span', 'strength');
  bars.setAttribute('role', 'img');
  bars.setAttribute('aria-label', `Strength ${strength} of 4`);
  for (let i = 1; i <= 4; i++) bars.append(create('i', i <= strength ? 'on' : ''));
  return bars;
}

/** One selectable tile (a radio button with any content). */
function createTile(name, value, checked, ...content) {
  const input = Object.assign(document.createElement('input'), { type: 'radio', name, value, checked });
  return create('label', 'option tile', input, create('span', 'option-body', ...content));
}

/**
 * Fill a menu section with the choice of heuristic and depth. The form fields are
 * called "<prefix>Heuristic" and "<prefix>Depth".
 * @param {HTMLFieldSetElement} section element with data-ai-picker and data-default
 */
export function createAiPicker(section) {
  const prefix = section.dataset.aiPicker;

  /** A titled row of tiles, with a sentence below that explains the selected one. */
  const addChoice = (title, name, tiles, textOf) => {
    const help = create('button', 'help-button', createIcon('icon-help'));
    help.type = 'button';
    help.dataset.dialog = 'ai-dialog';
    help.setAttribute('aria-label', `What is ${title.toLowerCase()}?`);
    const explanation = create('p', 'explanation');
    explanation.setAttribute('aria-live', 'polite');
    const options = create('div', 'options', ...tiles);
    const update = () => {
      explanation.textContent = textOf(options.querySelector('input:checked').value);
    };
    options.addEventListener('change', update);
    update();
    section.append(create('div', 'choice-title', create('span', '', title), help), options, explanation);
  };

  addChoice(
    'How it thinks (heuristic)',
    `${prefix}Heuristic`,
    Object.keys(HEURISTICS).map((id) => {
      const { nickname, icon, strength } = AI_INFO[id];
      return createTile(
        `${prefix}Heuristic`, id, id === section.dataset.default,
        createIcon(icon), create('strong', '', id), create('small', '', nickname), createStrength(strength),
      );
    }),
    (id) => AI_INFO[id].summary,
  );
  addChoice(
    'How far it looks ahead (depth)',
    `${prefix}Depth`,
    Object.keys(DEPTH_INFO).map((depth) =>
      createTile(`${prefix}Depth`, depth, Number(depth) === DEFAULT_DEPTH, create('strong', '', depth))),
    (depth) => DEPTH_INFO[depth],
  );
}

/** Fill the list of heuristics in the help dialog. */
export function fillAiHelp(list) {
  for (const id of Object.keys(HEURISTICS)) {
    const { nickname, icon, summary, strength } = AI_INFO[id];
    const text = create('span', '', create('strong', '', `${id} ${nickname}`), summary);
    list.append(create('li', '', createIcon(icon), text, createStrength(strength)));
  }
}
