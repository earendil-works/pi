# Apps

## What runs where

Apps are page data: the server never reads them. Every app is global; a place picks its app with Opens with.

| File (`apps/p4/plugins/`) | What it holds |
| --- | --- |
| `things/apps.ts` | `appView`, `AppProps`, the `Apps` registry |
| `things/app-order.ts` | `pickApp`, `pickHomeApp`, `appOfMove`: which app draws and where a move goes, pure functions |
| `things/default-app.ts` | `DefaultApp`: the install's home app, set by an owner |
| `things/page-view.ts` | the page host: resolves the address, writes what draws into it |
| `chrome/switcher.ts` | the app switcher: Home and every listed app |
| `things/app-cannot-show.tsx` | `AppCannotShow`: what an app shows for a place it can't show |
| `coding/` | the app `p4.coding.app`, which Pi opens with (its starter pass) |
| `admin/` | the app `p4.admin.app` (Super Admin), built only on `/v1` and `/v1/web` |

An app draws where the address names it (`?app=`, or `?pick=` for one picked from the switcher), where a place on the
path opens with it, and at home:

```tsx
// coding/web.tsx: Pi opens with it (its starter pass sets Pi's Opens with once), so it draws Pi and below
appView(self, { app: CodingApp, title: messages.message("app"), Icon: CodeIcon, View: CodingAppView,
  route: codingRoute });

// apps.ts: what the app gets
type AppProps<R = undefined> = {
  readonly choice: AppChoice;         // how the address names it: { kind: "app", app } or { kind: "pick", app }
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

An app nobody should pick registers with `listed: false`: the switcher, the app tiles and Opens with leave it out (Opens
with still shows it where it is the choice already), and it is never home's first app; it draws wherever the address
names it. Super Admin is one: the owner reaches it from the account menu's Admin and the Plugins chip, both at
`/?app=p4.admin.app` (`chrome/account-menu.tsx`, `useAdminPath`).

```tsx
// admin/web.tsx
appView(self, { app: AdminApp, title, Icon: AccountTreeIcon, View: SuperAdmin, route: adminRoute, listed: false });
```

An app id is made by `<plugin>Plugin.app(name)` (`p4.coding.app`); a
duplicate id is reported and stays with the first plugin by name (`things/apps.ts`; no registration checks whose
name an id is: make yours unique with your plugin name), and the address carries it as page.md "The address and
openTarget" says.

## Which app draws

First match (`pickApp`):
1. `?view=<id>`: no app; the target's view by the order.
2. `?app=<id>` or `?pick=<id>` naming a registered app; its `root` is the top of the run naming it (below) where the
   path picks the same app, else `null`.
3. The path's app: the deepest path row, present or inert, whose Opens with names a registered app (it holds below).
   It is rooted at the highest row of the run naming it (a view or an unregistered app passes, another app ends it).
4. No app: the target's view by the order, ending at Settings (a view Opens with is read there, for its workspace
   only).

```text
/w/<pi>/<project>/<deploy-fix>?app=p4.coding.app                        the coding app on Deploy fix
/w/<pi>/<project>/<deploy-fix>/-/~settings?app=p4.coding.app             the app's piece: Deploy fix's settings sheet
/w/<pi>/<project>/<deploy-fix>/-/~settings/p4.tools.tools?app=p4.coding.app   one section of it
/w/<pi>/<project>/<deploy-fix>?pick=acme.board.app                      Board, picked from the switcher there
/w/<pi>/<project>/<deploy-fix>?view=p4.transcript.session                the session's own view, no app
/w/<pi>/<project>/<deploy-fix>/settings                                  the base's Settings face: never an app
```

The page host writes its pick into the address in place (no history step). Inert rows count: Kim, a guest of Deploy
fix only, gets the coding app rooted at Pi (Pi's Opens with, carried on her inert row). While the next address loads,
the app drawn last stays mounted, so its frame survives every move inside it.

**Home** (`/`) is drawn by an app with no path and no focus: `?app=` or `?pick=`, else `DefaultApp` where registered,
else the first listed app in plugin order (`pickHomeApp`; Chord's plugin order, by `PluginPath`, the folder path). A
fresh Pi's default is the home plugin's app `p4.home.app`: its server calls `Things.offerDefaultApp({ app })` at start,
which sets the default only while none is set, so an owner's choice ("Use as home for everyone" in the switcher) is
never replaced. It draws every listed app as tiles (`AppTiles`, `/v1/web`: the switcher's entries). At home the switcher
leaves out the app home resolves to without a choice (`chrome/switcher.ts`, `entriesOf`); the tiles also leave out the
app drawing the page.

## Rules

- **The app decides what the focus shows:** its own screens for the kinds it knows, anything else the focus's own view
  by the order (`useViewOrder(target, { where: "tab" })`), hosted with `HostedView` and `route.inner`. Where the order
  ends at Settings (a kind with no view), the app renders `<Settings target />` in its main area (a test finds it
  by `[data-things-settings="thing"]`). The base's full-page Settings face is never inside an app.
- **The frame holds the persistent chrome** (a rail, a drawer, header data): the app's root component holds it with
  the ordinary hooks and passes it down by context; the component that draws it only renders.
- **The app owns its piece, never the address.** It declares a `RouteShape`, reads `route.value`, moves with
  `route.go` (a history step) or `route.replace`, and hands `route.inner` to what it hosts. `parse` is a trust
  boundary: what it can't read is `undefined`, and the host falls back to the start. Prefix segments with `~`
  (`~settings`) so they never collide with an id that starts a hosted view's piece.
- **Navigate by path** ([page.md "The address and openTarget"](page.md#the-address-and-opentarget)). Where a move
  from your app goes is one rule (`appOfMove`, below, "Where a move goes"): `openTarget` and the crumbs follow it; a
  link your app builds to another place names `appOfMove(choice, pathRows, apps)` (`choice`: your `AppProps.choice`),
  as the coding rail's do, and a link inside your app at the same place names `choice` itself, so a pick stays. Only
  the switcher and the tiles name an app whatever the path says.
- **Gears open the app's settings.** The coding app's workspace gear is `route.go(SETTINGS_LIST)` (`{ kind: "settings",
  section: undefined }`, the app's tagged piece: its settings sheet); the sheet's "All settings" and a hosted thing's
  gear open the Settings face with `openTarget(target, { kind: "settings" })`, leaving the app.
- **Where an app draws comes from Opens with:** `coding/starter.ts` sets Pi's Opens with to the coding app once per
  Pi, while it is `null`, and records that it decided, so an owner's later choice in Pi's Settings is never undone.
  Read then set, two steps: an owner changing it in the very instant of the plugin's first start is out of scope.
- **Desktop and phone.** From 48rem the rail is a sidebar; below, a left drawer that is a sheet
  ([page.md "Back and history"](page.md#back-and-history)), closed through the sheet when the viewport widens.
- **A session's area** (the coding app's): the transcript and the views opened there (the side entries of
  `SessionParts`, things) in the layout plugin's pane grid, stored per session with `useStoredGrid`, the focused view
  and its piece in the app's piece (`~side/<part>/…`, `~thing/<thing>/…`); on a phone one view under a strip of chips,
  Back from a view landing on Chat (target §20, "The session's area"). Another app keeps its own grids the same way:
  `useStoredGrid(key)` per what it shows, dropping a key whose target it meets denied.
- **No app inside a tab.** A Super Admin tab shows the target's own view. Where an app would draw the target's full
  page (`pickApp` with no face over its path rows), the tab header offers **Open in {app}**, a push, so Back returns to
  the tab (`admin/admin-tabs.tsx`, `useAppOf`).

### Where a move goes

Two sentences:

- **An app you pick from the switcher stays until you pick another.** Example: Board picked at
  `/w/<pi>/<family>`; the crumb Pi stays in Board, though Pi opens with the coding app.
- **An app a place opens with hands over to the app the next place opens with.** Example: the coding app, which Pi
  opens with; a click on `blog`, which opens with Board, goes to Board (and from Board, the crumb Pi goes back to the
  coding app).

Your pick is in the address, so Back, reload and a copied link keep it.

In code: the switcher and the tiles name a pick with `?pick=<app>` (`AppProps.choice` `{ kind: "pick", app }`), and
`appOfMove(choice, path, apps)` returns it as is, so every move keeps it; picking Home ends it, and so does picking
the app the place itself opens with (that entry names it with `?app=`); a crumb never does. An app named by `?app=`
goes to the app the target's path picks through Opens with, else stays. A target that moves under the page keeps its
`?app=` or `?pick=` (nobody moved the page).

### The switcher

Home, then "Apps": every listed app in plugin order, named by its title (`switcher.ts`); at home not the app home
resolves to. A pick keeps the current path with `?pick=` (at home, `/?pick=<app>`), whatever Opens with says there: the
explicit choice of an app, which every move keeps; the entry of the app the place itself opens with names it with
`?app=`, ending a pick, as Home does. At the bottom, for a reader present at Pi, "Pi settings" (`/w/<pi>/settings`) and
an owner's "Use as home for everyone". It reads only page-wide holds, so it costs a page no wave.

Its test hooks: [testing.md "UI tests"](testing.md#ui-tests); the group is `[data-switcher-group="group:apps"]`, an
entry `[data-switcher-app="<app>"]`.

### An app that can't show a place

Any app may draw any place (the switcher's pick, a place opening with it). Decide in your `View` what you handle and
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

An app's settings screen applies the generic Settings' rules (`WhatIsHere`'s Applies here, target §18) through the
things layer's one rule set, `overrideStateOf` and `onePerPlaceStateOf` (`/v1/web`), so the two never drift: the coding
app's settings sheet (`coding/settings-model.ts`) does.
1. **Read the effective value:** one whole management listing of the level (nearest last); per `override` kind
   (`ThingKindsView`), the last row the reader is let in on and not hidden there applies, labelled with `FromLabel`.
2. **Write only at the level.** A thing from above shows its Settings part read-only (`ThingPart`'s `readOnly`).
   Change here (Override here) is `<AddThing workspace={level} start={{ kind, overrides }} />`: the kind's make form
   starts from the one in effect it overrides (`MakeProps.overrides`; never a hidden one: Make one here starts from the
   kind's defaults). Use the one above again (here, not fixed, Move) confirms whose apply after, then
   `removeThing({ thing })` deletes the one confirmed.
3. **A kind in `makes` with none applying is still listed,** so Make one here stays offered; the hidden ones from above
   get Show (never Hide on a shown override thing).
4. **Things from above get Hide switches:** the listing's rows from above (bare rows too), `hideThing`.
5. **Each control needs its tick** (`withTicks`, `mayMake`): nothing is offered and then refused; without it a section
   is read only, never hidden.
6. **A place opens with an app** where its General's Opens with names one (`{ kind: "app", app }`): the app draws the
   place and everything below it ("Which app draws").

**Careful in a quiet place.** Where "Show things from above" is off (`showsThings: false`), the ones from above are
hidden, and "Make one here" starts from the kind's defaults, never from a hidden one above. For coding tools that is
every tool on, bash included, even where Pi's have bash off. To start from the one above, Show it first (Show on its
row under Applies here); it then applies, and Override here starts from it.

**The coding app's sheet is extended, not copied.** A plugin adds a section with `CodingSettings` (`/v1/web`): a
standard one over its kind or interface (the sheet draws the rules above and each thing by the kind's own Settings
part), or its own component for what isn't a thing:

```tsx
// acme-ports/web.tsx: a root-only section of its own; the phone list's line from Summary
self.contribute(CodingSettings, [{ id: portsPlugin.id("ports"), title: m("ports"), order: 70, levels: ["root"],
  type: "custom", Section: PortsSection, Summary: PortsSummary }]);
// acme-boards/web.tsx: a standard section over its kind, at every level
self.contribute(CodingSettings, [{ id: boardsPlugin.id("boards"), title: m("boards"), order: 60,
  levels: ["root", "place", "session"], type: "kind", kind: BoardKind }]);
```

### Built so the look can change

The coding app's rail and settings sheet keep every rule in a headless model and draw it with replaceable views, so a
redesign (Max's and Ramiz's) changes views and CSS only, never the rules, the data or a plugin's contribution:
- **Models:** `railModelOf(inputs)` and `settingsModelOf(inputs)` (`coding/rail-model.ts`, `coding/settings-model.ts`;
  their types in `/v1/web`, the functions the coding plugin's), pure functions of plain inputs (the frame's holds, the
  composed registries, the tick sets as booleans, callbacks); the gathering hooks
  (`coding/rail-data.tsx`, `coding/settings-data.tsx`) feed them. They answer everything a view needs: sections in
  order, rows with their looks, links (`hrefOf` the address, `linkOf` its `href` under the link base), menus
  (`menu(row)`, `openMenu` holding what it needs), `newIn`, `settingsOf`, sections with their state and summary, the
  sheet's entries, each row's offers (`OtherRow`, `AboveRow`).
- **Views:** `RailView`, `RailRowView`, `SettingsSheet`, `SettingsSectionView`, component tokens; a plugin replaces one
  with `self.contribute(Components, [componentOf(RailView, MyRail, { replaces: true })])` (a declared replacement wins
  over the built-in one, the first in plugin order among replacements; without `replaces` the coding plugin's own,
  first in plugin order, stays and a second is reported: `test/plugins/coding-rail-replaced`). A view renders the
  model it is given and calls its actions, a row's menu included (so a view over a fixture has its menus); it never
  calls `withTicks`, reads `makes` or a registry. Elanor and design tokens
  only, texts from `messages.ts`, a CSS module per view; desktop and phone are two layouts of one model by
  `useNarrowViewport()`.
- **Fixtures:** `railFixtures` and `settingsFixtures` (`coding/fixtures/`, the coding plugin's) are named states of the
  inputs (`empty`, `loading`, `denied`, `tree`, `manyRows`, `longNames`, `inert`, `things`, `managedRow`,
  `pluginSection`, `treeHidden`, `treeHiddenAlone`; `root`, `place`, `session`, `quiet`, `toolsHere`, `participant`,
  …). The models' tests read them; the fixture page (`coding/test/fixture-page.tsx`) draws one view over one state
  (`/?view=rail&fixture=things`, `/?view=settings&fixture=place`), putting the registered sections in place of the
  fixtures' stand-ins: `coding/test/fixture-world.ts` runs it as a page plugin beside a copy of the built-ins, so it
  reads the models and fixtures by path as the built-ins import each other (testing.md's copies). To
  check a redesign against every state at both widths, with no Pi running: `P4_BROWSER_TESTS=1 CHROMIUM_BIN=…
  node --conditions=source --test --test-name-pattern="draws every state" plugins/coding/test/rail-view.test.ts`
  (and `settings-sheet.test.ts`).

### The rail's extension points

- **A group of your own:** `CodingRailSections`, `{ id, title?, order, Section, Hold? }`; Active is 10, Places 50. Its
  `Section` gets `{ root, model }` and draws rows through `RailRowView` (so they open and have the menu); its `Hold`
  is rendered by the frame for the app's life, so what it holds stays held while a phone's drawer is closed (hold in
  `Hold`, read the same hold in `Section`).
- **How your kind's rows look:** `CodingRailRows`, `{ kind, Icon?, Line?, actions? }` (the first in plugin order wins
  a kind).
- **A menu item:** `CodingRailActions`, `{ id, title, order, appliesTo?, run }` on rows of any kind (50-89 sit between
  the base items), or a kind's own in its `CodingRailRows` entry.
- **The tree can go:** with "Hide places" the rail is the other sections alone; the coding plugin's Places is a section
  like yours.

## Latency and cost

- **Holds name their follow sets; token components once per list** ([page.md](page.md#holds-and-follow-sets)). A
  rail level once opened keeps following while the frame holds it, so it reopens at once.
- **Paged lists in chrome take the app's screen:** `useSelection(ActiveSessions, { workspace: root, screen:
  codingPlugin.id("app") })` is one list for the app's life; without `screen` it belongs to the history entry.
- **Page-wide holds belong in the first wave.** A page hold that walks levels adds a wave per level to every reload;
  the switcher reads only the `Apps` registry, Pi and `DefaultApp`.

## Footguns

**Chrome held where it is drawn.** A closed drawer unmounts; a reopening after its holds' linger ended fetches again
and waits.

```tsx
// wrong: the drawer's rail holds its own levels
function Rail({ root }: { readonly root: WorkspaceId }) {
  const held = useWorkspace(root, { follow: ["children"] });
  ...
// right: the frame holds them for the app's life; the rail reads its model, useRail()
<RailProvider choice={choice} focus={focus} key={root} path={path} root={root}>
  <AppFrame rail={<Rail />} start={start} startActions={actions}>{main}</AppFrame>
</RailProvider>
```

**A focus with no view left empty.** The behaviour to match: `coding/coding-app.tsx` (`HostedFocus`).

```tsx
// wrong: always hosts one view
return <HostedView target={focus} view="acme.team.board" piece={route.inner} onPiece={onPiece} />;
// right: follow the order; Settings where it ends there (a person or a group has no Settings face)
const pick = useViewOrder(focus, { where: "tab" });
if (pick.kind === "settings" && (focus.kind === "workspace" || focus.kind === "thing"))
  return <Settings target={focus} />;
if (pick.kind === "loading") return null;
if (pick.kind !== "view") return <Empty text={t("notAvailable")} />;   // denied, or nothing offered
return <HostedView target={focus} view={pick.shown.entry.view} piece={route.inner} onPiece={onPiece} />;
```

**A workspace gear that leaves the app.**

```ts
// wrong: the gear opens the full-page Settings face
host.openTarget({ kind: "workspace", workspace: level }, { kind: "settings" });
// right: the level's sheet in the app's piece ("All settings" leads to the face)
route.go({ kind: "settings", section: undefined });
```

**A segment that names nothing here.** `~settings` on a thing's address falls back in place:
`useEffect(() => { if (misplaced) route.replace(MAIN); }, [misplaced, route]);`

Addresses built from an id and frames not keyed by their target: [page.md "Footguns"](page.md#footguns).

## Reference code

- Registration: `admin/web.tsx:13-23`, `coding/web.tsx` (its own registries served by `compose` from
  `coding/registries.ts`, its own entries contributed like any plugin's).
- `AppProps` dispatch: `coding/coding-app.tsx` (`CodingAppView`: the rail's root from `root`, the path or Pi's hold, its
  links from `choice`; `Frame`: one provider keyed by root; `Main`: the focus, and the settings sheet over it;
  `HostedFocus`: the order's view hosted, its Settings face where the order ends there).
- Route shapes: `coding/app-route.ts` (a tagged piece with a section id checked at the boundary);
  `admin/admin-route.ts:21-96` (tagged piece, `parse` as trust boundary), tested in `admin/test/admin-route.test.ts`.
- The frame: `coding/app-frame.tsx`; `coding/rail-data.tsx` (`useRailModel`: holders publishing into the frame's maps,
  each publish copying the map: fine for a rail, not for a big tree; a menu's row held while it is open).
- Models and views: `coding/rail-model.ts` (rules as a pure function; rows kept by their held level, so memoized lines
  draw again only for their change), `coding/rail-row-view.tsx` (`RowLine`: the model's derived values as memo props),
  `coding/settings-model.ts`, `coding/fixtures/`.
- Lists: `coding/rail-sections.tsx` (Active: a paged Selection, `openTarget` where the path is unknown; Places: the
  levels).
- `coding/session-frame.tsx` (composer only with `send`; `SessionParts` picked by `session-parts.ts`); its area
  `coding/area-grid.ts` (the stored area and the placement rule), `coding/area-moves.ts` (the address and history),
  `coding/session-area.tsx` and `coding/session-strip.tsx` (desktop grid, phone strip); `things/add-thing.tsx` (`AddThing`'s `added`: a late make opens nothing).
- Settings screens: `things/what-is-here.tsx` (the generic Settings' parts over `overrideStateOf`),
  `coding/settings-model.ts` (the coding sheet over the same rules), `coding/settings-sheet.tsx` (a route piece: desktop
  replaces, phone pushes).
- Once per Pi: `coding/starter.ts` (Pi's Opens with set while `null`, a record), `coding/test/starter.test.ts`.
- Super Admin: `admin/admin-context.ts:40-104` (an external store: a tab focus re-renders only rows whose mark changed);
  `admin/admin-tree.tsx:67-112`, `:207-303`, `:483-516` (holds per open node); `admin/admin-actions.tsx` (actions only
  where `withTicks` gives the member); `admin/admin-grid.ts:94-146`; `admin/not-available.tsx`.

## Don't copy

- Internals imported by path: [page.md "Don't copy"](page.md#dont-copy). One more in the coding app:
  `coding/project.ts:29`.
- `admin/admin-tabs.tsx:374-388` rebuilds a narrowed target.
- `admin/admin-tree.tsx:597`: wraps each row to copy a field it has.
- Not models: `admin/admin-tabs.tsx:94-197` (a mutable ref the actions write through).

## Planned

- Apps inside tabs: [ERNDL-1508 Super Admin tabs showing a workspace's app inside the tab (apps in panes)](https://linear.app/earendil/issue/ERNDL-1508).
- Open to the side, Go to, Copy link: [ERNDL-1433 Move to, drag and drop, Go to, Copy link](https://linear.app/earendil/issue/ERNDL-1433).

## Where to read next

- [target-api](target-api.md), by need: §21 "Which app or view draws", "An app that can't show a place", "The
  address", "Home", "Super Admin",
  and only the switcher paragraph of "The chrome"; §20 "The settings sheet". "(planned)" marks unbuilt parts.
- [recipes.md](recipes.md): "I want an app", "I want my app's sidebar to stay loaded", the coding app's extension
  points ("I want a section in the coding app's settings", "I want my own group in the coding rail", …), "I want a
  settings screen per level in my app", "I want an app for home".
- Source: `things/page-view.ts`, `view-host.ts`, `use-view-order.ts`; tests `things/test/app-order.test.ts`,
  `coding/test/`, `chrome/test/workspace-switcher.test.ts`.
