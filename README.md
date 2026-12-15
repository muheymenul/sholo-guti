# Sholo Goti (16 Guti)

A web version of the traditional board game Sholo Guti, with a computer player
based on minimax search with alpha-beta pruning and four heuristic functions.

Assignment for CSE 4383, Artificial Intelligence.

## Features

- Human vs Human, Human vs AI, and AI vs AI
- Four heuristics (H1 to H4) and a search depth from 1 to 5
- Score log of Human vs AI games, with CSV export
- Experiment: every pair of heuristics plays 100 games, in the browser or in the terminal
- No frameworks, no build step and no server code

## Run the game on your computer

Browsers do not load JavaScript modules from a file that is opened by
double-click, so the folder needs a small local server. Use one of these:

| Method | What to do |
|---|---|
| Node.js | Run `npx serve .` and open the address it prints |
| VS Code | Install the Live Server extension, right-click `index.html`, choose Open with Live Server |
| Python | Run `python -m http.server 3000` and open http://localhost:3000 |

If `npx` fails on Windows with `ENOENT ... AppData\Roaming\npm`, create the
missing folder once in PowerShell: `mkdir "$env:APPDATA\npm"`

## Run the tests

Node.js 18.3 or newer is required. There is nothing to install.

```
node test/selftest.js
node test/ai-test.js
node test/experiment-test.js
```

`node test/selftest.js --board` also prints the neighbours and jumps of all 37 points.

## Run the experiment

In the browser: open the game and choose Experiment.

In the terminal:

```
node experiment-cli.js
```

This plays 600 games (6 pairs, 100 games each) and takes about 2 minutes. It
prints the tables and saves these files in the `results` folder:

| File | Content |
|---|---|
| `pairs.csv` | Wins, losses, draws and win-loss ratio of every pair |
| `heuristics.csv` | Totals, game length, thinking time and nodes per heuristic |
| `games.csv` | One row per game |
| `results.json` | All data |

Options:

| Option | Meaning | Default |
|---|---|---|
| `--games` | Games per pair (even number) | 100 |
| `--depth` | Search depth | 3 |
| `--opening` | Random moves at the start of a game | 2 |
| `--seed` | Random seed | 4383 |
| `--max-moves` | Draw after this many moves | 300 |
| `--heuristics` | List such as `H1,H4` | all |
| `--out` | Folder for the result files | `results` |

The same settings and seed always give the same wins, losses and draws. Only
the measured times differ between computers.

## Deploy to Vercel

### Option A: drag and drop

1. Open https://vercel.com/drop and sign in.
2. Drag the project folder onto the page.
3. Enter a project name and select Deploy.

### Option B: from GitHub (every push updates the site)

1. Create a repository on GitHub and push the project folder to it.
2. In Vercel, choose Add New, then Project, and import the repository.
3. Set Framework Preset to Other. Leave the build command and the output directory empty.
4. Select Deploy.

## Project structure

```
index.html               All screens of the page
css/style.css            Visual design
js/board.js              37 points, lines, neighbours and jumps
js/rules.js              Game state, legal moves, captures, end of the game
js/heuristics.js         H1 to H4 and their weights
js/ai.js                 Minimax with alpha-beta pruning
js/experiment.js         Batch games and statistics
js/experiment-worker.js  Runs the experiment in a Web Worker
js/experiment-page.js    Experiment screen
js/ui.js                 Board drawing, panels and tables
js/game.js               One running game: turns, input, pause
js/scores.js             Score log
js/main.js               Menu and navigation
experiment-cli.js        Experiment in the terminal
test/                    Tests for the rules, the AI and the experiment
```

`board.js`, `rules.js`, `heuristics.js`, `ai.js` and `experiment.js` do not use
the page, so the browser and Node.js run exactly the same code.

## Rules in short

- Each team starts with 16 pieces. The middle row is empty.
- A piece moves along a line to an adjacent empty point, in any direction.
- A piece captures by jumping over one opponent piece to the empty point behind
  it. At the tip of a triangle, its side and the grid diagonal count as one line.
- After a jump the same piece may jump again. Capturing is always optional.
- A team wins by capturing all opponent pieces, or if the opponent cannot move.
- If a team has one piece and nobody can capture, every move counts as a step.
  The first team to 16 steps wins. A capture resets both counters.
- After 300 moves the game is a draw.

## Change the settings

| Setting | Place |
|---|---|
| Heuristic weights | `WEIGHTS` in `js/heuristics.js` |
| Move limit and endgame steps | `MAX_TOTAL_MOVES` and `STEPS_TO_WIN` in `js/rules.js` |
| Captures around the triangle tip | `ALLOW_APEX_BEND_JUMPS` in `js/board.js` |
| Default depth | `DEFAULT_DEPTH` in `js/ai.js` |