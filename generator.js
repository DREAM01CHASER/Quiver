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

  function makeRng(dateKey) {
    const seed = xmur3('coretemp-' + dateKey)();
    return mulberry32(seed);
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
        const r = applyCard(v, cards[i], MIN_TEMP, MAX_TEMP);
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

  function buildCards(rng) {
    // Guarantee one of each op, then add a fifth random op.
    const ops = OPS.slice();
    ops.push(pick(rng, OPS));
    const cards = [];
    const seen = {};
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const range = cardValueRange(op);
      let n;
      // × 4 and ÷ 4 are rare, so most rolls land on 2 or 3.
      if (op === '×' || op === '÷') n = rng() < 0.12 ? 4 : pick(rng, [2, 3]);
      else n = randInt(rng, range[0], range[1]);
      // Unique labels
      let guard = 0;
      while (seen[makeCard(op, n).label] && guard++ < 50) {
        if (op === '×' || op === '÷') n = rng() < 0.12 ? 4 : pick(rng, [2, 3]);
        else n = randInt(rng, range[0], range[1]);
      }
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

  function tryBuild(rng, lengths) {
    const start = randInt(rng, 5, 30);
    const cards = buildCards(rng);
    const L = pick(rng, lengths);

    // Walk a random path of L different cards.
    const order = [0, 1, 2, 3, 4];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = order[i];
      order[i] = order[j];
      order[j] = t;
    }
    let v = start;
    for (let k = 0; k < L; k++) {
      v = applyCard(v, cards[order[k]], MIN_TEMP, MAX_TEMP);
      if (v === null) return null;
    }
    const target = v;
    if (target < 10 || target > 150 || target === start) return null;

    const puzzle = { start: start, target: target, cards: cards };
    const result = solve(puzzle);
    if (result.par < 3 || result.par > 5) return null;
    if (result.solutionCount < 1 || result.solutionCount > 8) return null;

    return {
      start: start,
      target: target,
      cards: cards,
      par: result.par,
      solution: result.solution,
      solutionCount: result.solutionCount
    };
  }

  function generatePuzzle(dateKey) {
    const rng = makeRng(dateKey);
    const lengths = allowedLengths(dateKey);
    let best = null;

    for (let attempt = 0; attempt < 500; attempt++) {
      const candidate = tryBuild(rng, lengths);
      if (candidate) return finish(candidate, dateKey);
    }

    // Fallback: relax the quality rules and accept the best candidate with par >= 2.
    for (let attempt = 0; attempt < 2000; attempt++) {
      const c = relaxedBuild(rng, lengths);
      if (c && (!best || c.par < best.par)) best = c;
      if (best && best.par === 3) break;
    }
    if (!best) best = emergencyPuzzle();
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('Core Temp: generator fell back to a relaxed puzzle for ' + dateKey);
    }
    return finish(best, dateKey);
  }

  function relaxedBuild(rng, lengths) {
    const start = randInt(rng, 5, 30);
    const cards = buildCards(rng);
    const L = pick(rng, lengths);
    let v = start;
    const used = {};
    for (let k = 0; k < L; k++) {
      const free = [0, 1, 2, 3, 4].filter(function (i) { return !used[i]; });
      const idx = pick(rng, free);
      const r = applyCard(v, cards[idx], MIN_TEMP, MAX_TEMP);
      if (r === null) return null;
      used[idx] = true;
      v = r;
    }
    if (v === start) return null;
    const result = solve({ start: start, target: v, cards: cards });
    if (result.par < 2) return null;
    return {
      start: start, target: v, cards: cards,
      par: result.par, solution: result.solution, solutionCount: result.solutionCount
    };
  }

  function emergencyPuzzle() {
    const cards = [makeCard('+', 10), makeCard('-', 5), makeCard('×', 3), makeCard('÷', 2), makeCard('+', 7)];
    const start = 10;
    const target = 45;
    const result = solve({ start: start, target: target, cards: cards });
    return {
      start: start, target: target, cards: cards,
      par: result.par, solution: result.solution, solutionCount: result.solutionCount
    };
  }

  function finish(p, dateKey) {
    return {
      number: puzzleNumber(dateKey),
      dateKey: dateKey,
      start: p.start,
      target: p.target,
      cards: p.cards,
      par: p.par,
      solution: p.solution,
      solutionCount: p.solutionCount,
      min: MIN_TEMP,
      max: MAX_TEMP
    };
  }

  return {
    MIN_TEMP: MIN_TEMP,
    MAX_TEMP: MAX_TEMP,
    EPOCH: EPOCH,
    generatePuzzle: generatePuzzle,
    applyCard: applyCard,
    puzzleNumber: puzzleNumber,
    dateKeyFromDate: dateKeyFromDate,
    solve: solve
  };
});
