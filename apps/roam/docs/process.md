# How we work

Small changes, straight to main, seen running before they land. The truth about how Pi Roam works is this folder and the
code; a commit says what changed and why. Linear (team ERNDL; the first release's features are the project
[Pi first release](https://linear.app/earendil/project/pi-first-release-b29eee33869c), one issue per feature) holds the
bigger topics and the backlog, never a change's design: what a change decides goes into the docs it touches, in the
same commit.

The everyday loop, a Pi running from your checkout that its own agent edits, is [developing.md](developing.md).

## Who decides

| What | Who |
| --- | --- |
| your plugin | you |
| another plugin | agree with whoever works on it |
| the base (`src/`, the things layer `src/things` among it), the harness | anyone, with a ping to Mario (what changes and why, before pushing); the change is reviewed (below) |
| the API as [target-api.md](target-api.md) states it (`/v1*`), names and words ([names.md](names.md)) | Mario |
| Chord (`packages/chord`) and Durable (`packages/durable`) | Mario's yes before anything is built, also for a bug fix |

**What plugins import is reviewed by a person.** Every change to an exported API (`/v1*`, a plugin's contract files,
Chord's and Durable's exports) and every contract or stored version bump is reviewed by a person, at least briefly,
with an impact assessment on existing plugins: which ones use it (the built-ins, the published ones), what breaks for
them, what they would have to change. Additive is usually fine (a new export, member or method that nothing has to
use). A bump is fine when the old version keeps being served through an adapter (`accepts`, target-api §7) or the old
store opens through a migration ([data.md](data.md)), so nothing built on it breaks. Going forward we should need few
adapters and migrations: each one is a risk of breaking someone's plugin or data, so prefer additive changes and shapes
that can grow that way. The impact assessment goes into the question to the reviewer ("whom it hits", below).

A question for Mario is short and has code: the problem in a sentence or two, code that shows it, the change as code,
whom it hits and what it costs, a recommendation. Work that depends on the answer waits. A decision that changes the
target goes into `target-api.md` when it is taken, the part not built yet marked "(planned)" with its Linear issue;
the code that builds it removes the mark.

A reviewer's edge case is not a requirement: ask whether it is in scope before building for it.

## Change

- Look at what exists first: the area's guide ([README.md](README.md) gives the reading path), the code, the tests.
  p2 (`apps/p2/plugins/`) shows what people use and what hurts; p2 is inspiration only, no code or layout carried
  over.
- Complete and solid, also when small: no stubs, no TODOs, no hidden caps, no O(n) walk where an index or a keyed read
  exists ([plugins.md](plugins.md) §7). Chord's primitives (lists, follows, queries, registries, admission), never a
  hand-made one.
- UI: desktop and phone, Back right everywhere ([page.md](page.md)).
- **Stored data changes bump the version**, with a migration and a test that opens the old store
  ([data.md](data.md)). Your own Pi's data is the old store your next start opens.
- **Hot swap:** nothing your code starts outlives it (a listener, a timer, a subscription, a value kept from another
  plugin's registry): [plugins.md](plugins.md) §7, checked by `hotSwapProbe` ([testing.md](testing.md) "Hot swap").
  A change to plugin loading, facet builds or applies in the base or Chord, the runner plugin, the probe, its test
  plugins or the lanes themselves runs the `together`, `idle` and `alone` lanes before it lands.
- **Docs change with the code**, in the same commit. A doc found wrong or silent is fixed in the commit that shows it.
  Docs cite a file and a name (a function, a type, a test's title), never line numbers: lines move with every commit.
  Comments and docs say why, never history (issue keys, review rounds).

## Check

Each test runs once per change, not once per person, and a change runs a minimal set of tests, picked by hand: the
test files of the code it changes and of the behaviour it touches (a page's browser files at phone and desktop), not
`--changed`. The builder runs that set while building. Whoever lands it, after rebasing onto the newest main, runs
the gating tests and the set again where the rebase touched its files; green, it pushes. A push that loses a race to
another push rebases, runs `npm run check` and pushes again; it reruns tests only when the commits it rebased over
touch the same files. **After landing, GitHub runs everything**, about 6 minutes: "Pi Roam tests" (the whole suite, its
browser files too) and "CI" (the checks, Chord, Durable and the other packages). Nobody runs a whole suite on their own
machine for it. Whoever pushed waits for both and fixes forward or reverts what is red at once, before new work:

```sh
sha=$(git rev-parse HEAD)   # the commit you pushed; its runs show up a few seconds after the push
gh run list --commit "$sha" --event push --json databaseId,workflowName,status
gh run watch <id> --exit-status   # once for "Pi Roam tests", once for "CI"; in the background, under a timeout
```

Reviewers read and probe; they don't rerun the suite ("Review"). Every command is in [testing.md](testing.md)
"Commands".

| When | Run |
| --- | --- |
| every commit | `npm run check` at the repository root (the pre-commit hook runs it: hooks stay on, never `--no-verify`); it includes Pi Roam's check, `cd apps/roam && npm run check` (which type-checks `bench/**` and every component test: one beside a page test of its name is `<name>.component.test.tsx`, as the api-surface test holds, since TypeScript drops an `x.test.tsx` beside an `x.test.ts`), the change's minimal set of test files |
| after landing | nothing: wait for GitHub's "Pi Roam tests" and "CI" on your commit; their reds fixed forward or reverted |
| before landing, a change many tests depend on (the base, the harness, the test tools, the runner) | the whole suite on GitHub from a branch: `gh workflow run pi-roam-tests.yml --ref <branch>` |
| landing, after the rebase, the gating tests (fast, no browser) | `npm test -- test/api-surface.test.ts test/mutation-paths.test.ts test/assert-operands.test.ts test/entry-points.test.ts test/radius-boundary.test.ts plugins/translations/test/catalogs.test.ts`: what a plugin may import, every mutation rule's `find` still in its file, no element in a comparing assertion, the entry points' names, Radius named only by its plugin, every text translated |
| an interface's new version | every reader of the interface moves to it in the same change, not only its implementers (target-api §7) |
| a change to a flow (what a person does, step by step) | the Linear issue that owns the flow first, for the decisions already taken there |
| a doc's code imports or an API name changed (renamed, moved, removed) | `npm run check:doc-imports`, and a grep of the docs' prose for the name |
| a page or a view changed | its browser tests (`PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=…`), at phone and desktop |
| a rule added or changed in the base, the things layer or the harness | the mutation rules over it (`testing.md` rule 12) |
| a change to Chord or Durable | their own suites before the push (root `AGENTS.md`, "Commands") |
| a change about cost | its bench against main, `npm run bench:compare` ([performance.md](performance.md)) |

A test waits on effects, never on time; every external step (`npm`, a browser, a download) has a hard timeout. A
test that fails only under load runs again alone once before it counts. **Never kill by pattern** (`pkill -f`,
`killall`): stop only the pids you started.

## Review

The loop, for every change a person sees:

1. **Build** small, in parallel where it splits; land on main with the checks and the tests of what changed.
2. **Deploy** to the team's test Pi (data kept) right after it lands.
3. **Look at it running:** the person who asked tries it there, desktop and phone (Safari on iOS, Chrome or Firefox
   on Android), and asks for changes.
4. **Iterate** live the same way until it's right.
5. **Then the review rounds**, for every change: base, `/v1*`, the things layer, the harness, Chord, Durable, plugins
   and pages (their tests too). Two fresh agents read the whole change with the area's guide. **Opus**: fit with the
   design, clean and simple code (the code rules, no needless parts). **Astra** (the latest GPT Astra on OpenAI Codex
   where it's available, at present `openai-codex/gpt-6.3-astra`): correctness and robustness (concurrency, failures,
   cost). Bugs and design misfits are fixed in follow-up commits; a reviewer's reproduction becomes a test named after
   its rule.
   A reviewer reads the code and probes it: a failing test for each finding it can show, and it runs only those; it
   never reruns the existing tests, which the landing ran.

**An agent given a task** (a review, a build, a fix): reads the area's guide ([README.md](README.md) gives the reading
path) and the change in full first; replies with the task in a few sentences and its open questions before it works;
works in the worktree of the work it is given (a reviewer in the builder's: its probes in files of its own, removed
when it reports; it changes no file of the builder's and runs no git command that writes); backs each finding with a
failing test where one can show it; runs every command with a timeout, and nothing long in the foreground (start it
in the background, read its log).
Brief Astra as a correctness and robustness reviewer, never as an attacker: its provider refuses such sessions.

## Land

- Commit small: one change a commit, by explicit paths, message `feat(pi-roam): …`, `fix(pi-roam): …`,
  `docs(pi-roam): …`; a Linear key at the end of the first line when the change belongs to a backlog issue
  (`… (ERNDL-1061)`), never Linear's closing words (`fixes`, `closes`) next to it.
  ```sh
  git add apps/roam/plugins/markdown-documents/document-view.tsx apps/roam/plugins/markdown-documents/test/document-view.test.ts
  git commit -m "fix(pi-roam): a document's version date shows in the reader's time zone"
  git pull --rebase && git push origin HEAD:main
  ```
- Main stays green: a push breaks no check and no test of its minimal set. What GitHub's runs after landing find red, and
  anything else you broke, is fixed or reverted at once, before anything else.
- The root `AGENTS.md` "Git" rules hold: never `git add -A`, `git add .`, `git stash`, `reset --hard`, `checkout .`,
  `clean -fd`, `--no-verify` or a force push; several sessions may work in one checkout. A conflict in a file you did
  not change: stop and ask.
- Branches only for work that can't land in steps (a change across Chord and Pi Roam waiting for Mario's yes): its own
  worktree (`git worktree add ../pi-<topic> origin/main`), rebased often, removed once it landed.

## Linear and writing

- Linear holds topics and the backlog: an issue says the problem and links what exists; the design lives in the docs.
  Moved or deferred work is written into both issues, each linking the other.
- Issues are cited with key and title: `[ERNDL-706 Sign-in and identity](https://linear.app/earendil/issue/ERNDL-706)`.
- The repo never names competing products, in code, docs or commit messages.
