# Pi Roam for macOS

The macOS app of Pi Roam, `Pi Roam.app` (and its dev variant, `Pi Roam Dev.app`: "Variants", below): native windows that
show the page of a Pi running on this Mac, or of one of the Radius account the default Pi is signed in to, each signed
in as its owner, with the window buttons, Back and Forward, Home and the Pi switcher floating over the page and the page
told where they are (its safe areas); File > New Window opens another, the switcher switches a window to another of this
Mac's Pis or of the account's. The plan and the decisions are in ERNDL-1084 ("macOS app: skeleton") and, for several
Pis, ERNDL-1693. SwiftUI with SwiftUI's `WebView`, macOS 26.2 or newer (the first with WebKit 26.2, whose Navigation API
Pi Roam's page needs), Apple Silicon only.

## Build and run

Start a Pi from this checkout (in `apps/roam`, with Node 26.15.1 or newer: `node --conditions=source
--disable-warning=ExperimentalWarning src/bin.ts`), then:

```sh
cd apps/roam-mac
xcodebuild -scheme Pi -derivedDataPath build/dd build      # build/dd/Build/Products/Debug/Pi Roam Dev.app
open "build/dd/Build/Products/Debug/Pi Roam Dev.app"
```

Or `make run`: it builds the app, starts the default Pi from this checkout unless it runs and runs the app in the
foreground; `make run PI=<name>` starts the Pi of that name instead, which the window's switcher lists; `make stop`
stops the Pi. Or `open Pi.xcodeproj` and run. A new window shows the default Pi (its data directory
`~/Library/Application Support/Pi/pis/default`, where Pi Roam on macOS keeps it: `packages/env/docs/paths.md`; no
variable moves it); the window's switcher and the Dock's menu list this Mac's other Pis, as `pi-roam list --json` gives
them, and the Pis of the Radius account the default Pi is signed in to ("Several Pis", below). To show the Pis of
another home, launch the app with `CFFIXED_USER_HOME=<home>`: every `pi-roam` the app runs gets its home folder as
`HOME`. A Debug build carries no runtime and starts no Pi: while none answers, it waits, and its window says to start
one with `pi-roam`, a named Pi's cover the command that starts it. It lists the Pis with its checkout's `pi-roam`, from
source (after `npm ci --ignore-scripts && npm run build` at the root), on the first Node on the login shell's `PATH`,
else Homebrew's. The packaged app starts its own default Pi, and a named Pi when the person picks it ("Starting the Pi",
below). The menu bar item and what happens once the windows are closed: "The menu bar item" and "In the background",
below.

## Test

```sh
xcodebuild test -scheme Pi -testPlan UITests             # the UI tests (or ⌘U in Xcode: the scheme Pi's test plan)
xcodebuild test -scheme Pi -testPlan UITests -only-testing:PiUITests/PiUITests/<test>
xcodebuild test -scheme Pi -testPlan PackagedApp -derivedDataPath build/apptests   # the packaged app's start (build/Pi Roam Dev.app, else TEST_RUNNER_PI_APP=<app>; package-app.sh runs it)
scripts/test-pikit.sh                                    # the package's tests, no Xcode project (windows open briefly, no pointer; in Xcode: the scheme PiKit)
scripts/test-scripts.sh                                  # the release scripts' tests (scripts/test/)
shellcheck scripts/*.sh scripts/test/*.sh && shfmt -d scripts   # the scripts' lint and format
xcrun swift-format lint --strict -r PiKit App UITests AppTests scripts   # the Swift files' lint, as test-pikit.sh runs it first
xcrun swift-format format -i -r PiKit App UITests AppTests scripts         # applies the format
```

The UI tests start their own Pi Roam from this checkout's source, one per test class (`UITests/Support/PiRoam.swift`; after
`npm ci --ignore-scripts && npm run build` at the root), on the Node `PI_ROAM_NODE` names, else Homebrew's: the tests' runner
has launchd's `PATH`. Give it to xcodebuild as `TEST_RUNNER_PI_ROAM_NODE=<path>` in its environment, to ⌘U as `PI_ROAM_NODE` in
the scheme's or the test plan's environment. Each runs in a home of its own, `/tmp/pi-roam-ui-XXXX`, with the Pis the class
names (`PiRoam.start(pis:)`: the default Pi and `dev`), and the app is launched with it (`CFFIXED_USER_HOME`), so it
shows and lists that home's Pis. It ends with the tests' runner, also when the run is interrupted or killed; the runner
is unsandboxed for that (`Config/UITestRunner.entitlements`). The test plan (`TestPlans/UITests.xctestplan`) gives each
test 5 minutes. One UI-test run at a time: a second one at once fails (the screen, automation mode) and leaves nothing
behind. Not in the UI tests: windows coming back on their Pis after a quit (SwiftUI's state restoration). The tests
launch the app with `-ApplePersistenceIgnoreState YES`, which restores nothing, so they never write the saved state of
the dev app's bundle id, which a person's own dev build shares; the window's value is `PiWindowValueTests`', the
restoration itself checked by hand.

A run ended mid-test can leave testmanagerd (XCTest's per-user daemon) not answering: the next run fails with "Timed
out … while initiating control session with daemon" or "The test runner hung before establishing connection". Once no
other test runs, `pkill -KILL -x testmanagerd`; launchd starts a fresh one.

Per change, the package's tests and the UI tests the change concerns (`-only-testing:PiUITests/PiUITests/<test>`); the
whole UI suite in a complete review (owner, 2026-12-04). The tests take the screen while they run, and need an unlocked
Mac in automation mode: once, `sudo automationmodetool enable-automationmode-without-authentication`. They launch the
app with the question whether to keep the Pi servers running stopped (`-askToKeepPiRunning NO`, in the arguments
domain), so no test waits on it, but for the one that answers it ("In the background"), and put back the dev app's user
defaults its runs write (`UITests/Support/KeptDefaults.swift`: the menu bar item's visibility and place, the question's
answer, the switches' choices). The page's side of the bridge is tested in Pi Roam's browser tests
(`apps/roam/plugins/host-bridge/test/`).

`scripts/test-pikit.sh` runs `swift test` (arguments passed on, `--filter` for one suite) and fails unless Swift
Testing reported a run that passed (its header says why). `scripts/test-scripts.sh` runs the release scripts' tests,
Bash files in `scripts/test/` (one per script), each test in a shell of its own under `scripts/bounded 300`, as many at
a time as the Mac has cores, on fixtures made from Sparkle's package artifact. Each test makes its own fixtures: an app
carries its test's stand-in feed, whose port differs from test to test.

The checks of the sources, which CI's test job runs too:

- **Scripts:** each executable bash script starts `#!/bin/bash`: macOS's bash 3.2, which CI's macOS jobs run them under;
  one that `cd`s unsets `CDPATH` first, as `cd` may print or land in a folder `CDPATH` chose.
  ShellCheck (`.shellcheckrc`; each script in its shebang's dialect, a sourced file in the one its first line names) and
  shfmt (`.editorconfig`'s `[*.sh]`: tabs, indented cases), run from this folder. Locally `brew install shellcheck
  shfmt`; CI pins ShellCheck 0.12.0 and shfmt 3.15.0, and another version may find otherwise. A ShellCheck finding is
  fixed, or, when it is a false positive, disabled on its line with the reason. One exception is file-wide: SC2154 in
  `scripts/test/*.sh`, whose `$scratch`, `$feed`, `$key` and `$dl` are `test/lib.sh`'s, which `test-scripts.sh` sources
  first; ShellCheck checks each file alone.
- **Swift:** swift-format (Xcode's, `.swift-format`: its defaults, tabs, 120 columns, the documentation rules on), over
  `PiKit`, `App`, `UITests`, `AppTests` and `scripts` (its one Swift program, `copy-runtime.swift`).
  `test-pikit.sh` lints with `--strict` before the tests and fails on any finding, as on a lint that cannot run.
  swift-format breaks no comment or string literal: those stay within 120 columns by hand (a comment reflowed, a
  literal split with `+` or a multi-line literal's line continuation), except a string catalog's key, which stays
  whole.

The UI tests also need an awake session (WebKit draws nothing while the Mac is locked) and no other window taking focus;
they need no Screen Recording. Which process macOS asks Accessibility for is not yet known. The tests that hold a key (a
held ⌘R, a held ⌥⌘L: `UITests/Support/HeldKey.swift`) post its repeats themselves, which XCUIAutomation cannot type, and
macOS delivers them only from a runner it trusts with Device Control and Data Access (macOS 27's name for
Accessibility). It keeps that grant for the runner's signature, so sign the runner with your own Apple Development
identity: `Config/UITests.local.xcconfig` (git ignores it) with `DEVELOPMENT_TEAM = <your team>` and
`CODE_SIGN_IDENTITY = Apple Development`, for the UI-test target alone (the app stays ad hoc). Then add
`PiUITests-Runner.app` (in the derived data's `Build/Products/Debug/`) in System Settings › Privacy & Security › Device
Control and Data Access once; a new build keeps the grant. Without it they are skipped, saying so.

How the tests are written (owner, 2026-11-27 and 2026-11-28; the Windows app follows the same rules):

- A behaviour is tested in the lowest layer that can show it: the page's side in Pi Roam's browser tests, the app's
  logic in `PiKit` without the pointer (its windows open briefly), the rest in the UI tests. The window's decisions
  (signing in, covering until `ready`, recovery, the runs) are `PageModel`'s, tested over a stand-in view with no WebKit
  and no window (`PageModelTests`, `SignInGroupTests`); `PiWindowModelTests` keeps what needs WebKit (its navigations,
  the real sign-in scripts, the decider, the dialogs), with the test answering for the page's bridge.
- No unit test waits for WebKit to paint: what the app draws, and Pi Roam's real page bridge saying `ready` once a frame
  is on screen, are the UI tests' (`testThePageLoadsThroughTheSocketAndReplacesTheCoverOnceReady`,
  `testTheEmptyPartOfTheTopBarDragsTheWindowAndThePagesControlsThereDoNot`).
- No test modes: tests use only what a person or the platform has (user defaults, system settings, put back
  afterwards).
- Tests read what the page shows through accessibility, and use real input.
- A stand-in Pi (`TestPi.swift`) acts as a Pi from outside: it answers the command channel, Pi Roam's sign-in and the
  page's documents.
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
- Every rule is mutation-checked: undo it, and a test must fail (`apps/roam/docs/testing.md`, rule 12).

## Performance

```sh
xcodebuild test -scheme Pi -testPlan Performance -derivedDataPath build/apptests   # launch time and memory of build/Pi Roam Dev.app (else TEST_RUNNER_PI_APP=<app>)
```

It needs `build/Pi Roam Dev.app` (`scripts/package-app.sh`) or the app `TEST_RUNNER_PI_APP` names, and an idle Mac. The plan
runs only `testLaunchPerformance()` of `AppTests/LaunchTests.swift`, which says how it runs; the `PackagedApp` plan
runs the two start tests beside it. XCTest prints each metric's average, relative standard deviation and values over 5
launches that attach to a running Pi: `Duration (ApplicationFirstFramePresentationResponsive)` ends when the app
answers events, before the page is shown; `Memory Physical` and `Memory Peak Physical` (kB) are the app's process
alone, read as the page is first shown, not once settled. The page's memory (WebKit's processes) is not measured here.
Until the page-shown signpost comes, the start test prints one page-shown time for a launch that attaches.

## Package

```sh
scripts/package-app.sh                 # build/Pi Roam Dev.app as it ships: build, payload, unsigned app, signed, smoke test
scripts/dmg.sh "build/Pi Roam Dev.app"  # build/dist/Pi-Roam-Dev.dmg of the signed app (volume "Pi Roam Dev"), at most 150 MB
PI_VARIANT=public scripts/package-app.sh   # build/Pi Roam.app, the public variant (dmg.sh: build/dist/Pi-Roam.dmg)
scripts/nightly-daemons.sh ../../packages/env  # the nightly's pi-env daemons into packages/env/bin, which package-app.sh needs
```

It needs the checkout installed (at the root: `npm ci --ignore-scripts`, then `npm run hydrate:model-data`), Node 26 on
the `PATH`, Xcode (including `ar` and `c++`), perl, jq, unzip, nodejs.org (the official Node archives), the npm registry
(esbuild's packages), GitHub (PatchELF source) and deb.debian.org (libatomic for the Linux Node pieces only;
if the pinned package has left the pool, snapshot.debian.org).
Downloads are kept in `$TMPDIR/pi-roam-pieces-cache/`. It also needs every system's
pi-env daemon in `packages/env/bin/` (`pi-env-<system>/pi-env`, mode 0755): `scripts/nightly-daemons.sh
../../packages/env` puts the latest nightly's there, each piece checked against its manifest. The app ships the pi-env
pieces `pieces:roam:local` makes of them. CI builds them from the commit instead, in the same run (`env-daemons.yml` with
`stamp`, their version `<version>-build.<build>`): no daemon pin moves by hand, and no npm release of pi-env is needed
for the app or dl's pieces.

Signed ad hoc by default. A release signature (ERNDL-1326) comes from two settings with Xcode's names, the Team ID and
the kind of certificate, which `pi-roam-mac-release.yml` sets from its `RELEASE_TEAM` and `RELEASE_IDENTITY`
(ERNDL-1089) and a developer puts into `apps/roam-mac/.env` (git ignores it; the environment wins over it, and both set
empty sign ad hoc), exactly so:

```sh
DEVELOPMENT_TEAM=6R72WLY85S
CODE_SIGN_IDENTITY="Developer ID Application"
```

The scripts sign with the one valid identity of that kind whose certificate is that team's
(`scripts/signing-identity.sh`), with the hardened runtime and a secure timestamp, and `sign-app.sh` checks each
signature it made (the team, the hardened runtime, the timestamp, the entitlements). Only these scripts sign a release;
Xcode's own builds stay ad hoc without the hardened runtime (ERNDL-1326, decision 1). The app's entitlements
(`App/Pi.entitlements`) are the camera and the microphone, which the hardened runtime refuses without them, and Apple
events, contacts, calendars (and reminders), photos and location, for the programs the agents run in the Pi's shell, which
the system attributes to the app (their usage strings are in `Config/App.xcconfig`); Node's
(`scripts/pins/node.entitlements`) are V8's JIT. Notarizing and stapling are CI's (ERNDL-1089). A release also needs the
update channel in the environment, `PI_FEED_URL` and `PI_SPARKLE_PUBLIC_KEY`, for the build, which puts them into the
app, and for the signature, which checks them ("Updates").

The app carries its own Node and this commit's Pi Roam (ERNDL-1375) in `Contents/Resources/runtime/`. `package-app.sh`
builds this commit's Pi Roam, then runs four scripts, one per step of CI's jobs (ERNDL-1089), then the `PackagedApp`
test plan ("Starting the Pi", below):

- `npm run pieces:roam:local` (`apps/roam/scripts/install-pieces.ts`) builds Pi Roam as CI's `build-pi-roam` job does, into
  a temporary folder: the pieces of the command-line install and their manifest (`apps/roam/docs/install.md`, "The
  pieces"), the Pi Roam piece from `release:roam:local` built by the pinned Node. Not its trial, which runs Pi Roam's
  release test against the pieces (`npm run pieces:roam:trial`, CI's `build-pi-roam`). It makes every platform's pieces,
  about 390 MB, where the app takes three kinds.
- `scripts/payload.sh <build>` assembles the payload from it, each piece checked against the manifest first: Node
  v26.15.1 of the darwin-arm64 Node piece (the official build, checked against `scripts/pins/pins.env`) with its own npm
  (`node/lib/node_modules/npm`, which Pi Roam installs plugins with); the Pi Roam piece's `node_modules` (Pi Roam, its
  dependencies, esbuild) with its links replaced by what they name, every pi-env piece's daemon and the Node piece's
  esbuild; and `build.json`, which build this is.
- `scripts/build-app.sh` makes the Release app of the variant `PI_VARIANT` names (dev by default, "Variants"), in
  derived data of that variant's own (`build/dd-<variant>`), without signing it and puts the payload in. `PI_FEED_URL`
  and `PI_SPARKLE_PUBLIC_KEY` in the environment, the update channel's appcast and EdDSA public key, go into its
  `Info.plist`: both, or neither for an app with no updater; one alone fails the build. Its `CFBundleVersion` is the
  commit's committer time in UTC to the minute (`202612100214`), which Sparkle orders builds by; its short version, the
  one people read, Pi Roam's (`apps/roam/package.json`'s `version`, `1.10.0`), which each of its releases raises.
- `scripts/sign-app.sh <app>` signs under the release's signing policy. Before the first signature it checks the app
  against ordinary packaging mistakes: no special file, no link leaving its folder, the update policy, the bundle id,
  the pinned Node, and native code (Mach-O, ELF, PE) only where it belongs (the app's executable, Sparkle, the payload's
  code of `scripts/pins/payload-code.txt`, pi-env's daemons for the other systems). Then it signs from the innermost
  code outwards, writing the payload's `MANIFEST` (each file's sha256 and size) before it seals the app, and checks
  each signature it made. Its header lists every check and step.
- `scripts/smoke-app.sh <app>` checks that the app runs its own Pi: the payload copied with the app's own code and
  checked against every hash, that its npm runs, that Pi Roam starts in a bare environment and signs in, and that a session's worker runs
  the shipped worker bundle with its WebAssembly. It runs the checkout's copy code, test probe and socket client
  (installed, not built), so the checkout must be the app's commit (checked). Its header lists every step.

The Pi never runs from the bundle: `copyRuntime` (`Runtime.swift`) clones the payload into a folder named by its
manifest's sha256 and checks it there. So the payload's Mach-O files stay in `Contents/Resources/runtime/`, against
Apple's placement rules (code in `Contents/MacOS` or `Contents/Helpers`), each signed one by one and never by `--deep`
(owner, ERNDL-1326 decision 5). Notarization accepts them there; should it stop, moving them to `Contents/Helpers/` is
the fallback. A Debug build carries no payload and shows the checkout's Pi Roam, as before.

## Starting the Pi

The packaged app starts the default Pi when none runs (unless the person switched it off), and any other Pi of this
Mac when the person asks for it (owner, ERNDL-1220, reversing "named Pis listed, never started"), and stops one they
switch off (the menu bar item's switches, "The menu bar item"): one start per Pi, an explicit table of its own
(`LocalPiState.swift`, run by `LocalPi.swift`, one per Pi of This Mac by its identity: `LocalPis.swift`) beside the
window's, which it leaves as it is: that table is shared with the Windows app, and a start is the Pi's, which all its
windows share. A Pi of the Radius account is never started by the app; a Debug build starts none (its covers say how to
start one with `pi-roam`).

- **Where the app runs** is the app's own step at launch, before the start (`AppMove.swift`, `AppLocation.swift`,
  `Relaunch.swift`). From a read-only volume (its mounted disk image, or a path macOS translocated it to) it first
  offers to move itself to Applications under its own name (`/Applications/Pi Roam.app`, else
  `~/Applications/Pi Roam.app`; the dev variant's `Pi Roam Dev.app`) and relaunch from there (owner, 2026-12-05): from
  the DMG the runtime is copied across volumes, file by file with every hash checked, where from Applications it is one
  APFS clone (the figures: `AppLocation.swift`). The move copies the app with `ditto`, takes the quarantine off every
  file (else macOS translocates it again), renames it into place (a copy of itself there, the same bundle id, goes to
  the Trash unless it runs; any other app there, another bundle id under its name, is left as it is and stops the move,
  the alert naming it as the Finder does and saying to move it to the Trash or rename it, then open Pi Roam again
  (owner, 2026-12-15); both asked again once the copy is ready), starts it once this one quit and ejects the disk image;
  an app still running a minute after it was to quit is neither relaunched nor ejected. Not Now, or a move that failed
  or stopped, goes on with the start from where the app is; so does a moved app that could not be set to start from
  Applications, which the alert says apart. The two variants, of names and bundle ids of their own, move beside each
  other; p2's `Pi.app` (`com.earendil.pi`) is another app (`AppLocation.move`).
- **When.** The default Pi at launch unless the person left it switched off, and every Pi left switched on at a launch
  at login ("In the background"); any Pi of this Mac when the person asks: a pick of a Pi that does not run (as the
  directory last saw it) in a menu of Pis (the switcher, the Dock's menu, the menu bar item), whose window opens at once
  and shows the start's progress, its switch turned on, or the cover's Start Pi or Try Again. Never by itself later
  (owner, 2026-12-09: over the socket a stop looks like a crash, and a stop must stay a stop): a window restored on a
  stopped Pi offers Start Pi. One at a time per Pi.
- **How.** A running Pi is used as it is, also one an update of the app left on an older build, which the app then
  offers to restart ("Updates"). Otherwise the app copies its own payload (`copyRuntime` into `~/Library/Application
  Support/Pi/runtime/<key>/`, reused while the build is the same; `Current`, backups and pruning are the copies'
  lifecycle, ERNDL-1385), runs the copy's Node once (macOS checks a new executable at its first run), and runs the
  copy's `pi-roam start` (`pi-roam --pi <name> start` for a named Pi), as a person's `pi-roam` starts it. All of a run's
  starts share the one copy. It runs in the login shell's environment (`LoginEnvironment.swift`: the agent's tools find
  what the person's Terminal finds), read while the runtime is copied, with the app's home folder as `HOME`, from the
  home folder; its output, which carries an owner link, is never read. The copy is made once per run and shared with the
  `pi-roam` that lists this Mac's Pis (`RuntimeCopies.swift`). `pi-roam start` waits for a Pi that is starting and
  leaves a supervisor that runs in charge. The supervisor has a session of its own, so the Pi outlives the app's quit;
  the app stops a Pi when the person switches it off or answers Stop as the app quits (`pi-roam [--pi <name>] stop`, at
  most 30 s, after a start or restart under way ended; "In the background", below). Every program it runs is bounded, in
  a process group of its own that a deadline ends whole (`ChildProcess.swift`).
- **What the window shows.** While it waits for the Pi, its cover says the step (moving, setting up, starting); a failed
  start says why (the app's own reasons in its words, details in its log; `pi-roam`'s last line as it said it), with Try
  Again, and Show Log for the log that line names (the app hardcodes no path of the Pi's files); a Pi that does not
  answer gets Start Pi. A named Pi's cover, before any start of it, says what the directory says of it (stopped, with
  Start Pi). A start that ended ends the windows' wait for the Pi at once (that wait's second counts no more).
- **Pi Roam's own addresses.** The window signs in under Pi Roam's prefix (`/_pi-roam/signed-in`, a Radius Pi's
  `/_pi-roam/sign-in/radius/`; an owner link's token goes to the link's own address). Pi Roam serves its routes under
  the old prefix `/_p4/` too (`apps/roam/docs/install.md`, "Open"): the app takes an owner link under either prefix
  (`CommandChannel.swift`) and keeps no route under either as the window's (`PageRoute.swift`).

`AppTests/LaunchTests.swift` checks it end to end on the packaged app (the `PackagedApp` test plan, which
`package-app.sh` runs; it takes the screen, as the UI tests do): launched in a home of its own,
`/private/tmp/pi-roam-app-XXXX` (`CFFIXED_USER_HOME`), whose default Pi is the one it starts, the app copies its runtime
into that home, starts Pi Roam from the copy and shows the page; the Pi outlives its ⌘Q; the next launch uses it (its log
says it attached). It prints how long each step took. A second case starts a named Pi: a Pi `dev` of that home, started
once and stopped, picked in the menu bar item's menu, opens its window at once, starts from the copy and shows its page
(it prints how long). Both launch the app with the question whether to keep the Pi servers running stopped
(`-askToKeepPiRunning NO`, the arguments domain), so ⌘Q quits at once, the Pis kept running, and nothing registers a
login item. When the test ends, also when its run is interrupted or killed, a wrapper kills that home's own processes
(the app, the Pi running from the copy) and removes it (`AppTests/Support/PackagedApp.swift`); it keeps the home, and
the test fails, when a launch under way never brought its app or the lookup of the processes failed, as they may still
come or run. It refuses to run while another app with the bundle id of the app under test runs (a Debug build, another
packaged one): the launch would end it or fail. XCTest points the app's `DYLD_FRAMEWORK_PATH` and `DYLD_LIBRARY_PATH` at
the test products, which an ad hoc app without the hardened runtime honours: the test empties both, and runs in derived
data of its own (`build/apptests`), with no Debug products. A window off screen (another app in full screen) shows no
page, as WebKit draws nothing there: the wait fails, with the app's log, the Pi's server log and a screenshot attached.

## Variants

The app comes in two variants, side by side on one Mac, each defined once, in `Config/App.xcconfig`
(`PI_PRODUCT_NAME_<variant>`, `PI_BUNDLE_ID_<variant>`, `PI_APP_ICON_<variant>`), which the build and the scripts
(`scripts/variant.sh`) read:

| | dev | public |
| -- | -- | -- |
| App | `Pi Roam Dev.app`, named "Pi Roam Dev" | `Pi Roam.app`, named "Pi Roam" |
| Bundle id and URL scheme | `com.earendil.pi-roam.dev` | `com.earendil.pi-roam` |
| Icon | `App/AppIconDev.icon`: the Pi logo in colourless glass | `App/AppIcon.icon`: the Pi logo in colour |
| Files (CI, dl) | `Pi-Roam-Dev.dmg`, `Pi-Roam-Dev-<version>.dmg` | `Pi-Roam.dmg`, `Pi-Roam-<version>.dmg` |
| dl.earendil.com app and channels | `pi-roam-mac-dev`: `nightly`, `test` | `pi-roam-mac`: `stable` |
| Command-line install's channel on dl (`pi-roam`) | `nightly` | `stable` |
| GitHub environment (its Sparkle key) | `pi-roam-mac-dev-release`, no reviewers | `pi-roam-mac-release`, its reviewers approve `publish-app` and `publish-cli` together |
| Sparkle key pair | its own | its own |

Both variants run the same Pis, Pi Roam's own on this Mac, as `pi-roam` in Terminal does: by name (`pi-roam
[--pi <name>]`, listed with `pi-roam list --json`), their data in `~/Library/Application Support/Pi/pis`, their config
and plugins in `~/.config/pi`, the default Pi on 8799. They share the runtime copies too
(`~/Library/Application Support/Pi/runtime/<key>/`): each build is copied under the hash of its manifest, and nothing
removes a copy but the staging folders of a crashed one, under the copies' lock (`Runtime.swift`), so neither app takes
away the copy the other's Pi runs from (pruning, ERNDL-1385, is to keep every copy a running Pi uses). With both apps
open, a Pi runs once: the app that finds it running uses it as it is (its start's `ask`, `LocalPi.swift`), whichever
app or command started it, whatever build it runs from; a stop from either app (its switch, or Stop as it quits) stops
it for both, and the other's windows wait for it as for any Pi that went away. Each app keeps its own user defaults
(its bundle id's): which Pis it switched on, its windows, its menu bar item.

**For testers of the earlier dev app** (`Pi Roam.app` with the bundle id `com.earendil.pi.dev`, updating from
`https://dl.earendil.com/pi-mac-dev/nightly`): it gets no update to either variant, as Sparkle updates an app only
from its own feed to its own bundle id. Install Pi Roam Dev fresh from its channel's DMG, then move the old app to the
Trash. Its Pis are the new apps' Pis too (`~/Library/Application Support/Pi/pis`, their config in `~/.config/pi`):
nothing to move.

The app names itself by its display name wherever it says its own name (`AppName.swift`, read once): About, Quit,
Allow … to Open at Login…, the menu bar item's VoiceOver name, the move to Applications' alerts and the update reminder
("Quit Pi Roam Dev" in the dev app), the string catalog's keys holding `%@` for it.

Every local build is the dev variant: Xcode's, `make`'s, the tests'. A script builds, signs or checks the variant
`PI_VARIANT` names (`dev`, the default, or `public`), `xcodebuild` builds it with `PI_VARIANT=public`. The tests' targets
are the dev app's (`com.earendil.pi-roam.dev.apptests`, `com.earendil.pi-roam.dev.uitests`). Both variants have Pi
Roam's version (`apps/roam/package.json`) as their short version, and the commit's minute as `CFBundleVersion`. The
workflow keeps each variant's dl app, environment and Sparkle public key (`DEV_*`, `PUBLIC_*`), and the signing
environment both share (`SIGNING_ENVIRONMENT`, `pi-roam-mac-signing`), which `scripts/release-keys.sh` reads too. p2's
`Pi.app` (`com.earendil.pi`, installed as "Pi Classic") is another app to both.

## CI

One workflow, `.github/workflows/pi-roam-mac-release.yml` (ERNDL-1089), tests, builds and checks the app for a commit,
and on main signs and publishes it. Its header lists the jobs and what each does; the decisions behind them:

- A run builds one commit: its dispatch's `ref` (a commit, a branch such as `stable`, a release tag), else its own,
  which for a run on main is main's head; `plan` resolves it and every job checks it out. The commit must hold this
  release setup (`scripts/variant.sh`): `plan` refuses an older one, which could not build the variants. The run
  itself stays on the ref it was started on, main for a publish: dl takes a publish only from this workflow on main.
- The channel picks the variant: `stable` the public app, `nightly` and `test` the dev app; a run that publishes
  nothing builds the dev app.
- A run publishes its commit only when main holds it (on every channel: a `stable` branch or a tag must name a commit of
  main), `plan` finds it newer than the channel's build (git's history and the version, `scripts/channel.sh`) and
  `ci.yml` passed for it (`ci.yml` runs on pushes to main and to tags `v*.*.*`; a commit with still no run of it after 3
  minutes, the wait for a dispatch right after a push, fails a dispatch's `plan` and has a scheduled run publish
  nothing): a red `ci.yml` means no build that night, and no older commit is signed in its place (owner, 2026-12-08). A
  channel with no build yet takes any commit. `plan` asks before anything is built, so no notarization is spent on a
  build no one gets (owner, 2026-12-10); a scheduled run that publishes nothing builds nothing.
- pi-ai's model data is gitignored and fetched from catalogs upstream that change by the hour and sometimes refuse a
  request (an HTTP 429 failed a run's test). `model-data` fetches it once, so the run builds and tests one snapshot, and
  one refusal costs a retry, not the run.
- The app and the command-line install ship one build, `build-pi-roam`'s (`apps/roam/docs/install.md`, "The build"), and
  Pi Roam's release test runs once, in its trial, against the pieces this run ships. The npm form is tested where it is
  published (`build-binaries.yml`).
- `verify` checks the DMG that ships and the app copied out of it: what it checks is what people install.
  `verify-ad-hoc` is a job of its own rather than a mode of `verify`, so each reads straight through and no job
  without keys waits for one with keys.
- Neither publish waits for the other, but both wait for `verify`: GitHub asks for approval when a job of a protected
  environment is about to start, and approves every job waiting for that environment at once, so a stable run asks
  once, right before it publishes. `publish-cli` waits for the app's checks only for that, until the command line has a
  workflow of its own. Each asks its channel again under that channel's lock (one publish per dl app and channel at a
  time, never cut off, as dl's guarantees assume).
- Timeouts are 20 minutes, a few times each job's usual time: `sign` and `publish-app` 45 (notarization's waits, the
  deltas; each of `sign`'s two submissions waits at most 18 minutes, `NOTARIZE_WAIT_SECONDS`), `plan` 50 (it waits up
  to 45 for `ci.yml`).

A `nightly` or `stable` run that publishes puts the pieces on the same channel of dl's `pi-roam`, the command-line
install's; a `test` dispatch publishes none of them (`pi-roam` has no `test` channel), and the tar stays an artifact
of about 390 MB for 30 days.

The nightly schedule, pull requests and pushes are paused; the workflow runs only when dispatched:

```sh
gh workflow run pi-roam-mac-release.yml --ref main -f channel=test                  # main's head to the test channel
gh workflow run pi-roam-mac-release.yml --ref main -f channel=stable -f ref=stable  # branch stable's commit to stable
gh workflow run pi-roam-mac-release.yml --ref <branch or tag>                        # builds and checks that ref, ad hoc
```

Only main signs and publishes. When `plan` publishes nothing because `ci.yml` failed for the commit, make `ci.yml`
green for it first (`gh run rerun <id> --failed` for a flaky test, a fix for a real failure); then rerun the run if it
is the same commit, or start a new run if it is a newer one. `channel=test` is no dry run: it signs, notarizes and
publishes to the `test` channel; `channel=nightly` ships to the installed nightlies, `channel=stable` to the installed
public apps. A `stable` run stops once, after `verify`: approve it on the run's page (Review deployments ›
`pi-roam-mac-release`), which starts `publish-app` and `publish-cli` together. Re-enabled, the schedule publishes main's
head as the nightly, unattended: the dev and the signing environment have no reviewers.

Only `sign`, `publish-app` and `publish-cli` hold keys, and only when `plan` says the run publishes, each in an
environment deploying from main only. `sign` runs in the signing environment, `pi-roam-mac-signing`, which holds the
certificate and the notary key of both variants and has no reviewers: a signed build stays a run artifact until it is
published, and installed apps only get published builds (the job makes no deployment record either: `deployment:
false`). `publish-app` and `publish-cli` run in the variant's environment, which holds its Sparkle key alone:
`publish-app` holds that key and GitHub's OIDC tokens for dl, `publish-cli` those tokens alone (dl requires the token's
`environment` claim). They run only Apple's and Sparkle's tools and the checkout's scripts, nothing of the app; the
scripts and the code they sign are one commit. The team and the kind of certificate are the workflow's (`RELEASE_TEAM`,
`RELEASE_IDENTITY`), so changing an environment alone cannot change what is signed. dl.earendil.com takes a variant's
channels only from a run of `pi-roam-mac-release.yml` on main in that variant's environment, and `pi-roam`'s `nightly`
only from one in the dev variant's, its `stable` only from one in the public variant's (earendil-pkg's
`src/dl/config.ts`): GitHub's token names the run's top-level workflow, so a publish reached from any other workflow is
refused, and the file keeps its name.

`scripts/release-keys.sh` uploads those keys, each checked first: `signing <command>` the certificate and the notary
key to the signing environment, once for both variants, `dev|public <command>` a variant's Sparkle key to its
environment. A certificate or notary command for a variant and a Sparkle command for `signing` are refused, so no key
lands in an environment whose jobs do not use it. No key goes to an environment that does not deploy from the branch
`main` only (the public one with a required reviewer) either: GitHub creates an environment a job names unprotected,
and its secrets would then reach a run of any branch.

- `signing`, the certificate, one of two ways. The identity CI signs with (Earendil Works GmbH's, `6R72WLY85S`) is
  already in the login keychain of whoever signs locally: `upload-keychain-certificate` uploads it, checked as below
  (exactly one valid identity of the workflow's team and kind, issued by Apple's Developer ID G2 intermediate), its key
  taken out of `security export`'s export of the keychain's identities, which macOS asks the person to allow. A new
  certificate instead: `request-certificate` makes the signing key and a CSR to upload to Apple; `upload-certificate
  <file.cer>` checks Apple's certificate against that key, the workflow's team and kind, and Apple's Developer ID G2
  intermediate (its chain to the Apple roots macOS trusts), uploads both, imports them into the login keychain (the
  backup, and local release signing through `.env`), warns unless local signing then finds exactly that one identity
  (after a renewal the old certificate is there too: delete it) and deletes the pending key. An identity in the login
  keychain already (an earlier upload of it) is not imported again; a failed import only warns, and keeps the pending
  key, then the only copy of the private key outside GitHub.
- `signing upload-notary-key <AuthKey_ID.p8> <issuer ID>` uploads an App Store Connect API key once notarytool accepted
  it.
- `dev|public make-sparkle-key` makes the variant's Sparkle key pair in the login keychain (its account the variant's
  dl app), uploads the private key and prints the public key, for the workflow's `<VARIANT>_SPARKLE_PUBLIC_KEY`; the
  private key goes into a password manager. It refuses while the account has a key or the workflow trusts one.
- `dev|public upload-sparkle-key` uploads the variant's Sparkle key in the login keychain, only when its public key is
  the workflow's. It never makes one: a new key would stop the installed apps' updates.
- `create-environment` creates or sets the environment to deploy from the branch policy `main` only, keeping the
  reviewers it has; the public variant's also gets the signed-in `gh` user as its required reviewer (self-review
  allowed, so one person can approve their own run). Another branch or tag policy (a tag named `main` too) fails, to be
  removed in the repository's Settings › Environments. More reviewers are added there too: `pi-roam-mac-release` ›
  Required reviewers. `status` lists which secrets are uploaded and when, never their values, and the environment's
  protection rules: its reviewers and its branch policy.

The signing environment, set up once, before a workflow that signs in it reaches main:

```sh
scripts/release-keys.sh signing create-environment
scripts/release-keys.sh signing upload-keychain-certificate   # or request-certificate, then upload-certificate
scripts/release-keys.sh signing upload-notary-key <AuthKey_ID.p8> <issuer ID>   # the .p8 from its backup
scripts/release-keys.sh signing status
```

Until a variant's key pair is made, the workflow holds a placeholder for its public key, and `plan` fails a run that
would publish that variant.

Run it yourself in a terminal, not through an agent: the keys go from files and the keychain straight into `gh secret
set`, never to the output. Its header lists the commands.

The app moves between the jobs as `scripts/app-zip.sh`'s zip, checked by its sha256 and its names (all inside the
variant's app, `Pi Roam Dev.app/`) before it is unpacked into a fresh folder; Pi Roam's build as `pi-roam-build.tar`,
which `build-app` and `publish-cli` check the same way with `scripts/unpack-build.sh` (only the manifest and its pieces,
no link); the signing keychain is `scripts/keychain.sh`'s. A run leaves `pi-roam-build.tar` (30 days when it publishes,
else 7), `<file name>-unsigned.zip` (`Pi-Roam-Dev-unsigned.zip`, 7 days) and `pi-roam-model-data` (3 days); a run that
signs also `<file name>.dmg` (30 days) and `Pi-contents` (90 days); every run `build-daemons`' `pi-env-*` daemons (the
repository's default retention), which `build-pi-roam` takes. The files have no space in their names, unlike the app: dl
takes none (earendil-pkg's `src/dl/names.ts`), and one name serves the build, CI and dl.

### The contents report

The signing policy decides what ships; the contents report says what it holds, file by file, and what changed since
the channel's current build (`scripts/contents.sh`, ERNDL-1089). `verify` writes it for the signed app it copied out of
the DMG (`Pi-contents`, kept 90 days) and shows it in the job's summary: every file and link with its size, mode and
sha256 (`files.tsv`), every package of the payload with its version (`packages.tsv`), the code `sign-app.sh` signs
with its architectures, identifier, team and entitlements (`code.tsv`), and the totals of each part (`summary.md`). Its
diff compares with the report of the run that published the channel's current build, which the channel names (`run`
in its JSON): the parts' sizes, the packages added, removed or at another version, the code whose signature changed,
and the files added and removed. It never fails the job: sizes are tracked, not limited (owner, 2026-12-12), and the
DMG's 150 MB is `dmg.sh`'s and `verify`'s.

There is no secret scan of the app (owner, 2026-12-10): what it holds comes from the repository, which GitHub's secret
scanning covers, and from npm, which is public; the build job has no secret.

To report on a local build: `scripts/contents.sh "build/Pi Roam Dev.app" build/dist/Pi-Roam-Dev.dmg
https://dl.earendil.com/pi-roam-mac-dev/nightly <folder>` (the diff needs `gh`'s sign-in). A channel with no build yet
gives a report without a diff.

## Updates

A packaged build with a feed updates itself through Sparkle 2.10.1 (ERNDL-1383; the macOS part of the Updater is
ERNDL-1218). It checks the channel's signed appcast (`https://dl.earendil.com/<dl app>/<channel>/appcast.xml`, the
variant's app and channel, ERNDL-1608) every 4 hours and at launch when the last check is older, and downloads in the
background. The updater starts once the app stays where it is: after the move to Applications was offered (not from the
read-only disk image, where Sparkle cannot replace the app, yet a failed check counts as its last).

- **Check for Updates…** follows **About Pi Roam** in the app menu, and is in the menu bar item's menu too (both places:
  the item may be hidden; from there the app comes forward first, so Sparkle's window is not behind another app's).
  While a downloaded update waits, **Restart to Update**, in both menus, installs it and opens Pi Roam again; Sparkle
  checks no more until then.
- **Quit** installs a waiting update too, but does not open Pi Roam again; the Pi server runs on, on the old
  version (below).
- **The Pi server after an update:** Sparkle replaces the app and leaves the Pi running from the runtime copy before it,
  so a session is never cut off unasked. When the relaunched app finds a running Pi, the default one or any other the
  directory of Pis lists, it compares builds: the program of the server's process (`proc_pidpath`; so a server of any
  earlier version is told) lies in one of the app's copies, whose `build.json` says when its commit was made. Older than
  the bundle's, the Pi is `outdated`: the app asks once per launch, for all of them, "Restart Pi to finish updating?",
  **Restart Now** or **Later** (`ServerUpdate.swift`), and both menus have **Restart Pi to Update** while one is. A
  restart is the new copy's `pi-roam restart --replacing <the server's pid>`, once the copy is made and its Node ran,
  and only if an older build still runs then; one that fails and leaves the old server running leaves the Pi outdated,
  its reason in the app's log. Never offered for a Pi Roam the app did not start (the command-line install, a checkout),
  nor to an older build. Waiting for running commands, the backup and the rollback are ERNDL-1385's.
- **The reminder:** an update that has waited a week (Sparkle's impatient interval, counted from the moment it became
  ready) brings an alert, "An update is ready. Restart Pi Roam to update?", with **Restart to Update** (Return) and
  **Later** (Escape), only while Pi Roam is the active app, never over another app's windows and with no Dock bounce;
  again a week after each answer, counted from the moment it was given (owner, 2026-12-08). The alert blocks nothing:
  it is a window of its own over Pi Roam's windows, no modal session, hidden while another app is active, and it goes
  away, or is never shown, if its update does. Another update replaces the waiting one, its question too, and gets its
  own week. The week counts while the app runs: Sparkle's installer installs the update whenever the app ends, so no
  update waits across a launch.
- **An installed app keeps its name:** an update installs the new build where the app is, under the name it has there
  (Sparkle finds the app in the update by its bundle id, `Autoupdate/SUInstaller.m`), also one the person renamed.
  Sparkle's renaming of an installed app (`SPARKLE_NORMALIZE_INSTALLED_APPLICATION_NAME`) is a setting of Sparkle's
  own build, off in the framework the app embeds, with no Info.plist key. The app's menu bar name is the build's all the
  same; the Finder shows the file's name.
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

CI's publish-app job (ERNDL-1384) puts a verified DMG on its channel on dl.earendil.com (ERNDL-1608): the dev app's
`pi-roam-mac-dev` has `nightly`, which installed nightlies follow, and `test`, to try a change to publishing, or an
update end to end, first; the public app's `pi-roam-mac` has `stable`. A channel holds its feed
(`<channel>/appcast.xml`) and its files (`<channel>/files/`), and answers its current build as JSON (`<channel>`). The
job starts in the variant's environment once `verify` passed (on `stable` once a reviewer approved it, together with
`publish-cli`), holds the variant's Sparkle key and its OIDC tokens for dl, nothing else, and runs:

- `scripts/sparkle-tools.sh`: Sparkle's command-line tools of the version the app embeds, from Sparkle's Swift package
  artifact checked against the sha256 in `scripts/pins/pins.env` (one version with `PiKit/Package.swift`);
- `scripts/appcast.sh`: reads the channel's feed, which must be in the state the job found the channel in, checks its
  signature and every build it lists, downloads the DMGs of the 3 newest and checks each against its item, and refuses a
  build not newer than those, following another feed or for another minimum macOS (Sparkle would then keep the older
  macOS's builds as a branch of its own and make their deltas again: raising the deployment target needs its own change
  there). It makes a delta from each of the 3 newest builds to the new app with Sparkle's BinaryDelta, 2 at a time, then
  Sparkle's `generate_appcast` writes the new item (its minimum macOS and Apple silicon read from the bundle) with those
  deltas and the signed feed, which keeps the 7 newest versions (owner, 2026-12-08). An installed app more than 3
  builds behind downloads the DMG; Sparkle checks a delta where it is applied, and an app that cannot apply one
  downloads the DMG too. It names a delta after the new app, `Pi Roam Dev<new>-<old>.delta`; dl takes no space in a
  name, so `appcast.sh` renames each `Pi-Roam-Dev<new>-<old>.delta`, its URL in the feed with it, and signs the feed
  again. It checks what that made on its own: the signatures, the other items exactly as listed, exactly one delta
  from each downloaded build. The sizes go to the job's summary. A build is `Pi-Roam-Dev-<version>.dmg` on the
  channel, holding `Pi Roam Dev.app` (the public app's `Pi-Roam-<version>.dmg`, holding `Pi Roam.app`). A channel's
  first build has no feed to read, and gets a feed of one item;
- `scripts/publish-app.sh`: uploads the DMG and the deltas, a file over 64 MiB in parts (no request body may pass the
  `earendil.com` zone's 100 MB; earendil-pkg's README, "Large files, in parts"), then the feed, which moves the channel
  (each request with its own GitHub OIDC token for dl; a 5xx answer is tried again), and checks that the channel serves
  it.

Whether a run publishes is `scripts/channel.sh`'s answer: only a commit ahead of the channel's in git's history whose
version is higher too. `plan` asks before anything is built (only a newer commit is signed), `publish-app`
again once it holds the channel's lock (one publish per dl app and channel at a time), and hands the channel's
version to `appcast.sh`, whose feed must be in that state: a run that another run's publish overtook publishes nothing,
and a re-run of this run after it published fails, for a person to look.

A delta is small only if a build changes no file it need not change: Sparkle compares file by file, and a file with an
extended attribute holding a code signature makes no delta at all (only Mach-O files and bundles are signed, by
`sign-app.sh`). `scripts/test/appcast.sh` runs `appcast.sh` against a stand-in of dl on the loopback
(`scripts/test/stand-in-dl.py`) with the Sparkle tools of PiKit's resolved package; `scripts/test/publish-app.sh` runs
`publish-app.sh` against it, and `scripts/test/publish-cli.sh` runs `publish-cli.sh`, which publishes Pi Roam's pieces
(`publish-cli`), against it too.

## Several Pis

Each window shows one Pi and can be switched to another in place:

- **The directory of Pis** (`PiDirectory.swift`, which the app's delegate owns and the windows read from the
  environment): its sources' Pis (`Pi.swift`: an identity, a state, routes best first), merged by identity. Two sources:
  - This Mac (`ThisMacSource.swift`): `pi-roam list --json` run by the app's `pi-roam` (`PiRoamCommand.swift`: a Release
    app's runtime copy, a Debug build's checkout), its answer read as wire input; the default Pi always listed, the one
    the app starts. Each Pi says the Radius server id it registered as: a running Pi is asked (the Radius plugin's
    command `radius-status`, `RadiusCommands.swift`), the answer kept per data directory in the user defaults
    (`radiusServers`) for the Pi once it stopped; a Pi that says it has none is forgotten, one that cannot say keeps
    what was kept. This source keeps them as it alone knows each Pi's data directory and state. A running Pi is named
    by the name an owner gave it at Radius (Settings → Radius), from the same answer, else by its local name: never
    by the device's host name Radius has while none is given, nor by Radius's copy of the name, which can't tell the
    two apart. The name is kept in memory while the Pi runs and cannot say, dropped once it stops (a stopped Pi is named
    by its local name: it can't be asked whether it was renamed); an older Pi that does not say has none.
  - Radius (`RadiusSource.swift`): the own Pis of the Radius account the default Pi is signed in to, asked of the
    default Pi (`radius-pis`): the app holds no Radius token. Titled by the account's organization, each Pi named by its
    gateway, organization and server id (`Pi.ID.radius`); online running, offline stopped (Radius drops a Pi after 30
    days offline: the app keeps no time of its own), unknown unknown; an online Pi whose page speaks no host bridge (a
    p2 Pi) listed but not showable. The Pis other people share with the account follow, from any organization (a person
    without Pi of their own at Radius gets these alone): each of its organization (its `Pi.ID.radius` carries that
    organization), named "<name> · <organization>" (Radius names no owner, only the Pi and its organization), and opened
    there (`radius-open` with its organization; the account's own open without, as older Pis take none). Signed out, its
    listing offers the default Pi's sign-in; Radius not offering Pi to the account is a listing of its own, and so is a
    default Pi without the Radius commands (an older version of Pi Roam). While the default Pi does not run or starts,
    it stays loading until its first answer, then keeps its Pis in a failed listing.

  A Pi listed by several sources is one Pi, shown in the section of the first source that lists it, named as that source
  says, its routes each source's in turn. Its state is the first source's, unless that source could not tell (unknown,
  not answering) and another saw it run: then it runs (This Mac could not ask a Pi Radius sees online). A Pi This Mac
  lists stopped stays stopped while Radius says online: one Pi can't be both, so the link is stale, and This Mac's word
  holds; Radius offline tells nothing (a Pi runs offline while its remote access is off). A Pi known both on This Mac
  and to Radius is the local Pi: one of the account's own Pis (in its organization, not shared with it) whose server id
  a This Mac Pi has merges into it, which keeps its name and its switch, its socket its first route and Radius its next,
  so the account's own Pis in the Radius section are only other machines' (a stale id at worst shows a Pi twice until it
  runs again); `pi(id)` of its Radius identity finds the local Pi. The server id alone is not enough: Radius keeps one
  unique only within an organization, so a Pi shared with the account from another organization may have the id a This
  Mac Pi registered as in the account's; a Pi makes a new id for any other gateway, organization or account (the Radius
  plugin's `remote.ts`), so the account's own Pi with that id is the same registration. This Mac's listing does not know
  the organization a Pi registered in (`radius-status` names the server id alone), so the link is made from Radius's
  listing: a Pi shared with the account is never This Mac's own, also a This Mac Pi signed in to another account that
  shares it with this one, which stays a Pi of its own, reached through Radius as a Pi shared with this account. A
  window on the local Pi's Radius identity (restored, say) takes the local one, its value rewritten, so it opens through
  the socket and its switcher, start, cover and routes are those of the local Pi; until Radius lists that identity as
  the account's own (a first restore before Radius answered), it waits as a Radius Pi. When the directory refreshes is
  an explicit table (`PiDirectoryState.swift`): nothing before the launch's steps ended (the move to Applications), then
  every source at once; after, the app becoming active, any menu opening (AppKit tells no more than that a menu began
  tracking), the Dock's menu, the end of the app's own start and an ask (`RefreshPisAction` in the environment: a window
  whose Pi stopped answering asks once per wait). One run per source at a time, a request meanwhile one more after it;
  no timer.
- **The window** (`PiWindow.swift`): its value, the window's UUID and its Pi's identity, which SwiftUI restores at
  relaunch; the page of its Pi (`PiPage.swift`) made anew for each Pi it switches to, the page before dropped; the route
  it last showed of each Pi kept in memory, loaded when it comes back; its title the Pi's name, hidden in the bar. A
  page reaches its Pi through the connection of the Pi's best route (`PiConnection.swift`: the command channel for this
  Mac's Pis, Radius for the account's). The app's open windows (`OpenWindows.swift`, values only) and `openPi`
  (`OpenPiAction.swift`) open a Pi in a new window, or bring forward the window showing it.
- **A Radius Pi** opens on its Radius origin (`https://<label>.rdtun.com`) through the default Pi, which holds the
  account's sign-in (`RadiusConnection.swift`); the window's table is the one of a Pi of this Mac (`WindowState.swift`,
  unchanged). Its origin: first the account's Pis (`radius-pis`), as Radius mints a grant and the origin exchanges it
  for a Pi offline too (whose page would then fail and end at the fallback), so only a Pi the account lists `online`
  goes on; then a grant (`radius-open`, for `/`: the app never loads the grant's path; in the Pi's organization unless
  that listing says it is the account's own, which opens without, as older Pis take none, so also for a window restored
  on a shared Pi before the directory listed it) exchanged, without its path and as a tab's own load, for the origin's
  view cookie (`ViewCookie.swift`: an ephemeral session that keeps no cookie, 204 with `Set-Cookie`), which the app puts
  into the Pi's own data store, keyed by its gateway, organization and server id (`PiDataStore.swift`); the grant's
  origin, https (http only on the loopback, for stand-ins), is the Pi's. Its sign-in:
  Pi Roam's `radius` sign-in on that origin (`/_pi-roam/sign-in/radius/`), posted from `/_pi-roam/signed-in` as an
  owner link is (`PageSignIn.redeem`), the sign-in kept and reused as for any Pi: the owner, or on a Pi shared with the
  account the person it is shared with, whom the Pi signs in by their Radius identity while they have a role there
  (checked live with a shared Pi: its grant exchanged, the sign-in's post answered a token). A Pi offline or unknown,
  one the account does not list (or another account signed in now), no grant (signed out, Pi not offered, no such Pi, an
  older default Pi, the default Pi not running) or a refused exchange is a Pi that does not answer: the window waits,
  backing off (`PiWait`, the page model's wait: each ask is two requests to Radius), 5 s, then twice as long each time
  up to a minute, from 5 s again once the Pi answered; it asks nothing while no one can see the window (the app not
  active, or the window minimized), and asks at once, from 5 s again, as the person turns to it (the window becoming
  key, the app active, the window back from the Dock). A Pi of this Mac is asked every second, seen or not. For the
  page's life the view cookie (12 hours) is renewed with a fresh grant every 6 hours, 5 minutes after a failure, on the
  continuous clock, the page never reloaded; a page whose cookie expired all the same is sent by the origin to the
  gateway's `/pi/forward`, which the window cancels and takes as its Pi lost (`PiConnection.loss`,
  `PageNavigation.swift`): it asks for a new grant and signs in again at the route the forward names.
- **Sign In to Radius…** (the menus, the menu bar item, the cover; `BrowserSignIn.swift`) opens no window of the app's:
  the default Pi starts the sign-in the browser's way (`radius-login` with `{"way":"browser"}`,
  `RadiusCommands.swift`) and answers Radius's authorize address (wire input: https, http only on the loopback), which
  the app opens in the person's browser; Radius sends the browser back to the Pi's own callback, which finishes the
  sign-in, and the switcher fills at the directory's next refresh (the app becoming active as the person comes back). A
  sign-in that could not start (the default Pi not running or starting, an older one that refuses the browser's way or
  answers a device code) shows an alert saying why. A second pick while one is under way starts another.
- **The menus**: one SwiftUI view of the Pis (`PiMenuContent.swift`: a section per source, a line while it loads or
  failed, each Pi by name and state, the Pis shared with the Radius account in a section of their own after its own,
  "Shared with you"; Sign In to Radius… while the account is signed out, in the person's browser (above); no Radius
  section while Radius does not offer Pi to the account or the default Pi has no Radius commands; a Pi the app cannot
  show disabled, with a line saying so, its item's subtitle) in the switcher (`PiSwitcher.swift`: a toolbar menu after
  the window buttons and Back and Forward and Home, the window's Pi checked; the page gets it as the region
  `pi-switcher`, its titlebar area after it) and in the Dock's menu (`NSHostingMenu` from the delegate: a pick brings
  forward a window showing the Pi, else opens one). ⌥ held as a Pi is picked opens it in a new window, read from the
  pick's own event (`NSApp.currentEvent`). File › New Window ⌘N (`PiCommands.swift`) opens a window on the front
  window's Pi. Which menu the view fills is a value of its own (`PiMenuContent.Menu`: the switcher, the Dock), which
  says how a Pi's state shows (`PiMenuLabel.Look`). The switcher shows each Pi's dot (`PiStateDot.swift`) before its
  name, solid and told by its colour: green while it runs, also while it starts (then pulsing in the switcher's label,
  steady with Reduce Motion on and in the menu), amber while it does not answer, grey while it is stopped or unknown;
  VoiceOver says its state's words, which tell starting from running. From macOS 27 AppKit hides a menu item's image
  unless the item asks for it (`NSMenuItem.preferredImageVisibility`); the dot asks, through a label styled title and
  icon (measured: without, no dot in any menu). The Dock's menu draws no item's image at all (measured, also asked for):
  it shows each Pi's name alone, with its state as a line under it while it does not run ("Starting…", "Not running",
  "Not answering"; none while it runs or its state is not known, nothing being known to say), and its state's words as
  the item's help, which VoiceOver reads (a tooltip, also for a running Pi). A Pi the app cannot show runs (Radius knows
  its page only while it is online): its line is the one saying so. The menu bar item's menu is AppKit's, its Pis rows
  of their own ("The menu bar item").
- **The cover** of a window waiting for a named Pi says what the directory says of it (`WindowCover.swift`): starting,
  not running, not answering, no longer on this Mac; for a Radius Pi, that the default Pi is signed out of Radius, with
  Sign In to Radius… (in the person's browser), that the Pi is offline, "Waiting for <name>…" while Radius does not know
  its status, or that it isn't in the Radius account (the account answered without it, or no longer has Pi). The default
  Pi's cover says where the app's start of it is, and so does a named Pi's once a start of it was asked; before, a
  stopped named Pi's has Start Pi (a Debug build: the command that starts it, `pi-roam --pi dev`, and Copy).

## Links

A shared Pi's page opens in the browser; the person may choose to open it in the app instead, through a deep link
naming the Pi's id and the page's route. The app is a host: it never resolves the id, it asks the default Pi which Pi
the id names and opens a fresh page of that Pi at the route (design:
https://radius.earendil.com/artifact/01ma7cvk06epqb5yvrparh4jsq). A link either opens its Pi or nothing happens
(owner).

- **What the person sees**: a link that names a Pi brings forward the window already showing that Pi, its page made
  anew at the link's route, or opens a new window at it. Anything else opens no window and shows nothing (no alert, no
  notice), as the link stays open in the browser's tab: Apple's HIG ("Alerts", "Best practices") asks to use alerts
  sparingly and to avoid ones that only inform, and macOS brings the app forward before it sees the URL (Apple's
  "Defining a custom URL scheme for your app": "the system launches your app, if necessary, and brings it to the
  foreground"). With none of the app's windows on screen the app steps back (`NSApp.hide`: macOS activates the app
  before it, the browser); with one on screen, Pi stays in front. What happened is logged (`pis`, "link: ").
- **The costs accepted** (owner): a link to a Pi a window shows reloads that window's page, as a switch to another Pi
  makes a page anew, so the page's unsaved state (a draft not sent, a scroll position) is lost; the app opens a Pi on
  the default Pi's answer with no check of its own, so a link to a p2 Pi opens a window that cannot show its page; with
  Pi's windows on screen, a link that opens nothing leaves Pi in front, not the browser; a launch by a link that opens
  nothing leaves the app running with no window, in the Dock (a click there opens the default window, SwiftUI's own
  reopen).
- **The scheme** is the app's bundle identifier (`com.earendil.pi-roam`, the dev app's `com.earendil.pi-roam.dev`), so
  each variant opens the links of its own scheme, declared in `App/Info.plist`'s `CFBundleURLTypes` as
  `$(PRODUCT_BUNDLE_IDENTIFIER)` (role Editor; Xcode has no `INFOPLIST_KEY_` setting for it). `sign-app.sh` checks the
  bundle id and Sparkle's keys only, so the key passes it as it is.
- **The offer** (planned, not built yet): "Open in Pi" beside a shared Pi's link, made by the Radius shell or by the
  radius plugin's page; either may offer the public app's scheme and the dev app's.
- **The deep link**, the one URL form: `<bundle id>://open/<pi id>/<route>?<query>#<fragment>` (`DeepLink.swift`).
  For example `com.earendil.pi-roam://open/01a27dfb-bc79-7167-abde-65baaf6a6e4f/at/w/ws?app=pi.coding.app` names the
  Pi `01a27dfb-…` (a Radius server id) and the route `/at/w/ws?app=pi.coding.app`; `…://open/<id>` alone is the route
  `/`, `…://open/<id>?app=x` the route `/?app=x`; a fragment is the route's. It names the Pi by its id, not by a link
  to it (owner): the offer knows the Pi's id, while an address for it is a relay's own (a tunnel's host, which another
  relay or a later address replaces), so the app reads no link and the default Pi needs no relay's address book to
  answer. Read as a trust boundary, since any page or app may open it, its components as written (encoded): the scheme
  the bundle id (in any case), the host `open`, no user and no port (the path right after the host, also no empty or
  overflowing port), the first path segment the Pi's id (letters, digits, `.`, `_`, `-`, 1 to 128 characters, so
  nothing percent-encoded), the rest of the path with the query and the fragment the route, as written, the whole URL
  at most 8192 characters. The route must be a page's, its path's segments decoded as the default Pi's router decodes
  them (`%2e` is `.`, `%5Fp4` is `_p4`): none starting `//`, no segment that does not decode (`%FF`) or decodes to a
  `/`, `\` or NUL (which the router refuses), no `.` or `..` segment, and no first segment `_pi-roam` or `_p4`
  (Pi Roam's own); the query and the fragment are the page's. The default Pi refuses the same, and the app checks them
  at its own boundary. Anything else opens nothing.
- **How it comes**: to the app's delegate, not to a window. SwiftUI routes an external URL only to a scene's window
  and makes one when none takes it, which a link that opens nothing must not; so the window group takes no external
  event (`handlesExternalEvents(matching: [])`, `App/PiApp.swift`), and the delegate's `application(_:open:)` (the
  app's `@NSApplicationDelegateAdaptor`, for the app-level events SwiftUI does not cover) hands the URLs to the link
  opener (`LinkOpener.swift`). It opens a Pi through SwiftUI's `openWindow`, as the menu bar item does
  (`OpenPiAction`, `existingOrNew`, the background told first: back into the Dock and forward).
- **When**: one queue, an `AsyncStream` of the URLs that one task drains, so links are handled one at a time in arrival
  order and the latest wins; a link that failed once a later one had come is superseded and leaves the rest to that
  one. A burst of links costs one wake-up per link. Each link waits on state the app has, never on a timer
  (Observation's `Observations` over the models): the launch's end (the directory's table leaves `waiting` exactly
  then), before which nothing acts, a URL that is no deep link neither; while the app's start of the default Pi checks,
  copies, warms or starts (`LocalPiState`), the link waits; then the default Pi is asked on its socket, whatever the
  start's end (`pi-look-up` with `{"pi": <the id>, "route": <the route>}` on its command channel, `PiLookUp.swift`,
  as `radius-open` is run): one started in Terminal meanwhile answers, and the app never starts it for a link.
- **The answers** (wire input; what each means: `apps/roam/docs/radius-sharing.md`, "Which Pi a link opens"): `pi`
  (Radius listed that Pi for the account just now; the answer names the Pi only) opens that Pi at once at the link's
  route, by the identity the Radius source lists (`Pi.ID.radius`), or the Pi of This Mac that registered as it where
  the directory knows it so; a Pi that does not answer, its window says so (its cover). Every other answer
  (`notClaimed`, also for a route that is no page's, another relay's, `unreachable`, `signedOut`), a default Pi that
  does not run, still starts or has no such command, and an answer the app cannot read open nothing: their reason
  (`LinkFailure.swift`, with the relay that answered or why the answer is unreadable) is logged, in one place.
- **The route to the window**: `openWindow` takes only the window's value, a stored format (state restoration keeps
  it), which a route should not enter: it would come back at every relaunch. So the link's page, its Pi and its
  route, waits in the app's open windows under the window's id (`OpenWindows.link(of:)`, a `WindowLink` only that
  window observes, gone with a window that closed first), and the window takes it once (`PiWindow.swift`), only while
  it shows that Pi (or the local identity the Pi's Radius identity resolves to): one for a Pi the window switched away
  from before taking it is dropped. A page not made yet loads the route first; a page there is made anew at it, as for
  a switch to another Pi, the route handed to the new page as it is made (its identity: the Pi and the link's page),
  never read from the window's remembered routes, which the page before writes as it goes. Switching back to that Pi
  later loads the route the window last showed of it, not the link's. A window that then takes the same Pi's local
  identity (the directory found it late) carries the route its page shows, else the one it remembers, to the page it
  makes anew.
- **Never** does a link start, stop, sign in or sign out anything by itself: it opens a window or nothing.

Measured on macOS 27.2.1 (a spike, then the UI tests): a plain `WindowGroup` opens a new window for every URL, also
with one open. With `handlesExternalEvents(matching: [])` on it, a URL with a window open opens no second window, with
none open makes none, and a launch by a URL opens none; the delegate gets each URL, at a launch before
`applicationDidFinishLaunching`. An accessory app activated for a URL became a regular one (its Dock icon shown).

Tested in PiKit: the deep link's form and its route checks (`DeepLinkTests`), the request and the answer's reading
(`PiLookUpTests`), the flow over a stand-in default Pi with the app's side recorded (`LinkOpenerTests`: nothing acts
before the launch's end, a resolved link opens its page at its route, every other opens nothing for its reason, a burst
in arrival order, the superseded ones so said, an opener no one holds gone, each wait driven by the state it waits for),
the link's page waiting for its window and taken only for its Pi (`OpenWindowsTests`), and in a real window
(`PiWindowTests`), a new one loading the route first, one showing the page making it anew at the route (the route loaded
first, the page before freed), switching back later loading the route last shown, one switched away before taking it
dropping it, one taking its Pi's local identity late carrying the route. In the UI tests, a deep link of the built app's
scheme naming a Pi id no relay knows, opened with Finder in front: with a window open it opens none and Pi stays in
front; with none, and launching the app, it opens none and Pi steps back, Finder in front again, the launched app
running on (`testALinkOfNoPi…`, `testALaunchByALinkOfNoPi…`); a link that resolves needs a Pi of a Radius account, which
the UI tests' Pi Roam server has not. They open the URL with the app under test's bundle
(`NSWorkspace.open(_:withApplicationAt:)`): by the scheme alone (`XCUIApplication.open`), Launch Services started a
second instance of the app, in the person's home (measured); the launch's test then finds the app by its bundle
(`XCUIApplication(url:)`), as an installed copy of the dev app may run beside it with the same bundle id.

## The menu bar item

AppKit's status item and its menu (`MenuBarItem.swift`, ERNDL-1220), laid out as the Wi-Fi menu (owner, 2026-12-18),
its button the Pi logo (`pi.logo`, the template symbol of Home in the bar), named "Pi Roam" for VoiceOver:

```
This Mac
default                                   [switch]
dev                                       [switch]
─────
Radius
Signed in to Radius · <organization>     (signed out: Sign In to Radius… alone)
<the account's Pis>                      (other machines': This Mac's are under This Mac)
Shared with you                          (while others share Pis with the account)
<the Pis shared with the account>        (each "<name> · <its organization>"; offline ones disabled, as own ones)
Sign Out of Radius
─────
Check for Updates…                       (with an updater; Restart to Update while an update waits)
                                         (Restart Pi to Update while a Pi runs an older build than the app's)
─────
Quit Pi Roam                    ⌘Q
```

- **The Pis** are rows (`PiMenuRow.swift`), laid out as Wi-Fi's networks: one height for every row (32 pt, Wi-Fi's), the
  Pi's name (a running Pi of This Mac's the one an owner gave it at Radius, if any: "Several Pis") where the menu's
  titles start, using the row's whole width (checked on screen with long names), and at the trailing side, for a Pi of
  This Mac, a switch, on while the Pi runs, starts or does not answer. No words of the state after the name (owner,
  2026-12-18): while the app's start or stop runs, the switch is disabled, showing where it goes; the state is the row's
  VoiceOver value and its help ("Starting", "Stopping", else the state's words). Only a Pi the app cannot show has a
  line, saying why its row is disabled. A Pi that cannot open is a disabled item, its row greyed in AppKit's colour of a
  disabled item's title (`disabledControlTextColor`; compared on screen on macOS 27: the same in light mode, within 4 %
  in dark mode), highlighted and opened by no one and skipped by the arrow keys (measured): a Pi the app cannot show,
  and a Radius Pi offline (stopped, with no switch), which VoiceOver calls offline. The Dock's menu, which has no
  switches, keeps its line under the name ("Not running" too). A click on a row (on its name, not the switch's area), or
  Return while it is highlighted, brings forward the window showing the Pi, else opens one, the app brought forward (a
  click in the menu bar does not activate it) and back into the Dock from the background; ⌥ opens a new window; a Pi of
  this Mac that does not run is switched on. The switch on starts the Pi as such a pick does, off stops it (`pi-roam
  [--pi <name>] stop`), the choice remembered ("In the background"), and does nothing else: no window opens or comes
  forward, the app is not activated, the Dock stays as it is, and the menu stays open, as Wi-Fi's does after its switch
  (measured), the switch showing the change in place; a click anywhere else on a row, on another item or outside the
  menu closes it, as AppKit's menus do. The switch's area, the switch and the space beside it, is no part of the row's
  click: a click on a disabled switch opens nothing either; while the app's start or stop runs, the switch shows where
  it goes and is disabled. A Debug build starts and stops no Pi: its switches are disabled, their help the command
  (`pi-roam --pi dev`, `pi-roam --pi dev stop`). For VoiceOver a row is a button named after the Pi, its state the
  value, and the switch a switch named after the Pi (`AXSwitch`; measured: a switch with its label hidden is a "toggle
  button" to accessibility, so the row's is represented by one with its label).
- **The default Pi's Radius account** (Radius sign-in is per Pi: other Pis sign in from their window's Settings →
  Radius), read with `radius-status` as the default Pi comes up, as the app becomes active (the person coming back from
  the browser) and as a menu opens (`RadiusAccountSignIn.swift`, its table `RadiusAccountSignInState.swift`): **Sign In
  to Radius…** while it is signed out, a sign-in is under way or it must sign in again, else "Signed in to Radius ·
  <organization>" (disabled; the organization alone), the account's Pis as rows and **Sign Out of
  Radius**; Sign In disabled, not hidden, while the default Pi does not answer or has no Radius commands. Sign In is the
  menus' (`BrowserSignIn.swift`, "Sign In to Radius…" above): the default Pi's sign-in in the person's browser, no
  window of the app's. Sign Out runs `radius-logout` once confirmed (`SignOutAlert.swift`: it disconnects the Pi's
  Radius models, machines and remote access).
- **Check for Updates…**, **Restart to Update** and **Restart Pi to Update** ("Updates"), and **Allow Pi Roam to Open at
  Login…** while macOS waits for the person's approval of the login item (they turned it off in System Settings › Login
  Items, which it opens).
- **Quit Pi Roam** ⌘Q, which asks as the app menu's Quit does ("In the background").

Why AppKit: SwiftUI's menus cannot draw the switches. Measured on macOS 27: `MenuBarExtra` in the menu style and
`NSHostingMenu` turn a switch-styled `Toggle` into a checked item with no view, and split a row's views into items of
their own. So the menu is AppKit's, kept to one file that holds no state: it reads the app's models (the directory, the
starts of this Mac's Pis, the Radius account, the updater, the background) under Observation's tracking and passes the
person's picks on to them. The rows are SwiftUI views hosted as items' views (`NSMenuItem.view`), kept per Pi while the
menu is built anew, as it opens (`menuNeedsUpdate`) and again while it is open whenever what it read changed. The other
items are plain `NSMenuItem`s: `NSHostingMenu` rebuilds all its items on any change of what it shows and drops items it
did not make (measured), so its items and the rows cannot share one menu. AppKit draws no highlight for a view item but
tells the menu's delegate which item it highlights, by the pointer or the arrow keys (`menu(_:willHighlight:)`): the row
draws the highlight itself (`MenuRowHighlight`), as Wi-Fi does: a light rounded fill with the text in its label colour
(`secondarySystemFill`, the system fill nearest Wi-Fi's, compared on screen in light and dark mode: Wi-Fi's darkens by 6
% in light mode and lightens by 12 % in dark mode, this one 8 % in both), where the menu's own items keep AppKit's
accent highlight. AppKit says nothing of its menus' metrics, so the rows' are measured on screen (macOS 27): a standard
item's title starts 16 pt from the menu's edge, its highlight 5 pt; Wi-Fi's rows are 32 pt high, their highlight's
corners about 10 pt round. AppKit sends no action for Return on a view item (measured: the menu stays open) but makes
the highlighted item's view the first responder when it accepts it and passes it the keys (measured), so the row's view
opens its Pi on Return; the item's action is there for VoiceOver's press (`performActionForItem`). ⌥ is read from the
pick's event, else from the keys held as it comes: a row's click is the view's, and the event the app sees may be
another (measured: by the event alone ⌥-click opened no new window). The menu's opening refreshes the directory and
reads the Radius account, as any menu's does: measured, the status item's menu posts
`NSMenu.didBeginTrackingNotification` as it opens.

The person decides whether the item is there: a ⌘-drag out of the menu bar removes it (`behavior = .removalAllowed`,
AppKit then sets `isVisible` to false), **Show in Menu Bar** in the app menu brings it back. Both go through the user
default `showsMenuBarItem` (on by default), which the item follows; `autosaveName` keeps its place. Every item is also
elsewhere (HIG: the system may hide the item, people may remove it): the Pis in the switcher and the Dock's menu (a
pick there switches a Pi on; off is `pi-roam [--pi <name>] stop` in Terminal, or Stop as the app quits), the sign-in in
the default Pi's Settings → Radius, the rest in the app menu (`AppCommands.swift`, `UpdateCommands.swift`), whose Quit
Pi Roam is the app's own (SwiftUI's has no Quit and Keep Windows to keep: measured).

## In the background

The Pis run while the person leaves them switched on (the switches of the menu bar item's rows, `LocalPis.swift`), and
the app's windows closing and its quit leave them running. Each choice is remembered by the Pi's name
(`pisSwitchedOn`): the default Pi is on until the person switches it off, any other Pi off until they switch it on (a
pick that starts it switches it on). An explicit table (`BackgroundState.swift`, run by `Background.swift`) says what
the app does when its last window closes and when the person quits, from whether any Pi of This Mac is on (runs,
starts or does not answer, as the directory last saw it):

- **None on:** closing the last window quits the app, and a quit just quits.
- **Some on:** the app asks "Keep Pi servers running?" ("Your agents keep working, and you can reach your Pis from your
  other devices.", Keep Running or Stop, and AppKit's "Don't ask again" checkbox) when the last window closes and when
  the person quits (Quit Pi Roam, ⌘Q, in the app menu or in the menu bar item's); never for a quit they did
  not choose there (the system's at logout, an update's restart, the move to Applications), which leaves the Pis
  running. **Keep Running** leaves them on: a closed last window leaves the app running with no Dock icon (an
  accessory app, the menu bar item its face), a quit quits. **Stop** stops every Pi of This Mac that runs (`pi-roam
  [--pi <name>] stop`, all at once), then the app quits; it changes no switch, so the next launch starts the default Pi
  again. The checkbox stops the asking (`askToKeepPiRunning`) and remembers the answer (`keepPiServersRunning`), which
  then applies without asking; with the question stopped and no answer kept, the Pis keep running.
- **Back from the background:** a window opening from the menu bar item, or the app opened again (the Dock, Finder,
  Spotlight: `applicationShouldHandleReopen`), brings the Dock icon back first; a reopen with no window is SwiftUI's
  own, which opens the default window (measured: back in the Dock, a window on the default Pi within 0.3 s). Measured:
  its menus are in the menu bar again with the window.
- **The launch** starts the default Pi unless the person left it switched off (its window then says it isn't running,
  with Start Pi); a launch at login starts every Pi left switched on, opens no window and stays in the background, and
  quits when no Pi is left switched on. A Debug build starts and stops no Pi.
- **The login item** (`SMAppService.mainApp`): registered when the person answers Keep Running, unregistered when they
  answer Stop (owner, 2026-12-17): the question is the consent, and the app never registers it unasked. At login the
  app launches with no window and no Dock icon; the launch is told by its Apple event (`keyAELaunchedAsLogInItem`).
  While the item is registered, macOS does not also reopen the app as one that ran at logout
  (`disableRelaunchOnLogin`), a launch that would open the default window.
- **The question** is an alert of its own after the window closed, not a sheet with Cancel on the closing window:
  SwiftUI gives a window no say over its close (its `NSWindow`'s delegate is SwiftUI's own). It has no modal session
  (`AlertWindow.swift`), so the app's work goes on while it is open.
- **The launch window** is SwiftUI's own (the default window, or the windows it restored); at a launch by the login
  item the app closes it as the launch ends and leaves the Dock (`closeWindows`, `.accessory`). Measured on macOS 27,
  sampling the app's on-screen windows and activation policy every 2 ms from a launch with the login item's Apple event
  (`NSWorkspace.OpenConfiguration.appleEvent`): no window ever on screen, the app regular (its Dock icon) for about
  0.2 s; the same launch without the event shows its window from about 0.6 s. The app opening the launch window itself
  instead (`.defaultLaunchBehavior(.suppressed)` and `openWindow` at the launch's end) cost the window the menus' keys
  while its page had the focus: ⌘Q and ⌘N did nothing (measured). The menu bar item opens windows through the
  `openWindow` the scenes hand the delegate as they are made (`WindowOpener`, a scene's `onChange(of:initial:)`, which
  runs before the launch ends: measured): AppKit's item has no SwiftUI environment.

The tests never register a login item: PiKit's run the table and the model on stand-in actions
(`StandInBackground.swift`), the UI tests and `LaunchTests` launch the app with the question stopped
(`-askToKeepPiRunning NO`, the arguments domain), and the one UI test that answers it answers Stop (a Debug build stops
no Pi) and puts back the user defaults it wrote.

## This Mac's pi-env

Radius reaches this Mac through `pi-env agent`, a LaunchAgent that `pi-env install` writes, starts and removes. With
the app installed, launchd starts the app's executable with `--pi-env-agent` and the agent's command, which it execs
before anything of the app runs (`PiEnvAgent.swift`): macOS then counts the agent as the app, with the app's
permissions. Info.plist's `PiEnvAgent` tells pi-env that an app can do this. The app does nothing else about the agent
(`packages/env/docs/agent.md`, "Services").

## History: Back, Forward and Home

The bar's first item, after the window buttons and before Home and the switcher, is Back and Forward, as Finder's and
Safari's: one group of two buttons (`PageHistory.swift`, with the History menu; the mouse's side buttons:
`SideButtons.swift`), always shown and disabled where there is nowhere to go. They move the window's page through its
history inside its Pi, the person's Back that a browser's button gives, which Pi Roam's page already follows (an open
sheet closes first): WebKit's back-forward list, one item at a time as WebKit's own Back, but only to a page of the Pi
on its origin now (`PageRoute.isPage`, `PiWindowModel.step`, `go`). Every sign-in leaves `/_pi-roam/signed-in` in the
list, which never says `ready`: Back stops there, as what lies behind is a sign-in before's (a Pi started again on
another port, or a signed-out document that WebKit's back-forward cache would bring back still signed out). Only while
the page is shown: covered (signing in, signed out, the fallback, a new document loading after a Back across documents)
both are disabled. A window switched to another Pi starts its page, and its history, anew: Back never switches Pi.

When they change: WebKit's list is read as it is, but `WebPage.backForwardList` tells no change and makes its items anew
at each read (measured). So the window finds them again at each change of its state (a new document), of the page's
address (a move the page makes inside the document, also one its bridge does not tell), and at each `route` the page
tells: the app names the host bridge's capability `route`, sent at each change of the page's history entry once WebKit's
list has it, so also a traversal (whose address may change before the list) and a move to an entry at the same address
(Back off a sheet), which no address change tells. The window holds its page's model weakly (`WindowPage`,
PiWindow.swift): the view graph keeps a strong one past a switch and a close, and the page before would stay.

- **Home in the bar**, right before the switcher (`HomeControl`, PageHistory.swift): the History menu's Home as a
  button, always shown and disabled as that item is. Its image is the Pi logo, Elanor's monochrome mark (its logos
  package, `sources/pi/mark-monochrome.svg`) as a custom symbol, `pi.logo` in PiKit's asset catalog
  (`PiKit/Sources/Resources/Assets.xcassets`), so the bar tints it as the system's chevrons: the label colour, dimmed
  while disabled, light or dark with the window. Its geometry is the mark's, unchanged; its size puts it 16 points tall
  in the bar, each cell 4 points, so the pixel mark stays sharp (the symbol's file says how it was measured). macOS
  draws it in one glass capsule with the switcher, as it groups adjacent toolbar items, and so it stays (owner,
  2026-12-16; a fixed `ToolbarSpacer` in the navigation area would not part them anyway: measured).
- **The History menu**, as Safari's: Home ⇧⌘H, Back ⌘[ and Forward ⌘] for the window in front. Home shows the Pi's home
  (`/`), as a window switched to the Pi shows it, through the bridge's `navigate`: no reload, a new history entry. Its
  keys are the menu's (SwiftUI's `keyboardShortcut`), which a page cannot keep: WebKit gives a key equivalent the main
  menu has to the menu, never to the page (measured: a page calling `preventDefault` on every Command key never saw
  ⌘[). Each item reads where the window in front can go as a focused value (`historyMoves(of:)`), not by observing the
  page: a menu item observes only as its menu opens, and its key would act on the state it had then (⌘[ after Home did
  nothing until the menu was opened).
- **The mouse's side buttons** over the window and its full-screen bar, the fourth Back, the fifth Forward; the page no
  longer gets them as its own mouse events. SwiftUI has no API for them and no menu item takes them: the app's look at
  the events does (`SideButtons.swift`).
- **The page keeps clear** of the group and of Home as of the switcher (`ToolbarControl.swift`): the regions
  `back-forward` and `home`, the titlebar area after the last control.
- No history menu on a long press yet: Pi Roam's documents are all titled "Pi Roam", so a list of them would say nothing.

## Reload

**View › Reload** (⌘R, `ReloadCommands.swift`) follows a browser's rule: it loads again what is shown, retries on an
error screen, and never signs in or out. What it does is a fact of the window's state (`WindowState.reload`), not a
new event, so the table shared with the Windows app stays as it is:

- **The page shown** (also during a navigation, also shown anyway): WebKit's reload of the current address, in the same
  history entry. The table follows it as any navigation: the new document's commit covers the page until it says
  `ready`. A sign-in instead would leave `/_pi-roam/signed-in` in the history, where Back stops.
- **Covered on the way to the page** (`measuring`, `loading`, before and after the 8 s) **and the fallback**: the
  cover's Reload, a sign-in with the kept sign-in, then the page's route.
- **Waiting for the Pi**: the Pi is asked at once, as the cover's Reload; the window never starts it.
- **Signed out, and while signing in** (`connecting`, `opening`, `checking`, `redeeming`): disabled. Signed out, the
  cover offers Sign in, a browser's Reload of a sign-in page does not sign in either, and the table takes no commit
  there (a reload in place would need a new shared row); signing in, the window is already asking.

The route and the sign-in are kept. ⌘R is the menu's, which a page cannot keep, as the History menu's keys; ⇧⌘R and ⌥⌘R
go to the page (a browser has other commands there). A held ⌘R reloads once (the menu repeats a held key equivalent, and
Reload skips the repeats): a repeat after the reload's commit would find the page covered and sign in. The Windows app
needs nothing new: its F5 and Ctrl+R are WebView2's reload in place.

## Downloads

The page downloads as a browser does (owner, 2026-12-16), into the person's Downloads folder without asking where, as
Safari does by default: a link with `download` clicked in a frame on the Pi's origin (also one the page made and never
put in its document, to a `blob:` or `data:` address: Pi Roam's picture viewers and its keys' export), and a navigation
to an address of the Pi that answers a file to save (`Content-Disposition: attachment`) or one WebKit cannot show
(`PageNavigation.swift`). A download another site's frame asks for is none; a file another site answers stays WebKit's.

- **How** (`Downloads.swift`): SwiftUI's `WebPage` has no download API (the macOS 27.2 SDK), and its own navigation
  delegate takes none of WebKit's downloads, which WebKit then cancels. The app finds the page's `WKWebView` in the
  window, as it does for the keyboard and drags, and puts a delegate of its own in front of `WebPage`'s
  (`Downloads.Taker`), which hands every call on to it through the runtime's forwarding and takes the two download
  calls: WebKit then downloads as Safari does, the name the server, the link's `download` attribute or the address
  gives, a `blob:` or `data:` link read by WebKit, the file quarantined as downloaded. It is put in front as the decider
  decides a download (WebKit reads which calls a delegate answers when it is set), again in front of a delegate
  `WebPage` set anew; with the web view in no window, a download is cancelled. Public API only, but it leans on
  `WebPage` keeping its own delegate on the web view: once `WebPage` has a download API, it goes.
- **Where**: one list for every window, newest first. A file goes into the Downloads folder under the name WebKit
  suggests, made unique as Finder names a second file (`report 2.txt`); a download's progress is published on its file
  for Finder while it runs, its end bounces the Dock's Downloads stack; what a stopped or failed one wrote is removed.
- **The button** (`DownloadsList.swift`): at the trailing end of the window's bar, once the app has a download, the
  page keeping clear of it (the region `downloads`, the titlebar area ending before it). It opens the list in a popover,
  in one window at a time: a row per download with its icon, name and progress, size or end, Stop while it runs, Show
  in Finder once it finished, a double click opening it; Clear takes the downloads that ended out of the list, never
  their files.
- **View › Show Downloads** (⌥⌘L, Safari's) opens the list in the window in front, and reads Hide Downloads while it is
  open there. Disabled while the app has no download. A held ⌥⌘L opens or closes it once.

## Known limits

- A page switched away from ends with its requests to its Pi, each bounded: within 5 s. A silent Pi keeps a model and an
  empty page that long; a Pi that answers its socket but not HTTP keeps its small sign-in page's process (about 30 MB)
  that long. One waiting for another window's sign-in goes at once: the windows of a Pi share one sign-in in flight
  (`SignInGroup.swift`); the page that posts it stays until its post ends.
- A Pi picked in a menu starts when the directory last saw it stopped, not answering or unknown: one stopped in
  Terminal since its last refresh opens on a cover with Start Pi. A switch turned off, and the Stop answer, stop the
  Pi whoever started it (`pi-roam stop`, Terminal's `pi-roam start` too); the Stop answer stops the Pis on as the
  directory last saw them, so one started in Terminal since its last refresh runs on.
- The menu bar item's rows are measured to match AppKit's items and Wi-Fi's rows on macOS 27 (title inset, height,
  highlight); AppKit gives no metrics to follow, so a later macOS that moves its items' titles leaves the rows where
  they are.
- The login launch is told by its Apple event (`keyAELaunchedAsLogInItem`), as Electron and Wails read it for
  `SMAppService.mainApp`; not measured here (it needs a login). A launch at login closes every window SwiftUI opened,
  also ones it restored from a quit that kept them. The Dock icon shows briefly as the app launches at login (about
  0.2 s, measured), until the launch's end takes it away.
- A Radius Pi's cover says only what the directory knew at its last refresh: one that came online shows once the
  window's next ask (within a minute, at once as the person turns to the window) opens it.
- The directory knows a Pi changed only at its refreshes (the app becoming active, a menu opening, its own start, a
  window whose Pi stopped answering): a Pi started or stopped in Terminal while the app stays in front shows at the
  next of them.

- The app reaches a Pi whose socket path (`<data directory>/server.sock`) is at most 252 bytes, the longest a socket
  address on macOS holds (`LocalSocket.swift`); Pi Roam binds a longer one through a short link, which the app does not
  use (`packages/env/docs/paths.md`, "Short links for long socket paths"), and waits for that Pi as for none. A Pi in
  `/Users/<user>/Library/Application Support/Pi/pis/<name>` stays within it while `<user>` and `<name>` take 197
  bytes or fewer together.
- The cover stays until the page says `ready` to the latest `hello` the app sent it (ERNDL-1474, the host bridge's
  spec), showing the window's state as a debug line (`WindowState.swift`; with a loading indicator on the way to the
  page), so the window never shows the page by itself when that never comes: a Pi without the host bridge plugin or
  with one of another version, a server error page, a page whose bridge plugin was removed. After 8 s the cover offers
  Reload and Show anyway (ERNDL-1185, "Recovery"). A crashed page is reloaded once and a lost Pi waited for once; a
  second failure before a page is shown leaves the fallback on the cover, saying what happened, with Reload (and Show
  anyway over a document of the Pi). Its look and its words are proposals until ERNDL-1213.
- The window drags only from the parts of the top bar the page marks for dragging (`--app-region: drag`, as CSS
  `app-region` in Chromium; Pi Roam's top bar marks its own) and only once the page answered that there is no control
  there (it is asked as the pointer moves, and answers within a frame): a press right as the pointer arrives goes to the
  page, and the window does not move. The answer is a frame and its way to the app old: a control the page paints in
  that time under a resting pointer can lose a press to a drag. While the page is covered, the whole bar drags the
  window.
- The toolbar's flexible space, which makes the bar 52 points tall, takes right-clicks across the middle of the bar:
  the page gets no context menu there.
- A navigation the page starts right after a download's click (a second download among them) replaces the download
  if WebKit has not decided it yet, as it replaces any navigation's: a page saves one file per click.
- In full screen, the bar's window lies over the page's top bar: the app passes its presses
  and scrolls on to the page, but neither the pointer's moves (WebKit drops a move made for its window while another
  window is under the pointer), so the page's top bar shows no hover, tooltip or cursor of its own there, nor gestures
  (a pinch, a rotation, a swipe), which AppKit makes for no window of the app's choosing.
- A link received while the app moves itself to Applications is lost with the relaunch.

## How it is built

- `PiKit/`: a Swift package with all the code, its strings and its unit tests, one target (`PiKit`, its files in
  `Sources/`) and its tests (`PiKitTests`, in `Tests/`). Its files are in one level of folders by area: `Window/` (the
  window, its chrome and full screen), `Page/` (the web page: bridge, navigation, sign-in), `Pi/` (which Pi, its runtime
  copy, starting it, talking to it) and `Installation/` (the app's own copy: the move to Applications, the updates),
  with `PiAppDelegate.swift`, the loggers (`Logger+Pi.swift`) and what the app's parts observe (`Observers.swift`) at
  the root. The tests mirror the areas, plus `Support/` (helpers several test files share) and `Scripts/` (tests of
  `scripts/`). The files that need no UI (`SafeAreas.swift`, `WindowState.swift`, `HostBridgeWire.swift`,
  `BridgeOutbox.swift`, `PagePointer.swift`, `PageRoute.swift`, `PageSignIn.swift`, `ChildProcess.swift`,
  `CommandChannel.swift`, `LocalSocket.swift`, `LocalPiState.swift`, `RadiusAccountSignInState.swift`,
  `BackgroundState.swift`, `LoginEnvironment.swift`, `Pi.swift`, `PiConnection.swift`, `PiDataStore.swift`,
  `PiDirectoryState.swift`, `Quarantine.swift`, `AppName.swift`, `RadiusCommands.swift`, `RadiusConnection.swift`,
  `DeepLink.swift`, `LinkFailure.swift`, `PiLookUp.swift`, `Runtime.swift`, `AppLocation.swift`, `Relaunch.swift`,
  `UpdateMachine.swift`, `Logger+Pi.swift`) import no AppKit, WebKit, SwiftUI or Sparkle and stay nonisolated, a rule
  reviews hold. Two import no UI either but are `@MainActor`, the window's actor: `PageModel.swift` (the window's table
  run over a `PageView`: what the window does, testable without WebKit) and `SignInGroup.swift` (a Pi's windows signing
  in); their run's tasks call back into them, which a nonisolated class could not. `PageHost.swift` is the WebKit side
  of the page (the `WebPage`, its navigations mapped to `PageModel`'s events), and `PiWindowModel.swift` composes the
  two and follows the window. The window's states (`WindowState.swift`) are ERNDL-1474's "The window's states" with
  ERNDL-1185's recovery, shared with the Windows app and checked against the traces of
  `apps/roam/plugins/host-bridge/spec/reference-window.ts`; the bridge's wire format is
  `apps/roam/plugins/host-bridge/spec/schemas.ts`, and the unit tests load its conformance cases from
  `apps/roam/plugins/host-bridge/spec/fixture/`, run through `PageModel`. Each file says what it is for in its first
  comment.
- `Pi.xcodeproj`: a thin project with the app target (`App/`: the entry point, the icon and the asset catalog), the
  UI tests (`UITests/`) and the packaged app's tests (`AppTests/`). Swift Package Manager alone builds no app bundle
  and runs no UI tests. Its build settings are all in `Config/*.xcconfig`, its folders are synchronized with the disk,
  so adding a file never changes the project file.
- The bundle identifier is the variant's ("Variants"): `com.earendil.pi-roam.dev` for every local build, so it never
  collides with an installed public app (`com.earendil.pi-roam`) nor with p2's (`com.earendil.pi`).
- Over a full-screen window the bar with the window buttons stays see-through: the page keeps its top bar in the bar's
  row, the app passes the clicks and scrolls there on to the page (`FullScreenClickForwarder.swift`); hiding the bar's
  background is the one use of a macOS internal, a view's class name (`FullScreenBackground.swift`).
