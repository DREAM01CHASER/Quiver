# AGENTS.md — Core Temp (Meltdown Hacks entry)

Read this file first, every session. Then read SPEC.md and TASKS.md.

## Project
Core Temp is a free browser daily puzzle game (number logic, reactor theme) built for the Meltdown Hacks hackathon on Devpost.

Judges score: Gameplay & daily loop, Originality, Execution (works reliably), Design & usability, Presentation.

Builder: a teenage solo developer with only a few days. Finishing a working game beats a perfect game.
Plan to submit on Wed 16 Dec 2026. Hard cutoff is Thu 17 Dec 2026, 10:15 AM IST.

## Hard rules
1. Plain HTML + CSS + vanilla JavaScript only. No frameworks, no bundler, no build step. The game must run by opening index.html or by running `npx serve .`.
2. No backend, no database, no accounts, no external API calls, no analytics — with ONE optional exception: the nickname leaderboard (Supabase anonymous auth only), isolated in `auth.js` + `config.js`. The game must stay 100% playable when Supabase is unconfigured, offline or down. Save data in localStorage, always wrapped in try/catch. Never put a `service_role`/secret key in the repo (the anon key is public).
3. No external images, fonts or CDN links. Use the system font stack, emoji, CSS and inline SVG only. The ONLY allowed external script is the pinned `@supabase/supabase-js@2.120.0` UMD build from `cdn.jsdelivr.net`, loaded lazily by `auth.js` (only when config is filled and the leaderboard is opened, Join is tapped, or a saved player exists).
4. Files: index.html, style.css, generator.js, app.js, config.js, auth.js, terms.html, privacy.html (optional: storage.js). Keep each file under about 500 lines. Do not create new folders unless asked.
5. generator.js must be pure (no DOM access) and must work both in the browser and in Node (see SPEC.md section 4).
6. Mobile first: works at 360px width, no horizontal scroll, tap targets at least 48px.
7. Do not change the game rules or scoring in SPEC.md without asking me.
8. Do not add features that are not in SPEC.md. Put new ideas in the "Ideas" list at the bottom of TASKS.md instead.

## Workflow (three different AI tools work on this repo)
- At the start of a session: `git pull`, then read AGENTS.md, SPEC.md and TASKS.md (including the Handoff notes).
- Work on ONE task at a time, in the order of TASKS.md.
- After each task: run the game, check it works, tick the box in TASKS.md, then `git add -A && git commit -m "<what changed>" && git push`.
- Never end a session with a broken game. If something is half-done, revert it or note it under "Known issues" in TASKS.md.
- Before ending a session, write 2–3 lines under "Handoff notes" in TASKS.md: what is done, what is next, any bugs.

## Code style
- Small functions with clear names. Comment anything non-obvious.
- Game state lives in one object. A single render() function redraws the UI from that state.
- Never use alert(). Use in-page toasts and modals.
- Keyboard: keys 1–5 play cards, Backspace or Z = undo, R = reset.
- Respect `prefers-reduced-motion`.
- Add `aria-label`s on icon-only buttons.

## Definition of done (whole project)
- Plays correctly on a phone and on desktop, with no console errors.
- The same date always gives the same puzzle. Different dates give different puzzles. Every puzzle is solvable.
- `node check-generator.js` passes.
- Deployed on Cloudflare Pages and the public URL works in a private/incognito window.
