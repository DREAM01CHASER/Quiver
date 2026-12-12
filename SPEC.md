# SPEC.md — Core Temp

## 1. Pitch
Core Temp is a daily number puzzle. Every day the reactor starts at one temperature and you must bring it to an exact target temperature using the day's 5 control cards. Push the temperature outside the safe range and the reactor melts down.

One puzzle a day, 2–3 minutes to play, same puzzle for everyone on the same date, a score you can share.

## 2. Rules (player-facing)
- The reactor starts at a **start** temperature and must reach the **target** temperature exactly.
- You get **5 control cards**, for example `+8`, `−5`, `×3`, `÷2`.
- Each card can be used **once**, in any order. You do not have to use all of them.
- The temperature must stay between **0 and 200** at every step. If a card would take it outside that range, that is a **meltdown**: the move is rejected, the screen flashes red, and the meltdown counter goes up.
- `÷` only works when the result is a whole number. Otherwise the move is rejected with the message "Not a whole number" (this does NOT count as a meltdown).
- Fewer cards used is better. The best possible number of cards is called **par**.
- You can undo a move or reset the puzzle as often as you like. There are no lives.

## 3. Scoring and sharing
- Score = number of cards used in the winning run, compared with par.
  - Same as par → ⚡⚡⚡ "Perfect"
  - par + 1 → ⚡⚡ "Great"
  - par + 2 or more → ⚡ "Solved"
- Meltdowns (rejected out-of-range moves) are counted and shown, but they do not change the star rating.
- Hint (optional, see section 9): highlights the first card of a par solution. Using it is shown with 💡 in the share text.
- Share text (copied to the clipboard, or use `navigator.share` if available):

```
Core Temp #12 ⚡⚡⚡
3 cards (par 3) · 💥0
🟩🟩🟩⬛⬛
<site url>
```
  Emoji row has 5 slots: 🟩 for each card used up to par, 🟨 for each extra card used, ⬛ for unused cards.
  Add ` · 💡` after the meltdown count if a hint was used.

## 4. Puzzle generator (generator.js)
Must be deterministic: the same date key always gives the exact same puzzle.

**Constants:** `MIN_TEMP = 0`, `MAX_TEMP = 200`, `EPOCH = "2026-12-10"` (puzzle #1).

**Date key:** the player's LOCAL date as `"YYYY-MM-DD"`. Puzzle number = days since EPOCH + 1. (Compute using Date.UTC on the parsed parts so time zones and daylight saving cannot shift the number.)

**Random numbers:** hash the string `"coretemp-" + dateKey` into a 32-bit seed (xmur3 or similar), then use the mulberry32 PRNG. Use only this seeded PRNG, never Math.random(), inside the generator.

**Card:** `{ op: '+' | '-' | '×' | '÷', n: integer, label: string }`. Labels: `+8`, `−5` (use the real minus sign in labels but `'-'` in `op`), `×3`, `÷2`.

**Applying a card** to value `v` gives the new value, or "unsafe" if:
- `÷` and `v % n !== 0`, or
- the result is below MIN_TEMP or above MAX_TEMP.

**Generation loop (retry until a puzzle is accepted, max 500 tries):**
1. `start` = integer from 5 to 30.
2. Build 5 cards with unique labels: include at least one `+`, one `−`, one `×` and one `÷`; the fifth card is any op. Value ranges: `+` 3–20, `−` 2–15, `×` 2–4 (4 is rare), `÷` 2–4.
3. Pick a path length L = 3 or 4. Choose L different cards in random order and apply them from `start`. If any step is unsafe, retry.
4. `target` = the result. Reject if `target < 10`, `target > 150`, or `target === start`.
5. Solve by brute force: try every ordered subset of the 5 cards (325 sequences), only through safe steps. `par` = the shortest sequence that reaches `target`. `solutionCount` = number of distinct shortest sequences.
6. Accept only if `par >= 3` and `1 <= solutionCount <= 8`.
7. If 500 tries fail, accept the best candidate with `par >= 2` (this should never happen; log a warning).

**API (exported to `window` in the browser and `module.exports` in Node):**
```js
generatePuzzle(dateKey) -> {
  number,          // puzzle number, 1-based
  dateKey,         // "YYYY-MM-DD"
  start, target,   // integers
  cards,           // array of 5 {op, n, label}
  par,             // integer
  solution,        // array of card indexes for ONE par solution
  solutionCount,
  min: 0, max: 200
}
applyCard(value, card, min, max) -> new value, or null if unsafe
puzzleNumber(dateKey) -> integer
dateKeyFromDate(dateObject) -> "YYYY-MM-DD" (local date)
```

## 5. Screens and UI
Single page, no routing. Everything fits on one phone screen without scrolling during play.

**Header:** title "CORE TEMP" with the puzzle number (`#12`), and three icon buttons: ❓ How to play, 📊 Stats, 📅 Archive.

**Play area (top to bottom):**
1. **Start → Target** line, e.g. `START 14   TARGET 96`.
2. **Thermometer bar** from 0 to 200: a safe-range gradient, a marker for the current temperature, a marker for the target. Colour shifts toward amber/red near 0 and 200.
3. **Current temperature**: big monospaced number with a soft glow.
4. **Move log**: e.g. `14 → +8 → 22 → ×3 → 66`.
5. **5 card buttons** in a row (wrap to 2 rows on narrow screens). Each shows its label large. Used cards are dimmed and disabled.
6. **Buttons:** Undo, Reset, Hint (Hint is a "should-have").
7. A one-line **status text**: cards used so far and par is NOT shown during play (do not give away par). Show "Cards used: 2".

**Feedback:**
- Meltdown (out of range): red flash on the screen, shake for 400 ms, toast "MELTDOWN! Out of range", meltdown counter +1.
- Non-whole division: small shake and toast "Not a whole number".
- Stuck (no card can make a safe move and the target is not reached): toast "No safe moves — undo or reset".
- Win: green pulse, a simple emoji confetti burst, then the **result modal**.

**Result modal:** stars (⚡), "N cards (par P)", meltdowns, streak, Share button (shows "Copied!" after click), "Best path" reveal (one par solution, e.g. `14 → ×3 → 42 → +9 → 51 …`), countdown to the next puzzle (`HH:MM:SS` to local midnight), and a "Play the archive" button.

**How-to-play modal:** shows automatically on the first visit. Three short steps plus a tiny worked example. Re-openable with ❓.

**Stats modal:** played, solved %, current streak, best streak, and a small bar chart of results (Perfect / Great / Solved).

**Archive modal:** list of every puzzle from #1 to today (newest first). Each row: number, date, status (not played / solved with ⚡ rating). Tapping a row plays that puzzle. Archive games do NOT change the streak but are saved in results.

## 6. Daily loop and storage (localStorage, all wrapped in try/catch)
- `coretemp:v1:results` → `{ "YYYY-MM-DD": { solved, cards, par, meltdowns, hint, resets } }`
- `coretemp:v1:stats` → `{ played, solved, streak, best, lastSolved, dist: { perfect, great, solved } }`
- `coretemp:v1:progress:<dateKey>` → the in-progress move history, so a page refresh keeps the player's moves
- `coretemp:v1:seenHelp` → `"1"` after the how-to-play modal was shown
- **Streak:** when TODAY's puzzle is solved for the first time, if `lastSolved` is yesterday's date key then `streak += 1`, otherwise `streak = 1`. Update `best`. Archive puzzles never change the streak.
- If localStorage is unavailable, the game must still work (nothing is saved).
- When the date changes while the page is open (checked once a minute), show a toast "New puzzle available!" and a button to load it.

## 7. Visual design
Reactor control-panel look. Dark theme only.

- Colours (CSS variables on `:root`): background `#0b0f14`, panel `#121a24`, text `#e6edf3`, muted `#8b98a5`, safe/green `#3ddc84`, warn/amber `#ffb020`, danger/red `#ff4d4f`, target/cyan `#35c9ff`.
- System font stack for text. `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` for numbers.
- Rounded corners (14px), subtle borders, soft glow on the current temperature and the target.
- Cards look like physical control buttons with a pressed state.
- Favicon: inline SVG data URI using the ⚡ emoji.
- `<meta name="viewport">`, `<meta name="theme-color" content="#0b0f14">`, and basic Open Graph tags (title and description only; no image needed).
- Animations are CSS only and are turned off under `prefers-reduced-motion`.

## 8. Accessibility
- Buttons are real `<button>` elements with visible focus outlines.
- Modals trap focus, close with Esc and a close button.
- Colour is never the only signal (text and icons too).
- Toasts use `role="status"`.

## 9. Scope
**MUST (the game is not submitted without these):**
generator + solver · play and win · meltdown rule · undo/reset · share text · streak and stats · localStorage saving · how-to-play modal · archive · countdown to next puzzle · works on a 360px phone

**SHOULD (only if the MUST list is finished and tested):**
Hint button · keyboard shortcuts · resume progress after refresh · weekday difficulty (Mon/Tue path length 3, Wed–Fri 3–4, Sat/Sun 4) · "New puzzle available" toast

**WON'T (do not build):**
backend, accounts, leaderboards, ads, sound, multiple game modes, multiplayer, user-made puzzles
