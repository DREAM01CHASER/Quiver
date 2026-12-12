// Run with:  node check-generator.js
// Checks that Core Temp puzzles are deterministic, valid and solvable for 400 days on BOTH levels.
// This file does its own independent solving so it can catch mistakes in generator.js.

const { generatePuzzle, puzzleNumber } = require('./generator.js');

const MAX = 200;
const DAYS = 400;
const FIRST_DAY = Date.UTC(2026, 11, 10); // 2026-12-10 = puzzle #1

// Rules each level must satisfy (mirrors SPEC.md section 4).
const RULES = {
  easy: { cards: 4, min: 0, max: 100, startMin: 2, startMax: 12, targetMin: 10, targetMax: 60, pars: [2, 3], maxSolutions: 4, allowDiv: false },
  normal: { cards: 5, min: 0, max: 200, startMin: 5, startMax: 30, targetMin: 10, targetMax: 120, pars: [3, 5], maxSolutions: 8, allowDiv: true }
};

function dateKey(offsetDays) {
  return new Date(FIRST_DAY + offsetDays * 86400000).toISOString().slice(0, 10);
}

// One step, written independently from generator.js. Returns null if unsafe.
function step(v, card, lo, hi) {
  let r;
  if (card.op === '+') r = v + card.n;
  else if (card.op === '-') r = v - card.n;
  else if (card.op === '×') r = v * card.n;
  else if (card.op === '÷') {
    if (v % card.n !== 0) return null;
    r = v / card.n;
  } else return null;
  return Number.isInteger(r) && r >= lo && r <= hi ? r : null;
}

// Shortest number of cards that reaches the target (Infinity if impossible).
function bestPar(p, lo, hi) {
  let best = Infinity;
  function dfs(v, used, len) {
    if (len > 0 && v === p.target) best = Math.min(best, len);
    for (let i = 0; i < p.cards.length; i++) {
      if (used & (1 << i)) continue;
      const r = step(v, p.cards[i], lo, hi);
      if (r !== null) dfs(r, used | (1 << i), len + 1);
    }
  }
  dfs(p.start, 0, 0);
  return best;
}

// Number of distinct shortest sequences (only used to check the single-card rule).
function hasSingleCardWin(p, lo, hi) {
  return p.cards.some((c) => step(p.start, c, lo, hi) === p.target);
}

const errors = [];
function fail(key, msg) {
  errors.push(key + ': ' + msg);
}

function checkLevel(level) {
  const R = RULES[level];
  const signatures = new Set();
  const other = new Set();
  const parTotals = {};
  let fellBack = 0;

  for (let i = 0; i < DAYS; i++) {
    const key = level + ' ' + dateKey(i);
    const p = generatePuzzle(dateKey(i), level);
    const again = generatePuzzle(dateKey(i), level);
    if (p.level !== level) fail(key, 'level field is ' + p.level);
    if (p.dateKey !== dateKey(i)) fail(key, 'wrong dateKey ' + p.dateKey);

    if (JSON.stringify(p) !== JSON.stringify(again)) fail(key, 'not deterministic (two calls differ)');
    if (p.number !== i + 1) fail(key, 'wrong puzzle number ' + p.number);
    if (!Array.isArray(p.cards) || p.cards.length !== R.cards) {
      fail(key, 'needs exactly ' + R.cards + ' cards');
      continue;
    }
    if (p.min !== R.min || p.max !== R.max) fail(key, 'safe range is ' + p.min + '-' + p.max + ', expected ' + R.min + '-' + R.max);

    const labels = new Set(p.cards.map((c) => c.label));
    if (labels.size !== p.cards.length) fail(key, 'duplicate card labels');

    const counts = { '+': 0, '-': 0, '×': 0, '÷': 0 };
    for (const c of p.cards) {
      if (!['+', '-', '×', '÷'].includes(c.op) || !Number.isInteger(c.n) || c.n < 2) {
        fail(key, 'bad card ' + JSON.stringify(c));
      } else {
        counts[c.op] += 1;
      }
      if (!labelCorrect(c)) fail(key, 'card label does not match op/n: ' + JSON.stringify(c));
      if (!R.allowDiv && c.op === '÷') fail(key, 'easy puzzles must not have a ÷ card');
      if (level === 'easy' && c.op === '×' && c.n !== 2 && c.n !== 3) fail(key, 'easy × card must be 2 or 3, got ' + c.label);
    }
    if (level === 'easy') {
      if (counts['+'] !== 2 || counts['-'] < 1 || counts['×'] !== 1) fail(key, 'easy card mix must be ++−×, got ' + JSON.stringify(counts));
    } else if (!counts['+'] || !counts['-'] || !counts['×'] || !counts['÷']) {
      fail(key, 'normal needs one +, −, × and ÷ card');
    }

    if (!Number.isInteger(p.start) || p.start < R.startMin || p.start > R.startMax) fail(key, 'start out of range: ' + p.start);
    if (!Number.isInteger(p.target) || p.target < R.targetMin || p.target > R.targetMax) fail(key, 'target out of range: ' + p.target);
    if (p.target === p.start) fail(key, 'target equals start');

    // The stored solution must really work.
    let v = p.start;
    const used = new Set();
    for (const idx of p.solution || []) {
      if (used.has(idx) || idx < 0 || idx >= R.cards) { fail(key, 'bad solution index'); v = null; break; }
      used.add(idx);
      v = step(v, p.cards[idx], R.min, R.max);
      if (v === null) { fail(key, 'solution has an unsafe step'); break; }
    }
    if (v !== p.target) fail(key, 'solution does not reach the target');
    if ((p.solution || []).length !== p.par) fail(key, 'solution length does not equal par');

    // Par must be the true minimum.
    const truePar = bestPar(p, R.min, R.max);
    if (truePar !== p.par) fail(key, 'par is ' + p.par + ' but the true minimum is ' + truePar);

    if (p.par < R.pars[0]) fail(key, 'par is below ' + R.pars[0] + ' (too easy): ' + p.par);
    if (p.par > R.pars[1]) fail(key, 'par is above ' + R.pars[1] + ': ' + p.par);
    if (hasSingleCardWin(p, R.min, R.max)) fail(key, 'solvable with a single card');
    if (p.solutionCount < 1 || p.solutionCount > R.maxSolutions) fail(key, 'solutionCount out of range: ' + p.solutionCount);

    parTotals[p.par] = (parTotals[p.par] || 0) + 1;
    const sig = p.start + '|' + p.target + '|' + p.cards.map((c) => c.label).join(',');
    if (other.has(sig)) fail(key, 'uses the same puzzle as the other level');
    signatures.add(sig);
  }

  const otherLevel = level === 'easy' ? 'normal' : 'easy';
  for (let i = 0; i < DAYS; i++) {
    const q = generatePuzzle(dateKey(i), otherLevel);
    other.add(q.start + '|' + q.target + '|' + q.cards.map((c) => c.label).join(','));
  }

  const uniqueRatio = signatures.size / DAYS;
  if (uniqueRatio < 0.95) errors.push(level + ': only ' + Math.round(uniqueRatio * 100) + '% of puzzles are unique (need 95%+)');

  console.log(level + ': days ' + DAYS + ', unique ' + signatures.size + ', par spread ' + JSON.stringify(parTotals));
  return { parTotals: parTotals, unique: signatures.size, fellBack: fellBack };
}

function labelCorrect(c) {
  const sign = c.op === '-' ? '−' : c.op;
  return c.label === sign + c.n;
}

// Puzzle numbering (level does not change the number).
if (puzzleNumber(dateKey(0)) !== 1) errors.push('puzzleNumber("2026-12-10") should be 1');
if (puzzleNumber(dateKey(1)) !== 2) errors.push('puzzleNumber("2026-12-11") should be 2');

const results = {};
for (const level of ['easy', 'normal']) results[level] = checkLevel(level);

// The default level is easy.
if (JSON.stringify(generatePuzzle(dateKey(3))) !== JSON.stringify(generatePuzzle(dateKey(3), 'easy'))) {
  errors.push('generatePuzzle(dateKey) without a level should default to easy');
}

// ~1 day in 4 of Easy puzzles should have par 3.
const easyPar3 = results.easy.parTotals[3] || 0;
const par3Share = easyPar3 / DAYS;
if (par3Share < 0.15 || par3Share > 0.35) {
  errors.push('easy par-3 share is ' + Math.round(par3Share * 100) + '% (want roughly 25%)');
}
console.log('easy par-3 share: ' + Math.round(par3Share * 100) + '%');

if (errors.length) {
  console.log('\nFAILED with ' + errors.length + ' problem(s). First 10:');
  errors.slice(0, 10).forEach((e) => console.log(' - ' + e));
  process.exit(1);
} else {
  console.log('\nOK: both levels are deterministic, valid and solvable.');
}
