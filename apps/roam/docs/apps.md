# Apps

## What runs where

Apps are page data: the server never reads them. Every app is global; a place picks its app with Opens with.

| File (`apps/roam/`) | What it holds |
| --- | --- |
| `src/things/apps.ts` | `appView`, `AppProps`, the `Apps` registry (the base's, `/v1/web`) |
| `src/things/app-order.ts` | `pickApp`, `pickHomeApp`, `appOfLink`, `arrivalOf`: which app draws and where a link or a move lands, pure functions |
| `src/things/default-app.ts` | `DefaultApp`: the install's home app, set by an owner |
| `src/things/page-view.ts` | the page host: resolves the address, writes what draws into it |
| `src/things/view-host.ts`, `src/things/destination.ts` | links and moves to a target (`useLinks`: `href`, `open`, `replace`; `Destination`) |
| `plugins/chrome/switcher.ts` | the page's apps: every listed app, for the corner button's menu, the apps sheet and the app tiles |
| `plugins/things/app-cannot-show.tsx` | `AppCannotShow`: what an app shows for a place it can't show (the base's token, the things plugin's component) |
| `plugins/coding/` | the app `pi.coding.app`, which Pi opens with (its starter pass) |

An app draws where the address names it (`?app=`), where a place on the path opens with it, and at home:

```tsx
// coding/web.tsx (shortened): Pi opens with it (its starter pass sets Pi's Opens with once), so it draws Pi and below
appView(self, { id: CodingApp, title: messages.message("app"), icon: CodeIcon, component: CodingAppView,
  route: codingRoute });

// apps.ts: what the app gets
type AppProps<R = undefined> = {
  readonly root: WorkspaceId | null;  // the top of the run naming it in Opens with that reaches the target; else null
  readonly path: readonly PathRow[];  // Pi down to the address's workspace: { workspace, kind, name, present }
  readonly focus: Target | null;      // what the address names; null at home and at the app's start (its root)
  readonly route: ViewRoute<R>;       // its own piece of the address, after "-"
};
```

A workspace kind whose workspaces should open in an app answers `opensWith` from its `making` (written in the make's
commit; the people there may change it in Settings):

```ts
// rc-team/server.ts
workspaceServer(host, Hub, { making: async () => ({ opensWith: { kind: "app", app: HubApp } }) });
```

An app nobody should pick registers with `listed: false`: Switch app, the corner button, the app tiles and Opens with
leave it out (Opens with still shows it where it is the choice already), and it is never home's first app; it draws
wherever the address names it (the test app's `roam-test-app.unlisted`, `test/plugins/test-app/web.tsx`).

An app that decides on the chrome itself (a child's game lab) registers with `chrome: "app"` and calls
`useChrome(visible)` (`/v1/web/chrome`) while it renders: the frame (`chrome/frame.tsx`, through the chrome's own
`ChromeChoice`, no export) keeps the chrome hidden until the first call, so it never flashes, then shows or hides it as
the app says, live; unmounted, the app's choice is forgotten. While the page's first address loads, no chrome draws for
anyone (what draws it isn't known yet). The lab says `useChrome(editor && !viewAsChild)`: its child gets the robot
alone, its parent the chrome around it.

An app can instead request space in the title bar with `extendIntoTitleBar: true`, as the coding app does for
a session's tabs. An app can't combine this with `chrome: "app"`.
On desktop web and in the Radius shell, while the view has not failed, the bar lays its items over the app's top at
the row's end. The app draws the row, keeping its controls in the row's free space (`useTitleRow`, "The chrome around
an app"). On phones and in the macOS and Windows apps the bar stays above the app. ⌘K and the page's other commands
stay on.

An install's default home app (`DefaultApp`) that isn't registered (its plugin removed) is passed over: home
draws the first listed app (`pickHomeApp`); nothing to migrate.

An app id is made by `<plugin>Plugin.app(name)` (`pi.coding.app`); a
duplicate id is reported and stays with the first plugin by name (`src/things/apps.ts`; no registration checks whose
name an id is: make yours unique with your plugin name), and the address carries it as page.md "The address and
links" says.

## Which app draws

First match (`pickApp`):
1. `?view=<id>`: no app; the target's view by the order.
2. `?app=<id>` naming a registered app; its `root` is the top of the run naming it (below) where the
   path picks the same app, else `null`.
3. The path's app: the deepest path row, present or inert, whose Opens with names a registered app (it holds below).
   It is rooted at the highest row of the run naming it (a view or an unregistered app passes, another app ends it).
4. No app: the target's view by the order, ending at Settings (a view Opens with is read there, for its workspace
   only).

```text
/w/<pi>/<project>/<deploy-fix>?app=pi.coding.app                        the coding app on Deploy fix
/w/<pi>/<project>/<deploy-fix>/-/~settings?app=pi.coding.app             the app's piece: Deploy fix's Settings face
/w/<pi>/<project>/<deploy-fix>?app=acme.board.app                       Board, from Switch app there
/w/<pi>/<project>/<deploy-fix>?view=pi.transcript.session                the session's own view, no app
/w/<pi>/<project>/<deploy-fix>/settings                                  the generic Settings face, no app
```

The page host writes its pick into the address in place (no history step). Inert rows count: Kim, a guest of Deploy
fix only, gets the coding app rooted at Pi (Pi's Opens with, carried on her inert row). While the next address loads,
the app drawn last stays mounted, so its frame survives every move inside it.

**Home** (`/`) is drawn by an app with no path and no focus: `?app=`, else `DefaultApp` where registered,
else the first listed app in plugin order (`pickHomeApp`; Chord's plugin order, by `PluginPath`, the folder path). A
fresh Pi's default is the home plugin's app `pi.home.app`: its server calls `Things.offerDefaultApp({ app })` at start,
which sets the default only while none is set, so an owner's choice (Start app under This Pi in Preferences) is
never replaced. Home draws a tile for Coding, then one for every plugin that adds one (`homePart` with `slot: "tile"`, `/v1/web/home`;
recipes.md, "I want my app on Home: a tile"): registering an app puts none there. To list every app but the one drawing the page,
a launcher can use `AppTiles` (`/v1/web/chrome`: the page's listed apps, `chrome/switcher.ts`, `entriesOf`).

## Rules

- **The app decides what the focus shows:** its own screens for the kinds it knows, anything else the focus's own view
  by the order: `<HostedView target={focus} piece={route.inner} onPiece={onPiece} />` with no `view` draws what the
  order picks in a tab, the view, else the generic Settings face where the order ends there (a kind with no view; a test
  finds it by `[data-things-settings="thing"]`), else "Not available"; nothing while the order loads, and its words
  where it failed. The base's full-page Settings face is never inside an app. An app drawing its Settings face its own
  way (the coding app's, titled by its header and with its own Manage rows) reads the order through the kit's
  `useViewOrder`.
- **Persistent chrome stays mounted** (a rail, a drawer, header data): each component holds what it draws with the
  ordinary hooks, and the chrome is never unmounted while the app shows: a collapsed sidebar hides it, a phone's drawer
  keeps it while closed (`Drawer.Portal keepMounted`, hidden and inert), so its holds, folds and scroll position wait
  for its return and reopening sends nothing.
- **The app owns its piece, never the address.** It declares a `RouteShape`, reads `route.value`, moves with
  `route.go` (a history step) or `route.replace`, and hands `route.inner` to what it hosts. `parse` is a trust
  boundary: what it can't read is `undefined`, and the host falls back to the start. Prefix segments with `~`
  (`~settings`) so they never collide with an id that starts a hosted view's piece.
- **Link and move by the target's ids** ([page.md "The address and links"](page.md#the-address-and-links)):
  `useLinks()`, `links.href(target, to?)` for a link, `links.open(target, to?)` for a move, `links.replace(target, to?)`
  for a correction in place. Where they go from your app is one rule (`appOfLink`, below, "Where a move goes"), applied
  when the address arrives: a link reads nothing while it renders, so a list of links holds nothing (a hold per row
  would be one server object per row, and nothing below the page bounds the holds a page makes). Only Switch app, the
  corner button's menu and the tiles name an app whatever the target says.

  ```tsx
  const links = useLinks();                // the same object while the drawing app and link base stay
  rows.map((row) => <a key={row.workspace} href={links.href({ kind: "workspace", workspace: row.workspace })}>{row.name}</a>);
  <a href={links.href(space, { kind: "piece", piece: route.format({ kind: "space", tab }) })}>{name}</a>; // stays here
  links.open({ kind: "workspace", workspace: session });  // a session known by id alone: a move, the same rule
  ```

  A link carrying your piece (`{ kind: "piece", piece }`) stays in your app; `{ kind: "app", app }` names another
  outright ("Open in Coding"); `{ kind: "default" }` leaves your app for the target's defaults.
- **Settings stay in your app.** Declare the piece that shows the focus's Settings face, `appView(self, { ..., route,
  settingsPiece: SETTINGS })` (the coding app's `{ kind: "settings" }`, `~settings`), and draw `<Settings target={focus}
  />` there. Then `links.open(target, { kind: "settings" })` (and its `href`) from your app (your ⚙, the Settings face's
  own rows) stays in it. Without it the base's full-page Settings face shows, no app drawing it; a `/settings` address
  is always that generic face.
- **Where an app draws comes from Opens with:** `coding/starter.ts` sets Pi's Opens with to the coding app once per
  Pi, while it is `null`, and records that it decided, so an owner's later choice in Pi's Settings is never undone.
  Read then set, two steps: an owner changing it in the very instant of the plugin's first start is out of scope.
- **Desktop and phone.** From 48rem the rail is a sidebar (Elanor's `Sidebar`); below, a left drawer that is a sheet
  ([page.md "Back and history"](page.md#back-and-history)), closed through the sheet when the viewport widens. The
  sidebar's control (`Sidebar.Trigger`) in the rail's foot collapses it to a narrow rail and opens it
  again (its name and tooltip say what it will do, its expanded state says what is shown). The compact rail shows
  **+ New** (no ⋯; named "New session" where the root makes sessions) above **Search** at its top
  (`coding/rail-compact-top.tsx`, below the session tabs' band when they went up into the title row), and stacks Inbox
  and Settings above Expand in its foot, each named in a tooltip. The list stays mounted while hidden to preserve its
  folds and scroll position. The main area takes the extra space without animation or a history step. In the
  expanded sidebar and phone drawer, **+ New** and **Search** each have a row, in that order.
  Their icons align with the root's rows and their labels with a place's name. Like the other rows, **+ New**
  shows ⋯ on hover, on keyboard focus and while the menu is open. Escape restores keyboard focus.
  Clicking outside the menu leaves focus off ⋯. On phones and devices without hover, ⋯ stays visible.
  Every row is one grid at every depth (its lead: its icon or a place's fold, its chevron always shown on a device
  without hover, a session none, starting with its name; its name; its end: one right-aligned cell holding a time, an
  origin or a count, or a session's status mark in its time's place while it has one, ⋯ shown in that cell in place of
  either on hover, on keyboard focus or while its menu is open, no box kept for a mark a row hasn't, so the marks and the
  times all end at the rows' edge; on a phone ⋯ after the cell; a failed session's menu starts with its failure, as ⋯
  covers its mark on a hover), a level nesting one icon and its gap (28 px), so a
  place's sessions, folders and things start under its name. Hovering over a row whose name ends in an ellipsis shows
  the full name in a tooltip. On desktop, root rows leave 22 px at the start and 16 px
  at the end. In the phone drawer they leave 16 px on both sides (8 px inset and 8 px row padding). No lines divide
  the rail. The gap between Pinned and the tree is 12 px, as is the gap between the root's last row and Global;
  sections stand 8 px apart (`coding/rail.module.css`).

  An open place with no rows shows a note, as does the empty Archive. A place with no sessions or places says
  "Nothing here yet". With things shown, the note appears only if none of them shows either. The tree leaves out
  sessions while Pinned shows them. If that leaves the place with no rows, the note gives the count instead:
  "1 session in Pinned".
  The things switch shows none, content (its first value) or all. With content or all, a place's content (its things
  whose kind has a view of its own: a document, a board) shows at its top, above its sessions. With all, a place's
  other things follow its places, and a session folds over its own things (its chevron alone as its lead; folded
  until the person opens it), which open in its area. Inherited and disabled things are muted a step,
  and an inherited one names where it comes from only below Global. When expanded, the border is a splitter: drag it or
  use the arrow keys to resize. Reopening restores that width, kept per person on the device (`coding/rail-width.ts`, a
  stored page slot set as a drag ends; a width dragged to 0 is kept as 0, the stylesheet's minimum showing); the compact
  rail has no splitter. The collapse choice is kept per person on the device (a stored page slot of its own beside the
  things switch: a window's width is the device's). A phone has no collapse: the drawer is already out of the way,
  behind ☰, the coding app's one title bar item (a `TitleBarItem`, starting the bar's row). In the shared phone
  bar (`useSharedPhoneBar()`), Coding gives the bar its sidebar button through `usePhoneNavigation` instead.
  The button goes before the host's switcher.
- **The rail's foot** (`coding/rail-foot.tsx`) keeps the Pi mark in its brand colours at the bottom left (Mario, 2026-12-20), a link to Home (`/`,
  tipped "Home"). Collapse sits to its right on an expanded desktop, Expand above it in the compact rail.
  Inbox, Things and Settings sit at the right on an expanded desktop and in the
  phone drawer. In the shared phone bar, open the account through Profile in the right menu. Elsewhere the account
  sits at the end of the bar.
  The things switch is an icon button turning none, content, all, none again (its icon layers, one, two or three:
  `coding/rail-things-icons.tsx`; no pressed state), its name and tooltip saying what a press does ("Show content", "Show all things", "Hide
  things"); it writes the rail's stored switch (`coding/rail-switches.ts`) through the model (`thingsShown`,
  `showThings`, which the frame passes the foot). The collapsed sidebar's compact foot leaves it out: there is no list to fill.
- **Inbox** (`coding/rail-inbox.tsx`) is an icon button in the rail's foot, left of the things switch (in the
  compact rail above Settings), for every reader who is a person, also one who cannot create sessions. It reaches
  `RailFootView` through the foot's model (`inbox`), so a replaced foot draws it too. In the phone bar shared with
  Radius, the right menu takes an Inbox row instead of the foot. Its menu button shows a dot for waiting requests,
  and the row shows the count up to 99, then 99+.
  A 6 px blue dot overlaps the icon's top right corner while requests are waiting, in the compact rail too. The
  frame's `useInbox(person)` keeps the count up to date. Screen readers announce the exact count on Inbox (its
  tooltip says "Inbox" alone), and **Waiting for me** shows it when at least one request is waiting.
  Inbox opens in the main area at `~inbox`. Its button stays pressed while Inbox is open.
  A second press returns to the last ordinary screen, including the focused session tab, as Settings does.
  Inbox uses `TitledPage` from `/v1/web/things` for the Settings column
  and header. The page announces its name without moving focus to the title. Back returns to the previous
  Coding screen. On a phone the list takes the sidebar drawer's history entry. Selecting a request on
  desktop uses the same split layout as Global Settings. The list and detail scroll independently. When
  the rail leaves too little room for both, only the detail is visible. On a phone the request opens in
  the same bottom drawer as ⋯. The drawer fits the request up to its viewport limit, then the form scrolls.
  Closing the detail returns focus to the row or, if it disappeared, the Inbox region, which is no control and shows
  no outline.
  Direct links to `~inbox/<request>` still open the request as a page.
  The up and down chevrons for **Previous request** and **Next request** follow the waiting list's order,
  loading older rows as needed. They stay in the header while the form scrolls. On desktop the
  list keeps the selected row in view. Selecting another row or using the chevrons reuses the same
  history entry at `~inbox`. Back closes the detail.
  `RequestBrowser` from `/v1/web/things` remembers each Question's draft until the detail closes.
  When the selected request leaves the list, the next waiting request opens, falling back to
  the preceding one. Clearing the last request closes the desktop pane or phone drawer and returns
  to the empty Inbox, which shows a checkmark beside **All caught up**.
  **Waiting for me** lists requests from all workspaces together, newest first. Loading more appends older requests.
  The icon or initial, requester, visible session and age or menu align on the first line.
  A named workspace sits below the text. Sessions in Global omit this line entirely.
  With no visible session, the row uses the most specific visible workspace as its title.
  Long names truncate in the list. In the detail, a title longer than two lines has a button to expand or collapse it.
  The subtitle shows the workspace when relevant, the time and **Open in session** when available.
  The request and reason wrap below.
  Group decisions show how many recipients have responded.
  On desktop, hovering over or focusing a row swaps the time for ⋯, which opens a menu. On phones ⋯ stays
  beside the time and opens a bottom drawer. **Open in session** goes to the same committed conversation entry
  as the detail when the reader has access. **Decline** appears for requests the person can still answer.
  Rows without actions omit ⋯. Declining from ⋯ updates the count and Inbox badge immediately. The Coding frame
  allows five seconds to undo, then checks the request again and submits the decline. Other recipients may still have a decision to make.
  The list checks for one closed request. Without history, **Waiting for me** appears only when requests are waiting.
  When **History** is available, the two become tabs. Opening History continues
  from that first row, newest requests first. Rows show the outcome, who responded when visible, and the time
  since closure. Only waiting requests contribute to the badge.
  Each tab keeps its loaded pages across tab switches and request details until the Inbox changes.
  The list and detail use the request type's icon from the web facet's `requestForm` registration,
  the same icon as the transcript card. Set the fourth argument to `{ icon: ReviewIcon }` to supply one.
  For a person, the initial takes the icon's place and their name comes first. A plugin keeps its
  **Plugin** label. When the type has no icon, the fallback is a plug for a plugin and Inbox for an agent.
  Agent requests need no byline. Both views use only names visible on the request. The detail
  shows the request's status and context above its answer form. Reopening a resolved Question shows your own
  saved answer when it is available.
- **A session's area** (the coding app's): the transcript and the views opened there (the side entries of
  `SessionParts`, things) in the layout plugin's pane grid, stored per session in the coding plugin's page slot
  `pi.coding.area` (`area-grid.ts`), the focused view and its piece in the app's piece (`~side/<part>/…`,
  `~thing/<thing>/…`). In the coding app's own session screen the grid's top bands of tabs can go up into a shared
  row, all of them or none (`<PaneLayout extendIntoTitleBar />`); a session frame another app places never does.
  On a phone one view shows under a strip of tabs, Back from a view landing on Chat (target §20, "The session's area").
  Chat stays pinned as the open views scroll. The "+" sheet offers the same choices as the desktop menu.
  The session's unopened things follow the side entries, then New… where the reader may make a thing in the session
  (`AddThing` at the session; what is made opens as a tab of that group). Closing a tab returns its thing to the list. While there
  are any, the "+" shows a dot (`UnopenedDot` in `add-view.tsx`), at phone and desktop.
  The area hands the grid its whole stored tree (a view whose
  entry's plugin is away keeps its place, hidden) and applies each edit the grid hands to it by id (`arranged`,
  `applyPaneEdit`). A thing whose view declares `keepMounted` ([page.md](page.md)) stays mounted, hidden, while
  another view shows, in the grid and on the strip alike, from its first drawing on: its view, once the order picked
  it, tells the area (`session-area.tsx`, `PlacedThing`), which hands its pane `keepMounted: true`. A side entry
  declaring `keepMounted` (`sidePart`, the Changes pane) is kept the same way, from its entry. Another app keeps its
  own grids the same way: a stored page slot of its own, a part per what it shows (read back with `parsePaneTree`),
  its whole tree to the grid and the grid's edits applied to it,
  removing a part whose target it meets denied.

### Where a move goes

Two sentences:

- **A place that opens with an app opens in that app; any other place stays in the app you're in.** Example: the
  coding app, which Pi opens with; opening `blog`, which opens with Board, goes to Board; from Board, opening Pi goes
  back to the coding app, and opening a session in blog stays in Board.
- **A thing or a Settings face opens in the app you're in.** Only workspaces open with an app; your app shows a thing
  as it chooses. Example: the game lab's Settings, opened in Game lab, stay in Game lab, and so does a thing opened
  from them.

In code: the page host's `appOfLink(from, target, own, apps)` answers the app a move or a link goes to: the registered
app a workspace's own Opens with names, else your app (`from`, the address's `?app=`); the page applies it when a link's arrival address (`?from=` your
app) lands, with the target's own Opens with from its `Locate` (`arrivalOf`). A target that moves under the page keeps
its `?app=` (nobody moved the page). The coding rail's rows follow the same rule (target §20).

### Switching apps

The title bar has no app switcher. An app is picked from the main area (`AppTiles`, as in `AppCannotShow`'s
ways on), from ⌘K's Switch app (`pi.chrome.switch-app`: every listed app in plugin order, by its title and icon), and
over a whole-page view from the corner button's menu (Home, the apps, the drawing one ✓). Each keeps the current path
with `?app=` (at home, `/?app=<app>`), whatever Opens with says there: this place in that app; moves from there stay in
it until one reaches a workspace that opens with another app. Home is available from ⌘K, the corner button, and
hosts such as the macOS app. In Radius, Home is beside the machine switcher on desktop and in Pi's right menu on
phones. The Radius mark links to Radius itself. The app lists read only page-wide holds (`switcher.ts`), so they
cost a page no wave.

### The chrome around an app

The chrome draws the window's one title bar above every app ([page.md "Phone and desktop"](page.md#phone-and-desktop)),
holding its own items at the bar's end, the same for every app, never folded: the owner's Plugins link, a cloud icon
while reconnecting or offline, and the account (the menu in the shared phone bar). The cloud reports the page's
connection, not the host's machine status. The bar names no app and no screen. An app may put
a control there that must stay in reach while its main area changes, a `TitleBarItem` (the coding app: ☰ on a
standalone phone), and name its screen with a `TitleBarTitle` where nothing else on screen does. The shared phone
bar leaves out this title to make room for the host. The coding app gives a title only while its rail is
out of view (a phone, a collapsed sidebar; `RailHidden`, `coding/screen-title.tsx`, the `CodingScreenTitle` token,
below): the session (its status mark, its
name or a subagent's breadcrumb) or the focus (its kind's icon and name). The place it is in goes under the name,
except on a standalone phone where the two share a line, place first (`pi-roam / tabs`), without the idle session's chat
bubble. No place at Global, where every path starts. Beside the expanded rail, which selects what shows, the bar
names nothing. Settings faces, the start screen and the Plugins page
name themselves in their content. The bar shows the items at its start in tree order (the app frame's first, then the
screen's) and folds what doesn't fit into ⋯ from the end, the same rule at both widths.

The bar's look is a token, `TitleBarView` (`/v1/web/chrome`, target §21 "The chrome"), over a model of the items
(`{ id, node }` each: `TitleBarItem`'s `id`, and a node that shows the item where it is rendered), the title's place
and the chrome's end pieces (`plugins`, `connection`, `account`), with the built-in view as `BuiltIn`. A replacement
moves or drops what it wants by id, any item from anywhere in the page (a session's frame among them):

```tsx
self.contribute(Components, [componentOf(TitleBarView, MyBar, { replaces: true })]);
function MyBar(model: TitleBarViewProps) {
	const { BuiltIn } = model;
	const tabs = model.items.find((item) => item.id === "me.tabs");
	const items = model.items.filter((item) => item.id !== RailOpenItem && item !== tabs);
	return <BuiltIn {...model} account={tabs?.node ?? null} items={items} />;
}
```

Without ☰ (`RailOpenItem`) a phone still opens the coding rail by a swipe toward the inline end across the main area
(not within 48 px of the screen's start edge, the system's back gesture; `coding/drawer-swipe.ts`). In a phone bar shared
with the host (the Radius shell) the rail's button is no item: the built-in view draws it in the host's left slot.

What the coding app's title says is a token too, `CodingScreenTitle { shows, BuiltIn }` (`/v1/web/coding`): `shows` is
the session (`{ kind: "session", session }`) or the focus (`{ kind: "focus", target }`), drawn while the rail is out of
view; a replacement renders a `TitleBarTitle` of its own, none, or `BuiltIn`. A session's machine and folder come from
`useConversationLocation(session, undefined)` (`/v1/web/sessions`: `chosen`, its machine's id and its folder) and the
machine's name from `useMachines(session)` (`/v1/web/environments`); `SessionLocation { session }` draws them in the
folder picker's words instead (the picker itself for a holder of Configure). A phone bar with only the Plugins chip
and the session's name over where it works (`test/plugins/coding-phone-bar`):

```tsx
self.contribute(Components, [
	componentOf(TitleBarView, PhoneBar, { replaces: true }),
	componentOf(CodingScreenTitle, ScreenTitle, { replaces: true }),
]);
function PhoneBar(model: TitleBarViewProps) {
	const { BuiltIn } = model;
	const items = model.items.filter((item) => item.id !== RailOpenItem);
	return <BuiltIn {...model} account={null} connection={null} items={items} />;
}
function ScreenTitle({ shows, BuiltIn }: CodingScreenTitleProps) {
	return shows.kind === "session" ? <SessionTitle session={shows.session} /> : <BuiltIn shows={shows} />;
}
function SessionTitle({ session }: { readonly session: SessionId }) {
	const hold = useWorkspace(session, ["info"]);
	const where = useConversationLocation(session, undefined);
	const machines = useMachines(session);
	const chosen = where.kind === "ready" ? where.chosen : null;
	const machine = chosen === null || machines.kind !== "ready"
		? undefined
		: machines.rows.find((row) => row.machine === chosen.machine)?.name;
	return (
		<TitleBarTitle
			subtitle={chosen === null || machine === undefined ? undefined : `${machine} · ${chosen.folder}`}
			title={hold.kind === "ready" ? hold.held.data.info.name : ""}
		/>
	);
}
```

An app draws the main area to its edges below the bar: no padding, so the app insets what it draws itself (the coding
app's sidebar and screens; home's `Container`). A view and an app whose view failed are inset by the chrome.
`appView`'s `chrome: "app"` lets the app decide at run time with `useChrome(visible)` whether the chrome, bar included,
shows (the game lab hides it from a child) (target §21).

`appView`'s `extendIntoTitleBar: true` requests the window's top row. The macOS and Windows host bridge asks
for a separate bar (`HostNeedsSeparateBar`), even in full screen. The title when the rail is collapsed stays in the
bar beside the window controls. The rail, pane splits and tabs start below it, with no extra spacer.

On desktop web and in the Radius shell a working view gets the shared row. It is as tall as a large control in a
browser (40 px by default, leaving 4 px above the tabs). In the shell it uses the reported titlebar height,
or the bar's usual height if the shell reports zero. The app's main area starts at the row's top. The bar lies
over it across the area's span with no canvas, hairline or drag region of its own. Only its slots take presses,
packed at the row's right end: the page's items
(`TitleBarItem`), its title (`TitleBarTitle`, as wide as its words up to a bound) and the chrome's statuses and
account. What is taken in the row is the union of its regions: the host's (everything outside the area's span), the
chrome's slots, and a control the app's shell puts in the row (`useTitleRowRegion(element)`); the row's free space is
the row less its regions, and the app reads it with `useTitleRow()` (`/v1/web/chrome`; `null` where no app shares the
row). The app draws the row's background, keeps its controls in the free space and marks where the window drags
(`--app-region`); the row's height is `--title-row-block-size`, which the frame sets on its root in this form only, so
a fallback in each read gives the look below a separate bar ([page.md "Phone and
desktop"](page.md#phone-and-desktop), "The row an app shares"). Three kinds of app: one that fills its view with one
component (a game) gets nothing new and keeps `useChrome(visible)`; one of components and a pane composition (the
coding app: the rail and a session's grid) and one of a composition alone decide what lies under the row. The coding
app shares the row: a session's top bands of tabs go up together (`<PaneLayout extendIntoTitleBar />`) only if
the row fits the tab height and has a continuous free span above each top group at least five large controls wide
(200 px minimum). Their empty parts drag the window.
In a browser the rail and its resize grip start at the top if the row is free across the rail's width
(`useTitleRow`). The rail's first row then sits 6 px from the top by default, centred on the tabs. Otherwise,
and always in the Radius shell, they leave the shared row empty. Every other screen starts with that empty
space (`TitleRowSpacer`, `coding/app-frame.tsx`). Settings and hosted views have the app's inset below it (`Inset`);
Start and Inbox keep their own spacing (`BelowTitleRow`), as do a session loading, refused or failed and Pi refused
or failed at home. While the app's root is unknown (Pi loading at home) it draws nothing. The main area still scrolls
in this form, from the row's top: an app sharing the row keeps its content from scrolling under the host's controls
and the bar's items by filling the main area and scrolling its own parts (the coding app: the rail, each screen,
each pane).

Its test hooks: [testing.md "UI tests"](testing.md#ui-tests).

### An app that can't show a place

Any app may draw any place (Switch app's pick, a place opening with it). Decide in your `component` what you handle and
render the base's `AppCannotShow` for anything else: "<App> can't show <place>.", **Open with its default** (the
target's own view, a replace) and the other apps as tiles.

```tsx
// rc-team/hub-app.tsx: the hub app shows what is below a place opening with it
export function HubAppView({ root, path, focus, route }: AppProps<HubMode>) {
  if (root === null) return focus === null ? <Text>{t("noHub")}</Text> : <AppCannotShow app={HubApp} target={focus} />;
  ...
}
```

Never send the reader to the address without `?app=` yourself: the path's Opens with may name your app again.

### Settings screens

In the coding app the rail foot's gear (named Settings) opens Global settings, Pi's Settings face, whose You group
leads on to the person's own modal route (Profile, Preferences); pressed again while Global settings is open,
it closes them, back to the view where the reader entered Settings (even after changing levels; with no previous view
the target's ordinary view or, for a target with none, the app's start). A project's or a thing's Settings are its rail
row's ⋯ Settings, and ⌘K's Open settings for the place or thing shown; the title bar has no gear. The face names its
target in its own head (the kind's icon, the name renamed in place) with its way up, "‹ <parent> Settings"; Back undoes
one move. A thing's Settings has Rename in its Manage, which starts the head's name's edit in place, and Move… and
Delete (`codingManage`); a place's leaves Move, Archive and Delete to its rail row's ⋯.

For a session, **⋯ → Settings** on its rail row opens a tab in the session holding the session's Settings face, the
same sections as a project's (its head, Things, Inherit things, Disabled here, Share, Manage) without the way up and
without Pi-wide kinds (Backup, Radius, Vault). A thing's row opens its Settings face in that tab on desktop or a drawer
on a phone.

A host that names the target itself (a session's pane, by its tab) draws `<Settings target={target} titled="host" />`:
no head, so no Rename row either.
A thing's row on a place's face and New here open the thing's Settings; the row's ⋯ opens its sheet, where Open is a
separate action for its content.

On desktop, Global Settings opens a thing's Settings face to the right of the Things list. Each pane scrolls
independently, and the list keeps its open groups. On phones and in narrow windows, the thing's Settings face
fills the available area. Both layouts use the same address and way up.

A place's **Things** list groups local and inherited things together by kind or interface, then sorts the rows
alphabetically by displayed name. Only individual inherited things show a small, muted origin, e.g. `Session defaults
(from webshop)`. A group shows its name and count and folds open in place, each inherited item labelled. New here
ends the list.
Inherit things follows it, then Disabled here with the count and the option to enable individual things.

An app's settings are best the base's Settings face (`Settings`, target §18; §20 "A place's Settings"): an app that
declares its Settings piece (`appView`'s `settingsPiece`) draws every Settings face opened while it shows in its own main
area, as the coding app does. **An app with Move, Archive and Delete of its own** (a rail's ⋯, row sheets) passes the
Manage rows it still wants on the face: `<Settings target={target} manage={["opensWith", "inheritThings"]} />` (the
coding app's place faces, `codingManage`: every place has its rail row's ⋯, a thing only with things shown, so a
thing's face keeps Move and Delete), so the face doesn't repeat them; an app with no other way to archive or delete (a game
lab, a page no app draws) passes nothing and gets every row the kind's face allows (target §5 `face`, §8). Never a
choice of what makes sense for a kind: that is the kind's `face`. An app that draws a settings screen of its own applies the face's rules below through
the things layer's rule set, `overrideStateOf` (`/v1/web`; the add sheet's offers use it; `inEffectOf` for the one in
effect alone, as the coding rail lists things):
1. **Read the effective value:** one whole management listing of the level (nearest last); per `override` kind
   (`ThingKindsView`), the last row the reader is let in on and not hidden there applies, labelled with `FromLabel`.
2. **Write only at the level.** A thing from above shows its Settings part read-only (`ThingPart`'s `readOnly`).
   Change here (Override here) is `<AddThing workspace={level} start={{ kind, overrides }} />`: the kind's make form
   starts from the one in effect it overrides (`MakeProps.overrides`; never a hidden one: Make one here starts from the
   kind's defaults). Use the inherited one again (here, not fixed, Move) confirms whose apply after, then
   `removeThing({ thing })` deletes the one confirmed.
3. **A kind in `makes` with none applying is still listed,** so Make one here stays offered; the disabled ones from above
   get Enable; a shown one from above gets Disable here too, which disables its kind from above at the level and below.
4. **Things from above get Hide switches:** the listing's rows from above (bare rows too), `hideThing`.
5. **Each control needs its tick** (`held.can.<tick>`, `mayMake`): nothing is offered and then refused; without it a section
   is read only, never hidden.
6. **A place opens with an app** where its Manage's Opens with names one (`{ kind: "app", app }`): the app draws the
   place and everything below it ("Which app draws").

**Careful in a quiet place.** Where "Inherit things" is off (`showsThings: false`), the ones from above are
hidden, and "Make one here" starts from the kind's defaults, never from a hidden one above. For coding tools that is
every tool on, bash included, even where Pi's have bash off. To start from the one above, Enable it first (Enable under
Disabled here); it then applies, and Override here starts from it.

**The coding app's settings are extended through kinds, not sections.** A plugin's setting is a thing kind with a
Settings part: it shows on a place's face like any other (recipes.md, "I want my plugin's settings on a place's
Settings face"). Install-wide settings use `PiSettings` in This Pi (`slot: "this-pi"`), or in Pi's Things section
(`slot: "things"`).

### Built so the look can change

The coding app's rail keeps every rule in a headless model and draws it with replaceable views, so a
redesign changes views and CSS only, never the rules, the data or a plugin's contribution:
- **Model:** `railModelOf(inputs)` (`coding/rail-model.ts`; its types in `/v1/web/coding`, the function the coding
  plugin's), pure functions of plain inputs (the composed registries, the frame's state: the things switch (`RailThings`) and which
  levels are open, the page's lookups, callbacks); the frame's hook (`coding/rail-data.tsx`, `useRailModel`) feeds it.
  What it shows of each level comes from its level source (`model.source`, a `LevelSource`): hooks a view calls where it
  draws, each holding what it reads (`useLevel` for an open level no row holds, the root's and an inert one's;
  `usePathLevel` for a place its row holds that the address opened, its children read; `useRowLevel` for one the person
  opened, its children watched; `useFacts` for a place row's own facts and an open menu's levels; `useName` for an
  inherited thing's origin, its name alone; `useThings`, `useGrouping` unless no things show), each answering its hold's states
  (`LevelAnswer`: loading, unavailable, failed, ready), so a level refused or failed says so and only one on its way
  draws as loading; an open level reads only what it draws (`HeldLevel`: its path, whether the reader is present there,
  its children). The rail is plain recursion: a component per open level, a fold unmounting it.

  The model's `state` (`RailState`) holds the selection and how each level stands. The selection (`RailSelection`)
  names what the main area shows: a workspace or a thing at the place where it appears. Each row reads its own
  answers, so a click or a fold renders only the rows whose answers changed.

  A level opens when the address first reaches it, unless the person folded it. Opening a session shown in Pinned
  leaves the whole path alone because its row is already visible. Page slots per root and level (`coding/rail-folds.ts`)
  store folds and expansions per person on the device. If only the address opened a level, the page alone keeps
  that state.

  The model gives the view the sections in order, all the rows of a level (`level(held)`), its things (`things(...)`)
  and the rows' looks. `linkOf` gives the link to the row's target by id (`useLinks().href`). Dragging the link
  carries the mention `mentionOf` returns, and as its text the full address `addressOf` makes of the link (at the
  Pi's public base once the page knows it, `usePublicHref`; the page's own meanwhile). The composed `MentionTypes` decide which (target §18, "Mentions on a drag").
  `opensIn(row, facts)` names the app a place opens in. `extensionsOf(row)` gives the `CodingRailRowExtensions` entries
  whose `appliesTo(row, model)` holds, for the rows drawn around it. The model also supplies `settingsOf` and `model.menus`.

  For a menu, `levelsOf(row)` names the levels it holds while open. Those levels give the calls each tick grants.
  `menu(row, levels)` gives the items. A move to a target is a link item. The built-in `RailRowView` offers Pin or
  Unpin. A replacement gets neither.
- **Views:** `RailView`, `RailRowView`, component tokens; a plugin replaces one
  with `self.contribute(Components, [componentOf(RailView, MyRail, { replaces: true })])` (a declared replacement wins
  over the built-in one, the first in plugin order among replacements; without `replaces` the coding plugin's own,
  first in plugin order, stays and a second is reported: `test/plugins/coding-rail-replaced`). A view renders the
  model it is given, holds through its level source and calls its actions, a row's menu included (so a view over a
  fixture has its menus: the fixture's source answers its levels); it never reads a grant, `makes` or a registry
  itself. Elanor and design tokens
  only, texts from `messages.ts`, a CSS module per view; desktop and phone are two layouts of one model by
  `useNarrowViewport()`.
- **The foot** below the rail (the sidebar's, the phone drawer's) is a token too, `RailFootView { model }`
  (`/v1/web/coding`), over a plain `RailFootModel` the frame gathers (`coding/rail-foot.tsx`): `frame` (the sidebar,
  `collapsed`; or the drawer and its `close`), `settings` (Pi's Settings: `pressed` while Global settings show,
  `toggle`; `undefined` for a reader not present at Pi) and `things` (the rail's things switch, `shown` and `show`). The
  built-in (`coding/rail-foot-view.tsx`) draws the Pi mark (a link to Home), Collapse (Elanor's `Sidebar.Trigger`) on a desktop,
  the things switch and ⚙, and in the collapsed sidebar ⚙ over Expand. A replacement can choose which
  controls to draw. Search already appears in the rail header.

  ```tsx
  self.contribute(Components, [componentOf(RailFootView, MyFoot, { replaces: true })]);
  function MyFoot({ model: { frame, settings, things } }: { readonly model: RailFootModel }) {
    return (
      <div>
        {frame.kind === "sidebar" ? <Sidebar.Trigger>Collapse</Sidebar.Trigger> : null}
        <button aria-pressed={things.on} onClick={() => things.set(!things.on)} type="button">Things</button>
        {settings === undefined ? null : <button onClick={settings.toggle} type="button">Settings</button>}
      </div>
    );
  }
  ```

  The phone's drawer still closes by its backdrop, a swipe and Back without the foot's `close`
  (`test/plugins/coding-foot-replaced`).
- **Fixtures:** `railFixtures` (`coding/fixtures/rail.ts`, the coding plugin's) are named states of the inputs
  (`freshPi`, `empty`, `emptyPlace`, `loading`, `denied`, `levelFailed`, `tree`, `pinned`, `manyRows`, `longNames`,
  `inert`, `things`, `overridden`, `sameNames`, `managedRow`, `keptRow`, `thingsLoading`, `pluginSection`,
  `noSections`). The built-in sections also use the fixture's level source for their private reads. It supplies the
  pinned Selection rows and the menu's pin call from the same state as the tree. The model's tests read the fixtures.
  The fixture page (`coding/test/fixture-page.tsx`) draws the rail over one state (`/?view=rail&fixture=things`),
  using the registered sections instead of stand-ins. `coding/test/fixture-world.ts` runs it as a page plugin
  beside a copy of the built-ins, so it reads the model and fixtures by path as the built-ins import each other
  (testing.md's copies). To check a redesign against every state at both widths, with no Pi running:
  `PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=… npm test -- plugins/coding/test/rail-view.test.ts --name "draws every state"` (in
  `apps/roam`).

### Renaming in the rail

On a desktop, choose **Rename** from a row's menu to edit its name without opening it. To open it too,
double-click its link: the first click opens it at once, the second selects its name for editing if the menu
offers Rename. For a place that opens in another app, use the menu. On a phone, Rename edits the sheet's title.

Enter or leaving the field saves a changed name. Escape cancels. A refusal leaves the draft in the field and
says why below it.

### Searching sessions and messages from the rail

The magnifying glass in the sidebar or phone drawer opens the same menu as Cmd+K. The drawer closes first.
The empty field shows commands for the active view. Typing ranks those commands alongside session titles and
other destinations. Enter opens the best match, with commands winning ties against destinations. Arrow keys
choose a different result. Commands keep their shortcuts and **⋯ → Change keys…** while filtering.
The menu searches session titles across projects the reader can access. Choosing a title opens the session.
The containing workspace's name appears beside the title for sessions outside Global. **Switch session…** still
lists nearby sessions by recency.
Documents keep the scope of their mention source.

The Session search plugin contributes **Search messages for “…”** to Cmd+K when an app can open transcript
entries. Coding provides this through `TranscriptEntryLink`. The rail button and session title matches still
work with Session search off. Choose the command to search readable messages across sessions.
The menu carries the query into the **Search messages** page, where the reader can edit it.
Choosing **Search messages…** in the empty menu starts with a blank field. Only this page queries the
message index. A result shows the session title
followed by the visible parent path, if any. This heading stays on one line. Hovering reveals the full heading
when it ends in an ellipsis. Below it, up to two lines of the message show matches in bold. If the first match
would be cut off, the excerpt starts at that match. Older messages may be missing.

Only message results show a timestamp at the top right. Messages sent today show the local time. Older messages
show the month and day, with the year included only outside the current year.

A message result follows an ordinary link to the current session path by ID. The Coding app piece
`~c/<conversation>/~entry/<entry>` names the exact message in that conversation, even if the session's main
conversation changes or the session itself is Coding's app root: a message of the main conversation is revealed in the
transcript, which keeps the reader's place while it stays on screen; one of another conversation (a subagent's) opens
that conversation's tab without changing the address. Copying or reloading the address therefore still opens the exact
message, not just the tab.
A new destination takes the menu's history entry, so Back returns in one step.
Choosing the same result again jumps back to that message in the current history step.
The transcript opens with ordinary Read admission and says when a message cannot be reached.

### Opening the conversation from the Inbox

A request with a committed card and transcript Read offers **Open in session**. It follows the exact
entry in the conversation that asked and highlights the card. For a subagent, this opens its tab. The conversation
takes the request detail's history entry, so Back returns to the Inbox list on desktop and phone.
On a Question card, an eligible recipient can type a reply or select a choice and
press **Submit**. **Decline** closes the question for everyone without
sending an answer. A recipient without transcript Read can still answer in the Inbox.

The [request form](target-api.md#13-requests-and-the-inbox) registered by the type's plugin appears in both
places. An open card shows the type's `waiting` text or the translated default. The detail omits the default
when the form already asks for an answer. For a yes-or-no request, **No** sends a negative answer and
**Decline** sends no answer. A card can open the full sheet for a decision that
needs more information. **Give role…** opens the workspace and role choices. The Inbox detail, transcript
card and its approval sheet show who would receive the role, for example **Role recipient: Juniper's agent**.
Without transcript Read the session's name and link stay hidden; the role recipient is shown as an agent
whose session name is unavailable. **Make…** opens the chosen kind's Make form. Its request title uses the
kind's display name or the interface owner's heading. If neither is available, the title is **Make a thing**.
Opening either sheet leaves the request pending. The sheet closes when the request shows your new answer
or decline. The card stays in the conversation. A failed submission leaves the sheet open for retry.
Requests raised by an agent from a tool place a card in the asking conversation, including types declared by plugins.

While a sheet rechecks access, it hides the form and keeps your edits. If you still have access, you can
continue where you left off. Closing the sheet discards those edits. In particular, reopening **Give role…**
starts with the requested workspace and role, even if you previously picked a broader grant.

### The rail's extension points

`CodingRailSections` accepts header controls and groups, each an entry of a place registry
([page.md](page.md), "Extending the page: three mechanisms"): `{ slot, part, order, component }`, its `component` getting `{ root, model }`
and holding what it draws. The default rail draws each slot by `order`, with ties in plugin order. A replacement `RailView` receives the
full ordered list in `model.sections`. The rail stays mounted even when the phone drawer closes.

- **A header control** uses `{ slot: "header", part, order, component }`. Render an Elanor `Button` with
  `hierarchy="tertiary"`, an `iconStart` and a localized label. The rail stacks these buttons below **+ New**
  and aligns their icons and labels. Search (`pi.coding.search`) has order 2: order 1 places your button above it,
  3 below. The compact rail shows no header sections.
  Search renders the commands plugin's `CommandMenuButton` with its label as children and the phone drawer's
  `close` as its `onPress`. Header contributions stay mounted while the menu is open.
- **A group** uses `{ slot: "body", part, order, component, title? }`, below the header actions. Pinned
  (`pi.coding.pinned-section`) has order 10, Places (`pi.coding.places`) 50 and Archive
  (`pi.coding.archive-section`) 90: an order between 50 and 90 puts your group below the tree, above Archive. Draw
  rows through `RailRowView` so they open and have the menu.

  The rail draws a `title` above the section even if the section draws nothing. Without a `title`, an empty section
  takes no room. Pinned omits `title` and draws its own label when the reader has pins. It uses Elanor's group
  label, like "Global" above the root's things.

  Pinned lists sessions below the root by the reader's own mark (`pi.coding.pinned`). It reports the ids on the
  pages it shows to the frame through a private context. The tree leaves out exactly those sessions. A pinned
  session on a later page stays in its level until More shows it. A mark that arrives before the list changes
  moves no row. If the list is refused, Pinned draws nothing.

  Pin or Unpin comes first in a present session's menu, and only when the list is ready. In the coding app's
  session frame, ⌘K offers the same action as **Pin session** or **Unpin session**, even with the sidebar
  collapsed or the phone drawer closed. A `SessionFrame` placed by another app offers neither.
- **How your kind's rows look:** `CodingRailRows`, `{ kind, icon?, mark?, line?, actions?, prehold? }` (the first in
  plugin order wins a kind). `prehold(row, preHold)` runs on a press of a row's link, before its click: what the
  screen it opens holds first, asked for while the page still locates the address (the rail holds the row's `Locate`
  itself, `preHoldLocate`); the session kind's holds the session's workspace with its row facts and its main
  conversation, so a switch draws the transcript after one round trip. A kind giving `mark` (a status, as sessions' rows do) keeps a box for it last at each row's end, after
  the line, empty while there is no mark, and its rows have no lead (they start with their name), but for a present
  place's, which keeps its fold as its lead: the model's `RowLook.lead` says which.
- **A menu item:** contribute `{ id, title, order, icon?, appliesTo?, run }` to `CodingRailActions` for rows of any
  kind. Put a kind's own items in its `CodingRailRows` entry. `order` places items among the base items, from
  Pin or Unpin at 2 to Settings at 90. Slots 70-89 fall between Share and Settings. Archive and Delete… always
  end the menu, apart from the other items because neither can be undone.
  `run(row, ctx, links)` calls, or moves through `links.open(target, to?)` (the rail's `useLinks().open`: `run` is no component, so it has no hook of its own).
- **Rows around a row in the tree:** contribute `{ id, order, appliesTo(row, model), before?, after? }` to
  `CodingRailRowExtensions` (`/v1/web/coding`). `appliesTo(row, model)` runs for workspace rows in the tree (Places),
  not for Pinned, Archive or the things view. For each matching entry, `before` renders its `SideNavigation.Item`s
  immediately before the row in the row's level list, at the row's own depth, and `after` renders its
  `SideNavigation.Item`s immediately below the row, nested one level deeper (the row's children's indent, in a list
  core provides). Both components get `{ row, model, active }` (`active`: whether the main area shows this row). Draw
  each row through `RailRowView` so it opens, shows its mark and time, and has its row menu. Entries are ordered by
  `order`, ties in plugin order; an `id` contributed twice is reported and the first kept. Use this for related rows
  around a row (a parent above, children nested below); a new group of rows stays a `CodingRailSections` group.
- **The tree can't go** (Places is always drawn); a plugin wanting its own rail replaces `RailView` (`componentOf(...,
  { replaces: true })`), and its own foot `RailFootView` ("Built so the look can change").
- **The start composer** is a token too, `StartComposer` (`/v1/web/coding`): another app places it to start sessions
  as the coding app's start screen does, with `onStarted` getting the session its first message made while it still
  shows (left out, the session opens in its app; `test/plugins/coding-start-probe`). It is the session composer's
  equal: its parts, the attachments among them (held until the first send, then uploaded into the session it makes),
  and a drop zone from its mark to its field. It stands in the conversation's column (the transcript's
  `TranscriptColumn`), so it fills its place's width; it stands where a session's composer does where its place is as
  wide as a session's view and adds no side inset.
- **The session frame** is a token too, `SessionFrame` (`/v1/web/coding`, `{ session }`): another app places a whole
  session in its pane as the coding app shows it (area with its side views, subagents' bar, who else is here, composer), with a header of
  its own at the frame's top (the session's mark and name, Things · N, the `SessionParts` header
  items), which the coding app's own session screen has not (its rail says which session shows; it still holds the
  session's presence). Its focused view and conversation are its
  own state, never the address (no history step: Back is the placing app's); its layout is the session's stored area,
  as in the coding app; its header has no settings button (a session's Settings are the coding rail row's ⋯); several
  frames on one page keep theirs apart (`test/plugins/coding-frame-probe`).

- **A session's tabs** are a model the area gives everything it draws, `useSessionTabs()` (`/v1/web/coding`): the
  open views (show, close, keep a pending one), the side entries "+" offers and the session's things not open (open
  either), the area's element. On a phone the strip above the view is a token over it, `SessionStripView { tabs }`: a
  replacement draws another strip, or none and the tabs elsewhere, a `TitleBarItem` (it renders inside the area, so
  the title bar shows it, by its id where a `TitleBarView` replacement puts it) or a drawer at the screen's end opened
  by a swipe (`useDrawerSwipe({ side: "end", within: tabs.area, … })`, the rail's own swipe mirrored, its drawer's
  sheet closed by Back). Back from any view returns to Chat on a phone, so a strip-less area still gets back to the
  conversation (target §20, "The session frame"; `test/plugins/coding-tabs-replaced`):

  ```tsx
  self.contribute(Components, [componentOf(SessionStripView, MyTabs, { replaces: true })]);
  function MyTabs({ tabs }: { readonly tabs: SessionTabs }) {
  	const sheet = useSheet();
  	return (
  		<TitleBarItem id="acme.tabs">
  			<button onClick={() => sheet.open("tabs")} type="button">{tabs.views.length}</button>
  			{sheet.isOpen("tabs") ? (
  				<SheetFrame onClose={sheet.close} title="Views">
  					{tabs.views.map((view) => (
  						<button key={view.pane} onClick={() => tabs.show(view.pane)} type="button">{view.title}</button>
  					))}
  				</SheetFrame>
  			) : null}
  		</TitleBarItem>
  	);
  }
  ```

## Latency and cost

- **Holds name what they read** ([page.md](page.md)). The rail holds one `Workspace` per open level and per present
  place row shown, none per session row. A level's row watches `children` only while open. The pin commands for the
  session shown watch `children` on its parent's hold even behind a fold. They need the reader's mark on the session
  row and share the transcript's `MyMarks`.

  A session's menu holds `MyMarks` to set the pin. For Unpin it also holds `Locate` to find the nearest visible
  place. Both menu holds end when the popup or sheet closes, even if a dialog it opened stays open.
- **Paged lists in chrome take the app's screen:** `useSelection(PinnedSessions, { workspace: root, screen:
  CodingApp })` keeps one list for the app's life. Without `screen`, the list belongs to the history entry.
- **Page-wide holds belong in the first wave.** A page hold that walks levels adds a wave per level to every reload;
  the app tiles read only the `Apps` registry, Pi and `DefaultApp`.

## Footguns

**Chrome unmounted while hidden.** A drawer that unmounts its content when it closes lets go of what it holds; a
reopening after the linger fetches again and waits.

```tsx
// wrong: the closed drawer unmounts the rail
{drawerOpen ? <Drawer.Root open><Drawer.Portal>…{rail}…</Drawer.Portal></Drawer.Root> : null}
// right: the drawer keeps the rail mounted, hidden and inert while closed; the rail holds what it draws
<Drawer.Root open={drawerOpen}><Drawer.Portal keepMounted>…{rail}…</Drawer.Portal></Drawer.Root>
```

**A focus forced into one view.**

```tsx
// wrong: always hosts one view, "Not available" for every focus that doesn't offer it
return <HostedView target={focus} view="acme.team.board" piece={route.inner} onPiece={onPiece} />;
// right: no view named: the order's pick, Settings where it ends there
return <HostedView target={focus} piece={route.inner} onPiece={onPiece} />;
```

**A workspace gear that leaves the app.**

```ts
// wrong: the gear leaves the app for the place's defaults
links.open({ kind: "workspace", workspace: level }, { kind: "default" });
// right: the level's sheet in the app's piece ("All settings" leads to the face)
route.go({ kind: "settings", section: undefined });
```

**A segment that names nothing here.** `~settings` on a thing's address falls back in place:
`useEffect(() => { if (misplaced) route.replace(MAIN); }, [misplaced, route]);`

Addresses built from an id: [page.md "Footguns"](page.md#footguns). A frame of your own that switches among targets
itself is keyed by the one it shows: [page.md "Memo and keys"](page.md#memo-and-keys).

## Reference code

- Registration: `coding/web.tsx` (its own registries served by `compose` from
  `coding/registries.ts`, its own entries contributed like any plugin's).
- `AppProps` dispatch: `coding/coding-app.tsx` (`CodingAppView`: the rail's root from `root`, the path or Pi's hold, its
  links from its own id, `CodingApp`; `Frame`: keyed by root, its rail's model (`useRailModel`); `Main`: the focus, or
  its Settings face at `~settings`; `HostedFocus`: the order's view hosted, its Settings face where the order ends
  there).
- Route shapes: `coding/app-route.ts` (a tagged piece with a section id checked at the boundary, `parse` as trust
  boundary).
- The frame: `coding/app-frame.tsx` (the drawer kept mounted; `Inset`, `BelowTitleRow` and `TitleRowSpacer`, the row's room kept empty);
  `coding/rail-data.tsx` (`useRailModel`: the frame's state and the model; `FRAME_LEVELS`: the level source, each hook a
  hold of what its caller draws).
- Models and views: `coding/rail-model.ts` (rules as pure functions per level; rows kept by their held level, so
  memoized lines draw again only for their change), `coding/rail-row-view.tsx` (`RowLine`: the model's derived values
  as memo props, the menus apart so a fold or a move renders no line), `coding/rail-menu.tsx` (an open menu holding
  its levels), `coding/fixtures/` (a level source answering a named state).
- Lists: `coding/rail-sections.tsx` (Places: plain recursion, `OwnLevel`, `RowLevel` and `LevelView`, a component
  per open level holding what it draws; Archive, a section of its own).
- `coding/session-frame.tsx` (composer only with `send`; `SessionParts` picked by `session-parts.ts`); its area
  `coding/area-grid.ts` (the stored area and the placement rule), `coding/area-moves.ts` (the address and history),
  `coding/session-area.tsx` and `coding/session-strip.tsx` (desktop grid, phone strip); `things/add-thing.tsx`
  (`AddThing`'s `added`: a late make opens nothing).
- Settings screens: `things/workspace-settings.tsx` (a place's Settings face: Things by kind, only the
  effective `override`), `src/things/override-state.ts` (`overrideStateOf`, for an app's own screen),
  `coding/settings-route.tsx` (`useRailExit` returns from Settings and Inbox, and `codingManage` selects the Manage
  rows by target).
- Once per Pi: `coding/starter.ts` (Pi's Opens with set while `null`, a record), `coding/test/starter.test.ts`.

## Where to read next

- [target-api](target-api.md), by need: §21 "Which app or view draws", "An app that can't show a place", "The
  address", "Home",
  and only the switching paragraph of "The chrome"; §20 "A place's Settings". "(planned)" marks unbuilt parts.
- [recipes.md](recipes.md): "I want an app", "I want my app's sidebar to stay loaded", the coding app's extension
  points ("I want my plugin's settings on a place's Settings face", "I want my own group in the coding rail", …), "I
  want a settings screen per level in my app", "I want my app on Home: a tile", "I want an app for home".
- Source: `src/things/page-view.ts`, `view-host.ts`, `use-view-order.ts`; tests `test/things/app-order.test.ts`,
  `coding/test/`, `chrome/test/corner-button.test.ts`.
