# How we work

One item = one Linear issue = one owner; the owner's agent builds it. Issues live in the project "Pi next" of team
Earendil (keys `ERNDL-…`): an area's parent issue, its items as sub-issues, a sub-issue per part of a large item.

## Plan

- Read the issue, its area's parent, and your reading path (`README.md`). A subagent's first reply is a context
  check: the task, the scope, what it read and its questions; no code before the answer.
- Look at what exists first: p2's plugins (`apps/p2/plugins/`) show what people use and what hurts. p2 is inspiration
  only: no p2 code, structure or file layout is carried over.
- The plan is the issue's **description**, rewritten as things change, never comments. Three parts:
  - **Design**: the problem with an example, what runs where (server, worker, page), one case traced, the files, the
    contracts, the tests, the numbers, the docs it changes.
  - **Decisions**: each with the problem, the options, the choice and why.
  - **Sign-off**: the commits, the explainer, a review summary, the base files changed, what to check by hand.
- To save it, fetch the issue fresh and edit only your part: a description saved from an older copy erases others'
  edits.

## Who decides

- Inside your plugin: you. Across plugins: both owners. The API, names (`names.md`), the base, Chord, Durable and
  `reference/target-api.md`: Mario.
- The agent asks one question at a time: the problem, code that shows it, the options, a recommendation. Work that
  depends on the answer waits; the answer goes into the description at once.
- A decision that changes the target goes into `reference/target-api.md` when it is taken, as a docs-only commit to
  main, the part marked "(ERNDL-NNNN, planned)". The item's code removes the mark.

## Build

- Your own worktree: `git worktree add --detach ../p4-<issue> origin/main`. Never the shared checkout.
- Complete and solid, never "for later": no stubs, no TODOs, no arbitrary caps (a limit only where the design states
  it and why), no O(n) walk where an index or a keyed read exists. A deferral needs Mario's yes and a Linear issue.
- Chord's primitives (lists, follows, queries, registries, admission), never a hand-made one. A missing primitive is
  written up for Mario.
- **Chord and Durable** (`packages/chord`, `packages/durable`) **change only with Mario's yes**: the problem, a trace,
  the change, who it hits, a recommendation. Nothing there is built until he says yes; the work that needs it waits.
- **Base files** (`apps/p4/src/` with the API, the test harness `apps/p4/test/{support,topology,until}.ts`): the
  smallest change your item needs, made in your worktree and listed in the issue for Mario with its problem and
  example. Another plugin is its owner's: agree with them.
- A reviewer's edge case is not a requirement: ask whether it is in scope before building for it.
- UI: designed for desktop and phone first; Elanor, the tokens, Max's specs; Back right everywhere (browser and phone
  back, deep links, inside apps).
- Stored data changes in place at version 1 until the first lasting deploy. After it: a new version, a migration and a
  test.
- Docs change with the code, in the same series. A doc found wrong or silent is fixed in the commit that shows it.

## Check while building

- Root `npm run check`, `cd apps/p4 && npm run check` (it type-checks `bench/**` too), and the test files you touched.
- The mutation check only over the rules you add or change, about 10 minutes (`testing.md`).
- **No bench runs while building, reviewing or gating**; benches must only compile. They run once a day on main, and a
  regression is chased from there.
- Never a fixed sleep: wait on the effect or the process. A hard timeout on every external step (`npm`, browsers,
  recorders, uploads).
- On slayer, suites, builds and benches go through `/home/badlogic/rework-notes/heavy.sh`. **Never kill by pattern**
  (`pkill -f`, `killall`): stop only the pids you started.

## Review

- **Opus and Astra**, each a fresh agent with full context: README, the reading path, the issue, the diff. Opus: fit
  with the design and clean, simple code. Astra: adversarial: races, failures, cost. Their findings go into one
  combined list (musts, shoulds, nits).
- **Plugin items**: one round; musts and real bugs fixed and rechecked by whoever raised them; shoulds and nits in one
  polish pass after landing.
- **Base and things-layer work**: every finding fixed, rounds until both reviewers are clean.
- Each reproduction a reviewer writes becomes a test named after its rule.
- Ready for sign-off: a docs pass, then one conformance check by a fresh agent against `reference/target-api.md` and
  the area doc; its findings fixed.

## Land

- Rebase onto `origin/main`, then the full gates once on that head: both checks, the p4 suite with its browser tests
  for UI work (`testing.md`), the suites of other packages you touched. On slayer: `heavy.sh gates`, one run at a time.
  A rebase that moves your commits means the gates run again.
- Commit by explicit paths, naming the most specific issue at the end of the first line:
  `git commit -m "feat(p4): the runner refuses starts once closed (ERNDL-1061)" -- <paths>`. Types: `feat(p4)`,
  `fix(p4)`, `docs(p4)`.
- Never `git add -A`, `git add .`, `stash`, `reset --hard`, `checkout .`, `clean -fd`, `--no-verify` or a force push.
  Never Linear's closing words (`fixes`, `closes`, `resolves`) next to a key: an issue is Done only after the people's
  review. A conflict in a file you did not change: stop and ask.
- Push with `git push origin HEAD:main`.
- After landing: an explainer (one plain page of short prose with code linked to GitHub lines) or, for UI, a video of
  at most 5 minutes; Mario's and Armin's code review; device checks (Safari on iOS, Chrome and Firefox on Android).
  Their findings are fixed in a polish pass. Done when a review comes back clean.

## Writing to Mario and Linear

- Short, with code: the problem in a sentence or two, code that shows it, the fix as code, who it hits and what it
  costs, a recommendation. No private decision numbers, no file:line in place of saying what it says.
- Issues as links with key and title: `[ERNDL-706 Sign-in and identity](https://linear.app/earendil/issue/ERNDL-706)`.
- Moved work is written into both issues: "Moved to" in the source naming what moved, "Moved here from" with the full
  spec in the target, plus Linear's blocking relation.
- The repo never names competing products, in code, docs or commit messages.
