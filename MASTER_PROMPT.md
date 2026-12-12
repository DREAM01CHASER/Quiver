# MASTER_PROMPT.md — copy and paste these into Open Code / Antigravity / Freebuff

Use ONE tool at a time. Before switching tools: make sure everything is committed and pushed, then paste the "Switching tools" prompt in the next one.

---

## Prompt 1 — Playable core (Phase 1)

```
You are helping me build "Core Temp", a daily number-puzzle game, for a hackathon.

First read AGENTS.md, SPEC.md and TASKS.md in this repo completely, and follow them strictly.

Do Phase 1 in TASKS.md only (tasks 1.1 to 1.7): generator.js, index.html, style.css and app.js, so that today's puzzle is fully playable on phone and desktop. Do not start Phase 2.

Rules to remember: plain HTML/CSS/vanilla JS, no frameworks, no build step, no external libraries or fonts, no backend.

When finished:
1. Run `node check-generator.js` and fix any failures.
2. Open the game and play today's puzzle to confirm that winning, undo, reset and the meltdown rule all work.
3. Tick the finished boxes in TASKS.md and add handoff notes.
4. Commit and push.
Then tell me in 5 lines or fewer: what works, what I should test by hand, and any problems.
```

---

## Prompt 2 — Daily loop (Phase 2)

```
Read AGENTS.md, SPEC.md and TASKS.md. Run `git pull` first.

Phase 1 is done. Do Phase 2 only (tasks 2.1 to 2.7): saving results/stats/streak in localStorage, the share button with the exact format from SPEC.md section 3, the countdown to the next puzzle, the how-to-play modal, the stats modal and the archive modal.

Keep the game working after every task. localStorage must be wrapped in try/catch so the game still works if storage is blocked.

When finished: test the streak logic by hand (solve today's puzzle, refresh, check the stats), tick TASKS.md, add handoff notes, commit and push. Then tell me in 5 lines or fewer what to test by hand.
```

---

## Prompt 3 — Polish (Phase 3)

```
Read AGENTS.md, SPEC.md and TASKS.md. Run `git pull` first.

Phases 1 and 2 are done. Do Phase 3 (tasks 3.1 to 3.6). Do not add any feature that is not in SPEC.md.

Also check these on a 360px wide screen: no horizontal scroll, buttons at least 48px tall, text readable, modals fit on screen and can be closed.

When finished: tick TASKS.md, add handoff notes, commit and push. Tell me what to test by hand.
```

---

## Prompt 4 — Final check (Phase 4)

```
Read AGENTS.md, SPEC.md and TASKS.md. Run `git pull` first.

We are in the final phase. Do NOT add features and do NOT refactor.

Review the whole project for bugs: broken buttons, console errors, wrong share text, streak mistakes, modals that cannot close, layout problems at 360px, and anything that depends on a feature that may be missing in some browsers (localStorage blocked, clipboard blocked, navigator.share missing).
Fix only real bugs, with the smallest change possible. Run `node check-generator.js`.
Then commit and push, and give me a list of what you fixed.
```

---

## Bug-fix prompt (fill in the blanks)

```
Read AGENTS.md first.

Bug: <what is wrong>
Steps: <what I did>
Expected: <what should happen>
Actual: <what happened, and any console error>

Fix only this bug with the smallest possible change. Do not refactor and do not change the game rules. Test it, commit and push, and tell me in 2 lines what you changed.
```

---

## Switching tools prompt

```
This repo is being worked on by several AI tools. Run `git pull`, then read AGENTS.md, SPEC.md and TASKS.md (especially "Handoff notes" and "Known issues"). Check that the game currently runs without errors. Then continue with the next unticked task in TASKS.md and follow the workflow in AGENTS.md. Do not rewrite code that already works.
```
