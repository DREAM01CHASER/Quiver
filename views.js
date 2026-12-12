// Core Temp — modals (how to play, stats, archive, result), sharing and countdown.
// Depends on app.js having loaded; exposes window.CoreTempViews.

(function () {
  'use strict';

  const G = window.CoreTemp;
  const A = window.CoreTempApp;
  const state = A.state;
  const $ = A.$;

  // ---- Modals ------------------------------------------------------------

  function openModal(id) {
    state.lastFocus = document.activeElement;
    state.modalOpen = id;
    const el = $(id);
    el.hidden = false;
    const first = el.querySelector('button');
    if (first) first.focus();
  }

  function closeModal() {
    if (!state.modalOpen) return;
    const el = $(state.modalOpen);
    el.hidden = true;
    state.modalOpen = null;
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus();
  }

  // Keep Tab inside the open modal.
  function trapFocus(e) {
    if (e.key !== 'Tab' || !state.modalOpen) return;
    const el = $(state.modalOpen);
    const items = el.querySelectorAll('button, [href], input, [tabindex]:not([tabindex="-1"])');
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ---- Countdown ---------------------------------------------------------

  function updateCountdown() {
    if (state.modalOpen !== 'resultModal') return;
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const diff = Math.max(0, next - now);
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    const pad = function (n) { return n < 10 ? '0' + n : String(n); };
    $('countdown').textContent = 'Next puzzle in ' + pad(h) + ':' + pad(m) + ':' + pad(s);
  }

  // ---- Share -------------------------------------------------------------

  function share() {
    const p = state.puzzle;
    const text = A.shareText({
      number: p.number, level: p.level, cards: state.history.length, par: p.par,
      meltdowns: state.meltdowns, hint: state.hint
    });
    function done() {
      $('shareBtn').textContent = 'Copied!';
      setTimeout(function () { $('shareBtn').textContent = 'Share'; }, 2000);
    }
    if (navigator.share) {
      navigator.share({ text: text }).then(done).catch(function () { copy(text, done); });
      return;
    }
    copy(text, done);
  }

  function copy(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { legacyCopy(text, done); });
    } else {
      legacyCopy(text, done);
    }
  }

  // Fallback for browsers without the async clipboard API.
  function legacyCopy(text, done) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (ok) done();
    else A.toast('Copy failed — select the text and copy it manually', 'warn');
  }

  // ---- Stats + archive ---------------------------------------------------

  function renderStats(level) {
    const active = level === 'normal' ? 'normal' : 'easy';
    ['easy', 'normal'].forEach(function (lvl) {
      const tab = $('statsTab-' + lvl);
      tab.classList.toggle('on', lvl === active);
      tab.setAttribute('aria-selected', lvl === active ? 'true' : 'false');
    });
    const s = A.loadStats();
    const l = s.dist.byLevel[active];
    const pct = l.played ? Math.round((l.solved / l.played) * 100) : 0;
    $('statsGrid').innerHTML =
      '<div class="stat"><b>' + l.played + '</b><span>PLAYED</span></div>' +
      '<div class="stat"><b>' + pct + '%</b><span>SOLVED</span></div>' +
      '<div class="stat"><b>' + s.streak + '</b><span>STREAK</span></div>' +
      '<div class="stat"><b>' + s.best + '</b><span>BEST</span></div>';
    const max = Math.max(1, l.dist.perfect, l.dist.great, l.dist.solved);
    const rows = [
      ['Perfect', l.dist.perfect || 0, '⚡⚡⚡'],
      ['Great', l.dist.great || 0, '⚡⚡'],
      ['Solved', l.dist.solved || 0, '⚡']
    ];
    $('barChart').innerHTML = rows.map(function (r) {
      return '<div class="bar-row"><span class="label">' + r[2] + ' ' + r[0] + '</span>' +
        '<div class="bar"><i style="width:' + Math.round((r[1] / max) * 100) + '%"></i></div>' +
        '<b>' + r[1] + '</b></div>';
    }).join('');
  }

  // One archive row per day; each day carries a status icon per level.
  function renderArchive() {
    const results = A.loadResults();
    const total = G.puzzleNumber(A.TODAY_KEY);
    const list = $('archiveList');
    list.innerHTML = '';
    for (let n = total; n >= 1; n--) {
      const key = A.keyFromNumber(n);
      const b = document.createElement('div');
      b.className = 'archive-row' + (key === state.dateKey && !state.isTutorial ? ' current' : '');
      b.setAttribute('role', 'button');
      b.tabIndex = 0;
      b.setAttribute('aria-label', 'Puzzle ' + n + ' on ' + key + ', play ' + A.LEVEL_LABEL[state.level]);
      const levels = ['easy', 'normal'].map(function (lvl) {
        const r = A.resultFor(results, key, lvl);
        const icon = r ? A.ratingFor(r.cards, r.par).stars : '·';
        const label = r ? 'solved' : 'not played';
        return '<button type="button" class="level-chip ' + (r ? 'done' : '') + '" data-date="' + key +
          '" data-level="' + lvl + '" aria-label="' + A.LEVEL_LABEL[lvl] + ' ' + key + ': ' + label + '">' +
          '<span class="chip-lv">' + A.LEVEL_LABEL[lvl].charAt(0) + '</span>' + icon + '</button>';
      }).join('');
      b.innerHTML = '<span class="num">#' + n + '</span><span class="date">' + key + '</span>' +
        '<span class="levels">' + levels + '</span>';
      b.addEventListener('click', function () { playFromArchive(key, state.level, 'archiveModal'); });
      list.appendChild(b);
    }
    list.querySelectorAll('.level-chip').forEach(function (chip) {
      chip.addEventListener('click', function (e) {
        e.stopPropagation();
        playFromArchive(chip.dataset.date, chip.dataset.level, 'archiveModal');
      });
    });
  }

  function playFromArchive(key, level, fromModal) {
    closeModal();
    const lvl = level === 'normal' ? 'normal' : 'easy';
    A.startGame(key, lvl);
    if (fromModal === 'resultModal') A.toast('Playing ' + A.LEVEL_LABEL[lvl] + ' again', 'good');
  }

  // ---- Tutorial ----------------------------------------------------------

  function showTutorialDone() {
    $('tutorialBubble').textContent = "You're ready! 🎉";
    setTimeout(function () {
      openModal('tutorialModal');
    }, 600);
  }

  function startDaily() {
    closeModal();
    A.startGame(A.TODAY_KEY, state.level);
  }

  function startNormalTutorial() {
    closeModal();
    A.setLevel('normal');
  }

  function bindStatsTabs() {
    ['easy', 'normal'].forEach(function (lvl) {
      const tab = $('statsTab-' + lvl);
      if (tab) tab.addEventListener('click', function () { renderStats(lvl); });
    });
  }

  window.CoreTempViews = {
    openModal: openModal,
    closeModal: closeModal,
    trapFocus: trapFocus,
    updateCountdown: updateCountdown,
    share: share,
    renderStats: renderStats,
    renderArchive: renderArchive,
    showTutorialDone: showTutorialDone,
    startDaily: startDaily,
    startNormalTutorial: startNormalTutorial,
    bindStatsTabs: bindStatsTabs
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      bindStatsTabs();
      window.CoreTempStart();
    });
  } else {
    bindStatsTabs();
    window.CoreTempStart();
  }
})();
