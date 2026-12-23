# The host bridge

A host (the macOS app, the Windows app, the iOS app, the Radius shell) shows a Pi's page and covers parts of it with its own
controls. The bridge is their conversation: the host says where its controls are, and the page lays itself out around
them and says when it is on screen, so the host can uncover it. Every host implements this spec; `schemas.ts` holds
its schemas, `conformance.ts` its cases, and `fixture/` the pages hosts test against.

## Messages

| Direction | Kind | Fields | Meaning |
| --- | --- | --- | --- |
| page → host | `hello` | `appearance` | this document's bridge started |
| host → page | `hello` | `sequence`, `values`, `capabilities` | the values, numbered, and what the host speaks; asks for `ready` |
| page → host | `ready` | `sequence` | those values, or newer ones, are on screen |
| host → page | `values` | `sequence`, `values` | the values changed; not answered |
| page → host | `appearance` | `preference` | the page's light or dark preference changed |
| page → host | `bye` | | this document's bridge ends |
| host → page | `pointer` | `ask`, `at` | capability `pointer`: the app's pointer in the titlebar area, or `null`: it left |
| page → host | `pointer` | `sequence`, `ask`, `control` | capability `pointer`: the control at that point, or `null`: the window drags there |
| page → host | `route` | `key`, `title`, `entry` | capability `route`: where the page is; whether its move added a history entry (`push`) or not (`replace`) |
| host → page | `navigate` | `key`, `entry` | capability `route`: the route to show, in a new history entry or in place of the current one |
| page → host | `signedOut` | `sequence` | capability `signIn`: the page has no sign-in |
| page → host | `drag` | `files` | capability `fileDrag`: the drag starting in this document carries these files, each `{ file, name }` |
| host → page | `download` | `ask`, `file` | capability `fileDrag`: the download address of file `file` of the page's latest drag, please |
| page → host | `download` | `ask`, `url` | capability `fileDrag`: that file's single-use download address, or `null` |
| host → page | `over` | `at` | capability `fileDrag`: the page's own drag the host carries is over the page at `at`, or `null`: it left |
| host → page | `drop` | `at` | capability `fileDrag`: the page's own drag the host carries was dropped on the page at `at` |
| page → host | `haptic` | `style` | capability `haptic`: play this one now |
| page → host | `share` | `title?`, `text?`, `url?` | capability `share`: hand this to the system's share sheet |
| page → host | `keys` | `items` | capability `keys`: the row of keys over the on-screen keyboard for the field in focus, or `null`: none |
| host → page | `key` | `id` | capability `keys`: the person tapped this key of the row shown |
| host → page | `compose` | `id`, `text?`, `files?` | capability `compose`: what the person shared into the app, for a new session's composer |
| host → page | `discard` | `id` | capability `compose`: the person discarded that share in the app |
| page → host | `composed` | `id` | capability `compose`: that share is in a composer now: the host may forget it |

- Every message says `version` (1). A message in another version is ignored quietly, and so is a kind the reader does
  not know (a capability's message reaching a side that does not speak it). A known kind that does not fit is ignored
  and reported. A host takes a page `hello` in another version as `foreign`: no bridge it speaks.
- Objects are closed. Lengths and positions are CSS pixels of the layout viewport, 0 to 100,000. Text lengths are code
  points, a lone surrogate one.
- The host's numbers (`sequence`, `ask`) grow from 1 and never start again; at most 2^53 - 1.
- Version 1 changes in place until it is frozen.

## Values

- `insets`: the distance from each edge that full-width content keeps out of.
- `titlebarArea`: the usable span of the top bar beside the host's controls (the Window Controls Overlay's); height 0:
  none.
- `titlebarAreaInsetRight` (optional): the distance from the titlebar area's right edge to the viewport's. Unlike
  the area's width it stays put while a window resizes, so the page can follow a resize without new values: a host
  that gives it spares the page a restyle of every element on each frame.
- `regions`: each host control's rectangle by id (where, never what), at most 16, the ids unique within a message.
  In the Radius shell's shared phone bar, `pi-phone-switcher` leaves 40 CSS pixels immediately to its physical left:
  the page's 32 px rail button and an 8 px gap. `titlebarArea` is the span between the switcher and `radius-link`.
  A page takes the extra space only with a valid `linkBase`. A host not reserving it omits `pi-phone-switcher`.
  On desktop the shell's controls (`radius-home`, `pi-switcher`, `home`) precede the usable span instead.
  Use the reported height on both layouts, normally 48 px on phones and 44 px on desktop.
- `linkBase` (Radius only): where a link to the Pi's own page goes outside the page. The page takes it only as an
  absolute http(s) URL on the origin of the host's message, without a query or fragment. Its links' `href`s are under
  it, so Copy Link and a Ctrl or middle click open the host's page; a plain click on one moves the page in place, to
  the route after the base, and the frame never loads the host's page.

The page sets them as CSS custom properties on `:root`: `--safe-area-inset-{top,right,bottom,left}` and
`--titlebar-area-{x,y,width,height}`. With `titlebarAreaInsetRight` the width is `calc(100vw - x - inset)`: its text
stays the same while the window resizes, so only the elements using it follow.

## The handshake

- **The visit.** A document is on screen from its start, or its restore from the back-forward cache, until it is
  hidden. It says `hello` at the start of each visit. The visit is answered from the host's `hello` on.
- **The page.** At each host `hello` it takes the capabilities, applies the values when they are newer than its own,
  and owes `ready`. A `values` before the visit's `hello` counts for nothing; one after it is applied when newer, and
  not answered. A capability's message counts only during an answered visit.
- **The paint rule.** The page sends `ready` once its document's first content was ever on screen and two frames
  began since the latest host `hello` or values applied: the first paints them, the second begins after that paint.
  `ready` says the highest number the host gave. Host `hello`s close together get one `ready`.
- **Hidden.** A hidden document says `bye`, and takes nothing until it is restored. The visit's route, answers about
  the pointer and owed `ready` end with it; the values, their number and a framed host's origin stay.
- **The host.** It covers the page and sends `hello` with the next number at each page `hello` (an app also at each
  commit of a new document), and uncovers it at a `ready` numbered at or above its latest `hello`. After a `bye`, or a
  `foreign` page `hello`, the page stays covered and nothing is asked.

## Signed out

A page with no sign-in runs no plugin; Pi Roam's base runs the signed-out page's script instead. It speaks the
handshake, reads only a `hello`'s number and capabilities and a `values`' number, and applies no values. To a host
naming `signIn` it says `signedOut`, numbered as the `hello` it answers, before its `ready`. The host takes it at or
above its latest `hello`, as a `ready`, and keeps the page covered until it signs the person in.

## Capabilities

- **`pointer`** (the apps): WebKit has no CSS `app-region`, so the page says what is under the app's pointer in the
  titlebar area. The window drags only where the page marks it (`--app-region: drag`, inherited; `no-drag` takes a
  part out again); a control there (a link, a button, a field, a role a person clicks, an editable region) or the
  outermost element marked `no-drag` is the page's. The answer is the control's box when it holds the point, else the
  box of the element hit, clipped to the viewport and rounded outwards; `null` where the window drags. The page
  answers at once and again each frame while the pointer rests, when the answer changed. The host gives the pointer
  again after each `hello`.
- **`route`** (Radius; the macOS app, which reads it only as the page's history moving, for its Back and Forward, and
  sends `navigate` for its Home): the page tells its route at each host `hello` and after each change of its history entry, also
  one that keeps its address (Back off a sheet, which is an entry at the same address: `replace`); a state written in
  place of the entry is none. Its key is the page's path and query as its address spells them (the URL parser's:
  percent-encoded, an empty query dropped): a plain absolute path, at most 2,048 code points in that spelling, no `//`
  at its start, no backslash, control character or fragment, no `.` or `..` segment (also encoded). Its title is the
  document's, cut to 256 code points. The host never pushes an entry for a move within its Pi: it sends `navigate`, and
  the page follows it without a reload, in that spelling (`/w/a?` is `/w/a`, `é` is `%C3%A9`): a key past the rule once
  spelled so is refused as a key that isn't the page's (`'/w/a?q=' + 'é'.repeat(341)` is 348 code points as sent,
  2,053 spelled); a `navigate` to where the page is, in that spelling, reports the route again. A key is the page's
  whole address, a modal route over it too (`?modal=…`, its last field): a `replace` writes it as given (one without
  the modal route closes it in place), and every `navigate` the page follows is answered by a `route`, also one whose
  write leaves the key as it was.
- **`signIn`**: see "Signed out".
- **`fileDrag`** (the apps): a drag out of the page carries text, which another app takes as words (Finder: a text
  clipping); with this capability it carries the files the page offers too, as the files themselves. In `dragstart`,
  where a drag carries files the page can give (a file's mention: its row in the Files pane, its chip), the page sends
  `drag` with them: at most 100, each by an id of its own (1 to 64 code points) and the name the host writes it as
  (1 to 255 code points, no `/` or NUL, never `.` or `..`). WebKit hands the app the drag a moment after it got the
  message on the same connection: the host takes the latest `drag` for a drag that starts within 2 s of it, and none
  for one that starts later. The host offers each file to where the drag is dropped (a promise, macOS's
  `NSFilePromiseProvider`) and, once the destination asks for it, sends `download` numbered `ask` naming the file; the
  page answers `download` with that `ask` and the file's single-use download address (`Files.download`, `once`), or
  `null` when it can't give one (the file gone, the person's Use withdrawn, an id of no drag). It answers for its
  latest drag's files until its next `drag` or the visit's end. The host fetches the address only on the page's
  origin (another address is `null`), with nothing of its own (the address signs in), writes the file under the name
  in the folder the destination gave, with the person's default permissions, and removes what it wrote when the
  download fails. Over the page itself such a drag would show only files (WebKit offers a drag carrying promises as
  files, and would write them into a folder of its own for a drop: an upload), so the host keeps it from the page's
  web view and tells the page instead: `over` with the point while it moves over the page (`null` once it left), and
  `drop` with the point it was dropped at. The page plays its own drag there with the data its source put on it: the
  drag's enter, over and leave events on the elements under those points, and the drop, as a browser would.

## Native capabilities

Proposed for the iOS experiment. Only an app transport can offer these capabilities. A framing parent cannot
supply keys or shared files or receive a share, even if its `hello` advertises them.

What a phone app does for the page and its plugins (`native.ts` has the schemas and the limits). Each is a capability of
its own: `haptic`, `share`, `keys`, `compose`. The page sends none of these messages to a host that doesn't name it, so
the desktop apps and the shell need no code for them.

- **A visit starts them over.** After each host `hello` the page tells `keys` anew; at `bye` the app takes the row away.
  The host sends each `compose` the page hasn't answered again after each `hello`.
- **`haptic`**: `selection`, `light`, `medium`, `heavy`, `success`, `warning` or `error`, by UIKit's names.
- **`share`**: at least one of `text` and `url` (http or https). The page isn't told what became of it.
- **`keys`**: 1 to 16 keys, their ids unique. A key's `label` is its word, for VoiceOver and where the host doesn't know
  its `symbol` (an SF Symbol's name); `pressed`: drawn as held (a sticky Ctrl); `repeats`: sent again while a finger
  holds it. A tap never takes the focus from the web view, and the host hands `key` over as a person's act (WebKit's
  `evaluateJavaScript` does), as a key may read the clipboard. A `key` the row no longer has is dropped.
- **`compose`**: a text of at most 100,000 code points, at most 20 files (base64, 8 MB of bytes in all), at least one of
  the two. The page puts it into a new session's composer and never sends it; then it answers `composed`. `id` (1 to 64
  characters) is the share's own, the same each time the host sends it, also after the app started again. The page keeps
  it with the draft whose words hold the share's, as long as that draft lasts, so a page loaded again before its
  `composed` arrived only answers the repeat and puts nothing in twice. A draft keeps words, never files: a page load
  before the person sends drops those of a share as any other attachment, also after `composed`.
  `discard` drops a share no composer has yet; one a composer has stays there, and an unknown `id` is ignored. A visit's
  end drops every share no composer has, so the host discards only within the visit it sent the share in.
- **The keyboard.** The host makes the web view end at the top of the keyboard and its row, with WebKit neither insetting
  nor scrolling it, and gives a bottom inset of 0 meanwhile: the page lays out in what is left, its bar and its composer
  both in view.

## Transports

- **An app**: WebKit's message handler `piHost` (the macOS and iOS apps) or WebView2's `chrome.webview` (the Windows app),
  which wins also when the page is framed. The app's messages come as the event `pi-host` on `window`, in `detail`.
- **Framed**: `postMessage` with a parent of another origin (the Radius shell), each message in the envelope
  `{ channel: "pi-host", message }` and nothing else. The page's `hello` goes to any origin; the first host `hello`
  it takes pins the shell's origin, and from then on messages go to it only and come from it only. Before that only
  `hello` goes. Each host `hello` taken that transfers one port gives the page its departure port, the latest only: a
  hidden document's window is gone, so its `bye` goes there.
- A tab, or a parent of the page's own origin, has no host.

## The fixture

`fixture/` is what hosts serve on the Pi's origin and load: `stand-in.html` (the signed-in page's real bridge, laying
itself out by the values and showing them in `[data-stand-in-values]`), `stand-in-signed-out.html`, and
`conformance.json` (`conformance.ts`'s cases: how each side takes each message, the route keys, and traces of the
host's and the apps' window's rules, which `reference-host.ts` and `reference-window.ts` follow; the native
capabilities' messages in lists of their own, `nativeHostMessages` and `nativePageMessages`, for the hosts that name
them). `fixture/build.ts`
builds them, and the plugin's `signed-out.generated.ts`, from the page side's code; all are committed.
