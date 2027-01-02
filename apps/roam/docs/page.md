# The page

Read [plugins.md](plugins.md) first. The design in full: [target-api.md](target-api.md) §5 (a
kind's page side), §18 (components and hooks), §21 (views, apps, the address, Back, the chrome).

## What runs where

| File | What |
| --- | --- |
| your `web.tsx` | `defineFacet((host, self) => …)`: `thingPage`, `workspacePage`, `workspaceView`, `appView`, `toolCard`, `pageHold`, `Components`, `Translations` |
| `src/web/page.tsx` (base) | starts the history owner, follows the links to the page's own addresses (`followLinks`), renders `PageRoot` (the chrome's `frame.tsx`: every `pageHold`, the bars, `PageView`); once the plugins loaded and none fills it (the chrome's web facet failed to build, threw in this browser, or isn't installed), a notice (`no-root.tsx`) with the command line's repair (`pi-roam status`, the server's log, `pi-roam apply`, reload) instead of a blank page; sends what the page hits while it runs (a render error, an uncaught error or rejection, a `reportError`) to the server, which shows it to the owner and the agents under the plugin that threw it (`web/page-errors.ts`, target-api §21): a plugin catches nothing for it |
| `src/things/page-view.ts`, `view-host.ts` | the page host: which app or view draws the address, an arrival address resolved; links and moves to a target (`useLinks`) |
| `src/things/modal-routes.ts`, `modal-route-view.ts` | modal routes (`modalRouteView`, the `ModalRoutes` registry) and what the page draws over its main area (`useModalRouteView`); the chrome's `modal-route-host.tsx` draws it |
| `src/api/v1/web/{held,held-store,access,action,read-tracker,page-slot,route,links,sheet,page-history,popup,viewport}.ts` (base) | holds and the page's store of references, their snapshots (`read`, `can`, `plain`), actions on a hold (`useAction`), the read-but-never-used check, page slots, the address, the link base and the links' listener, sheets, history, menus, the phone form |
| `src/api/v1/web/{commands,command-scope,scope-walk,command-hooks,key-bindings,key-dispatch,key-events,pending-key,overlay-wrappers}.ts` (base) | commands and their keys: declarations, scopes and handlers, the walk, the bindings, the one key dispatcher and its pending step, the popup wrappers ("Commands and keys" below) |

- `/v1/web` is the author's index: all a plugin's pages need. `/v1/web/kit` beside it holds what only the things and
  chrome plugins use (the page host's parts, the view order, the faces' registries, the tokens' props types) and a
  plugin replacing a base token; a token's props are `ComponentProps<typeof Token>`.
- Imports and host packages: [plugins.md](plugins.md) §1. Icons come from `/v1/web`. A contract is bundled into each
  importer as a copy, so what several plugins share on the page is named, never a module's object: a component by its
  token (`plugin(...).component`), a React context by `namedContext(name, fallback)` (`/v1/web`; a `createContext` in
  a contract would be one per copy, its provider and readers never meeting: the transcript's `useSessionSide`, the
  chrome's `ChromeChoice`). The fallback is data (`JsonValue` or `undefined`): the context keeps the first ask's for the
  page's life, so a function there would keep that plugin generation's code after every apply. Callbacks go in a
  provider's value.
- Texts come from `messages.ts` (`useMessages(messages).t`). A part of the page inside a sentence (a picker, a chip, a
  name in bold) is a value of its message: pass `slot(index)` (`/v1/web`) for it and draw the text with
  `<Sentence text slots />`, which puts each part where the language put its slot and keeps it mounted while the
  sentence changes shape; `sentenceParts(text)` cuts the text into words and slots for a sentence drawn otherwise
  (`plugins/coding/start-where.tsx`, `plugins/home/caption.tsx`). Recipe: "I want texts in the reader's language".
- A heavy library in base page code (`src/web/page.tsx` and what it imports: a formula renderer, a highlighter) loads
  with a literal `import("katex")`: Chord builds it as a chunk of its own, fetched at the first call, sharing the page's
  modules (one React). A fully dynamic `import(x)` fails the build, naming its file, also in a package the base
  imports. Report a failed load and keep no rejected promise, so the next use attempts the import again.
  The browser decides whether to fetch the module again: Chromium keeps a module whose fetch failed until the page
  reloads, so there the import fails again without a request.
  Plugins have no `import()`: they get such code from the base, through a host package or a registry.
- Markdown: Elanor's `Markdown` (a host package) draws formulas, diagrams and code with the page's engines, which the
  base makes once (`src/web/engines.ts`) and gives every text through `MarkdownEnginesProvider` (`page.tsx`): KaTeX,
  Pele and Shiki in Elanor's code theme, each a lazy chunk: KaTeX and Pele fetched at the first formula or diagram, Shiki
  and the grammars of the commonest languages as the page opens, any other grammar at its first block (a diagram's source
  stays plain). A part whose library failed to load
  shows its source (a formula its TeX, code without colors, a diagram its source), and Elanor reports the error; the
  next use attempts the load again (`test/engines.test.ts` blocks each library's request in Chromium and checks that
  the next use imports it anew).
- Code outside Markdown (a tool's step, a file's text): `CodeText { code, language }` (`/v1/web`) inside your `<pre>`
  or `<code>`, which gives the font and the wrapping; `codeLanguage(name)` reads a file's language from its name. It
  colors with the same Shiki (the engines' second face, `src/web/engines.ts`), plain until it and the grammar load, in
  a language it doesn't color and after a failed load (reported, loaded again at the next use). Only the lines on
  screen take spans: the lines go in blocks of 64 and a block is colored once it shows. Measured on a 1 MB TypeScript
  file in Chromium: colored whole, 233k spans, 480 MB of DOM and every later layout 0.2 s (desktop) to 1.8 s (phone);
  colored where it shows, 2k nodes and 33 MB, as plain text. The lines above a block shown still tokenize (a grammar
  reads from the start), about 10 ms of each page task shared by all code, the grammar's state kept every block, so
  jumping to the end of that file colors it 0.7 s later without blocking the page. A block scrolled away keeps none of
  its colors, and one holding an end of the selection stays as drawn until the selection moves. Lines with colors you
  gather yourself (a diff's two sides, `plugins/tools/diff-lines.tsx`): `useCodeColors(code, language, shown)` and
  `CodeLines`.
- **No plain frame:** code whose grammar is loaded colors its first block before the browser paints it. A view that
  shows code calls `useWarmCodeColors()` as it mounts (the transcript does): at an idle moment it loads Shiki and
  JavaScript's, TypeScript's and JSON's grammars, once per page (556 KB, 97 KB gzipped, measured), so a step opened
  later colors on its first paint; code on a page not warmed yet paints plain first (measured: about 0.2 s). An answer's
  code never does: where its grammar is still on its way, its words wait unseen, 1.5 s at most (`code-ahead.ts`).

  ```tsx
  <pre className={styles.text}>
  	<CodeText code={text} language={codeLanguage(file.name)} />
  </pre>
  ```

A kind's view gets `ThingViewProps<K, R, P>` (`{ workspace, thing, held, route }`): `held` is the thing as the person
reads it, with the members the registration's `read` names. `thingPage` holds it, keys the view by its target (another
thing is another mount, so no state of the view's reaches it) and draws loading (nothing), unavailable ("Not
available") and failed (its words) itself, so the view renders only once its hold is ready:

```tsx
// plugins/markdown-documents/web.tsx (shortened)
thingPage(self, DocumentKind, {
	title: messages.message("kindTitle"),
	icon: DraftIcon,
	views: [
		{ id: DocumentView, title: messages.message("view"), area: "main", component: DocumentScreen, read: DOCUMENT_READ },
	],
});

// plugins/markdown-documents/document-view.tsx (shortened)
// Nothing in the hold's first answer: the text opens as a session of its own. A view drawing a member names it here
// (`read: ["list"]`), and `held.data.list` is there on its first render.
export const DOCUMENT_READ = [] as const;

export function DocumentScreen({ thing, held }: ThingViewProps<typeof DocumentKind, typeof DOCUMENT_READ>) {
	const text = useCollabText(DocumentText, held.can.read, held.can.write); // the live text, while mounted
	const write = held.can.write; // undefined without Write: no Edit
	// …
}

function Editing({ text, write }: { readonly text: OpenText; readonly write: Write }) {
	const action = useAction(write);
	// Done: back to reading once every edit made is the owner's.
	const done = async () => {
		if ((await action.run(() => text.session.flush())).kind === "done") onDone();
	};
	// …
	<Button disabled={action.pending} onClick={() => void done()}>{t("done")}</Button>;
}
```

Call `action.run(…)` from a handler, never during render; it answers the call's `Result` (`done` with its value, or
`failed` with the refusal's words) and never throws; `action.error` is the last refusal's words, `action.pending`
whether a call is out.

Every view gets what its host holds, and its host draws loading, unavailable and failed wherever it shows it (the page
host, `HostedView`, an app). A workspace's view (`workspaceView`, a `workspacePage`'s `views`) registers `read` as a
kind's view does and gets `WorkspaceViewProps<R, P>` (`{ workspace, held, route }`: the workspace with the members
`read` names; a view naming none gets a `held` reading nothing). A person's or a group's view (`personView`,
`groupView`) takes no `read`: it gets `located`, where the page host's `Locate` placed them (a person's row among the
place's people, `through`, the path; a group's row there, or the group at its home), never their own object, which
most readers may not hold; placed otherwise, "Not available".

```tsx
// docs/recipes/rc-team/web.tsx, overview.tsx (shortened)
workspaceView(self, { id: OverviewView, title: messages.message("overview"), component: Overview, read: CHILDREN });

export function Overview({ workspace, held }: WorkspaceViewProps<typeof CHILDREN>) {
	return <Rows rows={held.data.children.rows} />; // there with the first answer: no hold of its own
}
```

Every registration names its parts one way: ids are `id`, components `component`, icons `icon`, and a part's `read`
sits beside its component (`settings: { component, read? }`, `status: { component, read? }`, `make: { component }`;
`appView`'s piece showing Settings is `settingsPiece`); an entry added at a place in another plugin's layout is
`{ slot, part, order?, component }` ("Extending the page: three mechanisms"). Tokens keep their JSX names
(`<Settings target />`).

`views` is the kind's one list of views, the first its default: the kind declares no view ids. A kind with no view of
its own still gives `title` and `icon` (`views: []`, `plugins/tools/web.tsx`), so Settings and the add dialog name it;
`thingPage(self, Kind)` registers it without them, as content (`thingPage` in `src/things/thing-page.ts`). A
configuration kind says so: `configuration: true` (coding tools, instructions, a model provider: what shapes how the
places below work, against content people open, a document; left out, content). It decides, never the views, that the
kind gets no Share of its own (shared through its place) and that a session's "+ New" folds it (`isConfiguration`,
target-api.md §5). A Settings part's and a status line's `read` names members every reader of the part has (a part never
shows "Not available" on a Settings face, it draws nothing there). Where the order ends at Settings: [apps.md](apps.md).

**A view whose state lives only in the page** (an HTML widget's frame: what the person typed in it, what its script
changed) declares `keepMounted: true` among its `views`. A pane grid unmounts a pane's view while another pane of its
group (on a phone, another view) shows, and mounts it anew when it is back; a kept view is drawn hidden instead, as long
as its pane is open, and comes back as it was (a hidden frame keeps its document). It costs what the view costs while
hidden: its holds, its effects, its frame's document and scripts, per open pane. A view declares it where drawing it
again costs a round of reads or loses what the person was at: an HTML widget (its frame's document), a Markdown document
(its scroll, an edit's place), a Canvas board (the board loaded anew, its pan and zoom). A session's side entry declares
it the same way (`sidePart`'s `keepMounted`): Changes (the repository and its patches read anew), Files (every open
folder listed anew, the scroll), Steps (the steps read anew, what is open, the scroll), Terminals (attached anew, the
scrollback on the page). Leave it out for a view cheap to draw again (a Settings face): state worth keeping across a
switch is a page slot or the view's piece of the address. A kept view reads whether its pane shows with
`usePaneShown()` (`/v1/web/layout`, `true` outside a grid) and does only while shown what a person must see happen:
count itself seen, act on an answer that came in for a press (a lookup, an open), hold a run shown. A known limit: moving the pane to
another group (a drag, a split's collapse) moves its element, and a browser reloads an iframe that moves, so a kept
frame starts over then.

## Your own elements only

**A plugin looks up, styles, moves and listens to its own elements, never to Pi's or another plugin's.** No
`document.querySelector("[data-…]")` for a part of Pi's page, no `closest` or `matches` against one, no `MutationObserver` on
`document` or `body` that waits for one, no stylesheet whose selectors name one, no node put into one. What Pi draws, with
which elements, attributes and classes, changes with every release, and nothing says so to your plugin: it finds nothing, or
the wrong thing. React draws a moved or changed node anew, and two plugins at the same element undo each other.

What a shipped doc or a contract file names is a promise, for the use it is named for: on your own elements
`data-selectable`, `data-scroll-anchor` and `data-scroll-wanted`, for example; in a view that places the composer its
`data-composer`, `data-composer-field`, `data-composer-footer` and `data-keyboard-up`; Elanor's variables. None is a way to
find something elsewhere in the page, and anything else you can see in the page's inspector is no promise.

There is a way for most things people reach in for. Import paths and details:
[ui-extension-points.md](ui-extension-points.md).

| You want | Use |
| --- | --- |
| to know where the page is, or that it went somewhere | `useRoute()`, outside a component `currentAddress()` ("The address and links") |
| the session or conversation your part is in | its props: `SessionParts`, `MessageFoot`, `RunHead` and `RunLine` get both, a tool's card its `call.session`, a composer's part `where` (none outside a session) |
| what a conversation says | `AgentConversation` (`/v1/sessions`); an answer's text: `AnswerFoot`'s `answer.markdown` |
| something at a message, an answer or a run of the agent | `MessageFoot`, `AnswerFoot`, `RunHead`, `RunLine` |
| another look for a tool's call, an entry or a file | `toolCard`, `entryRenderer`, `fileViewer` |
| to lead to a message | `TranscriptEntryLink`; in a view that places `Transcript`, its `revealEntry` |
| a button at the composer, or text put into it | `composerPart`, whose button gets `insert` and `focus`; a view that places the composer gets its handle (`fill`, `insert`, `quote`, `attach`) by `ref` |
| another footer under the composer | `ComposerFooterView` |
| something in the sidebar, or another look for rows of your kind | `CodingRailSections`, `CodingRailRows`, `RailFootView` |
| an item in the menu of a sidebar's row, also of one row alone | `CodingRailActions`, with `appliesTo` |
| something in a tab's menu, other tabs, the tabs of the session your part is in | `TabMenuActions`, `PaneTab` (on a phone `SessionStripView`), `useSessionTabs()` |
| to know whether your own sheet or menu is open | `useSheet().isOpen`, `usePopup().open` |
| to know whether your pane shows | `usePaneShown()` |
| something in the title bar, or another one | `TitleBarItem`, `TitleBarTitle`, `TitleBarView` |
| settings of yours | your kind's Settings part, `PiSettings`, `profileRow`, `MachineSettingsParts` |
| a key, an entry in the command menu | a command ("Commands and keys"); on a page of its menu `CommandGroup` and `CommandItem` |
| another look for what `@` names | `mentionType` with its `chip` for a type of yours |
| a whole screen of your own | `appView`, or a replacement of `PaneLayout`, `Transcript` or `SessionComposer` |
| other colours, spaces or fonts everywhere | Elanor's variables set on `:root` in a stylesheet of yours (`--semantic-color-background-canvas: light-dark(#fff, #111);`); no rule names an element of Pi's |
| something that stays while your plugin is applied anew | a page slot ("State that outlives a component") |

**Not possible yet:** to find the session, a message, a file's or a diff's line on the page from outside; to scroll a
transcript that Pi's own view draws, or mark text in it; to put something at the text a person selected; to hold the
composer's editor or its caret, or press or move one of its buttons; to size the sidebar or a pane from outside; to draw
something into a sidebar's row that isn't of your kind; to know whether any menu or dialog of Pi's is open; to read or type
into a terminal; to change the window's name, icon or theme colour. Leave such a thing out, or draw the part yourself
through its token: a way around it breaks.

Your own elements you reach by a `ref`, and style in your CSS module. Listening on `window` or `document` for what is
nobody's element (a key's release, a resize, `visibilitychange`) is fine, in an effect with its cleanup.

## Holds: read, data, can

A hold answers a `Hold`: `loading`, `unavailable` (denied, revoked, gone; `why`, the refusal's words where the host
gave some), `failed` (`error`, its words), or `ready` with `held` (also while the link is down or the object
rebinds: `held` is the last one, calls wait, and the answer stays the same object, so a reconnect renders no holder;
the page's connection itself is `PageConnection`'s, for the rare screen that refetches on it). `held.data` promises
only what is surely read: a conditional read (`flag ? ["list"] : ["list", "order"]`) gives `order` only where its
alternative read it, a widened read (`string[]`) gives its members as optional.

```tsx
const hold = useThing(DocumentKind, workspace, document, ["text"]); // document undefined: nothing held, loading
if (hold.kind !== "ready") return <Status hold={hold} />;
const { held } = hold;
held.data.text; // the members `read` names, all there (here the text's log window)
held.can.write?.writeText; // a tick's snapshot: its members and methods, undefined without the tick
held.plain; // what no tick gives (a document's ticks give every member), for anyone let in (state, method and event
// members: a local contract's keyed, queries, ordered and cached members are never on a snapshot)
```

**Every switch over a hold or a list handles its four states:** `loading` draws nothing (or a placeholder),
`unavailable` the neutral `NotAvailable` (or `why`, where the host gave words), `failed` its words in an `ErrorLine`,
`ready` the data. The list hooks and `useLocate` answer the same four ("Lists on the page"). A view's own hold needs
none of it: its host draws them.

```tsx
// wrong: a refusal and a failure look like "nothing yet", for good
if (hold.kind !== "ready") return null;
// right
switch (hold.kind) {
	case "loading":
		return null;
	case "unavailable":
		return <NotAvailable />;
	case "failed":
		return <ErrorLine text={hold.error} />;
	case "ready":
		return <Rows rows={hold.held.data.children.rows} />;
}
```

A small part drawn again and again on one screen (a name above each run) draws words that are true without the hold
where it is refused or failed, instead of the same failure many times (`docs/recipes/rc-runs/run-head.tsx`).

- **One reference per object per page**, shared by every component that holds it through the same contract:
  `useHeld(Type, params, read)`, `useHeldEach(Type, params[], read)` for a set that changes (one answer per params,
  the same array while every answer is), and the things layer's `useThing`, `useWorkspace`, `usePerson`
  over it; each takes `undefined` for "nothing yet" (no params, no id) and answers `loading` then. The page keys a
  reference by its contract, and each plugin bundles its own copy of a contract it imports: two plugins holding one
  object share Chord's one synced object and one wire hold, but each copy has its own page snapshot (`heldA !== heldB`).
- **`read` names the state members the component shows.** Its hold follows the followed ones (`listOf`,
  `whileFollowed`), so the first answer carries them, and `held.data` has each one's value whenever the hold is ready:
  no loading branch for them. A member `read` names that the reader's grant doesn't give makes the hold `unavailable`;
  one that failed on its own makes it `failed`, even a list whose first read failed. The hold keeps following it and
  shows the list when it recovers. A member only some readers have stays out of `read`: watch it through its tick,
  `useWatch(held.can.read?.member)`.
- **Read what this component renders; a hook takes its caller's read list; pass narrow parts down.** `read` is also
  what renders the holder again: every change of a member it names renders it, used or not. A hook that holds for its
  callers takes their `read` (never a list of its own "in case"); a child gets the part it shows (`held.data.info`,
  `held.can.write`), not a wider hold. Each hook call records which members of `held.data` are got (in render, in an
  effect or a handler, in a child given `held` or `held.data`), and at its component's unmount, or when the page
  hides, each member read and never got is reported once (`reportWarning`, `/v1`):
  `pi-roam: <component> reads "<member>" but never uses it: it re-renders on every change to it. Drop it from read.` The
  component is named by its registration (a kind's view or Settings part) or by the hook's call site: in a component
  test the component's function and file; in a Pi's page its minified name and its line and column in the
  combined plugins file, which carries no source map (the code around that column names the plugin and the component;
  a base hook called from a plugin names the plugin's caller). Tests fail on it ([testing.md](testing.md)). A member a
  component uses in a branch it
  rarely takes still renders it at every change: hold it where that branch draws. A member looked up per element of
  another (a name per provider row) is got only once an element exists: take it where the result is built, before the
  loop, so an empty list counts it as used. A page hold (`pageHold`) is never
  warned about: it exists to keep a hold with its follow set for the page's life, so the first answer carries what
  later readers need, and reads members it never renders by design (the base renders it with tracking off; the
  readers of the same object elsewhere are still tracked).

```tsx
// wrong: every caller re-renders at each change of `conversations`, which only the subagents' bar shows
function useSessionAgent(session: SessionId) {
	// … `own`: the session's agent thing, its row in the session's things
	return useThing(AgentKind, session, own, ["main", "settings", "conversations"]);
}
// right: the caller says what it shows (plugins/sessions/session-agent.ts)
function useSessionAgent<const R extends Read<AgentContract>>(session: SessionId, read: R): Hold<AgentContract, R> {
	// …
	return useThing(AgentKind, session, own, read);
}
const agent = useSessionAgent(session, ["main"]); // the composer: its conversation only
```

- The answer `held` is the hook call's own: one per answer (the same object while the answer is, a new one when it
  changes), its values the shared ones as they are (`Object.is`), `can` and `plain` the shared snapshots. A memo may
  be keyed on `held`, and a `memo` child may take it; two components holding one object get two `held`s.
- **`held.can.<tick>` is a snapshot per grant**, never the reference: its member handles and methods. A grant change
  makes new snapshots and a new `held`, so a `memo` child given `held` or `held.can.write` renders again when Write
  goes.
  A method captured from a snapshot reaches the reference's binding at its call: the server refuses it once the tick is
  withdrawn.
- **Page components never call `withTicks`:** what a tick allows is `held.can.<tick>`. `withTicks` (`/v1`) is for
  server, worker and test code, and for one-shot page logic outside a component (a `MoveOption`'s offer,
  `docs/recipes/rc-team/move-board.ts`). `test/api-surface.test.ts` refuses it in every `.tsx` and `contract.web.ts`
  file under `src/` and `plugins/` (tests aside).
- **Page code calls only through `useAction`:** a call, a load, a watch or a mark starts in `action.run((ctx) => …)`
  or `action.overlap((ctx) => …)` (below: calls meant to overlap), composing `withAbortSignal` or `withCancel` with the
  context it gives (`ctx`), never `BACKGROUND_CONTEXT` or a root of its own; the action names the held object the call
  is a method of (`useAction(held)`, any snapshot of it). A refusal shows through `action.error` where the screen has a
  place for it; a load the reader never sees fail (a background mark) reports the result's words with
  `reportError(what, error)`, whose context page code leaves out. A call made after an effect began (a connection
  loop's next attempt, an upload started later) runs through the component's latest `overlap` (or `run`), kept in a
  ref written in a layout effect; an effect that must not start again for a new language takes it through
  `useEffectEvent`. Long-lived page objects (a conversation's model, a terminal's socket, a transcript's pictures)
  take the component's `overlap` as a parameter of each call: their calls (a watch, a page, a gap, a picture, an
  attach) may be out together. `test/api-surface.test.ts` refuses the name in every
  file a plugin's page facet reaches (its `web.tsx` and `contract.web.ts` and their relative imports, `.ts` helpers
  too, tests aside). The base's own hooks under `src/` (`usePagedHold`'s `more`, the held store, page slots,
  `useAction` itself, `useCollabText`) are the one exception, and an item's `run` in a menu of the page's (a rail row's,
  a tab's: `CodingRailActions`, `TabMenuActions`): the menu runs it through its own action and hands it `ctx` (recipe "I
  want my item in a tab's menu").
- **A shared text** (target-api §4, "A text per thing"): `useCollabText(Text, held.can.read, held.can.write)` opens
  the text's session while the component is mounted, one per held reference: its calls (the log's follow, a batch a
  frame, the cursor) are the hook's own, made with the page's background context and ended with the component (a
  close drains the edits first); a grant change keeps the session and `writable` follows Write. `<TextEditor text
  language label className />` draws it (CodeMirror in a shadow root: the page's CSP refuses the `<style>` it would
  add) and shows a refused edit's words under it; a component that leaves editing awaits `text.session.flush()` in its
  action, so the last keystroke is the owner's before it goes.

```tsx
// wrong: no pending, the refusal goes nowhere, and nothing keeps the object held while the call is out
<Button onClick={() => void write.add({ text }, BACKGROUND_CONTEXT)}>Add</Button>
// right
const action = useAction(held);
<Button onClick={() => action.run((ctx) => write.add({ text }, ctx))}>Add</Button>
<ErrorLine text={action.error} />
```

- A reference no component uses lingers 30 s, still following: Back within that time sends nothing. At most 256
  linger after each synchronous burst (a session's screen alone gives back a few dozen: room for several sessions
  left within the linger): one queued microtask releases the oldest still unused first, so a burst that
  gives references back and takes them again (StrictMode's replayed mount) finds them (`HELD_LINGER_MS`,
  `HELD_LINGER_CAP` in `src/api/v1/web/held-store.ts`). A call out on a reference (`useAction`'s) counts as a user
  until it settles (`HeldStore.keep`), so neither releases it.
- **A plugin apply ends the linger.** Each move of the host's reloads (Chord's `reloadState`: an apply starting, then
  ending) releases every lingering reference, and a reference a reader took last before the apply ended (before it or
  during it) is given back at the turn's end once its last user leaves (a component's give, or a call's answer however
  late), unless a reader takes it again in that turn (StrictMode's replayed mount). Each plugin generation's contracts
  are its own objects, which the store files references under: a lingering one would keep a retired generation's code.
  References in use, their follows and calls out are never cancelled. The page mounted anew at the apply's end takes
  the references it shows again in that commit ("A plugin apply: the page mounted anew" below), so they linger as any
  later. The exception to the 30 s: Back right after an apply, to a screen left before its end, may load once.
  A bound, not a leak: old UI still shown after the reload resolved (Chord's design §21 keeps a restarted object's old
  attempt contributing until its successor is live) may take a reference of the retired generation once the apply
  ended; the store can't tell that take from a new reader's, so it lingers as any and the retired generation goes when
  the linger ends (at most 30 s), never growing (`test/held-apply.test.tsx`).
- A contract whose holding counts lingers not at all: declared `plugin(name).remote(short, declaration, { linger:
  false })` (a session's `SessionPresence` and `SessionHere`: holding it is being here), a reference no component uses
  is given back at the turn's end unless taken again in it (StrictMode's replayed mount keeps it); a return asks anew.
- A hold the host refuses (params its schema refuses, a contract it doesn't know) is reported once, never thrown: the
  hook answers `failed`, the list hooks `failed`.
- **Holding ahead:** `usePreHold()` answers a function that takes `Type(params)` following what `read` names and gives
  it back at once, so it lingers until a screen's `useHeld` of the same params and read set takes it, its answers in.
  For what a press opens, before its click, while the page still decides the address: the coding rail's press holds
  the row's `Locate` (`preHoldLocate(preHold, target)`, the page's own params and read set) and what its kind's
  `CodingRailRows` entry names (`prehold`). Only what one press opens, never a list's every row: what lingers is capped
  (above), and a flood of unopened rows would push out the screens just left.

```tsx
const preHold = usePreHold();
const press = () => {
	preHoldLocate(preHold, { kind: "workspace", workspace: session });
	preHold(AgentConversation, { session, conversation: main }, NO_READ); // as the screen will hold it
};
<a href={href} onPointerDown={press}>…</a>
```

### Another plugin that doesn't answer

While the plugin a place holds something of is missing, off or at a version that doesn't serve the contract yours was
built against, the hold answers `loading`, as while it is on its way: right for a place that does without it. A place
that can't asks for the words, and draws them as any failure:

```tsx
const voice = useHeld(Voice, {}, ["last"], { required: true }); // useHeldEach and useThing take it too
if (voice.kind === "failed") return <ErrorLine text={voice.error} />; // "This needs Voice, which is turned off. …"
```

Pi Roam's own components and hooks that hold for you (`SessionComposer`, `useSessionModels`) don't ask for the words.

**What your `plugin.json` names in `requires` is what your page holds with `required: true`.** Nothing compares the two.

| The other plugin | An owner reads |
| --- | --- |
| isn't installed | This needs acme.voice, which isn't installed. Install it to use this. |
| is off | This needs Voice, which is turned off. Turn it on to use this. |
| is at another version (its `accepts` doesn't name yours) | This needs another version of Voice (1.6.0 is installed). Update Voice, or the plugin that shows this. |
| gives you an object that waits for such a version itself | Voice needs another version of a plugin it uses. Update your plugins. |

Anyone else reads "Ask an owner to …" instead. The hold loads first, and the words go as soon as what it waits for is
there. They come 10 s after the last of these, so an apply or a restart never shows them: the server has nothing under
way, the page runs the newest scripts, its link stands (`src/api/v1/web/plugin-wait.ts`). The two about a version also
wait until every plugin's code on disk is what runs: an edit nobody applied keeps them back. After a script that didn't
load, the page says none of them until it is loaded again.

**A registry** reads as `undefined` in `useRegistry` in all these cases, and a component token in `useComponent`: right
for a place that only adds what there is. One that shows nothing without the registry reads it with
`useRegistryHold(Sounds)`: `loading`, `failed` with these words, or `ready` with its `value`.

## The first wave

A wave is the requests the page sends before reading an answer; each costs a round trip.
`test/open-request-waves.test.ts` pins them: a document from its row 2 (hold, then open the text), a workspace's
link 2, Back to the document within the linger 1 (open its text again). The session defaults commands' background
list of places is counted separately: nothing drawn waits for its answer.

- Page-wide data (the person, Pi, the owner's plugins) is a `pageHold(self, Hold)`: a component that holds through
  `useHeld` and renders nothing, rendered by the frame from the page's start. It goes out in the first wave.
  The things plugin holds `PublicBase` this way: Copy link in a view and drags from the coding rail read the same live
  reference through `usePublicHref()` without fetching it on each open. The hook answers `undefined` until that
  answer is in, and Copy link is offered only then (the command menu, open meanwhile, offers it once it is); a drag
  carrying a link (a rail row, a sent chip) uses the page's own address until then, never held back.
- A hold whose params come from another answer is a wave later: hold side by side what needs no answer. A workspace's
  Settings face asks for its lists, the kinds that group them and the file policy that decides Hide in one wave.
- **A thing's address names its view to open in one wave.** With `?view=<id>` (also on its arrival address) the page
  host holds that view's object, with its registered `read`, beside `Locate`; a bare `/t/<thing>` waits for `Locate` to
  pick the view, then holds it: two waves. A row that knows its view opens it with
  `useLinks().open(target, { kind: "view", view })` (a thing's row sheet and `HereRows`' rows with `tap: "open"` do it
  through `useOpenThing`, `src/things/use-view-order.ts`).
- **A workspace's address names its view to open in one wave, too.** With `?view=<id>` the page host's first hold of
  the workspace reads what that view reads (its registered `read`), so its members come with the first answer; a view
  the order picks only once the workspace's `info` is in (no `?view=`) follows its members then: two waves.
- An app's persistent chrome (rail, header data) is held at the app's frame for its whole life, passed down by
  context; a drawer holding its own lists fetches again on an open after the linger let them go
  ([apps.md](apps.md)).
- A page hold that walks levels (one hold per level, each from the last one's answer) adds a wave per level to every
  reload: keep chains out of page holds; hold page-wide objects there (the app tiles read only `Apps`, Pi and
  `DefaultApp`).

## A thing that goes away, optimistic UI

- A held thing can go away (deleted, unlinked, access withdrawn): its hold turns `unavailable` and `held` goes with
  it, so nothing of it shows; never read a member to find out ([plugins.md](plugins.md) §7, "References go away").
- **Optimistic UI:** page code never changes state. Changes come back from the server. To show a guess while a call
  runs, use React's `useOptimistic` over the read value: set the guess in `startTransition` before its first `await`,
  then `await action.run(call)`. It resolves once the call answered, after the answering host's commits reached the
  page (so the real value replaces the guess, never the old one); refused, the transition ends and React drops the
  guess, `action.error` saying why.
- **Guess only changes that match the real state once it arrives**, such as a field set, a rename or a removal. React
  keeps every guess until the last of overlapping transitions ends. The real row arrives earlier, so a guessed add
  shows twice until the last call ends. For an add, show `action.pending` instead. Where the page makes the id and
  sends it with the call, a reducer that skips a guess already in the rows avoids the double.
- **A call belongs to its object:** `useAction(of)` keeps `pending` and `error` for the object any snapshot of it
  names: `held`, `held.can.<tick>`, `held.plain`, or a spread copy (none: the component's own). A child that only calls
  methods takes the tick, never the whole `held` (`useAction(manage)`). A component shown for another target starts
  clean, and back on the first one (A, B, A) nothing of the earlier visit shows; a call of an earlier visit still
  answers its caller but never sets what shows now. A call that throws before its first `await` is a `failed` result
  too.
- **While a call is out, its object stays held:** leaving the screen, the linger and its cap never cancel it (a save
  waiting for a reconnect lands after its view is gone). Once it settled, the object lingers as any. Only for
  `useAction(of)`: pass the snapshot whose method the call runs (a component that saves for its parent takes it as
  `of: Owned`, `/v1/web`'s type of a snapshot). `useAction()` keeps nothing, also not an object its call closes over; it
  is for calls on no held object (a callback a parent hands down, a list's `more`, signing out).

```tsx
const action = useAction(held);
const [shown, hide] = useOptimistic(held.data.list.rows, (rows, note: NoteId) => rows.filter((row) => row.note !== note));
const remove = (note: NoteId) =>
	startTransition(async () => {
		hide(note); // before the first await
		// The row hides at the press, so its removal is the list's: a row's own action would go with it, and a refused
		// removal's words with it, when the row comes back as a new mount. `overlap`: another row's removal while one is
		// out goes too, and the hidden row can't be pressed twice. Refused: the row shows again, action.error says why.
		await action.overlap((ctx) => write.remove({ note }, ctx));
	});
```

### `run`, `overlap`, and one action per control

`run` takes one call at a time. A second call while one is out (a double press, two presses in one turn) answers
`{ kind: "busy" }` at once and runs nothing. Disabling a control on `action.pending` is for looks only; correctness
doesn't depend on it. A busy answer is reported once per visit (`reportWarning`, as a member read and never used is),
naming where `run` was called: `pi-roam: <caller>: run answered busy: a call of this visit was still out. A call meant
to overlap uses action.overlap.` A deliberate single write pressed twice says it once; a call meant to overlap written
with `run` shows at its first refusal. Tests fail on it unless they allow the page's warnings
([testing.md](testing.md)).

- **`run`, for a deliberate single write:** Save, Delete, Archive, Make, Remove, Sign out, Test. Pressed twice, it
  writes once. A tool limit is also a single write: `configure` commits one field without a request order. The row
  keeps showing the saved limit and holds the next pick until this one settles, without blocking other limits.
- **`overlap`, where each call counts or the latest wins:** a send while the one before is out (the composer), picks
  (a model, an order, Opens with, a location: the latest pick wins, as the person expects over a slow link), a search
  as the person types, a save as the person types, a mark that only rises, and an optimistic removal whose row hides
  at the press (above). It is never refused; a `run` while one is out is busy.
- **One action per independent control:** rows that stay on screen while their call is out call `useAction` in the
  row (each note's Edit and Delete, each failed folder's Retry), so one row's call never makes another busy. A control
  that must always go (Cancel beside an answer that's out) has its own action too.
- **`overlap` allows calls to overlap; it doesn't order them.** Where only the latest may count, say so: a guard by
  request on the page (each call takes a number; an answer of one that isn't the latest is dropped, its refusal too),
  an abort of the one before (a search), or an order on the server where the write itself checks something slow before
  it commits (backup's target: a pick checked after a newer one was saved is refused at its commit).

```tsx
// Wrong: one action for every row: Delete on B while A's removal is out answers busy, and B stays.
// (The pattern the notes plugin's list had; it is gone, taken over by Markdown documents.)
function Notes({ held }) {
	const action = useAction(held);
	return rows.map((note) => (
		<Row key={note.note} onRemove={() => action.run((ctx) => write.remove({ note: note.note }, ctx))} />
	));
}
// Right: each row runs its own calls (from the tick), and a double press on one row still removes once.
function Row({ note, write }: { note: Note; write: Write }) {
	const action = useAction(write);
	return <IconButton onClick={() => action.run((ctx) => write.remove({ note: note.note }, ctx))} />;
}
```

- **A search or preview where the latest input wins** runs through `overlap` and aborts the call out when the input
  changes (`withAbortSignal` inside the call, the abort in the effect's cleanup): the new search never waits on the old
  one, also where the old one ignores its abort, and the answer of an aborted one is dropped. Debounce stays in the
  effect.
- **An effect that calls** (an automatic answer, a write once something loads) keys on `action` and runs only while
  `!action.pending`, setting its "done" guard only for a call that ran (not `busy`): it runs once the call out ended.
- **A long-lived call** (a watch) never runs through an action that also serves the person's controls: it takes an
  action of its own.

## A plugin apply: the page mounted anew

At the end of each client reload of plugin scripts (Chord's `reloadState`: the page's client applying a changed script
set, its revision moving from applying to done; one whose setup fails too, and each of two in a row) the page's entry
mounts its whole UI anew, at once: the root under the host is keyed by the reloads that ended (`RemountAtApplies`,
`src/api/v1/web/remount.ts`; a component test's page mounts its content the same way). Nothing moves at a reload's start, nor
for an apply that leaves the page's scripts as they were (a server-only edit, a failed build). Every component, memo,
ref, effect and render closure made before the end goes with it, and so does whatever code of a replaced generation they
kept (another plugin's component in a memoized prop, a first render's callback): the old generation is collected without
any rule for it in plugin code ([plugins.md](plugins.md) §7).

A bound, not growth: an object a reload restarts whose successor goes live only after the reload ended (a slow
`self.open`) still contributes its old generation's entries when the page mounts anew, so that generation can stay until
the next client reload; with slow successors in two reloads in a row, that is a generation older than the previous one
(`test/remount-swap.test.tsx`).

What comes back, because it lives outside the components:
- **The address** and the page's history: nothing navigates (but for an open sheet stack's entry, below).
- **Held objects** (`useHeld`, `useThing`, the list hooks): a reference that was ready is given back by the old
  components and taken again by the new ones in the same commit, so their first render is ready with it, nothing is sent
  for it and nothing lingers. What a replaced facet holds anew, or a mount's own effects do, goes as at any mount.
- **Page slots** (drafts, folds, layouts) and Chord's page state.
- **Scroll positions**: the chrome keeps the main area's and its scrollers' per history entry (a transcript by the row
  at its top) and puts them back as at Back.
- Registries, the language and the person's preferences: they are the host's.

What is lost at that moment, by design: the focus and the caret, an open menu or popover, an open sheet stack (it closes
as its owner leaves, the page back on the entry under it, as Back closes it), a text selection, an IME composition under
way, a drag in progress, every component's own state (`useState`, `useRef`), and a page still drawn while the next
address loads (a reload ending during a navigation: the page shows as at its first address, no chrome until the next
page is decided). An iframe (an HTML widget) loads again, a terminal draws again from its stream. Keep what must survive
a reload in a page slot (a half-typed text is one).

## State that outlives a component: page slots

Two components of one view share state the React way: `useState` in their parent, passed down, or a context. State
that must outlive a component, across a plugin reload too (a draft, a fold, a layout), is a page slot: declared once,
data only (`SlotValue`: no functions, so what acts on it is a plain module function of the code running now), its value
per part (a session, a thing) kept by the base for the page's life.

```ts
// plugins/markdown-documents/editing.ts, document-view.tsx
// markdownDocumentsWeb = plugin("pi.markdown-documents"), `plugin` from "@earendil-works/pi-roam/v1/web" (not `/v1`'s)
export const DocumentEditing = markdownDocumentsWeb.pageSlot<boolean>("editing", {
	initial: false,
	stored: { version: 1, schema: bool() },
});
const [editing, setEditing] = usePageSlot(DocumentEditing, document); // useState's pair
slotOf(host, DocumentEditing, document).set(false); // the same outside React: read, set, subscribe, remove
```

- A primitive slot without `stored` names its type: `pageSlot<boolean | undefined>("fold", { initial: undefined })`.
- `stored` keeps it in browser storage too, per person and device: one record per part, read back through its schema
  or its own `parse` (another `version`, or a value refused, starts at `initial`), written through at each set; on a
  full storage the person's least recently used records go first; what never fits stays in page state. `remove`
  takes a part back to `initial` and removes its record (a target met denied).
- A stored part's record is read once the page knows its person (`Me`, which the chrome holds from its start and which
  answers after the page's first paint): a part nothing set yet answers `initial` until then, and its readers are told
  when the record comes in, once every waiting part is ready (so a reader may act on another part). The wait keeps
  the live parts' data: the latest stored version's values, a set or remove queued, written once the person is known,
  also if your plugin was removed meanwhile. It keeps no declaration or `parse` (the record is read through the
  declaration that reads the part next) and nothing of a version a newer stored version replaced, however long the
  person takes. A queued set never evicts a record being opened before others of its eviction class, and the page
  shows a record being opened that any write evicted. Something drawn in the page's first paint (the text size, the theme) can't wait for it:
  that stays outside slots (below). A value you copy out once (a snapshot taken as a list opens, the model picker's
  recent providers) is `initial` if taken that early; read it again at the next use rather than keeping the first copy.
  A `set` before then reads back at once and wins over the stored record; it answers `true`, meaning queued, not saved,
  with no later answer (`false` at once where storage is known absent): a caller that must know waits for the slot's
  `ready`.
- Before an effect sets a stored slot, wait for the **slot** to know the person (even `useMe` can answer a tick
  earlier), or the effect can overwrite the saved value with `initial`; a person's deliberate choice needn't wait.

  ```ts
  const mode = slotOf(useHost(), ChatModes, part);
  const ready = useSyncExternalStore(mode.subscribe, mode.ready);
  useEffect(() => { if (ready) mode.set(before => before ?? suggested); }, [ready, mode, suggested]);
  ```

  `ready()` is true at once for a plain slot, and for a stored slot once `Me` has answered the slot, even for an
  agent (no record) or when the value stays `initial`. A read then takes the record into account. If the screen
  waits for this, show a failed `Me` (`useHeld(Me, {}, ["me"])`) rather than leaving a loading screen up.
- A stored slot holds JSON (`StoredSlotValue`, and the compiler refuses `stored` for a slot whose whole type isn't
  one): `null` says absence, since a record can't hold `undefined`
  (`pageSlot<number | null>("width", { initial: null, stored: { version: 1, schema: nullable(num()) } })`).
- `stored: { …, evict: "last" }` is for the person's own words (the composer's draft, `transcript/draft.ts`): a full
  storage gives up such a record only once none of the person's other records is left. Layouts, widths and switches
  are cheap to lose; leave it out for them.
- A handle's `set` answers whether storage kept the value: `false` when the value lives in page state alone (storage
  refused, full or absent). Say so where losing it matters (the composer's "This draft can't be saved on this device").
  It is that set's answer: a record evicted later for another part's write tells no one (the page shows the value
  still; a page load finds it gone).
  `usePageSlot`'s setter is `useState`'s and answers nothing.
- A set is stored before the slot's readers are told, so a write a reader makes then is the one that stays.
- **Across a plugin reload:** a part's live value is bound to the slot's stored `version`, and declarations are
  ordered as made (a reload runs the plugin's code again, making newer ones). A newer declaration of the same version
  keeps it (a draft survives an apply); one of another version starts each part over from its record read with the new
  declaration, else `initial`, and every older declaration's handles read their own `initial` and write nothing from
  then on, also after a rollback to the old version; a declaration of another version older than the newest one met
  at the slot's version (used late, or a version a reload skipped) takes nothing back. A slot without `stored` keeps
  its value whatever the new code declares: change its shape under a new name.
- **Every piece of browser state is a page slot** (sizes, switches, things put off, recent choices, layouts, drafts),
  never `localStorage` of your own: a slot is per person, versioned, bounded and catches a full storage where it writes,
  never in your handler. Slots don't follow other tabs: a change in one tab shows in another from its next page load.
  Four things stay outside, by what they are:
  - the theme a page draws before its connection and `Me` answer (chrome's `remembered-theme.ts`) and the text size
    (chrome's `text-size.tsx`, its own key per browser, followed across tabs): both drawn in the page's first paint,
    before any person is known, so they are the origin's;
  - the main area's scroll positions per history entry (chrome's `entry-positions.ts`: the tab's `sessionStorage`, per
    tab);
  - the sign-in tokens (the base's and the sign-in plugin's).

## Lists on the page

The rules (whole or paged, no caps, `more`): [plugins.md](plugins.md) §7. On the page:

- Whole lists (`useThings`, `usePeople`, `useManagedThings`; the kit's `usePicker`) are sorted and filtered
  on the page (`compareNames`, `matchesWords`).
- A list across everything below a workspace (every document in a project) is a Selection, `useSelection`: recipe "I want
  every document in a project, with those of its sessions and the projects below it". `useThings` lists one workspace.
- Paged lists (`useArchived`, `useSelection`, a kind's `listOf`) answer `{ rows, moreAfter }`; More calls `more`.
- A list hook answers in a hold's words (`WholeHold`, `PagedHold`): `loading`, `unavailable` (`why`, a refusal's words
  where the host gave some), `failed` (`error`, its words in the reader's language) or `ready` with its `rows`;
  `useLocate(target)` the same, ready with where the target sits (`path`, `placement`, `row`). Draw `NotAvailable` (or
  `why`) for `unavailable` and `ErrorLine` for `failed` ("Holds").
- The paged World hooks (`useArchived`, `useSelection`) keep one list per screen: `screen` defaults to the history
  entry's key, so Back finds its ends; one that outlives navigation in an app names the app's screen
  (`useSelection(…, { workspace, screen: CodingApp })`). A kind's own `listOf` is a member its holder
  reads.
- **Names of ids a page keeps in its own rows** (a backup's sessions, a sidebar's places it doesn't list): one
  `useTargetNames({ workspaces, things })` over the rows' ids, never a `useWorkspace` or `useLocate` per row; pass each
  row its name as text, so a rename draws that row alone. A new array each render is fine (the hook compares the ids
  one by one). It holds chunks of up to 50 ids whose membership stays as ids come and go, and hands a changed chunk
  over make-before-break, so no name blinks while a list loads more or loses a row (target §14, "Names by id").

  ```tsx
  const names = useTargetNames({ workspaces: rows.map((row) => row.session) });
  <SessionLine name={names.workspaces.get(row.session)?.name} row={row} />; // undefined: loading, or not theirs to see
  ```
- **A row's `thing` is a plain `ThingId`:** a things list holds things of any kind, and `useThing` takes the kind's own
  id (`IdOf<typeof Kind>`), or `undefined`: narrow the row by its kind and hold it in the row's component.

  ```tsx
  const hold = useThing(DocumentKind, ws, idOf(DocumentKind, row), ["text"]); // another kind's row: nothing held
  ```

## Memo and keys

- Rows are `memo` components keyed by the row's id. The server keeps an unchanged row's object, so a note added
  renders one row, if the props are stable: callbacks built once (`useMemo`), never inline in the `map`; what a list's
  hooks answer (`useLinks()`, `useLinkHref()`, a token's implementation from `useComponent`) is one object while what
  it acts on stays, so rows may take it as it is.
- **The host keys every view by its target** (`thingPage`'s views and Settings parts, `HostedView`, the page's own
  view): a new target is a new mount, so a view's state never reaches the next target. Key a component of your own that
  shows one of several targets inside a view (a session's composer in a frame that switches sessions itself).
- No cross-tab machinery: out of scope.

## Identity

Every hook exported by `/v1/web`, `/v1/web/kit` and the built-in page contracts (`/v1/web/<plugin>`) answers the same
object, array or function while its inputs and what it tells are unchanged, and a new one when they change; a function
it answers (`more`, a setter, `open`) is one function for as long as what it acts on. So any answer may be a `useMemo`
or `useEffect` dependency or a `memo` component's prop: it runs again exactly when something changed. A hold's answer
and its `held` are new when its state, its grant or a member it reads changes, and only then. An object you pass in
counts by identity (a target, a filter's `kind`, `useMove`'s `moved`): keep it in a constant or a memo; ids, texts,
`params` and `read` count by value.

- **How Pi Roam keeps it.** A hook reading a hold or a list answers an answer built once per change at the source and
  shared by every reader: `answerCache` (`src/api/v1/web/answer-cache.ts`, the base's) builds a list's
  `{ kind: "ready", rows }` once per value the list tells, `held.ts` a `Held` once per reference, grant, read set and
  read values (`access.ts`). A hook composing several answers, or a component's own state, memoizes over them
  (`useMemo`, `useCallback`).
- **A hook or a context of your own** builds on those and memoizes what it composes; it never answers, or provides as
  a context's value, an object literal or an inline function made in render (a provider's value made afresh renders
  every reader with each render of the provider, and a reader reflecting it up loops the same way).

```tsx
// wrong: a new object every render; a memo or an effect keyed on it runs every render
function useBoard(workspace: WorkspaceId) {
	const documents = useThings(workspace, { kind: DocumentKind });
	const empty = documents.kind === "ready" && documents.rows.length === 0;
	return { documents, empty };
}
// right: one object per change of what it is made of (`documents` is one per change of the list)
function useBoard(workspace: WorkspaceId) {
	const documents = useThings(workspace, { kind: DocumentKind });
	const empty = documents.kind === "ready" && documents.rows.length === 0;
	return useMemo(() => ({ documents, empty }), [documents, empty]);
}
// a context's value alike
<Opener.Provider value={(place) => route.go({ kind: "start", place })}> // wrong: new each render
const open = useCallback((place: WorkspaceId) => route.go({ kind: "start", place }), [route]);
<Opener.Provider value={open}> // right
```

- **The loop it causes.** A value derived from an answer made afresh and handed up through an effect renders without
  end: the parent's update renders the child, which makes the answer again (about 57,000 renders a second, idle).

```tsx
const board = useBoard(workspace); // a new object each render
const summary = useMemo(() => ({ board }), [board]); // so a new summary each render
useEffect(() => setParentSummary(summary), [summary]); // the parent renders, the child again, without end
```

  Fix it in the hook (above), never by comparing in the effect.
- Every exported hook has a fixture in `test/plugins/hooks-probe/identity.tsx` (or an exemption naming why, in
  `test/hook-identity.test.ts`): a new hook without one fails that test.

## The look: Elanor, tokens, Max's specs

- Controls are Elanor's (`Button`, `IconButton`, `TextArea`, `Field`, `SideNavigation`, `Modal`, `Drawer`,
  `EmptyState`), never hand-rolled; menus and popovers are `/v1/web`'s wrappers of Elanor's (`Menu`, `ContextMenu`,
  `Popover`: "Commands and keys").
- The base's kit pieces (`/v1/web`, target §18) are the one look of their part; use them, never a copy: the settings
  rows (`RowList`, `ValueRow`, `PickRow`, `SwitchRow`, ...; a Settings part draws only these), a row's sheet
  (`RowSheet`), a question before an act (`ConfirmPopover` in place for a row's act, `ConfirmSheet` for an act with no
  row), the title row of a screen
  drawn in a pane (`TitleRow`), a picker's frame (`PickerShell`: a popover on a desktop, a sheet on a phone), the search
  above a list (`SearchField`), a refusal's line under its control (`ErrorLine`, `[data-error-line]`) and the neutral
  "Not available" (`NotAvailable`).
- A control of several parts (`ModelPicker`: the model and its thinking level) is a group, never put in a
  `Field.Root`: a field lends its one control its id and label, so both parts would be one "Model". `ModelPicker`
  draws its own `fieldset` named "Model" (`Group` in `plugins/providers/model-picker.tsx`). In a form it takes the
  field look, in a settings form `variant="rows"` (`plugins/coding/project-make.tsx`), in a toolbar `variant="ghost"`.
- Styles: a CSS module beside the component, Elanor's tokens only (`var(--semantic-color-text-secondary)`,
  `var(--semantic-dimension-space-gap-small)`, `--semantic-font-family-ui`/`-prose`), never a fixed colour or size.
  Safe areas with a fallback: `var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))`.
- **Colour tokens** (`--semantic-color-…`): the page serves the design's colours in hex (`#rrggbb`, or
  `#rrggbbaa` with an alpha) rather than `oklch()`, so Safari needn't convert them each time it paints text
  (`src/rgb-tokens.ts`). Use the token as a CSS colour, never parse its spelling. Both `color-mix()` and
  `oklch(from …)` take it as before. A gradient or transition between two hex colours can look different in
  the middle: the browser mixes them in sRGB by default. Name the space for a gradient where it matters
  (`linear-gradient(in oklab, var(--semantic-color-background-canvas), var(--semantic-color-text-link))`).
  A `color-mix(in oklch, …)` with a grey can also look different: the grey in hex carries no hue.
- **Every rule is tried on many elements.** A browser files a rule by the last part of its selector: a class, an
  attribute, a tag, and what names none (`.list > *`, `:is(h1, h2)`, `:where(.a, .b)`) it tries on every element it
  styles, and a throw through a conversation puts in 4,000 a second. Name a class there, or write `h1, h2` out. A
  `:has()` with a `+` or a `~` after it is worse: each element put in may have Safari ask all others again. Elanor's Prose
  has fourteen rules of both kinds in an `@scope`: in Safari the page writes them anew as it starts, each ending in a tag
  (`src/web/prose-rules.ts`).
- **Selection is off by default** (`src/web/reset.css`); fields and code (`pre`, `code`, `samp`, but not inside a link
  or a button) are selectable there. Content opts in in its own CSS module with both properties, as Safari (macOS and
  iOS) reads only the prefixed one. Set no cursor for it: the page keeps the initial `cursor: auto`, which shows the
  text cursor over selectable text only, so the cursor follows the opt-in (a `cursor: default` around content hides it):
  ```css
  .body {
  	-webkit-user-select: text;
  	user-select: text;
  }
  ```
  A control inside content that must not be copied turns selection off in its own module (the transcript's picture
  grid, a command's `$`). **New content text opts in in the change that adds it** (pinned by "selects what was said and
  answered…" in `plugins/transcript/test/transcript-view.test.ts`).
- **Select all takes a pane's region** (`data-selectable`): Cmd+A (Ctrl+A) outside a field selects the focused pane's
  selectable content alone, never the whole page, through the layout's Select all (`pi.layout.select-all`, target
  §21). A view marks the element holding what Select all should take with `data-selectable` (the transcript's rows,
  `list/plain-list.tsx`, the rows drawn; a document's version; a file viewer's text), the one region of its content a
  person would copy whole, its selection opted in as above. Each pane handles the command in its own scope while it
  holds a region (`SelectAllCommand`, `plugins/layout/pane-commands.tsx`), taking the region around the focus, else its
  first (a pane's body takes the focus from a press on nothing focusable); in a pane without one, and in a field, the
  key stays the browser's. A terminal's screen is no region: it selects as the terminal does.
- Design desktop and phone before building; Max's specs are the target:
  [Message](https://radius.earendil.com/artifact/01m8eyjht2e1d8anth59tfaf6c),
  [Chip](https://radius.earendil.com/artifact/01m8965m20evav64f0kaxyznek),
  [Composer](https://radius.earendil.com/artifact/01m873n1tje7cv76hke361t6z4),
  [Answer](https://radius.earendil.com/artifact/01m8ppc9jteg6s6m0mr56e3f0k),
  [Markdown](https://radius.earendil.com/artifact/01m8rjnxd8eges63p8jq86xx4v),
  [ImageGrid](https://radius.earendil.com/artifact/01m8eyjrjre2fv43hv68emv65z),
  [ImageViewer](https://radius.earendil.com/artifact/01m8eyjz1teahsx76b5v2ag5qb),
  [Math](https://radius.earendil.com/artifact/01m8ppcgtmeqbrh76kkw9jr6y6),
  [Diagram](https://radius.earendil.com/artifact/01m8rjp4b7eqrrnm1sn17gk1na),
  [Text reveal](https://radius.earendil.com/artifact/01m8rftzv7f6y8d4qr0y7sg74s),
  [Ticker](https://radius.earendil.com/artifact/01m8rx7vrqfsrsr1tawmy7khx1),
  [Marker](https://radius.earendil.com/artifact/01m8s6qjdhfmcrpvreeg5vrz51),
  [Transcript](https://radius.earendil.com/artifact/01m987bf1afxj88zqbbexn6k25), and for views and panes,
  [Views and the pane grid](https://radius.earendil.com/artifact/01m8mankstfk3txxsta8x0175c).

## Phone and desktop

- **The window's top row is the chrome's title bar** (`plugins/chrome/title-bar.tsx`), one per window. In the macOS and
  Windows apps it sits beside the window's controls; in a browser it is an ordinary top row. It holds the chrome's end
  items, the same for every app: the owner's Plugins link, the connection while not connected, the account (a menu in
  the shared phone bar). The Plugins link shows the current status with its icon and label on desktop, just the icon
  on phones with a count for updates and changes (9+ above nine). The full status always names the link. The page's
  connection is informational: an amber syncing cloud while connecting, a red crossed-out cloud while offline, and
  nothing while connected. The desktop also shows the localized label. Both layouts keep one polite live region
  mounted, empty while connected, so the first disconnect and subsequent changes can be announced. No π, no app
  switcher, no app's or screen's name: the bar names nothing itself (an app's own rail says where the page is; apps are
  switched from the main area, ⌘K's Switch app and the host's Back and Forward). Never draw a bar of your own. A control
  that must stay in reach while the main area changes (the coding app's ☰ on a phone, where its rail has no room) goes
  in a `TitleBarItem { children }` of its own (`/v1/web/chrome`), at the bar's start. A screen that nothing else names
  where the reader can see it (the coding app's session while its rail is out of view: a phone, a collapsed sidebar)
  names itself with `TitleBarTitle { title, subtitle?, icon? }` after the items. The title truncates in the room the
  items leave. On a standalone phone the bar shows `subtitle / title` on one line. The subtitle takes at most a third
  of that room. At 11rem or less it disappears with the slash. Below 4rem only the icon remains, so an active session
  keeps its status mark. Other bars show no subtitle, the title alone centred on the bar; a separate one drops the icon
  below 8rem and hides the whole title below 4rem. In a shared desktop row the title takes its content's width up to
  eight large control heights (20rem) and truncates without either cutoff. The latest
  mounted title shows; with none the bar has no title. Both items and titles render where you declare them, so they
  keep your context. The bar shows the items in tree order, your frame's before
  your screen's; what doesn't fit folds into ⋯ from the end, the deepest and last declared first, at both widths: no
  width checks of your own. Several controls share an item only when they must stay together (they fold as one). Inside
  a hosted view an item or a title renders nothing. Otherwise a screen names itself in its content where it needs a
  name (a Settings face's own head). Everything else is content below the bar, clear of the window's controls (recipes.md, "I want a control in
  the window's title bar"). **A control on every page** (a font switcher, a status of your plugin's) is a `TitleBarItem`
  your page hold renders (`pageHold`, "The first wave"): the frame renders the page's holds inside the bar's state after
  the app and its screen, so the item shows in the bar wherever the page is, after the app's and the screen's items, and
  folds into ⋯ first. Never portal into the bar's markup yourself: its elements are the chrome's and change. The bar's
  look is a token over its model (`TitleBarView`, `/v1/web/chrome`; [apps.md](apps.md) "The chrome around an app"): a
  replacement places the items by their `id` (`<TitleBarItem id="acme.fonts">`), drops the account or the title.

  ```tsx
  import { defineFacet } from "@earendil-works/pi-roam/v1";
  import { pageHold } from "@earendil-works/pi-roam/v1/web";
  import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";

  function FontHold() {
  	return (
  		<TitleBarItem>
  			<FontMenu />
  		</TitleBarItem>
  	);
  }
  // web.tsx
  export default defineFacet((_host, self) => pageHold(self, FontHold));
  ```

  **An app may share the row** (`appView`'s `extendIntoTitleBar: true`, [apps.md](apps.md) "The chrome around an app"): on a
  desktop in a browser or the Radius shell, while the view has not failed, the bar draws no row of its own and
  lies over the app's top, the page's items, its title and the chrome's end items packed at the row's right end; the
  main area starts at the row's top, and the app draws the row. The bar takes presses only on its slots: a press
  anywhere else in the row reaches the app. On phones, in the macOS and Windows apps (even in full screen) and
  when a view fails, the bar stays above the main area. An app
  that fills its view with one component (a game) gets nothing new and keeps `useChrome(visible)`; one with panes
  decides what lies under the row. The coding app shares the row: a session's top bands of tabs go up into it
  (`extendIntoTitleBar`, below). Other screens keep its room empty (`plugins/coding/app-frame.tsx`, `TitleRowSpacer`). The
  sidebar does too, except in a browser when the row is free across the sidebar's full width.

  The bar is on the page's `canvas` with a `border-secondary` hairline at its foot, as Elanor's top navigation; an app's
  own frame around its content (the coding app's rail) is `canvas` too, parted from the content by hairlines, as
  Elanor's `Layout` and `Sidebar` are; what is selected in it takes Elanor's ghost fills (the rail's selected row). A
  band of pane tabs sits on `surface`. Each tab has `border-secondary` hairlines at its top and end. The group
  divider marks the start. The tab in use takes the content's `canvas`; only in the focused group does its top
  line take `fill-selected`. In forced colours only the tab in use keeps its top line.
- **The window's zones**, in an app's window (the host bridge's `--titlebar-area-*` and `--safe-area-inset-*`):
  backgrounds reach the window's edges; the title bar lies in the titlebar area; content stays in the safe area. A
  panel of your own that reaches the window's top (a drawer, a sheet) keeps its content below
  `max(var(--safe-area-inset-top, 0px), calc(var(--titlebar-area-y, 0px) + var(--titlebar-area-height, 0px)))`, so
  the window's buttons never cover it (`plugins/things/sheet-frame.module.css`, the coding app's `.drawer`). The
  Radius shell reports the usable span and height of its bar (`titlebarArea`), normally 44px on desktop and 48px
  on phones. On desktop the page follows the host's Radius mark, machine switcher and Home. On phones the bridge
  gives the chrome space before the switcher (`HostPhoneRail`). The bar omits its title and offers Home and
  Profile in a menu on the right, before the Radius mark. When `useSharedPhoneBar()` is true, Coding uses
  `usePhoneNavigation` (`/v1/web/chrome`) to give the bar its rail button and the menu its Inbox row.
  On a page without a rail button, ⋯ uses that left slot when items fold, keeping the menu clear.
  The menu and sidebar buttons match the host's 32px controls.
  If the items (or ⋯) and the status icons can't fit beside the menu, they use a second row below the host controls.
  Both drawers and their backdrops start below the host's top inset. A view whose foot keeps its own room to the
  window's bottom edge marks that element `data-main-foot`, and the chrome's main area leaves out its bottom
  padding while it holds one, so the two never add up (`plugins/chrome/frame.module.css`; the transcript's
  `TranscriptDock`). In a session's pane such a view gets no inset at all: it fills the pane to its edges (an HTML
  widget's frame, `plugins/html-widgets/widget-view.tsx`).

  **The row an app shares** is as tall as a large control in a browser (40 px by default). In the Radius shell it
  uses the reported desktop titlebar height, or the bar's usual height if the shell reports zero. What is taken in
  it is the union of its **regions**: the host's (everything outside the titlebar area's span), the chrome's (its
  slots at the row's right end, in either writing direction: the page's items, its title, the statuses and the
  account) and any control an app's shell puts in the row. The row's **free space** is the row less its regions: the
  only place for the app's controls. Read it with `useTitleRow()` (`/v1/web/chrome`): `free()` the free spans now, in
  the viewport's pixels, left to right; `watch(changed)` to hear when the host moves the titlebar area, the row or a
  region resizes, or a region comes or goes; `null` where no app shares the row (a phone, a bar of the chrome's own,
  a failed view). A control of your own in the row is a region: `useTitleRowRegion(element)` while it is mounted,
  so the free space keeps out of it. For example, give the wrapper the class your shell uses to position
  the controls in the row:

  ```tsx
  import { useTitleRowRegion } from "@earendil-works/pi-roam/v1/web/chrome";
  import { type ReactNode, useState } from "react";

  function RowControls({ className, children }: { className: string; children: ReactNode }) {
    const [element, setElement] = useState<HTMLDivElement | null>(null);
    useTitleRowRegion(element);
    return <div className={className} ref={setElement}>{children}</div>;
  }
  ```

  Never subtract the chrome's items yourself: they are regions, measured. The row's height is the frame's
  `--title-row-block-size`, set on its root in that form only: read it with the fallback that gives the look below a
  bar (`block-size: var(--title-row-block-size, 0px)` for a room kept empty), so the same element is right on a phone
  and under a bar. The window drags only from what the app marks: `--app-region: drag` on an element of its own in the
  row (it inherits: on a screen's root it would make the content drag), `no-drag` on a part of a control that isn't
  the button or link itself (a tab's whole shape) (`plugins/coding/coding.module.css`, `.titleRow`;
  `plugins/layout/tab-bar.module.css`).
- **The viewport picks the form**: `useNarrowViewport()`, below 48rem, a media query known before the first render.
  Never measure a container for it: a narrow desktop pane shows the desktop form, and a look that follows the pane
  uses `@container` (each pane's body is a query container).
- **The main area scrolls, never the document** (`plugins/chrome/frame.module.css`): a view sits in a scroller from the
  bar's end to the window's (padded as the bar is, but for an app, which insets what it draws itself:
  [apps.md](apps.md); an app sharing the row gets it from the row's top, under the bar's items), so its
  sticky elements stick at the main area's top inset (one padding below the bar, none in an app) and what it positions
  absolutely scrolls with it. The view's root is a flex item of the main area, a column of the window's height below
  the bar: `flex: 1; min-block-size: 0` fills it (`plugins/coding/coding.module.css`'s `.app`);
  never compute a height from the window's (`100dvh` less a bar's guess misses an app's titlebar area). Read a
  scroller's own position, never `scrollY` or the window's `scroll` event. The chrome keeps the main area's position per
  history entry, also over a reload (`plugins/chrome/entry-scroll.ts`), and gives it the focus when the page arrives
  with nothing focused, so the keyboard's scrolling keys scroll it (a screen reader announces the main landmark then); a
  view that focuses a control of its own keeps that focus. A view that scrolls the main area itself (`scrollIntoView`)
  ends the chrome's restore of it, and so does content that has not grown for 500 ms (`plugins/chrome/restore.ts`): a
  view whose content arrives later than that after its last growth lands short of the position on Back. A whole-page
  view (`area: "page"`) gets the window from the titlebar area's top and no scroller: a view that needs to scroll makes
  its own pane, clear of the titlebar area and the corner button. The trade-off on iOS Safari, where both follow the
  document's scrolling: as the document doesn't scroll, the browser's toolbar doesn't shrink as a page scrolls, and a
  tap on the status bar doesn't scroll to the top (a session's transcript, which scrolls in its own scroller, is so
  either way).
- **Back keeps your own scrollers too** (`plugins/chrome/scrollers.ts`): every element inside the main area that scrolls
  (a pane's `overflow: auto`, an app's screen below its header, a list) keeps its position per history entry as the main
  area does, also over a reload, though the screen Back returns to is drawn anew. You do nothing for it: the chrome
  hears every scroll inside the main area and knows the element by its place in the tree (from the main area down, each
  element's tag, its `class` and its index among siblings with both), puts it back once an element at that place is
  drawn, however late its screen draws it (until the person acts on the main area or the page moves on), and again as
  its content grows, by the main area's rules above (500 ms of quiet, the person's act or another scroll ends it). So
  draw the same tree at the same entry: a scroller whose ancestors' classes changed (a state class on a wrapper) or that
  sits among a varying number of like siblings is not found and starts at its start. Keep state in data attributes, not
  classes, on a scroller's ancestors. A scroller left at its content's end is put at its end, where it is then (in a `flex-direction: column-reverse` scroller the end is position 0); one that follows its end itself (a transcript) marks itself `data-follows-end`, and is only told so for a frame (`data-restoring="end"`): it owns its position and puts itself there, unless a message it reveals for this visit takes the place (followed by the chrome as its content grows, a running turn would keep it restoring). A
  scroller in a sheet or a popup (a portal outside the main area) is not kept: Back closes it.
- **A list keeps its reader's row, not the pixel**: rows whose heights may come out otherwise when the list is drawn
  again (a list's rows drawn anew, or loaded anew) carry `data-scroll-anchor="<a key stable for
  the row>"`. The chrome keeps the rows the scroller showed with their offsets, and on Back puts the first of them drawn
  at its offset again, however the rows above it measure now. A list that places itself must do two more things (the
  transcript's list, `plugins/transcript/list/plain-list.tsx`, does both). First, yield while the chrome puts it back:
  the scroller carries `data-restoring` meanwhile (`"end"` while it goes to its end, which such a list follows anyway);
  otherwise it neither follows its end nor keeps its rows in place by hand, and a scroll then is the reader's place, not
  one to undo. Second, bring in the row it is put back by: while none of the rows is drawn, or too little above the first
  that is, the scroller carries `data-scroll-wanted="<key>"` (the first row it showed). The list loads until that row is among its rows (earlier pages
  one after another), then sets `data-scroll-wanted-at` on the scroller to where the row's top lies in its content (in
  pixels as `scrollTop` counts: from the content's top, or from its end, negative, in a `column-reverse` scroller), again as its layout changes, and drops it once
  `data-scroll-wanted` goes. The chrome scrolls there, so the list draws the row, and then places the row at its offset.
  Without an answer the chrome scrolls to the pixel position on the way, and a row not loaded leaves the list there.
- Sheets draw in `SheetFrame { title: string, onClose, children }` (modal from 48rem, full-screen drawer below); every
  dismissal calls `onClose`, which is your `sheet.close()`. The full-screen phone frame's `[data-sheet-close]` is a
  labeled Close button (`plugins/things/sheet-frame.tsx`). A phone sheet only as tall as its content uses Elanor's
  `Drawer` with `Drawer.Backdrop` and a drag handle. Use `useSheet` for Back and let the drawer handle outside presses,
  swipes, Escape and focus (`plugins/things/row-sheet.tsx`). For form fields wrap the portal in
  `Drawer.VirtualKeyboardProvider`, but on Android (ERNDL-1987), and keep the drawer above the keyboard
  (`plugins/home/act.tsx`).
- **A question before an act**: a row's act asks in place, `ConfirmPopover {
  trigger, title, text, act, onConfirm, data? }`, a popover beside the row's act button (`trigger`) at its start, at
  every width, so it covers its own row's words and never another row's act (`plugins/things/confirm-popover.tsx`; a
  sign-in's Sign out, `plugins/chrome/me-sign-ins.tsx`). Closing the question returns focus without running the
  trigger's own Base UI focus handlers: its tooltip stays closed, so the next Escape reaches the surrounding dialog.
  Tab and hover still open the tooltip. Where the act takes the row away, its owner moves the focus on (the next
  row's act, else a heading) and the popover leaves it there. An act with no row to anchor to (Restart server from
  the command menu) asks in
  `ConfirmSheet { title, text, act, danger?, onConfirm, onClose }`, rendered while it asks (it opens as it mounts, its
  own history entry; `plugins/things/row-sheet.tsx`). Both: Cancel `[data-things-confirm-cancel]`, the act
  `[data-things-confirm-go]`, a refusal inside, only the act's outcome closing it while it is out, Back aborting its
  context.
- **Phone touch targets** measure at least 24 × 24 CSS px. For icon-only buttons, the maximum is 32 × 32 CSS px
  at the default text size. The target includes any invisible area that responds to a tap.
- The standalone phone bar's account link centres a 28 px initial (`PersonInitial` with `size="small"`) in a
  44 px minimum target.
- Elanor's `Dropdown` and `SearchableDropdown` keep their 32 px trigger and row heights.
- For short, fixed choices that should stay in the current surface (a tool's limit inside a Settings drawer),
  use `<PickRow presentation="dropdown" … />`. Its checked list opens beside the value at both widths, without
  another phone sheet. For a single write, `pending` prevents another pick without unmounting the focused
  trigger. Omit `onPick` for a plain value.
  Without `presentation`, the row still opens a desktop menu or a phone sheet.
- The coding app's phone session strip matches the desktop tab height of 36 px by default.
  Each view tab fits its label up to the strip's width limit. It reserves the close button's space even when
  inactive, so a second tap cannot land on a neighbouring tab. Its × and + buttons keep Elanor's own sizes.
  The + drawer uses the same `RowSheet` as New's ⋯ menu. Side entries and unopened session things share one
  scrolling `RowList` of `ChoiceRow`s.
  The ⋯ opens `PaneTabMenu` in the same `RowSheet`. Its `ChoiceRow` list scrolls independently so the header and
  `ActionRow` close commands stay in reach. The current choice opens in view.
  A tab with items of plugins (`TabMenuActions`) has a ⋯ on its row, which turns the sheet to that tab's page: an
  arrow back in the icon's place, the items, Close. The page keeps the list's height.
- **A sheet with pages is one sheet** (the add sheet's steps, a tab's page under ⋯, the person's settings on a phone): its
  pages are its own state, never a second sheet over the first, and turning them moves no history, so the browser's Back
  closes the whole sheet at any page. A deeper page goes back by an arrow at its start (`RowSheet`'s `back`).
- A sheet shown at one width only (a phone drawer) is closed with `sheet.close()` when the viewport crosses, so no
  invisible sheet keeps a history entry (`plugins/coding/app-frame.tsx`).
- **A modal route draws its own frame by the viewport** ("Modal routes" below): the person's own
  (`plugins/chrome/me-modal-route.tsx`) is a modal from 48rem (the person as its head, the groups of sections in
  Elanor's `SideNavigation` (`Group`, `GroupLabel`) at its start, Sign out at its foot over a hairline, the chosen
  section beside it under a one-line head, one size whatever the section: as wide as Elanor's sidebar beside a medium
  content column (`--semantic-dimension-size-sidebar` and `-max-width-content-medium`, 48rem, with the section's
  insets: about 66rem) and 44rem tall, never wider than the viewport's padding leaves nor taller than the window less
  its margins, so a section's rows and the keys editor's commands have room; the section scrolls with
  its foot fading out (Elanor's scroll-area fade depth, as much room at its end), so a row the edge cuts reads as more
  to scroll to; the chosen section's link is the popup's `initialFocus`; a nested sheet's `[data-nested-dialog-open]` dims it with
  `--semantic-color-background-scrim`) and a sheet at the window's height below (`Drawer`, in pages: the head, the
  groups as rows and Sign out below them, then a section with Back at its bar's start, its title centred, the close
  button at the end, both 48 px targets, the bar clear of the window's controls as a `SheetFrame`'s drawer). A width
  crossing 48rem swaps one for the other: its piece (the section) is in the address and stays; what it drew inside
  goes with the frame it drew it in (a sign-in's open question closes, a section's scroll starts at the top).
- **The person's settings draw the kit's rows**, as a Settings face does (Mario, 2026-12-20: one look for both): each
  group of a section is a `RowList` under its `RowHeading`. A preference's component draws its whole row from the
  row's title and line (`PreferenceControlProps`: `label`, `description`); a choice among values is `PreferenceChoice`
  (a `PickRow`: a menu on a wide viewport, a small sheet on a phone, `/v1/web/preferences`), its refusal under the row.
  The profile's role and groups are `ValueRow`s, its name an Elanor `Input` at a `ValueRow`'s end (`control`), saved
  as it is left; a row a plugin adds to the profile (`profileRow`, `/v1/web/preferences`: a linked account's) draws
  itself as a `ValueRow` or nothing. A sign-in is a `ValueRow` with its facts as its line and its
  Sign out at its end. An editor too big for a row is a section of its own (`preferenceSection`, the keys editor's):
  target §16.
- Panes: `PaneLayout` (splits and tabs on a desktop, chips on a phone), a host's grid in a stored page slot of its own
  (`parsePaneTree` reads it back). Hand the layout your whole tree and the panes you have (it hides the rest, never
  filter the tree) and apply each edit it hands to your tree as it is then: `onChange={(edit) => setTree((now) =>
  applyPaneEdit(now, edit))}` (`usePageSlot`'s setter takes an updater, as React state's); a host writing its grid from
  elsewhere too applies the edit to its own latest value (`plugins/coding/area-moves.ts`) (target §21, "The pane grid").
  A view that should start where its pane's first tab's content does (its icon, else its title) pads by the grid's
  `--pane-inset` (each group sets it), with a fallback for when it shows outside a grid: `padding-inline:
  var(--pane-inset, <its own inset>)`
  (`plugins/coding/coding.module.css`, `.areaView`). On a phone the coding app's session area draws a view to its
  edges (no inset of its own, whatever draws its tabs): a view keeps the room its content needs itself (the File
  pane's text and foot, Session Info's rows).
  In an app sharing the row, the page's top view uses `<PaneLayout extendIntoTitleBar />` at the window's
  top (the coding app's session screen). On a desktop the grid's composition (its splits and groups) lies below the
  row, the row above it empty and dragging the window, and one decision holds for the whole composition: its tabs go
  **up** or stay **down**. Up only if the row fits the tab height at the current text size and has a continuous
  free span above each top group at least five large controls wide (200 CSS px minimum). The top bands then
  fill the row over their groups (their background from the row's top to its bottom
  edge, where every top group's content starts). The tabs stand at the bottom. In a browser the band's ⋯ centres
  on the whole row like the account; other controls centre on the tabs.
  Each band's tabs and controls keep in the widest free span over its group. Tabs scroll there (a fade where
  one is cut). The ⋯ lists all tabs in that group, then the shown one's actions, under its name where
  plugins have items for it. The window drags from the band's empty parts, never from a tab.
  Down, each band stays in its group. If even the controls alone don't fit, the band scrolls sideways to keep
  them reachable. Never one band up and another down, and the decision
  reads only geometry (the window, the splits, the rail, the regions), never the tabs: adding a tab never moves the
  bands down. A pane's body takes the row's height away, so a grid or a screen nested in a pane never reads it
  (target §21, "The pane grid").
  A group's band and its tabs are tokens over a model the grid gives (`PaneTabBar`, `PaneTab`, `/v1/web/layout`): a
  replacement spreads the model's `band` on its root and each tab's `mark` on the tab's, and the drags, drops and title
  row keep working (target-api §21, "The pane grid").
  A pane whose view keeps mounted (a kind's view declaring `keepMounted`) is handed with `keepMounted: true`: while
  another pane shows, the layout keeps its content where it is, hidden, instead of unmounting it (a hidden pane takes
  another class than the shown one, so the chrome's scroll keeping finds the shown pane's scrollers where it left them).

## Installable and offline

The page is an app a phone or a desktop installs, and it starts without the network (target-api §21, "The chrome").
The base does all of it; a plugin does nothing for it. An app of a plugin's own beside it is a recipe: "I want my
plugin to be an app on a phone, beside Pi" ([recipes.md](recipes.md)).

| What | Where |
| --- | --- |
| the manifest, the Pi mark's icons, the service worker | `src/web/public/`, served to anyone by `src/installable.ts` (a home screen fetches them without the page's sign-in) |
| the head's manifest, icons and bar colours | `INSTALLABLE_HEAD`, in `pageHtml` (`src/server.ts`) |
| the CSP letting the page load the manifest and register the worker | `INSTALLABLE_CSP` (`manifest-src`, `worker-src`), the base's page facet |
| the registration | `src/web/page.tsx` |
| the prefix the installed app lives under on Android | `APP_PREFIX`, `APP_PATHS` (`src/api/v1/shared/app-prefix.ts`): the server's `mirror` (`src/server.ts`), the head's `INSTALLABLE_SCRIPT`, `src/api/v1/web/app-address.ts`, the worker's `takenForApp` |

**On Android the installed app lives under `/pwa/`; everywhere else it is the whole Pi.** An app's scope is one prefix.
Chrome on Android offers no install for a page under an installed app's scope, and shows a bar with the address for a
load outside it. With the scope `/` no plugin could have an app of its own on a phone that has Pi's; with a narrower one
(`/w/`) Pi's other pages and the plugins' would show the bar. Safari and Firefox have no such rule, and their
worker could not keep a window under a prefix (they don't tell it which page a load comes from). Chrome on a desktop offers no install for such a page by itself either while Pi's app is installed (its
prompt asks for the scope too, measured in 161), but it installs one a person asks for, as it did before; it shows no
bar that would need the prefix, so it stays as it was. So they all get the manifest with `start_url` and `scope` `/`, and
no address, load or history of theirs is another for what follows. On Android:

- **The manifest** is `/manifest-android.webmanifest`: the same app (`id` `/`, so a phone that has it updates it), its
  `start_url` and `scope` `/pwa/`. A script in the head points the page's link at it before the browser reads it
  (`INSTALLABLE_SCRIPT`), by the browser alone (`CHROMIUM_ON_ANDROID`); the page itself is one for every browser. It knows
  Chrome on Android also with "Desktop site" on, where the browser says it runs on Linux: otherwise the app would move to
  the other scope and back with that switch. The worker's own `navigator` says Android in both.
- **The server answers the page's and the plugins' paths under `/pwa` too**, `/pwa/x/<plugin>/…` as `/x/<plugin>/…`. Chord
  takes the prefix off before admission (`mirror`, Chord's design §23), so no route, wrap or check by path sees it; a
  redirect to such a path answers under it. **Everything else has one address:** the base's routes (`/_pi-roam/`, `/_p4/`),
  the link and the page's code (`/chord`, `/_chord/`), the files. `/pwa/_pi-roam/…`, in any spelling, is an address the
  page finds nothing at. That is what keeps the checks by path true that refuse a link to a sign-in or an invite: a deep
  link's at the server (`pageRoute`, `src/things/pi-relays.ts`) and in the Mac app (`DeepLink.checkRoute`), the route
  either desktop app loads again after a sign-in (`PageRoute.isRoute`; `WindowMachine.Known` with
  `PageSignIn.OwnPrefixes`; the host bridge's `known` in `spec/reference-window.ts`), the one Radius's shell asks for
  after a sign-in (`plugins/sign-in/relayed.ts`), and what Radius lets a joiner ask (`#markOf`,
  `plugins/radius/remote-link.ts`: the path as sent, so nothing under `/pwa`). A path added to `APP_PATHS` gets a second
  address in all of them.
- **Only the app's window writes the prefix.** A document that loaded under it, in an app's window on Android and no
  frame, writes its history under it (`writtenPrefix`). A tab at such an address writes the page's own, as does an app on
  another system, so a link with the prefix heals; so does any app's window on Android that started outside it (an app of
  a plugin's that shows Pi's page). An address the server doesn't answer under the prefix (`/pwa/_pi-roam/…`) stays as it
  is: the page reads the same list (`pageAddress`, `APP_PATHS`). Whatever reads the address reads it without the prefix
  (`currentAddress`, `useRoute`, what a `Replacement` is told), and links are written without it, so a copied link is
  everyone's. Where a plugin's code read `location` itself and hands that on, the prefix is taken off too (`navigate`,
  `redirect`, `routeOf`, a link's `href`).
- **The worker keeps the window there.** A top-level load of an app page or a plugin's, made by a page under the prefix,
  is answered with a redirect under it (307: the method and the body stay), so a plugin's page with absolute links,
  forms and `location.assign` stays in the window. What leaves it, and shows the bar: Back to a plugin's page from
  another site, a `history.pushState` to an address outside the prefix once Android ends the app, and the sign-in's
  pages until the sign-in leads back. A new window (`target="_blank"`, `window.open`) has the bar in any installed app,
  whatever its scope.
- **A link in another app** opens Pi's app though it names no prefix: once the app started in that browser, the worker
  redirects an app page asked for from outside Pi under the prefix, and Chrome (158 and newer) opens the app for it. An
  older Chrome, or one whose app was removed, shows a tab, where the page takes the prefix off again; a reload of that
  tab is redirected again, so it loses what its history entry held (an open sheet, a list's end). A link on another site,
  followed in a tab, stays in the tab, as it did with the scope `/`. A plugin's `/x/…` is never redirected from outside:
  an app of its own may start there.
- **Notifications** go by the scope of the worker that shows them: one registered under `/x/<plugin>/` is outside the app,
  so they are Chrome's (none where Android doesn't allow Chrome to notify), and `clients.openWindow` of an address without
  the prefix opens a tab, which the worker's redirect doesn't turn into the app (measured in 149 and 159). A worker
  registered under `/pwa/x/<plugin>/` is the app's. Pi's page shows none of its own. In a tab beside the installed app
  Chrome denies the permission unasked.
- **A tab on Android** has its page's loads of app pages and plugins' pages answered through the worker, which passes them
  on: a plugin's route sees `Sec-Fetch-Dest: empty` and no `Sec-Fetch-User` for them, as for an app Chrome launches.

The worker (`src/web/public/sw.js`) takes the base bundle's file as its version marker and has a rule for the
stylesheets and fonts the page links outside the bundle. What it keeps, by request:

| Request | Rule |
| --- | --- |
| a top-level navigation to an app address: `/`, `/-/…`, `/w/<id>/…`, an arrival address `/at/w/<id>…`, as `routeOf` reads them (paths only: a modal route rides in the query); on Android each under `/pwa` too | the network; the kept page when it fails or has not answered in 3 s. Only an ok, basic HTML page naming its base bundle is kept, with the web surface's files it names: one page, the same at every address. A framed page (in the Radius shell's frame) is the network's |
| `/_chord/web/…` but the base hash | the cache, then the network (kept in the kept page's version's cache): named by content, never stale. The newest two base versions are kept |
| `/tokens.css?v=…`, `/fonts/…` | the network, the last copy kept in the shell cache (a failed write changes no answer); that copy when the network fails. The install keeps the stylesheets the page links (each settled on its own: a failed one, or a failed page file, ends no wait for the others), so one visit starts offline with its colours and layout; a font file is kept once a page loaded it through the worker, from the second load on |
| everything else: `/_pi-roam/…` (and the old `/_p4/…`), a plugin's `/x/…`, `/_chord/web/base`, non-GET, other origins | the network, untouched (on Android a plugin's page loaded by a page: above) |

The browser keeps the tokens for a day. The page links `/tokens.css?v=<hash>` (`pageStylesheets` in
`src/server.ts`): the hash changes with the served file, so an update gets its own colours at once. The worker keeps
one copy for offline use, answering even a request for another version with it. An old page's plain `/tokens.css`
never replaces a versioned copy.

No data is kept: offline, the page starts from the worker, its holds wait, and the chrome's connection says offline.
A plugin's web script and assets, and a lazy chunk of the base, are kept as the page loads them (content-named): a
chunk the page never loaded online is not there offline. A changed worker reaches the
browser with the next page (`/sw.js` is `no-cache`); a new base reaches it through the page's check of the base
hash, which reloads it. Behind a proxy that asks for credentials, let the installable files through: Chrome fetches the
manifest without them, and iOS fetches the touch icon on its own. A proxy whose rules go by path applies those
for an app page or a plugin's to `/pwa/…` too (Pi Roam's `README.md`).

## On a device's home screen

**Your settings** and Global's Settings offer to put Pi on the device they show on: "Add to home screen" on a phone, "Open
Pi as an app" on a computer (the section `pi-this-device` of the person's own modal route, `plugins/chrome/me-this-device.tsx`;
which one, or none: `useDeviceWay`, `/v1/web/chrome`). None where Pi is no tab of a browser: an app's window, a frame, a
host that keeps the sign-in (the macOS and Windows apps, the Radius shell). Nor in a browser that can't: Firefox on a
computer, and Safari on a Mac, as an app it adds to the Dock gets the page's cookies and not its `localStorage`, where the
sign-in is, so it would open signed out.

| Device | What the section does |
| --- | --- |
| Android; Chrome and Edge on a computer | a button opens the browser's own prompt. The browser offers it once, early (`beforeinstallprompt`), so a head script keeps it (`plugins/chrome/install-prompt-head.ts`); without one, a line says where the browser's menu has it. The app shares the browser's storage: it is signed in |
| iPhone, iPad | a button to the page with the steps, below |

**An iPhone's icon signs itself in.** iOS gives each icon storage of its own, so Pi opened from one is signed in as nobody,
and a sign-in link opens in Safari. So the icon's address carries a one-time secret, its **start**:

1. The page with the steps (`/_pi-roam/sign-in/home-screen/`, `plugins/sign-in/home-screen-page.ts`) runs where the person
   is signed in. At their press it asks for a start with that sign-in and makes a manifest on the phone, Pi's own with
   `start_url` `/#home-screen=<secret>`, as a `data:` address. It is a page of its own because Safari reads a page's manifest
   once, as its link is parsed.
2. The icon opens that address every time. The first script of every page's head (`src/home-screen-head.ts`, the base's)
   takes the secret out of the address before any plugin's script runs. Signed in, Pi opens, also offline.
3. Without a sign-in it goes on to `…/home-screen/open`, which redeems the start, in an icon alone, and opens Pi. A start
   that is used, a day old, or whose maker was signed out signs in nobody, and an icon added without the steps has none:
   Pi's page then says signed out (`src/web/signed-out.tsx`) to add Pi again from Safari, with a button there
   (`x-safari-https:`). The plugins' `signedOut` head scripts run on it as on any signed-out page.

An app of a plugin's own on a phone is none of Pi's icons, which open at `/` alone: signed out it says what any page does.
What a start may do is the sign-in plugin's ("Rules" in its README).

## Back and history

- **Only the history owner moves the history** (`page-history.ts`). Page code uses `navigate(path)` (a step),
  `redirect(path)` (in place), `route.go`/`route.replace` and `useSheet`: never the History or Navigation API's
  moves, never intercepting or cancelling a navigation. A `redirect` to the address the page is at writes nothing, so
  an effect correcting the address may run again (StrictMode's replayed mount) without a second write.
- **Sheets**: `useSheet()` gives `open(id, { ended? })`, `close()`, `isOpen(id)` (ids per hook). `open` and `close`
  are one function each for the component's life; the object is new when this component's open sheets change (not
  another's), so a memo keyed on it reads `isOpen` again. Open sheets are one history entry at the same address; Back
  closes the stack first; a control inside a pane that opens the first one is a button or a link ("Back and history"
  below). Render from `isOpen`:

```tsx
// plugins/chrome/corner-button.tsx, PhoneCorner (excerpt); AppsSheet draws in SheetFrame with onClose={() => sheet.close()}
const sheet = useSheet();
// …
<IconButton … onClick={() => sheet.open("apps")}>
// …
{sheet.isOpen("apps") ? <AppsSheet page={page} sheet={sheet} /> : null}
```

- A component's sheets close with it: gone for good (its elements left the page), at once, in the order owners go;
  still mounted but disconnected (StrictMode's replayed mount, a hidden `Activity`), at the end of that turn unless it
  connects again, so a replay keeps them open. An `open` an async continuation makes after its component went shows
  nothing (its `ended` runs).
- From a sheet, navigate while it is open: the page takes the sheet's entry. From `ended` it goes back, then pushes.
- A menu or a popover is `/v1/web`'s `Menu`, `ContextMenu` or `Popover` (Elanor's, its root taking `usePopup()`), so it
  closes on Back and Forward and is an overlay the view under it gets no commands through ("Commands and keys").
- A link to a target is `<a href={links.href(target, to?)}>` (`useLinks()`, "The address and links" below); a link to
  another address of the page's own (home) is `<a href={href(path)}>` (`useLinkHref()`), a modal route over the page
  shown `<a href={modalRouteHref(id, piece)}>` (`useModalRouteHref()`, "Modal routes" below); any `href` on
  Elanor's link parts, without an `onClick`. The base's one listener follows a plain click on it in place (`navigate`), a
  link under the host's link base too; a click with a modifier key or another button, a link with a `target` or
  `download`, a fragment of this page and an address the router doesn't read (`/x/…`, `/_pi-roam/…`) stay the browser's.
  Add `data-pi-roam-reactivate=""` to a link that should start a fresh screen visit when picked again (a search result).
  With the page's screen shown, an exact address or an arrival with the same target, explicit app or view, and piece
  renews the current entry and closes any sheets over it. The link still names its ordinary address.
  A button that goes to a target (not a link) calls `links.open(target, to?)`; to another address, `navigate(path)`.
- An address elsewhere (a provider's sign-in, a site's page) is `<a href={url} target="_blank" rel="noopener">`
  (`rel="noreferrer noopener"` to send no referrer), not a button calling `window.open`: a link can be copied and
  opened as the person likes, and opens in the browser in every host (`plugins/auth/attempt-steps.tsx`,
  `StepLink`). The Mac app opens no `window.open` for a new window: SwiftUI's `WebPage` gives it no hook for one, so
  WebKit drops the call and the page gets `null`. The one `window.open` is the sign-in form's press
  (`plugins/auth/provider-tab.ts`): a blank tab opened in the click, pointed at the provider's address when it comes,
  its link row staying for a host that gives `null`.
- Steps: opening or focusing a tab, switching view or app, the first sheet, a link or `open` to a target (its arrival
  address replaced in place by the full one: one step, Back one step). Replaced: closing a tab or pane,
  `links.replace`, a press inside a pane focusing it (`PaneLayout`'s `onFocus` with `by: "press"`: the host replaces). A
  press on a control inside a pane (a link, a button, an element with a control's role) focuses nothing: it is that
  control's act alone, so an open's step is the only one and Back returns to what was shown. A control that opens
  something (another view, a file, a conversation, a sheet) is therefore a link or a button, never a plain element with
  a click handler, whose press focuses its pane first (a replace), so Back skips the view shown before. No step: a
  navigation to the address shown (the entry renewed in place, a new screen; an open sheet closes instead). A
  replace that would repeat the entry below goes back to it (a press focusing a pane, a view closed), so Back always
  moves. The limit: the entry it replaced stays ahead, so one later Forward lands on the screen already shown (no two
  entries in a row show one screen, but for that one). A place gone while shown is replaced by the nearest place
  above. A modal route is one entry: opening it is a step; every change inside it (a section, the phone's Back to its
  list, its route's `go` or `replace`) is in place; Close (or Back) goes back to the page under it, Forward reopening
  it at its last section, or replaces in place where that entry is none of this document's (a cold link, a reload);
  a link from inside it to another page is a step, Back reopening it. Full table: target-api §21 "Back, reload,
  links".

## Modal routes

**Problem.** Some screens belong over whatever page shows, not in its place. The person's own settings (their profile,
preferences, sign-ins) opened from the account must not take them away from the session they were in, and a reload,
Back and a copied link must still show them. **Rule:** a modal route is a registered page part drawn over the main area
by the chrome's frame, named by the address's last query field, one at a time, one history entry (target §21,
"Modal routes"):

```text
/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app                                  the session
/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app&modal=pi.chrome.me               the account over it: a step
/w/<pi>/<webshop>/<deploy-fix>?app=pi.coding.app&modal=pi.chrome.me/sign-ins      a section chosen: in place
Back, the close button or Escape                                                  the session, as it was
Forward                                                                           the modal route again, at Sign-ins
```

- **Two parts:** the page (path and query) and the modal route. What decides the page reads the page's part alone
  (`useRoute`, `useAddress`, `usePageView`, `useScreenId`), so opening, changing or closing a modal route renders
  nothing of the page under it, restarts none of its effects and is no arrival for the main area (nothing put back, no
  focus taken: the frame tells it by the entry's screen key and page address, on either event a traversal comes by). Its
  host reads its own part (`useModalRouteView`, `/v1/web/kit`).
- **Its id** is `<plugin>Plugin.modalRoute(short)`'s `ModalRouteId`, a brand of its own: no view or app id goes where it
  goes, nor it where they go.
- **Corrections keep it, steps drop it:** `redirect(path)` writes the page's part and keeps the modal route the entry
  has when the move is made (one `path` names takes its place); `navigate(path)` to another page drops it unless `path`
  names one. A host's replace (`replaceAddress`, the host bridge's) writes both parts exactly as given. The address
  builders (`targetPath`, `homePath`, `atPath`) write pages only; `modalRoutePath(page, id, piece)` (the base's) puts a
  modal route over one.
- **Open it with a link:** `useModalRouteHref()(id, piece?)` (`/v1/web/kit`) over the page the address shows, under the
  link base; the step keeps the page's screen key (its lists stay) and copies nothing else of the entry's state, so
  from an open sheet it takes the sheet's entry and the sheet closes.
- **Inside it, in place:** `navigate` decides from the address: a link to the same page under the same modal route id (a
  section's `<a href>`, nothing marked on it) is a replace, one to the same page without it is Close. Its route's `go`
  and `replace` are both in place (one entry per modal route: a modal route gets a view's `ViewRoute`, so a shared
  section list or route helper works unchanged). Its own replace (`replaceModalRoute`, through its host) is written only
  while the entry it is made on still names that modal route: a fallback that comes after a Close writes nothing.
- **Close it with `close`** (`ModalRouteProps`; `closeModalRoute`): the sheets over it close first, then back to the
  entry below where it is this page without the modal route and of this document (Forward opens it again), else in
  place, the key kept (a cold link; after a reload, where a traversal would load the page anew). Every way out calls it:
  the ×, Escape, a press beside it, a swipe.
- **Escape:** the innermost active thing takes it. A field being edited inside a modal route (a rename) cancels its edit
  and stops the key there (`event.stopPropagation()` in its `onKeyDown`: Base UI's dismissal listens on the document);
  the next Escape closes the sheet or the modal route.

```tsx
// plugins/chrome/contract.web.ts and web.tsx (shortened)
export const MeModalRoute = chromeWeb.modalRoute("me");
modalRouteView(self, { id: MeModalRoute, component: MeModalRoutePart, route: meRoute });
// plugins/chrome/account.tsx: the account, a link to the person's modal route over the page shown
<ButtonLink aria-label={t("account", name)} href={useModalRouteHref()(MeModalRoute)}>{name}</ButtonLink>
// plugins/chrome/me-modal-route.tsx: a section, a plain link `navigate` follows in place, at both widths
<SideNavigation.Link href={href(MeModalRoute, meRoute.format(section))} ref={key === chosen?.key ? active : undefined}>
  {title}
</SideNavigation.Link>
<Modal.Popup initialFocus={active}>…</Modal.Popup>
```

A link of another plugin to a place in it takes the piece from `useRegistry(MeAddress)` (`/v1/web/chrome`:
`address.format({ kind: "profile" })`, `undefined` until the chrome is there).

An id no plugin registers shows a dismissible "Not available"; a modal route that throws (its component or its piece's
parse: the modal route's boundary holds both) shows its failure in a frame that closes as it would, another section
trying again; nothing shows while the modal routes load. Sheets open over it (their entry carries its address), and
Escape closes the innermost first.

## The address and links

```text
/w/<pi>/<…>/<ws>[/t/<thing> | /p/<person> | /g/<group>][/settings][/-/<piece>][?app=<app> | ?view=<view>]
/at/w/<ws>[/t/<thing> | /p/<person> | /g/<group>][/settings][/-/<piece>][?from=<app> | ?app=<app> | ?view=<view>]
…[?|&]modal=<id>[/<segment>…]                 after either (and home's), last: a modal route over that page
```

The first is the full address: `?app=` names the app drawing the main area (target §21), `?view=` a view and no app;
the path is every workspace id from Pi down, any other path is "Not available" (never `/w/<id>` for anything below
Pi; `/w/<pi>` is Pi's own path). `/settings` is the generic Settings face, whatever app the path picks. The second is
a target's **arrival address**: its ids alone, what a link names. The page holds the target's `Locate` (the one it
holds for any address of the target), and once it answers it replaces the arrival address in place with the full one
(one history step for the click; the same `Locate`, never a second): "Not available" at the arrival address where it
is denied, Back returning.

**Where the page is:** `useRoute()` in a component, `currentAddress()` in code outside React (both `/v1/web`), never
`location.pathname`, `location.href` or `document.URL`. The browser's address is the page's own business: how it spells
it can change (in the installed app on Android it has a prefix), and these two go on answering the page's address, which
every link and `navigate` takes.

```tsx
// Before
const session = location.pathname.startsWith("/w/") ? location.pathname.split("/").at(-1) : undefined;
const back = location.pathname + location.search;
// After
const route = useRoute(); // a new one only when the page moves, a modal route over it is no move
const session = route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
const back = currentAddress(); // path and query, for a later `navigate(back)` or for comparing with another
```

`route.kind` is `"home"`, `"target"` (the full address), `"at"` (an arrival address, a moment before the full one) or
`"unknown"`; `route.target` is a workspace, or a thing, person or group in one. What a view needs of its own piece is
its `ViewRoute`, not this. An HTML page a plugin serves itself (`/x/<plugin>/…`) has none of Pi's code: let its route
write into the page what its script needs, or read `location.search`; for its path it takes the prefix off
(`location.pathname.replace(/^\/pwa(?=\/)/, "")`). `pi-roam plugin check` warns about the three in
a plugin's page code.

**Links and moves to a target are `useLinks()`**, by the target's ids and where it should go:

```tsx
const links = useLinks(); // one object while the drawing app, the link base and the nearest view host stay
<a href={links.href({ kind: "workspace", workspace: row.workspace })}>{row.name}</a>; // /at/w/<id>?from=<app>, no read
<a href={links.href(space, { kind: "piece", piece: herdRoute.format({ kind: "space", tab }) })}>{name}</a>; // pins Herd
<Button onClick={() => links.open(pi, { kind: "settings" })}>Settings</Button>; // a move, the same rule
```

| `to` | Where it goes |
| --- | --- |
| left out | a workspace's own app (its own Opens with names a registered app), else the drawing app (`?from=`); a thing, a person or a group in the drawing app; with no app drawing, the target's defaults |
| `{ kind: "piece", piece }` | the drawing app at its own piece (an empty one too: its start); with no app drawing the piece is dropped and the target's defaults apply |
| `{ kind: "settings" }` | the drawing app's declared Settings piece (`appView`'s `settingsPiece`), else the generic face; a person or a group, which have none, go as left out with no app |
| `{ kind: "app", app, piece? }`, `{ kind: "view", view, piece? }` | that app or that view outright (`?app=`, `?view=`) |
| `{ kind: "default" }` | the target's defaults, whatever draws (an app Opens with on the path, else the view order) |

- **A link reads nothing while it renders:** `href` writes the arrival address from the target's ids, the drawing app
  and the link base, so fifty rows are fifty strings and no hold. A copied link resolves for whoever opens it, by the
  facts then (a target moved since is found where it is now). Why it matters: a hold per rendered row is one server
  object per row, and nothing bounds the holds a page makes.
- **`open`** moves through the nearest view host: a host showing targets in its own parts (an app's panes) provides
  one (`ViewHostProvider`, `ViewHost { open }`); with none, the page navigates: straight to the full address
  where the target's workspace is on the path the page shows (no read: the gear to Pi), else to the arrival address.
  **`replace`** is the same in place of the current entry (an app correcting an arriving address into its own form:
  a push would leave a wrong Back step); under a provider, which keeps no history of the page's, it is the provider's
  `open`.
- **Ids in the address** ([target-api.md](target-api.md) §2, "Names"): view and app ids are full names
  (`pi.transcript.session`), as they are, in a query value (`?view=`, `?app=`, `?from=`) and inside a path segment (a
  piece, a tab key: `~v.pi.transcript.session`): no name holds `/` or `~`. A segment read back is checked against its
  brand's schema (`checkValue(ViewId, segment)`) before it is taken as one.
- **Synced group ids** can contain separators. The group segment formatter in `route.ts` adds a marked escape so
  the HTTP router can serve the page after one URL decode. The page decodes that escape to recover the stored id.
- **A view never writes the address.** Its host hands it its piece (after `-`) as `route: ViewRoute<R>`, parsed by
  the `RouteShape<R>` it registers; `go` pushes, `replace` replaces. Its `format` writes no segment `""`, `.` or `..`
  (no address carries one back: the address's formatters throw for it). A view hosting others passes `route.inner` on. A
  `PageView` replacement maps its page's piece changes with `usePageStep(page, current)` (`/v1/web/kit`).

## Commands and keys

A command is a named action Cmd+K and the keys editor list and a key, the menu or a button runs (target-api §21,
"Commands and keys"). Declare it once, as a constant every importer names by its id, and register it from your web
facet; implement it with `useCommand` in the view that knows its target:

```tsx
// contract.web.ts: the declaration (other plugins name it too)
export const NewTerminal: Command = {
	id: terminalsPlugin.id("new-terminal"),
	title: messages.message("newTerminal"),
	icon: TerminalIcon,
	keys: ["mod+shift+t"],
};
// web.tsx, in the facet
command(self, NewTerminal);
// the session's view: the handler captures its session; nothing for a reader who can't
const create = useAction(terminals);
useCommand(NewTerminal, canMake ? () => create.run((ctx) => terminals.create({ at: workspace }, ctx)) : undefined);
```

- **The handler lives in the component that knows its target**, never in a plugin-level function: it captures its
  objects and state, and its calls go through `useAction` as any. It runs only while that component is mounted on the
  focus's path (a hidden tab's view keeps its handler but holds no focus), so a command of a view nobody shows does
  nothing and the key goes on to the browser. A handler that asks first answers `{ page: <MovePage … /> }`: Cmd+K opens
  on that page, which draws its choices with the commands plugin's `CommandGroup` and `CommandItem` (`/v1/web/commands`;
  a choice's `onPick` answers as a handler does, another `{ page }` going deeper, Backspace in the empty field back up,
  closing a menu opened on that page; `onContinue` goes on within the page, Tab on the highlighted choice; `disabled`
  prevents both) and filters them by `useCommandMenuQuery()` (`useCommandMenuInput().setQuery` sets the query, `useCommandMenuChip` adds a chip of the
  page's own to the field, a parent's before its parts').
  A control opens the menu on a titled page with `useOpenCommandMenu()`.
- **Query actions** use the same command declaration and handler. Add
  `forQuery: { title: (query) => messages.message("searchFor", query), placeholder: messages.message("enterText") }`
  to a command that opens a page. The menu offers the query-specific title after the ranked results. Picking it
  seeds the page's field with the query, available through `useCommandMenuQuery()`. The chip uses the command's
  ordinary title. Picking that title directly opens the page with an empty field. The handler still takes no arguments.
  For a destination that opens directly, contribute a mention type with a `source` and an `open` that returns a target.
  The menu asks with `purpose: "open"` and ranks those matches alongside commands. An optional `hint` appears
  beside the title, such as the session's workspace name or the kind of document.
  The menu aligns icons with the first line of each result. Custom pages can use the same layout inside
  `SearchDialog.Result` with `CommandResultContent` from `/v1/web/commands`. Pass the icon as `icon` and the content
  as children. For a two-line excerpt use `<Text><SearchDialog.ResultExcerpt>{snippet}</SearchDialog.ResultExcerpt></Text>`.
  The optional `timestamp` appears at the top right.
- **A narrower part** (a list whose Backspace deletes the selected row) wraps itself in `<CommandScope>`; the base and
  the built-ins draw every other scope (the page, the main area, each hosted view and pane, the sheets and popups, and
  what a title bar item or a drawer portals out of its scope). A command taking args declares their schema (`args`,
  required by the type); its keys hand them. A view whose content reads control characters (a terminal) is `<CommandScope keeps="control-keys">`, and
  its own key handling asks `useCommandTakes()` before taking a key, leaving one a command takes alone.
- **A field's own keys** (the composer's Send: its meaning depends on its state) are commands too, so the person can
  change them; the field listens itself with `useKeyMatch(Send)` in its `onKeyDown` and calls `preventDefault()` on a
  match: the dispatcher leaves a handled key alone.
- **On a key you handle, `preventDefault()`, never `stopPropagation()`:** a stopped press never reaches the window, so
  no command runs for it (Cmd+K with the focus on your control). Where a parent widget would take a key from your
  element too, stop only the plain keys it takes, never a chord (`plugins/files/files-tree.tsx`, the folder menu's
  trigger). The one exception: a field recording a key (`plugins/commands/key-recorder.tsx`) stops every press it
  records, chords included, in its capture phase: the press is the new key's text, never a command's.
- **How Cmd+K finds it** depends on the best match against the title and any localized words or phrases in
  `searchTerms`. For equal scores, a title match comes first. Then `priority` breaks ties between commands
  (higher first, default 0). Typing “session” puts New session and Switch session… (priority 1) above Rename session.
  “Change session” also finds Switch session… through its localized search term. A destination beats a command only
  with a higher score. An exact title or search term opens a query action with an empty field.
- **A command's keys on a button:** `useCommandKeys(Command)` ("⇧⌘T"), `null` for none.
- **Menus and popovers** are `/v1/web`'s `Menu`, `ContextMenu` and `Popover`, never Elanor's own: their root takes
  `usePopup` (closed on Back) and their popup is a modal scope, so a key pressed inside goes to the page-level commands
  and never to the view under it. To open and close one yourself, pass your `usePopup()` answer as the root's `popup`
  (no `open` or `onOpenChange` beside it). A sheet's `SheetFrame` and the small sheets are modal scopes already.
- **No `keydown` listener on `window` or `document`:** the base's dispatcher is the one. A gesture's own key on an element
  it holds (Escape during a drag) stays the element's.
- An app keeping the reader in (`chrome: "app"` without `useChrome(true)`) gets no page-level commands: the chrome's frame
  calls `usePageCommands(false)` for it.

## Extending the page: three mechanisms

A plugin changes what another plugin's page (or the base's) draws in one of three ways. Two questions pick the one:
who decides when the thing shows, and what it sees.

| Mechanism | Who decides when it shows | What it sees | For |
| --- | --- | --- | --- |
| Replace a token | the page: wherever and whenever it draws the token | the token's props: a model, or the finished pieces and `BuiltIn` | another look of a part the page has (a rail's foot, a tab, the title bar) |
| Add at a place | the place's owner: it draws every entry of the slot, in order | the props its slot gives | something new where another plugin lays things out (a rail group, a composer button, a session's header item) |
| Declare in place | your component: it shows exactly while it is mounted | your own context: your holds, state and the providers around you | what belongs to one screen's state but shows in a shared place (a screen's title in the bar) |

**1. Replace a token.** `self.contribute(Components, [componentOf(Token, Mine, { replaces: true })])`: `Mine` draws
wherever the page draws the token, the first declared replacement in plugin order winning (without `replaces`, a
second implementation is reported and the first kept). It gets the token's props and nothing else, of one of two
kinds, by what a replacement does with them:
- **A model** (the data and the actions, nothing drawn) where a replacement draws something else anyway, so drawn
  pieces would be no use to it: `RailFootView { model }`, `PaneTab { tab, index, tabs, actions }`, `SessionStripView
  { tabs }`.
- **The finished pieces plus `BuiltIn`** where a replacement would only rearrange: it drops, moves or wraps pieces and
  hands the rest to `BuiltIn`, so it never draws again what it keeps: `TitleBarView` (the items' nodes by `id`, the
  title's place, the end pieces), `CodingScreenTitle { shows, BuiltIn }`, `ComposerFooterView { pickers, location,
  figures, BuiltIn }`. A token may give both, so a replacement draws from the data or rearranges the pieces:
  `AnswerFoot` (the answer's data and `quote`, the pieces `copy`, `quoteButton`, `timeNode`, and `BuiltIn`), `RunLine`
  (the `run` to follow, and the built-in line drawn as its `children`).

A few tokens have no built-in implementation: a place that is empty until a plugin fills it (`MessageFoot`, `RunHead`).
Fill one the same way, with `replaces: true`; one plugin does, a second is reported and not drawn.

**2. Add at a place.** Every registry whose entries draw at a place in another plugin's layout takes one entry shape,
plus the fields its slot adds:

```ts
type PlaceEntry = {
	slot: "<where>"; // required: the place, a tagged union of the owner's slots, each with its own fields
	part: string; // its name, `<plugin>.<name>`: the first in plugin order wins a name, a second is reported
	order?: number; // only where the owner's own entries share a slot with plugins'; else plugin order
	component: ComponentType<SlotProps>; // what draws there, always named `component`, its props the slot's
};
```

`order` is on a registry only where its owner's entries sit among the plugins' (the coding rail's Search 2, Pinned 10,
Places 50, Archive 90; This Pi's Plugins 10, Policy 11: each owner documents its numbers with the registry, so a plugin
places itself between them); everywhere else entries come in plugin order. The place registries: `CodingRailSections`
(`/v1/web/coding`: the rail's `header` and `body`), `SessionParts` (`/v1/web/transcript`: a session frame's `header`, a
view of its area, `side`), `ComposerParts` (`/v1/web/transcript`: buttons at `controls`, `footer` and `below`, how files
upload at `attach`; completions at `suggestions` with fields of their own instead of a `component`), `HomeParts`
(`/v1/web/home`: a `tile` after Coding), `ProfileRows` (`/v1/web/preferences`: a row of the person's `profile`),
`PiSettings` (`/v1/web`: a row of Pi's Settings face in `this-pi`, its owners' This Pi, the chrome's Plugins 10 and
Policy 11 among them, or in `things`, after Pi's things), `MachineSettingsParts` (`/v1/web/environments`: the `end` of
every machine's Settings part) and `PublicAddressParts` (`/v1/web/things`: where a link would work only on this device,
under an invite link at `invite`, drawn by the things plugin's invite sheet, and in "Sign in another device" at
`device`, drawn by the sign-in plugin's panel; by `order`, though no entry is the drawer's own, so that Radius's way,
10, comes before Public address's, 20, whatever the folders' order) and `ShareParts` (`/v1/web/things`: what access
given here lets people do through a plugin, atop Share at `share` and in an invite link's sheet at `invite`, each part
given `{ workspace, thing? }`; by `order`).

```tsx
self.contribute(CodingRailSections, [{ slot: "body", part: "acme.boards.recent", order: 30, component: Recent }]);
self.contribute(SessionParts, [{ slot: "header", part: "acme.deploy.status", component: DeployStatus }]);
composerPart(self, { slot: "controls", part: "acme.voice.dictate", component: Dictate });
```

A registry that describes a kind or an action rather than a place in a layout is no place registry and keeps a shape
keyed by what it describes, drawn wherever that shows: `CodingRailRows` (how a kind's rows look), `CodingRailActions`
(an item of a row's menu), `TabMenuActions` (an item of a tab's own menu), `PreferenceViews` (a preference's row), `ToolCards` (a tool call's card),
`EntryRenderers` (an entry kind's look), `FileViewers` (how a file type shows), `MentionTypes` (what `@` names).
Nor are registries whose entry's key is a piece of the address: `ModalRoutes` keeps its `id` (`?modal=<id>`) and
`PreferenceSections` its `name` (`?modal=pi.chrome.me/<name>`, a section of the person's own modal route).

**3. Declare in place.** A component rendered inside your own tree that shows in a shared place for exactly as long as
it is mounted: `TitleBarItem` (a control in the title bar), `TitleBarTitle` (what the page shows, named in the bar). It
renders where you declare it, so it keeps your context (a session's area around it, your holds and state), and it goes
when your screen goes: nothing to register or take back. The hooks `useChrome(visible)` and `usePhoneNavigation(…)`
work the same way, in force while the component calling them is mounted. A control on every page is such an item
rendered by a page hold ("Phone and desktop").

Every token, registry and hook by area: [ui-extension-points.md](ui-extension-points.md).

## Browser tests

[testing.md](testing.md) owns them: component tests ("Component tests in a browser": a component's rows and changes, a
grant change, the exact history moves of an act or a sheet, renders per row, a hook's identity), and "UI tests" of the
whole page: both widths, the first wave from gated frames, a reload, and the A → B → A switch that catches state carried
from one target to the next. Component tests render under React's StrictMode, always:
a write during render, a side effect run twice and an effect that doesn't clean up fail there ("Footguns").

## Footguns

Six rules every page component keeps, each with its wrong and right code: a ref is written only in a layout effect or
through `useEffectEvent`; nothing is made, attached or mutated during render; calls go only through `useAction`
("Holds"); every switch over a hold or a list handles its four states ("Holds"); what shows is followed state or a
list, never a method's answer fetched in an effect; code after an `await` checks that its opening is still current
before it closes a sheet or navigates. Component tests render under StrictMode, so a break of the first two shows there.

**A ref written during render.** A render React throws away (StrictMode's second one, an interrupted transition)
still wrote it, and a handler then reads a value from a render that never committed.

```tsx
// wrong
const latest = useRef(onDone);
latest.current = onDone;
// right: in a layout effect, before any handler or passive effect reads it (plugins/coding/settings-route.tsx)
useLayoutEffect(() => {
	latest.current = onDone;
}, [onDone]);
// right, where an effect calls the latest without starting again (plugins/prompt/instructions-settings.tsx)
const leave = useEffectEvent(save);
```

**Something made, attached or mutated during render.** A render may run twice and be thrown away: a model or a
socket made there is made twice, a listener added there is never removed, and rows sorted in place are every
holder's (state is read-only: [plugins.md](plugins.md) §7).

```tsx
// wrong
const sorted = rows.sort(compareNames);
window.addEventListener("resize", onResize);
// right: a copy once per change; a listener in an effect that removes it
const sorted = useMemo(() => [...rows].sort(compareNames), [rows]);
useEffect(() => {
	window.addEventListener("resize", onResize);
	return () => window.removeEventListener("resize", onResize);
}, [onResize]);
```

**A method's answer shown.** An answer fetched in an effect is stale at once: another's change never reaches it, and
two answers race. Show what the hold follows; a method that reads now (a document's `readText`) is for a reader that
follows nothing, an agent's tool, or for what never changes (a widget's version once written).

```tsx
// wrong: the text read now, kept in state
const [markdown, setMarkdown] = useState<string | undefined>();
useEffect(() => {
	void action.run(async (ctx) => setMarkdown((await read.readText({}, ctx)).markdown));
}, [read]);
// right: the text followed (a shared text opens as a session, `useCollabText`; a followed member is named in the view's
// `read`, its first answer carrying it): each change renders it
const text = useCollabText(DocumentText, held.can.read, held.can.write);
```

**A sheet closed or a move made after its opening ended.** An answer that lands after the person closed the sheet
(Back) or opened another acts on what shows by then.

```tsx
// wrong: closes whatever sheet is open when the answer lands
const signed = await action.run((ctx) => edit.signIn({ attempt }, ctx));
if (signed.kind === "done") sheet.close();
// right: only while its own sheet is still open
if (signed.kind === "done" && sheet.isOpen(SIGN_IN_SHEET)) sheet.close();
```

A sheet that may open again under its id meanwhile checks that its own opening is still shown: a form drawn once per
opening knows when its opening ended, and a make that answers after its sheet closed checks it before it moves to what
it made (`docs/recipes/rc-team/new-document.tsx`).

**A member read and never used** renders the component at every change of it (reported at its unmount, "Holds").

```tsx
const hold = useWorkspace(level, ["info", "children"]); // wrong: shows only the name; renders at every child's change
const hold = useWorkspace(level, ["info"]); // right: what it shows
```

A workspace's `info` is what names it (name, kind, parent, Opens with, its defaults); its row's facts (when last
touched, what it asks of its viewers, its summary) are `activity`, which a session's every turn changes. Only what
draws them reads `activity`, in a component of its own (the session header's mark):

```tsx
const hold = useWorkspace(session, ["info", "activity"]); // wrong, in a header: renders at every turn for its name
const hold = useWorkspace(session, ["activity"]); // right, in the mark alone; the header reads ["info"]
```

**Writing before the hold is there**: [sessions.md](sessions.md) "Footguns" (the read mark).

**Moving the history yourself, or after the sheet closed.**

```tsx
history.pushState(null, "", path); // wrong
sheet.open("new", { ended: () => navigate(path) }); // wrong: goes back, then pushes
navigate(path); // right, from inside the open sheet
```

**A link that reads while it renders:** one hold per row.

```tsx
const located = useLocate({ kind: "workspace", workspace: session }); // wrong, in each row: a Locate per row
<a href={links.href({ kind: "workspace", workspace: session })}>{name}</a>; // right: the arrival address, no read
const hold = useWorkspace(session, ["info"]); // wrong, in each row: a Workspace per row for its name
const names = useTargetNames({ workspaces: sessions }); // right: once, over the rows' ids
```

**An address from an id.**

```tsx
navigate(`/w/${session}`); // wrong: "Not available"
links.open({ kind: "workspace", workspace: session }); // right
```

**An id packed into a piece:** a view id or a plugin's name holds `.` (`pi.markdown-documents.document`, `acme.polls.results`), so a
`.` never separates ids. An id goes in its own segment as it is, read back against its brand's schema; when it must
share a segment, the separator is `~`, which no name or id holds.

```tsx
// wrong: every view id holds ".", so the split cuts it
format: ({ thing, view }) => [`${thing}.${view}`],
parse: ([segment, ...inner]) => { const [thing, view] = segment.split("."); /* … */ },
// right: each id in its own segment, checked against each brand's schema
format: ({ thing, view }) => [thing, view],
parse: ([thing, view, ...inner]) => {
	if (thing === undefined || view === undefined) return undefined;
	if (checkValue(ThingId, thing) !== undefined || checkValue(ViewId, view) !== undefined) return undefined;
	return { value: { thing: thing as ThingId, view: view as ViewId }, inner };
},
// right, one segment: joined with "~", which no id holds
format: ({ thing, view }) => [`${thing}~v.${view}`],
```

**A form chosen by measuring.**

```tsx
const wide = useResizeObserver(ref).width > 600; // wrong: guesses until measured
const narrow = useNarrowViewport(); // right; the look follows the pane with @container
```

**A link that follows itself:** the base's listener follows every link to an address of the page's own. A handler
of the link's own that prevents the click takes Ctrl and Cmd clicks from the browser; one that doesn't moves the
page twice.

```tsx
<a href={href(path)} onClick={(event) => { event.preventDefault(); navigate(path); }}> // wrong
<a href={href(path)}> // right
```

**A menu that survives Back, or lets keys through to the view under it.**

```tsx
import { Menu } from "@earendil-works/elanor-react"; // wrong: Elanor's own
<Menu.Root>
import { Menu } from "@earendil-works/pi-roam/v1/web"; // right: its root takes `usePopup`, its popup is a modal scope
<Menu.Root>
```

**An answer or a context value made afresh in render**, then reflected up: renders without end (the wrong and right
code: "Identity").

**A command handler's answer:** a handler answers nothing, a promise, or `{ page }`; an arrow returning another value
is ignored (TypeScript lets a `() => void` handler return anything, so the base takes only an object holding a `page`
as a page).

```tsx
useCommand(Pin, () => slot.set(true)); // answers `true`: ignored, as nothing
useCommand(MoveSession, () => ({ page: <MoveToPage session={workspace} /> })); // the menu opens on this page
```

**A focus thief.**

```tsx
<IconButton onClick={copy} /> // wrong: the composer loses its focus
<IconButton onClick={copy} onPointerDown={keepFocus} onMouseDown={keepFocus} /> // right
const keepFocus = (event: { preventDefault(): void }) => event.preventDefault(); // your own: nothing exports one
```


## Reference code

| What | Where |
| --- | --- |
| A kind's page entry and view: `read`, `held.data`, `held.can`, `useAction(held)`, memoized rows | `plugins/markdown-documents/web.tsx`, `plugins/markdown-documents/document-view.tsx` (`DocumentScreen`) |
| A page hold: one hook, renders null, gated by params | `plugins/chrome/web.tsx` (`MeHold`, `PiHold`), `plugins/chrome/plugins-chip.tsx` (`OwnerPluginsHold`) |
| `useHeld`, `useHeldEach` (the API, not `HeldStore`); a read set as a module constant | `src/api/v1/web/held.ts` (`useHeld`, `useHeldEach`), `plugins/chrome/me-sign-ins.tsx` (`LIST`) |
| `useThing`, `useWorkspace` over `useHeld`; a hook of your own copies this shape | `src/things/thing-page.ts` (`useThing`, `useWorkspace`) |
| A call's result, pending and error per resource | `src/api/v1/web/action.ts` (`useAction`) |
| A page slot: data only, typed, optionally stored | `src/api/v1/web.ts` (`plugin(...).pageSlot`), `src/api/v1/web/page-slot.ts` (`usePageSlot`, `slotOf`) |
| An answer built once per change at its source; a hook composing answers memoizes them | `src/api/v1/web/answer-cache.ts` (`answerCache`), `src/api/v1/web/access.ts` (`heldOf`, `accessOf`), `src/things/lists-page.ts` (`wholeOf`, `pagedOf`), `plugins/preferences/contract.web.ts` (`usePreference`) |
| Whole and paged list hooks | `src/things/lists-page.ts` (`useThings`, `useWhole`; `usePicker`, `usePagedHold`) |
| What still draws while the next address loads: one pure rule the frame follows (for its bar and the page it gives `PageView`) and the view host's binding, the very page back where nothing changed | `src/things/page-view.ts` (`drawnPage`, `useDrawnPage`) |
| A sheet: `open`, render while `isOpen`, `SheetFrame` | `plugins/chrome/corner-button.tsx` (`PhoneCorner`), `plugins/chrome/page-sheets.tsx` (`AppsSheet`), `plugins/things/sheet-frame.tsx` (`FramedSheet`) |
| A popover from `/v1/web`'s wrapper, its open state the caller's (`popup`) | `plugins/things/picker-shell.tsx` (`PickerShell`) |
| A row's act asked in place, its focus handed on once the act took the row away: a popover refusing to close while the act is out, Back aborting it; the owner focusing the next row and announcing (Elanor's `announce`) | `plugins/things/confirm-popover.tsx` (`ConfirmPopover`, `backTo`), `plugins/chrome/me-sign-ins.tsx` (`Groups`, `OtherRow`) |
| A menu from `/v1/web`'s wrapper on the caller's `usePopup`; a context menu noting its change in the same event (a copy of the answer, its link kept) | `plugins/chrome/corner-button.tsx` (`DesktopCorner`), `plugins/things/rows.tsx` (`PickMenuRow`), `plugins/transcript/send-menu.tsx` |
| A sheet's frame as a modal command scope on its popup's element | `plugins/things/sheet-frame.tsx` (`FramedSheet`: `useOverlayCommandScope`) |
| A modal route: its registration and piece, its two frames by the viewport, each popup a modal command scope (`useOverlayCommandScope`), sections chosen in place; its host in the frame | `plugins/chrome/contract.web.ts` (`MeModalRoute`), `plugins/chrome/me-route.ts` (`meRoute`), `plugins/chrome/me-modal-route.tsx` (`MeModalRoutePart`, `DesktopMe`, `PhoneMe`), `plugins/chrome/modal-route-host.tsx` (`ModalRouteHost`, `Hosted`); the base's `src/things/modal-route-view.ts`, `src/api/v1/web/route.ts` (`navigate`, `modalRoutePath`, `replaceModalRoute`, `closeModalRoute`) |
| A preference's row in the person's own modal route, drawn from its title and line: a choice, saved at once, its failure under the row | `plugins/chrome/theme.tsx` (`ThemePicker`), `plugins/transcript/detail-picker.tsx` (`DetailPicker`); `plugins/preferences/contract.web.ts` (`PreferenceView`: `group`, `description`; `PreferenceControlProps`, `PreferenceChoice`), `plugins/preferences/choice.tsx` |
| A field at a kit row's end, saved as it is left, Escape taking the edit back | `plugins/chrome/me-profile.tsx` (`NameRow`), `plugins/chrome/me-preferences.tsx` (`PreferenceRow`) |
| A section of its own in the person's settings, its own segments in the modal route's piece, opened from a command | `plugins/commands/keys-section.tsx` (`KeysSection`, `openKeysFor`); `plugins/preferences/contract.web.ts` (`preferenceSection`) |
| A link: each entry a plain `href` | `plugins/chrome/corner-button.tsx` (`DesktopCorner`), `plugins/chrome/app-tiles.tsx` |
| A view's piece: `useHostedRoute`; a host mapping pieces to history | `src/things/hosted-route.ts` (`useHostedRoute`), `plugins/things/page-view.tsx` (`Shown`, `usePageStep`) |
| `plugin(...).component`, `componentOf`, `useComponent` | `src/api/v1/web.ts` (`plugin`), `src/api/v1/web/component-tokens.ts` (`defineComponent`), `plugins/chrome/contract.web.ts` |
| Ticks decide what is offered | `plugins/things/workspace-settings.tsx` (`Manage`: `held.can.<tick>` per row) |
| An action's failure in the plugin's words | `plugins/chrome/sign-out.ts`, `plugins/chrome/me-modal-route.tsx` (Sign out in `DesktopMe`, `PhoneMe`) |
| The viewport's form; a persisted layout on a stored page slot (`parse` for a recursive shape, `remove` for a denied target) | `plugins/layout/pane-layout.tsx` (`PaneLayout`), `plugins/layout/tree.ts`, `plugins/coding/area-grid.ts` (`Areas`, `parseAreaGrid`), `plugins/coding/session-frame.tsx` |
| The window's title bar: items rendered where declared, shown in the chrome's bar in tree order (an inert marker each), what doesn't fit folded into ⋯ (a container per item, moved, never mounted again) | `plugins/chrome/title-bar.tsx`, `plugins/chrome/title-bar-items.tsx`, `plugins/chrome/title-bar-fold.ts`, `plugins/chrome/title-bar-more.tsx`; an app's item, ☰ on a phone, `plugins/coding/app-frame.tsx`; a title only while the rail is out of view `plugins/coding/screen-title.tsx`; a control on every page `test/plugins/bar-hold/web.tsx`, the holds inside the bar's state `plugins/chrome/frame.tsx` (`Frame`) |
| The row an app shares: its regions and free space, measured when asked, watching host position and box sizes; a decision for a whole composition from geometry alone, written as attributes and lengths, no render | `plugins/chrome/title-row.ts` (`TitleRow`, `useTitleRowRegion`), `plugins/chrome/shared-row.ts` (`SharedRow`); `plugins/layout/pane-splits.tsx` (`useTopBands`, `placeBands`), `plugins/layout/tab-bar.module.css` (`.band[data-top-band]`) |
| An app's chrome kept mounted (a drawer's `keepMounted`), each part holding what it draws; a sheet closed on widening | `plugins/coding/app-frame.tsx`, `plugins/coding/rail-sections.tsx` (`OwnLevel`, `RowLevel`: a component per open level), `plugins/coding/rail-data.tsx` (`FRAME_LEVELS`) |
| A list sorted once per change | `plugins/coding/rail-model.ts` (`levelModel`, cached by its held level) |
| A headless model and dumb views: the rules a pure function of plain inputs, a gathering hook, the look as component tokens over the model, named states as fixtures | `plugins/coding/rail-model.ts`, `rail-data.tsx`, `rail-view.tsx`; `plugins/coding/fixtures/`; apps.md "Built so the look can change" |
| A mark written once the marks are held | `plugins/transcript/mark-read.ts` (`useMarkRead`) |
| A sheet stacked over a form's sheet, rendered while its own `useSheet` has it open; a token drawing its own sheet and a token a form places (the folder and file pickers, Browse) | `plugins/files/picker.tsx`, `plugins/coding/project-make.tsx` |
| Elanor's `Dropdown` and `SearchableDropdown` as they are, a check on the chosen item (`ItemIndicator`); the lists popovers at every width; a form's group against a toolbar's parts; skeletons while loading (for a ghost trigger's text, over a field trigger); the focus handed back after a list | `plugins/providers/model-picker.tsx` (`Group`, the loading triggers, `ModelTrigger`, `LevelTrigger`, `PickModel`, `ModelRow`, `PickLevel`), `plugins/providers/contract.web.ts` (`modelOffer`), `plugins/providers/return-focus.ts` |
| A state that keeps messages from an answer, said above the composer's field: Elanor's `Notice`, a warning without a × (no model to answer) | `plugins/providers/contract.web.ts` (`useModelNotice`), `plugins/transcript/session-composer.tsx` (`StateNotice`), `plugins/transcript/composer.tsx` (`header`) |
| Browser tests: real visibility (a hit test); a sheet's exact moves | `plugins/chrome/test/page-sheets.test.ts` ("the apps sheet leaves nothing shown or hit-testable"), `plugins/chrome/test/history-moves.test.ts` |

## Don't copy

| What | Where | Why |
| --- | --- | --- |
| A placeholder contract to keep the hook order | `src/things/page-view.ts` (`useHoldAskedView`) | Split the component, or pass `undefined` params with the real contract |

## Where to read next

- [apps.md](apps.md) (apps, `~settings`, Open in app), [ui-extension-points.md](ui-extension-points.md) (every token,
  registry and hook a plugin changes the pages with), [sessions.md](sessions.md) (transcript, composer, read marks), [things.md](things.md) (the page host from the inside), [testing.md](testing.md), [recipes.md](recipes.md).
- Planned (target-api): [ERNDL-1429 The session grid](https://linear.app/earendil/issue/ERNDL-1429) (§21).
- The composer's parts (`composerPart`, buttons and completions) and mention types on the page (`mentionType`,
  `thingMention`): target-api §18; recipes "I want my kind to be mentionable", "I want a composer button".
- Source: `src/api/v1/web/` (`held.ts`, `held-store.ts`, `route.ts`, `links.ts`, `sheet.ts`, `page-history.ts`),
  `src/things/view-host.ts`, `page-view.ts`, `plugins/chrome/`, `plugins/layout/`. Chord's holds and follow sets:
  `packages/chord/docs/shared-holds/design.md`, `packages/chord/src/react/`.
