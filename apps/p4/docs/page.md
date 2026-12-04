# The page

A plugin in the browser: its web facet, holds, lists, the look at both widths, Back, the address, browser tests.
Read [plugins.md](plugins.md) first. The design in full: [reference/target-api.md](reference/target-api.md) §5 (a
kind's page side), §18 (components and hooks), §21 (views, apps, the address, Back, the chrome).

## What runs where

| File | What |
| --- | --- |
| your `web.tsx` | `defineFacet((host, self) => …)`: `thingPage`, `workspacePage`, `workspaceView`, `appView`, `toolCard`, `pageHold`, `Components`, `Translations` |
| `src/web/page.tsx` (base) | starts the history owner, renders `PageRoot` (the chrome's `frame.tsx`: every `pageHold`, the bars, `PageView`) |
| `plugins/things/page-view.ts`, `view-host.ts` | the page host: which app or view draws the address; `openTarget` |
| `src/api/v1/{held,route,sheet,page-history,popup,viewport}.ts` (base) | holds, the address, sheets, history, menus, the phone form |

- Imports: [plugins.md](plugins.md) §1. A web facet also gets the host packages (React, React DOM,
  `@earendil-works/elanor-react`, Marked, Elanor's Base UI parts) and its icons from `/v1/web`. A context or token
  several plugins share comes through `/v1/web`; one imported by path is another copy that nothing provides.
- `/v1/web` and the things layer's page host are frozen ([process.md](process.md)); your own views apply live.
- Texts come from `messages.ts` (`useMessages(messages).t`).

A kind's view gets `ThingViewProps<K>` (`{ workspace, thing, ref, route }`); `thingPage` draws loading and denied:

```tsx
// plugins/notes/web.tsx:13-21
thingPage(self, NotesKind, {
	title: messages.message("kindTitle"),
	Icon: DescriptionIcon,
	views: [{ view: "notes.notes", title: messages.message("view"), area: "main", View: NotesView, follow: ["list"] }],
	Settings: NotesSettings,
});

// plugins/notes/notes-view.tsx:27-31 (comments shortened)
const read = withTicks(ref, "read"); // undefined without Read
const write = withTicks(ref, "write"); // undefined without Write: no add box
// Watching starts the list read on the server.
const list = useWatch(read?.list);
const action = useAction();
```

Call `action.run((ctx) => write.add({ text }, ctx))` from a handler, never during render; `action.error` is the
refusal's text.

`views` must be exactly the view ids the kind declares, in order. A kind with no view of its own still gives `title`
and `Icon` (`views: []`, `plugins/tools/web.tsx:11`), so Settings and the add dialog name it; `thingPage(self, Kind)` registers it without them
(`plugins/things/thing-page.ts:147-183`). Where the order ends at Settings: [apps.md](apps.md).

## Holds and follow sets

- **One reference per object per page**: `useHeld(Type, params, { follow })`, shared by every component; the things
  hooks hold through it. Chord's `useHold` only for a reference one component owns alone.
- **A hold names the followed members its holder reads.** A followed member (`listOf`, `whileFollowed`) runs only
  while followed, and a `useWatch` follows only after the first answer: a second round trip. Named in the hold, the
  first answer carries it: `useThing(Kind, ws, id, { follow: ["list"] })`, `useWorkspace(ws, { follow:
  ["children"] })`, or `follow: ["list"]` on a view's registration (the view holds nothing itself). `"all"` names
  every one; plain members always come. Nothing derives a follow set.
- A reference no component uses lingers 30 s, at most 32 at once (`src/api/v1/held.ts:27-30`), still following:
  Back within that time sends nothing.
- A refused hold is reported once, never thrown: `useHeldOutcome` answers `refused`, the list hooks `failed`.
- `useHeldAll(Type, params[])`: a changing list of objects, the same array while the references are the same.

## The first wave

A wave is the requests the page sends before reading an answer; each costs a round trip (30 to 100 ms on a
phone). `test/open-request-waves.test.ts` pins them: a notebook from its row 1, a workspace's link 2, Back within the
linger 0.

- Page-wide data (the person, Pi, the owner's plugins) is a `pageHold(self, Hold)`: a component that holds through
  `useHeld` and renders nothing, rendered by the frame from the page's start. It goes out in the first wave.
- A hold whose params come from another answer is a wave later: hold side by side what needs no answer.
- **A thing's address names its view to open in one wave.** With `?view=<id>` the page host holds that view's object,
  with its registered `follow`, beside `Locate`; a bare `/t/<thing>` waits for `Locate` to pick the view, then holds
  it: two waves. A row that knows its view opens it with `openTarget(target, { kind: "view", view })` (What is here
  does it through the internal `useOpenThing`, `plugins/things/use-view-order.ts:226-238`).
- An app's persistent chrome (rail, header data) is held at the app's frame for its whole life, passed down by
  context; a drawer holding its own lists fetches again on every open ([apps.md](apps.md)).
- A page hold that walks levels (the anchored apps' reach) adds a wave per level: keep chains out of page holds.

## Lists on the page

The rules (whole or paged, no caps, `more`): [plugins.md](plugins.md) §7. On the page:

- Whole lists (`useThings`, `usePeople`, `useManagedThings`, `useDescendants`, `usePicker`) are sorted and filtered
  on the page (`compareNames`, `matchesWords`).
- Paged lists (`useArchived`, `useSelection`, a kind's `listOf`) answer `{ rows, moreAfter }`; More calls `more`.
- The paged World hooks (`useArchived`, `useSelection`) keep one list per screen: `screen` defaults to the history
  entry's key, so Back finds its ends; one that outlives navigation in an app names the app's screen
  (`useSelection(…, { under, screen: "coding.app" })`). A kind's own `listOf` lives on its held reference.

## Memo and keys

- Rows are `memo` components keyed by the row's id. The server keeps an unchanged row's object, so a note added
  renders one row, if the props are stable: callbacks built once (`useMemo`), never inline in the `map`.
- **Key a component that shows one session, conversation or target by its id.** The page keeps a view mounted when
  another workspace shows in it, so its state (a shown tracker, a refusal, a draft) leaks into the next:
  `<SessionContents key={props.workspace} …/>` (`plugins/transcript/session-view.tsx`).
- No cross-tab machinery: out of scope.

## Components taken once per list

A token (`<SessionMark row={…} />`, `<Settings target={…} />`) reads the `Components` registry at each mount. In a
list, call `useComponent(Token)` once, before any early return, and pass the implementation to the memoized rows
(footgun below). The same for `useLinkHref()`: once per list, each entry's `href` built from it.

## The look: Elanor, tokens, Max's specs

- Controls are Elanor's (`Button`, `IconButton`, `TextArea`, `Field`, `SideNavigation`, `Modal`, `Drawer`,
  `EmptyState`, `Menu`), never hand-rolled.
- Styles: a CSS module beside the component, Elanor's tokens only (`var(--semantic-color-text-secondary)`,
  `var(--semantic-dimension-space-gap-small)`, `--semantic-font-family-ui`/`-prose`), never a fixed colour or size.
  Safe areas with a fallback: `var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))`.
- Design desktop and phone before building; Max's specs are the target:
  [Message](https://radius.earendil.com/artifact/01m8eyjht2e1d8anth59tfaf6c),
  [Chip](https://radius.earendil.com/artifact/01m8965m20evav64f0kaxyznek),
  [Answer](https://radius.earendil.com/artifact/01m8ppc9jteg6s6m0mr56e3f0k),
  [Markdown](https://radius.earendil.com/artifact/01m8rjnxd8eges63p8jq86xx4v),
  [ImageGrid](https://radius.earendil.com/artifact/01m8eyjrjre2fv43hv68emv65z),
  [ImageViewer](https://radius.earendil.com/artifact/01m8eyjz1teahsx76b5v2ag5qb),
  [Math](https://radius.earendil.com/artifact/01m8ppcgtmeqbrh76kkw9jr6y6),
  [Diagram](https://radius.earendil.com/artifact/01m8rjp4b7eqrrnm1sn17gk1na),
  [Text reveal](https://radius.earendil.com/artifact/01m8rftzv7f6y8d4qr0y7sg74s),
  [Ticker](https://radius.earendil.com/artifact/01m8rx7vrqfsrsr1tawmy7khx1),
  [Marker](https://radius.earendil.com/artifact/01m8s6qjdhfmcrpvreeg5vrz51), and for views and panes,
  [Super Admin, views and the pane grid](https://radius.earendil.com/artifact/01m8mankstfk3txxsta8x0175c).

## Phone and desktop

- **The viewport picks the form**: `useNarrowViewport()`, below 48rem, a media query known before the first render.
  Never measure a container for it: a narrow desktop pane shows the desktop form, and a look that follows the pane
  uses `@container` (each pane's body is a query container).
- Sheets draw in `SheetFrame` (modal from 48rem, drawer below). Phone touch targets: at least
  `var(--semantic-dimension-size-x-large)` (3rem, 48 px).
- The top view's controls go into `TopBarSlot` (the phone's View sheet, "This tab"); inside a hosted view it renders
  nothing.
- A sheet shown at one width only (a phone drawer) is closed with `sheet.close()` when the viewport crosses, so no
  invisible sheet keeps a history entry (`plugins/coding/app-frame.tsx`).
- Panes: `PaneLayout` (splits and tabs on a desktop, chips on a phone), a host's grid in `useStoredGrid`.

## Back and history

- **Only the history owner moves the history** (`page-history.ts`). Page code uses `navigate(path)` (a step),
  `redirect(path)` (in place), `route.go`/`route.replace` and `useSheet`: never the History or Navigation API's
  moves, never intercepting or cancelling a navigation.
- **Sheets**: `useSheet()` gives `open(id, { ended? })`, `close()`, `isOpen(id)` (ids per hook). Open sheets are one
  history entry at the same address; Back closes the stack first. Render from `isOpen`:

```tsx
// plugins/chrome/corner-button.tsx:37-61 (excerpt); PlacesSheet draws in SheetFrame with onClose={() => sheet.close()}
const sheet = useSheet();
// …
<IconButton aria-label={t("menu")} onClick={() => sheet.open("places")}>
// …
{sheet.isOpen("places") ? <PlacesSheet sheet={sheet} … /> : null}
```

- From a sheet, navigate while it is open: the page takes the sheet's entry. From `ended` it goes back, then pushes.
- A menu's root takes `usePopup()`, so it closes on Back and Forward.
- A link: `href={href(path)}` (`useLinkHref()`) and `onClick={(e) => followLink(e, path)}`: a plain click
  navigates, a modified or middle click is the browser's.
- Steps: opening or focusing a tab, switching view or app, the first sheet. Replaced: closing a tab or pane. Full
  table: target-api §21 "Back, reload, links".

## The address and openTarget

```text
/w/<pi>/<…>/<ws>[/t/<thing> | /p/<person> | /g/<group>][/settings][/-/<piece>][?app=<app> | ?view=<view>]
```

- **The path is every workspace id from Pi down**; any other path is "Not available". Never `/w/<id>` for anything below Pi (`/w/<pi>` is Pi's own path).
- Code holding only ids (a tool card, a notification) calls `useViewHost().openTarget(target, face?)`: it looks up
  the path, keeps an app where that app draws the target, and inside a host (a Super Admin tab) opens it there.
- Code holding the full path links to `targetPath(path, target, face?, piece?)` or `homePath(piece, app?)`: one push,
  no lookup; its `href` from `useLinkHref()` (see "Back and history").
- **A view never writes the address.** Its host hands it its piece (after `-`) as `route: ViewRoute<R>`, parsed by
  the `RouteShape<R>` it registers; `go` pushes, `replace` replaces. A view hosting others passes `route.inner` on.

## Browser tests

The rules, the driver and a full example are [testing.md](testing.md) "UI tests" (wait on the effect, visibility not
existence, exact history moves). What the page adds:

- Every UI case at `PHONE` and `DESKTOP`; select by `data-*` attributes.
- A sheet's moves, as `historyMoves` records them (`recordHistory` before `page.open`; baseline once the page
  shows): its open one `["pushState"]` at the same URL, its close button one `["traverseTo"]`, a pick that navigates
  from it `["pushState", "replaceState"]`. The browser's Back records nothing and lands on the index before the sheet;
  let traversals settle first ([testing.md](testing.md); `plugins/chrome/test/history-moves.test.ts:81-100`).
- The first wave, in built-in tests (`plugins/things/test/page-world.ts`, internal): `recordFrames` before the open,
  `gateFrames(page, "")`, click the row, `gatedFrames`; `heldFrames` must hold `Locate` and the thing's hold
  together. After `releaseFrames`, `sentFrames` has no `follow` frame for the thing's hold id: the follow set rode in
  the hold. A third-party test has no such helper yet.
- Switch between two sessions or targets in one document and check nothing of the first shows on the second. A
  missing `key` shows only on A → B → A (a session the page still holds); the case to copy: [testing.md](testing.md).

## Footguns

**A hold that doesn't name what it reads** pays an extra wave.

```tsx
const held = useThing(NotesKind, ws, id); // wrong: the watch follows after the first answer
const list = useWatch(held.kind === "ready" ? withTicks(held.ref, "read")?.list : undefined);
const held = useThing(NotesKind, ws, id, { follow: ["list"] }); // right: the first answer carries the rows
```

**A token per row** reads the registry once per row.

```tsx
rows.map((row) => <SessionMark key={row.id} row={row.presence} />); // wrong
const Mark = useComponent(SessionMark); // right: once, then <Mark row={…} /> in each row
```

**State that leaks across a switch.**

```tsx
export function SessionView(props: WorkspaceViewProps) { return <SessionContents {...props} />; } // wrong
export function SessionView(props: WorkspaceViewProps) { return <SessionContents key={props.workspace} {...props} />; } // right
```

**Writing before the hold is there**: [sessions.md](sessions.md) "Footguns" (the read mark).

**Moving the history yourself, or after the sheet closed.**

```tsx
history.pushState(null, "", path); // wrong
sheet.open("new", { ended: () => navigate(path) }); // wrong: goes back, then pushes
navigate(path); // right, from inside the open sheet
```

**An address from an id.**

```tsx
navigate(`/w/${session}`); // wrong: "Not available"
useViewHost().openTarget({ kind: "workspace", workspace: session }); // right
```

**A form chosen by measuring.**

```tsx
const wide = useResizeObserver(ref).width > 600; // wrong: guesses until measured
const narrow = useNarrowViewport(); // right; the look follows the pane with @container
```

**A menu that survives Back.**

```tsx
<Menu.Root> // wrong
<Menu.Root {...usePopup()}> // right
```

**A focus thief.**

```tsx
<IconButton onClick={copy} /> // wrong: the composer loses its focus
<IconButton onClick={copy} onPointerDown={keepFocus} onMouseDown={keepFocus} /> // right: preventDefault
```


## Reference code

Paths under `apps/p4/` at origin/main.

| What | Where |
| --- | --- |
| A kind's page entry and view: `follow`, `withTicks`, memoized rows | `plugins/notes/web.tsx:11-22`, `plugins/notes/notes-view.tsx:24-151` |
| A page hold: one hook, renders null, gated by params | `plugins/chrome/web.tsx:16-39`, `plugins/chrome/plugins-chip.tsx:25-31` |
| `useHeld`, `useHeldOutcome` (the API, not `HeldStore`); a follow set as a module constant | `src/api/v1/held.ts:46-96`, `plugins/chrome/me-page.tsx:30` |
| `useThing`, `useWorkspace` over `useThingHold`; a hook of your own copies this shape | `plugins/things/thing-page.ts:211-295` |
| Whole and paged list hooks | `plugins/things/lists-page.ts:83-117, 164-186` |
| A page hold fed by recursive components into a batched store | `plugins/chrome/app-reach.tsx:28-109`, `plugins/chrome/reach-store.ts:21-70` |
| A one-shot hold with `until` | `plugins/things/view-host.ts:258-277` |
| A sheet: `open`, render while `isOpen`, `SheetFrame` | `plugins/chrome/corner-button.tsx:35-64`, `plugins/things/sheet-frame.tsx:16-59` |
| `usePopup` on a menu | `plugins/chrome/account-menu.tsx:25-58`, `plugins/chrome/view-menu.tsx:78-100` |
| A link: one `useLinkHref()` per list, `followLink` | `plugins/chrome/page-sheets.tsx:246-263`, `plugins/chrome/workspace-switcher.tsx:99-115` |
| A view's piece: `useHostedRoute`; a host mapping pieces to history | `plugins/things/hosted-route.ts:12-65`, `plugins/things/page-view.tsx:98-139` |
| `defineComponent`, `componentOf`, `useComponent` | `src/api/v1/web.ts:322-380`, `plugins/chrome/contract.web.ts` |
| Ticks decide what is offered | `plugins/things/what-is-here.tsx:37-128` |
| An action's failure in the plugin's words | `plugins/chrome/sign-out.ts:11-18`, `plugins/chrome/account-menu.tsx:65-84` |
| The viewport's form; a persisted layout with quota handling | `plugins/layout/pane-layout.tsx:15-24`, `plugins/layout/tree.ts`, `plugins/layout/grid-store.ts` |
| An app's frame holding its chrome; a sheet closed on widening | `plugins/coding/app-frame.tsx:21-94`, `plugins/coding/rail-tree.tsx:47-135` |
| A list sorted once per change, the mark taken once per list | `plugins/coding/rail-level.tsx:26-73` |
| A mark written once the marks are held | `plugins/transcript/session-view.tsx:52-75` |
| Browser tests: real visibility (a hit test); a sheet's exact moves | `plugins/chrome/test/breadcrumb.test.ts:74-101`, `plugins/chrome/test/history-moves.test.ts:81-100` |

## Don't copy

| What | Where | Why |
| --- | --- | --- |
| `useLive(useHeld(C, p) as (Reference<C> & LiveRef) \| undefined)` | `plugins/chrome/me-page.tsx:36`, `plugins/chrome/switcher.ts:212`, `plugins/admin/plugins-tab.tsx:31` | A cast around an API gap. Use `useThing`/`useWorkspace`, or `useLive(useHeld(…))` as `plugins/coding/session-frame.tsx:35` does |
| Another plugin's internals imported by path | `plugins/coding/new-project.tsx:11` (`../things/dialog.ts`), `plugins/coding/mark-read.ts:10` | Facets reach other plugins only through `/v1*` |
| A second copy of `useDialog` in the repo | `plugins/admin/admin-actions.tsx:464-475` | A helper two built-ins need belongs in one exported place |
| A raw `href` on a Pi-route link | `plugins/chrome/plugins-chip.tsx:64`, `plugins/coding/rail-row.tsx:25-31` | Skips `useLinkHref()`: under a framing host, Copy Link goes to the bare path. Copy `plugins/chrome/workspace-switcher.tsx:99-115` |
| A placeholder contract to keep the hook order | `plugins/things/page-view.ts:145-153` | Split the component, or pass `undefined` params with the real contract |
| A hard-coded bar height | `plugins/admin/admin.module.css:8` | Compute from tokens, as `plugins/coding/coding.module.css:8-13` does |

## Where to read next

- [apps.md](apps.md) (apps, `~settings`, Open in app), [sessions.md](sessions.md) (transcript, composer, read
  marks), [things.md](things.md) (the page host from the inside), [testing.md](testing.md), [recipes.md](recipes.md).
- Planned (target-api): [ERNDL-1404 Kinds declare no view ids; the page's registration is the one
  list](https://linear.app/earendil/issue/ERNDL-1404) (§5), [ERNDL-1429 The session
  grid](https://linear.app/earendil/issue/ERNDL-1429) (§21), [ERNDL-1430 The composer's contributions
  (ComposerParts)](https://linear.app/earendil/issue/ERNDL-1430) (§18).
- Source: `src/api/v1/` (`held.ts`, `route.ts`, `sheet.ts`, `page-history.ts`), `plugins/things/view-host.ts`,
  `page-view.ts`, `plugins/chrome/`, `plugins/layout/`. Chord's holds and follow sets:
  `packages/chord/docs/shared-holds/design.md`, `packages/chord/src/react/`.
