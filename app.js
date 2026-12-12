// Core Temp — game logic and UI.
// All game state lives in `state`; render() redraws the UI from it.

(function () {
  'use strict';

  const G = window.CoreTemp;
  const $ = function (id) { return document.getElementById(id); };

  const TODAY_KEY = G.dateKeyFromDate(new Date());
  const LEVEL_LABEL = { easy: 'Easy', normal: 'Normal' };
  const TUTORIAL_STEPS = [{ op: '+', n: 3 }, { op: '+', n: 8 }, { op: '×', n: 2 }, { op: '-', n: 1 }];
  const TUTORIAL_START = 5;
  const TUTORIAL_TARGET = 16;
  const STORE = {
    results: 'coretemp:v1:results',
    stats: 'coretemp:v1:stats',
    progress: 'coretemp:v1:progress:',
    seenHelp: 'coretemp:v1:seenHelp',
    level: 'coretemp:v1:level',
    tutorial: 'coretemp:v1:tutorialDone'
  };

  // ---- State -------------------------------------------------------------

  const state = {
    puzzle: null,
    level: 'easy',
    dateKey: TODAY_KEY,
    isToday: true,
    isTutorial: false,
    tutorialStep: -1,   // index into the tutorial path, -1 before the first move
    temp: 0,
    displayTemp: 0,     // the number actually on screen (animates toward temp)
    history: [],   // card indexes already used, in order (also the move history)
    meltdowns: 0,
    resets: 0,
    hint: false,
    hintIndex: -1,
    won: false,
    modalOpen: null,
    lastFocus: null
  };

  // ---- Storage (never throws) --------------------------------------------

  function readStore(key, fallback) {
    try {
      const raw = window.localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function writeStore(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      // Storage blocked or full: the game keeps working, nothing is saved.
    }
  }

  function removeStore(key) {
    try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
  }

  // Per-level stats live under dist.byLevel; old saves have none, so they start empty.
  function emptyDist() {
    return { perfect: 0, great: 0, solved: 0 };
  }

  function defaultStats() {
    return {
      played: 0, solved: 0, streak: 0, best: 0, lastSolved: null,
      dist: { perfect: 0, great: 0, solved: 0, byLevel: {} }
    };
  }

  function loadStats() {
    const stored = readStore(STORE.stats, null);
    const d = defaultStats();
    if (!stored || typeof stored !== 'object') {
      ['easy', 'normal'].forEach(function (lvl) { d.dist.byLevel[lvl] = levelStats({}, lvl); });
      return d;
    }
    const merged = Object.assign(d, stored, { dist: Object.assign(emptyDist(), stored.dist || {}) });
    merged.dist.byLevel = {};
    ['easy', 'normal'].forEach(function (lvl) { merged.dist.byLevel[lvl] = levelStats(stored, lvl); });
    return merged;
  }

  function levelStats(s, lvl) {
    const entry = (s.dist && s.dist.byLevel && s.dist.byLevel[lvl]) || {};
    return {
      played: entry.played || 0, solved: entry.solved || 0,
      streak: entry.streak || 0, best: entry.best || 0,
      dist: Object.assign(emptyDist(), entry.dist || {})
    };
  }

  function loadResults() {
    const r = readStore(STORE.results, null);
    return r && typeof r === 'object' ? r : {};
  }

  // Results saved before levels existed have no level field: they count as Normal solves.
  function resultFor(results, dateKey, level) {
    const lvl = level === 'normal' ? 'normal' : 'easy';
    const r = results[dateKey + ':' + lvl];
    if (r) return r;
    // Legacy keys are plain date keys and only ever held a Normal solve.
    return lvl === 'normal' ? results[dateKey] || null : null;
  }

  function savedLevel() {
    return readStore(STORE.level, null) === 'normal' ? 'normal' : 'easy';
  }

  // ---- Rating + share text ----------------------------------------------

  function ratingFor(cards, par) {
    if (cards <= par) return { stars: '⚡⚡⚡', label: 'Perfect', key: 'perfect' };
    if (cards === par + 1) return { stars: '⚡⚡', label: 'Great', key: 'great' };
    return { stars: '⚡', label: 'Solved', key: 'solved' };
  }

  function shareText(p) {
    const rating = ratingFor(p.cards, p.par);
    const slots = p.cards + Math.max(0, p.par - p.cards) + 2;
    const row = [];
    for (let i = 0; i < slots; i++) {
      if (i >= p.cards) row.push('⬛');
      else if (i < p.par) row.push('🟩');
      else row.push('🟨');
    }
    const tail = ' · 💥' + p.meltdowns + (p.hint ? ' · 💡' : '');
    const url = location.protocol === 'file:' ? 'Core Temp' : location.origin + location.pathname;
    return 'Core Temp #' + p.number + ' ' + LEVEL_LABEL[p.level] + ' ' + rating.stars + '\n' +
      p.cards + ' cards (par ' + p.par + ')' + tail + '\n' +
      row.join('') + '\n' + url;
  }

  // ---- Puzzle setup ------------------------------------------------------

  function progressKey(dateKey, level) {
    return STORE.progress + dateKey + ':' + level;
  }

  function startGame(dateKey, level) {
    const lvl = level === 'normal' ? 'normal' : 'easy';
    const puzzle = G.generatePuzzle(dateKey, lvl);
    state.puzzle = puzzle;
    state.level = lvl;
    state.isTutorial = false;
    state.tutorialStep = -1;
    state.dateKey = dateKey;
    state.isToday = dateKey === TODAY_KEY;
    state.history = [];
    state.meltdowns = 0;
    state.resets = 0;
    state.hint = false;
    state.hintIndex = -1;
    state.won = false;

    // Resume in-progress moves for today's puzzle, per level.
    const saved = state.isToday ? readStore(progressKey(dateKey, lvl), null) : null;
    if (saved) {
      if (Array.isArray(saved.history)) {
        let v = puzzle.start;
        const ok = saved.history.every(function (idx) {
          const r = G.applyCard(v, puzzle.cards[idx], puzzle.min, puzzle.max);
          if (r === null) return false;
          v = r;
          return true;
        });
        if (ok) {
          state.history = saved.history.slice();
          state.temp = v;
          state.meltdowns = saved.meltdowns || 0;
          state.hint = !!saved.hint;
        }
      }
    }
    state.temp = state.history.length ? replay(puzzle, state.history) : puzzle.start;
    state.displayTemp = state.temp;
    state.resets = (saved && saved.resets) || 0;

    $('puzzleNo').textContent = '#' + puzzle.number;
    renderLevelBar();
    render();
  }

  // A guided practice puzzle (start 5, target 16). Never saved, never counted for the streak.
  function startTutorial() {
    const cards = TUTORIAL_STEPS.map(function (c) { return { op: c.op, n: c.n, label: (c.op === '-' ? '−' : c.op) + c.n }; });
    const solved = G.solve({ start: TUTORIAL_START, target: TUTORIAL_TARGET, cards: cards, min: 0, max: 100 });
    state.puzzle = {
      number: 0, dateKey: TODAY_KEY, level: 'easy', tutorial: true,
      start: TUTORIAL_START, target: TUTORIAL_TARGET, cards: cards,
      par: solved.par, solution: solved.solution, solutionCount: solved.solutionCount,
      min: 0, max: 100
    };
    // +3 then ×2 is the intended route, so it is always the one taught.
    state.puzzle.solution = [0, 2];
    state.isTutorial = true;
    state.tutorialStep = -1;
    state.isToday = false;
    state.dateKey = TODAY_KEY;
    state.history = [];
    state.temp = TUTORIAL_START;
    state.displayTemp = TUTORIAL_START;
    state.meltdowns = 0;
    state.resets = 0;
    state.hint = false;
    state.hintIndex = -1;
    state.won = false;
    $('puzzleNo').textContent = 'Tutorial';
    renderLevelBar();
    render();
  }

  function tutorialDone() {
    try { window.localStorage.setItem(STORE.tutorial, '1'); } catch (e) { /* ignore */ }
  }

  // Index of the card the tutorial bubble points at, or -1.
  function tutorialCardIndex() {
    if (!state.isTutorial) return -1;
    return state.puzzle.solution[state.tutorialStep + 1];
  }

  function setLevel(level) {
    const lvl = level === 'normal' ? 'normal' : 'easy';
    writeStore(STORE.level, lvl);
    startGame(TODAY_KEY, lvl);
  }

  function renderLevelBar() {
    const bar = $('levelBar');
    bar.hidden = state.isTutorial;
    ['easy', 'normal'].forEach(function (lvl) {
      const b = $('level-' + lvl);
      const on = state.level === lvl && !state.isTutorial;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function replay(puzzle, history) {
    let v = puzzle.start;
    history.forEach(function (idx) { v = G.applyCard(v, puzzle.cards[idx], puzzle.min, puzzle.max); });
    return v;
  }

  function saveProgress() {
    if (!state.isToday || state.isTutorial) return;
    const key = progressKey(state.dateKey, state.level);
    if (state.won || (!state.history.length && !state.meltdowns)) {
      removeStore(key);
      return;
    }
    writeStore(key, {
      history: state.history, meltdowns: state.meltdowns, hint: state.hint, resets: state.resets
    });
  }

  // ---- Playing a card ----------------------------------------------------

  function playCard(index) {
    if (state.won) return;
    if (state.history.indexOf(index) !== -1) return;
    const p = state.puzzle;
    const card = p.cards[index];
    const next = G.applyCard(state.temp, card, p.min, p.max);

    if (next === null) {
      const outOfRange = card.op !== '÷' || state.temp % card.n === 0;
      if (outOfRange) {
        state.meltdowns += 1;
        flash('meltdown');
        vibrate(200);
        toast(pickMessage(['Careful, that\'s too hot!', 'Meltdown! That one was out of range'], 0), 'danger');
      } else {
        flash('nudge');
        toast('That does not divide evenly', 'warn');
      }
      render();
      saveProgress();
      return;
    }

    state.temp = next;
    state.history.push(index);
    state.hintIndex = -1;
    if (state.isTutorial) state.tutorialStep += 1;

    if (next === p.target) {
      win();
      return;
    }
    render();
    var msg = friendlyMessage(next, p);
    if (msg) toast(msg, 'good');
    saveProgress();
    if (!hasSafeMove() && !msg) toast('No safe moves — undo or reset', 'warn');
  }

  // One warm line per move, never a lecture.
  function friendlyMessage(value, p) {
    if (value === p.target) return '';
    if (Math.abs(value - p.target) <= p.target * 0.1) return 'So close!';
    return pickMessage(['Nice move!', 'Good!', 'Clean move!'], state.history.length);
  }

  // Deterministic per move, so the same tap does not always say the same thing.
  function pickMessage(list, seed) {
    return list[Math.abs(seed) % list.length];
  }

  function vibrate(ms) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ }
  }

  function hasSafeMove() {
    const p = state.puzzle;
    return p.cards.some(function (c, i) {
      return state.history.indexOf(i) === -1 && G.applyCard(state.temp, c, p.min, p.max) !== null;
    });
  }

  // Easy only: true when tapping this card now would cause a meltdown.
  function isDangerous(card) {
    if (state.level !== 'easy' || state.isTutorial) return false;
    return G.applyCard(state.temp, card, state.puzzle.min, state.puzzle.max) === null;
  }

  function undo() {
    if (state.won || !state.history.length) return;
    state.history.pop();
    state.temp = state.history.length ? replay(state.puzzle, state.history) : state.puzzle.start;
    if (state.isTutorial) state.tutorialStep -= 1;
    render();
    saveProgress();
  }

  function reset() {
    if (state.won) return;
    state.history = [];
    state.temp = state.puzzle.start;
    state.hintIndex = -1;
    state.resets += 1;
    if (state.isTutorial) state.tutorialStep = -1;
    render();
    saveProgress();
  }

  // ---- Hint --------------------------------------------------------------

  function hint() {
    if (state.won || state.isTutorial) return;
    // Normal allows one hint per puzzle; Easy is unlimited.
    if (state.level === 'normal' && state.hint) {
      toast('Normal gives one hint per puzzle', 'warn');
      return;
    }
    const p = state.puzzle;
    // Recompute the par solution for the current position and play its first card.
    const solved = findSolutionFrom(p, state.temp, state.history);
    if (!solved) {
      toast('No solution from here — undo a move', 'warn');
      return;
    }
    state.hint = true;
    state.hintIndex = solved;
    render();
    saveProgress();
    toast('Hint: the glowing card is part of a par path', 'warn');
  }

  // Shortest path from the current position that reaches the target. Returns first card index or -1.
  function findSolutionFrom(p, value, used) {
    if (value === p.target) return -1;
    let best = null;
    function dfs(v, mask, path) {
      if (v === p.target && path.length > 0) {
        if (!best || path.length < best.length) best = path.slice();
        return;
      }
      if (best && path.length >= best.length) return;
      if (path.length >= p.cards.length) return;
      for (let i = 0; i < p.cards.length; i++) {
        if (mask & (1 << i)) continue;
        const r = G.applyCard(v, p.cards[i], p.min, p.max);
        if (r === null) continue;
        path.push(i);
        dfs(r, mask | (1 << i), path);
        path.pop();
      }
    }
    let mask = 0;
    used.forEach(function (i) { mask |= 1 << i; });
    dfs(value, mask, []);
    return best ? best[0] : -1;
  }

  // ---- Win ---------------------------------------------------------------

  function win() {
    state.won = true;
    state.hintIndex = -1;

    // The practice puzzle is never saved and never touches the streak.
    if (state.isTutorial) {
      tutorialDone();
      flash('win');
      confetti();
      render();
      window.CoreTempViews.showTutorialDone();
      return;
    }

    const p = state.puzzle;
    const cards = state.history.length;
    const rating = ratingFor(cards, p.par);

    const results = loadResults();
    results[state.dateKey + ':' + p.level] = {
      solved: true, level: p.level, cards: cards, par: p.par,
      meltdowns: state.meltdowns, hint: state.hint, resets: state.resets
    };
    writeStore(STORE.results, results);
    removeStore(progressKey(state.dateKey, p.level));

    if (state.isToday) updateStats({ cards: cards, par: p.par }, state.dateKey, p.level);

    flash('win');
    confetti();
    render();

    setTimeout(function () {
      $('resultStars').innerHTML = rating.stars.split('').map(function (ch) {
        return '<span aria-hidden="true">' + ch + '</span>';
      }).join('') + '<span class="sr-only">' + rating.stars.length + ' bolts</span>';
      $('resultLabel').textContent = rating.label + ' · ' + LEVEL_LABEL[p.level];
      $('resultLine').textContent = cards + ' cards (par ' + p.par + ') · 💥' + state.meltdowns + (state.hint ? ' · 💡' : '');
      const stats = loadStats();
      $('resultStreak').textContent = state.isToday
        ? '🔥 Streak: ' + stats.streak + (stats.best ? ' · best ' + stats.best : '')
        : '🔥 Streak unchanged (archive game)';
      $('bestPath').innerHTML = 'Best path<br>' + bestPathHtml(p);
      $('shareBtn').textContent = 'Share';
      window.CoreTempViews.openModal('resultModal');
      window.CoreTempViews.updateCountdown();
    }, 700);
  }

  function bestPathHtml(p) {
    let v = p.start;
    let html = '<b>' + v + '</b>';
    p.solution.forEach(function (idx) {
      v = G.applyCard(v, p.cards[idx], p.min, p.max);
      html += ' → ' + p.cards[idx].label + ' → <b>' + v + '</b>';
    });
    return html;
  }

  // The streak counts a solve on either level; per-level numbers are kept separately.
  function updateStats(record, dateKey, level) {
    const s = loadStats();
    const rating = ratingFor(record.cards, record.par);
    s.played += 1;
    s.solved += 1;
    s.dist[rating.key] = (s.dist[rating.key] || 0) + 1;
    const yesterday = keyMinusDays(dateKey, 1);
    // Solving the same day twice on two levels must not reset the streak.
    if (s.lastSolved === dateKey) s.streak = Math.max(s.streak, 1);
    else s.streak = s.lastSolved === yesterday ? s.streak + 1 : 1;
    s.lastSolved = dateKey;
    if (s.streak > s.best) s.best = s.streak;

    const lvl = s.dist.byLevel[level];
    lvl.played += 1;
    lvl.solved += 1;
    lvl.dist[rating.key] = (lvl.dist[rating.key] || 0) + 1;
    lvl.streak = s.streak;
    if (lvl.streak > lvl.best) lvl.best = lvl.streak;
    writeStore(STORE.stats, s);
  }

  function keyMinusDays(key, n) {
    const parts = key.split('-').map(Number);
    return G.dateKeyFromDate(new Date(parts[0], parts[1] - 1, parts[2] - n));
  }

  // ---- Render ------------------------------------------------------------

  function render() {
    const p = state.puzzle;
    if (!p) return;
    $('startValue').textContent = p.start;
    $('targetValue').textContent = p.target;
    const prev = state.displayTemp;
    state.displayTemp = state.temp;
    paintTemp(state.temp, p, prev);

    const range = Math.max(1, p.max - p.min);
    const pct = Math.max(0, Math.min(100, ((state.temp - p.min) / range) * 100));
    const targetPct = Math.max(0, Math.min(100, ((p.target - p.min) / range) * 100));
    $('currentMarker').style.left = pct + '%';
    $('thermoFill').style.transform = 'scaleX(' + (pct / 100) + ')';
    $('thermoFill').dataset.band = state.temp >= p.max * 0.85 ? 'hot' : 'cool';
    $('targetMarker').style.left = targetPct + '%';
    $('thermo').setAttribute('aria-label', 'Temperature ' + state.temp + ' of ' + p.max + ', target ' + p.target);
    $('scaleMin').textContent = p.min;
    $('scaleMax').textContent = p.max;
    $('scaleMid').textContent = Math.round((p.min + p.max) / 2);

    const near = !state.won && Math.abs(state.temp - p.target) <= p.target * 0.1;
    $('almostThere').hidden = !near;

    const log = [String(p.start)];
    let v = p.start;
    state.history.forEach(function (idx) {
      v = G.applyCard(v, p.cards[idx], p.min, p.max);
      log.push(p.cards[idx].label, String(v));
    });
    $('moveLog').innerHTML = log.map(function (s, i) {
      return i % 2 === 1 ? '<b>' + s + '</b>' : s;
    }).join(' → ');

    const tutIdx = tutorialCardIndex();
    const cardsEl = $('cards');
    cardsEl.innerHTML = '';
    p.cards.forEach(function (c, i) {
      const used = state.history.indexOf(i) !== -1;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'card op-' + opClass(c.op) + (state.hintIndex === i ? ' hint-glow' : '') +
        (tutIdx === i ? ' tutorial-target' : '') + (used ? ' used' : '');
      b.disabled = used || state.won;
      const danger = !used && isDangerous(c);
      b.setAttribute('aria-label', 'Card ' + (i + 1) + ': ' + c.label +
        (used ? ' (used)' : '') + (danger ? ' (would melt down)' : ''));
      b.innerHTML = '<span class="key">' + (i + 1) + '</span><span class="op">' + c.op + '</span>' +
        '<span class="num">' + c.n + '</span>' + (danger ? '<span class="danger-badge" aria-hidden="true">⚠️</span>' : '');
      b.addEventListener('click', function () { pressCard(b, i); });
      cardsEl.appendChild(b);
    });

    $('tutorialBar').hidden = !state.isTutorial;
    if (state.isTutorial) {
      $('tutorialBubble').textContent = state.tutorialStep < 0
        ? 'Tap +3 first'
        : 'Now tap ×2!';
    }

    $('undoBtn').disabled = state.won || state.history.length === 0;
    $('hintBtn').disabled = state.won || state.isTutorial || (state.level === 'normal' && state.hint);
    $('status').textContent = state.isTutorial ? 'Practice run — this one does not count' : 'Cards used: ' + state.history.length;
  }

  function opClass(op) {
    if (op === '+') return 'add';
    if (op === '-') return 'sub';
    if (op === '×') return 'mul';
    return 'div';
  }

  // Colour follows how close the value is to the top of the safe range.
  function paintTemp(value, p, prev) {
    const band = value > p.max - p.max * 0.2 ? ' danger'
      : value >= p.max * 0.85 ? ' warn'
      : value <= p.max * 0.15 ? ' warn'
      : '';
    const el = $('tempValue');
    el.className = 'temp' + band;
    el.dataset.band = band.trim() || 'ok';
    animateNumber(prev, value);
  }

  // Count the displayed number toward the real value instead of jumping.
  function animateNumber(from, to) {
    const el = $('tempValue');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || from === to || typeof from !== 'number') {
      el.textContent = to;
      return;
    }
    const startAt = performance.now();
    const step = function (now) {
      const k = Math.min(1, (now - startAt) / 300);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * eased);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function pressCard(btn, index) {
    if (state.won || btn.disabled) return;
    btn.classList.add('pop');
    setTimeout(function () { btn.classList.remove('pop'); }, 240);
    playCard(index);
  }

  function flash(kind) {
    const app = $('app');
    app.classList.remove('meltdown', 'nudge', 'win');
    void app.offsetWidth; // restart the animation
    app.classList.add(kind);
    setTimeout(function () { app.classList.remove(kind); }, kind === 'win' ? 900 : 450);
  }

  function confetti() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const layer = document.createElement('div');
    layer.className = 'confetti';
    const emojis = ['⚡', '✨', '🔥', '💥', '🎉', '💚'];
    for (let i = 0; i < 60; i++) {
      const s = document.createElement('span');
      s.textContent = emojis[i % emojis.length];
      s.style.left = Math.random() * 100 + '%';
      s.style.animationDuration = (1.4 + Math.random() * 1.4) + 's';
      s.style.animationDelay = (Math.random() * 0.5) + 's';
      s.style.fontSize = (14 + Math.random() * 14) + 'px';
      layer.appendChild(s);
    }
    document.body.appendChild(layer);
    setTimeout(function () { layer.remove(); }, 3400);
  }

  function toast(message, kind) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.textContent = message;
    $('toasts').appendChild(el);
    setTimeout(function () { el.remove(); }, 2400);
  }

  // Modals, sharing, stats and archive live in views.js.

  function keyFromNumber(n) {
    const parts = G.EPOCH.split('-').map(Number);
    return G.dateKeyFromDate(new Date(parts[0], parts[1] - 1, parts[2] + (n - 1)));
  }

  // ---- Keyboard ----------------------------------------------------------

  function onKeydown(e) {
    const V = window.CoreTempViews;
    if (e.key === 'Escape' && state.modalOpen) {
      V.closeModal();
      return;
    }
    V.trapFocus(e);
    if (state.modalOpen) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (/^[1-9]$/.test(e.key)) {
      const idx = Number(e.key) - 1;
      const btn = $('cards').children[idx];
      if (btn && !btn.disabled) pressCard(btn, idx);
    } else if (e.key === 'Backspace' || e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      undo();
    } else if (e.key === 'r' || e.key === 'R') {
      reset();
    }
  }

  // ---- Wiring ------------------------------------------------------------

  function init() {
    const V = window.CoreTempViews;

    document.addEventListener('keydown', onKeydown);

    $('undoBtn').addEventListener('click', undo);
    $('resetBtn').addEventListener('click', reset);
    $('hintBtn').addEventListener('click', hint);
    $('shareBtn').addEventListener('click', V.share);
    $('archivePlayBtn').addEventListener('click', function () {
      V.closeModal();
      V.renderArchive();
      V.openModal('archiveModal');
    });
    $('level-easy').addEventListener('click', function () { setLevel('easy'); });
    $('level-normal').addEventListener('click', function () { setLevel('normal'); });
    $('startDailyBtn').addEventListener('click', V.startDaily);
    $('tryNormalBtn').addEventListener('click', V.startNormalTutorial);

    $('helpBtn').addEventListener('click', function () { V.openModal('helpModal'); });
    $('statsBtn').addEventListener('click', function () { V.renderStats(state.level); V.openModal('statsModal'); });
    $('archiveBtn').addEventListener('click', function () { V.renderArchive(); V.openModal('archiveModal'); });

    document.querySelectorAll('[data-close]').forEach(function (b) {
      b.addEventListener('click', V.closeModal);
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (b) {
      b.addEventListener('click', function (e) { if (e.target === b) V.closeModal(); });
    });

    // First visit: the practice puzzle, then the how-to-play card.
    let seenTutorial = false;
    try { seenTutorial = window.localStorage.getItem(STORE.tutorial) === '1'; } catch (e) { seenTutorial = false; }
    if (!seenTutorial) {
      startTutorial();
      V.openModal('helpModal');
      try { window.localStorage.setItem(STORE.seenHelp, '1'); } catch (e) { /* ignore */ }
    } else {
      startGame(TODAY_KEY, savedLevel());
    }

    $('newPuzzleBtn').addEventListener('click', function () { location.reload(); });

    setInterval(V.updateCountdown, 1000);

    // Date rollover while the page is open: offer the new puzzle.
    setInterval(function () {
      const now = G.dateKeyFromDate(new Date());
      const bar = $('newPuzzleBar');
      if (now !== TODAY_KEY) bar.hidden = false;
    }, 60000);
  }

  // views.js calls this once it has loaded, because init() needs its modals.
  window.CoreTempStart = init;

  // Shared with views.js; also handy for hand-testing in the console.
  window.CoreTempApp = {
    state: state,
    $: $,
    TODAY_KEY: TODAY_KEY,
    LEVEL_LABEL: LEVEL_LABEL,
    resultFor: resultFor,
    progressKey: progressKey,
    shareText: shareText,
    ratingFor: ratingFor,
    loadStats: loadStats,
    loadResults: loadResults,
    keyFromNumber: keyFromNumber,
    toast: toast,
    startGame: startGame,
    setLevel: setLevel
  };
})();
