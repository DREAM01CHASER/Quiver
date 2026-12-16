/* QUIVER — generator.js
 * Pure, deterministic puzzle generator. No DOM, no Math.random().
 * Browser: window.QuiverGen  |  Node: require('./generator.js')
 */
(function (root) {
  'use strict';

  const EPOCH = '2026-12-13'; // puzzle #1
  const DAY_MS = 86400000;
  const DIR_KEYS = ['U', 'D', 'L', 'R'];
  const DELTA = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };

  const LEVELS = {
    easy: { name: 'easy', cols: 5, rows: 5, minArrows: 5, maxArrows: 8, maxLen: 2, iceMin: 0, iceMax: 0, minDepth: 2 },
    medium: { name: 'medium', cols: 7, rows: 7, minArrows: 12, maxArrows: 18, maxLen: 3, iceMin: 2, iceMax: 3, minDepth: 4 },
    hard: { name: 'hard', cols: 9, rows: 9, minArrows: 22, maxArrows: 32, maxLen: 3, iceMin: 4, iceMax: 6, minDepth: 6 }
  };

  /* ------------------------------------------------------------------ *
   * Hand-written shape masks ("#" = a playable cell).
   * One fixed list per level, at least eight shapes each.
   * ------------------------------------------------------------------ */
  const SHAPES = {
    easy: [
      { name: 'Heart ❤️', rows: [
        '.#.#.',
        '#####',
        '#####',
        '.###.',
        '..#..'
      ] },
      { name: 'Star ⭐', rows: [
        '..#..',
        '.###.',
        '#####',
        '.###.',
        '.#.#.'
      ] },
      { name: 'Diamond 💎', rows: [
        '..#..',
        '.###.',
        '#####',
        '.###.',
        '..#..'
      ] },
      { name: 'Plus ➕', rows: [
        '..#..',
        '#####',
        '#####',
        '#####',
        '..#..'
      ] },
      { name: 'Arrow ⬆️', rows: [
        '..#..',
        '.###.',
        '#####',
        '.###.',
        '.###.'
      ] },
      { name: 'House 🏠', rows: [
        '..#..',
        '.###.',
        '#####',
        '#####',
        '#####'
      ] },
      { name: 'Orb 🔮', rows: [
        '.###.',
        '#####',
        '#####',
        '#####',
        '.###.'
      ] },
      { name: 'Moon 🌙', rows: [
        '.###.',
        '###..',
        '###..',
        '###..',
        '.###.'
      ] },
      { name: 'Bolt ⚡', rows: [
        '..###',
        '.###.',
        '..#..',
        '.###.',
        '###..'
      ] }
    ],

    medium: [
      { name: 'Heart ❤️', rows: [
        '.##.##.',
        '#######',
        '#######',
        '#######',
        '.#####.',
        '..###..',
        '...#...'
      ] },
      { name: 'Star ⭐', rows: [
        '...#...',
        '..###..',
        '#######',
        '#######',
        '.#####.',
        '.##.##.',
        '##...##'
      ] },
      { name: 'Diamond 💎', rows: [
        '..###..',
        '.#####.',
        '#######',
        '#######',
        '#######',
        '.#####.',
        '..###..'
      ] },
      { name: 'Cross ✖️', rows: [
        '##...##',
        '###.###',
        '.#####.',
        '..###..',
        '.#####.',
        '###.###',
        '##...##'
      ] },
      { name: 'Plus ➕', rows: [
        '..###..',
        '..###..',
        '#######',
        '#######',
        '#######',
        '..###..',
        '..###..'
      ] },
      { name: 'Arrow ⬆️', rows: [
        '..###..',
        '.#####.',
        '#######',
        '#######',
        '..###..',
        '..###..',
        '..###..'
      ] },
      { name: 'House 🏠', rows: [
        '...#...',
        '..###..',
        '.#####.',
        '#######',
        '#######',
        '#######',
        '#######'
      ] },
      { name: 'Orb 🔮', rows: [
        '.#####.',
        '#######',
        '#######',
        '#######',
        '#######',
        '#######',
        '.#####.'
      ] },
      { name: 'Moon 🌙', rows: [
        '.#####.',
        '#####..',
        '#####..',
        '#####..',
        '#####..',
        '#####..',
        '.#####.'
      ] }
    ],

    hard: [
      { name: 'Heart ❤️', rows: [
        '..#####..',
        '.#######.',
        '#########',
        '#########',
        '#########',
        '.#######.',
        '..#####..',
        '...###...',
        '....#....'
      ] },
      { name: 'Star ⭐', rows: [
        '....#....',
        '...###...',
        '#########',
        '#########',
        '#########',
        '.#######.',
        '..#####..',
        '.##...##.',
        '.#.....#.'
      ] },
      { name: 'Diamond 💎', rows: [
        '....#....',
        '...###...',
        '..#####..',
        '.#######.',
        '#########',
        '#########',
        '.#######.',
        '..#####..',
        '...###...'
      ] },
      { name: 'Cross ✖️', rows: [
        '##.....##',
        '###...###',
        '.#######.',
        '..#####..',
        '...###...',
        '..#####..',
        '.#######.',
        '###...###',
        '##.....##'
      ] },
      { name: 'Plus ➕', rows: [
        '...###...',
        '...###...',
        '...###...',
        '#########',
        '#########',
        '#########',
        '...###...',
        '...###...',
        '...###...'
      ] },
      { name: 'Arrow ⬆️', rows: [
        '...###...',
        '..#####..',
        '.#######.',
        '#########',
        '#########',
        '..#####..',
        '..#####..',
        '..#####..',
        '..#####..'
      ] },
      { name: 'House 🏠', rows: [
        '....#....',
        '...###...',
        '..#####..',
        '.#######.',
        '#########',
        '#########',
        '#########',
        '#########',
        '#########'
      ] },
      { name: 'Orb 🔮', rows: [
        '..#####..',
        '.#######.',
        '#########',
        '#########',
        '#########',
        '#########',
        '#########',
        '.#######.',
        '..#####..'
      ] },
      { name: 'Moon 🌙', rows: [
        '.######..',
        '########.',
        '########.',
        '#####....',
        '####.....',
        '####.....',
        '#####....',
        '########.',
        '.######..'
      ] }
    ]
  };

  /* ---------------------------- random ---------------------------- */

  // xmur3 string hash -> 32-bit seed
  function xmur3(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h = (h ^ (h >>> 16)) >>> 0;
      return h;
    };
  }

  // mulberry32 PRNG
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, n) {
    return Math.floor(rng() * n);
  }

  function pickDistinct(rng, total, count) {
    const pool = [];
    for (let i = 0; i < total; i++) pool.push(i);
    const out = [];
    for (let i = 0; i < count && pool.length; i++) {
      const j = randInt(rng, pool.length);
      out.push(pool[j]);
      pool[j] = pool[pool.length - 1];
      pool.pop();
    }
    return out;
  }

  /* ----------------------------- dates ---------------------------- */

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  // Local calendar date -> "YYYY-MM-DD" (never use toISOString: it is UTC).
  function dateKeyFromDate(dateObject) {
    const y = dateObject.getFullYear();
    const m = dateObject.getMonth() + 1;
    const d = dateObject.getDate();
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function parseDateKeyUtc(dateKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey));
    if (!m) throw new Error('Bad date key: ' + dateKey);
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const ms = Date.UTC(y, mo - 1, d);
    const probe = new Date(ms);
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
      throw new Error('Bad date key: ' + dateKey);
    }
    return ms;
  }

  function puzzleNumber(dateKey) {
    const days = Math.round((parseDateKeyUtc(dateKey) - parseDateKeyUtc(EPOCH)) / DAY_MS);
    if (days < 0) throw new RangeError('Date is before the launch date ' + EPOCH);
    return days + 1;
  }

  /* ---------------------------- geometry -------------------------- */

  function buildMask(shape, rows, cols) {
    const mask = [];
    for (let r = 0; r < rows; r++) {
      const line = shape.rows[r] || '';
      const row = [];
      for (let c = 0; c < cols; c++) row.push(line.charAt(c) === '#');
      mask.push(row);
    }
    return mask;
  }

  // Cells of an arrow, from tail (r,c) to head. len >= 1.
  function arrowCells(a) {
    const [dr, dc] = DELTA[a.dir];
    const out = [];
    for (let i = 0; i < a.len; i++) out.push([a.r + dr * i, a.c + dc * i]);
    return out;
  }

  // Cells from just past the head to the board edge. Cells off-board are ignored.
  function pathCells(a, rows, cols) {
    const [dr, dc] = DELTA[a.dir];
    const hr = a.r + dr * (a.len - 1);
    const hc = a.c + dc * (a.len - 1);
    const out = [];
    let r = hr + dr;
    let c = hc + dc;
    while (r >= 0 && r < rows && c >= 0 && c < cols) {
      out.push([r, c]);
      r += dr;
      c += dc;
    }
    return out;
  }

  // Ids of arrows that block `a` (scan the occupancy grid along its path).
  function blockersOf(a, occ, rows, cols) {
    const out = [];
    const cells = pathCells(a, rows, cols);
    for (let i = 0; i < cells.length; i++) {
      const id = occ[cells[i][0]][cells[i][1]];
      if (id !== -1) out.push(id);
    }
    return out;
  }

  // Would adding `cand` close a dependency cycle? The old graph is acyclic,
  // so any new cycle must pass through `cand`.
  function createsCycle(cand, arrows, occ, rows, cols) {
    const start = blockersOf(cand, occ, rows, cols);
    if (!start.length) return false;
    const seen = new Set();
    const stack = start.slice();
    while (stack.length) {
      const id = stack.pop();
      if (id === cand.id) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const next = blockersOf(arrows[id], occ, rows, cols);
      for (let i = 0; i < next.length; i++) stack.push(next[i]);
    }
    return false;
  }

  function longestChain(arrows, occ, rows, cols) {
    const memo = new Map();
    function visit(id) {
      if (memo.has(id)) return memo.get(id);
      memo.set(id, 1); // guards against a cycle (should never happen)
      let best = 1;
      const deps = blockersOf(arrows[id], occ, rows, cols);
      for (let i = 0; i < deps.length; i++) best = Math.max(best, 1 + visit(deps[i]));
      memo.set(id, best);
      return best;
    }
    let depth = 0;
    for (let i = 0; i < arrows.length; i++) depth = Math.max(depth, visit(i));
    return depth;
  }

  function occupancyOf(arrows, rows, cols, skip) {
    const occ = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) row.push(-1);
      occ.push(row);
    }
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      if (skip && skip.has(a.id)) continue;
      const cells = arrowCells(a);
      for (let j = 0; j < cells.length; j++) occ[cells[j][0]][cells[j][1]] = a.id;
    }
    return occ;
  }

  function computeDepth(arrows, rows, cols) {
    if (!arrows.length) return 0;
    const occ = occupancyOf(arrows, rows, cols);
    return longestChain(arrows, occ, rows, cols);
  }

  /* --------------------------- board build ------------------------ */

  // Greedy random placement. Keeps the dependency graph acyclic, which
  // guarantees that a free arrow always exists while arrows remain.
  function buildBoard(mask, cfg, rng) {
    const rows = cfg.rows;
    const cols = cfg.cols;
    const occ = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) row.push(-1);
      occ.push(row);
    }

    const maskCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) if (mask[r][c]) maskCells.push([r, c]);
    }
    const need = Math.ceil(maskCells.length * 0.55);

    const arrows = [];
    let covered = 0;

    for (let attempt = 0; attempt < 400; attempt++) {
      if (arrows.length >= cfg.maxArrows) break;
      if (arrows.length >= cfg.minArrows && covered >= need) break;

      const start = maskCells[randInt(rng, maskCells.length)];
      const sr = start[0];
      const sc = start[1];
      const dir = DIR_KEYS[randInt(rng, 4)];
      const len = 1 + randInt(rng, cfg.maxLen);
      const [dr, dc] = DELTA[dir];

      let fits = true;
      const own = [];
      for (let i = 0; i < len; i++) {
        const r = sr + dr * i;
        const c = sc + dc * i;
        if (r < 0 || r >= rows || c < 0 || c >= cols || !mask[r][c] || occ[r][c] !== -1) {
          fits = false;
          break;
        }
        own.push([r, c]);
      }
      if (!fits) continue;

      const id = arrows.length;
      for (let i = 0; i < own.length; i++) occ[own[i][0]][own[i][1]] = id;
      const cand = { id: id, r: sr, c: sc, dir: dir, len: len, ice: false };

      if (createsCycle(cand, arrows, occ, rows, cols)) {
        for (let i = 0; i < own.length; i++) occ[own[i][0]][own[i][1]] = -1;
        continue;
      }

      arrows.push(cand);
      covered += len;
    }

    return {
      arrows: arrows,
      coverage: maskCells.length ? covered / maskCells.length : 0
    };
  }

  function candidateScore(cand, cfg) {
    let score = cand.arrows.length * 10 + Math.min(cand.depth, 30);
    if (cand.arrows.length >= cfg.minArrows) score += 100000;
    if (cand.depth >= cfg.minDepth) score += 10000;
    return score;
  }

  /* ------------------------------------------------------------------ *
   * LEVELS MODE — endless, deterministic, one board per level number.
   * The whole difficulty curve lives in LEVEL_TIERS below so the numbers
   * are easy to tweak. Every tier names a grid size, an arrow target, an
   * ice count and a minimum dependency depth. generateLevel(n) builds
   * exactly that, or the closest board if a mask is too small.
   * ------------------------------------------------------------------ */
  const LEVEL_TIERS = [
    { from: 1, to: 5, name: 'starter', minDepth: 2, maxLen: 2,
      size: function () { return 5; },
      arrows: function (n) { return Math.min(6, n + 2); },                 // 3, 4, 5, 6, 6
      ice: function () { return 0; } },
    { from: 6, to: 15, name: 'warmup', minDepth: 3, maxLen: 2,
      size: function (n) { return n <= 9 ? 5 : 6; },                       // 5x5 grows to 6x6
      arrows: function (n) { return 6 + Math.round((n - 6) * 6 / 9); },    // 6 → 12
      ice: function (n) { return n >= 10 ? 1 : 0; } },                     // ice starts at 10
    { from: 16, to: 35, name: 'steady', minDepth: 4, maxLen: 3,
      size: function () { return 7; },
      arrows: function (n) { return 12 + Math.round((n - 16) * 8 / 19); }, // 12 → 20
      ice: function (n) { return 1 + Math.round((n - 16) * 2 / 19); } },   // 1 → 3
    { from: 36, to: 70, name: 'hard', minDepth: 6, maxLen: 3,
      size: function () { return 8; },
      arrows: function (n) { return 20 + Math.round((n - 36) * 8 / 34); }, // 20 → 28
      ice: function (n) { return 2 + Math.round((n - 36) * 3 / 34); } },   // 2 → 5
    { from: 71, to: Infinity, name: 'expert', minDepth: 7, maxLen: 3,
      size: function () { return 9; },
      arrows: function (n) { return Math.min(40, 26 + Math.floor((n - 71) / 10)); }, // 26 → 34 (cap)
      ice: function (n) { return Math.min(7, 4 + Math.floor((n - 71) / 25)); } }     // 4 → 7
  ];

  // One config object for level n (n >= 1).
  function levelConfig(n) {
    const lv = Math.max(1, Math.floor(n) || 1);
    let tier = LEVEL_TIERS[LEVEL_TIERS.length - 1];
    for (let i = 0; i < LEVEL_TIERS.length; i++) {
      if (lv >= LEVEL_TIERS[i].from && lv <= LEVEL_TIERS[i].to) { tier = LEVEL_TIERS[i]; break; }
    }
    const size = tier.size(lv);
    return {
      tier: tier.name,
      level: lv,
      size: size,
      rows: size,
      cols: size,
      targetArrows: tier.arrows(lv),
      minArrows: tier.arrows(lv),
      maxArrows: tier.arrows(lv),
      maxLen: tier.maxLen,
      iceCount: tier.ice(lv),
      iceMin: tier.ice(lv),
      iceMax: tier.ice(lv),
      minDepth: tier.minDepth
    };
  }

  /* ----------------------- masks for any grid size ------------------- */
  // Each builder returns `size` strings of '#' (playable) and '.'.

  function maskFrom(size, inside) {
    const rows = [];
    for (let r = 0; r < size; r++) {
      let line = '';
      for (let c = 0; c < size; c++) line += inside(r, c) ? '#' : '.';
      rows.push(line);
    }
    return rows;
  }

  function maskCircle(size) {
    const k = (size - 1) / 2, rad = size / 2;
    return maskFrom(size, function (r, c) {
      const dr = r - k, dc = c - k;
      return dr * dr + dc * dc <= rad * rad;
    });
  }

  function maskDiamond(size) {
    const k = (size - 1) / 2, t = size / 2 + 0.5;
    return maskFrom(size, function (r, c) { return Math.abs(r - k) + Math.abs(c - k) <= t; });
  }

  function maskPlus(size) {
    const k = (size - 1) / 2, w = Math.max(1, Math.round(size / 4));
    return maskFrom(size, function (r, c) { return Math.abs(r - k) <= w || Math.abs(c - k) <= w; });
  }

  function maskCross(size) {
    const k = (size - 1) / 2, t = Math.max(1, Math.floor(size / 4));
    return maskFrom(size, function (r, c) {
      return Math.abs(Math.abs(r - k) - Math.abs(c - k)) <= t;
    });
  }

  function maskRing(size) {
    const t = Math.max(1, Math.round(size / 4));
    return maskFrom(size, function (r, c) {
      return Math.min(r, c, size - 1 - r, size - 1 - c) < t;
    });
  }

  // A mountain with full-width base and a one-cell apex.
  function maskTriangle(size) {
    const rows = [];
    for (let r = 0; r < size; r++) {
      const w = Math.min(size, 1 + 2 * r);
      const start = Math.floor((size - w) / 2);
      let line = '';
      for (let c = 0; c < size; c++) line += (c >= start && c < start + w) ? '#' : '.';
      rows.push(line);
    }
    return rows;
  }

  function maskNotch(size) {
    const t = Math.max(1, Math.floor(size / 4));
    return maskFrom(size, function (r, c) {
      const inRow = r < t || r >= size - t;
      const inCol = c < t || c >= size - t;
      return !(inRow && inCol);
    });
  }

  // Two top lobes and a point below, from normalised coordinates.
  function maskHeart(size) {
    const k = (size - 1) / 2, h = size / 2;
    return maskFrom(size, function (r, c) {
      const x = (c - k) / h, y = (r - k) / h;
      const left = (x + 0.5) * (x + 0.5) + (y + 0.45) * (y + 0.45) <= 0.33;
      const right = (x - 0.5) * (x - 0.5) + (y + 0.45) * (y + 0.45) <= 0.33;
      const point = y >= -0.1 && Math.abs(x) <= (1 - y) * 0.9;
      return left || right || point;
    });
  }

  function maskStar(size) {
    const k = (size - 1) / 2, w = Math.max(1, Math.round(size / 4));
    const d = Math.max(1, Math.floor(size / 5));
    return maskFrom(size, function (r, c) {
      const dr = Math.abs(r - k), dc = Math.abs(c - k);
      return dr <= w || dc <= w || Math.abs(dr - dc) <= d;
    });
  }

  // Shape rotation for levels mode. Heart is only used from 7x7 up.
  const LEVEL_SHAPES = [
    { name: 'Orb 🔮', minSize: 5, build: maskCircle },
    { name: 'Diamond 💎', minSize: 5, build: maskDiamond },
    { name: 'Plus ➕', minSize: 5, build: maskPlus },
    { name: 'Cross ✖️', minSize: 5, build: maskCross },
    { name: 'Ring 💠', minSize: 5, build: maskRing },
    { name: 'Triangle 🔺', minSize: 5, build: maskTriangle },
    { name: 'Notch 🔲', minSize: 5, build: maskNotch },
    { name: 'Heart ❤️', minSize: 7, build: maskHeart },
    { name: 'Star ⭐', minSize: 5, build: maskStar }
  ];

  function shapesForSize(size) {
    return LEVEL_SHAPES.filter(function (s) { return size >= s.minSize; });
  }

  /* --------------------------- level generator ----------------------- */

  // Deterministic board for level n (n >= 1, no maximum).
  // seed = "quiver-level-" + n, so everyone gets the same board.
  function generateLevel(levelNumber) {
    const n = Math.max(1, Math.floor(levelNumber) || 1);
    const cfg = levelConfig(n);
    const shapes = shapesForSize(cfg.size);
    const primary = (n - 1) % shapes.length;
    const baseSeed = xmur3('quiver-level-' + n)();

    let best = null;
    let bestScore = -1;

    // Each attempt uses the next sub-seed; the first half keeps the cycled
    // shape, the second half rotates through the other shapes as a safety net.
    for (let attempt = 0; attempt < 160; attempt++) {
      const shape = shapes[attempt < 80 ? primary : (primary + attempt) % shapes.length];
      const rng = mulberry32((baseSeed + attempt) >>> 0);
      const rows = shape.build(cfg.size);
      const mask = buildMask({ rows: rows }, cfg.rows, cfg.cols);
      const board = buildBoard(mask, cfg, rng);
      const depth = computeDepth(board.arrows, cfg.rows, cfg.cols);

      const score = board.arrows.length * 10 + Math.min(depth, 40) +
        (board.arrows.length >= cfg.targetArrows ? 100000 : 0) +
        (depth >= cfg.minDepth ? 10000 : 0);
      if (score > bestScore) {
        best = { shape: shape, mask: mask, arrows: board.arrows, depth: depth, rng: rng };
        bestScore = score;
      }
      if (board.arrows.length >= cfg.targetArrows && depth >= cfg.minDepth) break;
    }

    const arrows = best.arrows.map(function (a) {
      return { id: a.id, r: a.r, c: a.c, dir: a.dir, len: a.len, ice: false };
    });

    // Same ice rule as the daily generator: ice is cosmetic but costs a second tap.
    const icePicks = pickDistinct(best.rng, arrows.length, Math.min(cfg.iceCount, arrows.length));
    for (let i = 0; i < icePicks.length; i++) arrows[icePicks[i]].ice = true;

    return {
      number: n,
      level: n,
      dateKey: null,
      cols: cfg.cols,
      rows: cfg.rows,
      shapeName: best.shape.name,
      mask: best.mask,
      arrows: arrows,
      depth: best.depth,
      parTaps: arrows.length + icePicks.length
    };
  }

  /* ----------------------------- API ------------------------------ */

  function generatePuzzle(dateKey, level) {
    const cfg = LEVELS[level];
    if (!cfg) throw new Error('Unknown level: ' + level);
    const number = puzzleNumber(dateKey);
    const baseSeed = xmur3('quiver-' + level + '-' + dateKey)();
    const shapes = SHAPES[level];

    let best = null;
    let bestScore = -1;

    // Each retry uses the next sub-seed: seed + 1, seed + 2, ...
    for (let attempt = 0; attempt < 300; attempt++) {
      const rng = mulberry32((baseSeed + attempt) >>> 0);
      const shape = shapes[randInt(rng, shapes.length)];
      const mask = buildMask(shape, cfg.rows, cfg.cols);
      const board = buildBoard(mask, cfg, rng);
      const depth = computeDepth(board.arrows, cfg.rows, cfg.cols);
      const iceCount = cfg.iceMin + randInt(rng, cfg.iceMax - cfg.iceMin + 1);

      const cand = {
        shape: shape,
        mask: mask,
        arrows: board.arrows,
        depth: depth,
        iceCount: iceCount,
        rng: rng,
        coverage: board.coverage
      };

      const score = candidateScore(cand, cfg);
      if (score > bestScore) {
        best = cand;
        bestScore = score;
      }

      if (board.arrows.length >= cfg.minArrows && depth >= cfg.minDepth) break;
    }

    // Safety net: `best` always contains a solvable (acyclic) board.
    if (!best) {
      const rng = mulberry32(baseSeed);
      const shape = shapes[0];
      const mask = buildMask(shape, cfg.rows, cfg.cols);
      const board = buildBoard(mask, cfg, rng);
      best = {
        shape: shape,
        mask: mask,
        arrows: board.arrows,
        depth: computeDepth(board.arrows, cfg.rows, cfg.cols),
        iceCount: cfg.iceMin,
        rng: rng,
        coverage: board.coverage
      };
    }

    const arrows = best.arrows.map(function (a) {
      return { id: a.id, r: a.r, c: a.c, dir: a.dir, len: a.len, ice: false };
    });

    // Ice is cosmetic for the rules but costs a second tap.
    const icePicks = pickDistinct(best.rng, arrows.length, Math.min(best.iceCount, arrows.length));
    for (let i = 0; i < icePicks.length; i++) arrows[icePicks[i]].ice = true;
    const iceTotal = arrows.filter(function (a) { return a.ice; }).length;

    return {
      number: number,
      dateKey: dateKey,
      level: level,
      cols: cfg.cols,
      rows: cfg.rows,
      shapeName: best.shape.name,
      mask: best.mask,
      arrows: arrows,
      depth: best.depth,
      parTaps: arrows.length + iceTotal
    };
  }

  // Ids of arrows that can fly off right now. `state` is either a puzzle or
  // { arrows, removed, rows, cols } where `removed` is an array/Set/object map.
  function freeArrows(state) {
    if (!state || !Array.isArray(state.arrows)) return [];
    const gone = new Set();
    const removed = state.removed;
    if (removed instanceof Set) {
      removed.forEach(function (id) { gone.add(String(id)); });
    } else if (Array.isArray(removed)) {
      for (let i = 0; i < removed.length; i++) gone.add(String(removed[i]));
    } else if (removed && typeof removed === 'object') {
      Object.keys(removed).forEach(function (k) { if (removed[k]) gone.add(String(k)); });
    }

    const alive = state.arrows.filter(function (a) {
      return !gone.has(String(a.id)) && !a.removed;
    });
    if (!alive.length) return [];

    let rows = state.rows;
    let cols = state.cols;
    if (!rows && Array.isArray(state.mask)) rows = state.mask.length;
    if (!cols && Array.isArray(state.mask) && state.mask[0]) cols = state.mask[0].length;
    if (!rows || !cols) {
      rows = 0;
      cols = 0;
      alive.forEach(function (a) {
        const cells = arrowCells(a);
        for (let i = 0; i < cells.length; i++) {
          rows = Math.max(rows, cells[i][0] + 1);
          cols = Math.max(cols, cells[i][1] + 1);
        }
      });
    }

    const occ = occupancyOf(alive, rows, cols);
    const out = [];
    for (let i = 0; i < alive.length; i++) {
      if (blockersOf(alive[i], occ, rows, cols).length === 0) out.push(alive[i].id);
    }
    return out;
  }

  const QuiverGen = {
    EPOCH: EPOCH,
    LEVELS: LEVELS,
    SHAPES: SHAPES,
    LEVEL_TIERS: LEVEL_TIERS,
    dateKeyFromDate: dateKeyFromDate,
    puzzleNumber: puzzleNumber,
    generatePuzzle: generatePuzzle,
    levelConfig: levelConfig,
    generateLevel: generateLevel,
    freeArrows: freeArrows
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = QuiverGen;
  if (root) root.QuiverGen = QuiverGen;
})(typeof globalThis !== 'undefined' ? globalThis : this);
