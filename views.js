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
      number: p.number, cards: state.history.length, par: p.par,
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

  function renderStats() {
    const s = A.loadStats();
    const pct = s.played ? Math.round((s.solved / s.played) * 100) : 0;
    $('statsGrid').innerHTML =
      '<div class="stat"><b>' + s.played + '</b><span>PLAYED</span></div>' +
      '<div class="stat"><b>' + pct + '%</b><span>SOLVED</span></div>' +
      '<div class="stat"><b>' + s.streak + '</b><span>STREAK</span></div>' +
      '<div class="stat"><b>' + s.best + '</b><span>BEST</span></div>';
    const max = Math.max(1, s.dist.perfect, s.dist.great, s.dist.solved);
    const rows = [
      ['Perfect', s.dist.perfect || 0, '⚡⚡⚡'],
      ['Great', s.dist.great || 0, '⚡⚡'],
      ['Solved', s.dist.solved || 0, '⚡']
    ];
    $('barChart').innerHTML = rows.map(function (r) {
      return '<div class="bar-row"><span class="label">' + r[2] + ' ' + r[0] + '</span>' +
        '<div class="bar"><i style="width:' + Math.round((r[1] / max) * 100) + '%"></i></div>' +
        '<b>' + r[1] + '</b></div>';
    }).join('');
  }

  function renderArchive() {
    const results = A.loadResults();
    const total = G.puzzleNumber(A.TODAY_KEY);
    const list = $('archiveList');
    list.innerHTML = '';
    for (let n = total; n >= 1; n--) {
      const key = A.keyFromNumber(n);
      const r = results[key];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'archive-row' + (key === state.dateKey ? ' current' : '');
      let statusHtml;
      if (r && r.solved) {
        const rating = A.ratingFor(r.cards, r.par);
        statusHtml = '<span class="state">' + rating.stars + ' ' + r.cards + '/' + r.par + '</span>';
      } else {
        statusHtml = '<span class="state">Not played</span>';
      }
      b.innerHTML = '<span class="num">#' + n + '</span><span class="date">' + key + '</span>' + statusHtml;
      b.addEventListener('click', function () {
        closeModal();
        A.startGame(key);
      });
      list.appendChild(b);
    }
  }

  window.CoreTempViews = {
    openModal: openModal,
    closeModal: closeModal,
    trapFocus: trapFocus,
    updateCountdown: updateCountdown,
    share: share,
    renderStats: renderStats,
    renderArchive: renderArchive
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', window.CoreTempStart);
  } else {
    window.CoreTempStart();
  }
})();
