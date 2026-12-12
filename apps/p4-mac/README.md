# Pi for macOS (p4)

The macOS app of p4: native windows that show the page of the p4 running on this Mac, each signed in as its
owner, with the window buttons floating over the page and the page told where they are (its safe areas); File > New Pi
Window opens another. The plan and the decisions are in ERNDL-1084 ("macOS app: skeleton"). SwiftUI with SwiftUI's
`WebView`, macOS 26.2 or newer (the first with WebKit 26.2, whose Navigation API p4's page needs), Apple Silicon
only.

## Build and run

Start a Pi from this checkout (in `apps/p4`, with Node 26.3.1 or newer: `node --conditions=source
--disable-warning=ExperimentalWarning src/bin.ts`), then:

```sh
cd apps/p4-mac
xcodebuild -scheme Pi -derivedDataPath build/dd build      # build/dd/Build/Products/Debug/Pi.app
open build/dd/Build/Products/Debug/Pi.app
```

Or `open Pi.xcodeproj` and run. The app shows the default Pi (its data directory
`~/Library/Application Support/Pi/Pis/default`, where `p4` on macOS keeps it: `packages/env/docs/paths.md`; no
variable moves it); another one with `-PiDataDirectory <path>` (the data directory `p4 --dir` names) as a launch
argument or `defaults write com.earendil.pi.dev PiDataDirectory <path>`. A Debug build carries no runtime and starts no
Pi: while none answers, it waits, and its window says to start one with `p4`. The packaged app starts its own
("Starting the Pi", below).

## Test

```sh
scripts/ui-tests                                         # the UI tests (or ⌘U in Xcode; the scheme Pi runs only them)
scripts/ui-tests -only-testing:PiUITests/PiUITests/<test>
scripts/test-pikit.sh                                    # the package's tests, no Xcode project (windows open briefly, no pointer; in Xcode: the scheme PiKit)
scripts/test-scripts.sh                                  # the release scripts' tests (scripts/test/)
shellcheck scripts/*.sh scripts/test/*.sh && shfmt -d scripts   # the scripts' lint and format
scripts/check-ts.sh                                      # scripts/contents.ts: tsc and Biome (after `npm ci --ignore-scripts` at the root)
xcrun swift-format lint --strict -r PiKit App UITests scripts   # the Swift files' lint, as test-pikit.sh runs it first
xcrun swift-format format -i -r PiKit App UITests scripts         # applies the format
```

`scripts/ui-tests` runs `xcodebuild test -scheme Pi -derivedDataPath build/dd` with the arguments given, so that a run
never outlives its caller: XCUITest's runner and the app are launched by launchd, not by xcodebuild, so a caller that
went away (an agent's aborted command, a closed terminal) left them, xcodebuild and the UI tests' p4 running and the
Mac's automation mode held. A supervisor in a session of its own ends the run when its caller goes away, when it is
interrupted, or after 30 minutes (exit 124): xcodebuild gets SIGINT (it then cancels the test session), SIGKILL a
minute later. After every run, the runner and the app under test still running from `build/dd` are stopped, and the
p4 when the scheme's post-action did not run. One run at a time, across checkouts: the supervisor holds
`/tmp/p4-mac-ui.lock` (flock, which ends with it); a run whose supervisor was killed is stopped by the next. A run that
failed on a testmanagerd that no longer answers kills it when no other test process runs (launchd starts a fresh one),
else says what to do. Xcode's ⌘U and a bare `xcodebuild test` take no lock and have no supervisor.
`scripts/test-ui-tests-interrupts.sh` checks it with stand-ins (the package's tests run it).

Per change, the package's tests and the UI tests the change concerns (`-only-testing:PiUITests/PiUITests/<test>`); the
whole UI suite in a complete review (owner, 2026-12-04). The scheme's Test action starts a p4 from this checkout for the
UI tests and stops it after them (`scripts/ui-test-pi.sh`, with the Node on the `PATH`, nvm's or Homebrew's): the tests'
runner is sandboxed and cannot start one. The tests take the screen while they run, and need an unlocked Mac in
automation mode: once, `sudo automationmodetool enable-automationmode-without-authentication`. They set the
full-screen bar's mode at launch (`-fullScreenBar`, in the arguments domain), so the dev app's user defaults keep what a
person chose. The page's side of the bridge is tested in p4's browser tests (`apps/p4/plugins/host-bridge/test/`).

`scripts/test-pikit.sh` runs `swift test` (arguments passed on, `--filter` for one suite) and fails unless Swift
Testing reported a run that passed: `swift test` alone can exit 0 with tests left unrun, when a test leaves the test
process's main run loop stopped. `scripts/test-scripts.sh` runs the release scripts' tests, Bash files in
`scripts/test/` (one per script), each test under `scripts/bounded 300`, on fixtures made from Sparkle's package
artifact.

The checks of the sources, which CI's test job runs too:

- **Scripts:** ShellCheck (`.shellcheckrc`; each script in its shebang's dialect, a sourced file in the one its first
  line names) and shfmt (`.editorconfig`'s `[*.sh]`: tabs, indented cases), run from this folder. Locally `brew
  install shellcheck shfmt`; CI pins ShellCheck 0.12.0 and shfmt 3.15.0, and another version may find otherwise. A
  ShellCheck finding is fixed, or, when it is a false positive, disabled on its line with the reason. One exception is
  file-wide: SC2154 in `scripts/test/*.sh`, whose `$scratch`, `$feed`, `$key` and `$dl` are `test/lib.sh`'s, which
  `test-scripts.sh` sources first; ShellCheck checks each file alone.
- **Swift:** swift-format (Xcode's, `.swift-format`: its defaults, tabs, 120 columns, the documentation rules on), over
  `PiKit`, `App`, `UITests` and `scripts` (its Swift programs, until they move into `p4mac`). `test-pikit.sh` lints
  with `--strict` before the tests and fails on any finding, as on a lint that cannot run. swift-format breaks no
  comment or string literal: those stay within 120 columns by hand (a comment reflowed, a literal split with `+` or a
  multi-line literal's line continuation), except a string catalog's key, which stays whole.
- **TypeScript:** `scripts/contents.ts`, until it moves to Swift, against `tsconfig.json` (type stripping's rules) and
  `biome.json` (apps/p4's linter settings), with the checkout's tsc and Biome (`scripts/check-ts.sh`).

The UI tests also need an awake session (WebKit draws nothing while the Mac is locked) and no other window taking focus;
they need no Screen Recording. Which process macOS asks Accessibility for is not yet known.

How the tests are written (owner, 2026-11-27 and 2026-11-28; the Windows app follows the same rules):

- A behaviour is tested in the lowest layer that can show it: the page's side in p4's browser tests, the app's logic in
  `PiKit` without the pointer (its windows open briefly), the rest in the UI tests.
- No test modes: tests use only what a person or the platform has (user defaults, system settings, put back
  afterwards).
- Tests read what the page shows through accessibility, and use real input.
- A stand-in Pi (`TestPi.swift`, `scripts/stand-in-pi.mjs`) acts as a Pi from outside: it answers the command channel
  and serves the host bridge's shared stand-in page.
- Measured values are never hardcoded: the bar's height is read from the window.
- A wait on the test's task (`until`, `Until.swift`) has no deadline of its own: Swift Testing's
  `.timeLimit(.minutes(1))` on the suites that wait bounds each test and cancels it, which records what it still waited
  for (owner, 2026-12-09). A wait that blocks a thread (a child process, a semaphore) has a deadline of its own, since
  a time limit only cancels the task: a program runs through `ChildProcess.run(…, deadline:)`, never
  `Process.waitUntilExit()`. A script harness with bounds of its own gets a deadline above them, so its own guard
  reports and cleans up first.
- A suite that opens windows or alerts, or changes state the whole test process shares that the app reads (AppKit's
  app-wide state, the user defaults), nests in `OnScreen`, which runs such suites one at a time (`OnScreen.swift` says
  why).
- Every rule is mutation-checked: undo it, and a test must fail (`apps/p4/docs/testing.md`, rule 12).

## Measure

```sh
scripts/measure.sh        # memory and time to the page on screen, 5 launches per page (takes the screen a few minutes)
```

It builds the Release app and measures it on the stand-in page from a stand-in Pi (`scripts/stand-in-pi.mjs`, which
serves the host bridge's shared stand-in page, a top bar and its values: the app's own budget; measurements before
ERNDL-1474 had a blank page with only the bridge's handshake and are not directly comparable) and on p4's page from this
checkout, as ERNDL-1084 decided ("How it is measured"): phys_footprint of the app and the WebKit processes it started,
once settled; the page processes' memory by category; and the time from the process's start to the window's log line
"window: shown". Each page's first launch is printed apart and counts for no median: the stand-in page's is a cold start
when the run follows a restart (p4's page comes after it, warm). The Mac should be otherwise idle. A run that succeeded
removes its two Pis and their data stores in the app's WebKit data; a failed one keeps them for their logs and says
where. Interrupted (Ctrl-C), it quits the instance it launched, also one being launched, and puts the window's saved
frames back; `scripts/test-measure-interrupts.sh` checks that without the screen (the package's tests run it).

## Package

```sh
scripts/package-app.sh       # build/Pi.app as it ships: payload, unsigned build, signature, smoke test
scripts/dmg.sh build/Pi.app  # build/dist/Pi.dmg from the signed app, at most 100 MB
```

It needs the checkout installed (at the root: `npm ci --ignore-scripts`, then `npm run hydrate:model-data`), Xcode,
perl, the npm registry and nodejs.org (Node's archive, kept in `build/cache/`), and in `packages/env/bin/` the daemons
of the pi-env release `scripts/pi-env-daemons.txt` pins (every file by sha256), which `release:p4:local` requires and
ships: `npm pack @earendil-works/pi-env@<version>`, then the tarball's `package/bin/` into `packages/env/bin/`, each
file mode 0755. `payload.sh` and `sign-app.sh` refuse any other daemon. The pinned release need not be the checkout's
pi-env version: every release bumps that before its daemons are on npm, and the daemons speak a versioned protocol. The
pins move by hand, when the app should get newer daemons (the list's header says how).

Signed ad hoc by default. A release signature (ERNDL-1326) comes from two settings with Xcode's names, the Team ID and
the kind of certificate, which CI's signing environment sets (ERNDL-1089) and a developer puts into `apps/p4-mac/.env`
(git ignores it; the environment wins over it, and both set empty sign ad hoc), exactly so:

```sh
DEVELOPMENT_TEAM=ZRL6J4P42H
CODE_SIGN_IDENTITY="Developer ID Application"
```

The scripts sign with the one valid identity of that kind whose certificate is that team's (`scripts/release-env.sh`),
with the hardened runtime and a secure timestamp. With `DEVELOPMENT_TEAM` set, the smoke test requires the team's
Developer ID Application certificate and a clean checkout of the app's commit: another kind (an "Apple Development"
identity, for a local trial of the hardened runtime) signs, but fails the smoke test. Only these scripts sign a
release; Xcode's own builds stay ad hoc without the hardened runtime (ERNDL-1326, decision 1). The app's entitlements
(`App/Pi.entitlements`) are the camera and the microphone, which the hardened runtime refuses without them; Node's
(`scripts/node.entitlements`) are V8's JIT. Notarizing and stapling are CI's (ERNDL-1089). A release also needs the
update channel in the environment, `PI_FEED_URL` and `PI_SPARKLE_PUBLIC_KEY`, for the build, which puts them into the
app, and for the signature, which checks them ("Updates").

The app carries its own Node and this commit's p4 (ERNDL-1375) in `Contents/Resources/runtime/`. `package-app.sh` runs
four scripts, one per step of CI's jobs (ERNDL-1089), then `scripts/start-test.sh` ("Starting the Pi", below):

- `scripts/payload.sh` builds the payload: Node v26.13.1, the official build checked against its pinned sha256
  (`scripts/node.env`); the `node_modules` of `npm run release:p4:local`'s isolated install, built by that Node (p4, its
  dependencies, esbuild, pi-env with every system's daemon); and `build.json`, which build this is.
- `scripts/build-app.sh` makes the Release app without signing it and puts the payload in. `PI_FEED_URL` and
  `PI_SPARKLE_PUBLIC_KEY` in the environment, the update channel's appcast and EdDSA public key, go into its
  `Info.plist`: both, or neither for an app with no updater; one alone fails the build. Its version is the commit's
  (`scripts/build-version.sh`): `CFBundleVersion` the committer time in UTC to the minute (`202612100214`), which
  Sparkle orders builds by, the short version that day (`2026.12.10`).
- `scripts/sign-app.sh <app>` first checks the artifact against the checkout: no special file; no links but Sparkle
  framework's, each to its target (`scripts/bundle-links.txt`); the folders down to Sparkle.framework open to every
  account; Sparkle.framework's files, modes and links exactly as `scripts/sparkle-files.txt` pins them
  (`scripts/pinned-files.sh`); for a release, the update policy (the feed and key given, as strings, https with a host
  and a 32-byte key, Sparkle's other keys exactly as `App/Info.plist` sets them, types included, no other); the bundle
  id of `Config/App.xcconfig`; the pinned Node and pi-env daemons. Then it signs the payload's code by name
  (`scripts/payload-code.txt`: Node with `node.entitlements`, esbuild and pi-env's two darwin daemons without) and
  refuses any other Mach-O file (`scripts/payload-code.sh`). It then writes the payload's `MANIFEST` (each file's sha256
  and size), signs Sparkle inside out by its real paths (`scripts/sparkle-code.txt`), and signs the app with
  `App/Pi.entitlements`.
- `scripts/smoke-app.sh <app>` checks each signature and its entitlements, the payload's code and every architecture of
  Sparkle's (`scripts/sparkle-signatures.sh`; with `DEVELOPMENT_TEAM`, CI's, that the app and its code are that team's
  Developer ID with the hardened runtime and a secure timestamp), copies the payload with the app's own code
  (`scripts/copy-runtime.swift`), checks every hash, starts that p4 in a bare environment and signs in with its owner
  link, has a session's worker fit an image and run a code-mode script, and runs p4's release test against it with that
  Node. It runs the checkout's probe and release test, so the checkout must be the app's commit (checked).

The Pi never runs from the bundle: `copyRuntime` (`Runtime.swift`) clones the payload into a folder named by its
manifest's sha256 and checks it there. So the payload's Mach-O files stay in `Contents/Resources/runtime/`, against
Apple's placement rules (code in `Contents/MacOS` or `Contents/Helpers`), each signed one by one and never by `--deep`
(owner, ERNDL-1326 decision 5): CI's first notarization is the test, moving them to `Contents/Helpers/` the fallback.
A Debug build carries no payload and shows the checkout's p4, as before.

## Starting the Pi

The packaged app starts the Pi it shows when none runs (ERNDL-1198, part A), as an explicit table of its own
(`LocalPiState.swift`, run by `LocalPi.swift`) beside the window's, which it leaves as it is: that table is shared with
the Windows app, and a start is the Pi's, which all its windows share.

- **Where the app runs** is the app's own step at launch, before the start (`AppMove.swift`, `AppLocation.swift`). From
  a read-only volume (its mounted disk image, or a path macOS translocated it to) it first offers to move itself to
  Applications (`/Applications`, else `~/Applications`) and relaunch from there (owner, 2026-12-05): from the DMG the
  runtime is copied across volumes, file by file with every hash checked, where from Applications it is one APFS clone
  (the figures: `AppLocation.swift`). The move copies the app with `ditto`, takes the quarantine off every file (else
  macOS translocates it again), renames it into place (a copy of itself there, the same bundle id, goes to the
  Trash unless it runs; any other app there, as p2's `Pi.app`, is left as it is and stops the move; both asked again
  once the copy is ready), starts it once this one quit and ejects the disk image. Not Now, or a move that failed or
  stopped, goes on with the start from where the app is; so does a moved app that could not be set to start from
  Applications, which the alert says apart.
- **When.** At launch, and when the person asks (the cover's Start Pi or Try Again); never by itself later (owner,
  2026-12-09: over the socket a stop looks like a crash, and a stop must stay a stop). One at a time.
- **How.** A running Pi is used as it is. Otherwise the app copies its own payload (`copyRuntime` into
  `~/Library/Application Support/Pi/Runtime/<key>/`, reused while the build is the same; `Current`, backups and pruning
  are the copies' lifecycle, ERNDL-1385), runs the copy's Node once (macOS checks a new executable at its first run),
  and runs the copy's `p4 start`: without `--dir` for the default Pi, as a person's `p4` starts it, with it for a
  `PiDataDirectory`. It runs in the login shell's environment (`LoginEnvironment.swift`: the agent's tools find what the
  person's Terminal finds), read while the runtime is copied, from the home folder; its output, which carries an owner
  link, is never read. `p4 start` waits for a Pi that is starting and leaves a supervisor that runs in charge. The
  supervisor has a session of its own, so the Pi outlives the app's quit. Every program it runs is bounded, in a process
  group of its own that a deadline ends whole (`ChildProcess.swift`).
- **What the window shows.** While it waits for the Pi, its cover says the step (moving, setting up, starting); a failed
  start says why (the app's own reasons in its words, details in its log; p4's last line as p4 said it), with Try
  Again, and Show Log for the log p4's line names (the app hardcodes no path of the Pi's files); a Pi that does not
  answer gets Start Pi. A start that ended ends the windows' wait for the Pi at once (that wait's second counts no
  more).

`scripts/start-test.sh <Pi.app>` checks it end to end on the packaged app (`package-app.sh` runs it; it takes the
screen, as the UI tests do): launched through Launch Services, as a person launches it, on a new data directory, the
app copies its runtime, starts p4 from it and shows the page; the Pi outlives its quit; the next launch uses it (its log
says it attached). It prints how long each step took. On every way out its `clean` quits what it launched, stops the Pi
and removes the runtime's copy it made once the Pi stopped (`StartTestScriptTests`). A window off screen (another app
in full screen) shows no page: WebKit draws nothing there, so the run waits until it comes on screen.

## CI

`.github/workflows/p4-mac.yml` (ERNDL-1089) runs these scripts in jobs of their own. Its automatic runs (pull requests,
pushes, the nightly) are paused until the Mac app's CI is fully working and robust; a dispatch still runs it. Pull
requests and pushes to main that touch the app, p4 or the packages get PiKit's tests and the release scripts' tests, the
unsigned build (`payload.sh` with the pinned pi-env release's daemons, `build-app.sh`) and that app signed ad hoc,
smoke-tested and packed (`dmg.sh`), without any key. Every night, and when started by hand on main, the newest commit on
main whose CI passed (or the one the dispatch's `sha` names, if its CI passed) is built the same way, with its update
channel's feed and key (`PI_FEED_URL`, `PI_SPARKLE_PUBLIC_KEY`; `nightly`, or the dispatch's `channel`), then its
release job, the only one with keys (the certificate and the notary key), signs it (`sign-app.sh`), notarizes and
staples it (`notarize.sh`), and packs it into a DMG that is signed (`dmg.sh`), notarized and stapled in turn. It runs
nothing of the app. A last job without keys checks both as Gatekeeper sees them (`verify-release.sh`) and runs the smoke
test with the expected team. The app moves between the jobs as `scripts/app-zip.sh`'s zip, checked by its sha256 and its
names (all inside `Pi.app/`) before it is unpacked into a fresh folder; the signing keychain is `scripts/keychain.sh`'s.
The signed run's `Pi.dmg` and `Pi.zip` (the stapled app) are the run's artifacts. The publish job then puts the DMG on
its channel (below, "Publishing an update"). Only a commit newer than the channel's is signed: a night with nothing
newer builds nothing, a dispatch of a commit not newer fails at once, so no notarization is spent on a build that is not
published.

### The contents report

The signing checks say the app is ours, intact and accepted by Gatekeeper, not what it holds. The contents report
says that, file by file, and what changed since the last nightly (`scripts/contents.sh`, ERNDL-1089). The build job
writes it for the unsigned app before uploading anything (`Pi-contents-build`), verify for the signed app
(`Pi-contents`); both keep it 90 days and show it in the job's summary. Each is compared with the newest signed
nightly's report of its own kind: signing alone adds the app's code seal and the payload's MANIFEST.

- `files.tsv`: every file and link with its kind, component, package, size, mode and sha256; `packages.tsv`: every
  package of the payload's `node_modules` with its version and whether the lock holds it; `native.tsv`: every native
  file and architecture with the sha256 of its code outside the signature, and the signature itself; `report.json`
  and `summary.md`.
- **Rules that fail the job:** native code (Mach-O, ELF, PE, by its first bytes) that no list pins (the app's
  executable, `payload-code.txt`, `pi-env-daemons.txt`, `sparkle-files.txt`) or that `lipo` cannot read. Sizes and file
  counts are tracked, not limited (owner, 2026-12-12): the diff says how each component moved; the DMG's 100 MB is
  `dmg.sh`'s and verify's.
- **A notice:** third-party packages at versions the checkout's `package-lock.json` does not hold, which
  `release:p4:local`'s install at the lock's versions should leave none of.
- **The diff** (`diff.md`, its baseline found by `scripts/previous-contents.sh`): components, packages, native code
  with new code or only a new signature, files added and removed by package. It warns, never fails, on what a person
  should look at, native code first: the team changing; native code or wasm added, removed, signed otherwise, or
  changed in a third-party package at the same version; packages added, removed, at another major version or newly
  off the lock; a component changed by more than 1 MB and 10 % or by more than 500 files; the file count by more than
  5 %.

There is no secret scan of the app (owner, 2026-12-10): what it holds comes from the repository, which GitHub's secret
scanning covers, and from npm, which is public; the build job has no secret.

To compare two releases by hand: `gh run download <run> -n Pi-contents -D <folder>` for each, then
`node scripts/contents.ts diff <older> <newer>`; to report on a local build: `scripts/contents.sh build/Pi.app
<folder> Pi-contents-build` (the diff needs `gh`'s sign-in). Both need Node 26 (CI's, from `scripts/node.env`), and
so do the scripts' tests (`scripts/test-scripts.sh`).

## Updates

A packaged build with a feed updates itself through Sparkle 2.10.1 (ERNDL-1383; the macOS part of the Updater is
ERNDL-1218). It checks the channel's signed appcast (`https://dl.earendil.com/pi-mac-dev/<channel>/appcast.xml`,
ERNDL-1608) every 4 hours and at launch when the last check is older, and downloads in the background. The updater
starts once the app stays where it is: after the move to Applications was offered (not from the read-only disk image,
where Sparkle cannot replace the app, yet a failed check counts as its last).

- **Check for Updates…** follows **About Pi** in the app menu. While a downloaded update waits, **Restart to Update**
  there installs it and opens Pi again (until the menu bar item offers it, ERNDL-1220); Sparkle checks no more until
  then.
- **Quit** installs a waiting update too, but does not open Pi again: the Pi server moves to the new version at the
  app's next launch (ERNDL-1218).
- **The reminder:** an update that has waited a week (Sparkle's impatient interval, counted from the moment it became
  ready) brings an alert, "An update is ready. Restart Pi to update?", with **Restart to Update** (Return) and
  **Later** (Escape), only while Pi is the active app, never over another app's windows and with no Dock bounce; again
  a week after each answer, counted from the moment it was given (owner, 2026-12-08). The alert blocks nothing: it is
  a window of its own over Pi's windows, no modal session, hidden while another app is active, and it goes away, or is
  never shown, if its update does. Another update replaces the waiting one, its question too, and gets its own week.
  The week counts while the app runs: Sparkle's installer installs the update whenever the app ends, so no update waits
  across a launch.
- **Settings:** Sparkle's keys in `App/Info.plist`. The feed and the key come from the build (`PI_FEED_URL` and
  `PI_SPARKLE_PUBLIC_KEY`, Xcode build settings), so a Debug build, or a package built without them, has no updater and
  no such menu items; a feed that is no http(s) URL with a host, or a key Sparkle refuses, leaves the updater
  `unavailable`. The feed is always the build's, never one in the user defaults. A release is signed only with the
  channel's feed and key, and these keys as they are (`scripts/sign-app.sh`).
- **A deliberate exception:** `SUSignedFeedFailureExpirationInterval` is left at Sparkle's default, 20 days (owner,
  2026-12-08). A channel that loses its key can still update after 20 days of failed feed signatures, through a
  Developer ID-signed DMG carrying a new key. Someone controlling the feed's host that long can show unsigned feed
  metadata, but cannot install anything that fails the archive's own signature checks. A test pins the key unset, so
  setting it is a decision.
- Sparkle's XPC services ship signed and turned off: the app is not sandboxed.

### Publishing an update

CI's publish job (ERNDL-1384) puts a verified DMG on its channel on dl.earendil.com (ERNDL-1608), the app `pi-mac-dev`:
`nightly`, which installed nightlies follow, and `test`, to try a change to publishing, or an update end to end, first.
A channel holds its feed (`<channel>/appcast.xml`) and its files (`<channel>/files/`), and answers its current build
as JSON (`<channel>`). The job holds the channel's Sparkle key and its OIDC tokens for dl, nothing else, and runs:

- `scripts/sparkle-tools.sh`: Sparkle's command-line tools of the version the app embeds, from Sparkle's Swift package
  artifact checked against the sha256 in `scripts/sparkle.env` (`scripts/test/sparkle-tools.sh` keeps it,
  `PiKit/Package.swift` and `scripts/sparkle-files.txt` one version);
- `scripts/appcast.sh`: reads the channel's feed, which must be in the state the job found the channel in, checks its
  signature and every build it lists, downloads the DMGs of the 7 newest and checks each against its item, and refuses a
  build not newer than those, following another feed or for another minimum macOS (Sparkle would then keep the older
  macOS's builds as a branch of its own and make their deltas again: raising the deployment target needs its own change
  there); then Sparkle's `generate_appcast` writes the new item (its minimum macOS and Apple silicon read from the
  bundle), a delta from each of the 7 newest older builds (`Pi<new>-<old>.delta`) and the signed feed, which keeps the 7
  newest versions (owner, 2026-12-08). It checks what that made on its own: the signatures, the other items exactly as
  listed, each delta applied to its old app gives the new app file for file, exactly one delta from each downloaded
  build. The sizes go to the job's summary;
- `scripts/publish.sh`: uploads the DMG and the deltas, then the feed, which moves the channel (each request with its
  own GitHub OIDC token for dl; a 5xx answer is tried again), and checks that the channel serves it.

Whether a run publishes is `scripts/channel.sh`'s answer: only a commit ahead of the channel's in git's history whose
version is higher too. The pick job asks before anything is built (only a newer commit is built and signed), the
publish job again once it holds the channel's lock (one publish per channel at a time), and hands the channel's
version to `appcast.sh`, whose feed must be in that state: a run that another run's publish overtook publishes nothing,
and a re-run of this run after it published fails, for a person to look.

A delta is small only if a build changes no file it need not change: Sparkle compares file by file, and a file with an
extended attribute holding a code signature makes no delta at all (only Mach-O files and bundles are signed, by
`sign-app.sh`). `scripts/test/appcast.sh` runs `appcast.sh` against a stand-in of dl on the loopback
(`scripts/test/stand-in-dl.py`) with the Sparkle tools of PiKit's resolved package; `scripts/test/publish.sh` and
`scripts/test/channel.sh` run the other two against stand-ins of dl and GitHub.

## Known limits

- The app reaches a Pi whose socket path (`<data directory>/server.sock`) is at most 252 bytes, the longest a socket
  address on macOS holds (`CommandChannel.swift`); p4 binds a longer one through a short link, which the app does not
  use (`packages/env/docs/paths.md`, "Short links for long socket paths"), and waits for that Pi as for none. A Pi in
  `/Users/<user>/Library/Application Support/Pi/Pis/<name>` stays within it while `<user>` and `<name>` take 197
  bytes or fewer together.
- The cover stays until the page says `ready` to the latest `hello` the app sent it (ERNDL-1474, the host bridge's
  spec), showing the window's state as a debug line (`WindowState.swift`; with a loading indicator on the way to the
  page), so the window never shows the page by itself when that never comes: a p4 without the host bridge plugin or with
  one of another version, a server error page, a page whose bridge plugin was removed. After 8 s the cover offers Reload
  and Show anyway (ERNDL-1185, "Recovery"). A crashed page is reloaded once and a lost Pi waited for once; a second
  failure before a page is shown leaves the fallback on the cover, saying what happened, with Reload (and Show anyway
  over a document of the Pi). Its look and its words are proposals until ERNDL-1213.
- The window drags only from the parts of the top bar the page marks for dragging (`--app-region: drag`, as CSS
  `app-region` in Chromium; p4's top bar marks its own) and only once the page answered that there is no control there
  (it is asked as the pointer moves, and answers within a frame): a press right as the pointer arrives goes to the page,
  and the window does not move. The answer is a frame and its way to the app old: a control the page paints in that time
  under a resting pointer can lose a press to a drag. While the page is covered, the whole bar drags the window.
- The toolbar's flexible space, which makes the bar 52 points tall, takes right-clicks across the middle of the bar:
  the page gets no context menu there.
- In full screen with the transparent bar, the bar's window lies over the page's top bar: the app passes its presses
  and scrolls on to the page, but neither the pointer's moves (WebKit drops a move made for its window while another
  window is under the pointer), so the page's top bar shows no hover, tooltip or cursor of its own there, nor gestures
  (a pinch, a rotation, a swipe), which AppKit makes for no window of the app's choosing.

## How it is built

- `PiKit/`: a Swift package with all the code, its strings and its unit tests, one target (`PiKit`, its files in
  `Sources/`) and its tests (`PiKitTests`, in `Tests/`). Its files are in one level of folders by area: `Window/` (the
  window, its chrome and full screen), `Page/` (the web page: bridge, navigation, sign-in), `Pi/` (which Pi, its runtime
  copy, starting it, talking to it) and `Installation/` (the app's own copy: the move to Applications, the updates),
  with `PiAppDelegate.swift`, the loggers (`Logger+Pi.swift`) and what the app's parts observe (`Observers.swift`) at
  the root. The tests mirror the areas, plus `Support/` (helpers several test files share) and `Scripts/` (tests of
  `scripts/`). The files that need no UI (`SafeAreas.swift`, `WindowState.swift`, `HostBridgeWire.swift`,
  `BridgeOutbox.swift`, `PagePointer.swift`, `ChildProcess.swift`, `CommandChannel.swift`, `LocalPiState.swift`,
  `LoginEnvironment.swift`, `PiChoice.swift`, `PiDataStore.swift`, `Quarantine.swift`, `Runtime.swift`,
  `UpdateMachine.swift`, `Logger+Pi.swift`) import no AppKit, WebKit, SwiftUI or Sparkle and stay nonisolated, a rule
  reviews hold. What the code does: the window (`PiWindow.swift`, its cover in `WindowCover.swift`,
  `PiWindowModel.swift`, its states in `WindowState.swift`: ERNDL-1474's "The window's states" with ERNDL-1185's
  recovery, shared with the Windows app and checked against `reference-window.ts`'s traces), the Pi's command channel
  (`CommandChannel.swift`), the app's own sign-in, which the Pi's windows share as a browser's tabs, reusing the kept
  one and redeeming an owner link only when none is kept or it is refused, each step a script in the Pi's
  `/_p4/signed-in` (`PageSignIn.swift`), each Pi's own website data store (`PiDataStore.swift`), the safe areas and how
  the window's frames become them (`SafeAreas.swift`, `ChromeTracker.swift`; the window buttons as drawn in
  `WindowButtons.swift`, page points in `NSWindow+PagePoint.swift`), the host bridge's app side (`HostBridge.swift`, its
  wire format in `HostBridgeWire.swift`, the app's messages to the page in `BridgeOutbox.swift`; the spec is ERNDL-1474,
  the wire format `apps/p4/plugins/host-bridge/spec/schemas.ts`, and the unit tests load its shared stand-in page and
  conformance cases from `apps/p4/plugins/host-bridge/spec/fixture/`; origins compared as a browser serializes them in
  `Origin.swift`), window dragging (`TitlebarDrag.swift`, on `EventMonitor.swift`; the pointer as the page hears of it
  in `PagePointer.swift`), the full-screen bar's two modes and the Debug menu (`FullScreenBar.swift`,
  `FullScreenBackground.swift`, `FullScreenClickForwarder.swift`), links (`PageNavigation.swift`), dialogs
  (`PageDialogs.swift`), the keyboard held from a covered page (`PageKeyboard.swift`), the copy of the payload the Pi
  runs from (`Runtime.swift`, its executables' quarantine taken off by `Quarantine.swift`, as the move's copy's), the Pi
  the app shows (`PiChoice.swift`), the start of the Pi (`LocalPiState.swift`, `LocalPi.swift`,
  `LoginEnvironment.swift`, `AppMove.swift`, `AppLocation.swift`, `ChildProcess.swift`, `PiAppDelegate.swift`), and the
  app's updates (`Updater.swift`, on Sparkle, running its state machine in `UpdateMachine.swift`; its menu items in
  `UpdateCommands.swift`, its reminder in `UpdateReminder.swift`).
- `Pi.xcodeproj`: a thin project with the app target (`App/`: the entry point, the icon and the asset catalog) and the
  UI tests (`UITests/`). Swift Package Manager alone builds no app bundle and runs no UI tests. Its build settings are
  all in `Config/*.xcconfig`, its folders are synchronized with the disk, so adding a file never changes the project
  file.
- The bundle identifier is `com.earendil.pi.dev`, so it never collides with an installed app (`com.earendil.pi`).
- **Debug › Full-Screen Bar** switches how the bar with the window buttons behaves over a full-screen window, kept as
  the user default `fullScreenBar`: `transparent` (the default; the page keeps its top bar in the bar's row, the app
  passes the clicks and scrolls there on to the page; hiding the bar's background is the one use of a macOS internal, a
  view's class name) or `opaque` (macOS's own bar, public API only; the page gets its height as its top inset).
