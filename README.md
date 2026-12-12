# Core Temp ⚡

A daily number puzzle with a reactor theme. Reach the target temperature using the day's 5 control cards, without a meltdown. Built for the Meltdown Hacks hackathon.

**Play:** <add your Cloudflare Pages link here>

## How to play
- Start at the start temperature and reach the target exactly.
- Use each of the 5 cards (`+`, `−`, `×`, `÷`) at most once, in any order.
- Keep the temperature between 0 and 200, or the reactor melts down.
- Fewer cards is better. Match par for a perfect ⚡⚡⚡.
- A new puzzle appears every day, the same for everyone on the same date.

## Run it locally
No build step. Either open `index.html` in a browser, or run:

```
npx serve .
```

Check that the puzzle generator is sound:

```
node check-generator.js
```

## Files
| File | What it is |
|---|---|
| index.html | The page |
| style.css | Reactor control-panel theme |
| generator.js | Seeded daily puzzle generator and solver (pure code, works in browser and Node) |
| app.js | Game logic, UI, saving |
| views.js | Modals, sharing, stats, archive, countdown |
| check-generator.js | Test that 400 days of puzzles are deterministic and solvable |
| AGENTS.md, SPEC.md, TASKS.md, MASTER_PROMPT.md | Instructions for the AI coding tools |
| DEVPOST_DRAFT.md | Text for the Devpost submission |

## Start here (Saturday night / Sunday morning)

1. **Devpost:** open the Meltdown Hacks page and press "Join hackathon".
2. **GitHub:** create a new public repository called `core-temp`. Upload all the files from this kit (drag and drop in the browser works, or use git). Make sure `AGENTS.md`, `SPEC.md`, `TASKS.md` and `check-generator.js` are in the repo root.
3. **Cloudflare:** in the Cloudflare dashboard go to Workers & Pages → Create → Pages → Connect to Git, and pick the `core-temp` repo. Use these settings:
   - Framework preset: None
   - Build command: leave empty
   - Build output directory: `/` (if it will not accept that, use `.`)
   Then press Save and Deploy. You get a link like `core-temp.pages.dev`. Every push to GitHub redeploys it automatically.
   If the dashboard looks different from this, tell me exactly what you see and I will adjust the steps.
4. **Coding tool:** open the repo in Open Code (or Antigravity), paste **Prompt 1** from `MASTER_PROMPT.md`, and let it build Phase 1.

Use one coding tool at a time. Commit and push before you switch.

## Credits
Built by <your name> for Meltdown Hacks. Code written with help from AI coding tools (Open Code, Antigravity, Freebuff). Hosted on Cloudflare Pages. No third-party assets or libraries.
