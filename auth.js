/* QUIVER — auth.js
 * All Supabase code lives here. The game never depends on the network:
 * every function resolves to a plain result object and never throws.
 * The SDK is loaded only from the one pinned CDN script below (and only
 * when the player opens the leaderboard, taps Join, or a saved player exists).
 * app.js only calls the small API exposed as window.QuiverAuth.
 *
 * Diagnostics: an unconfigured config.js is console.warn'ed once, naming the
 * missing/malformed value (never the key). Real SDK/auth/RPC failures are
 * console.error'ed with the server message + code so they can be read in the
 * browser console, while the UI shows one friendly message.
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
  var LB_LIMIT = 50;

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

  var client = null;
  var clientPromise = null;
  var sdkPromise = null;
  var configState = null;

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
    if (err && err.__timeout) {
      console.error(TAG + ' ' + action + ' failed: request timed out after ' + CALL_TIMEOUT +
        ' ms (offline, blocked, or Supabase unreachable)');
    } else if (err && err.__error) {
      logFailure(action, err.__error);
    } else {
      logFailure(action, err);
    }
    var out = { ok: false, code: 'error', message: FRIENDLY };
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
          console.error(TAG + ' Failed to load the supabase-js SDK from ' + SDK_URL + ' (' +
            (why || 'script error / blocked') + '). Check your connection, ad-blocker or the CDN; the game still works without the leaderboard.');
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
        return client;
      } catch (e) {
        clientPromise = null;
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
      if (!sb) return { ok: false, user: null, reason: 'sdk' };
      return timed(sb.auth.getSession()).then(function (res) {
        var err = timedError(res);
        if (err) {
          failed('auth.getSession', err);
          return { ok: false, user: null, reason: 'session' };
        }
        var session = res.data && res.data.session;
        return { ok: true, user: session && session.user ? session.user : null };
      });
    }).catch(function (e) {
      logFailure('auth.getSession', e);
      return { ok: false, user: null, reason: 'sdk' };
    });
  }

  // Checks whether the current anonymous session already owns a leaderboard row
  // (e.g. the local player key was cleared). Clients may select their own row.
  function hasOwnPlayerRow(sb, userId) {
    return timed(sb.from('players').select('id').eq('id', userId).maybeSingle()).then(function (res) {
      var err = timedError(res);
      if (err) {
        // Not fatal on its own: the insert below will surface the real error if it matters.
        if (!err.__timeout) logFailure('players select (own row)', err);
        return false;
      }
      return !!res.data;
    });
  }

  // Makes sure there is an anonymous user: { ok, user }. If `fresh` is true and
  // the existing session already owns a profile row, starts a clean session instead.
  function ensureSignedIn(sb, fresh) {
    return timed(sb.auth.getSession()).then(function (res) {
      var err = timedError(res);
      if (err) failed('auth.getSession', err);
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
        if (err) {
          failed('auth.signInAnonymously', err);
          return { ok: false, user: null };
        }
        var s = res.data && res.data.session;
        if (!s || !s.user) {
          failed('auth.signInAnonymously', { message: 'No session returned' });
          return { ok: false, user: null };
        }
        return { ok: true, user: s.user };
      });
    });
  }

  /* --------------------------- leaderboard API -------------------------- */

  // Joins the leaderboard: anonymous sign-in (if needed) then insert {id, nickname}.
  // The database fills accepted_terms_at / updated_at and enforces nickname rules.
  function joinNickname(raw, opts) {
    var v = validateNickname(raw);
    if (!v.ok) return Promise.resolve({ ok: false, code: 'invalid', message: v.message });
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon' });
    opts = opts || {};
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', message: FRIENDLY };
      return ensureSignedIn(sb, !!opts.fresh).then(function (a) {
        if (!a.ok) return { ok: false, code: 'auth', message: FRIENDLY };
        var user = a.user;
        return timed(sb.from('players').insert({ id: user.id, nickname: v.name })).then(function (res) {
          var err = timedError(res);
          if (err) {
            var detail = err.__error ? err.__error : (err.code || err.message ? err : null);
            if (detail && detail.code === '23505') {
              logFailure('players insert', detail);
              if (/pkey|players_id/i.test(String(detail.message || '') + ' ' + String(detail.details || ''))) {
                // This anonymous session already owns a row (rare half-finished join).
                return { ok: false, code: 'error', message: FRIENDLY };
              }
              return { ok: false, code: 'taken', message: 'That name is taken, try another' };
            }
            return failed('players insert', err);
          }
          return { ok: true, nickname: v.name, user: user };
        });
      });
    }).catch(function (e) {
      return failed('join', e);
    });
  }

  // Background progress sync. The RPC only ever moves the player's row up.
  function submitProgress(level, stars) {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled' });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', message: FRIENDLY };
      return timed(sb.rpc('submit_progress', {
        p_level: Math.max(0, level | 0),
        p_stars: Math.max(0, stars | 0)
      })).then(function (res) {
        var err = timedError(res);
        if (err) return failed('submit_progress (RPC)', err);
        return { ok: true };
      });
    }).catch(function (e) {
      return failed('submit_progress (RPC)', e);
    });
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

  // Top players (guests may call this).
  function fetchLeaderboard(limit) {
    var n = limit || LB_LIMIT;
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon', rows: [] });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', message: FRIENDLY, rows: [] };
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

  // Signed-in player's own rank (used when outside the top 50).
  function fetchMyRank() {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon', row: null });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', message: FRIENDLY, row: null };
      return timed(sb.rpc('get_my_rank')).then(function (res) {
        var err = timedError(res);
        if (err) return failed('get_my_rank (RPC)', err, { row: null });
        var d = res.data;
        var raw = Array.isArray(d) ? d[0] : (d && typeof d === 'object' ? d : null);
        var row = normalizeRow(raw);
        return { ok: true, row: row || null };
      });
    }).catch(function (e) {
      return failed('get_my_rank (RPC)', e, { row: null });
    });
  }

  // Deletes only the player's own leaderboard row, then signs out.
  function deleteProfile() {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon' });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', message: FRIENDLY };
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

  /* ------------------------------ debug helper -------------------------- */

  // ?debug=1 helper: prints config / SDK / session status and the result of
  // get_leaderboard(3). Only booleans, yes/no words and public data are printed —
  // the API key is never logged.
  function debugLeaderboard() {
    var p = '[QUIVER debug] ';
    var ok = enabled();
    console.log(p + 'config ok: ' + ok);
    if (!ok) {
      console.log(p + 'sdk loaded: false');
      console.log(p + 'session: no');
      console.log(p + 'get_leaderboard(3): skipped (leaderboard not configured)');
      return Promise.resolve();
    }
    return loadSdk().then(function (sdkOk) {
      console.log(p + 'sdk loaded: ' + !!sdkOk);
      if (!sdkOk) {
        console.log(p + 'session: no');
        console.log(p + 'get_leaderboard(3): skipped (SDK did not load)');
        return;
      }
      return getSessionUser().then(function (s) {
        console.log(p + 'session: ' + (s && s.ok && s.user ? 'yes' : 'no'));
        return fetchLeaderboard(3).then(function (res) {
          if (res && res.ok) {
            console.log(p + 'get_leaderboard(3): ' + JSON.stringify(res.rows));
          } else {
            console.log(p + 'get_leaderboard(3) failed: ' + ((res && res.message) || 'unknown') +
              ' (the real error + code were logged above under ' + TAG + ')');
          }
        });
      });
    }).catch(function (e) {
      logFailure('debug', e);
      console.log(p + 'debug failed: ' + errorDetail(e));
    });
  }

  root.QuiverAuth = {
    enabled: enabled,
    validateNickname: validateNickname,
    getSessionUser: getSessionUser,
    joinNickname: joinNickname,
    submitProgress: submitProgress,
    fetchLeaderboard: fetchLeaderboard,
    fetchMyRank: fetchMyRank,
    deleteProfile: deleteProfile,
    debugLeaderboard: debugLeaderboard
  };
})(window);
