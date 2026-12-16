# QUIVER 🏹

A free arrow puzzle. Every board hides arrows inside a shape — tap the free ones so they fly off the board, and free the blocked ones in the right order. Play endless **Levels**, or take on one new **Daily** board every day. Built for the Meltdown Hacks hackathon. No accounts, no ads, no backend.

**Play:** <add your Cloudflare Pages link here>

## How to play
- Tap an arrow that has a clear path to the edge. It slides off the board the way it points.
- If another arrow is in the way it bumps, flashes red and counts as a mistake. Free the arrow in front of it first.
- **Ice arrows** (pale blue, ❄) crack on the first tap and fly on the second.
- You get **stars** for the mistakes you make: 0–1 mistakes = ⭐⭐⭐, 2–3 = ⭐⭐, 4+ = ⭐. There is no game over.
- **Levels** (default): endless boards, the same for everyone. Level 1 starts as a 5×5 board with 3 arrows; every few levels the grid, arrow count, ice arrows and required chain depth grow — up to 9×9 with 40 arrows. Solve a level to unlock the next one. 🗺 opens the level map (tap any unlocked number to play or replay it).
- **Daily**: one board a day (7×7, Medium shape). Replay it as often as you like — only the first solve of today counts for your 🔥 streak. 📅 next to the tabs opens the Daily archive (one row per day, playable any time without touching your streak).
- Hints: unlimited on Levels 1–10, then 3 per level. The Daily gives 3. Using one adds 💡 to your share text.
- Undo (↩ / `U`), Hint (💡 / `H`) and Restart (⟲ / `R`) are always available.
- A first-visit practice board teaches the two rules in about ten seconds, then drops you on Level 1. It can be replayed from ❓.
- 📊 shows levels completed, highest level, total stars, daily streak and best streak.

### Share text

Levels (no spoilers):

```
QUIVER · Level 12 ⭐⭐⭐
🟩🟩🟩🟥🟩🟩
<site url>
```

Daily:

```
QUIVER #4 · Heart ❤️
Daily ⭐⭐⭐
🟩🟩🟩🟩🟩🟩🟩🟩 💡
<site url>
```

🟩 = arrow cleared, 🟥 = blocked tap, 🧊 = first tap on an ice arrow.

## Run it locally
No build step, no dependencies. Either open `index.html` in a browser, or:

```
npx serve .
```

Check that the generators are sound (Daily: 400 days; Levels 1–300: deterministic, solvable, on-table counts, smooth difficulty curve):

```
node check-generator.js
```

## Files
| File | What it is |
|---|---|
| index.html | The page (header, tabs, board, modals) |
| style.css | Dark navy theme, layout and animations |
| generator.js | Seeded puzzle generators (pure code, works in the browser and in Node): `generatePuzzle(dateKey, level)` for Daily and `generateLevel(n)` for Levels, plus the difficulty table `LEVEL_TIERS` |
| app.js | Game state, rendering, input, storage, tutorial, sharing, leaderboard UI + background sync |
| config.js | Public settings: `SUPABASE_URL` + `SUPABASE_ANON_KEY` (fill with your Supabase project URL and publishable/anon key; when unconfigured the game stays playable without the leaderboard) |
| auth.js | All Supabase code: lazy pinned `@supabase/supabase-js@2.120.0` loader, nickname validation + blocklist, anonymous join, progress sync, leaderboard reads and profile delete |
| terms.html, privacy.html | Short Terms of Use and Privacy Policy pages linked from the game footer and Join form |
| check-generator.js | Tests: Daily 400 days × 3 levels + Levels 1–300, determinism, solvability, counts, depth |
| AGENTS.md, SPEC.md, TASKS.md | Instructions and notes for the AI coding tools |
| views.js | Legacy from the previous game — unused, kept only for history |

## Notes
- **Levels** progress lives in `localStorage` under `quiver:v2:levels` (`{ highest, stars: { "1": 3, ... } }`), and the in-progress level board under `quiver:v2:level-progress` (so a refresh resumes mid-level).
- **Daily** keeps the original `quiver:v1:` keys (`results`, `stats`, `progress:<date>:medium`, `seenTutorial`), so saves from the three-board version still load: old Daily streaks, best streak and Medium results carry over.
- **Leaderboard**: on the first visit you choose a public nickname before playing. `quiver:v2:player` stores only `{ nickname }`. The leaderboard ranks players by total stars, then highest level. Paste your Supabase project URL and **publishable** (or anon) key into `config.js` (never a `service_role` secret key). Joining uses Supabase anonymous auth and asks you to confirm you are 13+. View the Ranks screen from the bottom bar, and delete your profile any time from Stats. If the leaderboard cannot be reached, after two failed tries you can choose "Play without the leaderboard this time" (saved for that visit only, in `sessionStorage`).
- Every storage call is wrapped in `try/catch`, so the game still works with storage blocked.
- Keyboard: `U` undo, `H` hint, `R` restart, `Esc` closes dialogs.
- Animations respect `prefers-reduced-motion`.
- No external images, fonts, analytics or ads. Emoji and inline SVG only. The one allowed external script is the pinned Supabase JS library, loaded by `auth.js` only when the leaderboard needs it.

## Credits
Built by <your name> for Meltdown Hacks. Code written with help from AI coding tools. Hosted on Cloudflare Pages.
