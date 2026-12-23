# Desktop app bridge

The page's side of the conversation with a host that shows a Pi's page and covers parts of it with its own controls:
the macOS app, the Windows app, the iOS app and the Radius shell. The host says where its controls are and the page lays
itself out around them, says when it is on screen so the host can uncover it, and tells its route, its theme and the
files a drag carries out. For plugins it is the way to the device: haptics, the share sheet and keys over the keyboard.
Nothing for agents; in a browser tab only its sharing works.

## What it adds

- **The signed-in bridge** (page): started at once on each page a host shows. It lays the page out around the host's
  window controls and safe areas, sends `ready` once the page is painted, and tells the host the theme preference
  (System, Light or Dark). Where the host asks, it tells the apps which parts of the title bar drag the window, and
  tells the macOS app and the Radius shell the page's route.
- **The signed-out bridge** (server): a small script in every page's HTML, since a page without a sign-in runs no
  plugin. It tells a host that signs people in that the page is signed out, so the host signs the person in again.
- **The host keeps the sign-in**: in a host, the page offers no Sign out of its own sign-in (the host signs the page in
  again whenever it shows signed out).
- **Links under the host** (the Radius shell): a link's address is the shell's page of it, so Copy Link and opening a
  link in a new tab open the shell; a plain click moves the page in place.
- **Which Pi a link opens** (server, the apps): the server command `pi-look-up` (the owner's, over the data
  directory's socket) asks the relay plugins (`PiRelays`; the Radius plugin knows its server ids) which Pi a deep link
  names (`<bundle id>://open/<pi id>/<route>`), so an app opens it in its own window. It answers `pi`, `notClaimed`,
  `signedOut` or `unreachable`; a route that is no page's (under `/_pi-roam/` or `/_p4/`, or with a path segment a page can't load at) is
  `notClaimed`. Its arguments and answers:
  [radius-sharing.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/radius-sharing.md), "Which Pi a
  link opens".
- **Files dragged out** (the apps): dragging a file's mention (its row in the Files pane, its chip) out of the page to
  the desktop or another app carries the file itself, downloaded once the drop asks for it.
- **The device, for plugins** (proposed page API, `/v1/web/host-bridge`): `useHaptic`, `useShare`, `useKeyRow` (the row is the
  focused field's), `useSharedIn`, and `useHostSupport(feature)`, which says whether a feature is the app's (`native`),
  the browser's (`web`) or nowhere (`none`).

## For people

Nothing to set: in the desktop apps and the Radius shell the page fits the window (the title bar beside the window's
buttons, content clear of the safe areas), the macOS app's Back and Forward follow the page's history, and a file
dragged out of Pi lands as the file. The app is told the theme you chose in your settings.
What you share into the iOS app waits in a new session's composer until you send it.

## Rules

- A host covers the page until the page says it is on screen (`ready`), numbered at or above the host's latest
  `hello`; a hidden page says `bye` and takes nothing until it is shown again.
- A drag carries at most 100 files; each download address is single use, and a file gone or no longer the person's to
  use gives none.
- On a phone, the Radius shell leaves room for Pi's sidebar button before the machine switcher. The page draws the
  right menu and keeps both drawers below the shared bar. Only the layout crosses the bridge, not the menu actions
  or counts.
- The wire format is versioned (version 1), and every host implements the spec in `spec/README.md`, its schemas and
  conformance cases beside it.

## More

The plugin's `spec/README.md` (the messages, the handshake, the capabilities `pointer`, `route`, `signIn` and
`fileDrag`, the native ones, the transports), `pi:page` ("Phone and desktop": the window's zones), `pi:target-api` ("16. Preferences":
the theme). Related plugins: `pi.chrome` (required: the page's frame and its sign-in), `pi.mentions` (what a drag
carries), `pi.files`, `pi.radius`.
