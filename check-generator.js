/* QUIVER — check-generator.js
 * Independent verifier for the puzzle generator. Run: node check-generator.js
 * Everything here is written from scratch: it only borrows generatePuzzle().
 */
'use strict';

const QG = require('./generator.js');
const generatePuzzle = QG.generatePuzzle;

const EPOCH_MS = Date.UTC(2026, 11, 13);
const DAY_MS = 86400000;
const DAYS = 400;

const CFG = {
  easy: { rows: 5, cols: 5, minArrows: 5, maxArrows: 8, maxLen: 2, iceMin: 0, iceMax: 0, minDepth: 2 },
  medium: { rows: 7, cols: 7, minArrows: 12, maxArrows: 18, maxLen: 3, iceMin: 2, iceMax: 3, minDepth: 4 },
  hard: { rows: 9, cols: 9, minArrows: 22, maxArrows: 32, maxLen: 3, iceMin: 4, iceMax: 6, minDepth: 6 }
};
const LEVELS = ['easy', 'medium', 'hard'];

const LEVEL_MAX = 300;

// Independent copy of the level difficulty table in generator.js (kept in
// sync by hand, just like CFG above). Returns the expected band for level n.
function levelBand(n) {
  if (n <= 5) {
    return { size: 5, arrows: Math.min(6, n + 2), maxLen: 2, ice: n >= 10 ? 1 : 0, minDepth: 2 };
  }
  if (n <= 15) {
    return {
      size: n <= 9 ? 5 : 6,
      arrows: 6 + Math.round((n - 6) * 6 / 9),
      maxLen: 2,
      ice: n >= 10 ? 1 : 0,
      minDepth: 3
    };
  }
  if (n <= 35) {
    return {
      size: 7,
      arrows: 12 + Math.round((n - 16) * 8 / 19),
      maxLen: 3,
      ice: 1 + Math.round((n - 16) * 2 / 19),
      minDepth: 4
    };
  }
  if (n <= 70) {
    return {
      size: 8,
      arrows: 20 + Math.round((n - 36) * 8 / 34),
      maxLen: 3,
      ice: 2 + Math.round((n - 36) * 3 / 34),
      minDepth: 6
    };
  }
  return {
    size: 9,
    arrows: Math.min(40, 26 + Math.floor((n - 71) / 10)),
    maxLen: 3,
    ice: Math.min(7, 4 + Math.floor((n - 71) / 25)),
    minDepth: 7
  };
}

const DELTA = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };

/* ------------------------------ helpers ------------------------------ */

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

// Day N of the archive -> "YYYY-MM-DD", built from UTC so DST cannot shift it.
function dateKeyForDay(day) {
  const d = new Date(EPOCH_MS + day * DAY_MS);
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
}

function arrowCells(a) {
  const d = DELTA[a.dir];
  const out = [];
  for (let i = 0; i < a.len; i++) out.push([a.r + d[0] * i, a.c + d[1] * i]);
  return out;
}

function pathCells(a, rows, cols) {
  const d = DELTA[a.dir];
  const hr = a.r + d[0] * (a.len - 1);
  const hc = a.c + d[1] * (a.len - 1);
  const out = [];
  let r = hr + d[0];
  let c = hc + d[1];
  while (r >= 0 && r < rows && c >= 0 && c < cols) {
    out.push([r, c]);
    r += d[0];
    c += d[1];
  }
  return out;
}

function keyOf(r, c) {
  return r + ':' + c;
}

// Play the puzzle out with plain "tap any arrow that has a clear path".
function simulate(arrows, rows, cols) {
  const alive = new Set(arrows.map((a) => a.id));
  let taps = 0;
  let guard = 0;

  while (alive.size > 0) {
    const occ = new Map();
    for (const a of arrows) {
      if (!alive.has(a.id)) continue;
      for (const [r, c] of arrowCells(a)) occ.set(keyOf(r, c), a.id);
    }

    let pick = null;
    for (const a of arrows) {
      if (!alive.has(a.id)) continue;
      let clear = true;
      for (const [r, c] of pathCells(a, rows, cols)) {
        if (occ.has(keyOf(r, c))) {
          clear = false;
          break;
        }
      }
      if (clear) {
        pick = a;
        break;
      }
    }

    if (!pick) return { ok: false, cleared: arrows.length - alive.size, taps: taps };
    alive.delete(pick.id);
    taps += pick.ice ? 2 : 1;
    if (++guard > arrows.length + 1) return { ok: false, cleared: arrows.length - alive.size, taps: taps };
  }

  return { ok: true, cleared: arrows.length, taps: taps };
}

// Longest dependency chain, computed independently of the generator.
function measureDepth(arrows, rows, cols) {
  const occ = new Map();
  for (const a of arrows) for (const [r, c] of arrowCells(a)) occ.set(keyOf(r, c), a.id);

  const deps = new Map();
  for (const a of arrows) {
    const set = new Set();
    for (const [r, c] of pathCells(a, rows, cols)) {
      const id = occ.get(keyOf(r, c));
      if (id !== undefined && id !== a.id) set.add(id);
    }
    deps.set(a.id, [...set]);
  }

  const memo = new Map();
  function chain(id) {
    if (memo.has(id)) return memo.get(id);
    memo.set(id, 1); // recursion guard; a cycle would fail the simulation anyway
    let best = 1;
    for (const next of deps.get(id)) best = Math.max(best, 1 + chain(next));
    memo.set(id, best);
    return best;
  }

  let depth = 0;
  for (const a of arrows) depth = Math.max(depth, chain(a.id));
  return depth;
}

/* ------------------------------- checks ------------------------------ */

function checkPuzzle(p, cfg, level, day) {
  const bad = [];
  const fail = (msg) => bad.push('day ' + day + ' / ' + level + ': ' + msg);

  const rows = cfg.rows;
  const cols = cfg.cols;

  if (p.number !== day + 1) fail('puzzle number ' + p.number + ' != ' + (day + 1));
  if (p.dateKey !== dateKeyForDay(day)) fail('dateKey ' + p.dateKey + ' != ' + dateKeyForDay(day));
  if (p.level !== level) fail('level ' + p.level);
  if (!p.shapeName || typeof p.shapeName !== 'string') fail('missing shapeName');
  if (p.rows !== rows || p.cols !== cols) fail('grid ' + p.cols + 'x' + p.rows + ' != ' + cols + 'x' + rows);
  if (!Array.isArray(p.mask) || p.mask.length !== rows) fail('mask row count');
  else {
    for (let r = 0; r < rows; r++) {
      if (!Array.isArray(p.mask[r]) || p.mask[r].length !== cols) {
        fail('mask row ' + r + ' width');
        break;
      }
      for (let c = 0; c < cols; c++) {
        if (typeof p.mask[r][c] !== 'boolean') {
          fail('mask cell ' + r + ',' + c + ' is not boolean');
          break;
        }
      }
    }
  }

  if (!Array.isArray(p.arrows)) {
    fail('arrows is not an array');
    return bad;
  }

  const n = p.arrows.length;
  if (n < cfg.minArrows || n > cfg.maxArrows) fail('arrow count ' + n + ' outside ' + cfg.minArrows + '-' + cfg.maxArrows);

  const seen = new Map();
  const ids = new Set();
  let ice = 0;

  for (const a of p.arrows) {
    if (!a || typeof a !== 'object') {
      fail('arrow is not an object');
      break;
    }
    if (!DELTA[a.dir]) fail('bad direction ' + a.dir);
    if (!Number.isInteger(a.r) || !Number.isInteger(a.c)) fail('non-integer position');
    if (!Number.isInteger(a.len) || a.len < 1 || a.len > cfg.maxLen) fail('bad length ' + a.len);
    if (ids.has(a.id)) fail('duplicate id ' + a.id);
    ids.add(a.id);
    if (a.ice === true) ice++;
    else if (a.ice !== false) fail('ice flag is not boolean');

    if (!DELTA[a.dir] || !Number.isInteger(a.len)) continue;
    for (const [r, c] of arrowCells(a)) {
      if (r < 0 || r >= rows || c < 0 || c >= cols) {
        fail('arrow ' + a.id + ' has a cell outside the grid');
        continue;
      }
      if (!p.mask || !p.mask[r] || !p.mask[r][c]) fail('arrow ' + a.id + ' has a cell outside the shape');
      const k = keyOf(r, c);
      if (seen.has(k)) fail('arrows ' + seen.get(k) + ' and ' + a.id + ' overlap at ' + k);
      else seen.set(k, a.id);
    }
  }

  if (ice < cfg.iceMin || ice > cfg.iceMax) fail('ice count ' + ice + ' outside ' + cfg.iceMin + '-' + cfg.iceMax);

  if (p.parTaps !== n + ice) fail('parTaps ' + p.parTaps + ' != ' + (n + ice));

  const depth = measureDepth(p.arrows, rows, cols);
  if (depth < cfg.minDepth) fail('depth ' + depth + ' < ' + cfg.minDepth);
  if (p.depth !== depth) fail('reported depth ' + p.depth + ' != measured ' + depth);

  const run = simulate(p.arrows, rows, cols);
  if (!run.ok) fail('not solvable: only ' + run.cleared + ' of ' + n + ' arrows could leave');
  else if (run.taps !== p.parTaps) fail('solution needs ' + run.taps + ' taps, par says ' + p.parTaps);

  return bad;
}

function signature(p) {
  return p.arrows.map((a) => a.r + ',' + a.c + a.dir + a.len + (a.ice ? 'i' : '')).join('|');
}

// Check one levels-mode board against the difficulty table.
function checkLevelBoard(p, band, n) {
  const bad = [];
  const fail = (msg) => bad.push('level ' + n + ': ' + msg);
  const size = band.size;

  if (p.level !== n) fail('level field ' + p.level + ' != ' + n);
  if (p.rows !== size || p.cols !== size) fail('grid ' + p.cols + 'x' + p.rows + ' != ' + size + 'x' + size);
  if (!p.shapeName || typeof p.shapeName !== 'string') fail('missing shapeName');
  if (!Array.isArray(p.mask) || p.mask.length !== size) fail('mask row count');
  else {
    for (let r = 0; r < size; r++) {
      if (!Array.isArray(p.mask[r]) || p.mask[r].length !== size) { fail('mask row ' + r + ' width'); break; }
      for (let c = 0; c < size; c++) {
        if (typeof p.mask[r][c] !== 'boolean') { fail('mask cell ' + r + ',' + c + ' is not boolean'); break; }
      }
    }
  }
  if (!Array.isArray(p.arrows)) { fail('arrows is not an array'); return bad; }

  const count = p.arrows.length;
  if (count !== band.arrows) fail('arrow count ' + count + ' != table ' + band.arrows);

  const seen = new Set();
  const ids = new Set();
  let ice = 0;
  for (const a of p.arrows) {
    if (!a || typeof a !== 'object') { fail('arrow is not an object'); break; }
    if (!DELTA[a.dir]) fail('bad direction ' + a.dir);
    if (!Number.isInteger(a.r) || !Number.isInteger(a.c)) fail('non-integer position');
    if (!Number.isInteger(a.len) || a.len < 1 || a.len > band.maxLen) fail('bad length ' + a.len);
    if (ids.has(a.id)) fail('duplicate id ' + a.id);
    ids.add(a.id);
    if (a.ice === true) ice++;
    else if (a.ice !== false) fail('ice flag is not boolean');
    if (!DELTA[a.dir] || !Number.isInteger(a.len)) continue;
    for (const [r, c] of arrowCells(a)) {
      if (r < 0 || r >= size || c < 0 || c >= size) { fail('arrow ' + a.id + ' has a cell outside the grid'); continue; }
      if (!p.mask || !p.mask[r] || !p.mask[r][c]) fail('arrow ' + a.id + ' has a cell outside the mask');
      const k = keyOf(r, c);
      if (seen.has(k)) fail('arrows overlap at ' + k);
      else seen.add(k);
    }
  }

  if (ice !== band.ice) fail('ice count ' + ice + ' != table ' + band.ice);
  if (p.parTaps !== count + ice) fail('parTaps ' + p.parTaps + ' != ' + (count + ice));

  const depth = measureDepth(p.arrows, size, size);
  if (depth < band.minDepth) fail('depth ' + depth + ' < ' + band.minDepth);
  if (p.depth !== depth) fail('reported depth ' + p.depth + ' != measured ' + depth);

  const run = simulate(p.arrows, size, size);
  if (!run.ok) fail('not solvable: only ' + run.cleared + ' of ' + count + ' arrows could leave');
  else if (run.taps !== p.parTaps) fail('solution needs ' + run.taps + ' taps, par says ' + p.parTaps);

  return bad;
}

// Levels 1..LEVEL_MAX: deterministic, on-table, solvable, smooth curve.
function checkLevels() {
  const problems = [];
  const shapes = new Set();
  let prevLevel = null;
  const started = Date.now();

  // The table itself must start easy and never get easier.
  if (levelBand(1).arrows !== 3) problems.push('table: level 1 must have 3 arrows');
  if (levelBand(1).minDepth < 2) problems.push('table: level 1 depth must be >= 2');
  let prevDepth = 0;
  for (let n = 1; n <= LEVEL_MAX; n++) {
    const band = levelBand(n);
    if (band.minDepth < prevDepth) problems.push('table: depth floor drops at level ' + n);
    prevDepth = band.minDepth;
    if (band.ice < 0 || band.ice > band.arrows) problems.push('table: bad ice at level ' + n);
    if (n > 1 && band.arrows < levelBand(n - 1).arrows - 3) problems.push('table: arrows drop sharply at level ' + n);
  }

  for (let n = 1; n <= LEVEL_MAX; n++) {
    const band = levelBand(n);
    let first;
    let second;
    try {
      first = QG.generateLevel(n);
      second = QG.generateLevel(n);
    } catch (err) {
      problems.push('level ' + n + ': threw ' + err.message);
      continue;
    }
    if (JSON.stringify(first) !== JSON.stringify(second)) problems.push('level ' + n + ': not deterministic');
    for (const msg of checkLevelBoard(first, band, n)) problems.push(msg);
    if (first.shapeName) shapes.add(first.shapeName);
    if (prevLevel !== null && first.arrows.length < prevLevel - 3) {
      problems.push('level ' + n + ': arrow count drops sharply from ' + prevLevel + ' to ' + first.arrows.length);
    }
    prevLevel = first.arrows.length;
  }

  if (shapes.size < 8) problems.push('levels: only ' + shapes.size + ' distinct shapes across ' + LEVEL_MAX + ' levels, need at least 8');

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (problems.length === 0) {
    console.log('\nlevels 1-' + LEVEL_MAX + ': PASS in ' + seconds + 's — on-table arrows/ice/depth, deterministic, solvable, smooth curve, ' + shapes.size + ' shapes.');
  } else {
    console.log('\nlevels 1-' + LEVEL_MAX + ': FAILED — ' + problems.length + ' problem(s) in ' + seconds + 's');
    for (const p of problems.slice(0, 25)) console.log('  • ' + p);
    if (problems.length > 25) console.log('  … ' + (problems.length - 25) + ' more');
  }
  return problems.length === 0;
}

/* -------------------------------- main ------------------------------- */

// Print every distinct shape the generator produces (debug helper).
function printShapes() {
  for (const level of LEVELS) {
    const seen = new Map();
    for (let day = 0; day < 60 && seen.size < 12; day++) {
      const p = generatePuzzle(dateKeyForDay(day), level);
      if (!seen.has(p.shapeName)) seen.set(p.shapeName, p.mask);
    }
    console.log('\n' + level.toUpperCase() + ' — ' + seen.size + ' shapes in the first 60 days');
    for (const [name, mask] of seen) {
      console.log('\n' + name);
      console.log(mask.map((row) => row.map((cell) => (cell ? '#' : '.')).join('')).join('\n'));
    }
  }
}

function main() {
  if (process.argv.includes('--shapes')) {
    printShapes();
    return;
  }

  const started = Date.now();
  const totals = [];
  const allProblems = [];
  let uniqueOverall = true;

  console.log('QUIVER generator check — ' + DAYS + ' days x ' + LEVELS.length + ' levels\n');

  for (const level of LEVELS) {
    const cfg = CFG[level];
    const signatures = new Set();
    const shapeNames = new Set();
    let minArrows = Infinity;
    let maxArrows = -Infinity;
    let minDepth = Infinity;
    let maxDepth = -Infinity;
    let minIce = Infinity;
    let maxIce = -Infinity;
    let minTaps = Infinity;
    let maxTaps = -Infinity;

    for (let day = 0; day < DAYS; day++) {
      const key = dateKeyForDay(day);
      let first;
      let second;
      try {
        first = generatePuzzle(key, level);
        second = generatePuzzle(key, level);
      } catch (err) {
        allProblems.push('day ' + day + ' / ' + level + ': threw ' + err.message);
        continue;
      }

      if (JSON.stringify(first) !== JSON.stringify(second)) {
        allProblems.push('day ' + day + ' / ' + level + ': not deterministic');
      }

      const problems = checkPuzzle(first, cfg, level, day);
      for (const p of problems) allProblems.push(p);

      const arrows = first.arrows.length;
      const ice = first.arrows.filter((a) => a.ice).length;
      signatures.add(signature(first));
      shapeNames.add(first.shapeName);
      minArrows = Math.min(minArrows, arrows);
      maxArrows = Math.max(maxArrows, arrows);
      minDepth = Math.min(minDepth, first.depth);
      maxDepth = Math.max(maxDepth, first.depth);
      minIce = Math.min(minIce, ice);
      maxIce = Math.max(maxIce, ice);
      minTaps = Math.min(minTaps, first.parTaps);
      maxTaps = Math.max(maxTaps, first.parTaps);
    }

    const unique = signatures.size / DAYS;
    if (unique < 0.95) uniqueOverall = false;
    if (shapeNames.size < 8) {
      allProblems.push(level + ': only ' + shapeNames.size + ' distinct shapes across ' + DAYS + ' days, need at least 8');
    }
    totals.push({
      level: level,
      unique: unique,
      shapes: shapeNames.size,
      arrows: minArrows + '-' + maxArrows,
      depth: minDepth + '-' + maxDepth,
      ice: minIce + '-' + maxIce,
      taps: minTaps + '-' + maxTaps
    });

    const ok = allProblems.filter((p) => p.indexOf('/ ' + level) !== -1).length === 0;
    console.log(
      (level + '        ').slice(0, 8) +
      ' arrows ' + (minArrows + '-' + maxArrows) +
      ' | depth ' + (minDepth + '-' + maxDepth) +
      ' | ice ' + (minIce + '-' + maxIce) +
      ' | taps ' + (minTaps + '-' + maxTaps) +
      ' | shapes ' + shapeNames.size +
      ' | unique ' + Math.round(unique * 100) + '%' +
      ' | ' + (ok ? 'OK' : 'FAIL')
    );
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const totalPuzzles = DAYS * LEVELS.length;

  if (allProblems.length === 0 && uniqueOverall) {
    console.log('\nPASS — ' + totalPuzzles + ' puzzles, ' + (totalPuzzles * 2) + ' generations in ' + seconds + 's');
    console.log('Every puzzle is deterministic, in-range, inside its shape, non-overlapping, ice-correct, solvable.');
  } else {
    console.log('\nFAILED — ' + allProblems.length + ' problem(s)');
    for (const p of allProblems.slice(0, 25)) console.log('  • ' + p);
    if (allProblems.length > 25) console.log('  … ' + (allProblems.length - 25) + ' more');
    if (!uniqueOverall) console.log('  • uniqueness below 95%');
    process.exitCode = 1;
  }

  if (!checkLevels()) process.exitCode = 1;
}

main();
