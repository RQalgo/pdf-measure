# How the work is done

Agreed with the user on 2026-12-21 to cut usage per round. This replaces the earlier "one Sonnet agent and one Opus review per task" way of working.

## A round

1. **New chat per round.** Start by reading `docs/STATE.md`, then `docs/PLAN.md` and `docs/ARCHITECTURE.md` only where needed. At the end of the round, update `docs/STATE.md` so the next chat can start from it.
2. **One list per round.** The user sends the changes for a round together. Changes are grouped into one or two tasks, each one branch and one pull request, not one per item.
3. **Design first.** For anything the user will see, the lead (Opus) gives a short sketch or three or four decisions to confirm before any code is written.
4. **One Sonnet coder per chat.** The lead starts a single Sonnet agent for the round and gives it every coding task in turn by message, so it doesn't start cold each time. If its context gets very large, the lead replaces it once, with a short handover.
5. **Review by risk.** Changes to lengths, counts, scales, junctions or the save file get one independent Opus review. Interface and text changes get a check by the lead instead. Fixes after a review are checked by the lead, not by a second full review.
6. **Tests by scope.**
   - During a task, run unit tests and only the e2e files for what changed.
   - Once at the end of the round, run the complete suite and the real-drawing acceptance test.
   - A test that fails without the fix is required for logic bugs; for small interface fixes, a check is enough.
   - Screenshots at several window sizes only when the layout changes.
7. **Merge.** The lead squash-merges with `tools/pr.sh merge`, then updates `docs/PLAN.md` (decisions, changes, results) and `docs/STATE.md`.

## Rules for the coder

- Work only in the worktree and branch given. Add commits; don't rebase or amend a branch another branch is built on.
- Before each commit: `git status`, stage files by name, and check that no PDF, screenshot or `node_modules` is staged.
- Open the PR with `tools/pr.sh create <branch> "<title>" <bodyfile>`: what changed, how it was tested, anything to look at. The coder doesn't merge and doesn't edit `docs/PLAN.md`.
- No dead code, no TODO stubs, no console noise. Look at the result in a screenshot before the PR.
- In e2e tests, use real mouse clicks and real typing for anything a person clicks or types.
- Run e2e files one or two at a time; keep test memory under 2.5 GB and commands under 10 minutes.
- Report: PR number, what was built, test results, known gaps.

## Confidential drawings

The repo is public. The user's real drawings (called **Drawing A** and **Drawing B**) are attached to a chat only for the final acceptance test and are never committed. Nothing from them goes into the repo, commits, PR text or comments: no files, screenshots, file or sheet names, labels, dimensions or scales. Sample names and numbers anywhere public are plainly invented.

## Setting up a new workspace

```
git clone https://github.com/RQalgo/pdf-measure && cd pdf-measure
npm install                 # pdf-lib and playwright, for tests only
npm run fixtures            # generated test drawings in tests/fixtures/out (not committed)
npm run test:unit
export PW_CHROMIUM=<path to a Chromium binary>   # if Playwright's own browser can't be downloaded
node --test tests/e2e/<file>.test.mjs
```
