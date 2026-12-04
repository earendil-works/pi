# Pi for macOS (p3)

The macOS app of Pi Roam (p3): native windows that show the page of the p3 running on this Mac, each signed in as its
owner, with the window buttons floating over the page and the page told where they are (its safe areas); File > New Pi
Window opens another. The plan and the decisions are in ERNDL-1084 ("macOS app: skeleton"). SwiftUI with SwiftUI's
`WebView`, macOS 26 or newer, Apple Silicon only.

## Build and run

Start a Pi as usual (`p3`, from `apps/p3` or an installed release), then:

```sh
cd apps/p3-mac
xcodebuild -scheme Pi -derivedDataPath build/dd build      # build/dd/Build/Products/Debug/Pi.app
open build/dd/Build/Products/Debug/Pi.app
```

Or `open Pi.xcodeproj` and run. The app shows the default Pi (`~/.pi/p3/default`); another one with `-PiDataDirectory
<path>` (the data directory `p3 --dir` names) as a launch argument or `defaults write com.earendil.pi.dev
PiDataDirectory <path>`. It never starts or stops a Pi: while none answers, it waits.

## Test

```sh
xcodebuild test -scheme Pi -derivedDataPath build/dd     # the gate: UI tests and the package's tests (or ⌘U in Xcode)
(cd PiKit && swift test)                                 # the package's tests alone, no Xcode project (windows open briefly, no pointer)
```

The scheme's Test action starts a p3 from this checkout for the UI tests and stops it after them
(`scripts/ui-test-pi.sh`, with the Node on the `PATH`, nvm's or Homebrew's): the tests' runner is sandboxed and cannot
start one. The tests take the screen while they run, and need an unlocked Mac in automation mode: once, `sudo
automationmodetool enable-automationmode-without-authentication`. They choose the full-screen bar's mode in the Debug
menu, which keeps it as the dev app's user default. The page's side of the bridge is tested in p3's browser tests
(`apps/p4/plugins/host-bridge/test/`).

## Measure

```sh
scripts/measure.sh        # memory and time to the page on screen, 5 launches per page (takes the screen a few minutes)
```

It builds the Release app and measures it on the stand-in page from a stand-in Pi (`scripts/stand-in-pi.mjs`, which
serves the host bridge's shared stand-in page, a top bar and its values: the app's own budget; measurements before
ERNDL-1474 had a blank page with only the bridge's handshake and are not directly comparable) and on p3's page from this
checkout, as ERNDL-1084 decided ("How it is measured"): phys_footprint of the app and the WebKit processes it started,
once settled; the page processes' memory by category; and the time from the process's start to the window's log line
"window: shown". Each page's first launch is printed apart and counts for no median: the stand-in page's is a cold start
when the run follows a restart (p3's page comes after it, warm). The Mac should be otherwise idle. A run that succeeded
removes its two Pis and their data stores in the app's WebKit data; a failed one keeps them for their logs and says
where. Interrupted (Ctrl-C), it quits the instance it launched, also one being launched, and puts the window's saved
frames back; `scripts/test-measure-interrupts.sh` checks that without the screen (the package's tests run it).

## Known limits

- The cover stays until the page says `ready` to the latest `hello` the app sent it (ERNDL-1474, the host bridge's
  spec), showing the window's state as a debug line (`WindowState.swift`; with a loading indicator on the way to the
  page), so the window shows no page when that never comes: a p3 without the host bridge plugin or with one of another
  version, a server error page, a page whose bridge plugin was removed. What a person sees when a Pi cannot be reached
  is ERNDL-1185; Reload and Show anyway on the cover are ERNDL-1213.
- The window drags only from the parts of the top bar the page marks for dragging (`--app-region: drag`, as CSS
  `app-region` in Chromium; p3's top bar marks its own) and only once the page answered that there is no control there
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

- `PiKit/`: a Swift package with all the code, its strings and its unit tests: the window (`PiWindow.swift`,
  `PiWindowModel.swift`, its states in `WindowState.swift`), the Pi's command channel (`CommandChannel.swift`), the
  app's own sign-in with the owner link (`OwnerSignIn.swift`), each Pi's own website data store (`PiDataStore.swift`),
  the safe areas and how the window's frames become them (`SafeAreas.swift`, `ChromeTracker.swift`; the window buttons
  as drawn in `WindowButtons.swift`), the host bridge's app side (`HostBridge.swift`; the spec is ERNDL-1474, the wire
  format `apps/p4/plugins/host-bridge/bridge.ts`, and the unit tests load its shared stand-in page and conformance cases
  from `apps/p4/plugins/host-bridge/test/fixture/`; origins compared as a browser serializes them in `Origin.swift`),
  window dragging (`TitlebarDrag.swift`, on `EventMonitor.swift`; the pointer as the page hears of it in
  `PagePointer.swift`), the full-screen bar's two modes and the Debug menu (`FullScreenBar.swift`,
  `FullScreenClickForwarder.swift`), links (`PageNavigation.swift`), dialogs (`PageDialogs.swift`) and the keyboard held
  from a covered page (`PageKeyboard.swift`).
- `Pi.xcodeproj`: a thin project with the app target (`App/`: the entry point, the icon and the asset catalog) and the
  UI tests (`UITests/`). Swift Package Manager alone builds no app bundle and runs no UI tests. Its build settings are
  all in `Config/*.xcconfig`, its folders are synchronized with the disk, so adding a file never changes the project
  file.
- The bundle identifier is `com.earendil.pi.dev`, so it never collides with an installed app (`com.earendil.pi`).
- **Debug › Full-Screen Bar** switches how the bar with the window buttons behaves over a full-screen window, kept as
  the user default `fullScreenBar`: `transparent` (the default; the page keeps its top bar in the bar's row, the app
  passes the clicks and scrolls there on to the page; hiding the bar's background is the one use of a macOS internal, a
  view's class name) or `opaque` (macOS's own bar, public API only; the page gets its height as its top inset).
