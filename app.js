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
    done: false,
    counted: false,
    archive: false
  };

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

  function buildDefs(ns) {
    var defs = svgNode('defs');
    var dots = svgNode('pattern', { id: ns + '-dots', width: 18, height: 18, patternUnits: 'userSpaceOnUse' });
    dots.appendChild(svgNode('circle', { cx: 2, cy: 2, r: 1.1, fill: 'rgba(255,255,255,0.11)' }));
    defs.appendChild(dots);

    COLOURS.forEach(function (colour, i) {
      var f = svgNode('filter', { id: ns + '-glow-' + i, x: '-60%', y: '-60%', width: '220%', height: '220%' });
      f.appendChild(svgNode('feDropShadow', { dx: 0, dy: 0, stdDeviation: 4, 'flood-color': colour, 'flood-opacity': 0.6 }));
      defs.appendChild(f);
    });
    var ice = svgNode('filter', { id: ns + '-glow-ice', x: '-60%', y: '-60%', width: '220%', height: '220%' });
    ice.appendChild(svgNode('feDropShadow', { dx: 0, dy: 0, stdDeviation: 4, 'flood-color': ICE_COLOUR, 'flood-opacity': 0.7 }));
    defs.appendChild(ice);
    return defs;
  }

  function arrowLabel(a) {
    var dir = { U: 'up', D: 'down', L: 'left', R: 'right' }[a.dir] || 'right';
    return 'Arrow ' + (a.id + 1) + ', pointing ' + dir + ', ' + a.len + (a.len > 1 ? ' cells' : ' cell') + (a.ice ? ', ice' : '');
  }

  function drawArrow(a, m, ns, opts) {
    var d = delta(a.dir), dr = d[0], dc = d[1];
    var colour = a.ice ? ICE_COLOUR : COLOURS[a.id % COLOURS.length];
    var glow = 'url(#' + ns + '-glow-' + (a.ice ? 'ice' : a.id % COLOURS.length) + ')';

    var tailX = m.pad + a.c * m.cell + m.cell / 2;
    var tailY = m.pad + a.r * m.cell + m.cell / 2;
    var headX = tailX + dc * (a.len - 1) * m.cell;
    var headY = tailY + dr * (a.len - 1) * m.cell;

    var tipX = headX + dc * m.cell * 0.34;
    var tipY = headY + dr * m.cell * 0.34;
    var baseX = headX - dc * m.cell * 0.18;
    var baseY = headY - dr * m.cell * 0.18;
    var half = m.cell * 0.38;
    var px = -dr, py = dc;
    var startX = tailX - dc * m.cell * 0.04;
    var startY = tailY - dr * m.cell * 0.04;

    var attrs = {
      class: 'arrow' + (a.ice ? ' arrow--ice' : ''),
      'data-id': a.id,
      filter: glow,
      role: 'button',
      'aria-label': arrowLabel(a)
    };
    if (opts.interactive !== false) attrs.tabindex = '0';

    var g = svgNode('g', attrs);

    // Invisible, generous hit area (helps thumbs on a grid of 9x9).
    if (a.len === 1) {
      g.appendChild(svgNode('circle', {
        cx: tailX, cy: tailY, r: m.cell * 0.46,
        fill: '#000', 'fill-opacity': '0.001', stroke: 'none'
      }));
    } else {
      g.appendChild(svgNode('line', {
        x1: tailX, y1: tailY, x2: headX, y2: headY,
        stroke: '#000', 'stroke-opacity': '0.001', 'stroke-width': m.cell * 0.82, 'stroke-linecap': 'round'
      }));
    }

    // Two-cell-or-longer arrows get a shaft; a single cell is just a clean head.
    if (a.len > 1) {
      g.appendChild(svgNode('line', {
        x1: startX, y1: startY, x2: baseX, y2: baseY,
        stroke: colour, 'stroke-width': m.cell * 0.24, 'stroke-linecap': 'round'
      }));
    }
    g.appendChild(svgNode('polygon', {
      points: [
        tipX + ',' + tipY,
        (baseX + px * half) + ',' + (baseY + py * half),
        (baseX - px * half) + ',' + (baseY - py * half)
      ].join(' '),
      fill: colour
    }));

    if (a.ice) {
      // Put the snowflake near the tail so it never hides under the arrowhead.
      var frac = a.len > 1 ? 0.3 : 0;
      var midX = tailX + dc * (headX - tailX) * frac;
      var midY = tailY + dr * (headY - tailY) * frac;
      var mark = svgNode('text', { x: midX, y: midY, class: 'ice-mark', 'font-size': (m.cell * 0.28).toFixed(1) });
      mark.textContent = '❄';
      g.appendChild(mark);

      if (opts.cracked && opts.cracked.has(a.id)) {
        var jag = [
          'M' + (midX - px * m.cell * 0.24) + ' ' + (midY - py * m.cell * 0.24),
          'L' + (midX + dc * m.cell * 0.1 - px * m.cell * 0.02) + ' ' + (midY + dr * m.cell * 0.1 - py * m.cell * 0.02),
          'L' + (midX + px * m.cell * 0.2 + dc * m.cell * 0.02) + ' ' + (midY + py * m.cell * 0.2 + dr * m.cell * 0.02)
        ].join(' ');
        g.appendChild(svgNode('path', { d: jag, class: 'ice-crack', 'stroke-width': (m.cell * 0.03).toFixed(2) }));
      }
    }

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

  function buildSvgFor(p, removed, cracked, hintId, interactive, label) {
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
    svg.appendChild(buildDefs(ns));

    svg.appendChild(svgNode('rect', {
      x: m.pad, y: m.pad, width: p.cols * m.cell, height: p.rows * m.cell,
      rx: 16, fill: 'url(#' + ns + '-dots)'
    }));

    for (var r = 0; r < p.rows; r++) {
      for (var c = 0; c < p.cols; c++) {
        if (!p.mask[r][c]) continue;
        svg.appendChild(svgNode('rect', {
          x: m.pad + c * m.cell + 3, y: m.pad + r * m.cell + 3,
          width: m.cell - 6, height: m.cell - 6, rx: 11, class: 'tile'
        }));
      }
    }

    var opts = { cracked: cracked, hintId: hintId, interactive: interactive !== false };
    var hinted = null;
    alive.forEach(function (a) {
      if (a.id === hintId) { hinted = a; return; }
      svg.appendChild(drawArrow(a, m, ns, opts));
    });
    // Draw the hinted arrow last so its pulsing ring sits on top.
    if (hinted) svg.appendChild(drawArrow(hinted, m, ns, opts));
    return svg;
  }

  function buildBoardSvg() {
    var label = state.mode === 'levels' ? 'Level ' + state.levelNum + ' board' : 'Daily board';
    return buildSvgFor(state.puzzle, state.removed, state.cracked, state.hintId, true, label);
  }

  /* ------------------------------- render ------------------------------ */

  function renderBoard() {
    clear(el.board);
    if (!state.puzzle) return;
    el.board.appendChild(buildBoardSvg());
    if (state.done) {
      var stars = state.mode === 'levels'
        ? levelStars(state.levelNum) || starsFor(state.mistakes)
        : (dailyResult(state.dateKey) ? dailyResult(state.dateKey).stars : starsFor(state.mistakes));
      el.badge.hidden = false;
      el.badge.textContent = 'Solved ' + '⭐'.repeat(stars);
    } else {
      el.badge.hidden = true;
    }
  }

  function renderInfo() {
    if (!state.puzzle) return;
    var prefix = state.mode === 'levels' ? 'Shape: ' : (state.archive ? 'Shape: ' : 'Today’s shape: ');
    el.shape.textContent = prefix + state.puzzle.shapeName;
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

    var d = delta(arrow.dir);
    var bumpX = d[1] * CELL * 0.13;
    var bumpY = d[0] * CELL * 0.13;
    var hit = arrowNodes(arrow.id);
    hit.forEach(function (g) {
      g.style.setProperty('--bx', bumpX + 'px');
      g.style.setProperty('--by', bumpY + 'px');
      g.classList.add('bump', 'hit');
    });
    var blockedNodes = [];
    blockers.forEach(function (id) { blockedNodes = blockedNodes.concat(arrowNodes(id)); });
    blockedNodes.forEach(function (g) { g.classList.add('hit'); });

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
    if (!reduceMotion) {
      el.board.classList.add('is-won');
      setTimeout(function () { el.board.classList.remove('is-won'); }, 1800);
      confettiBurst();
    }
    setTimeout(openResult, reduceMotion ? 120 : 950);
  }

  /* ------------------------------- effects ----------------------------- */

  function slide(node, dx, dy, duration, delay, fromOpacity) {
    if (!node.animate) {
      if (node.parentNode) node.parentNode.removeChild(node);
      return;
    }
    var anim = node.animate([
      { transform: 'translate(0px, 0px)', opacity: fromOpacity },
      { transform: 'translate(' + (dx * 0.65) + 'px,' + (dy * 0.65) + 'px)', opacity: fromOpacity, offset: 0.6 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px)', opacity: 0 }
    ], { duration: duration, delay: delay, easing: 'cubic-bezier(0.42, 0, 0.9, 0.55)', fill: 'forwards' });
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
    [flyer, ghostA, ghostB].forEach(function (g) {
      g.removeAttribute('data-id');
      g.removeAttribute('tabindex');
      g.style.pointerEvents = 'none';
      svg.appendChild(g);
    });
    slide(ghostB, dx, dy, 560, 0, 0.16);
    slide(ghostA, dx, dy, 500, 0, 0.32);
    slide(flyer, dx, dy, 430, 0, 1);

    // Sparkle burst where the arrow used to sit.
    var cx = m.pad + (arrow.c + d[1] * (arrow.len - 1) / 2) * m.cell + m.cell / 2;
    var cy = m.pad + (arrow.r + d[0] * (arrow.len - 1) / 2) * m.cell + m.cell / 2;
    var colour = arrow.ice ? ICE_COLOUR : COLOURS[arrow.id % COLOURS.length];
    var burst = svgNode('g', { class: 'sparkles' });
    for (var i = 0; i < 7; i++) {
      var dot = svgNode('circle', { cx: cx, cy: cy, r: m.cell * 0.055, fill: colour });
      burst.appendChild(dot);
      var angle = (Math.PI * 2 * i) / 7 + 0.4;
      var dist = m.cell * (0.42 + (i % 3) * 0.14);
      dot.animate([
        { transform: 'translate(0px, 0px) scale(1)', opacity: 1 },
        { transform: 'translate(' + Math.cos(angle) * dist + 'px,' + Math.sin(angle) * dist + 'px) scale(0.2)', opacity: 0 }
      ], { duration: 470, delay: i * 12, easing: 'ease-out', fill: 'forwards' });
    }
    svg.appendChild(burst);
    setTimeout(function () { if (burst.parentNode) burst.parentNode.removeChild(burst); }, 900);
  }

  function confettiBurst() {
    if (reduceMotion || !el.confetti) return;
    clear(el.confetti);
    var emojis = ['🟩', '🟦', '🟪', '🟨', '🟧', '✨', '⭐', '💠', '🏹', '❄️', '🟥'];
    for (var i = 0; i < 50; i++) {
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

  var MODAL_IDS = ['help-modal', 'stats-modal', 'levels-modal', 'archive-modal', 'result-modal', 'confirm-modal', 'tutorial'];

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
        star.textContent = '⭐';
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

  function openStats() {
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
    openModal('stats-modal');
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
    if (restoreProgress() && state.removed.size >= state.puzzle.arrows.length) {
      // A saved level that was already cleared: start it fresh instead.
      resetBoardState();
      v2Remove('level-progress');
    }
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
    if (restoreProgress() && state.removed.size >= state.puzzle.arrows.length) {
      restartBoardSilently();
    }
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
    $('btn-levels').addEventListener('click', openLevels);
    $('btn-stats').addEventListener('click', openStats);
    $('btn-archive').addEventListener('click', openArchive);
    $('btn-today').addEventListener('click', backToToday);
    $('btn-share').addEventListener('click', shareResult);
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

  function boot() {
    state.today = todayKey();
    state.dateKey = state.today;
    state.mode = 'levels'; // Levels is the default for new and returning players.

    if (!gen || typeof gen.generateLevel !== 'function' || typeof gen.generatePuzzle !== 'function') {
      el.board.textContent = 'The puzzle engine did not load. Please refresh the page.';
      return;
    }

    initParticles();
    wire();
    setMode('levels');
    updateCountdown();
    setInterval(tickDay, 60000);
    setInterval(function () {
      if (!$('result-modal').hidden) updateCountdown();
    }, 1000);

    if (!storeGet('seenTutorial', false)) startTutorial();
  }

  boot();
})();
