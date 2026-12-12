// Core Temp — game logic and UI.
// All game state lives in `state`; render() redraws the UI from it.

(function () {
  'use strict';

  const G = window.CoreTemp;
  const $ = function (id) { return document.getElementById(id); };

  const TODAY_KEY = G.dateKeyFromDate(new Date());
  const STORE = {
    results: 'coretemp:v1:results',
    stats: 'coretemp:v1:stats',
    progress: 'coretemp:v1:progress:',
    seenHelp: 'coretemp:v1:seenHelp'
  };

  // ---- State -------------------------------------------------------------

  const state = {
    puzzle: null,
    dateKey: TODAY_KEY,
    isToday: true,
    temp: 0,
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

  function defaultStats() {
    return { played: 0, solved: 0, streak: 0, best: 0, lastSolved: null, dist: { perfect: 0, great: 0, solved: 0 } };
  }

  function loadStats() {
    const s = readStore(STORE.stats, null);
    if (!s || typeof s !== 'object') return defaultStats();
    const d = defaultStats();
    return Object.assign(d, s, { dist: Object.assign(d.dist, s.dist || {}) });
  }

  function loadResults() {
    const r = readStore(STORE.results, null);
    return r && typeof r === 'object' ? r : {};
  }

  // ---- Rating + share text ----------------------------------------------

  function ratingFor(cards, par) {
    if (cards <= par) return { stars: '⚡⚡⚡', label: 'Perfect', key: 'perfect' };
    if (cards === par + 1) return { stars: '⚡⚡', label: 'Great', key: 'great' };
    return { stars: '⚡', label: 'Solved', key: 'solved' };
  }

  function shareText(p) {
    const rating = ratingFor(p.cards, p.par);
    const row = [];
    for (let i = 0; i < 5; i++) {
      if (i >= p.cards) row.push('⬛');
      else if (i < p.par) row.push('🟩');
      else row.push('🟨');
    }
    const tail = ' · 💥' + p.meltdowns + (p.hint ? ' · 💡' : '');
    const url = location.protocol === 'file:' ? 'Core Temp' : location.origin + location.pathname;
    return 'Core Temp #' + p.number + ' ' + rating.stars + '\n' +
      p.cards + ' cards (par ' + p.par + ')' + tail + '\n' +
      row.join('') + '\n' + url;
  }

  // ---- Puzzle setup ------------------------------------------------------

  function startGame(dateKey) {
    const puzzle = G.generatePuzzle(dateKey);
    state.puzzle = puzzle;
    state.dateKey = dateKey;
    state.isToday = dateKey === TODAY_KEY;
    state.history = [];
    state.meltdowns = 0;
    state.hint = false;
    state.hintIndex = -1;
    state.won = false;

    // Resume in-progress moves for today's puzzle.
    const saved = state.isToday ? readStore(STORE.progress + dateKey, null) : null;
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
    state.resets = (saved && saved.resets) || 0;

    $('puzzleNo').textContent = '#' + puzzle.number;
    render();
  }

  function replay(puzzle, history) {
    let v = puzzle.start;
    history.forEach(function (idx) { v = G.applyCard(v, puzzle.cards[idx], puzzle.min, puzzle.max); });
    return v;
  }

  function saveProgress() {
    if (!state.isToday) return;
    if (state.won) {
      removeStore(STORE.progress + state.dateKey);
      return;
    }
    if (!state.history.length && !state.meltdowns) {
      removeStore(STORE.progress + state.dateKey);
      return;
    }
    writeStore(STORE.progress + state.dateKey, {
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
        toast('MELTDOWN! Out of range', 'danger');
      } else {
        flash('nudge');
        toast('Not a whole number', 'warn');
      }
      render();
      saveProgress();
      return;
    }

    state.temp = next;
    state.history.push(index);
    state.hintIndex = -1;

    if (next === p.target) {
      win();
      return;
    }
    render();
    saveProgress();
    if (!hasSafeMove()) toast('No safe moves — undo or reset', 'warn');
  }

  function hasSafeMove() {
    const p = state.puzzle;
    return p.cards.some(function (c, i) {
      return state.history.indexOf(i) === -1 && G.applyCard(state.temp, c, p.min, p.max) !== null;
    });
  }

  function undo() {
    if (state.won || !state.history.length) return;
    state.history.pop();
    state.temp = state.history.length ? replay(state.puzzle, state.history) : state.puzzle.start;
    render();
    saveProgress();
  }

  function reset() {
    if (state.won) return;
    state.history = [];
    state.temp = state.puzzle.start;
    state.hintIndex = -1;
    state.resets += 1;
    render();
    saveProgress();
  }

  // ---- Hint --------------------------------------------------------------

  function hint() {
    if (state.won) return;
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
    toast('Hint: the highlighted card is part of a par path', 'warn');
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
    const p = state.puzzle;
    const cards = state.history.length;
    const rating = ratingFor(cards, p.par);

    const record = {
      solved: true, cards: cards, par: p.par,
      meltdowns: state.meltdowns, hint: state.hint, resets: state.resets
    };
    if (state.isToday) {
      const results = loadResults();
      results[state.dateKey] = record;
      writeStore(STORE.results, results);
      updateStats(record, state.dateKey);
      removeStore(STORE.progress + state.dateKey);
    } else {
      const results = loadResults();
      results[state.dateKey] = record;
      writeStore(STORE.results, results);
    }

    flash('win');
    confetti();
    render();

    setTimeout(function () {
      $('resultStars').textContent = rating.stars;
      $('resultLabel').textContent = rating.label;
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

  function updateStats(record, dateKey) {
    const s = loadStats();
    s.played += 1;
    s.solved += 1;
    const rating = ratingFor(record.cards, record.par);
    s.dist[rating.key] = (s.dist[rating.key] || 0) + 1;
    const yesterday = keyMinusDays(dateKey, 1);
    s.streak = s.lastSolved === yesterday ? s.streak + 1 : 1;
    s.lastSolved = dateKey;
    if (s.streak > s.best) s.best = s.streak;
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
    const t = $('tempValue');
    t.textContent = state.temp;
    t.className = 'temp' + (state.temp <= 20 || state.temp >= 180 ? ' danger' : (state.temp <= 40 || state.temp >= 160 ? ' warn' : ''));

    const pct = Math.max(0, Math.min(100, (state.temp / p.max) * 100));
    $('currentMarker').style.left = pct + '%';
    $('targetMarker').style.left = Math.max(0, Math.min(100, (p.target / p.max) * 100)) + '%';
    $('thermo').setAttribute('aria-label', 'Temperature ' + state.temp + ' of ' + p.max + ', target ' + p.target);

    const log = [String(p.start)];
    let v = p.start;
    state.history.forEach(function (idx) {
      v = G.applyCard(v, p.cards[idx], p.min, p.max);
      log.push(p.cards[idx].label, String(v));
    });
    $('moveLog').innerHTML = log.map(function (s, i) {
      return i % 2 === 1 ? '<b>' + s + '</b>' : s;
    }).join(' → ');

    const cardsEl = $('cards');
    cardsEl.innerHTML = '';
    p.cards.forEach(function (c, i) {
      const b = document.createElement('button');
      const used = state.history.indexOf(i) !== -1;
      b.className = 'card' + (state.hintIndex === i ? ' hint-glow' : '');
      b.type = 'button';
      b.disabled = used || state.won;
      b.setAttribute('aria-label', 'Card ' + (i + 1) + ': ' + c.label + (used ? ' (used)' : ''));
      b.innerHTML = '<span class="key">' + (i + 1) + '</span>' + c.label;
      b.addEventListener('click', function () { playCard(i); });
      cardsEl.appendChild(b);
    });

    $('undoBtn').disabled = state.won || state.history.length === 0;
    $('hintBtn').disabled = state.won || state.hint;
    $('status').textContent = 'Cards used: ' + state.history.length;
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
    const emojis = ['⚡', '✨', '🔥', '💥'];
    for (let i = 0; i < 18; i++) {
      const s = document.createElement('span');
      s.textContent = emojis[i % emojis.length];
      s.style.left = Math.random() * 100 + '%';
      s.style.animationDuration = (1.2 + Math.random() * 1.2) + 's';
      s.style.animationDelay = (Math.random() * 0.4) + 's';
      layer.appendChild(s);
    }
    document.body.appendChild(layer);
    setTimeout(function () { layer.remove(); }, 2800);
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
    if (/^[1-5]$/.test(e.key)) {
      playCard(Number(e.key) - 1);
    } else if (e.key === 'Backspace' || e.key === 'z' || e.key === 'Z') {
      e.preventDefault();
      undo();
    } else if (e.key === 'r' || e.key === 'R') {
      reset();
    }
  }

  // ---- Wiring ------------------------------------------------------------

  function init() {
    startGame(TODAY_KEY);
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

    $('helpBtn').addEventListener('click', function () { V.openModal('helpModal'); });
    $('statsBtn').addEventListener('click', function () { V.renderStats(); V.openModal('statsModal'); });
    $('archiveBtn').addEventListener('click', function () { V.renderArchive(); V.openModal('archiveModal'); });

    document.querySelectorAll('[data-close]').forEach(function (b) {
      b.addEventListener('click', V.closeModal);
    });
    document.querySelectorAll('.modal-backdrop').forEach(function (b) {
      b.addEventListener('click', function (e) { if (e.target === b) V.closeModal(); });
    });

    let seenHelp = false;
    try { seenHelp = window.localStorage.getItem(STORE.seenHelp) === '1'; } catch (e) { seenHelp = false; }
    if (!seenHelp) {
      V.openModal('helpModal');
      try { window.localStorage.setItem(STORE.seenHelp, '1'); } catch (e) { /* ignore */ }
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
    shareText: shareText,
    ratingFor: ratingFor,
    loadStats: loadStats,
    loadResults: loadResults,
    keyFromNumber: keyFromNumber,
    toast: toast,
    startGame: startGame
  };
})();
