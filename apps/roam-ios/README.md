# Pi Roam for iOS

An experiment: a native app for iPhone and iPad that opens a Pi running on another machine. The Pi serves the page. The
app adds native windows, sign-in, downloads, haptics, a row of keys above the keyboard, and sharing. It behaves like the
Mac app (`apps/roam-mac`) but has no local Pi and no updater. It runs only in the Simulator.

## Build and run

You need Xcode 27 with an iOS 27.3 simulator.

1. Open `Pi.xcodeproj`.
2. Run the scheme **Pi** on a simulator.
3. In the app, sign in with Radius or add a Pi with a link.

To get a link, open **Your settings** on the Pi, then **Sign in another device**. The Simulator also reaches a Pi on the
same Mac at `localhost`.

`make build` makes a Debug build without opening Xcode.

## Test

```sh
make test                         # UI tests on an iPhone 18 Pro
make test DEVICE="iPhone Air"     # UI tests on another device
scripts/test-roamkit.sh           # project, format, and unit tests, without a simulator
```

In Xcode, press ⌘U. To run one suite, name it (`Bridge`, `Shell`, or `Sharing`):

```sh
xcodebuild -project Pi.xcodeproj -scheme Pi -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
	-only-testing:PiUITests/AppTests/Shell test
```

The UI tests serve their own stand-in Pi, so you start nothing first. They leave the app installed, with up to two Pis
named "Pi on this device".

macOS shares its clipboard with a running simulator, both ways. A UI test must therefore never copy, paste, or take a
screenshot. The test plan also turns off Xcode's own screenshots and recordings.

## Links

The app opens `pi-roam-ios-prototype://open/<pi id>/<route>` for a page of a Pi that it knows. For
`pi-roam-ios-prototype://add?link=<encoded link>` it shows where the link leads, and adds that Pi if you agree.

## Downloads

Each sign-in has its own list and folder. The Files app shows the files. Signing out does not delete them.

## Known limits

- **Simulator only.** The build is signed ad hoc. The bundle id in `Config/Shared.xcconfig` is a playground id,
  not registered with Apple.
- **Untested parts.** No automated test signs in to Radius, lists an account's Pis, or joins a Pi through an invite
  there. None opens Pi Roam's real pages. The Simulator cannot show haptics, camera scanning, or memory pressure.
- **Opening the app from the share sheet.** Apple supports no way to do this. The sheet saves the share first. If the
  app does not open within 3 seconds, the sheet asks you to open it.
- **Shares to an older Pi.** Such a Pi ignores a share. After 8 seconds the app offers you the text and files instead.
- **Shared files after a reload.** Once the composer has a shared file, only the page holds it. A reload before you
  send loses the file.
- **A new link for a known Pi.** The app cannot tell who followed it. It erases what the earlier sign-in kept, such as
  drafts, and you can only discard an older share.
- **Plain http.** The app refuses it for every address except the device itself.

## How it is built

| Path | What it holds |
| --- | --- |
| `Pi.xcodeproj`, `Config/` | the targets, and all build settings |
| `App/` | the windows, and the delivery of shares |
| `Extensions/Share/` | the share extension |
| `Packages/RoamShell/` | the web view, the bar, the cover, the row of keys, and downloads |
| `Packages/RoamKit/` | `PiCore` (behavior shared with the Mac app), `RemotePis` (accounts and links), `Sharing` |
| `UITests/`, `TestPlans/` | the UI tests, their stand-in Pi, and their test plan |

The page and the app talk over the [host bridge](../roam/plugins/host-bridge/spec/README.md). The app uses `WKWebView`
instead of SwiftUI's `WebView`, because only a `WKWebView` subclass can replace WebKit's bar above the keyboard.

## Keep up with the Mac app

This app has its own copies of some Mac files, listed in `SOURCES.tsv`. A fix on the Mac does not arrive here by itself.

1. Run `scripts/mac-changes.sh` to list the open changes.
2. Read each change, and bring over what applies to a phone, with its tests.
3. Run `scripts/mac-changes.sh --record <copy>`, also when nothing applied.

An `identical` copy matches the Mac's file byte for byte. An `adapted` copy differs for the reason on its line.
