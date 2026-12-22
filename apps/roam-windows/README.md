# Pi Roam for Windows

The Windows app of Pi Roam, named Pi Roam (its window's title, its package's display name; the program stays `Pi.exe`),
and its dev variant, Pi Roam Dev ("Variants", below): a native window that shows a Pi's page, with the system's caption
buttons floating over the page and the page told where they are (its safe areas). The plan and the decisions are in
ERNDL-1085 ("Windows app: skeleton"); it parallels the macOS app (`apps/roam-mac`, ERNDL-1084). C# with WinUI 3
(Windows App SDK 2.7) and WebView2, unpackaged and self-contained, Windows 11 on x64 and ARM64, Release builds with
Native AOT. Builds for people are packed as MSIX from the published app (below, "The package"; ERNDL-1387), and update
themselves through Windows (below, "Updates"; ERNDL-1388).

**The Pi is the default Pi on this PC, else a stand-in.** Once Pi Roam made the default Pi's data directory
(`%LOCALAPPDATA%\Pi\pis\default`: `pi-roam` started it once), the app shows that Pi: it asks the Pi's server for its
origin and owner links over Pi Roam's command channel on Windows, the server's named pipe, and believes an answer only
once the pipe's holder proved it holds the key the server wrote into its data directory (`Pi.Core/LocalPiChannel.cs`;
Pi Roam's `apps/roam/src/local-pipe.ts`, ERNDL-1059); the app never starts or stops that Pi (`pi-roam start` does).
Another Pi on this PC is chosen on the command line as `pi-roam` chooses it: `Pi.exe --pi dev` shows `pi-roam --pi
dev`'s Pi, `Pi.exe --dir <path>` `pi-roam --dir <path>`'s (for a command line `pi-roam` refuses, the window says why in
a dialog and closes; `Pi.Core/PiChoice.cs`), never the stand-in: the window waits for one that isn't running. The
packaged app gets no command line from Start; its app execution alias gives it one: `pi-roam-dev-app --pi dev` (Pi Roam
Dev), `pi-roam-app --pi dev` (Pi Roam). Restart to Update
starts the new version on the same Pi. Without the default Pi, the app shows the host bridge's shared stand-in pages
(`stand-in.html` with `stand-in.js`, and the page with no sign-in, `stand-in-signed-out.html` with
`stand-in-signed-out.js`, from `apps/roam/plugins/host-bridge/spec/fixture/`, ERNDL-1474, section 8, copied into the app's
`StandIn` folder by the build), answered by `Pi/StandInChannel.cs`. The page is Pi Roam's real page bridge in a small
page (the page with no sign-in: Pi Roam's signed-out script): a top bar marked for dragging with a control in it, and
the values it applied. Remote Pis come first (owner, 2026-12-01): the channel to a remote Pi comes beside them as a
window's channel (ERNDL-1088, its Windows part ERNDL-1227; `IPiChannel`: the model of the page knows no other).

**Signing in** is Pi Roam's own (`Pi.Core/PageSignIn.cs`; the window's states in `Pi.Core/WindowState.cs`, shared with
the macOS app on ERNDL-1474): the web view keeps one sign-in per Pi in the origin's storage, as a browser does.
The window opens the Pi's `/_pi-roam/signed-in` under the cover, checks the sign-in kept there, redeems an owner link
from the channel only when none is kept or the Pi refused it, then loads the page's last known route (the Pi's root at
first). A page with no sign-in says so (the host bridge's `signedOut`, capability `signIn`, ERNDL-1474, section 6),
numbered as the app's `hello` it answers and told by number as `ready` is (one answering an older `hello` is a document
before's): Pi Roam's base runs the bridge's signed-out script in every page whose head reads no sign-in, and reloads a
page whose sign-in the server refuses into such a document; the window covers it, signed out, with Sign in, which signs
in as above. The stand-in serves its page with no sign-in whenever no sign-in it gave is on: once a sign out (Pi Roam's
`POST /_pi-roam/sign-out`, which ends the sign-in it names as `Bearer`) ended the last.
The window asks under Pi Roam's prefix (`/_pi-roam/signed-in`); Pi Roam serves its routes under the old prefix `/_p4/`
too (`apps/roam/docs/install.md`, "Open"), so the window takes an owner link under either prefix, posts its token to
the link's own address, and keeps no route under either (`PageSignIn.OwnPrefixes`). The stand-in serves its routes
under `/_pi-roam/` only.

**Recovery** is ERNDL-1185's, in the same table as the macOS app's: the app never ends for a failure of the page or the
Pi. The page's process ended reloads the page in place (never a sign-in); WebView2's browser process ended while the
window can still recover a page or a sign-in under way makes a new web view at once, which goes on where the window's
table left it (`WindowStart`): it loads the page's last route, or signs in again; anywhere else (the fallback, a second
end, signed out, measuring) the web view is noted gone, and the next need makes the new one: the person's Reload or Sign
in, the load once measured; the Pi lost (a load that could not reach it, a document cut off) waits a second and signs in
with the kept sign-in, then loads that route. One recovery between two pages shown: a second failure, a sign-in refused
twice, or a covered page whose fresh `hello` after a failed script failed too shows the fallback, which says what
happened ("The page stopped working.", "Pi isn't reachable.", "Couldn't sign in.", "The page isn't responding.") with
Reload (a sign-in with the kept sign-in, then the route) and, where a document of the Pi is there, Show anyway. A page
that has not said `ready` 8 s after the window began loading (or after a new web view started in it, unless it was slow
already) offers Reload over the cover, and Show anyway where a document of the Pi is there. Show anyway shows the page
as it is, the bridge silent until the page's next `hello` or a new document (ERNDL-1474, section 5). The app has one
window, so no other window shares its sign-in (the macOS app's windows take turns redeeming a link). The page under the
cover is out of a screen reader's reach: the app makes the document `inert` while it is covered, and each new document
starts so (`PageInert.cs`); the element that had the focus when the cover rose gets it back once the page is shown, and
the web view gets the keyboard back (and is in the tab order again) only once the page is inert no more, so a page that
takes the focus at the window's `focus` (Pi Roam's main area) can; a click on the page in the few calls between gives
the web view the focus before the window puts it back in the tab order.

## Build, run and test from a Mac

WinUI 3 builds only on Windows, so you edit on the Mac and the app builds and runs in a Windows 11 VM on the same Mac,
QEMU or Parallels, over SSH (what each VM must provide: the header of `tools/vm`). Windows must be signed in: the app
runs on its desktop.

```sh
tools/vm setup             # once per VM: SSH, .NET 10 and the helpers in C:\Tools (--native-aot: and MSVC)
tools/vm dev               # copy the sources into the VM, build (Debug), start the app on Windows' desktop
tools/vm test              # Pi.Core's unit tests
tools/vm format            # dotnet format in the VM, the C# files it changed copied back (--check: only report)
tools/vm ui-test           # the UI tests (they take the VM's screen)
tools/vm publish           # Release with Native AOT (needs the MSVC Build Tools: tools/vm setup --native-aot)
tools/vm measure win-arm64 # publish, size; time to shown and settled memory, stand-in's page and a blank one
tools/vm package           # publish x64 and ARM64, a test-signed bundle of both, installed (identity features)
tools/vm package-test      # package, then the package's tests (they install and remove it)
tools/vm update-test       # N-1 and N packages with a feed on localhost, then the update tests (they install N-1)
tools/vm package-test --variant public   # the same for Pi Roam (package and update-test take it too; dev by default)
tools/vm shot              # the VM's screen
tools/vm eval 'innerWidth' # JavaScript in the page, over WebView2's DevTools
tools/vm page-shot         # the page's pixels, over WebView2's DevTools
tools/vm input hittest 400,24 70,24   # by hand: what Windows answers there (caption, client, minimize, ...)
```

`tools/vm sync` also copies the fixture's files the projects take (the stand-in, `conformance.json`) to
`C:\dev\roam\plugins\host-bridge\spec\fixture`, beside the app's folder as in the repo. `tools/vm` with no arguments
lists everything; it uses whichever VM runs (`PI_WIN_TARGET=qemu` or `parallels` when both do). SSH commands run in
Windows' service session, where windows are invisible, so the app and the UI tests start in the signed-in user's session
through a one-off scheduled task (`C:\Tools\desktop-run.ps1`). The page's DevTools are opened by WebView2's own
environment variable (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`, set by `tools/vm run`), never by the app, and reached
through an SSH tunnel; any process in the VM can reach that port, which is harmless with the stand-in but gives it the
owner's page, and the sign-in the web view keeps for the Pi (which lasts across runs), once the window shows a real Pi
(ERNDL-1227). Under QEMU, WebView2 renders on the CPU, so numbers need Parallels (with its GPU) or a PC; the flash test,
though, catches more without a GPU (QEMU), where the window's first frames come late.

On a Windows PC, the same from the folder: `dotnet build Pi\Pi.csproj -r win-x64 -p:Platform=x64`, `dotnet test
Pi.Core.Tests`, and with `PI_APP` naming the built `Pi.exe`, `dotnet test Pi.UITests --filter TestCategory!=Package`
on the desktop (the package's tests install and remove packages: `tools/vm package-test`; `tools/vm` passes
`-p:Platform` only to keep the VM's builds apart);
`dotnet publish Pi\Pi.csproj -c Release -r win-x64 -p:Platform=x64` for the Native AOT build (with the MSVC Build
Tools). `Pi.Core` has no Windows dependency, so its tests should run with any .NET 10 SDK (`dotnet test
Pi.Core.Tests`); only Windows ran them so far: the Macs this was built on have no .NET SDK. `global.json` keeps every
command on .NET 10 (the newest 10.0 feature band installed): GitHub's Windows images also carry .NET 11, which `dotnet`
would pick otherwise.

**Formatting:** `dotnet format` (part of the .NET SDK, no other tool) formats the C# by `.editorconfig`: tabs three
columns wide, LF line ends, lines up to 120 columns, as the repo's Biome configuration; it also applies code style and
analyzer fixes of warning severity. Run `tools/vm format` before
committing C# changes (on a Windows PC: `dotnet format Pi.slnx`). It formats in the VM and copies back the files it
changed, except one edited here since it started, which it names. `tools/vm format --check` exits 2 when it would change
something, also for an analyzer warning. dotnet format neither wraps long lines nor comments: wrap them at 120 columns
by hand (no C# file has a longer line; the page, the scripts and the project files still have some). The root `npm run
check` does not cover C#.

## Tests

How the tests are written (owner, 2026-11-27 and 2026-11-28; the macOS app follows the same rules):

- A behaviour is tested in the lowest layer that can show it: the page's side in Pi Roam's browser tests, the app's
  logic in `Pi.Core.Tests` without a screen, the rest in the UI tests.
- No test modes: tests use only what a person or the platform has (WebView2's own environment variables, Windows
  settings, put back afterwards).
- Tests read what the page shows through its DevTools (opened by WebView2's own variable, never by the app) and the
  window, its cover and its buttons through UI Automation; input is real (`SendInput`), and where the window drags comes
  from Windows' own hit test (`WM_NCHITTEST`).
- A stand-in Pi acts as a Pi from outside: it answers the channel and serves the host bridge's shared stand-in pages
  (`Pi/StandInChannel.cs`). The channel to a remote Pi takes its place (ERNDL-1088, ERNDL-1227).
- The flash test reads the window from the screen from the moment it appears, light and dark, every 25 to 40 ms; it
  catches more under QEMU than with a GPU.
- Numbers count only with a GPU: Parallels or a PC.
- Every rule is mutation-checked: undo it, and a test must fail (`apps/roam/docs/testing.md`, rule 9). Since round 7 of
  the migration's review each new or changed rule was, by hand; a systematic run over the two state machines is open
  (ERNDL-1085).

- **`Pi.Core.Tests`** (MSTest): the host bridge's shared conformance cases (`ConformanceTests.cs`: every page message
  read as `conformance.json` expects, and every trace for any host and for the apps run through the model of the page,
  its state machine and the bridge's numbers and scripts), the safe areas and their JSON, the host bridge's messages and
  scripts and from which origin a message is taken, its calls into a web view (`WebViewBridgeTests.cs`: the scripts in
  order, a failure holding up nothing after it, the pointer's latest, the numbers), the Pi the command line chooses
  (`PiChoice`), the app's variant by its package's Name (`AppVariantTests.cs`), the Pi's origin, the pointer the
  page hears of and where the window may drag, the window's caption and what a resize makes anew, when the page is shown
  (the cover: a `ready` to the latest `hello`), where a link goes (only a person opens another app), the window's table
  with its recovery rows (`WindowStateTests.cs`, every row as the shared traces have it), the crash log's line, the
  sign-in's scripts and how DevTools runs them (`PageSignIn.cs`, `PageScript.cs`), and the model of the page driven with
  WebView2's events in their orders (the sign-in: its channel, the sign-in kept checked and reused, an owner link
  redeemed when none is kept or it is refused, a page's `signedOut` from a document of the Pi there, told by number; the
  page's messages, a document a replaced navigation left, a Pi lost and waited for once, a failed script (a fresh
  `hello`, never a sign-in; only a script sent since the latest `hello` counts, and only that `hello` delivered ends its
  retry), a refused load as a lost Pi, the page's process ended (reloaded in place, the route loaded while the sign-in's
  document is still there), the browser gone before or after a failure (the table handed to the next web view, or the
  web view noted gone until the next need), each recovery once until a page is shown, across web views, then the
  fallback; the 8 s and Show anyway, the bridge silent). The model's later work runs on the test's own thread
  (`TestThread.cs`), and its waits (1 s, 5 s, 8 s) on the test's clock (`TestClock.cs`), never waited for with a sleep.
- **`Pi.UITests`** (MSTest with FlaUI and Windows' hit test, on the app `PI_APP` names):
  - unpackaged, the window is named Pi Roam Dev (the dev variant);
  - the page loads and shows the values the app measured; its top bar stays clear of the caption buttons;
  - Windows answers caption only at the pixel the pointer rests on in the page's drag region, once the page answered it
    free; client on the page's control, elsewhere on the bar and below it; minimize, maximize (Snap Layouts) and close
    on the caption buttons; while the cover is up, caption on the whole titlebar area; a click on the control reaches
    the page, a drag on the empty bar moves the window, one from the control does not;
  - the values and the caption follow a resize (also of the height alone), a maximize, a minimize and full screen (F11,
    also with the page focused), and a larger text size (the page's CSS pixels are then not DIPs); none of these changes
    is a `hello`;
  - a frame inside the page gets none of the app's messages and what it posts changes nothing;
  - a reloaded document stays covered until it said ready to its own `hello` (its answers held back and given through
    DevTools, also with the number before and 0); a reload on a route of the page's own shows the page there again (the
    stand-in serves its page for any path, as a Pi does); a covered page gets no key, and gets the keyboard back once
    shown; a page shown at launch hears its window `focus` only once it is inert no more (`FocusTests.cs`); the window
    and its cover follow the page's appearance; after the page's process ended the window reloads the page in place on
    its route (no sign-in, its numbers going on); after WebView2's browser process ended a new web view loads the route
    (no sign-in); a page whose process ends again before it was shown is the fallback ("The page stopped working.", no
    Show anyway), whose Reload signs in and loads the route; a page that does not say ready offers Show anyway after 8
    s, which shows it with the bridge silent until its next `hello`;
  - a launch redeems an owner link and keeps the sign-in; Back from the root to the sign-in's document is cancelled; a
    sign-in the Pi refuses is forgotten at the person's next sign-in and a fresh one redeemed; a page with no sign-in
    (the stand-in's) is covered, signed out of Pi, before it renders and after its `ready`, with Sign in, which signs in
    anew and shows the page again;
  - each Pi has its own WebView2 profile: two stand-in Pis on 127.0.0.1 on two ports never get each other's cookies,
    either way, and a key finds its cookie again in a later run; the key is the data directory's real path in upper
    case (a junction, another case, a directory made later, a `..` taken by its spelling); the app opens the
    stand-in's profile (in a user data folder of the test's own);
  - nothing flashes in another colour while the page loads, light and dark: points of the window read from the screen
    from the moment it is on screen.
  Each launch has a WebView2 user data folder of its own, removed afterwards. The tests change Windows settings for
  their run (light or dark, animation effects, text size) and put them back, also when they fail; a run killed at
  `tools/vm`'s timeout leaves them changed.
- **The package** (`PackageTests.cs`, category Package, `tools/vm package-test` on the bundle `PI_BUNDLE` names,
  packed with the feed `PI_FEED`, or without one when it is unset (`package-test --no-feed`); the other commands leave
  them out), of either variant, told by the bundle's own identity (`tools/vm package-test --variant public` for Pi
  Roam): the bundle holds x64 and ARM64 and installs this PC's, for the person with the desktop session's limited
  token (that test is of the category LimitedToken too, which CI leaves out: its runners install as administrators),
  as the variant's display name ("Pi Roam Dev") by Earendil Inc (the signer's CN, which App Installer shows, and the
  manifest's publisher name, which Start and Settings show: one spelling); the package carries its channel's
  `Pi.appinstaller`, naming the feed and this very bundle, and packed without a feed neither architecture's package
  carries one (mutation-checked: a `pack.ps1` that puts the template into a package without a feed fails it); launched
  from its AUMID on a PC where the variant never ran, it shows its page, its window named by its variant, and writes
  its data to `%LocalAppData%\<its Name>` (`Earendil.PiRoamDev`), nothing to the package's `LocalCache`
  (mutation-checked: `packagedClassicApp` fails it); started through its variant's alias (`pi-roam-dev-app`) with
  `--dir` naming a directory where no Pi runs, it waits for that Pi instead of showing the stand-in's page. The tests
  touch only packages of the bundle's family (its name and signer: a release-signed package of the variant stays),
  remove those installed before and the bundle's at their end. The person's data folder waits at `%LocalAppData%\<its
  Name>.package-test` while the data test runs; a run killed meanwhile leaves it there, and the next run puts it back;
  a data folder found in its place is kept as `<its Name>.package-test-<time>` (named in the test's output), never
  deleted.
- **The updates** (`UpdateTests.cs`, category Update, `tools/vm update-test` on the packages `PI_UPDATE` names, made
  for the VM's architecture as the dev variant (`--variant public`: Pi Roam; the tests read the Name from the
  channel's file) with the feed `https://localhost:8765/Pi.appinstaller`; `FeedServer.cs` serves them over HTTPS with
  a certificate the VM trusts, ranges as dl.earendil.com answers them, and counts what it sent), on a PC where Pi has
  no data (the data folder moved aside and put back, also by the next run after a killed one): N-1, installed as the
  person installs it and launched from its AUMID, finds N and downloads it, under 3 MB (N's only changed file is
  `Pi.exe`), its page shown and answering while the download is held open; Restart to Update, clicked with real input,
  ends on N, started by Windows with `--updated`, its data kept (a line of `crash.log`, a file in its WebView2
  profile); a failed Restart to Update (the feed gone) says so and leaves N-1 running with Restart to Update offered
  again; quitting and launching once no process of the package runs ends on N, and a launch right after quitting
  usually runs N-1, which offers Restart to Update again; no network, a 404 and a bundle of another signer leave N-1,
  alone and without Restart to Update; removing the package keeps the data. Mutation-checked: no deferred registration
  (no Restart to Update), no `RegisterApplicationRestart` (the app is not started again), no check of the bundle's
  identity (another signer's bundle staged); versions compared as text fail `Pi.Core.Tests`. Not caught end to end:
  forgetting the last check once an update is staged (a fresh install has none to forget; the unit tests have it).
- **By hand, at sign-off,** with a GPU: Snap Layouts on hover; F11 in and out; light and dark, the caption glyphs
  included; no flash and no jump while loading; 100, 150 and 200 % scaling and moving between screens; the text size
  changed while the app runs; copy and paste, F5, DevTools (F12) in a Release build; x64 on a PC.
- **The page's side** of the bridge is Pi Roam's own, in the shared stand-in, exercised by the UI tests; Pi Roam's tests
  (`apps/roam/plugins/host-bridge/test/`) cover it.
- **Not tested:** which failed loads mean the Pi is gone (`PageHost.Unreachable`, over WebView2's own error status,
  which Pi.Core cannot name): the stand-in is never unreachable. A real channel comes with ERNDL-1088.

## The package

Builds for people are MSIX (ERNDL-1219, ERNDL-1387): one package per architecture, packed from its `dotnet publish`
folder as one of the two variants ("Variants", below), in one `.msixbundle` that installs for the person without admin
rights and that App Installer shows as the variant's display name, "Pi Roam Dev" or "Pi Roam", by Earendil Inc (the
manifest's `DisplayName` and the signer's CN; Start and Settings name the publisher by the manifest's
`PublisherDisplayName`, spelled as the CN). Development builds stay unpackaged, with the dev variant's data folder.

- `Package/variants.conf`: the two variants, each defined once (`PI_NAME_<variant>`, `PI_DISPLAY_NAME_<variant>`,
  `PI_ALIAS_<variant>`, `PI_LOGOS_<variant>`, `PI_ICON_<variant>`, `PI_FILE_<variant>`), read by `pack.ps1` and
  `verify.ps1` (through `Package/variant.ps1`), `tools/vm`, `Package/logos.sh` and `ci/` (through
  `Package/variant.sh`), and the app (`Pi.Core/AppVariant.cs`, which embeds it).
- `Package/AppxManifest.xml`: the manifest's template. `uap10:RuntimeBehavior="win32App"` with `mediumIL` and
  `runFullTrust`, so the app's writes to AppData and HKCU are real ones, its data in `%LocalAppData%\<its Name>` and
  not in the package's private folder, which an uninstall deletes; no `uap17:UpdateWhileInUse` (Windows would ignore
  the forced shutdown Restart to Update needs); an app execution alias, so the packaged app can be started with a
  command line (`--pi`, `--dir`; not `pi.exe`, the coding agent's command, nor `pi-roam`, Pi Roam's). `pack.ps1` sets
  the variant's Name, display names and alias, and Publisher, Version and the architecture.
- `Package/pack.ps1 -Variant dev|public` (dev by default): per publish folder (its architecture read from `Pi.exe`),
  the folder less its `.pdb` files, the manifest, the variant's logos and a `resources.pri` that indexes the logos and
  `Pi.pri` together, in `Pi.pri`'s place (a `resources.pri` of the logos alone beside `Pi.pri` crashed the app at
  start: WinUI then read only that one); then `makeappx pack` and `makeappx bundle`. Unsigned: it packs the folders as
  they are (each `Pi.exe` signed before), and only the bundle is signed after it (measured: the packages in it need no
  signatures of their own). It refuses a version that is not a UTC minute before any work, empties its output folder
  or fails (a file left from an earlier run is never packed again), writes the channel's file beside the bundle only
  once the bundle is made, and leaves the templates' comments out of what it writes. It alone names the bundle:
  `<PI_FILE>_<version>.msixbundle` (`Pi-Roam-Dev_2027.108.905.0.msixbundle`, `Pi-Roam_…`).
- `Package/sign.ps1`: signs files with signtool, timestamped by Microsoft's service
  (`http://timestamp.acs.microsoft.com`, which takes a test certificate's signatures too): each `Pi.exe` before
  packing, then the bundle (ERNDL-1327). With a certificate in the user's store (`-Thumbprint`: the test certificates)
  or Earendil Inc.'s through Azure Artifact Signing (`-Metadata`, `-Dlib`: signtool's plugin from NuGet
  `Microsoft.ArtifactSigning.Client`, which runs on .NET 10; CI's sign job, below "CI").
- `Package/code.ps1`: every program (PE file, `pe.ps1`) in a publish folder or package but `Pi.exe` is Microsoft's,
  validly signed and timestamped (the Windows App SDK's and WebView2's: Microsoft Corporation and Microsoft Windows), so
  Earendil Inc. signs only its own `Pi.exe` and nothing unsigned ships; a new dependency's program fails it until looked
  at.
- `Package/verify.ps1 -Variant dev|public`: a signed bundle and its channel's file as CI checks them before installing
  or publishing: the bundle's signature (signtool's default policy, timestamped, the publisher's), its file name and
  identity the variant's and exactly x64 and ARM64, each package's identity, display names and alias, `Pi.exe` (its
  architecture, its signature) and `code.ps1`, no `.pdb`, the merged `resources.pri`, the channel's very file at each
  package's root; the channel's file as the app and dl read it; at most 30 MB per package (ERNDL-1219's target),
  100 MB the bundle (dl's upload limit).
- `Package/contents.ps1`: CI's contents report, every file of each package with its size, SHA-256 and, for a program,
  its signer; with an earlier report, the diff (files added, removed, changed, signers changed, sizes).
- The channel's App Installer file (template `Package/Pi.appinstaller`): given the channel's folder (`-Channel
  https://dl.earendil.com/<dl app>/<channel>/`), `pack.ps1` writes it beside the bundle, its own address
  `<channel>Pi.appinstaller`, naming this bundle at `<channel>files/<bundle>`, to publish after it (dl.earendil.com,
  ERNDL-1608), and puts the same file at each package's root, where the app reads its channel's feed address
  (ERNDL-1388): one package name serves the dev variant's nightly and test channels, so the channel comes with the
  build. Without one the package names no feed and never updates (a development package). No update settings in it:
  the app drives its updates.
- `Package/sdk.ps1`: makeappx, makepri and signtool come from the `Microsoft.Windows.SDK.BuildTools` package
  `Pi.csproj` pins, found where Pi's last restore put it (`project.assets.json`), so every machine packs with the same
  tools, Windows SDK installed or not; a tool's output, stderr included, is shown when it fails.
- `Package/logos.sh` makes both variants' logos (`Package/Assets/dev`, `Package/Assets/public`) and window icons
  (`Pi/Assets/PiDev.ico`, `Pi/Assets/Pi.ico`) from the macOS app's icons: each logo at scale 100, 200 and 400, the app
  list's at every target size, plated, unplated and light unplated, as Microsoft's app icon guide asks (without the
  unplated ones the taskbar puts the icon on an accent-coloured plate). Pi Roam's is the logo in its colours; Pi Roam
  Dev's, the Pi logo in colourless glass on macOS, is the logo in grey (Windows draws no glass): mid grey plated and in
  the window icon, dark grey light unplated, light grey unplated.
- The version is `YYYY.MMDD.HHMM.0`, the commit's UTC minute, its parts written as numbers (09:05 on 8 January 2027
  is `2027.108.905.0`). CI takes it from GitHub's record of the commit (`ci/version.sh`); `tools/vm package` takes
  HEAD's commit's minute, or now's when the app's files differ from HEAD's.
- `tools/vm package` packs the dev variant (`--variant public`: Pi Roam) and signs it with the VM's test certificate
  (`CN=Earendil Inc, O=Earendil Inc (test signing), C=US`, the subject of CI's throwaway certificate too), made at the
  first run and trusted by that VM only (Trusted People). Its CN is the real one's (the release's subject is
  `CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US`), because App Installer names the publisher by the
  signer's CN; its O keeps its packages a different identity from the real ones. A test certificate of another subject
  (`tools/vm`'s, made before its subject changed) is retired at the next `package`, `package-test` or `update-test`:
  its packages removed for every user, then the certificate. Of the test certificates' packages, `tools/vm` removes
  those of both variants' Names and of the earlier dev app's, `Earendil.PiDev`; a release-signed package of any of
  them stays.
- Sizes (ARM64 VM, 2026-12-21, `Pi.exe` signed): 27.7 MB ARM64, 27.8 MB x64, 55.5 MB the bundle of both.

## Updates

A packaged build updates itself through Windows (ERNDL-1219, ERNDL-1388): it reads its channel's feed, has Windows
download the changed blocks in the background, and installs when the person quits or clicks **Restart to Update**. A
development build (unpackaged) and a package made without a feed never update. A package updates only to its own
identity (its `Name` and `Publisher`, checked by the app and by Windows): Pi Roam Dev from its channel to Pi Roam Dev,
Pi Roam to Pi Roam, never one to the other ("Variants", below).

- **The feed** is the address in the `Pi.appinstaller` at the package's root (`AppInstaller/@Uri`; each channel's
  build carries its own). The app reads the file at that address itself, within 30 s (`Pi.Core/UpdateFeed.cs`, as
  untrusted input: UTF-8, no DTD, at most 64 KB, App Installer's schema, its `MainBundle` this package's `Name` and
  `Publisher`, its own `Uri` the channel's, every address HTTPS, its version newer as four numbers, one `MainBundle`
  and nothing else): Windows' `CheckUpdateAvailabilityAsync` answers only for a package installed from an
  `.appinstaller`, and people install the bundle.
- **The bundle's own identity** (`Pi.Core/BundleManifest.cs`; owner, 2026-12-07): before the download, the app reads
  the bundle's `AppxMetadata/AppxBundleManifest.xml` with three or four byte ranges (the file's last 64 KB, its
  central directory when they did not hold it, the manifest's entry) and downloads only a bundle that names this
  package's `Name` and `Publisher` at the feed's version: Windows installs any trusted bundle it is given, one of
  another signer as a second app beside Pi (measured). Not caught: a host that answers the app's ranges with one
  bundle and Windows' download with another; and a feed changed after the check, which App Installer reads again at
  Restart to Update (Windows then still requires the bundle to match that feed's `MainBundle`: measured, 0x8008020C).
  The app names itself to the host (`User-Agent: Pi/<version>`).
- **When** (`Pi.Core/UpdateState.cs`): at launch when the last check is 4 h old or more, then every 4 h, one piece of
  work at a time (a Restart to Update asked during a check or a download waits for its end). The last check's time is
  `last-update-check` in the data folder, kept when a check ends with nothing to download; while an update is staged
  there is none, so every launch checks at once.
- **Download:** `PackageManager.AddPackageByUriAsync(bundle)` with `DeferRegistrationWhenPackagesAreInUse`: Windows
  fetches the changed 64 KB blocks, checks the signature and stages the package, and registers it at the next launch
  once no process of the package runs (the app's WebView2 processes carry its identity and end 0.2 to 0.3 s after it,
  measured; a launch before that runs the old version again, which checks at once and offers Restart to Update
  again).
- **Restart to Update**, a button left of the caption buttons while an update is staged (`PiWindow`'s `UpdateBar`;
  its width is part of the trailing caption buttons' the page is told of, so the page and the covered caption keep
  clear of it): `RegisterApplicationRestart("--updated")`, with the Pi shown named again (`--pi` or `--dir`), then
  `AddPackageByAppInstallerFileAsync(feed, ForceTargetAppShutdown)`: Windows ends the app, registers the new version
  and starts it with `--updated` (measured: about 10 s in the VM; the reference's 60 s minimum running time does not
  apply to an update). App Installer reads the feed again from its own `Uri`, so the file must be served there.
- **Failures** keep the running version and try again at the next check; a failed Restart to Update keeps Restart to
  Update offered. A failed Restart to Update says so in a dialog; a failed check or download is not shown in the
  window (Settings will, ERNDL-1233).
- References (learn.microsoft.com): `PackageManager.AddPackageByUriAsync(Uri, AddPackageOptions)`,
  `AddPackageOptions.DeferRegistrationWhenPackagesAreInUse`, `PackageManager.AddPackageByAppInstallerFileAsync`,
  `AddPackageByAppInstallerOptions`, `RegisterApplicationRestart`, `GetCurrentPackageFullName`.

## Variants

The app comes in two variants, side by side on one PC, each defined once, in `Package/variants.conf`, which the
packaging, `tools/vm`, CI and the app read (as the macOS app's, its README's "Variants"):

| | dev | public |
| -- | -- | -- |
| Package identity (`Name`, permanent) | `Earendil.PiRoamDev` | `Earendil.PiRoam` |
| Display name (Start, App Installer, the window) | Pi Roam Dev | Pi Roam |
| Icon | the macOS app's `AppIconDev.icon` (the Pi logo in colourless glass), in grey | `AppIcon.icon`, the logo in its colours |
| App data folder | `%LocalAppData%\Earendil.PiRoamDev` | `%LocalAppData%\Earendil.PiRoam` |
| App execution alias | `pi-roam-dev-app` | `pi-roam-app` |
| Bundle file | `Pi-Roam-Dev_<version>.msixbundle` | `Pi-Roam_<version>.msixbundle` |
| dl.earendil.com app and channels ("CI") | `pi-roam-windows-dev`: `nightly`, `test` | `pi-roam-windows`: `stable` |

One build serves both: `dotnet publish` knows no variant, `pack.ps1 -Variant` packs it as one, and the running app
knows its own by its package's `Name` (`Pi.Core/AppVariant.cs`, `Pi/AppPackage.cs`); every other package and an
unpackaged build are dev. Every local build is the dev variant: Debug builds, `tools/vm`'s packages and the tests'
(`--variant public` packs Pi Roam). The test packages keep the test certificate's publisher (`O=Earendil Inc (test
signing)`), so they are another identity than the signed ones of the same `Name`.

Both variants show the same Pis, Pi Roam's own on this PC (`%LOCALAPPDATA%\Pi\pis`, chosen with `--pi` and `--dir` as
`pi-roam` chooses them); each keeps its own data folder, its WebView2 profiles (and so its sign-ins) among it.

The app names itself by its variant's display name wherever it says its own name: the window's title, the dialogs of
a refused command line and a failed Restart to Update ("Pi Roam Dev couldn't install the update"), and the line it
ends with. It shows its variant's window icon (`Pi/Assets/PiDev.ico`, `Pi/Assets/Pi.ico`, both in every build); the
program's own icon, which Explorer shows for `Pi.exe`, is Pi Roam's.

**For testers of the earlier dev app** (Pi Roam, the package `Earendil.PiDev`, updating from
`https://dl.earendil.com/pi-windows-dev/nightly/`): it gets no update to either variant, as Windows updates a package
only to its own identity. Install Pi Roam Dev fresh from its channel, then uninstall the old Pi Roam (Settings › Apps
› Installed apps). Its Pis are the new app's Pis too (`%LOCALAPPDATA%\Pi\pis`): nothing to move. Its data folder,
`%LocalAppData%\Earendil.PiDev` (its crash log, its sign-ins), is not carried over: Pi Roam Dev signs in again by
itself.

## CI

One workflow, `.github/workflows/pi-roam-windows-release.yml` (ERNDL-1710), tests, builds and checks the app for a
commit, and on main signs and publishes it, each job on a fresh runner, as the macOS app's (its README, "CI"). Its
header lists the jobs and what each does. The channel picks the variant (section "Variants"), as the macOS app's
release does:

| Channel | Variant | dl.earendil.com | GitHub environment (signs and publishes) |
| --- | --- | --- | --- |
| `nightly`, `test` | dev, Pi Roam Dev | `https://dl.earendil.com/pi-roam-windows-dev/<channel>/` | `pi-roam-windows-dev-release`, no reviewers |
| `stable` | public, Pi Roam | `https://dl.earendil.com/pi-roam-windows/stable/` | `pi-roam-windows-release`, its required reviewers approve `sign` and `publish` |

Each variant's dl app and channels are `Package/variants.conf`'s (`PI_DL_APP_<variant>`, `PI_CHANNELS_<variant>`),
which `plan`, `ci/sign-pack.ps1` and `ci/publish.sh` read; the workflow keeps each variant's environment
(`DEV_ENVIRONMENT`, `PUBLIC_ENVIRONMENT`). dl.earendil.com takes each app's channels only from
`pi-roam-windows-release.yml` on main in that variant's environment (earendil-works/pkg's `src/dl/config.ts`), so
renaming either changes it there too. `test` tries a change to the publishing, or an update end to end, before
`nightly`; no installed nightly follows it.

The decisions behind the jobs:

- A run builds one commit, by its SHA: the dispatch's `sha`, else the run's own (a pull request's merge commit, a
  push's, main's head for the schedule); `plan` resolves it, with its version, and every job that builds or checks
  takes it.
- `plan` decides before anything is built whether the run publishes. It does when the run is main's schedule or a
  dispatch on main naming a channel, main holds the commit (its tip or behind it), its `Package`, `ci` and
  `global.json` are the workflow revision's (below), `ci.yml` passed for it (`ci.yml` runs on pushes to main and to
  tags `v*.*.*`; `plan` waits up to 45 minutes for its result), and it is newer than the channel's build, by git's
  history and its version (`ci/channel.sh`). `stable` publishes only the commit a dispatch names: a stable release is
  always a commit someone chose. A red `ci.yml` means no build that night, and no older commit is signed in its place,
  as the macOS app's.
- `plan` fails the run (red) for a dispatch it cannot take: `stable` without `sha`, a commit main does not hold or
  whose `Package`, `ci` or `global.json` differ from the workflow revision's, a commit with still no `ci.yml` run after
  3 minutes (the wait for a dispatch right after a push), a channel this run published to already (a re-run: a person
  looks at the channel first), or any publish not due in a re-run of a run asked to publish (below). A publish that is
  merely not due publishes nothing and the run checks keyless instead, green: `ci.yml` failed for the commit or gave
  no result in 45 minutes, or the commit is not newer than the channel's build. `plan` says why in a notice and in its
  job's summary. A scheduled run that publishes nothing builds nothing (also when the commit has no `ci.yml` run).
- Any other run is a keyless check: the same tests and build, the bundle of the dev variant signed with a throwaway
  certificate of the test subject made in the run (`sign-test`), and verified. No environment, no secret. It publishes
  nothing (owner, 2026-12-11: a test-signed package is another app to Windows, which never updates to a real one); its
  channel is `https://feed.invalid/pi-roam-windows-dev/unsigned/`, which never resolves. Pull requests run it (the dry
  run of the release's steps), and dispatches on other refs or with `channel=none`.
- `sign` waits for the commit's scripts (`scripts`: shellcheck, shfmt, `ci/test.sh`) and tests (`test`: `Pi.Core.Tests`,
  `dotnet format --verify-no-changes`): a commit whose checks failed is never signed. `sign-test` waits for the build
  only, so a keyless run says what it built even when a test fails.
- `channel-check`, after `scripts`, `test` and the build, asks the channel again (`ci/channel.sh`): `sign` and `symbols`
  go on only while the commit is still newer than the channel's build, else the run fails before anything is signed or
  kept.
- `sign`, `sign-test`, `channel-check`, `symbols` and `publish` run the workflow revision's scripts
  (`github.workflow_sha`), not the commit's, and sign a commit only when its `Package`, `ci` and `global.json` are that
  revision's (checked by `plan` too, so a `stable` dispatch of such a commit fails before a reviewer is asked). `sign`
  packs the bundle as the channel's variant and signs it as Earendil Inc. through Artifact Signing in the variant's
  environment (`ci/sign-pack.ps1`: each `Pi.exe`, `pack.ps1`, the bundle), with Earendil Inc.'s certificate profile
  `earendil-public` (PublicTrust, ERNDL-1353) in the account `earendilcodesigning`, as the profile's subject
  `CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US`: the workflow's constants, which
  `ci/release-setup.sh azure` and `status` check against Azure's.
- `build`: win-x64 and win-arm64 published with Native AOT on `windows-2025` (ARM64 cross-compiled), both folders as
  published, their debug symbols (`.pdb`) among them, in one zip (`ci/publish-zip.ps1`). No key, no variant: one build
  serves both, packed as either.
- `verify` checks the bundle of whichever signing job ran: `verify.ps1` (its identity and file name the variant's), the
  contents report and its diff against the variant's newest signed build (on x64), and the package's tests on
  `windows-2025` (x64) and `windows-11-arm` (ARM64), less the one that asserts an install without admin rights
  (GitHub's runners run as administrators, UAC off). A test-signed bundle's certificate is trusted on its runners
  first. A signed build's report is the artifact `Pi-contents-<variant>`, so a dev build is compared with the newest dev
  build of either channel; a test-signed build's is `Pi-contents-test`, never a baseline.
- `publish` asks `channel.sh` again under the channel's lock, then publishes from the variant's environment
  (`ci/publish.sh`), one publish per dl app and channel at a time.

**Debug symbols** (owner, 2026-12-21) never go into the app, but every signed build's are kept: a tester's crash dump
becomes a full stack only with that very build's `.pdb` files, and a Native AOT build can't be made again byte for
byte. The job `symbols` takes every `.pdb` of the build's zip, under `win-arm64/` and `win-x64/`, into the run's
artifact `Pi-symbols-<version>` (the bundle's version), kept 90 days. It runs beside the signing and holds no key;
publishing waits for it, so no build is published without its symbols. Test-signed runs keep none.

Pushes and the nightly schedule are paused until the first runs are reliable; pull requests run it, and a dispatch:

```sh
gh workflow run pi-roam-windows-release.yml --ref main -f channel=nightly                 # main's head to nightly
gh workflow run pi-roam-windows-release.yml --ref main -f channel=test -f sha=<commit>    # that commit to test
gh workflow run pi-roam-windows-release.yml --ref main -f channel=stable -f sha=<commit>  # Pi Roam, reviewed
gh workflow run pi-roam-windows-release.yml --ref main -f channel=none                    # main's head, keyless
gh workflow run pi-roam-windows-release.yml --ref <branch>                                # that branch, keyless
```

Only main signs and publishes. `channel=test` is no dry run: it signs and publishes to the `test` channel;
`channel=nightly` ships to the installed nightlies, `channel=stable` to the installed public apps (its environment's
reviewers approve `sign` and `publish` in the run's page). When `plan` publishes nothing because `ci.yml` failed for
the commit, make `ci.yml` green for it first; then re-run the run (all its jobs: `plan` decides again, and a run that
was keyless may sign now) if it is the same commit, or start a new one. A re-run of failed jobs only takes the
artifacts of the jobs that passed; every job that runs again replaces its artifacts (`overwrite`), and its takers
check this attempt's SHA-256. A run that published is never re-run: dispatch anew. A re-run of it fails in `plan`,
`channel-check` or `publish` (whichever runs again), for a person to look at the channel. `channel-check` needs every
job `sign` and `symbols` need (`scripts`, `test`, `build`), so whenever one of them runs again it does too (a re-run
takes a job's dependents along): it lets the run go on only while the commit is still newer than the channel's build,
so a new build, never the same bytes with Native AOT, can't replace the symbols or the signed bundle of a `Pi.exe` a
channel ships. It runs on Linux: under Git Bash on Windows, jq writes CRLF, which `channel.sh`'s checks would take as
part of each value. Not covered: `sign` re-run alone after the run published signs the same build again and replaces
the run's bundle artifact (`publish` still refuses); `symbols` re-run alone keeps the same build's symbols again. A
re-run of a run asked to publish (attempt 2 on) publishes or fails red: `plan` never turns it keyless, as `sign-test`
would replace the bundle an earlier attempt signed with a test-signed one. One that was keyless because `ci.yml` had
not passed publishes once it has.
Re-enabled, the schedule publishes main's head as the nightly, unattended: the dev environment has no reviewers.

**Signing's setup** is `ci/release-setup.sh` (its header says who runs which part). No secret is involved: azure/login
trades the sign job's GitHub OIDC token for the token of one Entra app registration (`earendil-works/pi
pi-roam-windows`, both variants') through a federated credential per environment, for
`repo:earendil-works/pi:environment:<environment>`, so each environment holds three IDs. An admin of the repository runs
`ci/release-setup.sh environments`: both environments, deploying from main only, the public one with the admin among
its required reviewers, self-review allowed so one person can approve their own run (more reviewers in the
repository's Settings › Environments › `pi-roam-windows-release` › Required reviewers). Someone with rights in the
Azure tenant and subscription runs `ci/release-setup.sh azure` after `az login`: it checks that the certificate profile
is Active, prints its subject and the account's URI and compares them, the account and the profile with the workflow's
`RELEASE_PUBLISHER`, `ARTIFACT_SIGNING_ENDPOINT`, `ARTIFACT_SIGNING_ACCOUNT` and `ARTIFACT_SIGNING_PROFILE`, makes or
reuses the app registration, its service principal, the federated credential for each environment and the role
Artifact Signing Certificate Profile Signer on the profile, and prints the `gh variable set` commands with the IDs for
both environments, which the admin runs. `ci/release-setup.sh status` shows what is set up (each environment's branch
policy, reviewers and variables; the app, its two credentials, any other credential of it as unexpected, and its
role), and compares the workflow's constants as `azure` does; every part can run again and changes only what is
missing. GitHub's environment names ignore case: `environments` and `status` refuse an environment named in another
case than the workflow's, which a change would reach with its reviewers unseen.

To set up the variants' release, in this order (`ci/release-setup.sh`'s header too). The Azure side reuses the
signing identity made before the variants (app registration `earendil-works/pi pi-windows-release`, client ID
`74167ed3-882b-42be-85f7-58c5a681c304`), renamed, so its client ID and the variables' values stay:

```sh
# 1. someone with rights in the Azure tenant: the app registration renamed to the script's name
az ad app update --id 74167ed3-882b-42be-85f7-58c5a681c304 --display-name "earendil-works/pi pi-roam-windows"
# 2. an admin of the repository
ci/release-setup.sh environments
# 3. someone with rights in the Azure tenant, after az login: it reuses the renamed app, and the client ID it prints
#    must be 74167ed3-882b-42be-85f7-58c5a681c304
ci/release-setup.sh azure
# 4. the admin: the six `gh variable set` commands azure printed, AZURE_CLIENT_ID, AZURE_TENANT_ID and
#    AZURE_SUBSCRIPTION_ID for pi-roam-windows-dev-release and for pi-roam-windows-release
# 5. anyone: it names the old federated credential pi-windows-release unexpected until step 6
ci/release-setup.sh status
# 6. last, once the variants publish: what was before them retired, the old credential, then the old environments
az ad app federated-credential delete --id 74167ed3-882b-42be-85f7-58c5a681c304 \
  --federated-credential-id pi-windows-release
gh api -X DELETE repos/earendil-works/pi/environments/pi-windows-release
gh api -X DELETE repos/earendil-works/pi/environments/pi-windows-nightly-publish
```

dl's `pi-windows-dev` is frozen in dl's config (earendil-works/pkg's `src/dl/config.ts`, `frozen: true`): it refuses
every publish, whatever workflow or environment asks (GitHub makes an environment a workflow names anew, so removing
`pi-windows-nightly-publish` alone would not stop one), and stays served as it is for the installed packages of
before the variants (`Earendil.PiDev`), which read its feed and get no update to either variant.

- `ci/publish-zip.ps1`: the publish folders, debug symbols included, between the build job and the jobs that sign them
  or keep their symbols, checked by SHA-256 and entry by entry before anything is written.
- `ci/sign-pack.ps1`: the signing job's work, with either certificate: `code.ps1`, each `Pi.exe` signed, `pack.ps1`
  with the variant (`-Variant`), which names the bundle, the bundle signed. It refuses a channel not of the variant's
  dl app, and by the certificate: signed through Artifact Signing, only the variant's channels on dl.earendil.com; with
  the store's test certificate, only a test channel on `feed.invalid`.
- `ci/version.sh`: a commit's version, from the committer time GitHub records.
- `ci/channel.sh`: how a commit stands to the channel (newer, published by this run, older), by git's history, the
  version and dl's run order.
- `ci/publish.sh`: the bundle, its name the variant's, then the channel's file, each request with an OIDC token of its
  own; then the channel and the served file checked. Before any request it refuses a channel not the variant's, and a
  channel's file not naming the variant's identity and the release's publisher (a test package's).
- `ci/previous-contents.sh`: the variant's newest signed contents report (of a run whose `publish` job ran its step
  `Publish`), for the diff.
- `ci/release-setup.sh`: the release's GitHub environments and Azure signing identity (above).
- `ci/test.sh`: the tests of `Package/variant.sh` (as `ci/` reads it), `version.sh`, `channel.sh` and `publish.sh`,
  against a stand-in of dl (`ci/test/stand-in-dl.py`), and of `release-setup.sh`, against stand-ins of `gh` and `az`;
  run by CI on Linux after shellcheck and `shfmt -d ci Package` (`.shellcheckrc`, `.editorconfig`); on a Mac too.

## Known limits

- The cover stays until the page answers the app's latest `hello` (sent after its commit and to its own `hello`) with
  `ready` and that number (or a later one), so the window shows no page when that never comes (a page without the host
  bridge or with one of another version, an error page, a bridge that said `bye` and no `hello` since): after 8 s the
  cover offers Reload, and Show anyway over a document of the Pi (ERNDL-1185).
- WinUI 3 has no means to keep a WebView2 out of a screen reader's reach while it goes on painting: its page's UI
  Automation tree is Edge's own, put under the window's by WinUI, where XAML's means do not reach it
  (`AccessibilityView.Raw`, a panel whose automation peer has no children, a `ContentDialog` over it,
  `EnableWindow(false)` on Chrome's windows, opacity 0 or moved off-screen: the page's elements still found), and a
  collapsed web view (`CoreWebView2Controller.IsVisible` false) or hidden Chrome window stops painting, so the page
  would never say `ready` under the cover (measured with FlaUI's UIA3; `aria-hidden` on the page's root or body is
  ignored). So the app makes the document there `inert` itself (a function DevTools calls on the document there,
  `Runtime.callFunctionOn`; a new document from its creation): out of UI Automation's reach, still painting. A modal
  dialog escapes its root's `inert` (the top layer), so the app makes the open ones inert too, and those opened while
  covered; one in a shadow root is not seen. An inert document cannot have the focus: the element that had it when the
  cover rose gets it back once shown, but a focus the page gives while covered goes nowhere, so a page that focuses a
  field as it loads (Pi Roam's composer) is shown without it (the person clicks or tabs into it); the macOS app's page
  keeps it. Within a frame the frame gets the focus back, not its element. Not kept apart from the cover: the page's own
  `inert` on its root (taken as the cover's: its modal dialogs stay reachable under the cover, it is cleared once shown,
  and a page that clears it while covered is reachable) or on a modal dialog the cover made inert. Not covered: a root
  the page puts in place of its own while covered, and a fullscreen element (`requestFullscreen`), which escapes its
  root's `inert` as a modal dialog does (not measured).
- The window learns where the pointer is by asking Windows (every frame while the cursor is in a shown page's
  titlebar area, every 100 ms otherwise): WebView2 gives it no mouse message over the page (measured). With the
  cursor resting over the page that costs the app 0.26 % of a core (measured in the VM; every frame over the whole
  window cost 0.94 %). The window drags only from the pixel the pointer rests on once the page answered it free, so a
  press while the pointer moves goes to the page (ERNDL-1474, section 6), as does one within 100 ms of the cursor
  entering the bar.
- The flash test reads the screen about every 25 to 40 ms, so a flash of a single frame can pass it; it catches the
  flashes the window had before `FirstFrame.cs` (in the VM without a GPU, in most runs), and Chromium's empty canvas
  that showed when the page said it was ready right after its paint, before WebView2 presented it (with a GPU, 2 of 20
  starts; 0 of 40 once the page waits for its first contentful paint).
- Alt+Left and the mouse's back button go back in the page's history (WebView2's browser keys are on), but never to
  the sign-in's document before the Pi's root (the window cancels it, `PageNavigation.Decide`). Swipe navigation is
  off.
- WebView2 sets no time limit per navigation: the app stops the sign-in's document's load after 5 s (the macOS app's
  request timeout); ended so without a document of the Pi, the Pi is unreachable. The sign-in's scripts' requests fail
  after 5 s.
- A web view that cannot start at all (no WebView2 runtime, an environment that fails) ends the app, as at launch. One
  whose browser process ends at each start is made anew only when the window needs it (the person's Reload or Sign in,
  the load once measured), so it waits for the person rather than looping (ERNDL-1185).
- WebView2's browser writes the page's storage to disk on a delay: when it ends, a sign-in kept in the seconds before
  may be lost with it (measured: 1 run of 2 right after launch). A Pi's page that checks its own sign-in then holds none
  and says so (`signedOut`), and the person's Sign in redeems a new owner link (the stand-in, which serves its page by
  the sign-ins it gave, shows its page all the same).
- A script under way as the page's process ends ends after WebView2 said so (`ProcessFailed`), as one that ran
  (`null`), never as a failure (measured, 2026-12-09, ARM64 VM: 16 ends with the app's `hello` held in the page, the
  script's end 9 to 75 ms after `ProcessFailed`; `WindowTests`, the page holding the app's hello). So the end is the
  crash it is: the page reloads in place, and the fallback for a crash at a second end. The macOS app's WebKit fails
  such scripts before it says the process ended; its model takes them as the crash (`PiWindowModel.swift`). Not
  measured: whether WebView2 can end a navigation under way before it says the page's process ended. If it can, a page
  whose `ready` was kept during a navigation is shown at that navigation's end (the recovery given back), so the
  process's end reloads it again instead of the fallback: a navigation's end does not tell a page's process gone.
- Shown anyway the bridge is silent, so the page answers nothing about the pointer: the window cannot be dragged from
  the page's top bar until the page's next `hello` (the caption buttons work). Nor is the page laid out as one without
  safe areas (ERNDL-1474, section 5): it keeps the values of its last `hello`, and a resize meanwhile reaches it at its
  next `hello` (as in the macOS app).
- F11 is a hot key while the window is active: WebView2 keeps the keys the page does not handle away from XAML, so a
  XAML keyboard accelerator never sees F11 once the page has the keyboard (`Pi/FullScreenKey.cs`).
- The app's scripts in the page use the page's own `dispatchEvent` and `CustomEvent`: a page that replaces them can make
  a script throw, which WebView2 reports as a script that ran (its result is `null`, as for a document on another
  origin), so the app cannot tell. Such a page misses the values or the `hello` and stays covered, as one without the
  bridge does. The cover's scripts (`PageInert.cs`) use the page's own `MutationObserver`, `matches` and `inert`: a page
  that replaces them can stay inert once shown, or reachable under the cover.
- Downloads, permission prompts and script dialogs (`alert`, `beforeunload`) are WebView2's own, also while the cover
  is up: downloads are ERNDL-1233, the permissions ERNDL-1225.
- A drag out of the page carries what WebView2 gives it, never the page's files themselves: the app does not offer the
  host bridge's `fileDrag` (carrying them out to Explorer is a feature of its own), so the page sends no `drag`; one
  that does is read as the shared cases say (`PageReading`) and dropped, as is a `download`.
- A page's `requestFullscreen` is not handled: WebView2 fills the window with the element but the window stays as it
  is (its caption buttons over the page, no full screen). Out of scope until a view asks for it (ERNDL-1211).

## How it is built

- `Pi.Core/`: what the app decides without Windows (no Windows dependency): the safe areas (`SafeAreas.cs`), the host
  bridge's app side (`HostBridge.cs`; the spec is ERNDL-1474, its wire format
  `apps/roam/plugins/host-bridge/spec/schemas.ts`), its calls into one web view through the web view's script runner
  (`WebViewBridge.cs`: the numbers, the scripts in order, the pointer's latest), the pointer as the page hears of it
  (`PagePointer.cs`), both wired as the model of the page needs them (`PageLink.cs`, which the app's web view and the
  conformance tests share), the window's titlebar as measured and its caption (`TitlebarLayout.cs`), what the window
  shows, as one state machine (`WindowState.cs`, with `NavigationIds.cs`; the sign-in, the page's handshake, a failed
  script's fresh `hello` and the recovery all in its table), the model of the page that drives it with the web view's
  events and runs its effects, the sign-in and the failures of calls into the web view, and hands the table to the
  next web view when the table needs one after the browser ended (`PageModel.cs`; where a model starts:
  `WindowStart.cs`), the sign-in's scripts in a document of the Pi (`PageSignIn.cs`) and how they run through
  DevTools' `Runtime.evaluate` (`PageScript.cs`), the sign-in's calls into the page's process, failed by its end
  (`RendererCalls.cs`), the document inert under the cover, its focus kept (`PageInert.cs`), a press on the cover held
  while no web view takes it (`PressHold.cs`), a script's end heard on a later turn (`ScriptEnd.cs`), work nobody
  awaits (`Unawaited.cs`), the crash log's line (the error's type, HRESULT and place, never its message;
  `CrashLine.cs`), where a link goes (`PageNavigation.cs`), the channel to the Pi (`PiChannel.cs`), its origin
  (`PiOrigin.cs`), its WebView2 profile's name (`PiProfile.cs`), the page's background colour (`PageBackground.cs`),
  the app's variant (`AppVariant.cs`, from the embedded `Package/variants.conf`), and the updater's state machine
  (`UpdateState.cs`), its feed (`UpdateFeed.cs`), a bundle's own identity (`BundleManifest.cs`) and four-part versions
  (`PackageVersion.cs`).
- `Pi/`: the app. `PiWindow.xaml.cs` is the window: its title bar, the measuring, the caption regions, the cover and
  the keyboard while it is up, the theme it follows from the page, full screen; `CursorWatch.cs` where the cursor is.
  `PageHost.cs` is one web view: it tells the model of the page WebView2's events and does what the model asks, and
  runs the bridge's scripts with WebView2's `ExecuteScriptAsync`, and the sign-in's and the cover's (`PageInert`) with
  `CallDevToolsProtocolMethodAsync`; `PiWebView.cs` the web view's options (the Pi's profile), `WindowSubclass.cs` the
  app's hook into the window's procedure, `FirstFrame.cs` keeps the window cloaked until XAML drew its first frame,
  `FullScreenKey.cs` is F11, `PageCoverView.cs` the cover UI Automation sees, `App.xaml.cs` ends the app with one line
  logged (`App.End`, also for work nobody awaits: `Unawaited` in Pi.Core, and work queued on the dispatcher:
  `Queued.cs`), `PiDataDirectory.cs` a Pi's data directory by its real path (the key of a Pi on this PC's profile, the
  stand-in's for now), `StandInChannel.cs` the stand-in Pi (its pages: the shared stand-ins, the page and the page
  with no sign-in, linked into `StandIn/` by `Pi.csproj`), `AppPackage.cs` the package the app runs from (none
  unpackaged), the variant and the data folder's name it gives, `Updater.cs` the updater's effects with Windows'
  package manager, `Assets/Pi.ico` and `Assets/PiDev.ico` the variants' icons (`Package/logos.sh` makes them). A crash
  leaves one line in `crash.log` in the app's data folder. A message of the page's that does not fit the bridge is
  reported to the debug output (`Trace`: a debugger or DebugView reads it), a fixed line naming its kind, never the
  page's text.
- `Pi.UITests/`: the UI tests, their driver (`PiApp.cs`), their DevTools client (`DevTools.cs`), the stand-in page
  as they read it (`StandIn.cs`) and the update tests' channel host (`FeedServer.cs`).
- `tools/`: the dev loop (`vm`), what `setup` installs in Windows (`guest/`), the UI tests' run in the desktop session
  (`ui-test.ps1`) and the install of a test package (`install-package.ps1`), each holding the VM's lock while it runs
  (`lock.ps1`), Windows input by hand (`input.ps1`; the UI tests do the same in C#), the DevTools client (`cdp.mjs`)
  and the measurements (`measure.ps1`: the time to the page shown through UI Automation, the memory once settled, as
  the macOS app's; and `blank.html`, the blank page `measure` puts in place of the stand-in's page in the published
  folder).
- `Package/`: the MSIX package (above, "The package").
- `ci/`: what CI runs besides `Package/` (above, "CI"); `global.json` pins .NET 10.
- The app's data, WebView2's user data folder among it, is under `%LocalAppData%\<name>\`, the name the package's
  (`AppPackage.cs`): `Earendil.PiRoamDev` for Pi Roam Dev (unpackaged builds too), `Earendil.PiRoam` for Pi Roam
  ("Variants"). In it each Pi has a WebView2 profile of its own
  (owner, 2026-11-28), named from SHA-256 of `pi-roam:<key>`, the key a remote Pi's id (ERNDL-1088), a Pi on this PC's
  data directory's real path in upper case until its id is readable (the stand-in's folder for now, which is in the
  installed package's versioned folder: each packaged version opens a new profile for it), so no Pi receives another's
  cookies or reads another's kept sign-in (two Pis on one `127.0.0.1` port at different times share an origin); as the
  macOS app's website data store per Pi. A directory moved, or first seen through a link or a short name before it
  existed, gets a new profile (the page's local storage starts empty, the old profile stays on disk); so does every Pi
  once, when the key becomes its id, and the stand-in once, after a build from before the key was upper case or had
  the prefix `p4`. Two Pis in a case-sensitive directory (as WSL marks them) whose names differ only in case share a
  profile. A build from before this kept the stand-in's browser data in WebView2's default profile, which stays on disk
  unused.
- Building needs two project settings found in the spike: `EnableMsixTooling` (without it a published app lacks its
  resources and crashes at start) and `WindowsSdkPackageVersion` 10.0.26100.87 (the default gives trimming warnings).
