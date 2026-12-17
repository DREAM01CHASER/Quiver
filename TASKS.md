# TASKS.md — Core Temp

> **QUIVER replaces Core Temp (started 13 Dec 2026).** The full game is built on branch `quiver`:
> `generator.js` + independent `check-generator.js` (400 days × 3 levels pass), and
> `index.html` / `style.css` / `app.js` with the tutorial, tap-to-fly-off, blocked bumps, ice,
> undo/hint/restart, combo, win confetti, result + share, stats, archive, countdown, level
> unlocks and per-board progress. Remaining: real-phone check and Cloudflare Pages.
> Everything below the Phase line describes the old Core Temp game and is out of date.

Rules: one task at a time, in order. After each task: test it, tick the box, commit and push.
Plan to submit on Devpost by Wed 16 Dec (evening IST). The hard cutoff is Thu 17 Dec, 10:15 AM IST — never rely on it.

## Phase 0 — Setup (by the builder, Sat night / Sun morning)
- [ ] Join the hackathon on Devpost (Meltdown Hacks page → "Join hackathon")
- [ ] Create a public GitHub repo named `core-temp` and push the starter files (README.md has the steps)
- [ ] Create a Cloudflare Pages project connected to the repo and confirm a URL like `core-temp.pages.dev` loads (README.md has the steps)

## Phase 1 — Playable core (target: Sun 13 Dec) — use MASTER_PROMPT.md, Prompt 1
- [x] 1.1 generator.js: seeded PRNG, card generation, brute-force solver, `generatePuzzle`, `applyCard`, `puzzleNumber`, `dateKeyFromDate`, exports for browser and Node
- [x] 1.2 `node check-generator.js` passes (400 days, deterministic, all solvable)
- [x] 1.3 index.html + style.css: header, start/target line, thermometer, current temperature, move log, 5 cards, Undo/Reset buttons (dark reactor theme)
- [x] 1.4 app.js: game state, tapping cards, meltdown rule, non-whole division rule, undo, reset, win detection
- [x] 1.5 Result modal with stars, cards vs par, meltdown count, best-path reveal
- [x] 1.6 Check it by hand (automated jsdom play-through; still needs a real phone check — see Handoff notes) on a phone-sized screen (360px) and desktop; no console errors
- [ ] 1.7 Commit and push (blocked: this folder is not a git repo yet and has no remote); confirm the Cloudflare URL shows the game

## Phase 2 — Daily loop (target: Mon 14 Dec) — MASTER_PROMPT.md, Prompt 2
- [x] 2.1 Save results (done early: win writes results/stats/streak, try/catch), stats and streak in localStorage (with try/catch fallback)
- [x] 2.2 Share button (done early: spec section 3 format verified) (clipboard + `navigator.share` if available) with the exact format in SPEC.md section 3
- [x] 2.3 Countdown (done early) to the next puzzle in the result modal
- [x] 2.4 How-to-play modal (done early) (shown on first visit; ❓ button reopens it)
- [x] 2.5 Stats modal (done early)
- [x] 2.6 Archive modal (done early) (play past days; does not affect streak)
- [ ] 2.7 Push, test on the live URL, then **SUBMIT A BASIC VERSION ON DEVPOST** (see DEVPOST_DRAFT.md). You can edit the submission afterwards.

## Phase 3 — Polish (target: Tue 15 Dec) — MASTER_PROMPT.md, Prompt 3
- [x] 3.1 Resume in-progress moves after refresh
- [x] 3.2 Hint button (one hint per puzzle, marked 💡 in the share text)
- [x] 3.3 Keyboard shortcuts (1–5, Backspace/Z, R)
- [x] 3.4 Animations: meltdown flash and shake, win pulse, confetti (respect reduced motion)
- [x] 3.5 Accessibility pass: focus outlines, aria-labels, Esc closes modals
- [x] 3.6 Weekday difficulty (optional)
- [ ] 3.7 One person who has never seen the game plays it; fix whatever confused them
- [ ] 3.8 Take screenshots (start of puzzle, a meltdown, the win screen, the archive)

## Phase 4 — Submit (target: Wed 16 Dec) — MASTER_PROMPT.md, Prompt 4
- [ ] 4.1 Final bug fixes only (no new features)
- [ ] 4.2 Open the live URL in a private window on a phone and play a full puzzle
- [ ] 4.3 Record a 60–90 second demo video (script in DEVPOST_DRAFT.md)
- [ ] 4.4 Finish the Devpost write-up, add the links, screenshots and video
- [ ] 4.5 Press SUBMIT on Devpost and check the project shows as "Submitted" (not draft)

## Phase 5 — Difficulty + polish (Sun 13 Dec)
- [x] 5.1 `generatePuzzle(dateKey, level)` with `'easy'` (default) and `'normal'`; separate seeds per level; level-specific card mix, safe range, start/target ranges and par
- [x] 5.2 Easy: 4 cards (+ + − ×), no ÷, 0–100, start 2–12, target 10–60, par 2 or 3 (~25% par 3), never single-card solvable, 1–4 shortest solutions
- [x] 5.3 Normal friendlier: target ≤ 120
- [x] 5.4 `check-generator.js` tests 400 days on BOTH levels and passes (easy 25% par 3, normal par 3–4, no shared puzzles)
- [x] 5.5 Easy | Normal pill buttons under the header; Easy default; last choice remembered in localStorage
- [x] 5.6 First-visit tutorial (start 5 → target 16, +3 +8 ×2 −1), pulsing card + speech bubbles, "You're ready! 🎉"; never saved, never counted for the streak
- [x] 5.7 Hint: unlimited on Easy, once per puzzle on Normal
- [x] 5.8 ⚠️ badge on Easy cards that would melt down now
- [x] 5.9 Streak shared across levels; stats modal has Easy | Normal tabs
- [x] 5.10 Archive shows both levels per day with a status chip each; share text includes the level
- [x] 5.11 Saved data kept: old results treated as Normal, old stats preserved, progress keys now per level
- [x] 5.12 Visual polish: animated grid/glow/particles background, glowing gauge with colour shift + bubbles + crack, counting numbers, reactor cards with an operation colour each, used-card slot, pulsing target, "Almost there!", meltdown flash/shake/vibrate, win confetti (60) and sliding result modal with popping stars, friendly messages, header glow + icon labels, all respecting prefers-reduced-motion
- [x] 5.13 jsdom play-through: 64/64 checks pass, no console errors (tutorial, both levels, hints, warnings, share, stats tabs, archive chips, legacy saves, storage blocked)
- [ ] 5.14 Play Easy and Normal once each in a REAL browser at 360px width (only CSS-level layout checks were done here)
- [ ] 5.15 Commit and push

## Handoff notes (newest first — each AI tool adds 2–3 lines here at the end of a session)
- 2026-12-17 (branch `fix-local-progress`, from `main` @ ad809d2; NOT merged): progress-cheat fix. `app.js` now validates `quiver:v2:levels` strictly on every read (rebuild-from-scratch, cap `highest` 0..500 and to the largest starred key, integer stars 1..3 with canonical keys, >500 keys or impossible input resets to `{highest:0,stars:{}}`, cleaned value written back, never throws); Levels screens/loadLevel/next-level logic all clamp to `MAX_LEVEL` and `highest+1`. `localTotals()` derives only from the clean record with `stars <= 3*level`. Uploads happen only from `recordLevelWin()` and once after profile creation, capped to confirmed server level+1 / stars+3; `submitProgress()` returns the accepted row (read back via `get_my_rank` since live RPC returns 204), and gaps beyond tolerance (1 level / 3 stars) silently adopt the server totals. Removed `debugLeaderboard()`, all `?debug` handling, progress/player `console.log`s; `auth.js` hands its API once via a deleted non-enumerable `window.__quiverAuth` (no `window.QuiverAuth`).
- Verified: `node --check` on app/auth/config/generator/check-progress + `node check-generator.js` (1200 puzzles, levels 1–300) + new `node check-progress.js` (1879 checks) pass; jsdom `test-progress-flow.js` 52 checks pass; headless Edge at 360px on the live Supabase project verified new player starts Level 1, real mouse play of Levels 1–3 uploads 3× `submit_progress` (all 204) and live `get_my_rank`/Ranks row updates within ~0.3–1.3s per win, tampered `{highest:999,stars:{}}` reload rewrites storage to zero, shows Level 1, Levels lists only level 1, and sends no upload; temp live player deleted. Pre-existing live backend gap: `get_player_count` RPC still returns PGRST202 (Ranks count logs one console error, UI hides gracefully). Stale temp harnesses `test-lb-v2.js`/`run.js`/`test-lb.js`/`edge-fix.js` still assume the old join-upload / debug API and were not updated (dev-only, not in repo).
- 2026-12-16 (branch `leaderboard-v2`, from `main` @ cd82280; NOT merged): leaderboard v2. Required full-screen name gate on load when there is no valid player (session + players row + saved nickname), with live validation, Suggest a name, 13+/Terms checkbox, taken-name handling, technical `Details: stage — message` + Try again + `Play without the leaderboard this time` after 2 failures (skip in `sessionStorage` only) or immediately after deleting a profile. Bottom nav (Play, Levels, Ranks, Stats), rank chip under the header, full-height Ranks sheet (top 100 + pinned You card + own row, `get_player_count`, 20s cache, 30s auto-refresh, empty/error states), `Rank #N ↑M` line in the result modal, and legal/README wording cleanup (`optional`/storage-notice removed). `auth.js` now uses `get_leaderboard(100)`, `get_my_rank`, `get_player_count`, exposes technical error stage/detail, and treats taken-name duplicates as non-errors.
- Verified: `node --check` + `node check-generator.js` pass; jsdom `test-lb-v2.js` (140 checks) and headless Edge `edge-v2.js` (89 checks) pass — name gate cannot be dismissed (Escape/backdrop) at 360x640, suggest + join, reload without gate, offline/blocked-SDK retry + safety exit, Ranks list/medals/highlight/You card/count/refresh/cache, Level 1 win rank line + chip refresh, delete profile -> gate deleted variant, 360x640 + 1280x900 no horizontal/page scroll, >=44px targets, footer links in Stats, legal text. Live blocked: Anonymous Sign-Ins disabled, so live join/submit/delete/`get_my_rank` cannot be tested; live `get_player_count` returned PGRST202 (not in schema cache) and `get_my_rank` returned permission denied without an authenticated session — `N players` hides gracefully until the function is exposed/granted.
- Next: enable Anonymous Sign-Ins + grant EXECUTE on `get_my_rank` to `authenticated` and expose/reload `get_player_count` in Supabase, then private-window hand-test first visit -> Join -> win -> Ranks -> delete on the real backend. Known issues: old temp tests `test.js`/`test2.js` still use pre-gate assumptions (not updated); app.js/style.css exceed the old ~500-line guideline.
- 2026-12-16 (branch `fix-config`, from `leaderboard`; NOT merged): config/diagnostics fix. `auth.js` now trims `SUPABASE_URL`/`SUPABASE_ANON_KEY`, is "configured" only when the URL starts `https://` and ends `.supabase.co` and the key is non-empty, and `console.warn`s exactly which value is missing/malformed (never the key). When configured, real failures log the server message + code via `console.error` (with hints for "Anonymous sign-ins disabled" and "Invalid API key"/"Invalid JWT" → may need legacy anon key) while the UI shows only "Could not reach the leaderboard. Try again." (empty list: "No players yet, be the first!"). SDK re-pinned to `@supabase/supabase-js@2.120.0` (pub. 2026-11-30, supports `sb_publishable_` keys); new `?debug=1` helper prints config ok / sdk loaded / session / `get_leaderboard(3)` and never the key. `index.html` order was already correct (config.js, auth.js, generator.js, app.js); `AGENTS.md`/`README.md` version refs updated.
- LIVE Supabase finding (2026-12-16): with the repo `config.js` (publishable key), `get_leaderboard` loads ("No players yet, be the first!") and `?debug=1` works, but this project has **Anonymous sign-ins disabled** → Join fails cleanly with console `anonymous_provider_disabled` + hint. Enable it in Supabase Dashboard → Authentication → Sign In / Providers, then hand-test join → win a level → player appears → reload → Stats rank → delete.
- Verified: jsdom `test.js`/`test2.js`/`test-lb.js` (212 checks) pass; headless Edge `edge-fix.js` (56 checks) covered empty/malformed config + debug, live leaderboard/debug/join attempt, blocked CDN friendly error + retry, key never printed. Untested live until anonymous sign-ins are enabled: insert on join, `submit_progress`, `get_my_rank`, `delete_my_profile`.
- 2026-12-16 (branch `leaderboard`; NOT merged): optional nickname leaderboard. New `config.js` (Supabase URL + anon key left EMPTY → 🏆 modal says "Leaderboard coming soon", Stats hides the profile section, no external script loads), `auth.js` (all Supabase code: lazy pinned `@supabase/supabase-js@2.45.4` loader with timeout/retry, nickname validation + short English/Hindi-in-English blocklist, anonymous join via `players` insert `{id, nickname}`, plus `submit_progress` / `get_leaderboard` / `get_my_rank` / `delete_my_profile` + signOut wrappers that never throw), and `terms.html` + `privacy.html` (these two did NOT exist anywhere in the repo, so minimal accurate pages were added — review before launch). UI: 🏆 header button → "Top players" modal (top 50, 60 s cache, Refresh, pinned own row via `get_my_rank` when outside top 50, "Join the leaderboard"/"Rejoin" banner), Join modal (live nickname hints, real-name warning, "name cannot be changed later", 13+/Terms checkbox, taken-name + offline errors, double-tap guard), Stats "Leaderboard profile" section with rank + delete confirm, first-visit storage notice bar (`quiver:v2:noticeSeen`), footer Terms · Privacy · Contact. Background sync after every Levels win and on load when `quiver:v2:player` exists (never blocks; failed sync retries at most once a minute; never sends lower progress; cache invalidated after join/sync/delete). `AGENTS.md` updated: pinned supabase-js CDN is the only allowed external script.
- Verified: `node --check` + `node check-generator.js` pass; jsdom `test.js` + `test2.js` ALL PASS; new jsdom `test-lb.js` (mock Supabase) 142 checks pass — guest leaderboard/cache/refresh/empty/error, join + taken name + double-tap, win sync + leaderboard update, reload as same player, outside-top-50 pinned row, stale nickname → Rejoin, offline game play + throttled retry, delete + join again, SDK load failure/retry; headless Edge 360x640 + 1920x1080: no horizontal scroll, notice/footer/controls don't overlap, populated leaderboard/stats/delete modals fit, real pinned SDK loads from jsDelivr only when needed and fails gracefully when `*.supabase.co` is blocked. NOT tested against a real Supabase project (no URL/key yet): paste them into `config.js` and create the table/RPCs/policies from the task spec, then hand-test join → finish a level → leaderboard → delete.
- Next: fill `config.js` with the real URL + anon key (never a service_role key), run the DB objects, hand-test on a phone. Note: with the real SDK, a blocked network makes supabase-js itself log one `TypeError: Failed to fetch` in the console (its own internal logging; the game stays playable).
- 2026-12-16 (branch `graphics`, from `levels`; NOT merged): premium visual pass in `index.html` + `style.css` + drawing/UI parts of `app.js` only. New arrow design for every length (rounded shaft + head, vertical light→dark gradient, highlight edge, vector glow, ice gradient + snowflake + visible cracks), raised bevel tiles with a lit shape outline and shape name under the board, ease-in flight + fading trail + sparkles, blocked bump/red pulse, 60 ms arrow pop-in, 60-piece confetti + board glow + popping SVG result stars + softly pulsing Next button, crisp inline-SVG icons, focus outlines, press animation and reduced-motion support. WebAudio synth sounds (tap/slide, blocked, crack, win) with a header sound toggle saved in the new key `quiver:v2:sound` (default ON, AudioContext created lazily after first tap).
- Verified: `node check-generator.js` passes; jsdom `test.js` + `test2.js` ALL PASS; headless Edge at 360×640 and 1920×1080 (board 640 px) shows no horizontal scroll and zero console errors, 40-arrow level 211 renders/taps smoothly; real-mouse `edge3.js` playthrough passes (Levels 1, 2, 3, 10, 11, 40 + Daily hint) and reduced-motion emulation shows no particles/confetti/flyers/crack-pop.
- Next: hand-test the new graphics/sounds on a real phone, then merge `graphics` (and `levels`) after approval. No game rules, `generator.js` or existing storage keys changed.
- 2026-12-16 (branch `levels`, NOT merged into main): endless Levels mode is now the default, with Daily as an optional tab. `generator.js` adds `generateLevel(n)` + `LEVEL_TIERS` (deterministic per level, 9 shapes incl. new any-size masks, exact arrows/ice per tier, depth floor); `check-generator.js` now also checks levels 1–300. UI: `[ LEVELS ] [ DAILY ]` tabs, 🗺 level map, result sheet with focused “Next level →” + Replay + Share, 5-stat stats modal, Daily-only 📅 archive.
- Storage: Levels → `quiver:v2:levels` (`{ highest, stars }`) + `quiver:v2:level-progress`; Daily reuses the old `quiver:v1:` keys with the Medium board, so old saves/streaks/streak logic still work. Hints: unlimited on Levels 1–10, then 3 per level; Daily = 3.
- Verified: `node check-generator.js` passes (Daily 400 days × 3 + Levels 1–300); jsdom play-throughs pass (levels, daily, archive, reload mid-level, old saves); headless Edge real-click playthrough solves LEVELS 1, 2, 3, 10, 11 (1 ice) and 40 (2 ice) + Daily hint, 360×640 and 1280×860, no overflow, zero console errors.
- Next: merge `levels` into `quiver`/`main` after hand-testing on a real phone; SPEC.md still describes the 3-board day and needs updating if this mode is kept.
- 2026-12-13 (QUIVER stage 2, branch `quiver`): the full game is built on top of the stage-1 generator — tap-to-fly-off with trail and sparkles, blocked bump + red flash + buzz + toast, ice crack then fire, undo (history stack), 3 hints on Medium/Hard, restart confirm, combo bubble, win pulse + 50 emoji confetti + result sheet with stars, share text, stats, archive, countdown, first-visit 3-arrow tutorial (replayable from ❓), per-board progress saved under `quiver:v1:progress:<dateKey>:<level>`, level unlock, and a once-a-minute date-change toast.
- Verified: `node check-generator.js` passes (400 days × 3 levels). A jsdom play-through of the real page passes 68/68 checks (tutorial, blocked tap, ice, undo, restart, refresh mid-board, win/stars/share, unlock, archive, stats, storage blocked). Headless Edge at 360×640 and 1280×860: no horizontal scroll, board 336 px / 520 px, zero console errors.
- Next: hand-test on a real phone, then Cloudflare Pages (still not deployed — `core-temp.pages.dev` does not resolve). `app.js` is now ~1400 lines, well over the ~500 line rule; splitting it (e.g. `ui.js`) needs a decision.
- 2026-12-13 (Superbrain, phase 5): Added Easy/Normal levels, the first-visit tutorial, hint limits, Easy meltdown warnings, per-level stats and archive chips, level in the share text, and the full visual pass (gauge, cards, background, win/meltdown effects). SPEC.md sections 1–7 and 9 are updated to match.
- Verified: `node check-generator.js` passes for both levels over 400 days; a jsdom play-through of the real page passes 64/64 checks with no page errors. Saving old-format results and stats still loads correctly.
- Next: play it by hand in a browser at 360px (5.14), then commit and push (5.15). app.js is 747 lines, over the ~500 rule — the next feature should go in views.js or a new file (ask first).
- 2026-12-13 (Superbrain): Phase 1, Phase 2 and the Phase 3 items marked above are built. Files: generator.js, index.html, style.css, app.js (state, rules, render, win), views.js (modals, share, stats, archive, countdown).
- Verified: `node check-generator.js` passes (400 days, 400 unique puzzles, par 3 and 4 only). A jsdom play-through of the real page passes 30 checks with no console errors: win, share format, meltdown, undo/reset, resume after refresh, stats/streak, archive, storage blocked.
- Next: push to GitHub + Cloudflare (nothing is committed — there is no git repo here), hand-test on a real 360px phone, then 3.7–3.8 and Phase 4.

## Known issues
- `app.js` is ~1670 lines and `style.css` ~815 lines (the "about 500" rule) and `generator.js` ~890: everything is in one state object and one render pass, but splitting them would need a decision on a new file name.
- The 360 px layout is verified in headless Edge (no horizontal scroll, tap targets ≥44 px); it has not been checked on a real phone yet.
- SPEC.md still describes the old 3-board Daily (Easy/Medium/Hard); the `levels` branch replaces it in the UI with Levels + one Daily (old Easy/Hard results are kept in storage but hidden).
- Stage-1 Core Temp storage keys (`coretemp:v1:*`) and `views.js` are unused leftovers.
- `core-temp.pages.dev` does not resolve yet: the Cloudflare Pages project still has to be created and pointed at this repo.

## Ideas (do NOT build unless all phases are done)
- Shareable "challenge a friend" link with a custom puzzle
- Hard mode with a narrower safe range
- Colour-blind palette toggle
