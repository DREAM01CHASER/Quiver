# SPEC.md — Core Temp

## 1. Pitch
Core Temp is a daily number puzzle. Every day the reactor starts at one temperature and you must bring it to an exact target temperature using the day's control cards. Push the temperature outside the safe range and the reactor melts down.

Two levels a day — **Easy** (4 cards, default for new players) and **Normal** (5 cards) — plus a guided practice puzzle on the first visit. Same puzzles for everyone on the same date, a score you can share.

## 2. Rules (player-facing)
- The reactor starts at a **start** temperature and must reach the **target** temperature exactly.
- **Easy** gives **4 cards**: two `+`, one `−`, one `×` (×2 or ×3). There is no `÷` card and the safe range is **0 to 100**.
- **Normal** gives **5 cards**, for example `+8`, `−5`, `×3`, `÷2`, with a safe range of **0 to 200**.
- Each card can be used **once**, in any order. You do not have to use all of them.
- The temperature must stay inside the level's safe range at every step. If a card would take it outside, that is a **meltdown**: the move is rejected, the screen flashes red, the gauge cracks, the phone buzzes (where supported) and the meltdown counter goes up.
- `÷` only works when the result is a whole number. Otherwise the move is rejected with "That does not divide evenly" (this does NOT count as a meltdown).
- Fewer cards used is better. The best possible number of cards is called **par**.
- **Easy** shows a small ⚠️ on any card that would melt down if tapped right now.
- You can undo a move or reset the puzzle as often as you like. There are no lives.

## 3. Scoring and sharing
- Score = number of cards used in the winning run, compared with par.
  - Same as par → ⚡⚡⚡ "Perfect"
  - par + 1 → ⚡⚡ "Great"
  - par + 2 or more → ⚡ "Solved"
- Meltdowns (rejected out-of-range moves) are counted and shown, but they do not change the star rating.
- Hint: highlights the first card of a par solution. Using it is shown with 💡 in the share text. **Unlimited on Easy; once per puzzle on Normal.**
- Share text (copied to the clipboard, or use `navigator.share` if available). It always names the level:

```
Core Temp #12 Easy ⚡⚡⚡
3 cards (par 3) · 💥0
🟩🟩🟩⬛⬛
<site url>
```
  Line 1 is `Core Temp #<n> <Easy|Normal> <stars>`.
  Emoji row has `cards + max(0, par - cards) + 2` slots (so 5 for a 3-card Easy win, 6 for a 3-card Normal win with par 4): 🟩 for each card used up to par, 🟨 for each extra card used, ⬛ for unused cards.
  Add ` · 💡` after the meltdown count if a hint was used.

## 4. Puzzle generator (generator.js)
Must be deterministic: the same date key and level always give the exact same puzzle. Each level has its own puzzle every day.

**Constants:** `MIN_TEMP = 0`, `MAX_TEMP = 200`, `EPOCH = "2026-12-10"` (puzzle #1).

**Date key:** the player's LOCAL date as `"YYYY-MM-DD"`. Puzzle number = days since EPOCH + 1, and is the same for both levels. (Compute using Date.UTC on the parsed parts so time zones and daylight saving cannot shift the number.)

**Random numbers:** hash the string `"coretemp-" + level + "-" + dateKey` into a 32-bit seed (xmur3), then use the mulberry32 PRNG. Use only this seeded PRNG, never Math.random(), inside the generator.

**Card:** `{ op: '+' | '-' | '×' | '÷', n: integer, label: string }`. Labels: `+8`, `−5` (use the real minus sign in labels but `'-'` in `op`), `×3`, `÷2`.

**Applying a card** to value `v` gives the new value, or "unsafe" if:
- `÷` and `v % n !== 0`, or
- the result is outside the level's safe range.

**Level rules:**

| | Easy | Normal |
|---|---|---|
| Cards | 4: two `+`, one `−`, one `×` (2 or 3). No `÷` | 5, with at least one `+`, `−`, `×`, `÷`; fifth is any op |
| Safe range | 0–100 | 0–200 |
| Start | 2–12 | 5–30 |
| Target | 10–60 | 10–120 |
| Par | 2 (about 3 days in 4) or 3 (about 1 day in 4) | 3–5 |
| Shortest solutions | 1–4 | 1–8 |

A par of 2 or more also guarantees the puzzle can never be solved with a single card. Card value ranges: `+` 3–20, `−` 2–15, `×` 2–3 on Easy, `×`/`÷` 2–4 elsewhere (4 is rare).

**Generation loop (retry until a puzzle is accepted, max 500 tries):**
1. `start` from the level's range.
2. Build the level's cards with unique labels.
3. Pick a path length L (Easy 2–3, Normal 3–4), apply L different cards in random order from `start`. If any step is unsafe, retry.
4. `target` = the result. Reject if outside the level's target range or equal to `start`.
5. Solve by brute force over every ordered subset of the cards, only through safe steps. `par` = the shortest sequence that reaches `target`; `solutionCount` = number of distinct shortest sequences.
6. Reject unless `par` and `solutionCount` fall in the level's range.
7. Easy only: about 1 day in 4 must have par 3. The seed decides which days (`rng() < 0.32`), so the mix is 25% par 3 across 400 days rather than depending on card luck.
8. If 500 tries fail, accept a relaxed candidate with `par >= 2` (this does not happen in practice; log a warning).

**Normal is tuned to be friendly:** targets never exceed 120, and `÷` cards are picked so they are usually whole-number divisors.

**API (exported to `window` in the browser and `module.exports` in Node):**
```js
generatePuzzle(dateKey, level) -> {
  number,          // puzzle number, 1-based (same for both levels)
  dateKey,         // "YYYY-MM-DD"
  level,           // "easy" | "normal"
  start, target,   // integers
  cards,           // array of 4 (easy) or 5 (normal) {op, n, label}
  par,             // integer
  solution,        // array of card indexes for ONE par solution
  solutionCount,
  min, max         // safe range: 0-100 (easy), 0-200 (normal)
}
applyCard(value, card, min, max) -> new value, or null if unsafe
puzzleNumber(dateKey) -> integer
dateKeyFromDate(dateObject) -> "YYYY-MM-DD" (local date)
solve({ start, target, cards, min, max }) -> { par, solution, solutionCount }
```
`level` defaults to `'easy'` when omitted.

**check-generator.js** checks **400 days on BOTH levels**: determinism, card mix and labels, safe range, start/target ranges, the stored solution really works, par is the true minimum, never solvable with one card, solution counts, uniqueness (95%+), no date where the two levels share a puzzle, default level is easy, and Easy's par-3 share is roughly 25%.

## 5. Screens and UI
Single page, no routing. Everything fits on one phone screen without scrolling during play.

**Header:** title "CORE TEMP" with a subtle animated glow and the puzzle number (`#12`), and three icon buttons, each with a small text label underneath: ❓ Help, 📊 Stats, 📅 Archive.

**Level pills:** two pill buttons, **Easy | Normal**, under the header. Easy is selected the first time anyone opens the game; the last choice is remembered. The selected pill is highlighted and marked `aria-pressed`. Switching level loads that level's puzzle for the same day (and that level's in-progress moves).

**First-visit tutorial:** before the first real puzzle, a guided practice puzzle runs: start 5, target 16, cards `+3`, `+8`, `×2`, `−1`. The card to tap pulses and a speech bubble says "Tap +3 first", then "Now tap ×2!". On finishing, the bubble says "You're ready! 🎉" and a short modal offers "Play today's puzzle" or "Try Normal instead". The practice puzzle is never saved as a result, never touches stats or the streak, and the how-to-play card is shown on top of it. It is marked done in storage so it appears once.

**Play area (top to bottom):**
1. **Start → Target** line, e.g. `START 14   TARGET 96`. The target number pulses softly.
2. **Thermometer gauge** from the level's min to max (0–100 Easy, 0–200 Normal): a glowing fill that animates smoothly to the new value and shifts cyan → green → amber → red, a small rising bubble off the current reading, a pulsing marker for the target, and a crack overlay on a meltdown.
3. **Current temperature**: big monospaced number that counts up or down smoothly (~300 ms) instead of jumping. "🔥 Almost there!" appears when the value is within 10% of the target.
4. **Move log**: e.g. `14 → +8 → 22 → ×3 → 66`.
5. **Card buttons** (4 on Easy, 5 on Normal) in a row, wrapping on narrow screens. Each looks like a glowing reactor button with one colour per operation: `+` green, `−` amber, `×` cyan, `÷` purple. A pop animation on use, and a used card leaves an empty outlined slot behind. On Easy a small ⚠️ marks any card that would melt down if tapped now.
6. **Buttons:** Undo, Reset, Hint.
7. A one-line **status text**: "Cards used: 2". Par is NOT shown during play (do not give away par).

**Feedback:**
- Meltdown (out of range): red screen flash, shake for ~450 ms, gauge crack, `navigator.vibrate(200)` where supported, meltdown counter +1, and a warm toast such as "Careful, that's too hot!".
- Non-whole division: small shake and toast "That does not divide evenly".
- Good move: a short friendly toast ("Nice move!"), or "So close!" when within 10% of the target.
- Stuck (no card can make a safe move and the target is not reached): toast "No safe moves — undo or reset".
- Win: green burst, 60 falling emoji confetti pieces, then the **result modal slides up** with the ⚡ stars popping in one by one.

**Result modal:** stars (⚡), the rating and the level (`Perfect · Easy`), "N cards (par P)", meltdowns, streak, Share button (shows "Copied!" after click), "Best path" reveal (one par solution, e.g. `14 → ×3 → 42 → +9 → 51 …`), countdown to the next puzzle (`HH:MM:SS` to local midnight), and a "Play the archive" button.

**How-to-play modal:** shown on the first visit. Three short steps plus a tiny worked example. Re-openable with ❓.

**Stats modal:** small **Easy | Normal tabs**; for the chosen level: played, solved %, current streak, best streak, and a small bar chart of results (Perfect / Great / Solved). The streak and best streak are shared across levels; played/solved/bars are per level.

**Archive modal:** list of every puzzle from #1 to today (newest first). Each row shows the number, the date and **two small level chips** (E and N), each showing ⚡ stars if that level was solved or `·` if not. Tapping a row plays that day at the current level; tapping a chip plays that day at that chip's level. Archive games do NOT change the streak but are saved in results.

## 6. Daily loop and storage (localStorage, all wrapped in try/catch)
- `coretemp:v1:results` → `{ "YYYY-MM-DD:easy": { solved, level, cards, par, meltdowns, hint, resets }, "YYYY-MM-DD:normal": { … } }`
- `coretemp:v1:stats` → `{ played, solved, streak, best, lastSolved, dist: { perfect, great, solved, byLevel: { easy: { played, solved, streak, best, dist }, normal: { … } } } }`. `played`/`solved`/`dist` are totals across levels; `streak`/`best`/`lastSolved` are shared.
- `coretemp:v1:progress:<dateKey>:<level>` → the in-progress move history for that level, so a page refresh keeps the player's moves
- `coretemp:v1:seenHelp` → `"1"` after the how-to-play modal was shown
- `coretemp:v1:level` → `"easy"` or `"normal"`: the last level the player chose (missing → easy)
- `coretemp:v1:tutorialDone` → `"1"` after the practice puzzle was finished
- **Backwards compatibility (do not break saved data):** keys created before levels existed are still read. A result stored under a plain `YYYY-MM-DD` key has no `level` field and is treated as a **Normal** solve. Old stats with no `dist.byLevel` still load (totals preserved; per-level numbers start at 0). Legacy `coretemp:v1:progress:<dateKey>` is simply ignored, since progress is now per level.
- **Streak:** when TODAY's puzzle is solved for the first time (on either level), if `lastSolved` is yesterday's date key then `streak += 1`, otherwise `streak = 1`. Solving the second level on the same day updates the per-level numbers but leaves the streak alone. Update `best`. Archive puzzles never change the streak.
- If localStorage is unavailable, the game must still work (nothing is saved).
- When the date changes while the page is open (checked once a minute), show a toast "New puzzle available!" and a button to load it.

## 7. Visual design
Reactor control-panel look. Dark theme only.

- Colours (CSS variables on `:root`): background `#0b0f14`, panel `#121a24`, text `#e6edf3`, muted `#8b98a5`, safe/green `#3ddc84`, warn/amber `#ffb020`, danger/red `#ff4d4f`, target/cyan `#35c9ff`. Operation colours: `+` green, `−` amber, `×` cyan, `÷` purple `#b07cff`.
- **Background:** a dark grid, a very slow moving radial glow and a few floating particles, all CSS only.
- System font stack for text. `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` for numbers.
- Rounded corners (14px), subtle borders, soft glow on the current temperature, the target and the header title.
- Cards look like glowing reactor control buttons with a strong pressed state; a used card becomes an empty outlined slot.
- Favicon: inline SVG data URI using the ⚡ emoji.
- `<meta name="viewport">`, `<meta name="theme-color" content="#0b0f14">`, and basic Open Graph tags (title and description only; no image needed).
- Animations are CSS only, use `transform` and `opacity` so they stay smooth on a phone, and are turned off under `prefers-reduced-motion` (the number also stops counting and jumps straight to the value).

## 8. Accessibility
- Buttons are real `<button>` elements with visible focus outlines.
- Modals trap focus, close with Esc and a close button.
- Colour is never the only signal (text and icons too).
- Toasts use `role="status"`.

## 9. Scope
**MUST (the game is not submitted without these):**
generator + solver · **two daily levels (Easy default, Normal)** · **first-visit tutorial** · play and win · meltdown rule · undo/reset · share text with level · streak and stats · localStorage saving (backwards compatible) · how-to-play modal · archive with per-level status · countdown to next puzzle · works on a 360px phone

**SHOULD (only if the MUST list is finished and tested):**
Hint button (unlimited Easy, once per Normal) · keyboard shortcuts · resume progress after refresh, per level · Easy meltdown warnings · per-level stats tabs · "New puzzle available" toast · weekday difficulty (Normal: Mon/Tue path length 3, Wed–Fri 3–4, Sat/Sun 4) · smooth number counting, gauge animation and reactor styling

**WON'T (do not build):**
backend, accounts, leaderboards, ads, sound, multiple game modes, multiplayer, user-made puzzles
