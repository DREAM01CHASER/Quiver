# DEVPOST_DRAFT.md — fill in the [brackets] and paste into Devpost

## Project name
Core Temp

## Tagline
A daily reactor puzzle: reach the target temperature with 5 control cards — without a meltdown.

## Links to add
- Play (live game): [Cloudflare link]
- Source code: [GitHub link]
- Demo video: [YouTube / Drive link]

## Description (paste this)

**What it is**
Core Temp is a daily puzzle you can finish in 2–3 minutes. Each day the reactor starts at one temperature and you have to bring it to an exact target using five control cards like +8, −5, ×3 and ÷2. Use each card once, in any order. If the temperature ever leaves the safe range of 0 to 200, the reactor melts down.

**How to play**
1. Look at the start temperature and the target.
2. Tap cards to change the temperature. Each card can be used once.
3. Reach the target exactly. Fewer cards is better — match "par" for three lightning bolts.
4. Made a mistake? Undo or reset as many times as you like.
5. Share your result, keep your streak, and come back tomorrow for a new puzzle.

**Why it is worth coming back to (the daily loop)**
- A new puzzle every day, the same for everyone on the same date.
- A par score gives a clear goal: not just "solve it" but "solve it in the fewest cards".
- Streaks and stats are saved on your device.
- A spoiler-free emoji result you can share with friends.
- An archive of past puzzles, so you can catch up on days you missed.

**What is original about it**
- The meltdown rule: every move is a risk, because a big multiplier at the wrong moment ends in a meltdown. This makes planning the order of cards matter.
- Puzzles are generated from the date by code, and a built-in solver checks that every puzzle is solvable and works out the best possible score. That means the game can run forever with no hand-written puzzles.

**How I built it**
Plain HTML, CSS and JavaScript with no frameworks and no server. The date is turned into a seed for a random generator, so everyone gets the same puzzle each day. A brute-force solver checks all card orders to guarantee a solution and calculate par. A test script checks 400 days of puzzles. Progress is saved in the browser. It is hosted on Cloudflare Pages.

**Challenges**
[Write 2–3 honest sentences: for example making sure every generated puzzle is solvable and not too easy, getting the layout to fit on a small phone screen, or finishing a project in one week.]

**What I would add next**
Challenge-a-friend links, a hard mode with a narrower safe range, and a colour-blind palette.

## Built with
HTML, CSS, JavaScript, Cloudflare Pages, GitHub

## Credits and disclosure (paste this too)
Designed and built by [your name]. Code was written with help from AI coding tools (Open Code, Antigravity and Freebuff); the game idea, rules, design decisions and testing are mine. Hosted on Cloudflare Pages. No third-party code, images, fonts or sounds are used.

## How this matches the judging criteria
| Criterion | Where to point judges |
|---|---|
| Gameplay and daily loop | Par score, streak, share text, countdown, archive |
| Originality | Meltdown rule + generated daily puzzles with a solver |
| Execution | No server to fail, generator test on 400 days |
| Design and usability | One-screen play, big buttons, how-to-play popup, works on phones |
| Presentation | This write-up, screenshots, demo video, clear play link |

## Tip for judges (put near the top of the description)
Want to see the daily change right away? Open the 📅 Archive and play any earlier day.

## Demo video script (60–90 seconds, screen recording of the live game)
1. (0:00–0:08) Say: "This is Core Temp, a daily reactor puzzle." Show the start screen.
2. (0:08–0:20) Explain the rules: start, target, five cards, use each once.
3. (0:20–0:35) Play a wrong move on purpose to show the MELTDOWN flash and message.
4. (0:35–0:55) Undo and solve the puzzle. Show the result screen with the stars and par.
5. (0:55–1:05) Press Share and show the emoji result. Show the streak.
6. (1:05–1:15) Open the archive and the stats. Say a new puzzle appears every day.
7. (1:15–1:25) Say the link is in the description. Done.

## Screenshots to upload (4–5)
1. Fresh puzzle on a phone
2. A meltdown moment
3. The win and result screen
4. The archive
5. The stats

## Final submission checklist
- [ ] Live link opens in a private/incognito window on a phone
- [ ] GitHub repo is public
- [ ] Demo video link works without logging in
- [ ] Description, screenshots and video added
- [ ] AI tools are credited
- [ ] Pressed **Submit** (not only Save draft) and the project shows "Submitted"
- [ ] Done before Wed 16 Dec, 11:45 PM EST (= Thu 17 Dec, 10:15 AM IST) — aim for Wed evening IST
