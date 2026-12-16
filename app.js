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
  var auth = window.QuiverAuth || null;   // optional leaderboard API (auth.js)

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
  // `highest` is the highest level completed (0 = none). Only the next
  // level beyond it (highest + 1) is unlocked.
  function getLevelProgress() {
    var p = v2Get('levels', null);
    if (!p || typeof p !== 'object') p = {};
    var stars = (p.stars && typeof p.stars === 'object') ? p.stars : {};
    var clean = {};
    Object.keys(stars).forEach(function (k) {
      var n = parseInt(k, 10);
      var s = stars[k] | 0;
      if (n >= 1 && s >= 1) clean[String(n)] = Math.min(3, s);
    });
    return { highest: Math.max(0, p.highest | 0), stars: clean };
  }

  function saveLevelProgress(p) { v2Set('levels', { highest: p.highest, stars: p.stars }); }

  function levelStars(n) {
    var p = getLevelProgress();
    return p.stars[String(n)] | 0;
  }

  function maxUnlocked() {
    return getLevelProgress().highest + 1;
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

  var LB_TTL = 60000;
  var FRIENDLY_LB = 'Could not reach the leaderboard. Try again.';   // mirrors auth.js FRIENDLY
  var authUser = null;          // Supabase user for the saved player, or null
  var authChecked = false;
  var leaderboard = { cache: null, at: 0, seq: 0 };
  var joinBusy = false;
  var deleteBusy = false;
  var playerEpoch = 0;
  var downToastAt = 0;
  var syncState = { inFlight: false, pending: false, timer: null, lastFailAt: 0, lastSent: null };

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
    if (state.mode === 'levels') {
      recordLevelWin();
      v2Remove('level-progress');
      syncProgress(false);   // background leaderboard sync, never blocks the win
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
    requestAnimationFrame(function () { el.toast.classList.add('is-in'); });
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
    if (!overlay) return;
    lastFocus = document.activeElement;
    overlay.hidden = false;
    if (reduceMotion) { overlay.classList.add('is-open'); return; }
    requestAnimationFrame(function () { overlay.classList.add('is-open'); });
  }

  function closeModal(overlay) {
    if (!overlay) return;
    overlay.classList.remove('is-open');
    if (reduceMotion) { overlay.hidden = true; return; }
    setTimeout(function () { if (!overlay.classList.contains('is-open')) overlay.hidden = true; }, 210);
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
  }

  var MODAL_IDS = ['help-modal', 'stats-modal', 'leaderboard-modal', 'join-modal', 'delete-modal', 'levels-modal', 'archive-modal', 'result-modal', 'confirm-modal', 'tutorial'];

  function closeAllModals() {
    MODAL_IDS.forEach(function (id) {
      if (id === 'tutorial') return; // the tutorial closes via its own buttons
      var overlay = $(id);
      if (overlay && !overlay.hidden) closeModal(overlay);
    });
  }

  /** Replace the default hint text of the confirm dialog (used for restart). */
  function openRestartConfirm() {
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

  // Local level progress in the shape the leaderboard RPC expects.
  function localTotals() {
    var prog = getLevelProgress();
    var stars = 0;
    Object.keys(prog.stars).forEach(function (k) { stars += prog.stars[k]; });
    return { level: prog.highest, stars: stars };
  }

  function notifyLeaderboardDown() {
    var now = Date.now();
    if (now - downToastAt < 4000) return;   // avoid double toasts from one action
    downToastAt = now;
    showToast(FRIENDLY_LB, null, null, 2600);
  }

  // Checks the saved Supabase session. No saved player => plain guest, no SDK load.
  function refreshAuthState() {
    var saved = getSavedPlayer();
    if (!authEnabled() || !saved) {
      authUser = null;
      authChecked = true;
      return Promise.resolve({ ok: true, user: null });
    }
    return auth.getSessionUser().then(function (res) {
      authChecked = true;
      if (!res || !res.ok) {
        authUser = null;
        if (res && res.reason === 'sdk') notifyLeaderboardDown();
        return { ok: false, reason: res && res.reason, user: null };
      }
      authUser = res.user || null;
      return res;
    }).catch(function () {
      authChecked = true;
      authUser = null;
      return { ok: false, reason: 'error', user: null };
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
    syncState.lastFailAt = 0;
    syncState.lastSent = null;
    playerEpoch += 1;
  }

  function scheduleSyncRetry(delay) {
    if (syncState.timer) return;    // already retrying within the minute
    syncState.timer = setTimeout(function () {
      syncState.timer = null;
      syncProgress(false);
    }, Math.max(1000, delay || 60000));
  }

  // Background sync: fire-and-forget, at most one retry per minute after a failure.
  function syncProgress(forceNow) {
    if (!authEnabled() || !getSavedPlayer()) return;
    var now = Date.now();
    if (!forceNow && syncState.lastFailAt && now - syncState.lastFailAt < 60000) {
      scheduleSyncRetry(60000 - (now - syncState.lastFailAt));
      return;
    }
    if (syncState.inFlight) { syncState.pending = true; return; }
    var totals = localTotals();
    var prevLevel = syncState.lastSent ? syncState.lastSent.level : 0;
    var prevStars = syncState.lastSent ? syncState.lastSent.stars : 0;
    if (syncState.lastSent && totals.level <= prevLevel && totals.stars <= prevStars) return;
    // Progress only goes up: never send lower than what this session already sent.
    var sendLevel = Math.max(totals.level, prevLevel);
    var sendStars = Math.max(totals.stars, prevStars);
    syncState.inFlight = true;
    syncState.pending = false;
    if (syncState.timer) { clearTimeout(syncState.timer); syncState.timer = null; }
    var epoch = playerEpoch;

    function done(ok) {
      if (epoch !== playerEpoch) return;   // player changed/removed mid-request
      syncState.inFlight = false;
      if (ok) {
        syncState.lastSent = { level: sendLevel, stars: sendStars };
        syncState.lastFailAt = 0;
        invalidateLeaderboard();
        if (!$('leaderboard-modal').hidden) loadLeaderboard(true);
        if (!$('stats-modal').hidden) refreshProfile();
        if (syncState.pending) {
          syncState.pending = false;
          syncProgress(false);
        }
      } else {
        syncState.lastFailAt = Date.now();
        syncState.pending = false;
        scheduleSyncRetry(60000);
      }
    }

    auth.getSessionUser().then(function (res) {
      if (epoch !== playerEpoch) return;
      if (!res || !res.ok) {
        if (res && res.reason === 'sdk') notifyLeaderboardDown();
        done(false);
        return;
      }
      if (!res.user) {
        // Saved nickname but no session: treat as guest ("Rejoin"); retry quietly later.
        authUser = null;
        done(false);
        return;
      }
      authUser = res.user;
      return auth.submitProgress(sendLevel, sendStars).then(function (r) {
        done(!!(r && r.ok));
      });
    }).catch(function () { done(false); });
  }

  function renderProfileSection() {
    var sec = $('profile-section');
    if (!sec) return;
    if (!authEnabled()) { sec.hidden = true; return; }
    sec.hidden = false;
    var saved = getSavedPlayer();
    var asEl = $('profile-as');
    var rankEl = $('profile-rank');
    var del = $('btn-delete-profile');
    var joinBtn = $('profile-join');
    if (saved && authUser) {
      asEl.textContent = 'Playing as ' + saved.nickname;
      rankEl.textContent = 'Rank: …';
      asEl.hidden = false;
      rankEl.hidden = false;
      del.hidden = false;
      joinBtn.hidden = true;
    } else if (saved) {
      asEl.textContent = 'Playing as guest';
      rankEl.textContent = 'Rejoin the leaderboard as ' + saved.nickname + '?';
      asEl.hidden = false;
      rankEl.hidden = false;
      del.hidden = true;
      joinBtn.hidden = false;
      joinBtn.textContent = 'Rejoin';
    } else {
      asEl.textContent = 'Playing as guest';
      rankEl.textContent = 'Join the leaderboard to see your rank.';
      asEl.hidden = false;
      rankEl.hidden = false;
      del.hidden = true;
      joinBtn.hidden = false;
      joinBtn.textContent = 'Join the leaderboard';
    }
  }

  function refreshProfile() {
    if (!authEnabled()) { renderProfileSection(); return Promise.resolve(); }
    renderProfileSection();
    return refreshAuthState().then(function () {
      renderProfileSection();
      var saved = getSavedPlayer();
      if (!saved || !authUser) return;
      var rankEl = $('profile-rank');
      return auth.fetchMyRank().then(function (res) {
        var savedNow = getSavedPlayer();
        if (!savedNow || savedNow.nickname !== saved.nickname || !authUser || !rankEl) return;
        if (!res || !res.ok) {
          if (res && res.code === 'sdk') notifyLeaderboardDown();
          rankEl.textContent = FRIENDLY_LB;
          return;
        }
        if (!res.row) { rankEl.textContent = 'Not ranked yet'; return; }
        rankEl.textContent = 'Rank #' + res.row.rank;
      });
    }).catch(function () {});
  }

  function lbRowEl(row, isMe, pinned) {
    var div = document.createElement('div');
    div.className = 'lb-row' + (isMe ? ' is-me' : '') + (pinned ? ' is-pinned' : '');
    div.setAttribute('role', 'listitem');
    if (row.rank !== undefined && row.rank !== null && row.rank !== '') div.setAttribute('data-rank', String(row.rank));
    var rank = document.createElement('span');
    rank.className = 'lb-rank';
    rank.textContent = row.rank !== undefined && row.rank !== null && row.rank !== '' ? String(row.rank) : '—';
    var name = document.createElement('span');
    name.className = 'lb-name';
    name.textContent = row.nickname || '';
    if (isMe) {
      var you = document.createElement('em');
      you.className = 'lb-you';
      you.textContent = 'You';
      name.appendChild(you);
    }
    var level = document.createElement('span');
    level.className = 'lb-level';
    level.textContent = String(row.highest_level || 0);
    var stars = document.createElement('span');
    stars.className = 'lb-stars';
    stars.textContent = String(row.total_stars || 0);
    div.appendChild(rank);
    div.appendChild(name);
    div.appendChild(level);
    div.appendChild(stars);
    div.setAttribute('aria-label', 'Rank ' + (row.rank !== undefined && row.rank !== null ? row.rank : 'unranked') +
      ', ' + (row.nickname || 'player') + ', level ' + (row.highest_level || 0) +
      ', ' + (row.total_stars || 0) + ' stars' + (isMe ? ', you' : ''));
    return div;
  }

  function lbMessage(text, isError) {
    var list = $('lb-list');
    var head = $('lb-head');
    if (head) head.hidden = true;
    if (!list) return;
    clear(list);
    var p = document.createElement('p');
    p.className = 'lb-msg' + (isError ? ' lb-msg--error' : '');
    p.textContent = text;
    list.appendChild(p);
  }

  function lbSetBanner() {
    var banner = $('lb-banner');
    if (!banner) return;
    if (!authEnabled()) { banner.hidden = true; return; }
    var saved = getSavedPlayer();
    if (saved && authUser) { banner.hidden = true; return; }
    var text = $('lb-banner-text');
    var btn = $('lb-join-btn');
    banner.hidden = false;
    if (saved) {
      text.textContent = 'Rejoin the leaderboard as ' + saved.nickname;
      btn.textContent = 'Rejoin';
    } else {
      text.textContent = 'Join the leaderboard';
      btn.textContent = 'Join';
    }
  }

  function lbRenderRows(rows, myRank, myRankError) {
    var list = $('lb-list');
    var head = $('lb-head');
    var refresh = $('lb-refresh');
    if (refresh) refresh.disabled = false;
    if (!list) return;
    clear(list);
    if (head) head.hidden = !rows.length;
    if (!rows.length) {
      var empty = document.createElement('p');
      empty.className = 'lb-msg';
      empty.textContent = 'No players yet, be the first!';
      list.appendChild(empty);
    }
    var saved = getSavedPlayer();
    var active = !!(saved && authUser);
    var myNick = active ? saved.nickname.toLowerCase() : '';
    var foundMe = false;
    rows.forEach(function (row) {
      var isMe = !!myNick && String(row.nickname).toLowerCase() === myNick;
      if (isMe) foundMe = true;
      list.appendChild(lbRowEl(row, isMe, false));
    });
    if (!active || foundMe) return;
    if (myRank && myRank.nickname) {
      var note = document.createElement('p');
      note.className = 'lb-pin-note';
      note.textContent = 'Your rank';
      list.appendChild(note);
      list.appendChild(lbRowEl({
        rank: myRank.rank,
        nickname: myRank.nickname || saved.nickname,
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

  function renderLeaderboardComingSoon() {
    var banner = $('lb-banner');
    var refresh = $('lb-refresh');
    var sub = $('lb-sub');
    if (banner) banner.hidden = true;
    if (refresh) refresh.hidden = true;
    if (sub) sub.hidden = true;
    lbMessage('Leaderboard coming soon', false);
  }

  function renderLeaderboardLoading() {
    var refresh = $('lb-refresh');
    var sub = $('lb-sub');
    if (refresh) { refresh.hidden = false; refresh.disabled = true; }
    if (sub) {
      sub.hidden = false;
      sub.textContent = 'Best levels and stars from QUIVER players';
    }
    lbMessage('Loading…', false);
  }

  function renderLeaderboardError() {
    var refresh = $('lb-refresh');
    if (refresh) { refresh.hidden = false; refresh.disabled = false; }
    lbMessage(FRIENDLY_LB, true);
  }

  function loadLeaderboard(force) {
    if (!authEnabled()) { renderLeaderboardComingSoon(); return; }
    var seq = ++leaderboard.seq;
    var refresh = $('lb-refresh');
    if (refresh) refresh.hidden = false;
    lbSetBanner();
    var now = Date.now();
    if (!force && leaderboard.cache && now - leaderboard.at < LB_TTL) {
      if (refresh) refresh.disabled = false;
      lbRenderRows(leaderboard.cache.rows, leaderboard.cache.myRank, leaderboard.cache.myRankError);
      return;
    }
    renderLeaderboardLoading();
    refreshAuthState().then(function (st) {
      if (seq !== leaderboard.seq) return;
      lbSetBanner();
      if (st && st.ok === false && st.reason === 'sdk') {
        renderLeaderboardError();
        return;
      }
      return auth.fetchLeaderboard(50).then(function (res) {
        if (seq !== leaderboard.seq) return;
        if (!res || !res.ok) {
          if (res && res.code === 'sdk') notifyLeaderboardDown();
          renderLeaderboardError();
          return;
        }
        var rows = res.rows || [];
        var saved = getSavedPlayer();
        var active = !!(saved && authUser);
        var myNick = active ? saved.nickname.toLowerCase() : '';
        var inTop = !!myNick && rows.some(function (r) {
          return String(r.nickname).toLowerCase() === myNick;
        });
        var needRank = !!(active && !inTop);
        var rankPromise = needRank ? auth.fetchMyRank() : Promise.resolve({ ok: true, row: null });
        return rankPromise.then(function (rankRes) {
          if (seq !== leaderboard.seq) return;
          var myRank = null;
          var myRankError = false;
          if (needRank) {
            if (rankRes && rankRes.ok) myRank = rankRes.row;
            else {
              myRankError = true;
              if (rankRes && rankRes.code === 'sdk') notifyLeaderboardDown();
            }
          }
          leaderboard.cache = { rows: rows, myRank: myRank, myRankError: myRankError };
          leaderboard.at = Date.now();
          lbRenderRows(rows, myRank, myRankError);
        });
      });
    }).catch(function () {
      if (seq !== leaderboard.seq) return;
      renderLeaderboardError();
    });
  }

  function openLeaderboard() {
    openModal('leaderboard-modal');
    if (!authEnabled()) { renderLeaderboardComingSoon(); return; }
    loadLeaderboard(false);
  }

  function setJoinError(message) {
    var err = $('join-error');
    if (!err) return;
    if (message) {
      err.textContent = message;
      err.hidden = false;
    } else {
      err.textContent = '';
      err.hidden = true;
    }
  }

  function updateJoinState() {
    var input = $('join-nickname');
    var hint = $('join-nickname-hint');
    var terms = $('join-terms');
    var btn = $('join-submit');
    if (!input || !hint || !terms || !btn) return null;
    var raw = input.value;
    var v = (auth && typeof auth.validateNickname === 'function')
      ? auth.validateNickname(raw)
      : { ok: false, message: 'Leaderboard unavailable' };
    input.setAttribute('aria-invalid', raw.trim() && !v.ok ? 'true' : 'false');
    if (!raw.trim()) {
      hint.textContent = '3–16 characters: letters, digits, underscore and single spaces.';
      hint.className = 'field-hint';
    } else if (!v.ok) {
      hint.textContent = v.message;
      hint.className = 'field-hint is-error';
    } else {
      hint.textContent = 'Looks good — your name cannot be changed later.';
      hint.className = 'field-hint is-ok';
    }
    btn.disabled = !(v.ok && terms.checked && !joinBusy);
    return v;
  }

  function openJoin(prefill) {
    if (!authEnabled()) return;
    joinBusy = false;
    var input = $('join-nickname');
    var terms = $('join-terms');
    var btn = $('join-submit');
    if (!input || !terms || !btn) return;
    input.value = typeof prefill === 'string' ? prefill : '';
    terms.checked = false;
    btn.textContent = 'Join';
    setJoinError('');
    updateJoinState();
    openModal('join-modal');
    try { input.focus(); } catch (e) { /* ignore */ }
  }

  function submitJoin() {
    if (joinBusy || !authEnabled()) return;
    var v = updateJoinState();
    var terms = $('join-terms');
    if (!v || !v.ok || !terms || !terms.checked) return;
    if (getSavedPlayer() && authUser) {
      closeModal($('join-modal'));
      showToast('You’re already on the leaderboard');
      return;
    }
    var savedBefore = getSavedPlayer();
    joinBusy = true;
    setJoinError('');
    var btn = $('join-submit');
    btn.disabled = true;
    btn.textContent = 'Joining…';
    auth.joinNickname(v.name, { fresh: !savedBefore }).then(function (res) {
      joinBusy = false;
      btn.textContent = 'Join';
      if (res && res.ok) {
        savePlayer(res.nickname || v.name);
        authUser = res.user || null;
        authChecked = true;
        resetSync();
        invalidateLeaderboard();
        closeModal($('join-modal'));
        var nick = res.nickname || v.name;
        showToast('You’re on the leaderboard as ' + nick);
        renderProfileSection();
        if (!$('leaderboard-modal').hidden) loadLeaderboard(true);
        syncProgress(true);   // immediately send local level + stars
        if (!$('stats-modal').hidden) refreshProfile();
      } else {
        var code = res && res.code;
        var msg = code === 'taken' ? 'That name is taken, try another'
          : code === 'invalid' ? (res.message || 'Please choose a different name')
          : (res && res.message) || FRIENDLY_LB;
        if (code === 'sdk' || code === 'auth' || code === 'error') notifyLeaderboardDown();
        setJoinError(msg);
        updateJoinState();
        if (!$('leaderboard-modal').hidden) lbSetBanner();
      }
    }).catch(function () {
      joinBusy = false;
      btn.textContent = 'Join';
      setJoinError(FRIENDLY_LB);
      updateJoinState();
    });
  }

  function openDeleteConfirm() {
    if (!getSavedPlayer() || !authEnabled()) return;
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
    auth.deleteProfile().then(function (res) {
      deleteBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Delete'; }
      if (res && res.ok) {
        removeSavedPlayer();
        authUser = null;
        authChecked = true;
        resetSync();
        invalidateLeaderboard();
        closeModal($('delete-modal'));
        showToast('Leaderboard profile deleted');
        renderProfileSection();
        if (!$('leaderboard-modal').hidden) loadLeaderboard(true);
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

  function initNotice() {
    var bar = $('storage-notice');
    if (!bar) return;
    if (v2Get('noticeSeen', false)) {
      bar.hidden = true;
      document.body.classList.remove('has-notice');
      return;
    }
    bar.hidden = false;
    document.body.classList.add('has-notice');
  }

  function dismissNotice() {
    v2Set('noticeSeen', true);
    var bar = $('storage-notice');
    if (bar) bar.hidden = true;
    document.body.classList.remove('has-notice');
  }

  /* ------------------------------ levels map --------------------------- */

  function openLevels() {
    var prog = getLevelProgress();
    var top = prog.highest + 1;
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
        var mode = btn.getAttribute('data-mode');
        if (mode === state.mode && !state.archive) return;
        setMode(mode);
      });
    });

    var grid = $('level-grid');
    if (grid) {
      grid.addEventListener('click', function (event) {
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
    $('btn-help').addEventListener('click', function () { openModal('help-modal'); });
    var soundBtn = $('btn-sound');
    if (soundBtn) soundBtn.addEventListener('click', toggleSound);
    $('btn-levels').addEventListener('click', openLevels);
    $('btn-leaderboard').addEventListener('click', openLeaderboard);
    $('btn-stats').addEventListener('click', openStats);
    $('btn-archive').addEventListener('click', openArchive);
    $('btn-today').addEventListener('click', backToToday);
    $('btn-share').addEventListener('click', shareResult);

    var lbRefresh = $('lb-refresh');
    if (lbRefresh) lbRefresh.addEventListener('click', function () { loadLeaderboard(true); });
    var lbJoin = $('lb-join-btn');
    if (lbJoin) lbJoin.addEventListener('click', function () {
      var saved = getSavedPlayer();
      openJoin(saved && !authUser ? saved.nickname : '');
    });
    var joinInput = $('join-nickname');
    if (joinInput) joinInput.addEventListener('input', function () {
      setJoinError('');
      updateJoinState();
    });
    var joinTerms = $('join-terms');
    if (joinTerms) joinTerms.addEventListener('change', function () {
      updateJoinState();
    });
    var joinSubmit = $('join-submit');
    if (joinSubmit) joinSubmit.addEventListener('click', submitJoin);
    var joinLinks = document.querySelectorAll('#join-modal a');
    Array.prototype.slice.call(joinLinks).forEach(function (a) {
      a.addEventListener('click', function (e) { e.stopPropagation(); });
    });
    var profileJoin = $('profile-join');
    if (profileJoin) profileJoin.addEventListener('click', function () {
      var saved = getSavedPlayer();
      openJoin(saved && !authUser ? saved.nickname : '');
    });
    var deleteProfile = $('btn-delete-profile');
    if (deleteProfile) deleteProfile.addEventListener('click', openDeleteConfirm);
    var deleteYes = $('btn-delete-yes');
    if (deleteYes) deleteYes.addEventListener('click', confirmDeleteProfile);
    var noticeOk = $('notice-ok');
    if (noticeOk) noticeOk.addEventListener('click', dismissNotice);

    // Two tabs: keep state in sync when another tab changes storage.
    window.addEventListener('storage', function (event) {
      if (!event || !event.key) return;
      if (event.key === PREFIX2 + 'noticeSeen' && event.newValue) {
        var bar = $('storage-notice');
        if (bar) bar.hidden = true;
        document.body.classList.remove('has-notice');
        return;
      }
      if (event.key === PREFIX2 + 'levels') {
        if (!$('stats-modal').hidden) fillStats();
        invalidateLeaderboard();
        return;
      }
      if (event.key !== PREFIX2 + 'player') return;
      authUser = null;
      authChecked = false;
      invalidateLeaderboard();
      if (!$('join-modal').hidden && getSavedPlayer()) {
        closeModal($('join-modal'));
        showToast('You’re on the leaderboard as ' + getSavedPlayer().nickname);
      }
      if (!$('leaderboard-modal').hidden) loadLeaderboard(false);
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

  function debugMode() {
    try {
      return /[?&]debug=1(?:&|$)/.test((window.location && window.location.search) || '');
    } catch (e) {
      return false;
    }
  }

  // ?debug=1: print config / SDK / session / get_leaderboard(3) to the console (never the key).
  function runDebug() {
    if (auth && typeof auth.debugLeaderboard === 'function') auth.debugLeaderboard();
    else console.warn('[QUIVER debug] auth.js is not loaded — leaderboard disabled.');
  }

  function boot() {
    state.today = todayKey();
    state.dateKey = state.today;
    state.mode = 'levels'; // Levels is the default for new and returning players.

    if (!gen || typeof gen.generateLevel !== 'function' || typeof gen.generatePuzzle !== 'function') {
      el.board.textContent = 'The puzzle engine did not load. Please refresh the page.';
      return;
    }

    initParticles();
    initNotice();
    renderSoundButton();
    wire();
    setMode('levels');
    if (authEnabled() && getSavedPlayer()) syncProgress(false);
    if (debugMode()) runDebug();
    updateCountdown();
    setInterval(tickDay, 60000);
    setInterval(function () {
      if (!$('result-modal').hidden) updateCountdown();
    }, 1000);

    if (!storeGet('seenTutorial', false)) startTutorial();
  }

  boot();
})();
