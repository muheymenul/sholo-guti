/**
 * board.js - Geometry of the 37-point Sholo Goti board.
 *
 * This module knows nothing about pieces, turns or rules. It only answers:
 *   - which points exist and where they are drawn  -> POINTS
 *   - which points are joined by a drawn line      -> NEIGHBOURS
 *   - which jumps A -> over B -> C exist           -> JUMPS
 *
 * Everything is DATA-DRIVEN: the only hand-written data is the list of straight
 * lines (buildLines). Adjacency and jumps are both derived from those lines, so
 * a correction to the drawing needs to be made in one place only.
 *
 * Point ids (stable, used as array indexes everywhere):
 *   0..24   grid point (r,c)  ->  id = r * 5 + c
 *   25..30  top triangle      ->  TNL TNC TNR TFL TFC TFR
 *   31..36  bottom triangle   ->  BNL BNC BNR BFL BFC BFR
 * In the triangle labels: T/B = top/bottom, N/F = near/far row,
 * L/C/R = left/centre/right.
 */

export const GRID_SIZE = 5;
export const POINT_COUNT = 37;

/**
 * Regional rule: captures around the bend at a triangle apex.
 * The side of a triangle meets a grid diagonal at the apex, but at a slightly
 * different angle. With true, the two count as one line, for example
 * TNR -> over (0,2) -> (1,1), and the same in the other direction. Without this,
 * one opponent piece on the apex could lock most pieces inside the triangle.
 */
export const ALLOW_APEX_BEND_JUMPS = true;

/** Horizontal drawing offsets of the triangle rows, in column units. */
const NEAR_OFFSET = 2 / 3;
const FAR_OFFSET = 4 / 3;

/** Column of the triangle apexes (the middle grid column). */
const APEX_COLUMN = 2;

/* ------------------------------------------------------------------ */
/* Points                                                              */
/* ------------------------------------------------------------------ */

/**
 * Create the 37 points with their drawing coordinates.
 * x is measured in columns and y in rows, so (0,0) is the grid's top-left point
 * and the top triangle has negative y values.
 * @returns {{id:number, label:string, x:number, y:number, zone:string}[]}
 */
function buildPoints() {
  const points = [];
  const add = (label, x, y, zone) =>
    points.push(Object.freeze({ id: points.length, label, x, y, zone }));

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) add(`${r},${c}`, c, r, 'grid');
  }

  const addTriangle = (prefix, zone, nearY, farY) => {
    for (const [row, y, offset] of [['N', nearY, NEAR_OFFSET], ['F', farY, FAR_OFFSET]]) {
      add(`${prefix}${row}L`, APEX_COLUMN - offset, y, zone);
      add(`${prefix}${row}C`, APEX_COLUMN, y, zone);
      add(`${prefix}${row}R`, APEX_COLUMN + offset, y, zone);
    }
  };
  addTriangle('T', 'top', -1, -2);
  addTriangle('B', 'bottom', GRID_SIZE, GRID_SIZE + 1);

  return Object.freeze(points);
}

export const POINTS = buildPoints();

const ID_BY_LABEL = new Map(POINTS.map((p) => [p.label, p.id]));

/**
 * Convert a label such as "2,3" or "TNL" to its point id.
 * @param {string} label
 * @returns {number}
 */
export function idOf(label) {
  const id = ID_BY_LABEL.get(label);
  if (id === undefined) throw new Error(`Unknown board point: ${label}`);
  return id;
}

/* ------------------------------------------------------------------ */
/* Lines -> adjacency and jumps                                        */
/* ------------------------------------------------------------------ */

/**
 * List every straight line on the board, each as an ordered list of point ids.
 * @returns {number[][]}
 */
function buildLines() {
  const grid = (r, c) => r * GRID_SIZE + c;
  const inGrid = (r, c) => r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;
  const lines = [];

  // Horizontal grid lines.
  for (let r = 0; r < GRID_SIZE; r++) {
    lines.push([0, 1, 2, 3, 4].map((c) => grid(r, c)));
  }

  // Vertical grid lines. The middle one runs through both triangles.
  for (let c = 0; c < GRID_SIZE; c++) {
    const column = [0, 1, 2, 3, 4].map((r) => grid(r, c));
    lines.push(
      c === APEX_COLUMN
        ? [idOf('TFC'), idOf('TNC'), ...column, idOf('BNC'), idOf('BFC')]
        : column,
    );
  }

  // Diagonals: only through points where r + c is even. A diagonal line starts
  // at a point whose previous point on the same diagonal is outside the grid.
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if ((r + c) % 2 !== 0) continue;
      for (const dc of [1, -1]) {
        if (inGrid(r - 1, c - dc)) continue; // not the start of this line
        const line = [];
        for (let i = 0; inGrid(r + i, c + i * dc); i++) line.push(grid(r + i, c + i * dc));
        if (line.length > 1) lines.push(line);
      }
    }
  }

  // Triangles: two sides starting at the apex, and two horizontal rows.
  for (const [prefix, apex] of [['T', grid(0, APEX_COLUMN)], ['B', grid(4, APEX_COLUMN)]]) {
    const p = (suffix) => idOf(prefix + suffix);
    lines.push([apex, p('NL'), p('FL')]);
    lines.push([apex, p('NR'), p('FR')]);
    lines.push([p('NL'), p('NC'), p('NR')]);
    lines.push([p('FL'), p('FC'), p('FR')]);
  }

  return lines;
}

/** Every straight line of the board; also used by the UI to draw it. */
export const LINES = Object.freeze(buildLines().map((line) => Object.freeze(line)));

/** The four bent lines through the apexes; see ALLOW_APEX_BEND_JUMPS. */
const APEX_BENDS = [
  ['1,1', '0,2', 'TNR'],
  ['1,3', '0,2', 'TNL'],
  ['3,1', '4,2', 'BNR'],
  ['3,3', '4,2', 'BNL'],
].map((triple) => triple.map(idOf));

/**
 * Two points are neighbours when they are consecutive on a line.
 * @returns {number[][]} NEIGHBOURS[id] = sorted neighbour ids
 */
function buildNeighbours() {
  const sets = POINTS.map(() => new Set());
  for (const line of LINES) {
    for (let i = 0; i + 1 < line.length; i++) {
      sets[line[i]].add(line[i + 1]);
      sets[line[i + 1]].add(line[i]);
    }
  }
  return sets.map((set) => [...set].sort((a, b) => a - b));
}

/**
 * A jump is three consecutive points of one line, usable in both directions.
 * The bent lines through the apexes are added if the regional rule allows them.
 * @returns {{over:number, to:number}[][]} JUMPS[from] = list of { over, to }
 */
function buildJumps() {
  const jumps = POINTS.map(() => []);
  const addBothWays = (a, over, c) => {
    jumps[a].push({ over, to: c });
    jumps[c].push({ over, to: a });
  };
  for (const line of LINES) {
    for (let i = 0; i + 2 < line.length; i++) addBothWays(line[i], line[i + 1], line[i + 2]);
  }
  if (ALLOW_APEX_BEND_JUMPS) {
    for (const [a, over, c] of APEX_BENDS) addBothWays(a, over, c);
  }
  return jumps;
}

export const NEIGHBOURS = Object.freeze(buildNeighbours());
export const JUMPS = Object.freeze(buildJumps());

/* ------------------------------------------------------------------ */
/* Debugging and validation                                            */
/* ------------------------------------------------------------------ */

/**
 * Check the generated board. The jump list is recomputed by a second,
 * independent method (pure coordinate geometry) and compared with JUMPS.
 * @returns {{ok:boolean, errors:string[], stats:{points:number, edges:number, jumps:number}}}
 */
export function validateBoard() {
  const errors = [];
  const edges = NEIGHBOURS.reduce((sum, list) => sum + list.length, 0) / 2;
  const jumps = JUMPS.reduce((sum, list) => sum + list.length, 0);

  if (POINTS.length !== POINT_COUNT) errors.push(`Expected 37 points, found ${POINTS.length}`);

  // Adjacency must be symmetric.
  for (const { id, label } of POINTS) {
    for (const n of NEIGHBOURS[id]) {
      if (!NEIGHBOURS[n].includes(id)) errors.push(`${label} -> ${POINTS[n].label} is one-way`);
    }
  }

  // Every point must be reachable from point 0.
  const seen = new Set([0]);
  const queue = [0];
  while (queue.length > 0) {
    for (const n of NEIGHBOURS[queue.pop()]) {
      if (!seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  if (seen.size !== POINTS.length) errors.push(`Only ${seen.size} points are connected`);

  // Second method: a-b-c is a jump when a-b and b-c are drawn edges that point
  // in the same direction (cross product 0, dot product positive).
  const expected = new Set();
  for (const b of POINTS) {
    for (const aId of NEIGHBOURS[b.id]) {
      for (const cId of NEIGHBOURS[b.id]) {
        const a = POINTS[aId];
        const c = POINTS[cId];
        const [ux, uy, vx, vy] = [b.x - a.x, b.y - a.y, c.x - b.x, c.y - b.y];
        const straight = Math.abs(ux * vy - uy * vx) < 1e-9 && ux * vx + uy * vy > 0;
        if (straight) expected.add(`${aId}-${b.id}-${cId}`);
      }
    }
  }
  if (ALLOW_APEX_BEND_JUMPS) {
    for (const [a, over, c] of APEX_BENDS) expected.add(`${a}-${over}-${c}`).add(`${c}-${over}-${a}`);
  }
  const actual = new Set(JUMPS.flatMap((list, from) => list.map((j) => `${from}-${j.over}-${j.to}`)));
  for (const key of expected) if (!actual.has(key)) errors.push(`Missing jump ${key}`);
  for (const key of actual) if (!expected.has(key)) errors.push(`Unexpected jump ${key}`);

  return { ok: errors.length === 0, errors, stats: { points: POINTS.length, edges, jumps } };
}

/**
 * Draw the board as text.
 * @param {(id:number) => string} symbolOf text for each point (1 or 2 characters)
 * @returns {string}
 */
export function renderBoard(symbolOf) {
  const X_SCALE = 6; // characters per column
  const Y_SCALE = 2; // text lines per row
  const column = (p) => Math.round(p.x * X_SCALE);
  const row = (p) => (p.y + 2) * Y_SCALE; // +2 because the top triangle starts at y = -2
  const canvas = Array.from({ length: 8 * Y_SCALE + 1 }, () => Array(4 * X_SCALE + 2).fill(' '));

  for (const a of POINTS) {
    for (const n of NEIGHBOURS[a.id]) {
      const b = POINTS[n];
      if (n < a.id) continue; // draw each edge once
      if (a.y === b.y) {
        const [from, to] = [column(a), column(b)].sort((p, q) => p - q);
        for (let x = from + 1; x < to; x++) canvas[row(a)][x] = '-';
      } else {
        const slope = (b.x - a.x) * (b.y - a.y);
        const mark = Math.abs(slope) < 1e-9 ? '|' : slope > 0 ? '\\' : '/';
        canvas[(row(a) + row(b)) / 2][Math.round((column(a) + column(b)) / 2)] = mark;
      }
    }
  }
  for (const p of POINTS) {
    [...symbolOf(p.id)].forEach((ch, i) => {
      canvas[row(p)][column(p) + i] = ch;
    });
  }
  return canvas.map((line) => line.join('').trimEnd()).join('\n');
}

/**
 * Print the board map, the neighbours and jumps of every point, and the result
 * of validateBoard(). Use this to compare the code with the real board.
 * Browser console: (await import('/js/board.js')).debugBoard()
 * @param {(text:string) => void} [print] output function
 * @returns {boolean} true when the board is valid
 */
export function debugBoard(print = console.log) {
  const name = (id) => POINTS[id].label;
  print('Board map (numbers are point ids):\n');
  print(renderBoard((id) => String(id)));
  print('\nid  label  neighbours | jumps (over > landing)');
  for (const { id, label } of POINTS) {
    const neighbours = NEIGHBOURS[id].map(name).join(' ');
    const jumps = JUMPS[id].map((j) => `${name(j.over)}>${name(j.to)}`).join(' ');
    print(`${String(id).padStart(2)}  ${label.padEnd(5)}  ${neighbours} | ${jumps}`);
  }
  const { ok, errors, stats } = validateBoard();
  print(`\n${stats.points} points, ${stats.edges} edges, ${stats.jumps} directed jumps`);
  print(ok ? 'Board is valid.' : `Board has errors:\n${errors.join('\n')}`);
  return ok;
}
