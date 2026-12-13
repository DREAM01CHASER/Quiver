# SPEC.md — QUIVER

*The game replaced Core Temp on 13 Dec 2026. This file describes what is built.*

## 1. Pitch
QUIVER is a free daily arrow puzzle. A new shape hides a grid of arrows; tap the ones with a clear path and they fly off the board. Arrows pointing into other arrows are blocked, so the order you clear them in matters. Everyone gets the same board on the same date, and there are three boards a day.

## 2. Rules (player-facing)
- Tap an arrow with **no arrow in front of it** (in its direction, along the straight line to the edge). It slides off the board.
- Tapping a **blocked** arrow is a mistake: the arrow bumps, it and its blocker flash red, the phone buzzes where supported, and a friendly toast appears. Nothing is lost — there are no lives.
- **Ice arrows** (pale blue with ❄) crack on the first tap and fly on the second. A crack line stays visible in between.
- A board is solved when no arrows remain.
- **Undo** reverses the last cleared arrow or ice crack (it does not remove a counted mistake). **Restart** puts every arrow back.
- **Hint** highlights a currently free arrow for two seconds. Unlimited on Easy, 3 per board on Medium and Hard.
- Stars: 0–1 mistakes ⭐⭐⭐ · 2–3 ⭐⭐ · 4+ ⭐.
- Three boards per day: **Easy** 5×5 (5–8 arrows), **Medium** 7×7 (12–18 arrows, 2–3 ice), **Hard** 9×9 (22–32 arrows, 4–6 ice). Medium unlocks after Easy, Hard after Medium.
- Par = arrows + ice arrows (the number of taps a perfect run needs).
- A first-visit practice board (3×3, three arrows) teaches "tap the free arrow" and "this one is blocked". It is not counted in stats and can be replayed from ❓.
- Archive: every puzzle from #1 to today, newest first. Archive boards never change the streak or the daily results.

## 3. Sharing
Spoiler-free text, copied to the clipboard or handed to `navigator.share` when available:

```
QUIVER #4 · Heart ❤️
Easy ⭐⭐⭐ · Medium ⭐⭐ · Hard —
🟩🟩🟩🟥🟩🟩🟩🟩
<site url>
```

🟩 cleared tap · 🟥 blocked tap · 🧊 first tap on ice · ` 💡` appended when a hint was used. The emoji row covers the board just finished, cut to the last 24 if longer.

## 4. Daily loop and storage
- Date key is the local date, `YYYY-MM-DD`. Puzzle #1 is 2026-12-13; each following day adds one. Earlier dates are rejected.
- A puzzle is generated from `hash(dateKey + level)`, so the same date always gives the same board on every device, with no server.
- Streak: solving **today's Easy** for the first time continues the streak if yesterday was solved, otherwise it starts at 1. Archive days never touch it.
- Keys (all `quiver:v1:`): `results`, `stats`, `seenTutorial`, `lastLevel`, and `progress:<dateKey>:<level>` so a refresh keeps the board you were playing.
- All storage access is wrapped in `try/catch`; if storage is blocked the game is fully playable, it just forgets.
- Once a minute the app checks whether the local date changed and offers to load the new puzzle.

## 5. Technical rules
- Plain HTML, CSS and vanilla JavaScript. No frameworks, no bundler, no build step, no backend, no external assets, no analytics.
- `generator.js` is pure (no DOM) and works both as `window.QuiverGen` and as a Node `module.exports`. It uses a seeded PRNG (`xmur3` + `mulberry32`) and never `Math.random()`.
- Shapes: at least 8 hand-written masks per level, arrows laid along straight lines, ice only on arrows long enough to show it.
- Every generated board is solvable by construction: the arrows are placed in reverse resolution order, so a dependency graph with no cycles guarantees a solution.
- `node check-generator.js` independently verifies 400 days × 3 levels: determinism, arrow counts, every cell inside the shape, no overlaps, ice counts, solvability, depth, and ≥95% unique boards.
- Mobile first: no horizontal scrolling at 360 px, tap targets at least 44 px, animations respect `prefers-reduced-motion`.
