/* QUIVER — check-progress.js
 * Independent verifier for the local level-progress validator. Run:
 *   node check-progress.js
 * It pulls the pure progress-validation block out of app.js and feeds
 * getLevelProgress() impossible/tampered localStorage values in fake storage.
 * Plain Node only, no frameworks.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const APP_PATH = path.join(__dirname, 'app.js');
const START = '/* progress-validation:start';
const END = '/* progress-validation:end */';

let checks = 0;
const problems = [];

function check(ok, message) {
  checks += 1;
  if (!ok) problems.push(message);
}

const appSrc = fs.readFileSync(APP_PATH, 'utf8');
const startAt = appSrc.indexOf(START);
const endAt = appSrc.indexOf(END);

if (startAt === -1 || endAt === -1 || endAt < startAt) {
  console.log('progress validation: FAILED — could not find the progress-validation block in app.js');
  process.exit(1);
}

const block = appSrc.slice(startAt, endAt + END.length);
// eslint-disable-next-line no-new-func
const makeApi = new Function('window', block + '\nreturn {' +
  ' MAX_LEVEL: MAX_LEVEL, LEVELS_KEY: LEVELS_KEY,' +
  ' getLevelProgress: getLevelProgress,' +
  ' cleanLevelProgress: cleanLevelProgress,' +
  ' readLevelProgress: readLevelProgress' +
  '};');

const api = makeApi(undefined);
const MAX_LEVEL = api.MAX_LEVEL;

check(api.LEVELS_KEY === 'quiver:v2:levels', 'LEVELS_KEY is quiver:v2:levels');
check(/var PREFIX2 = 'quiver:v2:';/.test(appSrc), 'PREFIX2 + levels matches LEVELS_KEY');
check(MAX_LEVEL === 500, 'MAX_LEVEL is 500');

function makeStorage(initial, opts) {
  const map = new Map();
  if (initial !== undefined) map.set(api.LEVELS_KEY, initial);
  let writes = 0;
  return {
    getItem(key) {
      if (opts && opts.throwGet) throw new Error('storage blocked (get)');
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (opts && opts.throwSet) throw new Error('storage blocked (set)');
      writes += 1;
      map.set(key, String(value));
    },
    value() {
      return map.has(api.LEVELS_KEY) ? map.get(api.LEVELS_KEY) : null;
    },
    writes() {
      return writes;
    }
  };
}

// Every clean result must obey all invariants, including totalStars <= 3 * level.
function checkClean(out, label) {
  check(out !== null && typeof out === 'object' && !Array.isArray(out), label + ': returns an object');
  if (!out || typeof out !== 'object') return 0;
  check(Object.keys(out).sort().join(',') === 'highest,stars', label + ': only highest + stars keys');
  const level = out.highest;
  check(Number.isInteger(level) && level >= 0 && level <= MAX_LEVEL,
    label + ': highest is an integer 0..' + MAX_LEVEL + ' (got ' + String(level) + ')');
  check(out.stars !== null && typeof out.stars === 'object' && !Array.isArray(out.stars),
    label + ': stars is an object');
  if (!out.stars || typeof out.stars !== 'object' || Array.isArray(out.stars)) return 0;

  let totalStars = 0;
  let largestKey = 0;
  for (const key of Object.keys(out.stars)) {
    check(/^[1-9][0-9]*$/.test(key), label + ': star key "' + key + '" is a positive integer');
    const n = Number(key);
    const value = out.stars[key];
    check(Number.isInteger(n) && n >= 1 && n <= level,
      label + ': star key ' + key + ' is within 1..highest');
    check(Number.isInteger(value) && value >= 1 && value <= 3,
      label + ': star value for ' + key + ' is an integer 1..3 (got ' + String(value) + ')');
    if (n > largestKey) largestKey = n;
    if (Number.isInteger(value)) totalStars += value;
  }
  check(level === largestKey, label + ': highest equals the largest star key');
  check(totalStars <= 3 * level, label + ': totalStars ' + totalStars + ' <= 3 * level ' + level);
  return totalStars;
}

function expectString(value) {
  return JSON.stringify(value);
}

// Feeds one stored localStorage string through getLevelProgress().
function runCase(label, stored, expected, opts) {
  const storage = makeStorage(stored, opts && opts.storage);
  let out;
  let threw = null;
  try {
    out = api.getLevelProgress(storage);
  } catch (err) {
    threw = err;
  }
  check(!threw, label + ': never throws' + (threw ? ' (' + threw.message + ')' : ''));
  if (threw) return null;
  checkClean(out, label);
  if (expected !== undefined) {
    check(expectString(out) === expectString(expected),
      label + ': expected ' + expectString(expected) + ' got ' + expectString(out));
  }
  if (!(opts && opts.storage && (opts.storage.throwGet || opts.storage.throwSet))) {
    check(storage.value() === expectString(out), label + ': cleaned value written back to storage');
  }
  if (opts && opts.noWrite) check(storage.writes() === 0, label + ': valid data not rewritten');
  return { out: out, storage: storage };
}

const ZERO = { highest: 0, stars: {} };
const VALID = { highest: 2, stars: { '1': 3, '2': 2 } };

// 1. The exact acceptance hole: highest 999 with no stars.
runCase('highest 999, no stars', '{"highest":999,"stars":{}}', ZERO);
check(999 > MAX_LEVEL, '999 is outside the clean range');

// 2. Impossible star value.
runCase('star value 99', '{"highest":5,"stars":{"1":99}}', ZERO);

// 3. Huge highest.
runCase('huge highest 1e9', '{"highest":1000000000,"stars":{"1":3}}', ZERO);

// 4. More star entries than MAX_LEVEL (600 keys).
const many = { highest: 500, stars: {} };
for (let n = 1; n <= 600; n++) many.stars[String(n)] = 1;
runCase('600 star keys', expectString(many), ZERO);

// 5. Negative numbers (whole record or one star entry).
runCase('negative highest', '{"highest":-1,"stars":{"1":3}}', ZERO);
runCase('negative star entry is dropped', '{"highest":2,"stars":{"1":-2,"2":2}}',
  { highest: 2, stars: { '2': 2 } });
runCase('negative highest and key', '{"highest":-5,"stars":{"-1":3}}', ZERO);

// 6. Wrong types / strings.
runCase('JSON string', '"hello"', ZERO);
runCase('numeric string highest', '{"highest":"5","stars":{"1":3}}', ZERO);
runCase('string star value', '{"highest":1,"stars":{"1":"3"}}', ZERO);
runCase('non-level star key', '{"highest":1,"stars":{"x":3}}', ZERO);
runCase('array instead of object', '[1,2,3]', ZERO);
runCase('star array', '{"highest":1,"stars":[3]}', ZERO);

// 7. null / missing / empty.
runCase('stored null', 'null', ZERO);
runCase('missing key', undefined, ZERO);
runCase('empty string', '', ZERO);

// 8. Broken JSON (parse must not throw, bad text is overwritten).
runCase('broken JSON', '{"highest":5,"stars":{"1":', ZERO);

// 9. Valid data stays exactly the same and is not rewritten.
runCase('valid data unchanged', expectString(VALID), VALID, { noWrite: true });
runCase('valid empty unchanged', expectString(ZERO), ZERO, { noWrite: true });

// 10. Highest is always reduced to the largest kept star key.
runCase('higher highest reduced to largest key', '{"highest":40,"stars":{"1":3,"2":2}}', VALID);
runCase('star key above highest dropped', '{"highest":2,"stars":{"1":3,"2":2,"3":3}}', VALID);
runCase('star key 1e9 dropped', '{"highest":2,"stars":{"1":3,"2":2,"1000000000":3}}', VALID);

// 11. Non-integer and non-finite numbers.
runCase('fractional highest', '{"highest":2.5,"stars":{"1":3}}', ZERO);
runCase('fractional star value', '{"highest":2,"stars":{"1":2.5}}', ZERO);
runCase('extra junk keys are dropped', '{"highest":2,"stars":{"1":3,"2":2},"foo":1}', VALID);

// 12. Full valid 500-key record passes unchanged (boundary).
const full = { highest: MAX_LEVEL, stars: {} };
for (let n = 1; n <= MAX_LEVEL; n++) full.stars[String(n)] = (n % 3) + 1;
runCase('full 500-level valid record', expectString(full), full, { noWrite: true });

// 13. Storage that throws on get/set must never break the game.
runCase('storage throws on get', '{"highest":2,"stars":{"1":3}}', ZERO, { storage: { throwGet: true } });
runCase('storage throws on set', '{"highest":999,"stars":{}}', ZERO, { storage: { throwSet: true } });

// 14. Browser default path: getLevelProgress() with no argument uses window.localStorage.
const browserStorage = makeStorage('{"highest":999,"stars":{}}');
const browserApi = makeApi({ localStorage: browserStorage });
let browserOut = null;
let browserThrew = null;
try { browserOut = browserApi.getLevelProgress(); } catch (err) { browserThrew = err; }
check(!browserThrew, 'default getLevelProgress(): never throws' + (browserThrew ? ' (' + browserThrew.message + ')' : ''));
if (!browserThrew) checkClean(browserOut, 'default getLevelProgress()');
check(browserOut !== null && expectString(browserOut) === expectString(ZERO), 'default getLevelProgress(): tampered 999 resets to zero');
check(browserStorage.value() === expectString(ZERO), 'default getLevelProgress(): resets storage to zero');

// 15. Direct validator calls for values JSON cannot carry (NaN, Infinity, wrong types).
for (const [name, raw] of [
  ['NaN highest', { highest: NaN, stars: {} }],
  ['Infinity highest', { highest: Infinity, stars: { '1': 3 } }],
  ['-Infinity highest', { highest: -Infinity, stars: {} }],
  ['NaN star value', { highest: 1, stars: { '1': NaN } }],
  ['Infinity star value', { highest: 1, stars: { '1': Infinity } }],
  ['undefined', undefined],
  ['number', 42],
  ['boolean', true],
  ['string', '{"highest":1,"stars":{"1":3}}'],
  ['null', null]
]) {
  let out = null;
  let threw = null;
  try { out = api.cleanLevelProgress(raw); } catch (err) { threw = err; }
  check(!threw, 'cleanLevelProgress(' + name + '): never throws');
  if (!threw) {
    checkClean(out, 'cleanLevelProgress(' + name + ')');
    check(expectString(out) === expectString(ZERO), 'cleanLevelProgress(' + name + '): resets to zero');
  }
}

/* -------------------------------- report ------------------------------ */

if (problems.length === 0) {
  console.log('\nprogress validation: PASS — ' + checks + ' checks (tampered/NaN/negative/string/null/broken JSON/600 keys reset or clean, valid data unchanged, totalStars <= 3 * level).');
} else {
  console.log('\nprogress validation: FAILED — ' + problems.length + ' problem(s) in ' + checks + ' checks');
  for (const p of problems.slice(0, 30)) console.log('  • ' + p);
  if (problems.length > 30) console.log('  … ' + (problems.length - 30) + ' more');
  process.exitCode = 1;
}
