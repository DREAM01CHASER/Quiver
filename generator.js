// Core Temp — daily puzzle generator and solver.
// Pure: no DOM access, works in the browser (window.CoreTemp) and in Node (module.exports).

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.CoreTemp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_TEMP = 0;
  const MAX_TEMP = 200;
  const EPOCH = '2026-12-10'; // puzzle #1
  const DAY_MS = 86400000;

  const OPS = ['+', '-', '×', '÷'];

  // ---- Seeded randomness -------------------------------------------------

  // xmur3: string -> 32-bit seed generator
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }

  // mulberry32: 32-bit seed -> PRNG returning floats in [0, 1)
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeRng(dateKey, level) {
    const seed = xmur3('coretemp-' + level + '-' + dateKey)();
    return mulberry32(seed);
  }

  function normLevel(level) {
    return level === 'normal' ? 'normal' : 'easy';
  }

  // Each level has its own safe range and card count.
  function levelRules(level) {
    return level === 'normal'
      ? { min: MIN_TEMP, max: MAX_TEMP, cardCount: 5 }
      : { min: 0, max: 100, cardCount: 4 };
  }

  function randInt(rng, lo, hi) {
    return lo + Math.floor(rng() * (hi - lo + 1));
  }

  function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  // ---- Cards -------------------------------------------------------------

  function makeCard(op, n) {
    const sign = op === '-' ? '−' : op;
    return { op: op, n: n, label: sign + n };
  }

  function cardValueRange(op) {
    if (op === '+') return [3, 20];
    if (op === '-') return [2, 15];
    return [2, 4]; // × and ÷
  }

  // Returns the new value, or null if the move is unsafe.
  function applyCard(value, card, min, max) {
    const lo = min === undefined ? MIN_TEMP : min;
    const hi = max === undefined ? MAX_TEMP : max;
    let r;
    if (card.op === '+') r = value + card.n;
    else if (card.op === '-') r = value - card.n;
    else if (card.op === '×') r = value * card.n;
    else if (card.op === '÷') {
      if (value % card.n !== 0) return null;
      r = value / card.n;
    } else return null;
    if (!Number.isInteger(r) || r < lo || r > hi) return null;
    return r;
  }

  // ---- Dates -------------------------------------------------------------

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function dateKeyFromDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  // Days between two "YYYY-MM-DD" keys. Date.UTC keeps time zones and DST out of it.
  function daysBetween(fromKey, toKey) {
    const a = fromKey.split('-').map(Number);
    const b = toKey.split('-').map(Number);
    return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / DAY_MS);
  }

  function puzzleNumber(dateKey) {
    return daysBetween(EPOCH, dateKey) + 1;
  }

  // ---- Solver ------------------------------------------------------------

  // Brute force over every ordered subset (325 sequences). Returns { par, solution, solutionCount }.
  function solve(puzzle) {
    const cards = puzzle.cards;
    const lo = puzzle.min === undefined ? MIN_TEMP : puzzle.min;
    const hi = puzzle.max === undefined ? MAX_TEMP : puzzle.max;
    const byKey = {};
    let best = Infinity;

    function dfs(v, used, len, path) {
      if (len > 0 && v === puzzle.target) {
        if (len < best) best = len;
        const key = path.join(',');
        if (!byKey[key]) byKey[key] = { len: len, path: path.slice() };
        return;
      }
      if (len >= cards.length) return;
      for (let i = 0; i < cards.length; i++) {
        if (used & (1 << i)) continue;
        const r = applyCard(v, cards[i], lo, hi);
        if (r === null) continue;
        path.push(i);
        dfs(r, used | (1 << i), len + 1, path);
        path.pop();
      }
    }

    dfs(puzzle.start, 0, 0, []);

    let solution = [];
    let solutionCount = 0;
    if (best !== Infinity) {
      const shortest = Object.keys(byKey)
        .map(function (k) { return byKey[k]; })
        .filter(function (s) { return s.len === best; })
        .sort(function (a, b) { return a.path.join().localeCompare(b.path.join()); });
      solutionCount = shortest.length;
      // Pick a solution deterministically from the ordered list.
      solution = shortest[0].path;
    }
    return { par: best === Infinity ? Infinity : best, solution: solution, solutionCount: solutionCount };
  }

  // ---- Puzzle generation -------------------------------------------------

  function allowedLengths(dateKey) {
    const d = dateKey.split('-').map(Number);
    const day = new Date(Date.UTC(d[0], d[1] - 1, d[2])).getUTCDay(); // 0 = Sunday
    if (day === 1 || day === 2) return [3]; // Mon, Tue
    if (day === 0 || day === 6) return [4]; // Sat, Sun
    return [3, 4]; // Wed, Thu, Fri
  }

  // Easy: exactly two +, one −, one × (no ÷). Normal: one of each op plus a fifth random op.
  function buildCards(rng, level) {
    const ops = level === 'normal' ? OPS.concat([pick(rng, OPS)]) : ['+', '+', '-', '×'];
    const cards = [];
    const seen = {};
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const range = cardValueRange(op);
      // × 4 and ÷ 4 are rare, so most rolls land on 2 or 3. Easy only uses ×2 or ×3.
      function rollN() {
        if (level === 'easy' && op === '×') return pick(rng, [2, 3]);
        if (op === '×' || op === '÷') return rng() < 0.12 ? 4 : pick(rng, [2, 3]);
        return randInt(rng, range[0], range[1]);
      }
      let n = rollN();
      // Unique labels
      let guard = 0;
      while (seen[makeCard(op, n).label] && guard++ < 50) n = rollN();
      const card = makeCard(op, n);
      seen[card.label] = true;
      cards.push(card);
    }
    // Shuffle so the guaranteed ops are not always in the same slots.
    for (let i = cards.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = cards[i];
      cards[i] = cards[j];
      cards[j] = t;
    }
    return cards;
  }

  // Rules per level. Par, card values and start/target ranges all live here.
  const LEVELS = {
    easy: { cardCount: 4, startRange: [2, 12], targetRange: [10, 60], pars: [2, 3], lengths: [2, 3], maxSolutions: 4 },
    normal: { cardCount: 5, startRange: [5, 30], targetRange: [10, 120], pars: [3, 5], lengths: [3, 4], maxSolutions: 8 }
  };

  function shuffleOrder(rng, count) {
    const order = [];
    for (let i = 0; i < count; i++) order.push(i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    return order;
  }

  function walk(start, cards, order, count, lo, hi) {
    let v = start;
    for (let k = 0; k < count; k++) {
      v = applyCard(v, cards[order[k]], lo, hi);
      if (v === null) return null;
    }
    return v;
  }

  function tryBuild(rng, level, rules) {
    const cfg = LEVELS[level];
    const start = randInt(rng, cfg.startRange[0], cfg.startRange[1]);
    const cards = buildCards(rng, level);
    const L = pick(rng, cfg.lengths);
    const target = walk(start, cards, shuffleOrder(rng, cards.length), L, rules.min, rules.max);
    if (target === null) return null;
    if (target < cfg.targetRange[0] || target > cfg.targetRange[1] || target === start) return null;

    const result = solve({ start: start, target: target, cards: cards, min: rules.min, max: rules.max });
    // par >= 2 also guarantees the puzzle can never be solved with a single card.
    if (result.par < cfg.pars[0] || result.par > cfg.pars[1]) return null;
    if (result.solutionCount < 1 || result.solutionCount > cfg.maxSolutions) return null;
    // Easy: about 1 day in 4 has par 3. Which days is decided by the seed, not the card luck.
    if (level === 'easy') {
      const wantPar = rng() < 0.32 ? 3 : 2;
      if (result.par !== wantPar) return null;
    }

    return {
      start: start,
      target: target,
      cards: cards,
      par: result.par,
      solution: result.solution,
      solutionCount: result.solutionCount
    };
  }

  function generatePuzzle(dateKey, level) {
    const lvl = normLevel(level);
    const rules = levelRules(lvl);
    const rng = makeRng(dateKey, lvl);
    let best = null;

    for (let attempt = 0; attempt < 500; attempt++) {
      const candidate = tryBuild(rng, lvl, rules);
      if (candidate) return finish(candidate, dateKey, lvl, rules);
    }

    // Fallback: relax the quality rules and accept the best candidate with par >= 2.
    for (let attempt = 0; attempt < 2000; attempt++) {
      const c = relaxedBuild(rng, lvl, rules);
      if (c && (!best || c.par < best.par)) best = c;
      if (best && best.par === LEVELS[lvl].pars[0]) break;
    }
    if (!best) best = emergencyPuzzle(lvl, rules);
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('Core Temp: generator fell back to a relaxed ' + lvl + ' puzzle for ' + dateKey);
    }
    return finish(best, dateKey, lvl, rules);
  }

  function relaxedBuild(rng, level, rules) {
    const cfg = LEVELS[level];
    const start = randInt(rng, cfg.startRange[0], cfg.startRange[1]);
    const cards = buildCards(rng, level);
    const target = walk(start, cards, shuffleOrder(rng, cards.length), pick(rng, cfg.lengths), rules.min, rules.max);
    if (target === null || target === start) return null;
    const result = solve({ start: start, target: target, cards: cards, min: rules.min, max: rules.max });
    if (result.par < 2) return null;
    return {
      start: start, target: target, cards: cards,
      par: result.par, solution: result.solution, solutionCount: result.solutionCount
    };
  }

  function emergencyPuzzle(level, rules) {
    const cards = level === 'normal'
      ? [makeCard('+', 10), makeCard('-', 5), makeCard('×', 3), makeCard('÷', 2), makeCard('+', 7)]
      : [makeCard('+', 4), makeCard('+', 9), makeCard('-', 3), makeCard('×', 3)];
    const start = level === 'normal' ? 10 : 6;
    const target = level === 'normal' ? 45 : 30;
    const result = solve({ start: start, target: target, cards: cards, min: rules.min, max: rules.max });
    return {
      start: start, target: target, cards: cards,
      par: result.par, solution: result.solution, solutionCount: result.solutionCount
    };
  }

  function finish(p, dateKey, level, rules) {
    return {
      number: puzzleNumber(dateKey),
      dateKey: dateKey,
      level: level,
      start: p.start,
      target: p.target,
      cards: p.cards,
      par: p.par,
      solution: p.solution,
      solutionCount: p.solutionCount,
      min: rules.min,
      max: rules.max
    };
  }

  return {
    MIN_TEMP: MIN_TEMP,
    MAX_TEMP: MAX_TEMP,
    EPOCH: EPOCH,
    LEVELS: ['easy', 'normal'],
    generatePuzzle: generatePuzzle,
    applyCard: applyCard,
    puzzleNumber: puzzleNumber,
    dateKeyFromDate: dateKeyFromDate,
    solve: solve
  };
});
