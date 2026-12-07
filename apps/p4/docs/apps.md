# Apps

## What runs where

Apps are page data: the server never reads which workspace kind roots which app.

| File (`apps/p4/plugins/`) | What it holds |
| --- | --- |
| `things/apps.ts` | `appView`, `AppProps`, the `Apps` registry |
| `things/app-order.ts` | `pickApp`, `pickHomeApp`, `keepsApp`: which app draws, pure functions |
| `things/default-app.ts` | `DefaultApp`: the install's home app, set by an owner |
| `things/page-view.ts` | the page host: resolves the address, writes what draws into it |
| `chrome/switcher.ts`, `chrome/app-reach.tsx` | the app switcher, and the page hold finding the roots it lists |
| `coding/` | the anchored app `p4.coding.app` |
| `admin/` | the global app `p4.admin.app` (Super Admin), built only on `/v1` and `/v1/web` |

With `root` an app is **anchored** to a workspace kind; without, it is **global**:

```tsx
// coding/web.tsx
appView(self, { app: CodingApp, title: messages.message("app"), Icon: CodeIcon, View: CodingAppView,
  root: Coding, route: codingRoute });

// apps.ts: what the app gets
type AppProps<R = undefined> = {
  readonly root: WorkspaceId | null;  // nearest workspace of its root kind on the path; null: global, or none there
  readonly path: readonly PathRow[];  // Pi down to the address's workspace: { workspace, kind, name, present }
  readonly focus: Target | null;      // what the address names; null at home and at the app's start (its root)
  readonly route: ViewRoute<R>;       // its own piece of the address, after "-"
};
```

The root kind is an ordinary workspace kind: `<plugin>Plugin.workspace`, served with `workspaceServer` even without
hooks (else it can't be made). An app id is made by `<plugin>Plugin.app(name)` (`p4.coding.app`); a
duplicate id is reported and stays with the first plugin by name (`things/apps.ts`; no registration checks whose
name an id is: make yours unique with your plugin name), and the address carries it as page.md "The address and
openTarget" says.

## Which app draws

First match (`pickApp`):
1. `?app=<id>` naming a registered app; its `root` is the nearest path row of its root kind or naming it in Opens with,
   else `null`.
2. `?view=<id>`: no app; the target's view by the order.
3. The path's nearest app: the deepest path row, present or inert, whose Opens with names a registered app (it holds
   below; on one row it wins over the kind's anchoring) or whose kind roots an app. An app picked by an Opens with is
   rooted at the highest row of the run naming it (a view Opens with passes, another app ends the run).
4. No app: the target's view by the order, ending at Settings (a view Opens with is read there, for its workspace
   only).

```text
/w/<pi>/<coding>/<project>/<deploy-fix>?app=p4.coding.app             the coding app on Deploy fix
/w/<pi>/<coding>/<project>/<deploy-fix>/-/~settings?app=p4.coding.app  the app's piece: Deploy fix's settings screen
/w/<pi>/<coding>/<project>/<deploy-fix>?view=p4.transcript.session     the session's own view, no app
/w/<pi>/<coding>/<project>/<deploy-fix>/settings                                       the base's Settings face: never an app
```

The page host writes its pick into the address in place (no history step). Inert rows count: Kim, a guest of Deploy
fix only, gets the coding app rooted at Coding. While the next address loads, the app drawn last stays mounted, so its
frame survives every move inside it.

**Home** (`/`) is drawn by an app with no path and no focus: `?app=`, else `DefaultApp` where registered, else the first
global app in plugin order (`pickHomeApp`; Chord's plugin order, by `PluginPath`, the folder path). A fresh Pi's default
is the home plugin's global app `p4.home.app`: its server calls `Things.offerDefaultApp({ app })` at start, which sets
the default only while none is set, so an owner's choice ("Use as home for everyone" in the switcher) is never replaced.
It draws every app the reader reaches as tiles (`AppTiles`, `/v1/web`: the switcher's entries). At home the switcher
leaves out the app home resolves to without `?app=` (`chrome/switcher.ts:106-136`); the tiles also leave out the app
drawing the page.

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
- **Navigate by path, keep the app** ([page.md "The address and openTarget"](page.md#the-address-and-opentarget)).
  A link names the app: `targetPath(ids, target, { kind: "app", app })`. `openTarget` keeps `?app=` while `keepsApp`
  holds (the path still has the root kind; a global app always).
- **Gears open the app's settings screen.** A workspace's gear is `route.go(SETTINGS)` (`SETTINGS`: `{ kind: "settings" }`, the app's tagged piece); the screen's "All settings"
  and a hosted thing's gear open the Settings face with `openTarget(target, { kind: "settings" })`, leaving the app.
- **Workspaces an app needs come from a starter pass:** `coding/starter.ts` makes a Pi's Coding once and records it,
  so a removed Coding never returns.
- **Desktop and phone.** From 48rem the rail is a sidebar; below, a left drawer that is a sheet
  ([page.md "Back and history"](page.md#back-and-history)), closed through the sheet when the viewport widens.
- **A session's side pane** (the coding app's): the side entries of `SessionParts`, their open tab and piece in the
  app's piece (`~side/<part>/…`); on a phone a sheet whose own entry alone names `~side`, every move inside it a
  replace (target §20, "The session frame").
- **No app inside a tab.** A Super Admin tab shows the target's own view. Where an app would draw the target's full
  page (`pickApp` with no face over its path rows), the tab header offers **Open in {app}**, a push, so Back returns to
  the tab (`admin/admin-tabs.tsx`, `useAppOf`).

### The switcher

Home, then the apps (`switcher.ts`). An anchored app reaching two or more workspaces of its root kind gets a group
under its title, an entry per workspace; one reaching exactly one is an entry under "Apps", named by the app. Order:
groups with a root on the current path, Apps (one-place apps on the path, global apps, other one-place apps), other
groups. Entries link to their real destination; for a root the reader holds inert, the reader's own place below it.
At the bottom, for a reader present at Pi, "Pi settings" (`/w/<pi>/settings`) and an owner's "Use as home for
everyone".

Its test hooks: [testing.md "UI tests"](testing.md#ui-tests); groups are `[data-switcher-group="group:apps"]` or
`"group:<app>"`.

### An anchored app with no root

Named where no workspace of its root kind is on the path (`/?app=acme.reading.app`), the app gets `root: null`. To
list the roots the reader reaches, walk as the switcher does (`chrome/app-reach.tsx:35-110`):
1. Pi's `children` (`useWorkspace(undefined, { follow: ["children"] })`); an inert row is a level on the way, walked
   the same way; a row the reader is present in is a place.
2. Per place, both halves of `PlaceReach`: the rows of its own path of the root kind (`useLocate({ workspace: place
   })`: the place itself and its ancestors, which `useDescendants` never lists), and
   `useDescendants(place, { kinds: [Root] })` below it (it admits only readers present there).

### Settings screens

An app's settings screen applies the generic Settings' rules (`WhatIsHere`'s Applies here, target §18) through the
things layer's one rule set, `overrideStateOf` (`/v1/web`), so the two never drift (the coding app's settings sheet
does with ERNDL-1503 step 4b, planned; until then `coding/applies-here.tsx` keeps its own rule and "Use inherited"):
1. **Read the effective value:** one whole list of the level's things (nearest last); per `override` kind
   (`ThingKindsView`), the last row not hidden applies, labelled with `FromLabel`.
2. **Write only at the level.** A thing from above shows its Settings part read-only (`ThingPart`'s `readOnly`).
   Override here is `<AddThing workspace={level} start={{ kind, overrides }} />`: the kind's make form starts from
   the one in effect it overrides (`MakeProps.overrides`; never a hidden one: Make one here starts from the kind's
   defaults). Use the one above again (here, not fixed, Move) confirms whose apply after, then `removeThing({ thing })`
   deletes the one confirmed.
3. **A kind in `makes` with none applying is still listed,** so Make one here stays offered; the hidden ones from above
   get Show (never Hide on a shown override thing).
4. **Things from above get Hide switches:** `useManagedThings(level, { from: "above" })` (bare rows too), `hideThing`.
5. **Each control needs its tick** (`withTicks`, `mayMake`): nothing is offered and then refused.
6. **A place opens with an app** where its General's Opens with names one (`{ kind: "app", app }`): the app draws the
   place and everything below it ("Which app draws").

**Careful in a quiet place.** Where "Show things from above" is off (`showsThings: false`), the ones from above are
hidden, and "Make one here" starts from the kind's defaults, never from a hidden one above. For coding tools that is
every tool on, bash included, even where Pi's have bash off. To start from the one above, Show it first (Show on its
row under Applies here); it then applies, and Override here starts from it.

## Latency and cost

- **Holds name their follow sets; token components once per list** ([page.md](page.md#holds-and-follow-sets)). A
  rail level once opened keeps following while the frame holds it, so it reopens at once.
- **Paged lists in chrome take the app's screen:** `useSelection(ActiveSessions, { workspace: root, screen:
  codingPlugin.id("app") })` is one list for the app's life; without `screen` it belongs to the history entry.
- **An anchored app costs every page.** The chrome's `AppReach` page hold walks the reader's places for the switcher,
  adding a request wave to a reload
  ([ERNDL-1510 The switcher's app reach adds a request wave to every reload once an anchored app is installed](https://linear.app/earendil/issue/ERNDL-1510)).
  Page-wide holds belong in the first wave.

## Footguns

**Chrome held where it is drawn.** A closed drawer unmounts; a reopening after its holds' linger ended fetches again
and waits.

```tsx
// wrong: the drawer's rail holds its own levels
function Rail({ root }: { readonly root: WorkspaceId }) {
  const held = useWorkspace(root, { follow: ["children"] });
  ...
// right: the frame holds them for the app's life; the rail reads useRailTree()
<RailTreeProvider focus={focus} key={root} path={path} rootPath={rootPath}>
  <AppFrame rail={<Rail />} start={start} startActions={actions}>{main}</AppFrame>
</RailTreeProvider>
```

**A focus with no view left empty.** The behaviour to match: `coding/coding-app.tsx:112-158` (not its nested
ternaries).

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
// right: the level's screen in the app's piece ("All settings" leads to the face)
route.go(SETTINGS); // { kind: "settings" }
```

**A segment that names nothing here.** `~settings` on a thing's address falls back in place:
`useEffect(() => { if (route.value.kind === "settings") route.replace(MAIN); }, [route]);`

Addresses built from an id and frames not keyed by their target: [page.md "Footguns"](page.md#footguns).

## Reference code

- Registration: `admin/web.tsx:12-21` (global), `coding/web.tsx:16-30` (anchored, its own registry served by `compose`).
- `AppProps` dispatch: `coding/coding-app.tsx:37-110` (`root === null` empty state, one provider keyed by root, the
  main area by focus and path row kind; the fallback for other targets follows at `:112-158`).
- Route shapes: `coding/app-route.ts:9-45`; `admin/admin-route.ts:21-96` (tagged piece, `parse` as trust boundary),
  tested in `admin/test/admin-route.test.ts`.
- The frame: `coding/app-frame.tsx:18-93` (the main area at one place in the tree across both forms);
  `coding/rail-tree.tsx:48-139` (each `publish` copies the map and re-renders the rail: fine for a rail, not for a big
  tree).
- Lists: `coding/rail-level.tsx:26-85`, `coding/rail-active.tsx:24-85`
  (paged Selection, `openTarget` where the path is unknown).
- `coding/session-frame.tsx` (composer only with `send`; `SessionParts` picked by `session-parts.ts`); its side pane's
  moves `coding/side-moves.ts` (a piece of the address on a desktop, the sheet's own entry on a phone, crossing
  widths); `things/add-thing.tsx` (`AddThing`'s `added`: a late make opens nothing).
- Settings screens: `things/what-is-here.tsx` (the generic Settings' parts over `overrideStateOf`),
  `coding/settings-screen.tsx:51-132` (only `LevelName` reads `info`; its `applies-here.tsx` is the pre-4b rule),
  `coding/context-list.tsx:15-63`.
- Once-per-Pi workspace: `coding/starter.ts:33-84`, `coding/test/starter.test.ts`.
- Super Admin: `admin/admin-context.ts:40-104` (an external store: a tab focus re-renders only rows whose mark changed);
  `admin/admin-tree.tsx:67-112`, `:207-303`, `:483-516` (holds per open node); `admin/admin-actions.tsx:267-363`,
  `:355-426` (actions only where `withTicks` gives the member); `admin/admin-grid.ts:94-146`; `admin/not-available.tsx`.

## Don't copy

- Internals imported by path, the `useDialog` copy:
  [page.md "Don't copy"](page.md#dont-copy). One more in the coding app: `coding/project.ts:29`.
- `admin/admin-tabs.tsx:374-388` rebuilds a narrowed target.
- `admin/admin-tree.tsx:597`: wraps each row to copy a field it has.
- `coding/rail-row.tsx:25-31`: a bare `href={address}`, wrong under a framing host's link base; links take
  `useLinkHref()` once per list ([page.md "Back and history"](page.md#back-and-history), `chrome/workspace-switcher.tsx:130-146`).
- Not models: `admin/admin-tabs.tsx:94-197` (a mutable ref the actions write through); `coding/coding-app.tsx:138-155`
  (nested ternaries).

## Planned

- Apps inside tabs: [ERNDL-1508 Super Admin tabs showing a workspace's app inside the tab (apps in panes)](https://linear.app/earendil/issue/ERNDL-1508).
- Open to the side, Go to, Copy link: [ERNDL-1433 Move to, drag and drop, Go to, Copy link](https://linear.app/earendil/issue/ERNDL-1433).

## Where to read next

- [target-api](target-api.md), by need: §21 "Which app or view draws", "The address", "Home", "Super Admin",
  and only the switcher paragraph of "The chrome"; §20 "Flat settings screens". "(planned)" marks unbuilt parts.
- [recipes.md](recipes.md): "I want an app", "I want my app's sidebar to stay loaded", "I want a settings screen per
  level in my app", "I want a global app (home)".
- Source: `things/page-view.ts`, `view-host.ts`, `use-view-order.ts`; tests `things/test/app-order.test.ts`,
  `coding/test/`, `chrome/test/workspace-switcher.test.ts`.
