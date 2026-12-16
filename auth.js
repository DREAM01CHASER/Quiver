/* QUIVER — auth.js
 * All Supabase code lives here. The game never depends on the network:
 * every function resolves to a plain result object and never throws.
 * The SDK is loaded only from the one pinned CDN script below (and only
 * when the player opens the leaderboard, taps Join, or a saved player exists).
 * app.js only calls the small API exposed as window.QuiverAuth.
 */
(function (root) {
  'use strict';

  var CONFIG = root.QUIVER_CONFIG || {};
  var SUPABASE_URL = typeof CONFIG.SUPABASE_URL === 'string' ? CONFIG.SUPABASE_URL.trim() : '';
  var SUPABASE_ANON_KEY = typeof CONFIG.SUPABASE_ANON_KEY === 'string' ? CONFIG.SUPABASE_ANON_KEY.trim() : '';
  // Exact pinned 2.x version (public CDN script — the only external script allowed).
  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4';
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

  function enabled() {
    return !!(SUPABASE_URL && SUPABASE_ANON_KEY);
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

  // Injects the pinned supabase-js UMD script once, with timeout + retry on failure.
  function loadSdk() {
    if (root.supabase && typeof root.supabase.createClient === 'function') return Promise.resolve(true);
    if (sdkPromise) return sdkPromise;
    sdkPromise = new Promise(function (resolve) {
      var script = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () { finish(false); }, SDK_TIMEOUT);
      function finish(ok) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!ok && script.parentNode) script.parentNode.removeChild(script);
        var ready = !!(ok && root.supabase && typeof root.supabase.createClient === 'function');
        if (!ready) sdkPromise = null; // allow a later retry
        resolve(ready);
      }
      try {
        script.src = SDK_URL;
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.onload = function () { finish(true); };
        script.onerror = function () { finish(false); };
        document.head.appendChild(script);
      } catch (e) {
        finish(false);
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
        return null;
      }
    });
    return clientPromise;
  }

  // Resolves { ok, user, reason }. ok:false means the SDK itself could not load.
  function getSessionUser() {
    if (!enabled()) return Promise.resolve({ ok: true, user: null, disabled: true });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, user: null, reason: 'sdk' };
      return timed(sb.auth.getSession()).then(function (res) {
        if (!res || res.__timeout || res.__error || res.error) {
          return { ok: true, user: null, reason: 'offline' };
        }
        var session = res.data && res.data.session;
        return { ok: true, user: session && session.user ? session.user : null };
      });
    }).catch(function () {
      return { ok: false, user: null, reason: 'sdk' };
    });
  }

  // Checks whether the current anonymous session already owns a leaderboard row
  // (e.g. the local player key was cleared). Clients may select their own row.
  function hasOwnPlayerRow(sb, userId) {
    return timed(sb.from('players').select('id').eq('id', userId).maybeSingle()).then(function (res) {
      if (!res || res.__timeout || res.__error || res.error) return false;
      return !!res.data;
    });
  }

  // Makes sure there is an anonymous user. If `fresh` is true and the existing
  // session already owns a profile row, start a clean anonymous session instead.
  function ensureSignedIn(sb, fresh) {
    return timed(sb.auth.getSession()).then(function (res) {
      var session = (!res || res.__timeout || res.__error || res.error)
        ? null : (res.data && res.data.session);
      if (!session || !session.user) return null;
      if (!fresh) return session.user;
      return hasOwnPlayerRow(sb, session.user.id).then(function (exists) {
        if (!exists) return session.user;
        return timed(sb.auth.signOut()).then(function () { return null; });
      });
    }).then(function (user) {
      if (user) return user;
      return timed(sb.auth.signInAnonymously()).then(function (res) {
        if (!res || res.__timeout || res.__error || res.error) return null;
        var s = res.data && res.data.session;
        return s && s.user ? s.user : null;
      });
    });
  }

  // Joins the leaderboard: anonymous sign-in (if needed) then insert {id, nickname}.
  // The database fills accepted_terms_at / updated_at and enforces nickname rules.
  function joinNickname(raw, opts) {
    var v = validateNickname(raw);
    if (!v.ok) return Promise.resolve({ ok: false, code: 'invalid', message: v.message });
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', message: 'Leaderboard coming soon' });
    opts = opts || {};
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', message: 'Could not load the leaderboard. Try again.' };
      return ensureSignedIn(sb, !!opts.fresh).then(function (user) {
        if (!user) return { ok: false, code: 'auth', message: 'Could not sign in right now. Try again.' };
        return timed(sb.from('players').insert({ id: user.id, nickname: v.name })).then(function (res) {
          if (res && res.error) {
            if (res.error.code === '23505') {
              return { ok: false, code: 'taken', message: 'That name is taken, try another' };
            }
            return { ok: false, code: 'error', message: 'Could not join right now. Try again.' };
          }
          if (!res || res.__timeout || res.__error) {
            return { ok: false, code: 'error', message: 'Could not join right now. Try again.' };
          }
          return { ok: true, nickname: v.name, user: user };
        });
      });
    }).catch(function () {
      return { ok: false, code: 'error', message: 'Could not join right now. Try again.' };
    });
  }

  // Background progress sync. The RPC only ever moves the player's row up.
  function submitProgress(level, stars) {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled' });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk' };
      return timed(sb.rpc('submit_progress', {
        p_level: Math.max(0, level | 0),
        p_stars: Math.max(0, stars | 0)
      })).then(function (res) {
        if (!res || res.__timeout || res.__error || res.error) return { ok: false, code: 'error' };
        return { ok: true };
      });
    }).catch(function () {
      return { ok: false, code: 'error' };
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
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', rows: [] });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', rows: [] };
      return timed(sb.rpc('get_leaderboard', { p_limit: n })).then(function (res) {
        if (!res || res.__timeout || res.__error || res.error) return { ok: false, code: 'error', rows: [] };
        var data = Array.isArray(res.data) ? res.data : (res.data ? [res.data] : []);
        var rows = data.map(normalizeRow).filter(function (r) { return r && r.nickname; });
        rows.sort(function (a, b) { return (Number(a.rank) || 0) - (Number(b.rank) || 0); });
        return { ok: true, rows: rows.slice(0, n) };
      });
    }).catch(function () {
      return { ok: false, code: 'error', rows: [] };
    });
  }

  // Signed-in player's own rank (used when outside the top 50).
  function fetchMyRank() {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled', row: null });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk', row: null };
      return timed(sb.rpc('get_my_rank')).then(function (res) {
        if (!res || res.__timeout || res.__error || res.error) {
          return { ok: false, code: 'error', row: null };
        }
        var d = res.data;
        var raw = Array.isArray(d) ? d[0] : (d && typeof d === 'object' ? d : null);
        var row = normalizeRow(raw);
        return { ok: true, row: row || null };
      });
    }).catch(function () {
      return { ok: false, code: 'error', row: null };
    });
  }

  // Deletes only the player's own leaderboard row, then signs out.
  function deleteProfile() {
    if (!enabled()) return Promise.resolve({ ok: false, code: 'disabled' });
    return getClient().then(function (sb) {
      if (!sb) return { ok: false, code: 'sdk' };
      return timed(sb.rpc('delete_my_profile')).then(function (res) {
        if (!res || res.__timeout || res.__error || res.error) return { ok: false, code: 'error' };
        return timed(sb.auth.signOut()).then(function () { return { ok: true }; });
      });
    }).catch(function () {
      return { ok: false, code: 'error' };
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
    deleteProfile: deleteProfile
  };
})(window);
