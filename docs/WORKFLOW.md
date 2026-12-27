# How the work is done

Agreed with the user on 2026-12-21, to cut usage per round.

## A round

1. **New chat per round.** Start by reading `docs/STATE.md` and this file. `docs/STATE.md` says when the others are needed.
2. **One list per round.** The user sends the changes for a round together. Changes are grouped into one or two tasks, each one branch and one pull request, not one per item.
3. **Design first.** For anything the user will see, the lead (Opus) gives a short sketch or three or four decisions to confirm before any code is written.
4. **One Sonnet coder per chat.** The lead starts a single Sonnet agent for the round and gives it every coding task in turn by message, so it doesn't start cold each time. If its context gets very large, the lead replaces it once, with a short handover.
5. **Review by risk.** Changes to lengths, counts, scales, junctions or the save file get one independent Opus review. Interface and text changes get a check by the lead instead. Fixes after a review are checked by the lead, not by a second full review.
6. **Tests by scope.**
   - During a task, run unit tests and only the e2e files for what changed.
   - Once at the end of the round, run the complete suite and the real-drawing acceptance test.
   - A test that fails without the fix is required for logic bugs; for small interface fixes, a check is enough.
   - Screenshots at several window sizes only when the layout changes.
7. **Merge into `dev`.** The lead squash-merges with `tools/pr.sh merge`, then updates the docs (below).

## The docs

They describe the app **as it is now**, so a new chat can start cheaply.

- Change the passage that is no longer true; never add a "changed in round n" section or a second version of a rule.
- `STATE.md`: what is done, next and known to be missing. Updated every round.
- `PLAN.md`: a decision that changes is replaced, with its reason. A finished plan goes.
- `ARCHITECTURE.md`, `ISOMETRIC.md`: rules and how parts work together. What one module does belongs in the comment at its top.
- `HISTORY.md`: one line per round, results in a sentence.
- `GUIDE.md` and the help in `js/ui/shortcuts.js`: whenever something the user sees changes.
- `docs-backup/` holds the docs as they were before they were shortened on 2026-12-27. Don't edit it, and don't read it for work.

## Dev and stable

Agreed with the user on 2026-12-22.

- Every change, small fixes included, goes to `dev`. Branches start from `dev` and pull requests go to `dev`. No permission is needed to merge there.
- **Nothing goes to `main` until the user says so.** Then everything in `dev` goes live together, with `tools/pr.sh release "<title>" <bodyfile>`. First tell the user about anything in `dev` that isn't ready.
- An urgent fix straight to `main` needs the user's approval each time. Merge `main` back into `dev` afterwards.
- Each push to either branch publishes both (`.github/workflows/site.yml`, `tools/build-site.sh`): `main` at `/`, `dev` at `/dev/`.
- The DEV label is added while building, to the dev copy only. Never put it in the source. Both pages of the app need it.
- Both versions share one web address, so anything stored in the browser must use a different name in each. The recovery copy's database has the page's folder in its name (`ui/recovery-rules.js`).
- If the save file format changes, raise `SAVE_VERSION`, so the stable version refuses a newer file instead of losing data from it.

## Rules for the coder

- Work only in the worktree and branch given. Add commits; don't rebase or amend a branch another branch is built on.
- Before each commit: `git status`, stage files by name, and check that no PDF, screenshot or `node_modules` is staged.
- Open the PR with `tools/pr.sh create <branch> "<title>" <bodyfile>`: what changed, how it was tested, anything to look at. The coder doesn't merge and doesn't edit the docs.
- No dead code, no TODO stubs, no console noise. Look at the result in a screenshot before the PR.
- In e2e tests, use real mouse clicks and real typing for anything a person clicks or types.
- Run e2e files one or two at a time; keep test memory under 2.5 GB and commands under 10 minutes.
- Report: PR number, what was built, test results, known gaps.

## Confidential drawings

The repo is public. The user's real drawings (called **Drawing A** and **Drawing B**) are attached to a chat only for the final acceptance test and are never committed. Nothing from them goes into the repo, commits, PR text or comments: no files, screenshots, file or sheet names, labels, dimensions or scales. Sample names and numbers anywhere public are plainly invented. The same goes for the user's isometric sheets, finished or blank, and for the company's name.

## Reference drawings

Auto-trace is improved against drawings that the user traced himself. They are in the project's files as a PDF and a save file, and are private like the others: keep them in a folder outside the repository.

```
node tools/compare/compare.mjs <folder> --out <another folder outside the repository>
```

- The tool finds the PDF of each save file by its fingerprint, clicks along every traced system and prints how much of it auto-trace found, added or traced twice. `report.html` draws the differences.
- Drawings in a subfolder `exam` are only scored, without details. Never look into why one of them fails and never tune on them; their score is the one that counts. Say which score is which when you report.
- Only the path counts, not how a run is split into routes.
- What a drawing teaches goes into the tests as invented pipework that shows the same thing (`tests/fixtures`), never as a piece of the drawing.

## Setting up a new workspace

```
git clone -b dev https://github.com/RQalgo/pdf-measure && cd pdf-measure
npm install                 # pdf-lib and playwright, for tests only
npm run fixtures            # generated test drawings in tests/fixtures/out (not committed)
npm run test:unit
export PW_CHROMIUM=<path to a Chromium binary>   # if Playwright's own browser can't be downloaded
node --test tests/e2e/<file>.test.mjs
```
