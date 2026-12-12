// Run with:  node check-generator.js
// Checks that Core Temp puzzles are deterministic, valid and solvable for 400 days.
// This file does its own independent solving so it can catch mistakes in generator.js.

const { generatePuzzle, puzzleNumber } = require('./generator.js');

const MIN = 0;
const MAX = 200;
const DAYS = 400;
const FIRST_DAY = Date.UTC(2026, 11, 10); // 2026-12-10 = puzzle #1

function dateKey(offsetDays) {
  return new Date(FIRST_DAY + offsetDays * 86400000).toISOString().slice(0, 10);
}

// One step, written independently from generator.js. Returns null if unsafe.
function step(v, card) {
  let r;
  if (card.op === '+') r = v + card.n;
  else if (card.op === '-') r = v - card.n;
  else if (card.op === '×') r = v * card.n;
  else if (card.op === '÷') {
    if (v % card.n !== 0) return null;
    r = v / card.n;
  } else return null;
  return Number.isInteger(r) && r >= MIN && r <= MAX ? r : null;
}

// Shortest number of cards that reaches the target (Infinity if impossible).
function bestPar(p) {
  let best = Infinity;
  function dfs(v, used, len) {
    if (len > 0 && v === p.target) best = Math.min(best, len);
    for (let i = 0; i < p.cards.length; i++) {
      if (used & (1 << i)) continue;
      const r = step(v, p.cards[i]);
      if (r !== null) dfs(r, used | (1 << i), len + 1);
    }
  }
  dfs(p.start, 0, 0);
  return best;
}

const errors = [];
function fail(key, msg) {
  errors.push(key + ': ' + msg);
}

const signatures = new Set();
let parTotals = {};

// Puzzle numbering
if (puzzleNumber(dateKey(0)) !== 1) errors.push('puzzleNumber("2026-12-10") should be 1');
if (puzzleNumber(dateKey(1)) !== 2) errors.push('puzzleNumber("2026-12-11") should be 2');

for (let i = 0; i < DAYS; i++) {
  const key = dateKey(i);
  const p = generatePuzzle(key);
  const again = generatePuzzle(key);

  if (JSON.stringify(p) !== JSON.stringify(again)) fail(key, 'not deterministic (two calls differ)');
  if (p.number !== i + 1) fail(key, 'wrong puzzle number ' + p.number);
  if (p.dateKey !== key) fail(key, 'wrong dateKey');
  if (!Array.isArray(p.cards) || p.cards.length !== 5) { fail(key, 'needs exactly 5 cards'); continue; }

  const labels = new Set(p.cards.map((c) => c.label));
  if (labels.size !== 5) fail(key, 'duplicate card labels');

  for (const c of p.cards) {
    if (!['+', '-', '×', '÷'].includes(c.op) || !Number.isInteger(c.n) || c.n < 2) {
      fail(key, 'bad card ' + JSON.stringify(c));
    }
  }

  if (!Number.isInteger(p.start) || p.start < 5 || p.start > 30) fail(key, 'start out of range: ' + p.start);
  if (!Number.isInteger(p.target) || p.target < 0 || p.target > MAX) fail(key, 'target out of range: ' + p.target);
  if (p.target === p.start) fail(key, 'target equals start');

  // The stored solution must really work.
  let v = p.start;
  const seen = new Set();
  for (const idx of p.solution || []) {
    if (seen.has(idx) || idx < 0 || idx > 4) { fail(key, 'bad solution index'); v = null; break; }
    seen.add(idx);
    v = step(v, p.cards[idx]);
    if (v === null) { fail(key, 'solution has an unsafe step'); break; }
  }
  if (v !== p.target) fail(key, 'solution does not reach the target');
  if ((p.solution || []).length !== p.par) fail(key, 'solution length does not equal par');

  // Par must be the true minimum.
  const truePar = bestPar(p);
  if (truePar !== p.par) fail(key, 'par is ' + p.par + ' but the true minimum is ' + truePar);

  if (p.par < 3) fail(key, 'par is below 3 (too easy): ' + p.par);
  if (p.par > 5) fail(key, 'par is above 5');
  if (p.solutionCount < 1 || p.solutionCount > 8) fail(key, 'solutionCount out of range: ' + p.solutionCount);

  parTotals[p.par] = (parTotals[p.par] || 0) + 1;
  signatures.add(p.start + '|' + p.target + '|' + p.cards.map((c) => c.label).join(','));
}

const uniqueRatio = signatures.size / DAYS;
if (uniqueRatio < 0.95) errors.push('only ' + Math.round(uniqueRatio * 100) + '% of puzzles are unique (need 95%+)');

console.log('Days checked:    ' + DAYS);
console.log('Unique puzzles:  ' + signatures.size);
console.log('Par spread:      ' + JSON.stringify(parTotals));

if (errors.length) {
  console.log('\nFAILED with ' + errors.length + ' problem(s). First 10:');
  errors.slice(0, 10).forEach((e) => console.log(' - ' + e));
  process.exit(1);
} else {
  console.log('\nOK: all puzzles are deterministic and solvable.');
}
