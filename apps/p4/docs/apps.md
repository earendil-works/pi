# Apps

An app draws the whole main area under the chrome, its own way: the coding app (a rail beside a session), Super Admin
(a tree beside tabs). Read [plugins.md](plugins.md) and [page.md](page.md) first.

## What runs where

Apps are page data: the server never reads which workspace kind roots which app.

| File (`apps/p4/plugins/`) | What it holds |
| --- | --- |
| `things/apps.ts` | `appView`, `AppProps`, the `Apps` registry |
| `things/app-order.ts` | `pickApp`, `pickHomeApp`, `keepsApp`: which app draws, pure functions |
| `things/default-app.ts` | `DefaultApp`: the install's home app, set by an owner |
| `things/page-view.ts` | the page host: resolves the address, writes what draws into it |
| `chrome/switcher.ts`, `chrome/app-reach.tsx` | the app switcher, and the page hold finding the roots it lists |
| `coding/` | the anchored app `coding.app` |
| `admin/` | the global app `admin.app` (Super Admin), built only on `/v1` and `/v1/web` |

With `root` an app is **anchored** to a workspace kind; without, it is **global**:

```tsx
// coding/web.tsx
appView(self, { app: CODING_APP, title: messages.message("app"), Icon: CodeIcon, View: CodingApp,
  root: Coding, route: codingRoute });

// apps.ts: what the app gets
type AppProps<R = undefined> = {
  readonly root: string | null;       // nearest workspace of its root kind on the path; null: global, or none there
  readonly path: readonly PathRow[];  // Pi down to the address's workspace: { id, kind, name, present }
  readonly focus: Target | null;      // what the address names; null at home and at the app's start (its root)
  readonly route: ViewRoute<R>;       // its own piece of the address, after "-"
};
```

The root kind is an ordinary workspace kind: `defineWorkspace`, served with `workspaceServer` even without hooks (else
it can't be made). App ids use view id characters, the plugin's short name first; a duplicate id stays with the first
plugin by name.

## Which app draws

First match (`pickApp`):
1. `?app=<id>` naming a registered app; its `root` is the nearest path row of its root kind, else `null`.
2. `?view=<id>`: no app; the target's view by the order.
3. The path's nearest anchored app: the deepest path row, present or inert, whose kind roots an app.
4. No app: the target's view by the order, ending at Settings.

```text
/w/<pi>/<coding>/<project>/<deploy-fix>?app=coding.app               the coding app on Deploy fix
/w/<pi>/<coding>/<project>/<deploy-fix>/-/~settings?app=coding.app    the app's piece: Deploy fix's settings screen
/w/<pi>/<coding>/<project>/<deploy-fix>?view=transcript.session       the session's own view, no app
/w/<pi>/<coding>/<project>/<deploy-fix>/settings                      the base's Settings face: never an app
```

The page host writes its pick into the address in place (no history step), so every copied link names its screen.
Inert rows count: Kim, a guest of Deploy fix only, gets the coding app rooted at Coding, which she can't read. While
the next address loads, the app drawn last stays mounted, so its frame survives every move inside it.

**Home** (`/`) is drawn by an app with no path and no focus: `?app=`, else `DefaultApp` where registered, else the
first global app by plugin name (`pickHomeApp`). Super Admin is the one built-in global app, so it is home until an
owner picks another with "Use as home for everyone" in the switcher.

## Rules

- **The app decides what the focus shows:** its own screens for the kinds it knows, anything else the focus's own view
  by the order (`useViewOrder(target, { where: "tab" })`), hosted with `HostedView` and `route.inner`. Where the order
  ends at Settings (a kind with no view), the app renders `<Settings target />` in its main area. The base's
  full-page Settings face is never inside an app.
- **The frame holds the persistent chrome.** What stays on screen across the app's navigations (a rail, a drawer,
  header data) is held by the app's root component with the ordinary hooks and passed down by context; the component
  that draws it only renders.
- **The app owns its piece, never the address.** It declares a `RouteShape`, reads `route.value`, moves with
  `route.go` (a history step) or `route.replace`, and hands `route.inner` to what it hosts. `parse` is a trust
  boundary: what it can't read is `undefined`, and the host falls back to the start. Prefix segments with `~`
  (`~settings`) so they never collide with an id that starts a hosted view's piece.
- **Navigate by path, keep the app.** A row whose path you know is a link: `targetPath(ids, target, { kind: "app",
  app })` with `followLink`, one push, no lookup. Code holding only an id calls `useViewHost().openTarget(target)`,
  which looks the path up and keeps `?app=` while `keepsApp` holds (the path still has the root kind; a global app
  always).
- **Gears open the app's settings screen.** A workspace's gear is `route.go("settings")`; the screen's "All settings"
  and a hosted thing's gear open the Settings face with `openTarget(target, { kind: "settings" })`, leaving the app.
- **Workspaces an app needs come from a starter pass:** `coding/starter.ts` makes a Pi's Coding once (no record and
  `Things.hasWorkspaceOfKind` false), then writes the record in every case, so a removed Coding never returns.
- **Desktop and phone.** From 48rem the rail is a sidebar; below, a left drawer opened through `useSheet`, so Back
  closes it first and a pick inside it takes its entry. Widening closes the drawer through the sheet.
- **No app inside a tab.** A Super Admin tab shows the target's own view. Where an app would draw the target's full
  page (`pickApp` with no face over its path rows), the tab header offers **Open in {app}**, a push, so Back returns to
  the tab (`admin/admin-tabs.tsx`, `useAppOf`).

### The switcher

It lists Home; Pi for a reader present there; each anchored app's roots under the app's title, named by workspace; the
global apps under "Apps". Groups with a root on the current path come first, then the global apps, then the rest. Each
entry links to its real destination: the current path with `?app=` (a global app, the nearest root), an outer root's
address, or for a root the reader holds inert, the reader's own place below it (Kim's "Coding" opens her session).

### Settings screens

One per level, in the app's piece, generic: `coding/settings-screen.tsx` imports no kind.
1. **Read the effective value:** one whole `useThings(level)` (nearest last); per kind whose `stacking` is `nearest`
   (`ThingKindsView`), the last row not hidden applies, labelled with `FromLabel`.
2. **Write only at the level.** A thing from above shows its Settings part read-only (`ThingPart`'s `readOnly`).
   "Override here" is `<AddThing workspace={level} of={{ of: "thing", name: kind }} />`, the kind's make step; "Use
   inherited" (here, not fixed) is `unlinkThing({ thing })`.
3. **A kind in `makes` with none applying is still listed,** so "Override here" stays offered.
4. **Things from above get Hide switches:** `useManagedThings(level, { from: "above" })` (bare rows too), `hideThing`.
5. **Each control needs its tick** (`withTicks`, `mayMake`): nothing is offered and then refused.

## Latency and cost

- **Name the follow set.** An open level is `useWorkspace(level, { follow: ["children"] })`: the first answer carries
  the rows. A level once opened keeps following while the frame holds it, so it reopens at once.
- **Paged lists in chrome take the app's screen:** `useSelection(ActiveSessions, { under: root, screen: "coding.app"
  })` is one list for the app's life; without `screen` it belongs to the history entry.
- **Sort on change only** (`useMemo` over the row array); rows memoized by their row object, so a session's report
  re-renders its row and level only. Take a token component once per list: `useComponent(SessionMark)`.
- **An anchored app costs every page.** The chrome's `AppReach` page hold walks the reader's places for the switcher (a
  `Workspace` hold per inert level, `Locate` and `DescendantsList` per place), adding a request wave to a reload
  ([ERNDL-1510 The switcher's app reach adds a request wave to every reload once an anchored app is installed](https://linear.app/earendil/issue/ERNDL-1510)).
  Page-wide holds belong in the first wave.

## Footguns

**Chrome held where it is drawn.** A closed drawer unmounts; each reopening holds again and waits.

```tsx
// wrong: the drawer's rail holds its own levels
function Rail({ root }: { readonly root: string }) {
  const held = useWorkspace(root, { follow: ["children"] });
  ...
// right: the frame holds them for the app's life; the rail reads useRailTree()
<RailTreeProvider focus={focus} key={root} path={path} rootPath={rootPath}>
  <AppFrame rail={<Rail />} start={start} startActions={actions}>{main}</AppFrame>
</RailTreeProvider>
```

**A focus with no view left empty.**

```tsx
// wrong: always hosts one view
return <HostedView target={focus} view="team.board" piece={route.inner} onPiece={onPiece} />;
// right: follow the order; Settings where it ends there (a person or a group has no Settings face)
const pick = useViewOrder(focus, { where: "tab" });
if (pick.kind === "settings" && (focus.kind === "workspace" || focus.kind === "thing"))
  return <Settings target={focus} />;
if (pick.kind !== "view") return null;
return <HostedView target={focus} view={pick.shown.entry.view} piece={route.inner} onPiece={onPiece} />;
```

**An address built from an id.** `/w/<id>` alone is not the target's real path: "Not available", never rewritten.

```ts
// wrong
navigate(`/w/${session}?app=coding.app`);
// right: the path you know, or the host looks it up
followLink(event, targetPath([...levelIds, session], { kind: "workspace", workspace: session }, APP));
useViewHost().openTarget({ kind: "workspace", workspace: session });
```

**A workspace gear that leaves the app.**

```ts
// wrong: the gear opens the full-page Settings face
host.openTarget({ kind: "workspace", workspace: level }, { kind: "settings" });
// right: the level's screen in the app's piece ("All settings" leads to the face)
route.go("settings");
```

**A segment that names nothing here.** `~settings` on a thing's address falls back in place:
`useEffect(() => { if (route.value === "settings") route.replace("main"); }, [route]);`

**A session frame not keyed by the session.** Its state (shown trackers, refusals) leaks across a switch:
`<SessionFrame key={focus.workspace} session={focus.workspace} />`.

## Reference code

Paths under `apps/p4/plugins/`, lines at origin/main.
- Registration: `admin/web.tsx:11-20` (global), `coding/web.tsx:16-30` (anchored, its own registry served by `compose`).
- `AppProps` dispatch: `coding/coding-app.tsx:36-80` (`root === null` empty state, one provider keyed by root, the
  main area by focus and path row kind).
- Route shapes: `coding/app-route.ts:8-20`; `admin/admin-route.ts:20-103` (tagged piece, `parse` as trust boundary),
  tested in `admin/test/admin-route.test.ts`.
- The frame: `coding/app-frame.tsx:21-94`; `coding/rail-tree.tsx:47-135` (each `publish` copies the map and
  re-renders the rail: fine for a rail, not for a big tree).
- Lists: `coding/rail-level.tsx:26-73`, `coding/rail-row.tsx:14-72` (full-path links), `coding/rail-active.tsx:24-77`
  (paged Selection, `openTarget` where the path is unknown).
- `coding/session-frame.tsx:28-52` (composer only with `send`); `coding/sheet-make.ts:22-44` (a late make moves
  nothing).
- Settings screens: `coding/settings-screen.tsx:50-131` (only `LevelName` reads `info`), `coding/applies-here.tsx:34-132`,
  `coding/context-list.tsx:15-63`.
- Once-per-Pi workspace: `coding/starter.ts:34-85`, `coding/test/starter.test.ts`.
- Super Admin: `admin/admin-context.ts:33-97` (an external store: a tab focus re-renders only rows whose mark
  changed); `admin/admin-tree.tsx:60-79`, `:175-248`, `:413-446` (holds per open node); `admin/admin-actions.tsx:243-335`,
  `:355-426` (actions only where `withTicks` gives the member); `admin/admin-grid.ts:73-125`; `admin/not-available.tsx`.

## Don't copy

- Other plugins' internals imported by path (`coding/project.ts:25`, `project-screen.tsx:10`, `project-make.tsx:11`,
  `new-session.tsx:18-19`, `new-project.tsx:11`, `mark-read.ts:10`): reach other plugins only through `/v1*`.
- `admin/admin-actions.tsx:464-475`: `useDialog` copied from `things/dialog.ts`.
- `useHeld(..., { follow })` cast to `Reference & LiveRef` (`admin/plugins-tab.tsx:31`, `chrome/switcher.ts:212`): a
  typing gap; `coding/session-frame.tsx:35` needs no cast.
- `admin/admin-tabs.tsx:233-235` re-parses keys `parseGrid` checked; `:372-386` rebuilds a narrowed target.
- `admin/admin-tree.tsx:518`: wraps each row to copy a field it has.
- `admin/admin.module.css:8`: bar height hard-coded; `coding/coding.module.css:8-13` uses tokens.
- Not models: `admin/admin-tabs.tsx:92-201` (a mutable ref the actions write through); `coding/coding-app.tsx:108-125`
  (nested ternaries).

## Planned

- Apps inside tabs: [ERNDL-1508 Super Admin tabs showing a workspace's app inside the tab (apps in panes)](https://linear.app/earendil/issue/ERNDL-1508).
- Open to the side, Go to, Copy link: [ERNDL-1433 Move to, drag and drop, Go to, Copy link](https://linear.app/earendil/issue/ERNDL-1433).
- The design: [reference/target-api.md §20](reference/target-api.md#20-writing-an-app-the-coding-app),
  [§21](reference/target-api.md#21-views-apps-routes-and-super-admin), by their "(planned)" marks.

## Where to read next

- target-api §21 "Which app or view draws", "The address", "Home", "Super Admin", "The chrome"; §20 "Flat settings
  screens", "Sessions in lists".
- [recipes.md](recipes.md): "I want an app", "I want my app's sidebar to stay loaded", "I want a settings screen per
  level in my app", "I want a global app (home)", "I want a sheet that Back closes".
- Source: `things/page-view.ts`, `view-host.ts`, `use-view-order.ts`; tests `things/test/app-order.test.ts`,
  `coding/test/`, `chrome/test/workspace-switcher.test.ts`.
