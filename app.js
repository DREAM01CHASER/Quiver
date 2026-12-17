/* QUIVER — app.js
 * One state object, one render pass, vanilla JS only.
 * Sections: helpers · storage · dates · state · SVG · render · actions · modals · tutorial · boot
 */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var PREFIX = 'quiver:v1:';      // daily results, stats, tutorial, progress
  var PREFIX2 = 'quiver:v2:';     // levels progress + in-progress level board
  var MODES = ['levels', 'daily'];
  var DAILY_LEVEL = 'medium';     // the Daily uses the old Medium board
  var DAILY_HINTS = 3;
  var COLOURS = ['#ff6b6b', '#ffb84d', '#4de3b0', '#4dc4ff', '#a78bfa', '#ff7ad9'];
  var ICE_COLOUR = '#bfeaff';
  var CELL = 64;
  var PAD = 28;
  var DIRS = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var gen = window.QuiverGen || null;
  // auth.js hands its API over once through a hidden, non-enumerable slot; we
  // capture it here and remove it, so the game never publishes a callable
  // leaderboard API on window. This is the only reference app.js keeps.
  var auth = (function () {
    var api = window.__quiverAuth || null;
    try { delete window.__quiverAuth; } catch (e) { /* ignore */ }
    if (window.__quiverAuth) { try { window.__quiverAuth = null; } catch (e2) { /* ignore */ } }
    return api;
  })();

  /* ------------------------------ elements ----------------------------- */

  function $(id) { return document.getElementById(id); }

  var el = {
    board: $('board'), badge: $('board-badge'), puzzleNo: $('puzzle-no'),
    shape: $('shape-label'), arrowsLeft: $('arrows-left'), mistakes: $('mistakes'), combo: $('combo'),
    tabs: $('tab-levels').parentNode, dayNote: $('day-note'),
    archiveBar: $('archive-bar'), archiveLabel: $('archive-label'),
    hintLabel: $('hint-label'), undo: $('btn-undo'), hint: $('btn-hint'),
    toast: $('toast'), toastText: $('toast-text'), toastAction: $('toast-action'),
    confetti: $('confetti'), countdown: $('countdown'), countdownLine: $('countdown-line')
  };

  /* ------------------------------ helpers ------------------------------ */

  function svgNode(name, attrs) {
    var node = document.createElementNS(SVG_NS, name);
    if (attrs) Object.keys(attrs).forEach(function (k) { node.setAttribute(k, attrs[k]); });
    return node;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function vibrate(ms) {
    try {
      // navigator.vibrate() logs a console warning when there was no user gesture.
      var acted = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
      if (acted && navigator.vibrate) navigator.vibrate(ms);
    } catch (e) { /* ignore */ }
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function closestArrow(node) {
    while (node && node !== el.board) {
      if (node.classList && node.classList.contains('arrow')) return node;
      node = node.parentNode;
    }
    return null;
  }

  function delta(dir) { return DIRS[dir] || [0, 1]; }

  /* ------------------------------ storage ------------------------------ */

  // Every localStorage read/write goes through these, inside try/catch.
  function rawGet(prefix, key, fallback) {
    try {
      var raw = window.localStorage.getItem(prefix + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) { return fallback; }
  }

  function rawSet(prefix, key, value) {
    try { window.localStorage.setItem(prefix + key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }

  function rawRemove(prefix, key) {
    try { window.localStorage.removeItem(prefix + key); } catch (e) { /* ignore */ }
  }

  function storeGet(key, fallback) { return rawGet(PREFIX, key, fallback); }
  function storeSet(key, value) { rawSet(PREFIX, key, value); }
  function storeRemove(key) { rawRemove(PREFIX, key); }

  function v2Get(key, fallback) { return rawGet(PREFIX2, key, fallback); }
  function v2Set(key, value) { rawSet(PREFIX2, key, value); }
  function v2Remove(key) { rawRemove(PREFIX2, key); }

  // Per-visit sessionStorage helpers (used only for the name-gate skip flag).
  function sessionGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (e) { return null; }
  }
  function sessionSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (e) { /* private mode */ }
  }
  function sessionRemove(key) {
    try { window.sessionStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  function getResults() {
    var r = storeGet('results', {});
    return r && typeof r === 'object' ? r : {};
  }

  function getStats() {
    var s = storeGet('stats', {});
    if (!s || typeof s !== 'object') s = {};
    return {
      played: s.played | 0, solved: s.solved | 0,
      streak: s.streak | 0, best: s.best | 0,
      lastSolved: s.lastSolved || '', starsSum: s.starsSum | 0, starsCount: s.starsCount | 0
    };
  }

  function saveStats(s) { storeSet('stats', s); }

  /* ------------------------- levels progress --------------------------- */

  // quiver:v2:levels = { highest: 0, stars: { "1": 3, "2": 2, ... } }
  // `highest` is the highest level completed (0 = none). Only the next level
  // beyond it (highest + 1) is unlocked.
  //
  // Browser storage is user-editable, so everything read from it is treated as
  // untrusted: the value is rebuilt from scratch on every read, and anything
  // impossible resets the whole record to zero.

  /* progress-validation:start
   * Pure on purpose: check-progress.js runs exactly this block in Node.
   * No DOM access: `storage` is passed in, or defaults to window.localStorage. */
  var MAX_LEVEL = 500;
  var LEVELS_KEY = 'quiver:v2:levels';   // must stay PREFIX2 + 'levels' in app.js

  function emptyProgress() { return { highest: 0, stars: {} }; }

  function isWholeNumber(n) {
    return typeof n === 'number' && isFinite(n) && Math.floor(n) === n;
  }

  // Only canonical positive integer keys like "1" (never "01", "1.0", " 1").
  function isLevelKey(key) {
    return typeof key === 'string' && /^[1-9][0-9]*$/.test(key);
  }

  // Turns any value into { highest, stars } that obeys every rule:
  //   highest is an integer 0..MAX_LEVEL
  //   stars only has keys 1..highest with integer values 1..3
  //   highest equals the largest star key (0 when there are none)
  function cleanLevelProgress(raw) {
    var out = emptyProgress();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    var rawStars = raw.stars;
    if (!rawStars || typeof rawStars !== 'object' || Array.isArray(rawStars)) return out;
    if (!isWholeNumber(raw.highest) || raw.highest < 0 || raw.highest > MAX_LEVEL) return out;

    var keys = Object.keys(rawStars);
    if (keys.length > MAX_LEVEL) return out;

    var highest = raw.highest;
    var stars = {};
    var maxKey = 0;
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (!isLevelKey(key)) continue;
      var level = Number(key);
      var value = rawStars[key];
      if (level > highest) continue;
      if (!isWholeNumber(value) || value < 1 || value > 3) continue;
      stars[key] = value;
      if (level > maxKey) maxKey = level;
    }
    // A star entry only exists for a level that was finished, so the highest
    // finished level is the largest starred level — never more than that.
    out.highest = maxKey;
    out.stars = stars;
    return out;
  }

  // Storage-backed read. `storage` is anything with getItem/setItem
  // (window.localStorage in the game, a fake in check-progress.js).
  function readLevelProgress(storage) {
    var raw = null;
    var text = null;
    if (storage && typeof storage.getItem === 'function') {
      try { text = storage.getItem(LEVELS_KEY); } catch (e) { text = null; }
      try { raw = text === null ? null : JSON.parse(text); } catch (e2) { raw = null; }
    }
    var clean = cleanLevelProgress(raw);
    if (storage && typeof storage.setItem === 'function') {
      try {
        var out = JSON.stringify(clean);
        if (text !== out) storage.setItem(LEVELS_KEY, out);
      } catch (e3) { /* private mode: keep playing with the clean value */ }
    }
    return clean;
  }

  function getLevelProgress(storage) {
    if (arguments.length === 0) {
      try { storage = window.localStorage; } catch (e) { storage = null; }
    }
    return readLevelProgress(storage);
  }
  /* progress-validation:end */

  function saveLevelProgress(p) {
    var clean = cleanLevelProgress(p);
    v2Set('levels', clean);
    return clean;
  }

  function levelStars(n) {
    var p = getLevelProgress();
    return p.stars[String(n)] | 0;
  }

  function maxUnlocked() {
    var p = getLevelProgress();
    return Math.min(MAX_LEVEL, p.highest + 1);
  }

  /* ------------------------------ dates ------------------------------- */

  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function dateKeyForNumber(n) {
    var ms = Date.UTC(2026, 11, 13) + (n - 1) * 86400000;
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function prettyDate(dateKey) {
    var p = String(dateKey).split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    var wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
    var mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
    return wd + ' ' + d.getUTCDate() + ' ' + mo;
  }

  function paddedNumber(dateKey) {
    try { return gen.puzzleNumber(dateKey); } catch (e) { return 1; }
  }

  /* ------------------------------- results ----------------------------- */

  function getDayResults(dateKey) {
    var r = getResults()[dateKey];
    return r && typeof r === 'object' ? r : {};
  }

  function dailyResult(dateKey) {
    var day = getDayResults(dateKey);
    return day && day[DAILY_LEVEL] && typeof day[DAILY_LEVEL] === 'object' ? day[DAILY_LEVEL] : null;
  }

  /* -------------------------------- state ------------------------------ */

  var state = {
    mode: 'levels',         // 'levels' | 'daily'
    today: todayKey(),
    dateKey: '',            // only used by the Daily
    levelNum: 1,
    puzzle: null,
    removed: new Set(),
    cracked: new Set(),
    mistakes: 0,
    taps: 0,
    hintCount: 0,
    hintUsed: false,
    tapLog: [],
    history: [],
    combo: 0,
    comboTimer: null,
    lastLaunchAt: 0,
    hintId: null,
    hintTimer: null,
    enterAnim: false,   // UI only: pop arrows in once on a freshly loaded board
    done: false,
    counted: false,
    archive: false
  };

  /* --------------------------- leaderboard state ----------------------- */

  var LB_TTL = 20000;                                   // leaderboard cache: 20 seconds
  var RANKS_REFRESH_MS = 30000;                         // auto-refresh while Ranks is open
  var GATE_SKIP_KEY = 'quiver:v2:gate-skipped';         // sessionStorage: skip is for this visit only
  var FRIENDLY_LB = 'Could not reach the leaderboard. Try again.';   // mirrors auth.js FRIENDLY
  var authUser = null;          // Supabase user for the valid saved player, or null
  var authChecked = false;
  var leaderboard = { cache: null, at: 0, seq: 0, timer: null };
  var rankInfo = { row: null, loading: false, seq: 0 };  // my rank/stars/level for the chip
  var gate = { open: false, busy: false, failures: 0, skipUnlocked: false, deleted: false, checking: false };
  var resultRankCtx = null;     // rank delta shown in the level-complete modal
  var deleteBusy = false;
  var playerEpoch = 0;
  var downToastAt = 0;
  var syncState = { inFlight: false, pending: false, timer: null, lastFailAt: 0, promise: null };
  var winSync = Promise.resolve(false);   // the upload started by the last level win
  // What the server last confirmed for this player. Read from the RPC rows only;
  // a single sync may claim at most one new level and three new stars.
  var serverProgress = { level: 0, stars: 0, known: false };
  var MAX_LEVEL_GAIN = 1;
  var MAX_STAR_GAIN = 3;
  var TOLERANCE_LEVELS = 1;
  var TOLERANCE_STARS = 3;
  var gateCheckTimer = null;

  /* -------------------------- colour helpers --------------------------- */

  function hexToRgb(hex) {
    var h = String(hex).replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  // Mix a hex colour toward `target` (an [r,g,b] array) by `amount` 0..1.
  function mixHex(hex, target, amount) {
    var c = hexToRgb(hex);
    return '#' + c.map(function (v, i) {
      var s = Math.round(v + (target[i] - v) * amount).toString(16);
      return s.length < 2 ? '0' + s : s;
    }).join('');
  }

  function aliveArrows() {
    if (!state.puzzle) return [];
    return state.puzzle.arrows.filter(function (a) { return !state.removed.has(a.id); });
  }

  function findArrow(id) {
    if (!state.puzzle) return null;
    for (var i = 0; i < state.puzzle.arrows.length; i++) {
      if (state.puzzle.arrows[i].id === id) return state.puzzle.arrows[i];
    }
    return null;
  }

  function arrowCells(a) {
    var d = delta(a.dir), out = [];
    for (var i = 0; i < a.len; i++) out.push([a.r + d[0] * i, a.c + d[1] * i]);
    return out;
  }

  function pathCells(a, rows, cols) {
    var d = delta(a.dir), hr = a.r + d[0] * (a.len - 1), hc = a.c + d[1] * (a.len - 1);
    var out = [], r = hr + d[0], c = hc + d[1];
    while (r >= 0 && r < rows && c >= 0 && c < cols) { out.push([r, c]); r += d[0]; c += d[1]; }
    return out;
  }

  function occupancy(alive) {
    var map = {};
    alive.forEach(function (a) {
      arrowCells(a).forEach(function (cell) { map[cell[0] + ':' + cell[1]] = a.id; });
    });
    return map;
  }

  function blockersFor(alive, arrow, rows, cols) {
    var occ = occupancy(alive), out = [];
    pathCells(arrow, rows, cols).forEach(function (cell) {
      var id = occ[cell[0] + ':' + cell[1]];
      if (id !== undefined && id !== arrow.id && out.indexOf(id) === -1) out.push(id);
    });
    return out;
  }

  function blockersOf(arrow) {
    if (!state.puzzle) return [];
    return blockersFor(aliveArrows(), arrow, state.puzzle.rows, state.puzzle.cols);
  }

  function freeIds() {
    return aliveArrows().filter(function (a) { return blockersOf(a).length === 0; }).map(function (a) { return a.id; });
  }

  function starsFor(mistakes) {
    if (mistakes <= 1) return 3;
    if (mistakes <= 3) return 2;
    return 1;
  }

  function hintsLeft() {
    if (state.mode === 'levels' && state.levelNum <= 10) return Infinity;
    var max = state.mode === 'levels' ? 3 : DAILY_HINTS;
    return Math.max(0, max - state.hintCount);
  }

  /* --------------------------- progress & results ---------------------- */

  function progressKey(dateKey) { return 'progress:' + dateKey + ':' + DAILY_LEVEL; }

  function snapshot() {
    return {
      removed: Array.from(state.removed),
      cracked: Array.from(state.cracked),
      mistakes: state.mistakes,
      taps: state.taps,
      hintCount: state.hintCount,
      hintUsed: state.hintUsed,
      tapLog: state.tapLog.slice(-200),
      counted: state.counted
    };
  }

  // Levels mode keeps one in-progress board in quiver:v2:level-progress;
  // the Daily keeps the old per-date key so old saves still resume.
  function saveProgress() {
    if (!state.puzzle) return;
    if (state.mode === 'levels') {
      if (state.done) { v2Remove('level-progress'); return; }
      var data = snapshot();
      data.level = state.levelNum;
      v2Set('level-progress', data);
      return;
    }
    var key = progressKey(state.dateKey);
    if (state.done) { storeRemove(key); return; }
    storeSet(key, snapshot());
  }

  function applyProgress(prog) {
    if (!prog || typeof prog !== 'object') return false;
    var ids = new Set(state.puzzle.arrows.map(function (a) { return a.id; }));
    state.removed = new Set((prog.removed || []).filter(function (id) { return ids.has(id); }));
    state.cracked = new Set((prog.cracked || []).filter(function (id) { return ids.has(id) && !state.removed.has(id); }));
    state.mistakes = Math.max(0, prog.mistakes | 0);
    state.taps = Math.max(0, prog.taps | 0);
    state.hintCount = Math.max(0, prog.hintCount | 0);
    state.hintUsed = !!prog.hintUsed;
    state.tapLog = Array.isArray(prog.tapLog) ? prog.tapLog.slice(-200) : [];
    state.counted = !!prog.counted;
    return true;
  }

  function restoreProgress() {
    if (state.mode === 'levels') {
      var lp = v2Get('level-progress', null);
      if (!lp || typeof lp !== 'object' || (lp.level | 0) !== state.levelNum) return false;
      return applyProgress(lp);
    }
    return applyProgress(storeGet(progressKey(state.dateKey), null));
  }

  function markStarted() {
    if (state.counted) return;
    state.counted = true;
    saveProgress();
  }

  // First solve of today's Daily updates the streak and best; replays and
  // archive days never touch the streak.
  function saveDailyResult() {
    var results = getResults();
    var day = results[state.dateKey] && typeof results[state.dateKey] === 'object' ? results[state.dateKey] : {};
    var first = !day[DAILY_LEVEL];
    var result = {
      stars: starsFor(state.mistakes),
      mistakes: state.mistakes,
      hints: state.hintCount,
      taps: state.taps,
      shape: state.puzzle.shapeName,
      at: Date.now()
    };
    if (first) day[DAILY_LEVEL] = result;
    results[state.dateKey] = day;
    storeSet('results', results);

    if (first) {
      var stats = getStats();
      stats.solved += 1;
      stats.starsSum += result.stars;
      stats.starsCount += 1;
      if (state.dateKey === state.today && stats.lastSolved !== state.dateKey) {
        var y = new Date();
        y.setDate(y.getDate() - 1);
        var yesterday = y.getFullYear() + '-' + pad2(y.getMonth() + 1) + '-' + pad2(y.getDate());
        stats.streak = stats.lastSolved === yesterday ? stats.streak + 1 : 1;
        stats.lastSolved = state.dateKey;
        stats.best = Math.max(stats.best, stats.streak);
      }
      saveStats(stats);
    }
    return result;
  }

  // Levels are always replayable; the best star count for a level is kept
  // and completing a new level unlocks the next one.
  function recordLevelWin() {
    var prog = getLevelProgress();
    var stars = starsFor(state.mistakes);
    var key = String(state.levelNum);
    var before = prog.stars[key] | 0;
    if (stars > before) prog.stars[key] = stars;
    if (state.levelNum > prog.highest) prog.highest = state.levelNum;
    saveLevelProgress(prog);
    // The one and only win-path upload.
    winSync = syncProgress();
    return stars;
  }

  /* -------------------------------- SVG -------------------------------- */

  function metrics() {
    return { cell: CELL, pad: PAD, w: state.puzzle.cols * CELL + PAD * 2, h: state.puzzle.rows * CELL + PAD * 2 };
  }

  // Vertical gradients use board user space so they also work on thin
  // strokes (a zero-height bounding box breaks objectBoundingBox gradients
  // on horizontal lines). Top of the board = lighter, bottom = darker.
  function buildDefs(ns, m) {
    var defs = svgNode('defs');

    function vGrad(id, stops) {
      var g = svgNode('linearGradient', {
        id: ns + '-' + id, gradientUnits: 'userSpaceOnUse',
        x1: 0, y1: 0, x2: 0, y2: m.h
      });
      stops.forEach(function (s) { g.appendChild(svgNode('stop', { offset: s[0], 'stop-color': s[1] })); });
      defs.appendChild(g);
    }

    COLOURS.forEach(function (colour, i) {
      vGrad('grad-' + i, [
        [0, mixHex(colour, [255, 255, 255], 0.5)],
        [0.52, colour],
        [1, mixHex(colour, [6, 8, 24], 0.42)]
      ]);
    });
    vGrad('grad-ice', [[0, '#ffffff'], [0.45, '#d9f3ff'], [1, '#8bc6e6']]);

    // Tile gradients live on rects, so objectBoundingBox is fine here.
    var tile = svgNode('linearGradient', { id: ns + '-tile', x1: 0, y1: 0, x2: 0, y2: 1 });
    [[0, '#303b74'], [0.55, '#232d5c'], [1, '#1a2149']].forEach(function (s) {
      tile.appendChild(svgNode('stop', { offset: s[0], 'stop-color': s[1] }));
    });
    defs.appendChild(tile);

    var outline = svgNode('linearGradient', { id: ns + '-outline', x1: 0, y1: 0, x2: 1, y2: 1 });
    [[0, '#b3ffec'], [0.5, '#6ff0d0'], [1, '#5bc8ff']].forEach(function (s) {
      outline.appendChild(svgNode('stop', { offset: s[0], 'stop-color': s[1] }));
    });
    defs.appendChild(outline);
    return defs;
  }

  function arrowLabel(a) {
    var dir = { U: 'up', D: 'down', L: 'left', R: 'right' }[a.dir] || 'right';
    return 'Arrow ' + (a.id + 1) + ', pointing ' + dir + ', ' + a.len + (a.len > 1 ? ' cells' : ' cell') + (a.ice ? ', ice' : '');
  }

  // Outline around every cell inside the mask: edges that touch a cell
  // outside the shape (or the grid border).
  function shapeOutlinePath(p, m) {
    var inset = 1.5, seg = [];
    for (var r = 0; r < p.rows; r++) {
      for (var c = 0; c < p.cols; c++) {
        if (!p.mask[r][c]) continue;
        var x0 = m.pad + c * m.cell + inset, y0 = m.pad + r * m.cell + inset;
        var x1 = m.pad + (c + 1) * m.cell - inset, y1 = m.pad + (r + 1) * m.cell - inset;
        if (r === 0 || !p.mask[r - 1][c]) seg.push('M' + x0 + ' ' + y0 + 'L' + x1 + ' ' + y0);
        if (r === p.rows - 1 || !p.mask[r + 1][c]) seg.push('M' + x0 + ' ' + y1 + 'L' + x1 + ' ' + y1);
        if (c === 0 || !p.mask[r][c - 1]) seg.push('M' + x0 + ' ' + y0 + 'L' + x0 + ' ' + y1);
        if (c === p.cols - 1 || !p.mask[r][c + 1]) seg.push('M' + x1 + ' ' + y0 + 'L' + x1 + ' ' + y1);
      }
    }
    return seg.join(' ');
  }

  // Six-armed snowflake with little branches, drawn as one path.
  function flakePath(cx, cy, r) {
    var out = [];
    for (var k = 0; k < 6; k++) {
      var a = (Math.PI / 3) * k - Math.PI / 2;
      var ux = Math.cos(a), uy = Math.sin(a);
      out.push('M' + (cx + ux * r * 0.1).toFixed(2) + ' ' + (cy + uy * r * 0.1).toFixed(2) +
        'L' + (cx + ux * r).toFixed(2) + ' ' + (cy + uy * r).toFixed(2));
      var bx = cx + ux * r * 0.6, by = cy + uy * r * 0.6;
      for (var s = -1; s <= 1; s += 2) {
        var ba = a + s * 0.95;
        out.push('M' + bx.toFixed(2) + ' ' + by.toFixed(2) +
          'L' + (bx + Math.cos(ba) * r * 0.36).toFixed(2) + ' ' + (by + Math.sin(ba) * r * 0.36).toFixed(2));
      }
    }
    return out.join('');
  }

  // Jagged crack with two branches running across the whole arrow.
  function crackPaths(tx, ty, dc, dr, C, len, px, py) {
    var L = (len - 1) + 0.72;
    function pt(f, o) {
      return [(tx + dc * L * C * f + px * o * C).toFixed(2), (ty + dr * L * C * f + py * o * C).toFixed(2)];
    }
    var spine = [[0.02, 0.08], [0.27, -0.2], [0.54, 0.17], [0.78, -0.14], [0.92, 0.04]];
    var d = 'M' + spine.map(function (s) { return pt(s[0], s[1]).join(' '); }).join('L');
    d += 'M' + pt(0.27, -0.2).join(' ') + 'L' + pt(0.36, -0.42).join(' ');
    d += 'M' + pt(0.54, 0.17).join(' ') + 'L' + pt(0.62, 0.36).join(' ');
    return d;
  }

  // One arrow design for every length: rounded shaft + clear head, gradient
  // fill, top highlight and a soft vector glow (no SVG filters). A length-1
  // arrow is simply a short shaft stub + head.
  function drawArrow(a, m, ns, opts) {
    var d = delta(a.dir), dr = d[0], dc = d[1];
    var C = m.cell;
    var idx = a.id % COLOURS.length;
    var colour = a.ice ? ICE_COLOUR : COLOURS[idx];
    var grad = 'url(#' + ns + '-grad-' + (a.ice ? 'ice' : idx) + ')';

    var tailX = m.pad + a.c * C + C / 2;
    var tailY = m.pad + a.r * C + C / 2;
    var hx = tailX + dc * (a.len - 1) * C;
    var hy = tailY + dr * (a.len - 1) * C;
    var px = -dr, py = dc;                 // perpendicular to the arrow

    var tipX = hx + dc * C * 0.38, tipY = hy + dr * C * 0.38;
    var baseX = hx - dc * C * 0.18, baseY = hy - dr * C * 0.18;
    var half = C * 0.36;
    var w1x = baseX + px * half, w1y = baseY + py * half;
    var w2x = baseX - px * half, w2y = baseY - py * half;
    var tailEndX = tailX - dc * C * 0.34, tailEndY = tailY - dr * C * 0.34;
    var shaftEndX = baseX + dc * C * 0.06, shaftEndY = baseY + dr * C * 0.06;

    var cls = 'arrow' + (a.ice ? ' arrow--ice' : '');
    if (opts.enter) cls += ' enter';
    var attrs = { class: cls, 'data-id': a.id, role: 'button', 'aria-label': arrowLabel(a) };
    if (opts.enter) attrs.style = '--i:' + (opts.order || 0);
    if (opts.interactive !== false) attrs.tabindex = '0';
    var g = svgNode('g', attrs);

    // Generous invisible hit area (helps thumbs on a 9x9 grid).
    if (a.len === 1) {
      g.appendChild(svgNode('circle', { cx: tailX, cy: tailY, r: C * 0.47, fill: '#000', 'fill-opacity': '0.001', stroke: 'none' }));
    } else {
      g.appendChild(svgNode('line', {
        x1: tailX, y1: tailY, x2: hx, y2: hy,
        stroke: '#000', 'stroke-opacity': '0.001', 'stroke-width': C * 0.86, 'stroke-linecap': 'round'
      }));
    }

    // Soft coloured glow: a wide translucent shaft + head silhouette.
    var glow = svgNode('g', { class: 'a-glow', 'aria-hidden': 'true' });
    glow.appendChild(svgNode('line', {
      x1: tailEndX, y1: tailEndY, x2: shaftEndX, y2: shaftEndY,
      stroke: colour, 'stroke-opacity': '0.13', 'stroke-width': C * 0.52, 'stroke-linecap': 'round'
    }));
    var gs = 1.26;
    glow.appendChild(svgNode('polygon', {
      points: [
        (hx + (tipX - hx) * gs) + ',' + (hy + (tipY - hy) * gs),
        (hx + (w1x - hx) * gs) + ',' + (hy + (w1y - hy) * gs),
        (hx + (w2x - hx) * gs) + ',' + (hy + (w2y - hy) * gs)
      ].join(' '),
      fill: colour, 'fill-opacity': '0.16'
    }));
    g.appendChild(glow);

    // Rounded shaft (every arrow has one, even length 1).
    g.appendChild(svgNode('line', {
      x1: tailEndX, y1: tailEndY, x2: shaftEndX, y2: shaftEndY,
      stroke: grad, 'stroke-width': C * 0.23, 'stroke-linecap': 'round', class: 'a-shaft'
    }));

    // Thin lighter edge running along the top side of the shaft.
    var ox = dc !== 0 ? 0 : -C * 0.068, oy = dc !== 0 ? -C * 0.068 : 0;
    g.appendChild(svgNode('line', {
      x1: tailEndX + dc * C * 0.08 + ox, y1: tailEndY + dr * C * 0.08 + oy,
      x2: shaftEndX - dc * C * 0.06 + ox, y2: shaftEndY - dr * C * 0.06 + oy,
      stroke: '#ffffff', 'stroke-opacity': '0.48', 'stroke-width': C * 0.055, 'stroke-linecap': 'round', class: 'a-hi'
    }));

    // Arrowhead: gradient fill + a soft dark rim so it reads at any size.
    g.appendChild(svgNode('polygon', {
      points: [tipX, tipY, w1x, w1y, w2x, w2y].reduce(function (acc, v, i) {
        return acc + (i % 2 ? ',' : (i ? ' ' : '')) + v.toFixed(2);
      }, ''),
      fill: grad, stroke: 'rgba(6, 8, 24, 0.38)', 'stroke-width': 1, 'stroke-linejoin': 'round', class: 'a-head'
    }));

    // Glossy facet on the upper edge of the head.
    var topW = (w1y < w2y || (w1y === w2y && w1x < w2x)) ? [w1x, w1y] : [w2x, w2y];
    g.appendChild(svgNode('polygon', {
      points: [
        tipX.toFixed(2) + ',' + tipY.toFixed(2),
        (tipX + (topW[0] - tipX) * 0.58).toFixed(2) + ',' + (tipY + (topW[1] - tipY) * 0.58).toFixed(2),
        (tipX + (baseX - tipX) * 0.55).toFixed(2) + ',' + (tipY + (baseY - tipY) * 0.55).toFixed(2)
      ].join(' '),
      fill: '#ffffff', 'fill-opacity': '0.3', class: 'a-head-hi'
    }));

    if (a.ice) {
      // Frosted snowflake sits on the shaft near the tail (or on the stub).
      var fcx, fcy, fr;
      if (a.len > 1) {
        fcx = tailX + dc * C * 0.28; fcy = tailY + dr * C * 0.28; fr = C * 0.145;
      } else {
        fcx = tailX - dc * C * 0.23; fcy = tailY - dr * C * 0.23; fr = C * 0.108;
      }
      var fd = flakePath(fcx, fcy, fr);
      g.appendChild(svgNode('path', {
        d: fd, fill: 'none', stroke: '#17324d', 'stroke-opacity': '0.55',
        'stroke-width': C * 0.085, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ice-flake-shadow'
      }));
      g.appendChild(svgNode('path', {
        d: fd, fill: 'none', stroke: '#ffffff', 'stroke-opacity': '0.96',
        'stroke-width': C * 0.042, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ice-flake'
      }));

      if (opts.cracked && opts.cracked.has(a.id)) {
        var cd = crackPaths(tailX, tailY, dc, dr, C, a.len, px, py);
        g.appendChild(svgNode('path', {
          d: cd, fill: 'none', stroke: '#0f2c47', 'stroke-opacity': '0.9',
          'stroke-width': C * 0.062, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ice-crack'
        }));
        g.appendChild(svgNode('path', {
          d: cd, fill: 'none', stroke: '#ffffff', 'stroke-opacity': '0.7',
          transform: 'translate(' + (-C * 0.018) + ' ' + (-C * 0.018) + ')',
          'stroke-width': C * 0.026, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ice-crack-hi'
        }));
      }
    }

    // Keyboard focus ring around the arrow's cells.
    var fx = Math.min(tailX, hx) - C * 0.44, fy = Math.min(tailY, hy) - C * 0.44;
    g.appendChild(svgNode('rect', {
      x: fx.toFixed(2), y: fy.toFixed(2),
      width: (Math.abs(hx - tailX) + C * 0.88).toFixed(2), height: (Math.abs(hy - tailY) + C * 0.88).toFixed(2),
      rx: 12, class: 'focus-ring'
    }));

    if (opts.hintId === a.id) {
      var minR = Math.min(a.r, a.r + dr * (a.len - 1));
      var maxR = Math.max(a.r, a.r + dr * (a.len - 1));
      var minC = Math.min(a.c, a.c + dc * (a.len - 1));
      var maxC = Math.max(a.c, a.c + dc * (a.len - 1));
      g.appendChild(svgNode('rect', {
        x: m.pad + minC * m.cell + 2, y: m.pad + minR * m.cell + 2,
        width: (maxC - minC + 1) * m.cell - 4, height: (maxR - minR + 1) * m.cell - 4,
        rx: 13, class: 'hint-ring'
      }));
    }
    return g;
  }

  function buildSvgFor(p, removed, cracked, hintId, interactive, label, extra) {
    var m = { cell: CELL, pad: PAD, w: p.cols * CELL + PAD * 2, h: p.rows * CELL + PAD * 2 };
    var ns = 'q';
    var alive = p.arrows.filter(function (a) { return !removed.has(a.id); });
    var svg = svgNode('svg', {
      viewBox: '0 0 ' + m.w + ' ' + m.h,
      class: 'board-svg',
      role: 'img',
      'aria-label': (label || 'Puzzle board') + ', ' + p.shapeName + ', ' + alive.length + ' arrows left.'
    });
    var title = svgNode('title');
    title.textContent = p.shapeName + ' — ' + alive.length + ' arrows left';
    svg.appendChild(title);
    svg.appendChild(buildDefs(ns, m));

    // Board cells: flat dark squares outside the shape, raised bevel tiles inside.
    var offs = svgNode('g', { class: 'tiles-off', 'aria-hidden': 'true' });
    var tiles = svgNode('g', { class: 'tiles', 'aria-hidden': 'true' });
    for (var r = 0; r < p.rows; r++) {
      for (var c = 0; c < p.cols; c++) {
        var tx = m.pad + c * m.cell + 3, ty = m.pad + r * m.cell + 3, ts = m.cell - 6;
        if (!p.mask[r][c]) {
          offs.appendChild(svgNode('rect', { x: tx, y: ty, width: ts, height: ts, rx: 11, class: 'tile-off' }));
          continue;
        }
        tiles.appendChild(svgNode('rect', {
          x: tx, y: ty, width: ts, height: ts, rx: 11, class: 'tile', fill: 'url(#' + ns + '-tile)'
        }));
        // Thin top bevel highlight gives the soft raised feel.
        tiles.appendChild(svgNode('rect', {
          x: tx + 9, y: ty + 3, width: ts - 18, height: 2.4, rx: 1.2, class: 'tile-hi'
        }));
      }
    }
    svg.appendChild(offs);
    svg.appendChild(tiles);

    // Lit outline tracing the shape.
    var outlineD = shapeOutlinePath(p, m);
    if (outlineD) {
      svg.appendChild(svgNode('path', { d: outlineD, class: 'shape-glow', 'stroke-width': 15, 'stroke-opacity': 0.15 }));
      svg.appendChild(svgNode('path', {
        d: outlineD, class: 'shape-line', stroke: 'url(#' + ns + '-outline)', 'stroke-width': 4.5
      }));
    }

    var opts = {
      cracked: cracked, hintId: hintId, interactive: interactive !== false,
      enter: !!(extra && extra.enter), order: 0
    };
    var hinted = null, hintedOrder = 0, order = 0;
    alive.forEach(function (a) {
      opts.order = order++;
      if (a.id === hintId) { hinted = a; hintedOrder = opts.order; return; }
      svg.appendChild(drawArrow(a, m, ns, opts));
    });
    // Draw the hinted arrow last so its pulsing ring sits on top.
    if (hinted) { opts.order = hintedOrder; svg.appendChild(drawArrow(hinted, m, ns, opts)); }
    return svg;
  }

  function buildBoardSvg(enter) {
    var label = state.mode === 'levels' ? 'Level ' + state.levelNum + ' board' : 'Daily board';
    return buildSvgFor(state.puzzle, state.removed, state.cracked, state.hintId, true, label, { enter: enter });
  }

  /* ------------------------------- render ------------------------------ */

  function renderBoard() {
    clear(el.board);
    if (!state.puzzle) return;
    var enter = state.enterAnim && !reduceMotion;
    state.enterAnim = false;          // only the first render of a board pops in
    el.board.appendChild(buildBoardSvg(enter));
    if (enter) {
      var popped = el.board.querySelectorAll('g.arrow.enter');
      var ms = popped.length * 60 + 420;
      setTimeout(function () {
        Array.prototype.forEach.call(popped, function (g) { g.classList.remove('enter'); });
      }, ms);
    }
    if (state.done) {
      var stars = state.mode === 'levels'
        ? levelStars(state.levelNum) || starsFor(state.mistakes)
        : (dailyResult(state.dateKey) ? dailyResult(state.dateKey).stars : starsFor(state.mistakes));
      el.badge.hidden = false;
      el.badge.textContent = 'Solved ' + '★'.repeat(stars);
    } else {
      el.badge.hidden = true;
    }
  }

  function renderInfo() {
    if (!state.puzzle) return;
    el.shape.textContent = state.puzzle.shapeName;
    el.arrowsLeft.textContent = 'Arrows left: ' + aliveArrows().length;
    el.mistakes.textContent = 'Oops: ' + state.mistakes;
    if (state.combo >= 2) {
      el.combo.textContent = 'x' + state.combo;
      el.combo.classList.remove('pop');
      void el.combo.offsetWidth;
      el.combo.classList.add('pop');
    } else {
      el.combo.textContent = '';
      el.combo.classList.remove('pop');
    }
  }

  function renderTabs() {
    MODES.forEach(function (mode) {
      var btn = $('tab-' + mode);
      if (!btn) return;
      btn.classList.toggle('is-active', state.mode === mode);
      btn.setAttribute('aria-selected', state.mode === mode ? 'true' : 'false');
    });
    var arch = $('btn-archive');
    if (arch) arch.hidden = state.mode !== 'daily';
  }

  function renderHeader() {
    if (state.mode === 'levels') {
      el.puzzleNo.textContent = 'Level ' + state.levelNum;
    } else {
      el.puzzleNo.textContent = '#' + paddedNumber(state.dateKey);
    }
    el.archiveBar.hidden = !state.archive;
    if (state.archive) {
      el.archiveLabel.textContent = 'Archive · #' + paddedNumber(state.dateKey) + ' · ' + prettyDate(state.dateKey);
      el.dayNote.hidden = false;
      el.dayNote.textContent = 'Archive play doesn’t affect your streak.';
    } else {
      el.dayNote.hidden = true;
    }
  }

  function renderControls() {
    var left = hintsLeft();
    el.hintLabel.textContent = left === Infinity ? 'Hint · ∞' : 'Hint · ' + left;
    el.undo.disabled = state.done || state.history.length === 0;
    el.hint.disabled = state.done || left <= 0;
  }

  function render() {
    renderHeader();
    renderTabs();
    renderInfo();
    renderBoard();
    renderControls();
  }

  /* ------------------------------- actions ----------------------------- */

  function pushHistory() {
    state.history.push({
      removed: Array.from(state.removed),
      cracked: Array.from(state.cracked),
      taps: state.taps,
      tapLog: state.tapLog.slice()
    });
    if (state.history.length > 60) state.history.shift();
  }

  function arrowNodes(id) {
    return Array.prototype.slice.call(el.board.querySelectorAll('g.arrow[data-id="' + id + '"]'));
  }

  function clearHint() {
    state.hintId = null;
    clearTimeout(state.hintTimer);
    state.hintTimer = null;
  }

  function tapArrow(id) {
    if (gate.open) return;              // name gate blocks the board until a name is accepted
    if (!state.puzzle || state.done) return;
    var arrow = findArrow(id);
    if (!arrow || state.removed.has(id)) return;
    markStarted();
    sfxTap();
    var blockers = blockersOf(arrow);
    if (blockers.length) { doBlocked(arrow, blockers); return; }
    if (arrow.ice && !state.cracked.has(id)) { doCrack(arrow); return; }
    doLaunch(arrow);
  }

  function doBlocked(arrow, blockers) {
    state.mistakes += 1;
    state.combo = 0;
    state.tapLog.push('🟥');
    clearTimeout(state.comboTimer);
    clearHint();
    saveProgress();
    renderInfo();
    sfxBlocked();

    var d = delta(arrow.dir);
    var bumpX = d[1] * CELL * 0.13;
    var bumpY = d[0] * CELL * 0.13;
    var hit = arrowNodes(arrow.id);
    hit.forEach(function (g) {
      g.classList.remove('enter');
      g.style.setProperty('--bx', bumpX + 'px');
      g.style.setProperty('--by', bumpY + 'px');
      g.classList.add('bump', 'hit');
    });
    var blockedNodes = [];
    blockers.forEach(function (id) { blockedNodes = blockedNodes.concat(arrowNodes(id)); });
    blockedNodes.forEach(function (g) { g.classList.remove('enter'); g.classList.add('hit'); });

    setTimeout(function () {
      hit.forEach(function (g) { g.classList.remove('bump', 'hit'); });
      blockedNodes.forEach(function (g) { g.classList.remove('hit'); });
    }, 460);

    vibrate(60);
    showToast('Blocked! Try another one');
  }

  function doCrack(arrow) {
    pushHistory();
    state.cracked.add(arrow.id);
    state.taps += 1;
    state.tapLog.push('🧊');
    clearHint();
    saveProgress();
    sfxCrack();
    render();
    var g = arrowNodes(arrow.id)[0];
    if (g && !reduceMotion) {
      g.classList.add('crack-pop');
      setTimeout(function () { g.classList.remove('crack-pop'); }, 340);
    }
    showToast('Ice cracked — tap it again to fire!', null, null, 1600);
  }

  function bumpCombo() {
    var now = Date.now();
    state.combo = now - state.lastLaunchAt <= 1500 ? Math.min(state.combo + 1, 9) : 1;
    state.lastLaunchAt = now;
    clearTimeout(state.comboTimer);
    state.comboTimer = setTimeout(function () { state.combo = 0; renderInfo(); }, 1700);
  }

  function doLaunch(arrow) {
    pushHistory();
    clearHint();
    state.removed.add(arrow.id);
    state.taps += 1;
    state.tapLog.push('🟩');
    bumpCombo();
    saveProgress();
    sfxSlide();
    render();
    flightEffect(arrow);
    if (state.removed.size === state.puzzle.arrows.length) win();
  }

  function undo() {
    if (gate.open) return;
    if (!state.puzzle) return;
    if (state.done) { showToast('This board is already cleared'); return; }
    if (!state.history.length) { showToast('Nothing to undo yet'); return; }
    var snap = state.history.pop();
    state.removed = new Set(snap.removed);
    state.cracked = new Set(snap.cracked);
    state.taps = snap.taps;
    state.tapLog = snap.tapLog;
    state.combo = 0;
    clearTimeout(state.comboTimer);
    clearHint();
    saveProgress();
    render();
    showToast('Move undone');
  }

  function restartBoard() {
    if (gate.open) return;
    state.removed = new Set();
    state.cracked = new Set();
    state.mistakes = 0;
    state.taps = 0;
    state.tapLog = [];
    state.history = [];
    state.combo = 0;
    state.lastLaunchAt = 0;
    state.done = false;
    state.enterAnim = true;
    clearTimeout(state.comboTimer);
    clearHint();
    saveProgress();
    closeModal($('confirm-modal'));
    render();
    showToast('Fresh board!');
  }

  function useHint() {
    if (gate.open) return;
    if (!state.puzzle || state.done) return;
    if (hintsLeft() <= 0) { showToast('No hints left on this board'); return; }
    var free = freeIds();
    if (!free.length) return;
    markStarted();
    state.hintCount += 1;
    state.hintUsed = true;
    state.hintId = free[Math.floor(Math.random() * free.length)];
    saveProgress();
    render();
    clearTimeout(state.hintTimer);
    state.hintTimer = setTimeout(function () {
      var id = state.hintId;
      state.hintId = null;
      state.hintTimer = null;
      if (!state.done && id !== null && !state.removed.has(id)) renderBoard();
    }, 2000);
    showToast('Tap the glowing arrow', null, null, 1500);
  }

  function win() {
    state.done = true;
    resultRankCtx = null;
    if (state.mode === 'levels') {
      recordLevelWin();
      v2Remove('level-progress');
      startRankAfterLevel();   // sync + rank refresh, never blocks the result modal
    } else {
      saveDailyResult();
      storeRemove(progressKey(state.dateKey));
    }
    clearTimeout(state.comboTimer);
    clearHint();
    state.combo = 0;
    renderTabs();
    renderInfo();
    renderControls();
    sfxWin();
    if (!reduceMotion) {
      el.board.classList.add('is-won');
      setTimeout(function () { el.board.classList.remove('is-won'); }, 1800);
      confettiBurst();
    }
    setTimeout(openResult, reduceMotion ? 120 : 950);
  }

  /* -------------------------------- sound ------------------------------ */
  // Tiny WebAudio blips only (no files). The AudioContext is created lazily on
  // the first sound, i.e. after the player's first tap, and every sound is
  // kept quiet through a low master gain.

  var audio = { ctx: null, master: null, noise: null };
  var soundOn = v2Get('sound', true) !== false;   // remembered preference, default ON

  function audioCtx() {
    if (!soundOn) return null;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audio.ctx) {
        audio.ctx = new AC();
        audio.master = audio.ctx.createGain();
        audio.master.gain.value = 0.5;
        audio.master.connect(audio.ctx.destination);
      }
      if (audio.ctx.state === 'suspended' && audio.ctx.resume) {
        var p = audio.ctx.resume();
        if (p && p.catch) p.catch(function () { /* ignore */ });
      }
      return audio.ctx;
    } catch (e) { return null; }
  }

  function tone(ctx, o) {
    try {
      var t0 = ctx.currentTime + (o.at || 0);
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.f0, t0);
      if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + o.dur);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(o.vol, t0 + (o.attack || 0.012));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
      osc.connect(gain);
      gain.connect(audio.master);
      osc.start(t0);
      osc.stop(t0 + o.dur + 0.04);
    } catch (e) { /* audio is a nice-to-have */ }
  }

  function sfxTap() {
    var ctx = audioCtx();
    if (!ctx) return;
    tone(ctx, { type: 'sine', f0: 1150, f1: 780, dur: 0.045, vol: 0.014, attack: 0.004 });
  }

  function sfxSlide() {
    var ctx = audioCtx();
    if (!ctx) return;
    tone(ctx, { type: 'triangle', f0: 420, f1: 880, dur: 0.15, vol: 0.032, attack: 0.02 });
    tone(ctx, { type: 'sine', f0: 880, f1: 1320, dur: 0.09, vol: 0.016, attack: 0.008, at: 0.035 });
  }

  function sfxBlocked() {
    var ctx = audioCtx();
    if (!ctx) return;
    tone(ctx, { type: 'sine', f0: 170, f1: 78, dur: 0.16, vol: 0.07, attack: 0.006 });
    tone(ctx, { type: 'square', f0: 110, f1: 68, dur: 0.08, vol: 0.014, attack: 0.004 });
  }

  function sfxCrack() {
    var ctx = audioCtx();
    if (!ctx) return;
    try {
      if (!audio.noise) {
        var len = Math.floor(ctx.sampleRate * 0.1);
        audio.noise = ctx.createBuffer(1, len, ctx.sampleRate);
        var data = audio.noise.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      var src = ctx.createBufferSource();
      src.buffer = audio.noise;
      var hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1900;
      var g = ctx.createGain();
      var t0 = ctx.currentTime;
      g.gain.setValueAtTime(0.045, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.085);
      src.connect(hp); hp.connect(g); g.connect(audio.master);
      src.start(t0); src.stop(t0 + 0.11);
    } catch (e) { /* ignore */ }
    tone(ctx, { type: 'triangle', f0: 2100, f1: 1500, dur: 0.06, vol: 0.02, attack: 0.004 });
  }

  function sfxWin() {
    var ctx = audioCtx();
    if (!ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
      tone(ctx, { type: 'triangle', f0: f, dur: 0.3, vol: 0.034, attack: 0.012, at: i * 0.09 });
      tone(ctx, { type: 'sine', f0: f * 2, dur: 0.18, vol: 0.01, attack: 0.008, at: i * 0.09 });
    });
  }

  function sfxToggle() {
    var ctx = audioCtx();
    if (!ctx) return;
    tone(ctx, { type: 'sine', f0: 660, f1: 880, dur: 0.08, vol: 0.022, attack: 0.006 });
  }

  function renderSoundButton() {
    var btn = $('btn-sound');
    if (!btn) return;
    btn.setAttribute('aria-label', soundOn ? 'Sound on — tap to mute' : 'Sound off — tap to unmute');
    btn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
    btn.classList.toggle('is-off', !soundOn);
    var on = btn.querySelector('.icon-on');
    var off = btn.querySelector('.icon-off');
    // SVG elements don't reflect the `hidden` IDL property, so use attributes.
    if (on) { if (soundOn) on.removeAttribute('hidden'); else on.setAttribute('hidden', ''); }
    if (off) { if (soundOn) off.setAttribute('hidden', ''); else off.removeAttribute('hidden'); }
  }

  function toggleSound() {
    soundOn = !soundOn;
    v2Set('sound', soundOn);
    renderSoundButton();
    if (soundOn) sfxToggle();
    showToast(soundOn ? 'Sound on' : 'Sound off');
  }

  /* ------------------------------- effects ----------------------------- */

  function slide(node, dx, dy, duration, delay, fromOpacity) {
    if (!node.animate) {
      if (node.parentNode) node.parentNode.removeChild(node);
      return;
    }
    var anim = node.animate([
      { transform: 'translate(0px, 0px)', opacity: fromOpacity },
      { transform: 'translate(' + (dx * 0.52) + 'px,' + (dy * 0.52) + 'px)', opacity: fromOpacity, offset: 0.62 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px)', opacity: 0 }
    ], { duration: duration, delay: delay, easing: 'cubic-bezier(0.52, 0, 0.9, 0.42)', fill: 'forwards' });
    anim.onfinish = function () { if (node.parentNode) node.parentNode.removeChild(node); };
  }

  function flightEffect(arrow) {
    if (reduceMotion) return;
    var svg = el.board.querySelector('svg');
    if (!svg) return;
    var m = metrics();
    var d = delta(arrow.dir);
    var dx = d[1] * (m.w + m.cell * 2);
    var dy = d[0] * (m.h + m.cell * 2);
    var opts = { interactive: false, cracked: state.cracked, hintId: null };
    var flyer = drawArrow(arrow, m, 'q', opts);
    var ghostA = flyer.cloneNode(true);
    var ghostB = flyer.cloneNode(true);
    ghostA.classList.add('trail');
    ghostB.classList.add('trail');
    [flyer, ghostA, ghostB].forEach(function (g) {
      g.removeAttribute('data-id');
      g.removeAttribute('tabindex');
      g.removeAttribute('role');
      g.removeAttribute('aria-label');
      g.style.pointerEvents = 'none';
      svg.appendChild(g);
    });
    // Ease-in flights: the clones start together and lag slightly behind as a
    // short fading coloured trail.
    slide(ghostB, dx, dy, 470, 0, 0.14);
    slide(ghostA, dx, dy, 450, 0, 0.3);
    slide(flyer, dx, dy, 400, 0, 1);

    // Sparkle burst where the arrow used to sit.
    var cx = m.pad + (arrow.c + d[1] * (arrow.len - 1) / 2) * m.cell + m.cell / 2;
    var cy = m.pad + (arrow.r + d[0] * (arrow.len - 1) / 2) * m.cell + m.cell / 2;
    var colour = arrow.ice ? ICE_COLOUR : COLOURS[arrow.id % COLOURS.length];
    var burst = svgNode('g', { class: 'sparkles' });
    for (var i = 0; i < 8; i++) {
      var dot = svgNode('circle', {
        cx: cx, cy: cy, r: (m.cell * (i % 2 ? 0.04 : 0.058)).toFixed(2),
        fill: i % 2 ? '#ffffff' : colour
      });
      burst.appendChild(dot);
      var angle = (Math.PI * 2 * i) / 8 + 0.35;
      var dist = m.cell * (0.42 + (i % 3) * 0.15);
      dot.animate([
        { transform: 'translate(0px, 0px) scale(1.2)', opacity: 1 },
        { transform: 'translate(' + Math.cos(angle) * dist * 0.7 + 'px,' + Math.sin(angle) * dist * 0.7 + 'px) scale(0.8)', opacity: 0.9, offset: 0.55 },
        { transform: 'translate(' + Math.cos(angle) * dist + 'px,' + Math.sin(angle) * dist + 'px) scale(0.1)', opacity: 0 }
      ], { duration: 460, delay: (i % 3) * 20, easing: 'ease-out', fill: 'forwards' });
    }
    svg.appendChild(burst);
    setTimeout(function () { if (burst.parentNode) burst.parentNode.removeChild(burst); }, 900);
  }

  function confettiBurst() {
    if (reduceMotion || !el.confetti) return;
    clear(el.confetti);
    var emojis = ['🟩', '🟦', '🟪', '🟨', '🟧', '✨', '⭐', '💠', '🏹', '❄️', '🟥'];
    for (var i = 0; i < 60; i++) {
      var s = document.createElement('span');
      s.className = 'confetti-piece';
      s.textContent = emojis[i % emojis.length];
      s.style.left = (Math.random() * 100).toFixed(1) + '%';
      s.style.fontSize = (13 + Math.random() * 15).toFixed(0) + 'px';
      s.style.setProperty('--dur', (1.6 + Math.random() * 1.3).toFixed(2) + 's');
      s.style.setProperty('--delay', (Math.random() * 0.4).toFixed(2) + 's');
      s.style.setProperty('--drift', (Math.random() * 120 - 60).toFixed(0) + 'px');
      s.style.setProperty('--rot', (Math.random() * 720 - 360).toFixed(0) + 'deg');
      el.confetti.appendChild(s);
    }
    setTimeout(function () { clear(el.confetti); }, 3500);
  }

  /* -------------------------------- toast ------------------------------ */

  var toastTimer = null;
  var toastAction = null;

  function showToast(text, actionLabel, actionFn, ms) {
    el.toastText.textContent = text;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    if (el.toastAction) {
      el.toastAction.hidden = !actionLabel;
      el.toastAction.textContent = actionLabel || '';
      toastAction = actionFn || null;
      if (actionLabel) {
        el.toastAction.onclick = function () {
          hideToast();
          if (toastAction) toastAction();
        };
      }
    }
    if (!reduceMotion) { try { void el.toast.offsetWidth; } catch (e) { /* ignore */ } }
    el.toast.classList.add('is-in');
    toastTimer = setTimeout(hideToast, ms || 2200);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    el.toast.classList.remove('is-in');
    setTimeout(function () {
      if (!el.toast.classList.contains('is-in')) el.toast.hidden = true;
    }, 220);
  }

  /* -------------------------------- modals ----------------------------- */

  var lastFocus = null;

  function openModal(id) {
    var overlay = $(id);
    if (!overlay || gate.open) return;
    lastFocus = document.activeElement;
    overlay.hidden = false;
    if (NAV_FOR_MODAL[id]) setActiveNav(NAV_FOR_MODAL[id]);
    if (!overlay.classList.contains('is-open')) {
      if (!reduceMotion) { try { void overlay.offsetWidth; } catch (e) { /* ignore */ } }
      overlay.classList.add('is-open');
    }
  }

  function closeModal(overlay) {
    if (!overlay) return;
    if (overlay.id === 'leaderboard-modal') stopRanksTimer();
    overlay.classList.remove('is-open');
    if (reduceMotion) { overlay.hidden = true; updateNavActive(); return; }
    setTimeout(function () { if (!overlay.classList.contains('is-open')) overlay.hidden = true; updateNavActive(); }, 210);
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
    updateNavActive();
  }

  var MODAL_IDS = ['help-modal', 'stats-modal', 'leaderboard-modal', 'delete-modal', 'levels-modal', 'archive-modal', 'result-modal', 'confirm-modal', 'tutorial'];

  function closeAllModals() {
    MODAL_IDS.forEach(function (id) {
      if (id === 'tutorial') return; // the tutorial closes via its own buttons
      var overlay = $(id);
      if (overlay && !overlay.hidden) closeModal(overlay);
    });
  }

  /** Replace the default hint text of the confirm dialog (used for restart). */
  function openRestartConfirm() {
    if (gate.open) return;
    if (!state.puzzle) return;
    var text = $('confirm-text');
    if (text) text.textContent = 'Arrows come back and mistakes reset. Hints used stay used.';
    openModal('confirm-modal');
  }

  /* -------------------------------- share ------------------------------ */

  function siteUrl() {
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return (location.origin + location.pathname).replace(/index\.html$/, '');
    }
    return 'github.com/DREAM01CHASER/core-temp';
  }

  function starsText(n) {
    if (!n) return '—';
    return '⭐'.repeat(Math.max(0, Math.min(3, n)));
  }

  // Spoiler-free share text. Levels: "QUIVER · Level 12 ⭐⭐⭐". Daily:
  // "QUIVER #4 · Heart ❤️" with the Daily stars.
  function buildShareText() {
    var row = state.tapLog.slice(-24).join('') + (state.hintUsed ? ' 💡' : '');
    if (state.mode === 'levels') {
      var stars = levelStars(state.levelNum) || starsFor(state.mistakes);
      return [
        'QUIVER · Level ' + state.levelNum + ' ' + '⭐'.repeat(stars),
        row,
        siteUrl()
      ].join('\n');
    }
    var res = dailyResult(state.dateKey);
    var dStars = res ? res.stars : starsFor(state.mistakes);
    return [
      'QUIVER #' + paddedNumber(state.dateKey) + ' · ' + state.puzzle.shapeName,
      'Daily ' + starsText(dStars),
      row,
      siteUrl()
    ].join('\n');
  }

  function shareResult() {
    var text = buildShareText();
    if (navigator.share) {
      navigator.share({ text: text }).catch(function () { copyText(text); });
      return;
    }
    copyText(text);
  }

  function copyText(text) {
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', 'readonly');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast('Copied! Paste it anywhere 🏹');
      } catch (e) {
        showToast('Copy failed — long-press to select');
      }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast('Copied! Paste it anywhere 🏹');
      }).catch(fallback);
      return;
    }
    fallback();
  }

  /* -------------------------------- result ----------------------------- */

  function openResult() {
    var isLevels = state.mode === 'levels';
    var saved = isLevels ? null : dailyResult(state.dateKey);
    var result = saved || { stars: starsFor(state.mistakes), mistakes: state.mistakes, hints: state.hintCount, taps: state.taps };
    var sub = $('result-sub');
    var detail = $('result-detail');
    var starsEl = $('result-stars');
    var banner = $('complete-banner');
    var next = $('btn-next');
    var replay = $('btn-replay');
    var title = $('result-title');

    if (next) next.classList.remove('is-pulse');

    if (title) title.textContent = isLevels ? 'Level complete!' : 'Board cleared!';
    if (sub) {
      sub.textContent = isLevels
        ? 'Level ' + state.levelNum + ' · ' + state.puzzle.shapeName
        : 'Daily #' + paddedNumber(state.dateKey) + ' · ' + state.puzzle.shapeName;
    }

    if (starsEl) {
      clear(starsEl);
      for (var i = 0; i < 3; i++) {
        var star = document.createElement('span');
        star.className = 'star' + (i < result.stars ? '' : ' star--dim');
        star.style.setProperty('--i', i);
        star.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.4l3.05 6.2 6.85.98-4.95 4.82 1.17 6.82L12 18l-6.12 3.22 1.17-6.82L2.1 9.58l6.85-.98z"/></svg>';
        starsEl.appendChild(star);
      }
    }

    if (detail) {
      var bits = [result.mistakes === 1 ? '1 mistake' : result.mistakes + ' mistakes'];
      if (result.hints) bits.push(result.hints + (result.hints === 1 ? ' hint' : ' hints'));
      bits.push((result.taps || state.taps) + ' taps');
      bits.push('par ' + state.puzzle.parTaps);
      detail.textContent = bits.join(' · ');
    }

    renderResultRank();

    if (banner) banner.hidden = isLevels;

    if (next) {
      next.hidden = !isLevels;
      if (isLevels) {
        next.textContent = 'Next level →';
        next.classList.add('is-pulse');
        next.onclick = function () {
          closeModal($('result-modal'));
          loadLevel(state.levelNum + 1);
        };
      }
    }

    if (replay) {
      replay.hidden = false;
      replay.onclick = function () {
        closeModal($('result-modal'));
        if (isLevels) loadLevel(state.levelNum);
        else loadDaily(state.dateKey, state.archive);
      };
    }

    if (el.countdownLine) el.countdownLine.hidden = isLevels;

    openModal('result-modal');
    updateCountdown();
    if (isLevels && next) {
      var focusIt = function () { try { next.focus(); } catch (e) { /* ignore */ } };
      if (reduceMotion) focusIt(); else setTimeout(focusIt, 80);
    }
  }

  function msToMidnight() {
    var now = new Date();
    var end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
    return Math.max(0, end.getTime() - now.getTime());
  }

  function updateCountdown() {
    if (!el.countdown) return;
    var total = Math.floor(msToMidnight() / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    el.countdown.textContent = pad2(h) + ':' + pad2(m) + ':' + pad2(s);
  }

  /* -------------------------------- stats ------------------------------ */

  function fillStats() {
    var s = getStats();
    var prog = getLevelProgress();
    var done = Object.keys(prog.stars).length;
    var totalStars = 0;
    Object.keys(prog.stars).forEach(function (k) { totalStars += prog.stars[k]; });
    $('stat-levels').textContent = done;
    $('stat-highest').textContent = Math.max(1, prog.highest);
    $('stat-stars').textContent = totalStars;
    $('stat-streak').textContent = s.streak;
    $('stat-best').textContent = s.best;
  }

  function openStats() {
    if (gate.open) return;
    ['leaderboard-modal', 'levels-modal', 'archive-modal', 'help-modal'].forEach(function (id) {
      var ov = $(id);
      if (ov && !ov.hidden) closeModal(ov);
    });
    fillStats();
    openModal('stats-modal');
    refreshProfile();
  }

  /* ----------------------------- leaderboard --------------------------- */

  function authEnabled() {
    return !!(auth && typeof auth.enabled === 'function' && auth.enabled());
  }

  function getSavedPlayer() {
    var p = v2Get('player', null);
    if (p && typeof p === 'object' && typeof p.nickname === 'string' && p.nickname) {
      return { nickname: p.nickname };
    }
    return null;
  }

  function savePlayer(nickname) { v2Set('player', { nickname: nickname }); }
  function removeSavedPlayer() { v2Remove('player'); }

  function gateSkippedThisVisit() { return sessionGet(GATE_SKIP_KEY) === '1'; }
  function setGateSkipped() { sessionSet(GATE_SKIP_KEY, '1'); }
  function clearGateSkipped() { sessionRemove(GATE_SKIP_KEY); }

  // No-leaderboard mode: leaderboard not configured, or the safety exit was
  // used for this visit (sessionStorage only, so the gate returns next visit).
  function isNoLeaderboardMode() {
    return !authEnabled() || gateSkippedThisVisit();
  }

  // A verified player: saved nickname + Supabase session + players row
  // (checked at boot or created by the gate join).
  function isActivePlayer() {
    return !!(authEnabled() && !gateSkippedThisVisit() && getSavedPlayer() && authUser && gate.hasRow !== false);
  }

  // Local level progress in the shape the leaderboard RPC expects. Both numbers
  // come from the cleaned object only, so total stars can never exceed 3 × level.
  function localTotals() {
    var prog = getLevelProgress();
    var level = prog.highest;
    var stars = 0;
    Object.keys(prog.stars).forEach(function (k) {
      var n = Number(k);
      if (isWholeNumber(n) && n >= 1 && n <= level) stars += prog.stars[k];
    });
    if (stars > level * 3) stars = level * 3;   // belt and braces
    if (stars < 0) stars = 0;
    return { level: level, stars: stars };
  }

  function countUpTo(value, max) {
    var n = Number(value);
    if (!isFinite(n) || n < 0) return 0;
    n = Math.floor(n);
    return n > max ? max : n;
  }

  // Remembers the values the server reports (submit_progress / get_my_rank rows).
  function rememberServerProgress(row) {
    if (!row || typeof row !== 'object') return null;
    var level = countUpTo(row.highest_level, MAX_LEVEL);
    var stars = countUpTo(row.total_stars, MAX_LEVEL * 3);
    if (stars > level * 3) stars = level * 3;
    serverProgress = { level: level, stars: stars, known: true };
    return serverProgress;
  }

  // Builds a clean local record that matches the totals the server accepted:
  // every completed level 1..level gets 1–3 stars adding up to `stars`.
  function progressFromTotals(level, stars) {
    var top = Math.max(0, Math.min(MAX_LEVEL, Math.floor(Number(level) || 0)));
    var total = Math.max(0, Math.min(top * 3, Math.floor(Number(stars) || 0)));
    var out = {};
    var topWithStars = Math.min(top, total);   // each finished level has >= 1 star
    var left = total;
    for (var n = 1; n <= topWithStars; n++) { out[String(n)] = 1; left -= 1; }
    for (var m = 1; m <= topWithStars && left > 0; m++) {
      var add = Math.min(2, left);
      out[String(m)] += add;
      left -= add;
    }
    return { highest: topWithStars, stars: out };
  }

  // The server is the judge. If it accepted far less than what is stored
  // locally, rebuild the local record from the server's numbers. A small gap is
  // left alone (it is usually just a stale response), and the player is never
  // shown an error for this.
  function adoptServerProgress(serverLevel, serverStars) {
    var local = localTotals();
    if (local.level - serverLevel <= TOLERANCE_LEVELS && local.stars - serverStars <= TOLERANCE_STARS) return false;
    saveLevelProgress(progressFromTotals(serverLevel, serverStars));
    return true;
  }

  function notifyLeaderboardDown() {
    var now = Date.now();
    if (now - downToastAt < 4000) return;   // avoid double toasts from one action
    downToastAt = now;
    showToast(FRIENDLY_LB, null, null, 2600);
  }

  /* --------------------------- background inert ------------------------ */

  var inertNodes = [];

  function initInertNodes() {
    inertNodes = [];
    ['main.app', '#bottom-nav', '#toast'].forEach(function (sel) {
      var node = document.querySelector(sel);
      if (node) inertNodes.push(node);
    });
  }

  function setBackgroundInert(on) {
    if (!inertNodes.length) initInertNodes();
    inertNodes.forEach(function (node) {
      try { node.inert = !!on; } catch (e) { /* ignore */ }
      if (on) node.setAttribute('inert', '');
      else node.removeAttribute('inert');
    });
  }

  /* ------------------------------ bottom nav --------------------------- */

  var NAV_BTNS = { play: 'btn-play', levels: 'btn-levels', leaderboard: 'btn-leaderboard', stats: 'btn-stats' };
  var NAV_FOR_MODAL = { 'leaderboard-modal': 'leaderboard', 'levels-modal': 'levels', 'stats-modal': 'stats' };

  function setActiveNav(name) {
    Object.keys(NAV_BTNS).forEach(function (key) {
      var btn = $(NAV_BTNS[key]);
      if (!btn) return;
      var on = key === name;
      btn.classList.toggle('is-active', on);
      if (on) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
  }

  // Keeps the bottom nav highlighting whichever screen is actually open.
  function updateNavActive() {
    var ids = ['leaderboard-modal', 'levels-modal', 'stats-modal'];
    for (var i = 0; i < ids.length; i++) {
      var ov = $(ids[i]);
      if (ov && ov.classList.contains('is-open')) { setActiveNav(NAV_FOR_MODAL[ids[i]]); return; }
    }
    setActiveNav('play');
  }

  function initNav() {
    var play = $('btn-play');
    var levels = $('btn-levels');
    var ranks = $('btn-leaderboard');
    var stats = $('btn-stats');
    if (play) play.addEventListener('click', function () {
      if (gate.open) return;
      closeAllModals();
      setActiveNav('play');
    });
    if (levels) levels.addEventListener('click', function () {
      if (gate.open) return;
      if ($('stats-modal').classList.contains('is-open')) closeModal($('stats-modal'));
      if ($('leaderboard-modal').classList.contains('is-open')) closeModal($('leaderboard-modal'));
      openLevels();
    });
    if (ranks) ranks.addEventListener('click', function () {
      if (gate.open) return;
      openLeaderboard();
    });
    if (stats) stats.addEventListener('click', function () {
      if (gate.open) return;
      openStats();
    });
  }

  /* ------------------------------ rank chip ---------------------------- */

  function chipText() {
    if (isNoLeaderboardMode()) return '🏆 Join';
    if (!isActivePlayer()) return '🏆 …';
    var row = rankInfo.row;
    if (row && row.rank !== null && row.rank !== undefined && isFinite(Number(row.rank))) {
      return '🏆 #' + Number(row.rank) + ' · ' + (Number(row.total_stars) || 0) + '⭐ · Level ' + (Number(row.highest_level) || 0);
    }
    if (rankInfo.loading && !rankInfo.failed) return '🏆 …';
    var totals = localTotals();
    return '🏆 — · ' + totals.stars + '⭐ · Level ' + totals.level;
  }

  function renderRankChip() {
    var chip = $('rank-chip');
    if (!chip) return;
    var noLb = isNoLeaderboardMode();
    chip.textContent = chipText();
    chip.classList.toggle('is-join', noLb);
    chip.classList.toggle('is-loading', !noLb && !rankInfo.row && (rankInfo.loading || !isActivePlayer()));
    chip.setAttribute('aria-label', noLb ? 'Join to appear on the leaderboard — open Ranks' : 'Your leaderboard rank — open Ranks');
  }

  // Fetches get_my_rank() and updates the chip. Resolves { ok, row } and never rejects.
  function refreshRankChip() {
    if (!isActivePlayer()) { rankInfo.loading = false; renderRankChip(); return Promise.resolve({ ok: false, row: null }); }
    var seq = ++rankInfo.seq;
    if (!rankInfo.row) { rankInfo.loading = true; rankInfo.failed = false; renderRankChip(); }
    return Promise.resolve(auth.fetchMyRank()).then(function (res) {
      if (seq !== rankInfo.seq) return res || { ok: false, row: null };
      rankInfo.loading = false;
      if (res && res.ok && res.row) {
        rankInfo.row = res.row;
        rankInfo.failed = false;
        // A server-confirmed row also refreshes what a sync is allowed to claim.
        if (Number(res.row.highest_level) > 0 || Number(res.row.total_stars) > 0) rememberServerProgress(res.row);
      } else {
        rankInfo.failed = true;
        if (res && res.code === 'sdk') notifyLeaderboardDown();
        if (res && res.code === 'stale') {
          renderRankChip();
          showJoinGateAgain();
          return res;
        }
      }
      renderRankChip();
      return res || { ok: false, row: null };
    }).catch(function () {
      if (seq === rankInfo.seq) { rankInfo.loading = false; rankInfo.failed = true; renderRankChip(); }
      return { ok: false, row: null };
    });
  }

  function invalidateLeaderboard() {
    leaderboard.cache = null;
    leaderboard.at = 0;
  }

  function resetSync() {
    if (syncState.timer) { clearTimeout(syncState.timer); syncState.timer = null; }
    syncState.inFlight = false;
    syncState.pending = false;
    syncState.promise = null;
    syncState.lastFailAt = 0;
    serverProgress = { level: 0, stars: 0, known: false };
    playerEpoch += 1;
  }

  function scheduleSyncRetry(delay) {
    if (syncState.timer) return;    // already retrying within the minute
    syncState.timer = setTimeout(function () {
      syncState.timer = null;
      sendProgress();               // retry the same (capped) upload, not a new trigger
    }, Math.max(1000, delay || 60000));
  }

  // Returning-player check: only a session AND an own players row count as valid.
  function verifySavedPlayer() {
    if (!authEnabled()) return Promise.resolve(false);
    return Promise.resolve(auth.checkPlayer()).then(function (res) {
      if (res && res.ok && res.configured && res.user && res.hasRow && getSavedPlayer()) {
        authUser = res.user;
        gate.hasRow = true;
        authChecked = true;
        return true;
      }
      authUser = null;
      gate.hasRow = false;
      authChecked = true;
      if (res && res.code === 'sdk') notifyLeaderboardDown();
      return false;
    }).catch(function () {
      authUser = null;
      gate.hasRow = false;
      authChecked = true;
      return false;
    });
  }

  // Upload entry point. Called only from the win path (recordLevelWin) and once
  // after the leaderboard profile is created. Never throws; failures retry at
  // most once a minute through sendProgress().
  function syncProgress() {
    if (!isActivePlayer()) return Promise.resolve(false);
    return sendProgress();
  }

  // Sends one capped payload. Returns a promise resolving true when the server
  // accepted an upload. What we may claim is limited to the last server-confirmed
  // level + 1 and stars + 3, so a tampered local record can never jump ahead.
  function sendProgress() {
    if (!isActivePlayer()) return Promise.resolve(false);
    if (syncState.inFlight) {
      syncState.pending = true;
      return syncState.promise || Promise.resolve(false);
    }
    var totals = localTotals();
    var capLevel = serverProgress.level + MAX_LEVEL_GAIN;
    var capStars = serverProgress.stars + MAX_STAR_GAIN;
    var sendLevel = Math.min(totals.level, capLevel, MAX_LEVEL);
    var sendStars = Math.min(totals.stars, capStars, sendLevel * 3);
    if (sendLevel < 1 || sendStars < 1) return Promise.resolve(false);
    if (serverProgress.known && sendLevel <= serverProgress.level && sendStars <= serverProgress.stars) {
      return Promise.resolve(false);
    }
    syncState.inFlight = true;
    syncState.pending = false;
    if (syncState.timer) { clearTimeout(syncState.timer); syncState.timer = null; }
    var epoch = playerEpoch;

    function done(ok, row, stale) {
      if (epoch !== playerEpoch) return false;
      syncState.inFlight = false;
      if (stale) {
        // auth.js already healed the stale session; reopen the join gate instead
        // of scheduling retries forever.
        syncState.pending = false;
        syncState.lastFailAt = 0;
        showJoinGateAgain();
        return false;
      }
      if (ok) {
        var accepted = rememberServerProgress(row) || { level: sendLevel, stars: sendStars };
        syncState.lastFailAt = 0;
        // If the server accepted much less than we have locally, the server wins.
        adoptServerProgress(accepted.level, accepted.stars);
        invalidateLeaderboard();
        if (!$('leaderboard-modal').hidden) loadLeaderboard(true, false);
        if (!$('stats-modal').hidden) refreshProfile();
        if (syncState.pending) {
          syncState.pending = false;
          sendProgress();
        }
      } else {
        syncState.lastFailAt = Date.now();
        syncState.pending = false;
        scheduleSyncRetry(60000);
      }
      return !!ok;
    }

    var promise = Promise.resolve(auth.getSessionUser()).then(function (res) {
      if (epoch !== playerEpoch) return false;
      if (!res || !res.ok) {
        if (res && res.reason === 'sdk') notifyLeaderboardDown();
        return done(false);
      }
      if (!res.user) {
        // Saved nickname but no session: stop treating this as an active player.
        authUser = null;
        gate.hasRow = false;
        return done(false);
      }
      authUser = res.user;
      return Promise.resolve(auth.submitProgress(sendLevel, sendStars)).then(function (r) {
        return done(!!(r && r.ok), r && r.row, !!(r && r.code === 'stale'));
      });
    }).catch(function () { return done(false); });
    syncState.promise = promise;
    promise.then(function () { if (syncState.promise === promise) syncState.promise = null; });
    return promise;
  }

  /* --------------------------- after a level win ----------------------- */

  function startRankAfterLevel() {
    var prev = rankInfo.row && rankInfo.row.rank !== null && rankInfo.row.rank !== undefined
      ? Number(rankInfo.row.rank) : null;
    if (prev !== null && !isFinite(prev)) prev = null;
    var ctx = { prev: prev, rank: null, ready: false };
    resultRankCtx = ctx;
    renderResultRank();
    if (!isActivePlayer()) { ctx.ready = true; return; }
    var p;
    try { p = winSync; } catch (e) { p = Promise.resolve(false); }
    Promise.resolve(p).then(function () {
      if (resultRankCtx !== ctx) return;
      return refreshRankChip().then(function (res) {
        if (resultRankCtx !== ctx) return;
        ctx.ready = true;
        if (res && res.ok && res.row && res.row.rank !== null && res.row.rank !== undefined && isFinite(Number(res.row.rank))) {
          ctx.rank = Number(res.row.rank);
        }
        renderResultRank();
      });
    }).catch(function () {
      if (resultRankCtx !== ctx) return;
      ctx.ready = true;
      renderResultRank();
    });
  }

  function renderResultRank() {
    var node = $('result-rank');
    if (!node) return;
    var ctx = resultRankCtx;
    if (state.mode !== 'levels' || !ctx || !ctx.ready || ctx.rank === null || ctx.rank === undefined) {
      node.hidden = true;
      node.textContent = '';
      return;
    }
    var text = 'Rank #' + ctx.rank;
    if (ctx.prev !== null && ctx.prev !== undefined && isFinite(ctx.prev) && ctx.rank < ctx.prev) {
      text += ' ↑' + (ctx.prev - ctx.rank);
    }
    node.textContent = text;
    node.hidden = false;
  }

  /* ---------------------------- name gate ------------------------------ */

  function gateInputs() {
    return {
      overlay: $('name-gate'), input: $('gate-nickname'), terms: $('gate-terms'),
      joinBtn: $('gate-join'), retryBtn: $('gate-retry'), skipBtn: $('gate-skip'),
      hint: $('gate-hint'), error: $('gate-error'), details: $('gate-details'),
      detailsToggle: $('gate-details-toggle'),
      deleted: $('gate-deleted'), suggest: $('gate-suggest')
    };
  }

  function gateFocusables() {
    var root = $('name-gate');
    if (!root) return [];
    var nodes = root.querySelectorAll('button, input, a[href], [tabindex]:not([tabindex="-1"])');
    return Array.prototype.slice.call(nodes).filter(function (n) {
      if (n.disabled || n.hidden) return false;
      var p = n;
      while (p && p !== root) { if (p.hidden) return false; p = p.parentNode; }
      return true;
    });
  }

  function trapGateFocus(event) {
    if (!gate.open || event.key !== 'Tab') return;
    var list = gateFocusables();
    if (!list.length) return;
    var active = document.activeElement;
    var idx = list.indexOf(active);
    event.preventDefault();
    if (idx === -1) { try { list[0].focus(); } catch (e) { /* ignore */ } return; }
    var next = idx + (event.shiftKey ? -1 : 1);
    if (next < 0) next = list.length - 1;
    if (next >= list.length) next = 0;
    try { list[next].focus(); } catch (e) { /* ignore */ }
  }

  function openGate(opts) {
    opts = opts || {};
    var g = gateInputs();
    if (!g.overlay) return;
    gate.open = true;
    gate.busy = false;
    gate.failures = opts.keepFailures ? gate.failures : 0;
    gate.deleted = !!opts.deleted;
    gate.skipUnlocked = !!opts.deleted || !!opts.skipUnlocked || gateSkippedThisVisit();
    gate.hasRow = false;
    if (g.input) { g.input.value = ''; g.input.setAttribute('aria-invalid', 'false'); }
    if (g.terms) g.terms.checked = false;
    setGateError('', '');
    if (g.deleted) g.deleted.hidden = !gate.deleted;
    if (g.joinBtn) { g.joinBtn.hidden = false; g.joinBtn.disabled = true; g.joinBtn.textContent = 'Join & play'; }
    if (g.retryBtn) g.retryBtn.hidden = true;
    if (g.skipBtn) g.skipBtn.hidden = !gate.skipUnlocked;
    if (g.hint) {
      g.hint.textContent = '3–16 characters: letters, digits, underscore and single spaces.';
      g.hint.className = 'field-hint';
    }
    setBackgroundInert(true);
    g.overlay.hidden = false;
    if (!reduceMotion) { try { void g.overlay.offsetWidth; } catch (e) { /* ignore */ } }
    g.overlay.classList.add('is-open');
    renderRankChip();
    setTimeout(function () {
      if (gate.open && g.input) { try { g.input.focus(); } catch (e) { /* ignore */ } }
    }, 30);
  }

  function closeGate() {
    var g = gateInputs();
    gate.open = false;
    gate.busy = false;
    if (g.overlay) {
      g.overlay.classList.remove('is-open');
      g.overlay.hidden = true;
    }
    setBackgroundInert(false);
    renderRankChip();
  }

  function setGateError(message, details) {
    var g = gateInputs();
    if (g.error) {
      if (message) { g.error.textContent = message; g.error.hidden = false; }
      else { g.error.textContent = ''; g.error.hidden = true; }
    }
    if (g.details) {
      if (details) {
        g.details.textContent = details;
        g.details.hidden = true;               // technical text behind the toggle
      } else {
        g.details.textContent = '';
        g.details.hidden = true;
      }
    }
    if (g.detailsToggle) {
      g.detailsToggle.hidden = !details;
      g.detailsToggle.setAttribute('aria-expanded', 'false');
    }
  }

  function updateGateState() {
    var g = gateInputs();
    if (!g.input || !g.terms || !g.joinBtn) return null;
    var raw = g.input.value;
    var v = (auth && typeof auth.validateNickname === 'function')
      ? auth.validateNickname(raw)
      : { ok: false, message: 'Leaderboard unavailable' };
    g.input.setAttribute('aria-invalid', raw.trim() && !v.ok ? 'true' : 'false');
    if (g.hint) {
      if (!raw.trim()) {
        g.hint.textContent = '3–16 characters: letters, digits, underscore and single spaces.';
        g.hint.className = 'field-hint';
      } else if (!v.ok) {
        g.hint.textContent = v.message;
        g.hint.className = 'field-hint is-error';
      } else {
        g.hint.textContent = 'Looks good — your name cannot be changed later.';
        g.hint.className = 'field-hint is-ok';
      }
    }
    var canJoin = !!(v.ok && g.terms.checked && !gate.busy);
    g.joinBtn.disabled = !canJoin;
    if (g.retryBtn && !g.retryBtn.hidden) g.retryBtn.disabled = !canJoin;
    return v;
  }

  // Resets the gate form back to the primary "Join & play" button.
  function gateShowJoinButton() {
    var g = gateInputs();
    if (g.joinBtn) { g.joinBtn.hidden = false; g.joinBtn.textContent = 'Join & play'; }
    if (g.retryBtn) g.retryBtn.hidden = true;
    updateGateState();
  }

  function submitGate() {
    var g = gateInputs();
    if (!g.input || !g.terms || gate.busy || !gate.open) return;
    var v = updateGateState();
    if (!v || !v.ok || !g.terms.checked) return;
    gate.busy = true;
    setGateError('', '');
    if (g.joinBtn) { g.joinBtn.hidden = false; g.joinBtn.disabled = true; g.joinBtn.textContent = 'Joining…'; }
    if (g.retryBtn) g.retryBtn.hidden = true;
    var savedBefore = getSavedPlayer();
    var chosen = v.name;

    function done(res) {
      gate.busy = false;
      if (g.joinBtn) g.joinBtn.textContent = 'Join & play';
      if (res && res.ok) {
        onGateJoined(res.nickname || chosen, res.user || null);
        return;
      }
      var code = res && res.code;
      if (code === 'taken') {
        setGateError('That name is taken, try another', '');
        gateShowJoinButton();
        return;
      }
      if (code === 'invalid') {
        setGateError((res && res.message) || 'Please choose a different name', '');
        gateShowJoinButton();
        return;
      }
      // Technical failure: friendly error + Details line + Try again.
      var technical = !!(res && (res.technical === true || code === 'sdk' || code === 'auth' ||
        code === 'error' || code === 'disabled' || !code));
      if (!technical) {
        // Unknown non-technical error: still keep the gate open without an exit.
        setGateError((res && res.message) || FRIENDLY_LB, '');
        gateShowJoinButton();
        return;
      }
      gate.failures += 1;
      var stage = (res && res.stage) || 'Join';
      var detail = (res && res.detail) || 'Unknown error';
      setGateError((res && res.message) || FRIENDLY_LB, 'Details: ' + stage + ' — ' + detail);
      if (g.joinBtn) g.joinBtn.hidden = true;
      if (g.retryBtn) { g.retryBtn.hidden = false; g.retryBtn.textContent = 'Try again'; g.retryBtn.disabled = false; }
      if (gate.failures >= 2) {
        gate.skipUnlocked = true;
        if (g.skipBtn) g.skipBtn.hidden = false;
      }
      if (res && res.code === 'sdk') notifyLeaderboardDown();
    }

    var p;
    try {
      p = (auth && typeof auth.joinNickname === 'function')
        ? auth.joinNickname(v.name, { fresh: !savedBefore })
        : Promise.resolve({
          ok: false, code: 'disabled', technical: true, stage: 'Config',
          detail: 'auth.js is not loaded', message: FRIENDLY_LB
        });
    } catch (e) {
      p = Promise.reject(e);
    }
    Promise.resolve(p).then(done, function (err) {
      done({
        ok: false, code: 'error', technical: true, stage: 'Join',
        detail: (err && err.message) || String(err), message: FRIENDLY_LB
      });
    });
  }

  function onGateJoined(nickname, user) {
    clearGateSkipped();
    savePlayer(nickname);
    authUser = user || null;
    gate.hasRow = true;
    authChecked = true;
    gate.deleted = false;
    gate.failures = 0;
    gate.skipUnlocked = false;
    resetSync();
    invalidateLeaderboard();
    rankInfo.row = null;
    rankInfo.failed = false;
    closeGate();
    showToast('You’re on the leaderboard as ' + nickname);
    renderProfileSection();
    maybeStartFirstTutorial();
    // Send local progress with submit_progress, then refresh the rank chip.
    Promise.resolve(syncProgress()).then(function () {
      if (!isActivePlayer()) return;
      return refreshRankChip();
    }).catch(function () {});
    if (!$('stats-modal').hidden) refreshProfile();
  }

  function skipGate() {
    if (!gate.open) return;
    setGateSkipped();
    authUser = null;
    closeGate();
    invalidateLeaderboard();
    rankInfo.row = null;
    renderRankChip();
    maybeStartFirstTutorial();
  }

  function onGateInput() {
    var g = gateInputs();
    // Editing after a technical failure returns to the normal Join button.
    if (g.retryBtn && !g.retryBtn.hidden) {
      g.retryBtn.hidden = true;
      if (g.joinBtn) g.joinBtn.hidden = false;
      setGateError('', '');
    }
    updateGateState();
  }

  function initGate() {
    var g = gateInputs();
    if (!g.overlay) return;
    if (g.input) {
      g.input.addEventListener('input', onGateInput);
      g.input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); submitGate(); }
      });
    }
    if (g.terms) g.terms.addEventListener('change', function () { updateGateState(); });
    if (g.joinBtn) g.joinBtn.addEventListener('click', submitGate);
    if (g.retryBtn) g.retryBtn.addEventListener('click', submitGate);
    if (g.detailsToggle) g.detailsToggle.addEventListener('click', function () {
      var open = g.details && !g.details.hidden;
      if (g.details) g.details.hidden = open;
      g.detailsToggle.setAttribute('aria-expanded', open ? 'false' : 'true');
    });
    if (g.skipBtn) g.skipBtn.addEventListener('click', skipGate);
    if (g.suggest) g.suggest.addEventListener('click', function () {
      if (gate.busy) return;
      var name = (auth && typeof auth.suggestNickname === 'function')
        ? auth.suggestNickname()
        : 'NeonOwl' + (Math.floor(Math.random() * 90) + 10);
      if (g.input) {
        g.input.value = name;
        onGateInput();
        try { g.input.focus(); } catch (e) { /* ignore */ }
      }
    });
    Array.prototype.slice.call(g.overlay.querySelectorAll('a')).forEach(function (a) {
      a.addEventListener('click', function (e) { e.stopPropagation(); });
    });
    // Backdrop clicks do nothing while the gate is open.
    g.overlay.addEventListener('click', function (e) {
      if (e.target === g.overlay) e.stopPropagation();
    });
  }

  // Decides on load whether the name gate is required. Returning players with
  // a valid session + players row + saved nickname go straight to the game.
  function startGateFlow() {
    if (gateSkippedThisVisit()) {
      authUser = null;
      renderRankChip();
      maybeStartFirstTutorial();
      return;
    }
    var saved = getSavedPlayer();
    if (!authEnabled() || !saved) {
      openGate({});
      return;
    }
    gate.checking = true;
    setBackgroundInert(true);
    var settled = false;
    function finish(ok) {
      if (settled) return;
      settled = true;
      gate.checking = false;
      if (gateCheckTimer) { clearTimeout(gateCheckTimer); gateCheckTimer = null; }
      if (ok && getSavedPlayer() && isActivePlayer()) {
        setBackgroundInert(false);
        renderRankChip();          // 🏆 … while the rank loads
        refreshRankChip();
        // No upload here: progress is only sent after a real win.
        maybeStartFirstTutorial();
      } else {
        openGate({});
      }
    }
    // Never lock the board for long while the returning-player check runs.
    gateCheckTimer = setTimeout(function () {
      if (settled) return;
      settled = true;
      gate.checking = false;
      openGate({});
    }, 6000);
    verifySavedPlayer().then(function (ok) { finish(ok); }, function () { finish(false); });
  }

  // Shows the first-visit tutorial once the player is actually in the game.
  function maybeStartFirstTutorial() {
    if (gate.open) return;
    if (storeGet('seenTutorial', false)) return;
    if (tut) return;
    startTutorial();
  }

  // Reopens the gate from the Ranks screen / Stats profile.
  function reopenGate() {
    ['leaderboard-modal', 'stats-modal', 'levels-modal', 'delete-modal'].forEach(function (id) {
      var ov = $(id);
      if (ov) { ov.classList.remove('is-open'); ov.hidden = true; }
    });
    stopRanksTimer();
    updateNavActive();
    openGate({ skipUnlocked: gateSkippedThisVisit() });
  }

  // auth.js healed a stale session (signed out locally, cleared quiver:v2:player
  // and started a fresh anonymous user): close any sheet and show the join gate.
  function showJoinGateAgain() {
    if (!authEnabled()) return;
    authUser = null;
    gate.hasRow = false;
    authChecked = true;
    gate.deleted = false;
    gate.failures = 0;
    rankInfo.row = null;
    rankInfo.failed = false;
    rankInfo.seq += 1;
    resetSync();
    invalidateLeaderboard();
    stopRanksTimer();
    ['leaderboard-modal', 'stats-modal', 'levels-modal', 'delete-modal', 'archive-modal', 'help-modal', 'result-modal', 'confirm-modal'].forEach(function (id) {
      var ov = $(id);
      if (ov) { ov.classList.remove('is-open'); ov.hidden = true; }
    });
    updateNavActive();
    renderProfileSection();
    renderRankChip();
    if (!gate.open) openGate({ skipUnlocked: gateSkippedThisVisit() });
  }

  /* ----------------------------- ranks sheet --------------------------- */

  function stopRanksTimer() {
    if (leaderboard.timer) { clearTimeout(leaderboard.timer); leaderboard.timer = null; }
  }

  function scheduleRanksTimer() {
    stopRanksTimer();
    if ($('leaderboard-modal').hidden) return;
    leaderboard.timer = setTimeout(function () {
      leaderboard.timer = null;
      if ($('leaderboard-modal').hidden || gate.open) return;
      loadLeaderboard(true, false);
    }, RANKS_REFRESH_MS);
  }

  function rankLabel(rank) {
    if (rank === 1) return '🥇';
    if (rank === 2) return '🥈';
    if (rank === 3) return '🥉';
    return String(rank);
  }

  function lbRowEl(row, isMe, pinned) {
    var div = document.createElement('div');
    div.className = 'lb-row' + (isMe ? ' is-me' : '') + (pinned ? ' is-pinned' : '');
    div.setAttribute('role', 'listitem');
    if (row.rank !== undefined && row.rank !== null && row.rank !== '') div.setAttribute('data-rank', String(row.rank));
    var rank = document.createElement('span');
    rank.className = 'lb-rank';
    rank.textContent = row.rank !== undefined && row.rank !== null && row.rank !== '' ? rankLabel(Number(row.rank)) : '—';
    var name = document.createElement('span');
    name.className = 'lb-name';
    name.textContent = row.nickname || '';
    if (isMe) {
      var you = document.createElement('em');
      you.className = 'lb-you';
      you.textContent = 'You';
      name.appendChild(you);
    }
    var stars = document.createElement('span');
    stars.className = 'lb-stars';
    stars.textContent = '⭐ ' + String(row.total_stars || 0);
    var level = document.createElement('span');
    level.className = 'lb-level';
    level.textContent = 'Lv ' + String(row.highest_level || 0);
    div.appendChild(rank);
    div.appendChild(name);
    div.appendChild(stars);
    div.appendChild(level);
    div.setAttribute('aria-label', 'Rank ' + (row.rank !== undefined && row.rank !== null ? row.rank : 'unranked') +
      ', ' + (row.nickname || 'player') + ', ' + (row.total_stars || 0) + ' stars, level ' + (row.highest_level || 0) +
      (isMe ? ', you' : ''));
    return div;
  }

  function lbSetBanner() {
    var banner = $('lb-banner');
    if (!banner) return;
    if (isActivePlayer()) { banner.hidden = true; return; }
    banner.hidden = false;
    var text = $('lb-banner-text');
    if (text) text.textContent = 'Join to appear on the leaderboard';
    var btn = $('lb-join-btn');
    if (btn) { btn.hidden = false; btn.textContent = 'Join'; btn.disabled = false; }
  }

  function lbMessage(text, isError, withRetry) {
    var list = $('lb-list');
    var head = $('lb-head');
    if (head) head.hidden = true;
    if (!list) return;
    clear(list);
    var box = document.createElement('div');
    box.className = 'lb-msg' + (isError ? ' lb-msg--error' : '');
    var p = document.createElement('p');
    p.textContent = text;
    box.appendChild(p);
    if (withRetry) {
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn btn--sm lb-retry';
      retry.textContent = 'Retry';
      retry.addEventListener('click', function () { loadLeaderboard(true, false); });
      box.appendChild(retry);
    }
    list.appendChild(box);
  }

  function renderCount(count) {
    var node = $('lb-count');
    if (!node) return;
    if (count === null || count === undefined || !isFinite(Number(count))) { node.hidden = true; return; }
    var n = Math.max(0, Math.floor(Number(count)));
    node.textContent = n + (n === 1 ? ' player' : ' players');
    node.hidden = false;
  }

  function findMyRow(rows, saved) {
    if (!saved) return null;
    var nick = String(saved.nickname).toLowerCase();
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].nickname || '').toLowerCase() === nick) return rows[i];
    }
    return null;
  }

  function renderYouCard(myRank, myRowInTop) {
    var card = $('lb-you-card');
    if (!card) return;
    if (!isActivePlayer() || (!myRank && !myRowInTop)) { card.hidden = true; return; }
    var saved = getSavedPlayer();
    var row = myRank || myRowInTop;
    card.hidden = false;
    var r = $('lb-you-rank');
    var n = $('lb-you-name');
    var s = $('lb-you-stats');
    if (r) r.textContent = row.rank !== undefined && row.rank !== null ? '#' + row.rank : '#—';
    if (n) n.textContent = row.nickname || (saved && saved.nickname) || '';
    if (s) s.textContent = '⭐ ' + (Number(row.total_stars) || 0) + ' · Lv ' + (Number(row.highest_level) || 0);
  }

  // Rows + You card + pinned own row when outside the top 100.
  function lbRenderRows(rows, myRank, myRankError, scrollToMe, myRowInTop) {
    var list = $('lb-list');
    var head = $('lb-head');
    var refresh = $('lb-refresh');
    if (refresh) refresh.disabled = false;
    if (!list) return;
    renderYouCard(myRank, myRowInTop);
    if (!rows.length) {
      lbMessage('No players yet, be the first!', false);
      return;
    }
    clear(list);
    if (head) head.hidden = false;
    var saved = getSavedPlayer();
    var active = isActivePlayer();
    var myNick = (active && saved) ? String(saved.nickname).toLowerCase() : '';
    var foundMe = false;
    rows.forEach(function (row) {
      var isMe = !!myNick && String(row.nickname || '').toLowerCase() === myNick;
      if (isMe) foundMe = true;
      list.appendChild(lbRowEl(row, isMe, false));
    });
    if (active && !foundMe) {
      if (myRank && myRank.nickname) {
        var note = document.createElement('p');
        note.className = 'lb-pin-note';
        note.textContent = 'Your rank';
        list.appendChild(note);
        list.appendChild(lbRowEl({
          rank: myRank.rank,
          nickname: myRank.nickname || (saved && saved.nickname) || '',
          highest_level: myRank.highest_level || 0,
          total_stars: myRank.total_stars || 0
        }, true, true));
      } else if (myRankError) {
        var errNote = document.createElement('p');
        errNote.className = 'lb-note';
        errNote.textContent = 'Couldn’t load your rank right now.';
        list.appendChild(errNote);
      }
    }
    if (scrollToMe) {
      var meRow = list.querySelector('.lb-row.is-me');
      if (meRow) {
        try {
          if (meRow.scrollIntoView) meRow.scrollIntoView({ block: 'center' });
          else list.scrollTop = Math.max(0, meRow.offsetTop - list.clientHeight / 2);
        } catch (e) { /* ignore */ }
      }
    }
  }

  function renderLeaderboardLoading() {
    var refresh = $('lb-refresh');
    if (refresh) { refresh.hidden = false; refresh.disabled = true; }
    var head = $('lb-head');
    if (head) head.hidden = true;
    var list = $('lb-list');
    if (!list) return;
    clear(list);
    var wrap = document.createElement('div');
    wrap.className = 'lb-skel-wrap';
    wrap.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 8; i++) {
      var r = document.createElement('div');
      r.className = 'lb-skel';
      wrap.appendChild(r);
    }
    list.appendChild(wrap);
    var sr = document.createElement('p');
    sr.className = 'sr-only';
    sr.textContent = 'Loading…';
    list.appendChild(sr);
  }

  function renderLeaderboardError() {
    var refresh = $('lb-refresh');
    if (refresh) { refresh.hidden = false; refresh.disabled = false; }
    var card = $('lb-you-card');
    if (card) card.hidden = true;
    renderCount(null);
    lbMessage(FRIENDLY_LB, true, true);
  }

  // Loads top 100 + player count + my rank. 20-second cache, Refresh forces.
  function loadLeaderboard(force, scrollToMe) {
    var overlay = $('leaderboard-modal');
    if (!overlay || overlay.hidden) return;
    lbSetBanner();
    var seq = ++leaderboard.seq;
    var now = Date.now();
    if (!force && leaderboard.cache && now - leaderboard.at < LB_TTL) {
      var refreshCached = $('lb-refresh');
      if (refreshCached) refreshCached.disabled = false;
      renderCount(leaderboard.cache.count);
      lbRenderRows(leaderboard.cache.rows, leaderboard.cache.myRank, leaderboard.cache.myRankError,
        !!scrollToMe, leaderboard.cache.myRowInTop);
      scheduleRanksTimer();
      return;
    }
    renderLeaderboardLoading();
    var refresh = $('lb-refresh');
    if (refresh) refresh.hidden = false;
    var countNode = $('lb-count');
    if (countNode) countNode.hidden = true;
    var card = $('lb-you-card');
    if (card) card.hidden = true;

    var lbPromise;
    if (!authEnabled()) {
      lbPromise = Promise.resolve({ ok: false, code: 'disabled', rows: [] });
    } else {
      lbPromise = Promise.all([
        Promise.resolve(auth.fetchLeaderboard(100)).catch(function () { return { ok: false, rows: [] }; }),
        Promise.resolve(auth.getPlayerCount()).catch(function () { return { ok: false, count: 0 }; }),
        (isActivePlayer()
          ? Promise.resolve(auth.fetchMyRank()).catch(function () { return { ok: false, row: null }; })
          : Promise.resolve({ ok: true, row: null }))
      ]).then(function (arr) {
        return {
          ok: !!(arr[0] && arr[0].ok),
          lbRes: arr[0],
          rows: (arr[0] && arr[0].rows) || [],
          countRes: arr[1],
          rankRes: arr[2]
        };
      });
    }
    Promise.resolve(lbPromise).then(function (out) {
      if (seq !== leaderboard.seq) return;
      if (overlay.hidden) return;
      if (out && out.rankRes && out.rankRes.code === 'stale') {
        showJoinGateAgain();
        return;
      }
      if (!out || !out.ok) {
        if (out && out.lbRes && out.lbRes.code === 'sdk') notifyLeaderboardDown();
        renderLeaderboardError();
        scheduleRanksTimer();
        return;
      }
      var rows = out.rows || [];
      var count = (out.countRes && out.countRes.ok) ? out.countRes.count : null;
      var myRank = (out.rankRes && out.rankRes.ok) ? out.rankRes.row : null;
      var myRankError = !(out.rankRes && out.rankRes.ok);
      if (myRankError && out.rankRes && out.rankRes.code === 'sdk') notifyLeaderboardDown();
      var saved = getSavedPlayer();
      var myRow = findMyRow(rows, saved);
      leaderboard.cache = { rows: rows, myRank: myRank, myRankError: myRankError, count: count, myRowInTop: myRow };
      leaderboard.at = Date.now();
      renderCount(count);
      lbRenderRows(rows, myRank, myRankError, !!scrollToMe, myRow);
      scheduleRanksTimer();
      if (myRank && isActivePlayer()) {
        rankInfo.row = myRank;
        rankInfo.failed = false;
        if (Number(myRank.highest_level) > 0 || Number(myRank.total_stars) > 0) rememberServerProgress(myRank);
        renderRankChip();
      }
    }).catch(function () {
      if (seq !== leaderboard.seq) return;
      renderLeaderboardError();
      scheduleRanksTimer();
    });
  }

  function openLeaderboard() {
    if (gate.open) return;
    var overlay = $('leaderboard-modal');
    if (!overlay) return;
    ['stats-modal', 'levels-modal', 'archive-modal', 'help-modal'].forEach(function (id) {
      var ov = $(id);
      if (ov && !ov.hidden) closeModal(ov);
    });
    openModal('leaderboard-modal');
    lbSetBanner();
    loadLeaderboard(false, true);
  }

  /* ----------------------------- stats profile ------------------------- */

  function renderProfileSection() {
    var sec = $('profile-section');
    if (!sec) return;
    var saved = getSavedPlayer();
    if (!authEnabled() && !saved) { sec.hidden = true; return; }
    sec.hidden = false;
    var asEl = $('profile-as');
    var rankEl = $('profile-rank');
    var del = $('btn-delete-profile');
    var joinBtn = $('profile-join');
    if (saved && isActivePlayer()) {
      asEl.textContent = 'Playing as ' + saved.nickname;
      rankEl.textContent = rankInfo.row && rankInfo.row.rank !== null && rankInfo.row.rank !== undefined
        ? 'Rank #' + rankInfo.row.rank : 'Rank: …';
      asEl.hidden = false;
      rankEl.hidden = false;
      del.hidden = false;
      joinBtn.hidden = true;
    } else {
      asEl.textContent = 'Playing without the leaderboard';
      rankEl.textContent = 'Join to appear on the leaderboard.';
      asEl.hidden = false;
      rankEl.hidden = false;
      del.hidden = true;
      joinBtn.hidden = false;
      joinBtn.textContent = 'Join the leaderboard';
    }
  }

  function refreshProfile() {
    renderProfileSection();
    if (!isActivePlayer()) return Promise.resolve();
    return refreshRankChip().then(function () {
      renderProfileSection();
      var rankEl = $('profile-rank');
      var saved = getSavedPlayer();
      if (rankEl && saved && rankInfo.row && rankInfo.row.rank !== null && rankInfo.row.rank !== undefined) {
        rankEl.textContent = 'Rank #' + rankInfo.row.rank;
      }
    }).catch(function () {});
  }

  /* ----------------------------- delete profile ------------------------ */

  function openDeleteConfirm() {
    if (gate.open || !getSavedPlayer() || !isActivePlayer()) return;
    deleteBusy = false;
    var btn = $('btn-delete-yes');
    if (btn) { btn.disabled = false; btn.textContent = 'Delete'; }
    openModal('delete-modal');
  }

  function confirmDeleteProfile() {
    if (deleteBusy || !authEnabled()) return;
    deleteBusy = true;
    var btn = $('btn-delete-yes');
    if (btn) { btn.disabled = true; btn.textContent = 'Deleting…'; }
    Promise.resolve(auth.deleteProfile()).then(function (res) {
      deleteBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Delete'; }
      if (res && res.ok) {
        removeSavedPlayer();
        authUser = null;
        gate.hasRow = false;
        authChecked = true;
        rankInfo.row = null;
        rankInfo.failed = false;
        resetSync();
        invalidateLeaderboard();
        stopRanksTimer();
        ['delete-modal', 'stats-modal', 'leaderboard-modal', 'levels-modal', 'help-modal'].forEach(function (id) {
          var ov = $(id);
          if (ov) { ov.classList.remove('is-open'); ov.hidden = true; }
        });
        showToast('Leaderboard profile deleted');
        clearGateSkipped();
        updateNavActive();
        openGate({ deleted: true, skipUnlocked: true });
        renderProfileSection();
      } else {
        var msg = (res && res.message) || FRIENDLY_LB;
        if (res && res.code === 'sdk') notifyLeaderboardDown();
        showToast(msg);
      }
    }).catch(function () {
      deleteBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Delete'; }
      showToast(FRIENDLY_LB);
    });
  }

  /* ------------------------------ levels map --------------------------- */

  function openLevels() {
    if (gate.open) return;
    var prog = getLevelProgress();
    var top = Math.min(MAX_LEVEL, prog.highest + 1);
    var grid = $('level-grid');
    clear(grid);
    for (var n = 1; n <= top; n++) {
      var stars = prog.stars[String(n)] | 0;
      var cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'level-cell' +
        (stars ? ' is-done' : '') +
        (n === top ? ' is-next' : '') +
        (state.mode === 'levels' && n === state.levelNum ? ' is-current' : '');
      cell.setAttribute('data-level', n);
      cell.setAttribute('aria-label', 'Level ' + n + (stars ? ', ' + stars + ' stars' : ', not solved yet'));
      var num = document.createElement('b');
      num.textContent = n;
      var mark = document.createElement('small');
      mark.textContent = stars ? '⭐'.repeat(stars) : (n === top ? 'PLAY' : '·');
      cell.appendChild(num);
      cell.appendChild(mark);
      grid.appendChild(cell);
    }
    $('levels-sub').textContent = 'Solved ' + Object.keys(prog.stars).length + ' · same boards for everyone · tap a number to play';
    openModal('levels-modal');
    grid.scrollTop = grid.scrollHeight;
  }

  /* ------------------------------- archive ----------------------------- */

  function openArchive() {
    if (gate.open) return;
    var list = $('archive-list');
    var todayNum = paddedNumber(state.today);
    clear(list);
    for (var n = todayNum; n >= 1; n--) {
      var dateKey = dateKeyForNumber(n);
      var shape = '—';
      try { shape = gen.generatePuzzle(dateKey, DAILY_LEVEL).shapeName; } catch (e) { /* keep placeholder */ }
      var res = dailyResult(dateKey);
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'archive-row';
      row.setAttribute('aria-label', 'Daily ' + n + ', ' + prettyDate(dateKey) + ', ' + shape + (res ? ', ' + res.stars + ' stars' : ', not played'));

      var dayLabel = document.createElement('span');
      dayLabel.className = 'a-day';
      dayLabel.textContent = '#' + n + ' · ' + prettyDate(dateKey);

      var shapeLabel = document.createElement('span');
      shapeLabel.className = 'a-shape';
      shapeLabel.textContent = shape;

      var statsLine = document.createElement('span');
      statsLine.className = 'a-stats';
      statsLine.textContent = res ? 'Daily ' + starsText(res.stars) : 'Daily · not played yet';

      row.appendChild(dayLabel);
      row.appendChild(shapeLabel);
      row.appendChild(statsLine);
      row.addEventListener('click', (function (key) {
        return function () {
          closeModal($('archive-modal'));
          loadDaily(key, true);
        };
      })(dateKey));
      list.appendChild(row);
    }
    openModal('archive-modal');
  }

  /* ------------------------------- puzzles ----------------------------- */

  function resetBoardState() {
    clearHint();
    clearTimeout(state.comboTimer);
    state.combo = 0;
    state.history = [];
    state.done = false;
    state.counted = false;
    state.removed = new Set();
    state.cracked = new Set();
    state.mistakes = 0;
    state.taps = 0;
    state.hintCount = 0;
    state.hintUsed = false;
    state.tapLog = [];
    state.enterAnim = false;
  }

  function showBoardError() {
    clear(el.board);
    el.board.textContent = 'This board could not be built. Please refresh.';
    el.arrowsLeft.textContent = 'Arrows left: 0';
    el.mistakes.textContent = 'Oops: 0';
  }

  // Load level `n` (clamped to the unlocked range 1..highest+1).
  function loadLevel(n) {
    resultRankCtx = null;
    var rankNode = $('result-rank');
    if (rankNode) rankNode.hidden = true;
    var top = maxUnlocked();
    var level = Math.max(1, Math.min(top, Math.floor(n) || 1));
    state.mode = 'levels';
    state.levelNum = level;
    state.archive = false;
    resetBoardState();
    try {
      state.puzzle = gen && typeof gen.generateLevel === 'function' ? gen.generateLevel(level) : null;
    } catch (e) {
      state.puzzle = null;
    }
    if (!state.puzzle) { showBoardError(); render(); return; }
    var restored = restoreProgress();
    if (restored && state.removed.size >= state.puzzle.arrows.length) {
      // A saved level that was already cleared: start it fresh instead.
      resetBoardState();
      v2Remove('level-progress');
      restored = false;
    }
    state.enterAnim = !restored;    // fresh boards pop their arrows in
    render();
  }

  // Load the Daily for `dateKey` (today, or an archive day).
  function loadDaily(dateKey, archive) {
    resultRankCtx = null;
    var rankNode = $('result-rank');
    if (rankNode) rankNode.hidden = true;
    var key = dateKey || state.today;
    state.today = todayKey();
    state.mode = 'daily';
    state.dateKey = key;
    state.archive = !!archive && key !== state.today;
    resetBoardState();
    try {
      state.puzzle = gen ? gen.generatePuzzle(key, DAILY_LEVEL) : null;
    } catch (e) {
      state.puzzle = null;
    }
    if (!state.puzzle) { showBoardError(); render(); return; }
    var restoredDaily = restoreProgress();
    if (restoredDaily && state.removed.size >= state.puzzle.arrows.length) {
      restartBoardSilently();
      restoredDaily = false;
    }
    state.enterAnim = !restoredDaily;
    render();
  }

  function restartBoardSilently() {
    state.removed = new Set();
    state.cracked = new Set();
    state.mistakes = 0;
    state.taps = 0;
    state.tapLog = [];
    state.hintCount = 0;
    state.hintUsed = false;
    state.counted = false;
    state.done = false;
    storeRemove(progressKey(state.dateKey));
  }

  function setMode(mode) {
    if (mode === 'daily') {
      loadDaily(state.today);
      return;
    }
    // Levels mode resumes the board in progress, else plays the next level.
    var top = maxUnlocked();
    var resume = v2Get('level-progress', null);
    var start = top;
    if (resume && (resume.level | 0) >= 1 && (resume.level | 0) <= top) start = resume.level | 0;
    loadLevel(start);
  }

  function backToToday() {
    loadDaily(state.today);
    showToast('Back to today’s Daily');
  }

  /* ------------------------------- tutorial ---------------------------- */

  var tut = null;

  function tutorialPuzzle() {
    return {
      rows: 3,
      cols: 3,
      shapeName: 'Practice',
      parTaps: 3,
      mask: [[1, 1, 1], [1, 1, 1], [1, 1, 1]],
      arrows: [
        { id: 0, r: 0, c: 0, dir: 'U', len: 1, ice: false }, // free: flies off the top
        { id: 1, r: 1, c: 2, dir: 'D', len: 1, ice: false }, // free: flies off the bottom
        { id: 2, r: 1, c: 0, dir: 'R', len: 1, ice: false }  // blocked until arrow 1 leaves
      ]
    };
  }

  var TUT_TEXT = [
    ['Tap the glowing arrow to slide it out!', 'Arrows travel the way they point.'],
    ['Now try this one 👇', 'It looks free… is it?'],
    ['Blocked! Free the arrow in front first.', 'A red flash means something is in the way.'],
    ['The way is clear — one more tap!', 'You just made room for the blocked arrow. 🏹'],
    ['You’re ready! 🎉', 'Real boards hide inside shapes — and some arrows are frozen.']
  ];

  function tutPulseId() {
    return [0, 2, 1, 2, -1][tut ? tut.step : 4];
  }

  function tutRender() {
    var board = $('tut-board');
    if (!board || !tut) return;
    clear(board);
    board.appendChild(buildSvgFor(tut.puzzle, tut.removed, new Set(), tutPulseId(), true, 'Tutorial board'));

    var text = TUT_TEXT[Math.min(tut.step, 4)];
    $('tut-bubble').textContent = text[0];
    $('tut-caption').textContent = text[1];
    $('tut-continue').hidden = tut.step < 4;
    $('tut-skip').hidden = tut.step >= 4;
  }

  function tutAdvance() {
    if (!tut) return;
    var r = tut.removed;
    if (r.size >= 3) tut.step = 4;
    else if (r.has(0)) tut.step = r.has(1) ? 3 : (tut.blockedSeen ? 2 : 1);
    else tut.step = 0;
    tutRender();
  }

  function tutTap(id) {
    if (!tut || tut.step >= 4) return;
    var arrow = null;
    tut.puzzle.arrows.forEach(function (a) { if (a.id === id && !tut.removed.has(id)) arrow = a; });
    if (!arrow) return;

    var d = delta(arrow.dir);
    var alive = tut.puzzle.arrows.filter(function (a) { return !tut.removed.has(a.id); });
    var blockers = blockersFor(alive, arrow, tut.puzzle.rows, tut.puzzle.cols);

    if (blockers.length) {
      var board = $('tut-board');
      var hit = board ? board.querySelector('g.arrow[data-id="' + id + '"]') : null;
      if (hit) {
        hit.style.setProperty('--bx', d[1] * CELL * 0.13 + 'px');
        hit.style.setProperty('--by', d[0] * CELL * 0.13 + 'px');
        hit.classList.add('bump', 'hit');
        setTimeout(function () { tutRender(); }, 430);
      }
      tut.blockedSeen = true;
      tut.step = 2;
      vibrate(60);
      if (hit) {
        $('tut-bubble').textContent = TUT_TEXT[2][0];
        $('tut-caption').textContent = TUT_TEXT[2][1];
      } else {
        tutRender();
      }
      return;
    }

    tut.removed.add(arrow.id);
    var node = $('tut-board').querySelector('g.arrow[data-id="' + id + '"]');
    if (node && node.animate && !reduceMotion) {
      node.style.pointerEvents = 'none';
      node.animate([
        { transform: 'translate(0px, 0px)', opacity: 1 },
        { transform: 'translate(' + d[1] * CELL * 5 + 'px,' + d[0] * CELL * 5 + 'px)', opacity: 0 }
      ], { duration: 360, easing: 'cubic-bezier(0.4, 0, 0.9, 0.5)', fill: 'forwards' });
      setTimeout(tutAdvance, 320);
    } else {
      tutAdvance();
    }
  }

  function startTutorial() {
    tut = { puzzle: tutorialPuzzle(), removed: new Set(), step: 0, blockedSeen: false };
    openModal('tutorial');
    tutRender();
  }

  function finishTutorial(celebrate) {
    if (!tut) return;
    tut = null;
    storeSet('seenTutorial', true);
    closeModal($('tutorial'));
    if (celebrate) showToast('Good luck out there! 🏹');
  }

  /* -------------------------------- events ----------------------------- */

  function tapFrom(node, root) {
    var g = node;
    while (g && g !== root) {
      if (g.classList && g.classList.contains('arrow')) return g;
      g = g.parentNode;
    }
    return null;
  }

  function onBoardClick(event) {
    var g = tapFrom(event.target, el.board);
    if (!g) return;
    event.preventDefault();
    tapArrow(Number(g.getAttribute('data-id')));
  }

  function wire() {
    el.board.addEventListener('click', onBoardClick);
    el.board.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
      onBoardClick(event);
    });

    var tutBoard = $('tut-board');
    if (tutBoard) {
      tutBoard.addEventListener('click', function (event) {
        var g = tapFrom(event.target, tutBoard);
        if (!g) return;
        event.preventDefault();
        tutTap(Number(g.getAttribute('data-id')));
      });
    }

    var tabs = el.tabs.querySelectorAll('.tab[data-mode]');
    Array.prototype.slice.call(tabs).forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (gate.open) return;
        var mode = btn.getAttribute('data-mode');
        if (mode === state.mode && !state.archive) return;
        setMode(mode);
      });
    });

    var grid = $('level-grid');
    if (grid) {
      grid.addEventListener('click', function (event) {
        if (gate.open) return;
        var cell = event.target;
        while (cell && cell !== grid && !(cell.classList && cell.classList.contains('level-cell'))) cell = cell.parentNode;
        if (!cell || cell === grid) return;
        var n = Number(cell.getAttribute('data-level'));
        if (!n) return;
        closeModal($('levels-modal'));
        loadLevel(n);
      });
    }

    $('btn-undo').addEventListener('click', undo);
    $('btn-hint').addEventListener('click', useHint);
    $('btn-restart').addEventListener('click', openRestartConfirm);
    var helpBtn = $('btn-help');
    if (helpBtn) helpBtn.addEventListener('click', function () { if (!gate.open) openModal('help-modal'); });
    var soundBtn = $('btn-sound');
    if (soundBtn) soundBtn.addEventListener('click', toggleSound);
    $('btn-archive').addEventListener('click', openArchive);
    $('btn-today').addEventListener('click', backToToday);
    $('btn-share').addEventListener('click', shareResult);
    var rankChip = $('rank-chip');
    if (rankChip) rankChip.addEventListener('click', function () {
      if (gate.open) return;
      if (isNoLeaderboardMode()) reopenGate();
      else openLeaderboard();
    });

    initNav();
    initGate();

    var lbRefresh = $('lb-refresh');
    if (lbRefresh) lbRefresh.addEventListener('click', function () { loadLeaderboard(true, false); });
    var lbJoin = $('lb-join-btn');
    if (lbJoin) lbJoin.addEventListener('click', function () { if (!gate.open) reopenGate(); });
    var profileJoin = $('profile-join');
    if (profileJoin) profileJoin.addEventListener('click', function () { if (!gate.open) reopenGate(); });
    var deleteProfile = $('btn-delete-profile');
    if (deleteProfile) deleteProfile.addEventListener('click', openDeleteConfirm);
    var deleteYes = $('btn-delete-yes');
    if (deleteYes) deleteYes.addEventListener('click', confirmDeleteProfile);

    // Two tabs: keep state in sync when another tab changes storage.
    window.addEventListener('storage', function (event) {
      if (!event || !event.key) return;
      if (event.key === PREFIX2 + 'levels') {
        if (!$('stats-modal').hidden) fillStats();
        invalidateLeaderboard();
        return;
      }
      if (event.key !== PREFIX2 + 'player') return;
      authUser = null;
      authChecked = false;
      gate.hasRow = false;
      invalidateLeaderboard();
      if (!$('leaderboard-modal').hidden) loadLeaderboard(true, false);
      if (!$('stats-modal').hidden) refreshProfile();
    });
    $('btn-replay-tutorial').addEventListener('click', function () {
      closeModal($('help-modal'));
      startTutorial();
    });
    $('confirm-yes').addEventListener('click', restartBoard);
    $('tut-skip').addEventListener('click', function () { finishTutorial(false); });
    $('tut-continue').addEventListener('click', function () { finishTutorial(true); });

    Array.prototype.slice.call(document.querySelectorAll('[data-close]')).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var overlay = btn;
        while (overlay && !overlay.classList.contains('overlay')) overlay = overlay.parentNode;
        if (overlay && overlay.id === 'name-gate') return; // gate is never dismissible
        closeModal(overlay);
      });
    });

    MODAL_IDS.forEach(function (id) {
      if (id === 'tutorial') return;
      var overlay = $(id);
      if (!overlay) return;
      overlay.addEventListener('click', function (event) {
        if (event.target === overlay) closeModal(overlay);
      });
    });

    document.addEventListener('keydown', function (event) {
      if (gate.open) {
        // Gate is modal: trap Tab, ignore Escape/backdrop and all game shortcuts.
        if (event.key === 'Tab') { trapGateFocus(event); return; }
        if (event.key === 'Escape') { event.preventDefault(); return; }
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      var tag = (event.target && event.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      if (event.key === 'Escape') { closeAllModals(); return; }

      var anyOpen = MODAL_IDS.some(function (id) { return !$(id).hidden; });
      if (anyOpen || !state.puzzle) return;

      var key = String(event.key || '').toLowerCase();
      if (key === 'u' || key === 'z' || event.key === 'Backspace') { event.preventDefault(); undo(); }
      else if (key === 'h') { event.preventDefault(); useHint(); }
      else if (key === 'r') { event.preventDefault(); openRestartConfirm(); }
    });
  }

  function tickDay() {
    var now = todayKey();
    if (now === state.today) return;
    state.today = now;
    if (state.mode === 'levels') { loadLevel(state.levelNum); return; }
    if (state.archive) return; // finish the archive board first
    showToast('New Daily available!', 'Load', function () {
      loadDaily(state.today);
      showToast('Fresh Daily — good luck! 🏹');
    }, 8000);
  }

  function initParticles() {
    var host = $('particles');
    if (!host || reduceMotion) return;
    clear(host);
    for (var i = 0; i < 14; i++) {
      var dot = document.createElement('span');
      dot.className = 'particle';
      dot.style.setProperty('--x', (Math.random() * 100).toFixed(1) + '%');
      dot.style.setProperty('--dur', (11 + Math.random() * 12).toFixed(1) + 's');
      dot.style.setProperty('--delay', (-Math.random() * 18).toFixed(1) + 's');
      dot.style.setProperty('--drift', (Math.random() * 90 - 45).toFixed(0) + 'px');
      dot.style.opacity = '0';
      host.appendChild(dot);
    }
  }

  /* --------------------------------- boot ------------------------------ */

  function boot() {
    state.today = todayKey();
    state.dateKey = state.today;
    state.mode = 'levels'; // Levels is the default for new and returning players.

    if (!gen || typeof gen.generateLevel !== 'function' || typeof gen.generatePuzzle !== 'function') {
      el.board.textContent = 'The puzzle engine did not load. Please refresh the page.';
      return;
    }

    initParticles();
    renderSoundButton();
    wire();
    setMode('levels');
    renderRankChip();
    startGateFlow();        // required name gate, or returning-player check
    updateCountdown();
    setInterval(tickDay, 60000);
    setInterval(function () {
      if (!$('result-modal').hidden) updateCountdown();
    }, 1000);
  }

  boot();
})();
