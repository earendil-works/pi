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
- **What `/v1/web` exports is base**, built at the server's start: tokens (`defineComponent`), contexts,
  registries. Implementations live in plugins and apply live; a new token or context answers "restart needed".
- A context several plugins share comes through `/v1/web` (as `InHostedView`); one imported by path is another
  context that nothing provides.
- Texts come from `messages.ts` (`useMessages(messages).t`), never English in a view.

A kind's view gets `ThingViewProps<K>` (`{ workspace, thing, ref, route }`); `thingPage` draws loading and denied:

```tsx
// notes/web.tsx
thingPage(self, NotesKind, {
	title: messages.message("kindTitle"),
	Icon: DescriptionIcon,
	views: [{ view: "notes.notes", title: messages.message("view"), area: "main", View: NotesView, follow: ["list"] }],
	Settings: NotesSettings,
});

// notes/notes-view.tsx
const read = withTicks(ref, "read"); // undefined without Read
const write = withTicks(ref, "write"); // undefined without Write: no add box
const list = useWatch(read?.list); // useWatch(undefined) is undefined: no branch
const action = useAction(); // action.run((ctx) => write.add({ text }, ctx)) from a handler, never in render
```

## Holds and follow sets

- **One reference per object per page**: `useHeld(Type, params, { follow })`, shared by every component; the things
  hooks hold through it. Chord's `useHold` only for a reference one component owns alone.
- **A hold names the followed members its holder reads.** A followed member (`listOf`, `whileFollowed`) runs only
  while followed, and a `useWatch` follows only after the first answer: a second round trip. Named in the hold, the
  first answer carries it: `useThing(Kind, ws, id, { follow: ["list"] })`, `useWorkspace(ws, { follow:
  ["children"] })`, or `follow: ["list"]` on a view's registration (the view holds nothing itself). `"all"` names
  every one; plain members always come. Nothing derives a follow set.
- A reference no component uses lingers 30 s, still following, at most 32 at once (`HELD_LINGER_MS`, `_CAP`):
  Back, Forward and tab switches within that time send nothing.
- A refused hold is reported once, never thrown: `useHeldOutcome` answers `refused`, the list hooks `failed`.
- `useHeldAll(Type, params[])`: a changing list of objects, the same array while the references are the same.

## The first wave

A wave is the requests the page sends before reading an answer; each costs a round trip (30 to 100 ms on a phone). `test/open-request-waves.test.ts` pins them: a notebook from its row 1, a
workspace's link 2, Back within the linger 0.

- Page-wide data (the person, Pi, the owner's plugins) is a `pageHold(self, Hold)`: a component that holds through
  `useHeld` and renders nothing, rendered by the frame from the page's start. It goes out in the first wave.
- A hold whose params come from another answer is a wave later: hold side by side what needs no answer. The page host
  holds `Locate` beside the address's own object (`Workspace`, or the `?view=` view's object with its `follow`).
- A thing opened from its row names its view (`openTarget(target, { kind: "view", view })`), so its address is
  final and the view's hold goes out with `Locate`.
- An app's persistent chrome (rail, header data) is held at the app's frame for its whole life, passed down by
  context; a drawer holding its own lists fetches again on every open ([apps.md](apps.md)).
- A page hold that walks levels (the anchored apps' reach) adds a wave per level: keep chains out of page holds.

## Lists on the page

- **Whole lists** (`useThings`, `usePeople`, `useManagedThings`, `useDescendants`, `usePicker`; stated sizes) come
  whole: no More, no count. Sort and filter on the page (`compareNames`, `matchesWords`).
- **Paged lists** (`useArchived`, `useSelection`, a kind's `listOf`) answer `{ rows, moreAfter }`; More calls `more`
  on the same object, so only new rows travel. Never chain pages, grow "the first n", or cap.
- A paged list is per screen: `screen` defaults to the history entry's key (`useScreenId`), so Back finds its ends.
  One that outlives navigation inside an app names the app's screen: `useSelection(ActiveSessions, { under: root,
  screen: "coding.app" })`.

## Memo and keys

- Rows are `memo` components keyed by the row's id. The server keeps an unchanged row's object, so a note added
  renders one row, if the props are stable: callbacks built once (`useMemo`), never inline in the `map`.
- **Key a component that shows one session, conversation or target by its id.** The page keeps a view mounted when
  another workspace shows in it, so its state (a shown tracker, a refusal, a draft) leaks into the next:
  `<SessionContents key={props.workspace} …/>` (`transcript/session-view.tsx`).
- Sort a list in a `useMemo` over its own rows, so a sibling's update costs it nothing.
- No cross-tab machinery (drafts, sends): out of scope.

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
- Sheets and dialogs draw in `SheetFrame`: a modal from 48rem, a full-screen drawer below.
- Phone touch targets are 48 px (Elanor's x-large).
- The top view's controls go into `TopBarSlot` (the phone's View sheet, "This tab"); inside a hosted view it renders
  nothing.
- A sheet shown at one width only (a phone drawer) is closed with `sheet.close()` when the viewport crosses, so no
  invisible sheet keeps a history entry (`coding/app-frame.tsx`).
- Panes: `PaneLayout` (splits and tabs on a desktop, chips on a phone), a host's grid in `useStoredGrid`.

## Back and history

Back is the browser's history on every device, so every Back step is an address.

- **Only the history owner moves the history** (`page-history.ts`). Page code uses `navigate(path)` (a step),
  `redirect(path)` (in place), `route.go`/`route.replace` and `useSheet`: never the History or Navigation API's
  moves, never intercepting or cancelling a navigation.
- **Sheets**: `useSheet()` gives `open(id, { ended? })`, `close()`, `isOpen(id)` (ids per hook). Open sheets are one
  history entry at the same address; Back closes the stack first. Render from `isOpen`:

```tsx
const sheet = useSheet();
<Button onClick={() => sheet.open("add")}>{t("add")}</Button>;
{sheet.isOpen("add") && (
	<SheetFrame title={t("add")} onClose={sheet.close}>
		<AddForm onAdded={() => sheet.close()} />
	</SheetFrame>
)}
```

- From a sheet, navigate while it is open: the page takes the sheet's entry. From `ended` it goes back, then pushes.
- A menu's root takes `usePopup()`, so it closes on Back and Forward.
- A link: `href={href(path)}` (`useLinkHref()`) and `onClick={(e) => followLink(e, path)}`: a plain click
  navigates, a modified or middle click is the browser's.
- Steps: opening or focusing a tab, switching view or app, the first sheet. Replaced: closing a tab or pane, writing
  `?app=`/`?view=` in. Nothing: drag, resize, fold. Full table: target-api §21 "Back, reload, links".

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
  the `route: RouteShape<R>` it registers; `go` pushes, `replace` replaces; a malformed piece falls back to the start.
  A view hosting others passes `route.inner` to `HostedView`.

## Browser tests

They run with `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`; each case starts its own server and browser:

```ts
it("closes the add sheet on Back, one history step (phone)", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage({ plugins: [ROOT], as: makeAnna, viewport: PHONE }, context);
	try {
		await page.open(shelfPath); // the full path
		const list = `document.querySelector("[data-bookmarks-list]")`;
		await page.browser.wait(`${list}?.checkVisibility({ opacityProperty: true })`);
		const before = (await page.browser.history()).index;
		await page.browser.click("[data-bookmarks-add]");
		await page.browser.settled("[data-sheet-frame]");
		assert.equal((await page.browser.history()).index, before + 1);
		await page.browser.back();
		await page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
		assert.equal((await page.browser.history()).index, before);
	} finally {
		await page.close(context);
	}
});
```

- **Wait on the effect** (`browser.wait`, `until`): no sleep, deadline or frame count.
- **Assert visibility**: an element exists on a blank page too. `checkVisibility` or `browser.settled(selector)`.
- **Pin exact history steps**: `browser.history()` (`index`, `urls`).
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

**A test that passes on a blank page.**

```ts
await page.browser.wait(`document.querySelector("[data-x]") !== null`); // wrong: alone, proves nothing visible
assert.equal(await page.browser.evaluate(`document.querySelector("[data-x]").checkVisibility()`), true); // right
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
| Ticks decide what is offered; registries read once per section | `plugins/things/what-is-here.tsx:37-128` |
| An action's failure in the plugin's words | `plugins/chrome/sign-out.ts:11-18`, `chrome/account-menu.tsx:65-84` |
| The viewport's form; a persisted layout with quota handling | `plugins/layout/pane-layout.tsx:15-24`, `layout/tree.ts`, `layout/grid-store.ts` |
| An app's frame holding its chrome; a sheet closed on widening | `plugins/coding/app-frame.tsx:21-94`, `coding/rail-tree.tsx:47-135` |
| A list sorted once per change, the mark taken once per list | `plugins/coding/rail-level.tsx:26-73`, `coding/rail-row.tsx:14-72` |
| A mark written once the marks are held | `plugins/transcript/session-view.tsx:52-75` |
| A page browser test | `plugins/chrome/test/top-bar-slot.test.ts:1-55` |

## Don't copy

| What | Where | Why |
| --- | --- | --- |
| `useLive(useHeld(C, p) as (Reference<C> & LiveRef) \| undefined)` | `chrome/me-page.tsx:36`, `chrome/switcher.ts:212`, `admin/plugins-tab.tsx:31` | A cast around an API gap. Use `useThing`/`useWorkspace`, or `useLive(useHeld(…))` as `coding/session-frame.tsx:35` does |
| Another plugin's internals imported by path | `coding/new-project.tsx:11` (`../things/dialog.ts`), `coding/mark-read.ts:10` | Facets reach other plugins only through `/v1*` |
| A second copy of `useDialog` in the repo | `admin/admin-actions.tsx:464-475` | A helper two built-ins need belongs in one exported place |
| A raw `href` on a Pi-route link | `chrome/plugins-chip.tsx:64` | Skips `useLinkHref()`: under a framing host, Copy Link goes to the bare path |
| A placeholder contract to keep the hook order | `things/page-view.ts:145-153` | Split the component, or pass `undefined` params with the real contract |
| A hard-coded bar height | `admin/admin.module.css:8` | Compute from tokens, as `coding/coding.module.css:8-13` does |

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
