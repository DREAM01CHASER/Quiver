/* QUIVER — auth.js
 * All Supabase code lives here. The game never depends on the network:
 * every function resolves to a plain result object and never throws.
 * The SDK is loaded only from the one pinned CDN script below (and only
 * when a saved player is checked, the player opens the leaderboard, or
 * taps Join & play). auth.js hands its small API to app.js once through a
 * hidden, non-enumerable property that app.js reads and deletes on startup,
 * so no callable leaderboard API is published on window.
 *
 * Diagnostics: an unconfigured config.js is console.warn'ed once, naming the
 * missing/malformed value (never the key). Real SDK/auth/RPC failures are
 * console.error'ed with the server message + code so they can be read in the
 * browser console, while the UI shows one friendly message plus a short
 * "Details: <stage> — <message>" line hidden behind a small Details toggle.
 * The API key is never printed.
 */
(function (root) {
  'use strict';

  var CONFIG = root.QUIVER_CONFIG || {};
  var SUPABASE_URL = typeof CONFIG.SUPABASE_URL === 'string' ? CONFIG.SUPABASE_URL.trim() : '';
  var SUPABASE_ANON_KEY = typeof CONFIG.SUPABASE_ANON_KEY === 'string' ? CONFIG.SUPABASE_ANON_KEY.trim() : '';
  // Pinned recent 2.x UMD build (published 30 Nov 2026 — more than two weeks old).
  // 2.120.0 recognizes the new sb_publishable_ / sb_secret_ API key formats.
  // Public CDN script — the only external script this game ever loads.
  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0';
  var TAG = '[QUIVER leaderboard]';
  var FRIENDLY = 'Could not reach the leaderboard. Try again.';
  var SDK_TIMEOUT = 12000;
  var CALL_TIMEOUT = 12000;
  var USER_CHECK_TIMEOUT = 6000;   // getUser() asks the server; never hang on it
  var LB_LIMIT = 100;
  var PLAYER_KEY = 'quiver:v2:player';

  // Short blocklist: English plus common Hindi-in-English abuse terms.
  // Checked against the lowercased nickname with spaces and underscores removed.
  var BLOCKLIST = [
    'fuck', 'motherfuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt',
    'dick', 'pussy', 'whore', 'slut', 'nigger', 'nigga', 'faggot', 'retard',
    'nazi', 'pedo', 'porn', 'penis', 'vagina', 'boobs', 'tits', 'idiot', 'stupid',
    'madarchod', 'maderchod', 'bhenchod', 'behenchod', 'bhosdi', 'bhosdike',
    'bhosada', 'chutiya', 'chutiye', 'chodu', 'gandu', 'gaandu', 'harami',
    'haramkhor', 'kutta', 'kutiya', 'lund', 'lauda', 'randi', 'jhatu', 'kamina',
    'kamine', 'bsdk', 'bkl', 'lodu', 'suar', 'tatti', 'gadha', 'bewakoof', 'namard'
  ];

  // Name generator word lists: adjective + animal + number, always <= 16 chars.
  var ADJECTIVES = [
    'Swift', 'Neon', 'Solar', 'Lunar', 'Bold', 'Calm', 'Sharp', 'Bright',
    'Frost', 'Ember', 'Pixel', 'Turbo', 'Mellow', 'Nimble', 'Lucky', 'Cosmic',
    'Cobalt', 'Jade', 'Amber', 'Vivid', 'Quiet', 'Rapid', 'Zesty', 'Brave'
  ];
  var ANIMALS = [
    'Fox', 'Owl', 'Wolf', 'Bear', 'Hawk', 'Lynx', 'Otter', 'Panda', 'Tiger',
    'Eagle', 'Crab', 'Moth', 'Falcon', 'Koala', 'Seal', 'Raven', 'Gecko',
    'Bison', 'Finch', 'Sloth', 'Orca', 'Yak'
  ];

  var client = null;
  var clientPromise = null;
  var sdkPromise = null;
  var configState = null;
  var sdkDetail = '';
  var healing = false;             // one session reset at a time
  var healPromise = null;

  // "Configured" = an https:// URL ending in .supabase.co AND a non-empty key.
  // Warns once, naming exactly which value is missing or malformed (never the key).
  function checkConfig() {
    if (configState) return configState;
    var problems = [];
    if (!SUPABASE_URL) {
      problems.push('SUPABASE_URL is missing');
    } else if (SUPABASE_URL.indexOf('https://') !== 0 || !/\.supabase\.co$/.test(SUPABASE_URL)) {
      problems.push('SUPABASE_URL is malformed (it must start with https:// and end with .supabase.co)');
    }
    if (!SUPABASE_ANON_KEY) problems.push('SUPABASE_ANON_KEY is missing');
    configState = { ok: problems.length === 0, problems: problems };
    if (!configState.ok) {
      console.warn(TAG + ' Leaderboard coming soon — ' + problems.join('; ') +
        '. Paste the public project URL and key into config.js to turn it on.');
    }
    return configState;
  }

  function enabled() {
    return checkConfig().ok;
  }

  // Returns { ok, name (trimmed), message }. Rules mirror the database:
  // 3–16 chars, letters/digits/underscore/single spaces, blocklist rejected.
  function validateNickname(raw) {
    var name = raw == null ? '' : String(raw).trim();
    if (name.length < 3 || name.length > 16) {
      return { ok: false, name: name, message: 'Use 3–16 characters.' };
    }
    if (!/^[A-Za-z0-9_ ]+$/.test(name)) {
      return { ok: false, name: name, message: 'Only letters, digits, underscore and spaces.' };
    }
    if (/ {2,}/.test(name)) {
      return { ok: false, name: name, message: 'Use single spaces only.' };
    }
    var compact = name.toLowerCase().replace(/[\s_]+/g, '');
    for (var i = 0; i < BLOCKLIST.length; i++) {
      if (compact.indexOf(BLOCKLIST[i]) !== -1) {
        return { ok: false, name: name, message: 'Please choose a different name.' };
      }
    }
    return { ok: true, name: name, message: '' };
  }

  // Random valid name such as SwiftFox42 or NeonOwl7 (always <= 16 chars).
  function suggestNickname() {
    for (var i = 0; i < 30; i++) {
      var a = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
      var b = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
      var n = Math.floor(Math.random() * 99) + 1;
      var name = a + b + n;
      if (name.length <= 16 && validateNickname(name).ok) return name;
    }
    return 'NeonOwl7';
  }

  /* ------------------------- error logging helpers ---------------------- */

  // Pulls { message, code, status } out of any error shape (PostgREST, Auth, fetch, string).
  function errInfo(err) {
    if (!err) return { message: 'Unknown error', code: '', status: '' };
    if (typeof err === 'string') return { message: err, code: '', status: '' };
    return {
      message: String(err.message || err.msg || err.error_description || err.details || err),
      code: err.code || err.error_code || '',
      status: err.status || ''
    };
  }

  function errorDetail(err) {
    var info = errInfo(err);
    var bits = [];
    if (info.code) bits.push('code ' + info.code);
    if (info.status) bits.push('status ' + info.status);
    return info.message + (bits.length ? ' (' + bits.join(', ') + ')' : '');
  }

  // Logs the real failure (message + code) and adds a hint for the two
  // configuration mistakes that are easy to make. Never prints the key.
  function logFailure(action, err) {
    var info = errInfo(err);
    var hay = (info.message + ' ' + info.code).toLowerCase();
    var hint = '';
    if (/invalid api key|invalid jwt|invalid apikey|no api key/.test(hay)) {
      hint += ' — Supabase rejected the API key ("Invalid API key" / "Invalid JWT"). If you pasted the new sb_publishable_ key, this project may need the legacy anon key instead.';
    }
    if (/anonymous_provider_disabled|anonymous sign-?ins? (are )?disabled/.test(hay)) {
      hint += ' — Anonymous sign-ins look disabled. Turn on Anonymous Sign-Ins in Supabase: Authentication → Sign In / Providers.';
    }
    console.error(TAG + ' ' + action + ' failed: ' + errorDetail(err) + hint);
  }

  // Turns any failed timed() result into a logged, friendly result object.
  // `err` may be {__timeout:true}, {__error: raw}, or a raw error object.
  function failed(action, err, extra) {
    var detail;
    if (err && err.__timeout) {
      detail = 'Request timed out after ' + CALL_TIMEOUT + ' ms';
      console.error(TAG + ' ' + action + ' failed: ' + detail +
        ' (offline, blocked, or Supabase unreachable)');
    } else {
      var raw = err && err.__error ? err.__error : err;
      logFailure(action, raw);
      detail = errorDetail(raw);
    }
    var out = {
      ok: false, code: 'error', message: FRIENDLY,
      stage: action, detail: detail, technical: true
    };
    if (extra) for (var k in extra) out[k] = extra[k];
    return out;
  }

  // Returns the real error payload when a timed() result is a failure, else null.
  function timedError(res) {
    if (!res) return { message: 'No response' };
    if (res.__timeout) return { __timeout: true };
    if (res.__error) return res;
    if (res.error) return res.error;
    return null;
  }

  // Wraps a promise with a timeout so offline/blocked requests never hang the UI.
  function timed(promise, ms) {
    return new Promise(function (resolve) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        resolve({ __timeout: true });
      }, ms || CALL_TIMEOUT);
      Promise.resolve(promise).then(function (value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      }, function (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ __error: err || true });
      });
    });
  }

  // SDK/connection failure result shape with stage + detail for the name gate.
  function sdkResult(extra) {
    var out = {
      ok: false, code: 'sdk', message: FRIENDLY, technical: true,
      stage: 'Loading the leaderboard script',
      detail: sdkDetail || ('Failed to load ' + SDK_URL)
    };
    if (extra) for (var k in extra) out[k] = extra[k];
    return out;
  }

  // True when a getUser() failure is only the network/timeout: keep the session.
  function rawError(err) {
    if (!err) return {};
    if (err.__error && typeof err.__error === 'object') return err.__error;
    return err;
  }

  function errorText(err) {
    var raw = rawError(err);
    return String((raw && (raw.message || raw.details || raw.hint || raw.error_description)) || raw || '');
  }

  function isNetworkFailure(err) {
    if (!err) return false;
    if (err.__timeout || (err.__error && err.__error.__timeout)) return true;
    var raw = rawError(err);
    var name = String((raw && raw.name) || '');
    var msg = errorText(raw);
    if (/Fetch|Network|Timeout|Retryable/i.test(name)) return true;
    if (/failed to fetch|fetch failed|network|load failed|timed? ?out|timeout|offline|econn|enotfound|eai_again|socket/i.test(msg)) return true;
    var status = Number((raw && (raw.status || raw.statusCode)) || 0);
    if (status >= 500 || status === 429) return true;
    return false;
  }

  function isPlayerLinkError(err) {
    if (!err || err.__timeout) return false;
    var raw = rawError(err);
    if (!raw || raw.__timeout) return false;
    var code = String(raw.code || '');
    var msg = errorText(raw) + ' ' + String(raw.details || '') + ' ' + String(raw.hint || '');
    return code === '23503' || /players_id_fkey/i.test(msg);
  }

  // Errors that mean the stored auth identity no longer owns a player row.
  function isStaleRpcError(err) {
    if (!err || err.__timeout) return false;
    var raw = rawError(err);
    if (!raw || raw.__timeout) return false;
    if (isPlayerLinkError(err)) return true;
    var code = String(raw.code || '');
    var status = Number(raw.status || raw.statusCode || 0);
    var msg = errorText(raw) + ' ' + String(raw.details || '') + ' ' + String(raw.hint || '');
    if (status === 401 || code === '401' || code === 'PGRST301' || code === 'PGRST302') return true;
    if (/\bjwt\b|invalid token|token (is )?(expired|invalid)|user.*not.*exist/i.test(msg)) return true;
    if (/missing player|no player|player not found|player.*does not exist|no player row|no row|not signed in/i.test(msg)) return true;
    return false;
  }

  function clearSavedPlayerLocal() {
    try {
      if (root.localStorage) root.localStorage.removeItem(PLAYER_KEY);
    } catch (e) { /* storage blocked: ignore */ }
  }

  // Local-only sign-out that never throws synchronously and never rejects.
  function localSignOut(sb) {
    try {
      return timed(sb.auth.signOut({ scope: 'local' }));
    } catch (e) {
      return Promise.resolve({ __error: e });
    }
  }

  // Forgets the stale identity locally, clears the saved player key and starts a
  // fresh anonymous session. Does not loop; the caller retries or reopens the gate.
  function resetSessionForHeal(sb) {
    function next() {
      clearSavedPlayerLocal();
      var signIn;
      try { signIn = sb.auth.signInAnonymously(); } catch (e) { return Promise.resolve({ ok: false, err: e }); }
      return timed(signIn).then(function (res) {
        var err = timedError(res);
        if (err) return { ok: false, err: err };
        var s = res.data && res.data.session;
        if (!s || !s.user) return { ok: false, err: { message: 'No session returned' } };
        return { ok: true, user: s.user };
      });
    }
    return localSignOut(sb).then(next, next).catch(function (e) {
      return { ok: false, err: e };
    });
  }

  // Single in-memory flag: two failing calls cannot reset the same time;
  // a second caller joins the reset already in progress.
  function healStaleSession(sb) {
    if (healing) return healPromise || Promise.resolve({ ok: false, busy: true });
    healing = true;
    var work;
    try { work = resetSessionForHeal(sb); } catch (e) { work = Promise.resolve({ ok: false, err: e }); }
    healPromise = work.then(function (r) {
      healing = false;
      healPromise = null;
      return r;
    }, function (e) {
      healing = false;
      healPromise = null;
      return { ok: false, err: e };
    });
    return healPromise;
  }

  // Heals once, then returns a marked failure so app.js can reopen the join gate.
  function staleResult(sb, stage, err, extra) {
    var detail = errorDetail(rawError(err) || { message: 'Unknown error' });
    return healStaleSession(sb).then(function (h) {
      var out = {
        ok: false, code: 'stale', stale: true, message: FRIENDLY, technical: true,
        stage: stage, detail: detail
      };
      if (h && h.ok) out.healed = true;
      if (extra) for (var k in extra) out[k] = extra[k];
      return out;
    });
  }

  // Auth init: runs once after createClient(). Validates a stored session with
  // getUser() (server round-trip, 6s timeout), signs out locally when the user
  // is gone, and signs in anonymously when there is no session. A network-only
  // failure keeps the existing session.
  function initAuth(sb) {
    return timed(sb.auth.getSession()).then(function (res) {
      var err = timedError(res);
      if (err) failed('auth.getSession', err);
      var session = err ? null : (res.data && res.data.session);
      if (!session) return null;
      return timed(sb.auth.getUser(), USER_CHECK_TIMEOUT).then(function (uRes) {
        var uErr = timedError(uRes);
        if (uErr) {
          if (isNetworkFailure(uErr)) return session;
          return localSignOut(sb).then(function () { return null; }, function () { return null; });
        }
        var data = uRes && uRes.data;
        if (data && data.user) return session;
        return localSignOut(sb).then(function () { return null; }, function () { return null; });
      });
    }).then(function (session) {
      if (session) return { ok: true, user: session.user };
      return timed(sb.auth.signInAnonymously()).then(function (res) {
        var err = timedError(res);
        if (err) return { ok: false, err: err };
        var s = res.data && res.data.session;
        return s && s.user ? { ok: true, user: s.user } : { ok: false };
      });
    }).catch(function (e) {
      return { ok: false, err: e };
    });
  }

  /* ------------------------------ SDK loader ---------------------------- */

  // Injects the pinned supabase-js UMD script once, with timeout + retry on failure.
  function loadSdk() {
    if (root.supabase && typeof root.supabase.createClient === 'function') return Promise.resolve(true);
    if (sdkPromise) return sdkPromise;
    sdkPromise = new Promise(function (resolve) {
      var script = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () { finish(false, 'timed out after ' + SDK_TIMEOUT + ' ms'); }, SDK_TIMEOUT);
      function finish(ok, why) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!ok && script.parentNode) script.parentNode.removeChild(script);
        var ready = !!(ok && root.supabase && typeof root.supabase.createClient === 'function');
        if (!ready) {
          sdkPromise = null; // allow a later retry
          sdkDetail = 'Failed to load ' + SDK_URL + ' (' + (why || 'script error / blocked') + ')';
          console.error(TAG + ' Failed to load the supabase-js SDK from ' + SDK_URL + ' (' +
            (why || 'script error / blocked') + '). Check your connection, ad-blocker or the CDN; the game still works without the leaderboard.');
        } else {
          sdkDetail = '';
        }
        resolve(ready);
      }
      try {
        script.src = SDK_URL;
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.onload = function () { finish(true); };
        script.onerror = function () { finish(false, 'script error / blocked'); };
        document.head.appendChild(script);
      } catch (e) {
        finish(false, 'exception: ' + errInfo(e).message);
      }
    });
    return sdkPromise;
  }

  // Lazily creates the client with persisted sessions so the browser stays the same player.
  function getClient() {
    if (!enabled()) return Promise.resolve(null);
    if (client) return Promise.resolve(client);
    if (clientPromise) return clientPromise;
    clientPromise = loadSdk().then(function (ok) {
      if (!ok) { clientPromise = null; return null; }
      try {
        client = root.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          auth: { persistSession: true, autoRefreshToken: true }
        });
        return Promise.resolve().then(function () {
          return initAuth(client);
        }).then(function () { return client; }, function () { return client; });
      } catch (e) {
        clientPromise = null;
        sdkDetail = errorDetail(e);
        logFailure('createClient', e);
        return null;
      }
    });
    return clientPromise;
  }

  /* ------------------------------ auth state ---------------------------- */

  // Resolves { ok, user, reason }. ok:false means the SDK/session layer failed.
  function getSessionUser() {
    if (!enabled()) return Promise.resolve({ ok: true, user: null, disabled: true });
    return getClient().then(function (sb) {
      if (!sb) return sdkResult({ user: null, reason: 'sdk' });
      return timed(sb.auth.getSession()).then(function (res) {
        var err = timedError(res);
        if (err) {
          return failed('auth.getSession', err, { code: 'auth', user: null, reason: 'session' });
        }
        var session = res.data && res.data.session;
        return { ok: true, user: session && session.user ? session.user : null };
      });
    }).catch(function (e) {
      logFailure('auth.getSession', e);
      return {
        ok: false, user: null, reason: 'sdk', code: 'sdk', message: FRIENDLY,
        technical: true, stage: 'auth.getSession', detail: errorDetail(e)
      };
    });
  }

  // Fetches the current session user's own players row: { ok, row } or { ok:false, err }.
  function fetchOwnRow(sb, userId) {
    return timed(sb.from('players').select('id, nickname').eq('id', userId).maybeSingle()).then(function (res) {
      var err = timedError(res);
      if (err) return { ok: false, err: err };
      return { ok: true, row: res.data || null };
    });
  }

  // Full player validity check used by the name gate: session + own players row.
  // Resolves { ok, configured, user, hasRow, row } or a failed technical result.
  function checkPlayer() {
    if (!enabled()) return Promise.resolve({ ok: true, configured: false, user: null, hasRow: false });
    return getClient().then(function (sb) {
      if (!sb) return sdkResult({ configured: true, user: null, hasRow: false });
      return timed(sb.auth.getSession()).then(function (res) {
        var err = timedError(res);
        if (err) {
          return failed('auth.getSession', err, {
            code: 'auth', configured: true, user: null, hasRow: false
          });
        }
        var session = res.data && res.data.session;
        if (!session || !session.user) {
          return { ok: true, configured: true, user: null, hasRow: false };
        }
        var user = session.user;
        return fetchOwnRow(sb, user.id).then(function (r) {
          if (!r.ok) {
            var raw = r.err && r.err.__error ? r.err.__error : r.err;
            return failed('players select (own row)', raw, {
              configured: true, user: user, hasRow: false
            });
          }
          return { ok: true, configured: true, user: user, hasRow: !!r.row, row: r.row || null };
        });
      });
    }).catch(function (e) {
      logFailure('checkPlayer', e);
      return {
        ok: false, code: 'error', message: FRIENDLY, technical: true,
        stage: 'checkPlayer', detail: errorDetail(e),
        configured: true, user: null, hasRow: false
      };
    });
  }

  // Checks whether the current anonymous session already owns a leaderboard row
  // (e.g. the local player key was cleared). Clients may select their own row.
  function hasOwnPlayerRow(sb, userId) {
    return fetchOwnRow(sb, userId).then(function (r) {
      if (!r.ok) {
        // Not fatal on its own: the insert below will surface the real error if it matters.
        if (!(r.err && r.err.__timeout)) {
          logFailure('players select (own row)', r.err && r.err.__error ? r.err.__error : r.err);
        }
        return false;
      }
      return !!r.row;
    });
  }

  // Makes sure there is an anonymous user: { ok, user }. If `fresh` is true and
  // the existing session already owns a profile row, starts a clean session instead.
  function ensureSignedIn(sb, fresh) {
    return timed(sb.auth.getSession()).then(function (res) {
      var err = timedError(res);
      if (err) failed('auth.getSession', err); // log, then fall through to sign-in
      var session = err ? null : (res.data && res.data.session);
      if (!session || !session.user) return null;
      if (!fresh) return session.user;
      return hasOwnPlayerRow(sb, session.user.id).then(function (exists) {
        if (!exists) return session.user;
        return timed(sb.auth.signOut()).then(function () { return null; });
      });
    }).then(function (user) {
      if (user) return { ok: true, user: user };
      return timed(sb.auth.signInAnonymously()).then(function (res) {
        var err = timedError(res);
        if (err) return failed('auth.signInAnonymously', err, { code: 'auth', user: null });
        var s = res.data && res.data.session;
        if (!s || !s.user) {
          return failed('auth.signInAnonymously', { message: 'No session returned' }, { code: 'auth', user: null });
        }
        return { ok: true, user: s.user };
      });
    }).catch(function (e) {
      return failed('auth.signInAnonymously', e, { code: 'auth', user: null });
    });
  }

  /* --------------------------- leaderboard API -------------------------- */

  // Joins the leaderboard: anonymous sign-in (if needed) then insert {id, nickname}.
  // The database fills accepted_terms_at / updated_at and enforces nickname rules.
  function joinNickname(raw, opts) {
    var v = validateNickname(raw);
    if (!v.ok) return Promise.resolve({ ok: false, code: 'invalid', message: v.message });
    if (!enabled()) {
      return Promise.resolve({
        ok: false, code: 'disabled', message: FRIENDLY, technical: true,
        stage: 'Config', detail: 'Leaderboard coming soon — add your Supabase URL and key to config.js'
      });
    }
    opts = opts || {};
    return getClient().then(function (sb) {
      if (!sb) return sdkResult();
      return ensureSignedIn(sb, !!opts.fresh).then(function (a) {
        if (!a || !a.ok) {
          return (a && a.ok === false) ? a : failed('auth', { message: 'Sign-in failed' }, { code: 'auth' });
        }

        function tryInsert(user) {
          return timed(sb.from('players').insert({ id: user.id, nickname: v.name })).then(function (res) {
            return { user: user, err: timedError(res) };
          });
        }

        function insertFailure(outcome, isRetry) {
          var err = outcome.err;
          var rawErr = rawError(err);
          if (!isRetry && !err.__timeout && rawErr && rawErr.code === '23505') {
            if (/pkey|players_id/i.test(String(rawErr.message || '') + ' ' + String(rawErr.details || ''))) {
              // This anonymous session already owns a row (rare half-finished join).
              logFailure('players insert', rawErr);
              return {
                ok: false, code: 'error', message: FRIENDLY, technical: true,
                stage: 'players insert', detail: errorDetail(rawErr)
              };
            }
            // Taken nickname is an expected user outcome, not a console error.
            return { ok: false, code: 'taken', message: 'That name is taken, try another' };
          }
          return failed(isRetry ? 'players insert (retry)' : 'players insert', err);
        }

        return tryInsert(a.user).then(function (first) {
          if (!first.err) return { ok: true, nickname: v.name, user: first.user };
          if (!isPlayerLinkError(first.err)) return insertFailure(first, false);
          // Stale auth user (deleted): heal once, then retry the insert once.
          return healStaleSession(sb).then(function (h) {
            if (!h || !h.ok || !h.user) {
              return failed('players insert (heal)', (h && h.err) || first.err);
            }
            return tryInsert(h.user).then(function (second) {
              if (!second.err) return { ok: true, nickname: v.name, user: h.user };
              return failed('players insert (retry)', second.err);
            });
          });
        });
      });
    }).catch(function (e) {
      return failed('join', e);
    });
  }

  // Background progress sync. The RPC only ever moves the player's row up and
  // returns no body (204), so read back the row the server accepted via
  // get_my_rank and return it as { ok, row }. Never throws.
  function submitProgress(level, stars) {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon' });
    return getClient().then(function (sb) {
      if (!sb) return sdkResult();
      return timed(sb.rpc('submit_progress', {
        p_level: Math.max(0, level | 0),
        p_stars: Math.max(0, stars | 0)
      })).then(function (res) {
        var err = timedError(res);
        if (err) {
          if (isStaleRpcError(err)) return staleResult(sb, 'submit_progress (RPC)', err, { row: null });
          return failed('submit_progress (RPC)', err);
        }
        var row = progressRow(res.data);
        if (row) return { ok: true, row: row };
        return fetchMyRank().then(function (rank) {
          if (!rank || !rank.ok) return rank || failed('get_my_rank (RPC)', { message: 'No response' });
          return { ok: true, row: rank.row };
        });
      });
    }).catch(function (e) {
      return failed('submit_progress (RPC)', e);
    });
  }

  // Pulls { highest_level, total_stars } out of an RPC payload when present.
  function progressRow(raw) {
    var row = Array.isArray(raw) ? raw[0] : raw;
    if (!row || typeof row !== 'object') return null;
    var rawLevel = row.highest_level != null ? row.highest_level : row.level;
    var rawStars = row.total_stars != null ? row.total_stars : row.stars;
    if (rawLevel == null && rawStars == null) return null;
    return {
      highest_level: Math.max(0, Math.floor(Number(rawLevel) || 0)),
      total_stars: Math.max(0, Math.floor(Number(rawStars) || 0))
    };
  }

  function normalizeRow(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var rank = Number(raw.rank);
    return {
      rank: isFinite(rank) ? rank : raw.rank,
      nickname: raw.nickname == null ? '' : String(raw.nickname),
      highest_level: Number(raw.highest_level) || 0,
      total_stars: Number(raw.total_stars) || 0
    };
  }

  // Leaderboard (guests may call this). New database order: stars, level, updated_at.
  function fetchLeaderboard(limit) {
    var n = limit || LB_LIMIT;
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon', rows: [] });
    return getClient().then(function (sb) {
      if (!sb) return sdkResult({ rows: [] });
      return timed(sb.rpc('get_leaderboard', { p_limit: n })).then(function (res) {
        var err = timedError(res);
        if (err) return failed('get_leaderboard (RPC)', err, { rows: [] });
        var data = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
        var rows = data.map(normalizeRow).filter(function (r) { return r && r.nickname; });
        rows.sort(function (a, b) { return (Number(a.rank) || 0) - (Number(b.rank) || 0); });
        return { ok: true, rows: rows.slice(0, n) };
      });
    }).catch(function (e) {
      return failed('get_leaderboard (RPC)', e, { rows: [] });
    });
  }

  // Signed-in player's own rank (used for the rank chip, You card and outside top 100).
  function fetchMyRank() {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon', row: null });
    return getClient().then(function (sb) {
      if (!sb) return sdkResult({ row: null });
      return timed(sb.rpc('get_my_rank')).then(function (res) {
        var err = timedError(res);
        if (err) {
          if (isStaleRpcError(err)) return staleResult(sb, 'get_my_rank (RPC)', err, { row: null });
          return failed('get_my_rank (RPC)', err, { row: null });
        }
        var d = res.data;
        var raw = Array.isArray(d) ? d[0] : (d && typeof d === 'object' ? d : null);
        var row = normalizeRow(raw);
        // No row for the signed-in user means the player row is gone (deleted
        // or never created): heal the stale session so the join popup returns.
        if (!row) return staleResult(sb, 'get_my_rank (RPC)', { message: 'No player row returned' }, { row: null });
        return { ok: true, row: row };
      });
    }).catch(function (e) {
      return failed('get_my_rank (RPC)', e, { row: null });
    });
  }

  // Total number of players from get_player_count().
  function getPlayerCount() {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon', count: 0 });
    return getClient().then(function (sb) {
      if (!sb) return sdkResult({ count: 0 });
      return timed(sb.rpc('get_player_count')).then(function (res) {
        var err = timedError(res);
        if (err) return failed('get_player_count (RPC)', err, { count: 0 });
        var d = res.data;
        if (Array.isArray(d)) d = d[0];
        if (d && typeof d === 'object') {
          d = d.get_player_count != null ? d.get_player_count : (d.count != null ? d.count : d.n);
        }
        var count = Number(d);
        return { ok: true, count: isFinite(count) ? Math.max(0, Math.floor(count)) : 0 };
      });
    }).catch(function (e) {
      return failed('get_player_count (RPC)', e, { count: 0 });
    });
  }

  // Deletes only the player's own leaderboard row, then signs out.
  function deleteProfile() {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon' });
    return getClient().then(function (sb) {
      if (!sb) return sdkResult();
      return timed(sb.rpc('delete_my_profile')).then(function (res) {
        var err = timedError(res);
        if (err) return failed('delete_my_profile (RPC)', err);
        return timed(sb.auth.signOut()).then(function (out) {
          var signErr = timedError(out);
          if (signErr) {
            // The row is already gone; only the local sign-out failed.
            failed('auth.signOut', signErr);
          }
          return { ok: true };
        });
      });
    }).catch(function (e) {
      return failed('delete_my_profile (RPC)', e);
    });
  }

  // Hand the API to app.js once, without publishing a global leaderboard API.
  var api = {
    enabled: enabled,
    validateNickname: validateNickname,
    suggestNickname: suggestNickname,
    getSessionUser: getSessionUser,
    checkPlayer: checkPlayer,
    getPlayerCount: getPlayerCount,
    joinNickname: joinNickname,
    submitProgress: submitProgress,
    fetchLeaderboard: fetchLeaderboard,
    fetchMyRank: fetchMyRank,
    deleteProfile: deleteProfile
  };
  try {
    Object.defineProperty(root, '__quiverAuth', {
      value: api, configurable: true, enumerable: false, writable: false
    });
  } catch (e) {
    root.__quiverAuth = api;
  }
})(window);
