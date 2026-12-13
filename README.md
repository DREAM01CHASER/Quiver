# QUIVER 🏹

A free daily arrow puzzle. Every day a new shape hides a grid of arrows — tap the free ones so they fly off the board, and free the blocked ones in the right order. Built for the Meltdown Hacks hackathon. No accounts, no ads, no backend.

**Play:** <add your Cloudflare Pages link here>

## How to play
- Tap an arrow that has a clear path to the edge. It slides off the board the way it points.
- If another arrow is in the way it bumps, flashes red and counts as a mistake. Free the arrow in front of it first.
- **Ice arrows** (pale blue, ❄) crack on the first tap and fly on the second.
- You get **stars** for the mistakes you make: 0–1 mistakes = ⭐⭐⭐, 2–3 = ⭐⭐, 4+ = ⭐.
- Three boards a day: **Easy** (5×5), **Medium** (7×7) and **Hard** (9×9). Solve Easy to unlock Medium, and Medium to unlock Hard.
- Hints: unlimited on Easy, 3 on Medium and Hard. Using one adds 💡 to your share text.
- Undo (↩ / `U`), Hint (💡 / `H`) and Restart (⟲ / `R`) are always available.
- A first-visit practice board teaches the two rules in about ten seconds. It can be replayed from ❓.
- The same date always gives the same puzzle for everyone. Finish **today's Easy** to keep your streak.

### Share text

```
QUIVER #4 · Heart ❤️
Easy ⭐⭐⭐ · Medium ⭐⭐ · Hard —
🟩🟩🟩🟥🟩🟩🟩🟩 💡
<site url>
```

🟩 = arrow cleared, 🟥 = blocked tap, 🧊 = first tap on an ice arrow. No spoilers.

## Run it locally
No build step, no dependencies. Either open `index.html` in a browser, or:

```
npx serve .
```

Check that the puzzle generator is sound (400 days × 3 levels, deterministic and solvable):

```
node check-generator.js
```

## Files
| File | What it is |
|---|---|
| index.html | The page (header, board, modals) |
| style.css | Dark navy theme, layout and animations |
| generator.js | Seeded daily puzzle generator (pure code, works in the browser and in Node) |
| app.js | Game state, rendering, input, storage, tutorial, sharing |
| check-generator.js | Test: 400 days × 3 levels deterministic, in range, non-overlapping, solvable |
| AGENTS.md, SPEC.md, TASKS.md | Instructions and notes for the AI coding tools |
| views.js | Legacy from the previous game — unused, kept only for history |

## Notes
- Progress and stats live in `localStorage` under the `quiver:v1:` prefix (always wrapped in `try/catch`, so the game still works with storage blocked).
- Keyboard: number-free play — `U` undo, `H` hint, `R` restart, `Esc` closes dialogs.
- Animations respect `prefers-reduced-motion`.
- No external images, fonts, CDNs, analytics or API calls. Emoji and inline SVG only.

## Credits
Built by <your name> for Meltdown Hacks. Code written with help from AI coding tools. Hosted on Cloudflare Pages.
