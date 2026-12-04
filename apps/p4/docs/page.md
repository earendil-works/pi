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

- Imports: `/v1`, `/v1/web` and the host packages (React, React DOM, `@earendil-works/elanor-react`, Marked,
  Elanor's Base UI parts), never in your `package.json`; icons from `/v1/web`. Never another plugin by path.
- **The page's base is frozen**: `/v1/web` (tokens, contexts, registries, `useHeld`, the address, sheets, history)
  and the things layer's page host and hooks. Build on them; a change to them is a question for Mario first
  ([process.md](process.md)). Your plugin's own components, views and apps apply live.
- A context or token several plugins share comes through `/v1/web`; one imported by path is another copy that
  nothing provides.
- Texts come from `messages.ts` (`useMessages(messages).t`), never English in a view.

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

## Holds and follow sets

- **One reference per object per page**: `useHeld(Type, params, { follow })`, shared by every component; the things
  hooks hold through it. Chord's `useHold` only for a reference one component owns alone.
- **A hold names the followed members its holder reads.** A followed member (`listOf`, `whileFollowed`) runs only
  while followed, and a `useWatch` follows only after the first answer: a second round trip. Named in the hold, the
  first answer carries it: `useThing(Kind, ws, id, { follow: ["list"] })`, `useWorkspace(ws, { follow:
  ["children"] })`, or `follow: ["list"]` on a view's registration (the view holds nothing itself). `"all"` names
  every one; plain members always come. Nothing derives a follow set.
- A reference no component uses lingers 30 s (at most 32), still following: Back within that time sends nothing.
- A refused hold is reported once, never thrown: `useHeldOutcome` answers `refused`, the list hooks `failed`.
- `useHeldAll(Type, params[])`: a changing list of objects, the same array while the references are the same.

## The first wave

A wave is the requests the page sends before reading an answer; each costs a round trip (30 to 100 ms on a
phone). `test/open-request-waves.test.ts` pins them: a notebook from its row 1, a workspace's link 2, Back within the
linger 0.

- Page-wide data (the person, Pi, the owner's plugins) is a `pageHold(self, Hold)`: a component that holds through
  `useHeld` and renders nothing, rendered by the frame from the page's start. It goes out in the first wave.
- A hold whose params come from another answer is a wave later: hold side by side what needs no answer. The page host
  holds `Locate` beside the address's own object (`Workspace`, or the `?view=` view's object with its `follow`).
- An app's persistent chrome (rail, header data) is held at the app's frame for its whole life, passed down by
  context; a drawer holding its own lists fetches again on every open ([apps.md](apps.md)).
- A page hold that walks levels (the anchored apps' reach) adds a wave per level: keep chains out of page holds.

## Lists on the page

- **Whole lists** (`useThings`, `usePeople`, `useManagedThings`, `useDescendants`, `usePicker`; stated sizes) come
  whole: no More, no count. Sort and filter on the page (`compareNames`, `matchesWords`).
- **Paged lists** (`useArchived`, `useSelection`, a kind's `listOf`) answer `{ rows, moreAfter }`; More calls `more`
  on the same object, so only new rows travel. Never chain pages, grow "the first n", or cap.
- A paged list is per screen: `screen` defaults to the history entry's key, so Back finds its ends. One that
  outlives navigation in an app names the app's screen (`useSelection(…, { under, screen: "coding.app" })`).

## Memo and keys

- Rows are `memo` components keyed by the row's id. The server keeps an unchanged row's object, so a note added
  renders one row, if the props are stable: callbacks built once (`useMemo`), never inline in the `map`.
- **Key a component that shows one session, conversation or target by its id.** The page keeps a view mounted when
  another workspace shows in it, so its state (a shown tracker, a refusal, a draft) leaks into the next:
  `<SessionContents key={props.workspace} …/>` (`transcript/session-view.tsx`).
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
- Sheets draw in `SheetFrame` (modal from 48rem, drawer below). Phone touch targets: 48 px.
- The top view's controls go into `TopBarSlot` (the phone's View sheet, "This tab"); inside a hosted view it renders
  nothing.
- A sheet shown at one width only (a phone drawer) is closed with `sheet.close()` when the viewport crosses, so no
  invisible sheet keeps a history entry (`coding/app-frame.tsx`).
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

- **The path is every workspace id from Pi down**; any other path is "Not available". Never `/w/<id>`.
- Code holding only ids (a tool card, a notification) calls `useViewHost().openTarget(target, face?)`: it looks up
  the path, keeps an app where that app draws the target, and inside a host (a Super Admin tab) opens it there.
- Code holding the full path links to `targetPath(path, target, face?, piece?)` or `homePath(piece, app?)`: one push,
  no lookup (the coding rail's rows).
- **A view never writes the address.** Its host hands it its piece (after `-`) as `route: ViewRoute<R>`, parsed by
  the `RouteShape<R>` it registers; `go` pushes, `replace` replaces. A view hosting others passes `route.inner` on.

## Browser tests

They run with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`; each case starts its own server and browser:

```ts
// plugins/chrome/test/top-bar-slot.test.ts:21-36 (chromePage wraps openPage and closes it)
it("renders into the open View sheet on a phone, and goes with it", async () => {
	await chromePage(
		"anna",
		async (page, { pi, A }) => {
			await page.open(`/w/${pi}/${A}?view=test-app.tabs`);
			await page.browser.wait(`document.querySelector("[data-tabs]") !== null`);
			assert.equal(await page.browser.evaluate(`${SLOT} === null`), true);
			await page.browser.click("[data-view-button]");
			await page.browser.wait(`${SLOT}?.closest("[data-view-sheet-tab]") !== null`);
			await page.browser.back();
			await page.browser.wait(`${SLOT} === null`);
		},
		{ viewport: PHONE },
	);
});
```

Your own start with `openPage({ plugins, as, viewport }, context)` (`/v1/testing`).

- **Wait on the effect** (`browser.wait`, `until`): no sleep, deadline or frame count. `back()` returns before the
  page moved: wait on the address or the element after it.
- **Assert visibility**: an element exists on a blank page too. `browser.click` and `browser.settled` check it is
  visible and on top; for an assertion, `checkVisibility()` or a hit test (`chrome/test/breadcrumb.test.ts:74-101`).
  Never `element.click()` from `evaluate`.
- **Pin exact history steps**: `browser.history()` (`index`, `urls`): a first sheet is one step, its close none
  (`chrome/test/history-moves.test.ts`).
- Both `PHONE` and `DESKTOP`; select by `data-*` attributes; switch between two sessions and check nothing leaks.
- Running them and the mutation check: [testing.md](testing.md).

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

**Writing before the hold is there.**

```tsx
markRead(marks!, session, at, ctx); // wrong: throws before MyMarks is held
if (marks === undefined) { waiting.current = at; return; } // right: written once marks arrive
```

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
| A kind's page entry and view: `follow`, `withTicks`, memoized rows | `plugins/notes/web.tsx:11-22`, `notes/notes-view.tsx:24-136` |
| A page hold: one hook, renders null, gated by params | `plugins/chrome/web.tsx:16-39`, `chrome/plugins-chip.tsx:25-31` |
| `useHeld`, `useHeldOutcome` (the API, not `HeldStore`); a follow set as a module constant | `src/api/v1/held.ts:46-96`, `plugins/chrome/me-page.tsx:30` |
| `useThing`, `useWorkspace` over `useThingHold`; a hook of your own copies this shape | `plugins/things/thing-page.ts:211-295` |
| Whole and paged list hooks | `plugins/things/lists-page.ts:83-117, 164-186` |
| A page hold fed by recursive components into a batched store | `plugins/chrome/app-reach.tsx:28-109`, `chrome/reach-store.ts:21-70` |
| A one-shot hold with `until` | `plugins/things/view-host.ts:258-277` |
| A sheet: `open`, render while `isOpen`, `SheetFrame`; a dialog opened on mount | `plugins/chrome/corner-button.tsx:35-64`, `things/sheet-frame.tsx:16-59`, `things/dialog.ts:1-20` |
| `usePopup` on a menu | `plugins/chrome/account-menu.tsx:25-58`, `chrome/view-menu.tsx:78-100` |
| A link: one `useLinkHref()` per list, `followLink` | `plugins/chrome/page-sheets.tsx:246-263`, `chrome/workspace-switcher.tsx:99-115` |
| A view's piece: `useHostedRoute`; a host mapping pieces to history | `plugins/things/hosted-route.ts:12-65`, `things/page-view.tsx:98-139` |
| `defineComponent`, `componentOf`, `useComponent` | `src/api/v1/web.ts:322-380`, `plugins/chrome/contract.web.ts` |
| Ticks decide what is offered | `plugins/things/what-is-here.tsx:37-128` |
| An action's failure in the plugin's words | `plugins/chrome/sign-out.ts:11-18`, `chrome/account-menu.tsx:65-84` |
| The viewport's form; a persisted layout with quota handling | `plugins/layout/pane-layout.tsx:15-24`, `layout/tree.ts`, `layout/grid-store.ts` |
| An app's frame holding its chrome; a sheet closed on widening | `plugins/coding/app-frame.tsx:21-94`, `coding/rail-tree.tsx:47-135` |
| A list sorted once per change, the mark taken once per list | `plugins/coding/rail-level.tsx:26-73`, `coding/rail-row.tsx:14-72` |
| A mark written once the marks are held | `plugins/transcript/session-view.tsx:52-75` |
| Browser tests: a short flow; real visibility; exact history moves | `plugins/chrome/test/top-bar-slot.test.ts:1-55`, `chrome/test/breadcrumb.test.ts:74-101`, `chrome/test/history-moves.test.ts:21-79` |

## Don't copy

| What | Where | Why |
| --- | --- | --- |
| `useLive(useHeld(C, p) as (Reference<C> & LiveRef) \| undefined)` | `chrome/me-page.tsx:36`, `chrome/switcher.ts:212`, `admin/plugins-tab.tsx:31` | A cast around an API gap. Use `useThing`/`useWorkspace`, or `useLive(useHeld(…))` as `coding/session-frame.tsx:35` does |
| Another plugin's internals imported by path | `coding/new-project.tsx:11` (`../things/dialog.ts`), `coding/mark-read.ts:10` | Facets reach other plugins only through `/v1*` |
| A second copy of `useDialog` in the repo | `admin/admin-actions.tsx:464-475` | A helper two built-ins need belongs in one exported place |
| A raw `href` on a Pi-route link | `chrome/plugins-chip.tsx:64` | Skips `useLinkHref()`: under a framing host, Copy Link goes to the bare path |
| A placeholder contract to keep the hook order | `things/page-view.ts:145-153` | Split the component, or pass `undefined` params with the real contract |
| A hard-coded bar height | `admin/admin.module.css:8` | Compute from tokens, as `coding/coding.module.css:8-13` does |
| `press`: `element.click()` after a presence check | `admin/test/admin-page.ts:131-134` | No real input, no visibility check: a hidden button "works". Use `browser.click` |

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
