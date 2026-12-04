# 13 · Super Admin and setup agents

## The use case

Anna owns this Pi. By now it holds Family with Groceries, Kids' corner, the session "Weekly shop" and Birthday, Coding
with the project p3 and its session "Deploy fix", and logins, coding tools and session defaults spread over all of it.
She wants one place to look at the whole tree, open what she needs side by side and change who may do what, without
opening each app; and when she changes a plugin, to see it reload there. Looking back at chapter 6, she also wants the
boring part of setting up a place done by an agent next time: inviting, putting people into groups, ticking boxes; this
chapter replays Family's setup that way. Leo opens the same page and sees only his part of the tree.

## What you'll learn

- **Home and global apps:** Super Admin, a plugin of its own registered as a global app (`appView` with no root:
  home's, and anywhere's with `?app=admin.app`), which app home draws, the app switcher, and the View menu's views.
- **The tree:** Super Admin built from the holds and lists you know (`useWorkspace` and its `children`, `useArchived`,
  `useThings`, `useManagedThings`, `usePeople`), deep links through a target's path rows (`usePathRows`), and the
  actions a node offers.
- **Tabs in a pane grid:** one tab per target in `PaneLayout`, each hosting a view with its piece of the address
  (`HostedView`, a tab key's `RouteShape`), and `ViewHostProvider` so a view inside a tab opens other targets as tabs.
- **The developer's view:** the owner's Plugins tab over `control.plugins`.
- **Setup agents:** a session's agent holding Manage people or Manage ticks (`people_manage`, `ticks_set`), and the
  Send footgun.
- **Preferences, as a person meets them:** Start in, and the View menu's memory (`views`). Chapter 14 shows how a
  plugin declares one.

## What Anna sees

*Home (`/`) for the owner: the tree from Pi on the left; on the right two tabs, Deploy fix with its transcript and its
checklist pane beside it, and the coding tools' Who may. The coding tools are a bare row: Anna isn't let in on them,
but she may set their ticks.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs"><b>Home</b></span><span class="who">Anna · <span class="chip">1 plugin changed</span></span></div>
  <div class="body cols">
    <div class="rail">
      <div class="row"><span class="badge">⚙</span> Plugins</div>
      <div class="h">Pi</div>
      <div class="row"><span class="badge k-workspace">W</span> Family</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-notes">N</span> Groceries</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-workspace">W</span> Kids' corner</div>
      <div class="row">&nbsp;&nbsp;<span class="muted">▸ People</span></div>
      <div class="row"><span class="badge k-workspace">W</span> Coding</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-login">L</span> OpenAI</div>
      <div class="row muted">&nbsp;&nbsp;<span class="badge">T</span> Coding tools <span class="chip">bare row</span></div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-workspace">W</span> p3</div>
      <div class="row on">&nbsp;&nbsp;&nbsp;&nbsp;<span class="badge k-session">S</span> Deploy fix</div>
      <div class="row">&nbsp;&nbsp;&nbsp;&nbsp;<span class="muted">▸ Archived</span></div>
      <div class="row">&nbsp;&nbsp;<span class="muted">▸ From above</span></div>
    </div>
    <div class="main">
      <div class="row"><span class="chip">Deploy fix ×</span> <span class="chip">Coding tools ×</span></div>
      <div class="row"><b>Deploy fix</b> <span class="btn">View</span><span class="btn">Settings</span>
        <span class="muted">View ▾</span></div>
      <div class="row"><span class="muted">Deploy fix's own view (its transcript), its checklist pane beside it: no
        app inside a tab</span></div>
      <div class="note">The address: /-/w.&lt;deploy-fix&gt;~v.transcript.session/&lt;checklist&gt;?app=admin.app.
        Back steps back through what Anna clicked, in the tab as full page.</div>
    </div>
  </div>
</div>
```

## The concept

### Home and global apps

**Problem.** Super Admin must be one app at home and on any path: everyone's start, and reachable from wherever a
person is, whatever workspace kinds the path holds. **Example:** Anna opens `/`; later she works in Deploy fix inside
the coding app and wants Super Admin on Deploy fix without leaving it.
**Rule:**
- **`/` is home, drawn by an app:** a Pi's home is the home plugin's launcher (`home.app`), every app the reader
  reaches as a tile. Super Admin is a global app (`appView` with no `root`, id `admin.app`), so it is one of them: its
  tile draws it at home (`/?app=admin.app`). An owner can make it everyone's home instead ("Use as home for everyone"
  in the app switcher).
- **A global app draws anywhere:** on Deploy fix, `?app=admin.app` draws Super Admin over Deploy fix's path: its tree
  still starts at Pi, with the path down to Deploy fix opened and Deploy fix's tab open; the **app switcher** in the
  top bar lists it beside the apps the reader reaches. The **View menu** lists the target's views (`workspaceView`, a
  workspace kind's `workspacePage`) and writes `?view=`; which view opens follows the order in
  [chapter 12](12-an-app.md#which-app-or-view-draws).
- **Super Admin never runs inside a host:** no tab applies an app, so it never nests; it hosts every other view in its
  tabs.

### The tree is the lists you know

Super Admin comes with p4, but as a plugin of its own (`plugins/admin`) built only on `/v1` and `/v1/web`, as yours
is: it uses only public lists and parts, so your app's own admin pane is built the same way.

- **Where the tree starts:** always at Pi (`useWorkspace()`), as the reader sees it: its children are the caller's
  topmost places. Leo isn't present in Pi, so he holds it inert: named, no actions, no tab; its level lists Family
  (through Kids) and Coding (by name, chapter 6), and only those (a workspace off his paths never shows). Opened on a
  workspace (`/w/<pi>/<family>?app=admin.app`), the tree opens the path down to it and its tab; for Leo, Super Admin on
  Pi opens Pi's tab "Not available". Birthday, where he is hidden, isn't in his tree.
- **Each open node** holds its own lists; a closed node holds none (watching a node's `children` is expanding it). The
  levels, things and people come whole, the Archived fold a page at a time, and nothing shows a count, so nothing tells
  a reader how much there is that they can't open. An open workspace lists:
  - the workspaces right below the caller is present in or on their way through (`useWorkspace(ws)`'s `children`); an
    inert one is a level that opens nothing but its own children; a session's row carries its status mark
    (`SessionMark`, chapter 12);
  - **Archived**, a fold: the archived workspaces right below the caller would be present in (`useArchived(ws)`), each
    with Restore and Delete for a Link holder here. An archived workspace is unreadable until restored: its node
    doesn't open;
  - its things: `useThings` for whoever is let in, the management listing `useManagedThings` for Hide, Link and Manage
    ticks holders (chapter 12), with bare rows (`letIn: false`) for things they aren't let in on. That is how Anna
    reaches the coding tools' Who may;
  - **From above**, a fold: the same list's rows that come down from above, each saying where from (the management
    listing's for managers, so a Hide holder sees an inherited thing they can't open; **Hidden** inside it, with Hide
    here and Show, comes with [ERNDL-1434](https://linear.app/earendil/issue/ERNDL-1434), planned);
  - **People**, a fold: `usePeople(ws)`, the persons, groups and agents put in or coming down, under chapter 6's rules
    (a guest sees no other members), in Who is here's order: named parties, then agents it may not name, hidden ones
    last and marked.
- **The focused tab** is marked in the tree and its path opened, the fold holding it too (People, From above).
- **Actions** sit in each node's ⋯ menu and its right click (a sheet on a long press on a phone) and show only when the
  reference has the member their tick gives, so nothing is offered and then refused: Open, New, Add existing, Rename (a
  workspace through `renameWorkspace` on its parent), Move to (a workspace, by its parent's Link), Delete or Remove
  from here, Archive or Restore, Who may, Invite, Make group. Open to the side, Go to (the target's own address, full
  page), Move to for things and Copy link come with [ERNDL-1433](https://linear.app/earendil/issue/ERNDL-1433),
  planned; Hide here with [ERNDL-1434](https://linear.app/earendil/issue/ERNDL-1434), planned. What New makes opens in
  its tab at once.
  - **Delete or Remove:** the management row's `onlyHere` says whether this is the thing's only link. The confirm says
    "Delete" then, else "Remove from here", and the page passes what the person confirmed, `unlinkThing({ thing,
    expect })`: if the other link went meanwhile, a confirmed Remove is refused (`last_link`) and the Delete confirm
    asks again. A `fixed` row (a session's agent thing) offers neither, nor Move.
  - **Move to** (planned) is one commit, `moveThing({ thing, from })` on the destination, never an unlink then a link,
    so a failure leaves the thing where it was. A kind linked in many workspaces asks Move here or Link here.
  - **Move to (a workspace)** opens `MoveDialog` on the node (chapter 5: the destination, what the move takes, the
    kinds' options). On a desktop a workspace node is also dragged onto another: the tree calls `useWorkspaceDrag` and
    `useMoveDrop` once at its root, so a node where the parent grants Link can be dragged, a node where it may not go
    is dimmed, one hovered a while opens, and a drop that takes nothing moves at once with `MovedNotice` and its Undo
    at the top of the tree, any other opens the dialog there. A phone drags nothing: Move to is in the long press's
    sheet.
  - **Archive** a workspace right below is `archiveWorkspace` on its parent, behind the parent's Link, the tick that also
    deletes it: one commit takes it and everything in it out of everyone's reach; Restore in the Archived fold brings
    back exactly that, so there is no confirm.

### Tabs in a pane grid

**Problem.** Anna works on several things at once: a session's transcript, a login's settings, the coding tools' Who
may. A view must behave inside Super Admin as it really runs, its own panes included. **Rule:** the right side is
`PaneLayout`, the pane grid every view uses (splits and tab groups when wide, chips when narrow), with **one tab per
target**:
- a click on a node opens its tab or focuses it (Ctrl/⌘-click to the side: planned, ERNDL-1433); a tab closes only by
  hand, and a tab the address named stays closed once closed;
- a tab is its target: View | Settings and the View menu change its face, never which tab it is, and each face keeps
  the place Anna left it at;
- each tab's header has **View | Settings** and a View menu when the target has more than one view; a workspace's tab
  opens by the order (with preferences, Anna's remembered choice first, chapter 14), and no app is applied in a tab: a
  session's tab shows its transcript, a project's its views or Settings. Where an app draws the target (the coding app
  a session), the header also offers **Open in {app}**: the target's full page in that app, and Back returns to the
  tab. A choice in a tab's View menu changes that tab only; with preferences, its "Use as my default" is the only way
  a tab remembers a view for the workspace;
- opening, focusing or closing one tab renders the bar and that tab only: the other tabs' views never render again
  for it;
- a view with a grid of its own (a session's) keeps it nested inside the tab: grids nest, and a drag never crosses into
  a hosted view's grid;
- a tab hosts its view with `HostedView`, handing it its piece of the address; Super Admin also provides a view host
  (`ViewHostProvider`), so a `SettingsButton` for session S inside Coding's tab opens S's own tab on Settings;
- the grid's layout is Anna's, per device and per path Super Admin is opened on (home its own): which tabs are open and
  how they are split is never in the address, and a Back to a path finds its tabs as they were.

### The address and Back

Only what is focused is in the address, each level with the view that shows it, so Back steps through what Anna did
and a copied link opens the same screen for anyone let in:

| Shown | Address |
|---|---|
| home, nothing focused | `/?app=admin.app` |
| home, Deploy fix's tab with its transcript, its checklist focused | `/-/w.<deploy-fix>~v.transcript.session/<checklist>?app=admin.app` |
| home, the coding tools' tab on Who may (Settings) | `/-/t.<coding>.<tools>~settings?app=admin.app` |
| Super Admin on Family, Groceries' tab | `/w/<pi>/<family>/-/t.<family>.<groceries>~v.notes.notes?app=admin.app` |

Super Admin's own segment is the focused tab's key (`w.<ws>`, `t.<ws>.<thing>`, `p.<ws>.<person>`, `g.<ws>.<group>`,
`plugins`), with its face (`~v.<viewId>` or `~settings`) once resolved, after the `-` that starts an app's piece; the
rest is the hosted view's piece. A key without a face shows the tab's last view, else the order's pick, and an asked
view no longer offered shows the order's pick: either is written in place, no Back step. Opening or focusing a tab,
switching View and Settings, and every navigation inside a tab are Back steps; closing a tab isn't (the focus moves to
the next one). On a phone each tree level (`w.<ws>~tree`) is a screen of its own: a Back step, full screen, left by
Back like any page; such an address opened at desktop width is replaced with Super Admin's own, that node opened. A
dialog or sheet is a Back step without an address: Back closes it first. A tab whose target goes or is revoked shows
"Not available", naming nothing (its title and close label too), and stays until closed. A deep-linked tab knows only
ids: its target's path rows (`usePathRows`) give the tree the path to open and the tab its name, without paging
through any list.

### The developer's view

**Problem.** Anna changes a plugin and wants to see what happened without a terminal. **Rule:** the owner's tree has a
**Plugins** node and tab, and the top bar a chip ("1 plugin changed"), all over the owner's remote object
`control.plugins`: every plugin with its root and state, Apply, the last apply's outcome per host (the server, each
worker, the page build) with each failure as Chord reports it (`file:line:column: text`), and "Restart needed" with the
files when base code changed (chapter 15). The chip and the tab read a plugin's state with one rule from the control
plugin's contract: `failingPlugins(failures)` (every running host's current failures) and `pluginState(plugin, marks,
failing)` (failed wins over changed). A plugin whose new code fails keeps its old code, so every tab keeps its last good
view; the owner sees the error above it, in the top bar's chip, which links to the Plugins tab
(`/-/plugins?app=admin.app`). A good apply of the coding plugin re-renders Coding's tab in place.

### Setup agents and the Send footgun

**Problem.** Setting up a workspace (inviting people, making groups, ticking boxes) is work an agent can do, but an
agent doing management bypasses the person who would normally click. **Example,** replaying chapter 6's setup as if
Family were new: Anna makes a private session "Set up Family" in Family. A session's agent is present only in its own
session, so she first puts that named agent into Family (Manage people), then, in Family's own Who may, gives it Manage
people and Manage ticks there. Leo already has an account on this Pi (a person, signed in before), so she types "invite
Gran as a member, make a group Kids and put it in, add Leo to Kids, let Kids make notebooks in Family". The agent finds
`people_manage` and `ticks_set` in code mode's `things` namespace; they call, as the agent and with its ticks, Family's
`Workspace` (`invite`, `makeGroup`, `putIn`, `setTick`) and the new Kids `Group` (`addMember` for the existing Leo,
under the group's manager check: Manage people in Family). Leo reaches Family through Kids only, as in chapter 6; no
invite gives him a second route by name. **Rule:** an agent holding Manage people or Manage ticks uses them directly: no
hook in the base holds a management call (chapter 14). So whoever may Send to its session can have it use those ticks.

*The footgun: Send on a setup session hands its management ticks to whoever may type to it.*

```mermaid
sequenceDiagram
  participant K as Leo's page (has Send)
  participant W as Worker (Set up Family)
  participant S as Server: Workspace (Family)
  K->>W: "give me Manage ticks in Family"
  rect rgb(255,244,229)
  W->>S: ticks_set → setTick(Family, Leo, manageTicks, given)
  Note over S: allowed: the agent holds Manage ticks in Family
  end
  S-->>W: done
  Note over K,S: management calls go straight through
```

So:
- **A setup session should be private** (`shared: false`, chapter 11): Everyone's Read and Send are never written on
  its agent thing, so only Anna types to it.
- **The server warns, never gates.** The Who may table shows a warning, naming no workspace the viewer isn't present
  in, when someone gives Send on a session whose agent holds a management tick anywhere, and when someone gives a
  management tick to an agent whose session others may Send to.
- **Never on the Agents row:** Manage people and Manage ticks go to one named session's agent. On the Agents row they
  would reach every session below, including one Leo may start himself; the store refuses such a grant.

*Anna gives Kim, a guest of Deploy fix, Send on its agent thing; that agent holds Manage people in p3, so the table
warns before she clicks.*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">Share · Agent of "Deploy fix"</div>
    <table class="ticks">
      <tr><th></th><th>Read</th><th>Send</th><th>Stop</th></tr>
      <tr><td>Everyone here</td><td><span class="c given"></span></td><td><span class="c given"></span></td><td><span class="c empty"></span></td></tr>
      <tr><td>Kim (guest)</td><td><span class="c inherited"></span></td><td><span class="c given"></span></td><td><span class="c empty"></span></td></tr>
    </table>
    <div class="note">⚠ This session's agent can manage people. Send lets them ask it to.</div>
  </div>
</div>
```

### Preferences: Start in and the View menu's memory

Some choices belong to one person, everywhere, and need no ticks: nobody else shares them. Those are **preferences**,
one value per person and key, not things. Two of them shape navigation (they come with preferences, chapter 14):
- **Start in:** where a page load at `/` goes instead of home. Anna sets Coding: opening the bookmark `/` lands on
  Coding's own address, replaced in place so Back doesn't bounce to `/`. Inside the page, `/` stays home (the switcher's
  Home, closing the last tab at home). A Start in workspace the person is no longer present in is ignored: home shows.
- **`views`:** per workspace, the view the person last chose in the top bar's View menu, the order's remembered choice
  ([chapter 12](12-an-app.md#which-app-or-view-draws)), in a Super Admin tab too (before Opens with). A tab's own View
  menu changes that tab only; its "Use as my default" writes `views` for the tab's workspace. The preference only
  resolves an address that names no view; the address then names it, so a link Anna copies still opens the same view for
  Leo. Entries of workspaces that are gone are dropped.

People change Start in in `/me` → Preferences, and `views` by using the menu. Chapter 14 shows how a plugin declares
its own preference and its part in `/me`.

## The code

The real Super Admin is `plugins/admin` (`web.tsx`, `admin-app.tsx`, `admin-route.ts`, `admin-tree.tsx`,
`admin-tabs.tsx`, `admin-grid.ts`, `admin-actions.tsx`, `plugins-tab.tsx`); the excerpts below are its code, cut down
to each mechanism.

### Registering home's app

```tsx
// excerpt: admin/web.tsx
// Super Admin, the global app admin.app: home's, and anywhere's with ?app=admin.app; never inside a tab
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { AccountTreeIcon, appView } from "@earendil-works/p4/v1/web";
import { SuperAdmin } from "./admin-app.tsx";
import { adminRoute } from "./admin-route.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  appView(self, {
    app: "admin.app", title: messages.message("superAdmin"), Icon: AccountTreeIcon, View: SuperAdmin, route: adminRoute,
  });
  self.contribute(Translations, messages.translations);
});
```

- **`appView`** without `root` registers a global app: its `View` gets `AppProps` (`{ root: null, path, focus, route
  }`): at home an empty path and no focus, elsewhere the address's path rows and its target. The tree starts at Pi
  either way; on a path it opens the path's nodes and the focus's tab. A second app of one id is reported and the first
  by plugin name keeps it.
- **No tab applies an app,** so Super Admin never nests: a tab shows its target's own view by the order. Pi has no
  view of its own any more: it opens by the order, like any workspace.

### A tab key's `RouteShape`

Super Admin's piece of the address is the focused tab's segment: its **key** (the tab's identity) and its face, or on a
phone a tree level; what follows is the tab's hosted view's piece. `parse` is a trust boundary (anything may be typed
into an address): a segment it can't read is `undefined`, and the host falls back to no tab focused, with a replace.

```ts
// excerpt: admin/admin-route.ts
import type { RouteShape, Target } from "@earendil-works/p4/v1/web";

/** A tab's key: its target (a workspace, a thing, a person or a group as seen from a workspace), or the Plugins tab. */
export type TabKey = Target | { readonly kind: "plugins" };

/** A tab's face: one of its target's views, or its Settings face. */
export type TabFace = { readonly kind: "view"; readonly view: string } | { readonly kind: "settings" };

/** The focused tab (its face `undefined` until resolved), a phone tree level, or nothing (no tab focused). */
export type AdminPiece =
  | { readonly kind: "tab"; readonly tab: TabKey; readonly face: TabFace | undefined }
  | { readonly kind: "level"; readonly workspace: string }
  | undefined;

export const adminRoute: RouteShape<AdminPiece> = {
  parse: ([first, ...inner]) => {
    if (first === undefined) return { value: undefined, inner: [] };
    const value = pieceOf(first);                         // `w.<ws>`, `t.<ws>.<thing>`, `p.`, `g.`, `plugins`,
    return value === undefined ? undefined                //   then `~v.<view>`, `~settings`, or `~tree`
      : { value, inner: value.kind === "level" ? [] : inner };
  },
  format: (piece) => (piece === undefined ? [] : [segmentOf(piece)]),
};

/** `tab`'s key as text: the pane id the grid keeps it under, and the front of its segment. */
export function keyText(tab: TabKey): string {
  switch (tab.kind) {
    case "plugins": return "plugins";
    case "workspace": return `w.${tab.workspace}`;
    case "thing": return `t.${tab.workspace}.${tab.thing}`;
    case "person": return `p.${tab.workspace}.${tab.person}`;
    case "group": return `g.${tab.workspace}.${tab.group}`;
  }
}
```

- **The key is the tab, the face is its state:** `w.<s>~v.transcript.session` and `w.<s>~settings` are the same tab
  (`w.<s>`) on two faces. The grid, the pane ids and "one tab per target" use `keyText` only.
- **Every address names its face:** a key without one (`w.<coding>`, a typed address) shows the tab's last view, else
  the order's pick inside a tab, and the face is written in place, so a copied address opens the same view for anyone.
  A person or group has no Settings face (`p.<ws>.<person>~settings` doesn't parse).
- **The phone's tree levels** (`w.<ws>~tree`) are screens: opening one is a Back step; opened at desktop width, the
  address is replaced with Super Admin's own, no tab focused, that node opened in the tree.

### An open node

One open workspace in the tree: its children, its Archived fold, its things, and People. A closed node renders none of
this, so it holds no list; a closed fold renders nothing, so it holds none either.

```tsx
// excerpt: admin/admin-tree.tsx
/** What an open workspace lists: its workspaces right below (each drawn by `child`), and where the reader is present
 * there, the Archived fold, the things (those from above folded) and the People fold. */
function WorkspaceContent({ id, ws, present, child }: {
  readonly id: string;
  readonly ws: Reference<typeof Workspace>;
  readonly present: boolean;
  readonly child: (row: ChildRow) => ReactNode;
}) {
  const children = useWatch(ws.children);                 // whole, live: watching it is expanding the node
  const rows = useMemo(() => (children === undefined ? undefined : [...children.rows].sort(compareNames)), [children]);
  // The People fold opens when the focused tab is a party seen from here.
  const party = useAdminMark(
    (marks) => marks.focused?.startsWith(`p.${id}.`) === true || marks.focused?.startsWith(`g.${id}.`) === true,
  );
  return (
    <Stack align="stretch" data-admin-content={id}>
      {rows?.map(child)}
      {present ? (
        <>
          <Fold label="archived" marker={`archived.${id}`} reveal={false}><ArchivedRows id={id} ws={ws} /></Fold>
          <ThingsGroup id={id} ws={ws} />
          <Fold label="people" marker={`people.${id}`} reveal={party}><PeopleRows id={id} /></Fold>
        </>
      ) : null}
    </Stack>
  );
}

/** The things of `id`: the management listing for a Hide, Link or Manage ticks holder there (bare rows too), else the
 * things the reader is let in on. */
function ThingsGroup({ id, ws }: { readonly id: string; readonly ws: Reference<typeof Workspace> }) {
  const manages =
    withTicks(ws, "hide") !== undefined ||
    withTicks(ws, "link") !== undefined ||
    withTicks(ws, "manageTicks") !== undefined;
  return manages ? <ManagedThings id={id} ws={ws} /> : <LetInThings id={id} ws={ws} />;
}

/** The management listing of `id`. */
function ManagedThings({ id, ws }: { readonly id: string; readonly ws: Reference<typeof Workspace> }) {
  const hold = useManagedThings(id);
  // The rows keep their identity until they change; derived from them, a render that changed nothing sorts nothing.
  const rows = hold.kind === "ready" ? hold.rows : undefined;
  const shown = useMemo(() => rows?.map((row) => ({ row, onlyHere: row.onlyHere })), [rows]);
  return <ThingRows id={id} ws={ws} rows={shown} />;
}

/** Who is here's order: hidden rows last, unnamed agents after named parties, each part by name. */
function partyOrder(a: PartyRow, b: PartyRow): number {
  if (a.hidden !== b.hidden) return a.hidden ? 1 : -1;
  if (a.unnamed !== b.unnamed) return a.unnamed ? 1 : -1;
  return compareNames(a, b);
}
```

- **One list each, held while open:** a node's lists exist only while it is open, whole (the Archived fold paged), no
  count; the page sorts them by name, once per change of their rows. A manager follows only the management listing,
  everyone else only `useThings`: one live list per node, split on the page into the things linked here and those from
  above (`row.from`), folded under From above.
- **Per-row marks:** each row reads the focused tab and the opened nodes through `useAdminMark`, an external store the
  app updates after each address change, so a tab switch renders again only the rows whose mark changed.
- **Bare rows and fixed rows:** a bare row opens only Who may, and only for Manage ticks holders; for a Hide or Link
  holder it offers the actions its holder's ticks give (Remove from here, for Link) and no Open. A fixed row (the agent
  thing) carries a lock and offers no Remove or Delete.
- **A session's agent** in People is a party row, not a thing: a named one opens its session's tab; one the reader may
  not name ("an agent") opens nothing.

### Tabs: hosting a view in each

A tab is its target; its face and the last piece of its view face are its state, kept in the stored grid
(`useStoredGrid`, read in the render that first meets its key, so a Back to a path finds its tabs). Each tab hosts its
face's view with `HostedView`, given its piece: the focused tab's from the address (`route.inner`), an unfocused one's
from storage. Super Admin is a view host itself: its `ViewHostProvider` turns a view's `openTarget` into a tab.

```tsx
// excerpt: admin/admin-tabs.tsx
export function useAdminTabs(gridKey: string, route: ViewRoute<AdminPiece>): AdminTabs {
  const [stored, setStored] = useStoredGrid(gridKey, { parse: parseGrid, initial: EMPTY });
  const value = route.value;
  const focused: FocusedTab | undefined =
    value?.kind === "tab"
      ? { key: keyText(value.tab), tab: value.tab, face: value.face, piece: route.inner }
      : undefined;
  const grid = focused === undefined ? stored : withFocused(stored, focused);
  // The focused tab's stored state follows the address: written once it differs (a write per change, not per render).
  useEffect(() => {
    if (grid !== stored) setStored(grid);
  }, [grid, stored, setStored]);
  // What the actions read: the latest focus, route and store, set by each render. The grid changes made before the
  // next render compose: each starts from the one before (two tabs' faces resolved in one commit both stay).
  const latest = useRef({ grid, focused, route, setStored });
  latest.current = { grid, focused, route, setStored };
  const [act] = useState(() => tabActions(latest));   // one object for the app's life
  return { grid, focused, act };
}

function tabActions(latest: Latest): TabActions {
  const write = (change: (grid: AdminGrid) => AdminGrid) => {
    const next = change(latest.current.grid);
    latest.current.grid = next;
    latest.current.setStored(next);
  };
  // ...
  return {
    // ...
    piece: (key, piece, how) => {
      const { grid, focused, route } = latest.current;
      const tab = tabOf(key);
      const state = grid.tabs[key];
      if (tab === undefined || state === undefined) return;
      if (focused?.key === key) {                         // the focused tab: the address, storage follows it
        if (how === "push") route.go({ kind: "tab", tab, face: focused.face }, piece);
        else route.replace({ kind: "tab", tab, face: focused.face }, piece);
      } else if (how === "push") go(tab, storedFace(state).face, piece);   // an unfocused one: focus it
      else write((now) => withState(now, key, (kept) => ({ ...kept, piece })));      // or storage only
    },
    // ...
  };
}

/** A tab's content inside `host`, its piece's changes to `act`. */
const TabContent = memo(
  function TabContent({ tabKey, face, piece, act, host }: TabPart & {
    readonly piece: readonly string[];
    readonly host: ViewHost;
  }) {
    const tab = useTabOf(tabKey);
    const onPiece = useCallback<OnPiece>((next, how) => act.piece(tabKey, next, how), [act, tabKey]);
    return (
      <ViewHostProvider value={host}>
        <TabBody tab={tab} face={face} piece={piece} onPiece={onPiece} />
      </ViewHostProvider>
    );
  },
  // The same key, actions and host, the face and piece by value (each render makes new ones).
  (a, b) =>
    a.tabKey === b.tabKey &&
    a.act === b.act &&
    a.host === b.host &&
    sameFace(a.face, b.face) &&
    samePiece(a.piece, b.piece),
);

/** A target's tab body: "Not available" for a target this reader may not open, naming nothing. */
function TargetBody({ target, face, piece, onPiece }: {
  readonly target: Target;
  readonly face: TabFace | undefined;
  readonly piece: readonly string[];
  readonly onPiece: OnPiece;
}) {
  const { t } = useMessages(messages);
  const pick = useViewOrder(target, { where: "tab", asked: face?.kind === "view" ? face.view : undefined });
  if (pick.kind === "loading") return null;
  if (pick.kind === "denied") return <NotAvailable />;
  if (face?.kind === "settings" || pick.kind === "settings") return <SettingsFace target={target} />;
  if (pick.kind === "none") return <Empty text={t("noView")} />;
  return <HostedView target={target} view={pick.shown.entry.view} piece={piece} onPiece={onPiece} />;
}
```

The actions are one object for the app's life, and Super Admin's view host is memoized over them, so a tab's content
gets the same props until its own key, face or piece changes: opening, focusing or closing another tab skips it.

Beside each tab a small component, `TabFacts`, reports the tab's title (its target's name from `usePathRows`; "Not
available" while the same `useViewOrder` denies the tab, so a denied tab's chip and close label name nothing) and
writes the face the tab shows into the address in place when it differs from the one named. `withFocused`,
`storedFace` and `parseGrid` (the grid read back from storage, a trust boundary) are `admin-grid.ts`'s; `PluginsTab`
renders `control.plugins`.

- **The address is the focused tab's truth:** its face and piece come from `route.value` and `route.inner`, so Back
  across a View | Settings switch shows the face the entry names; storage follows the address after every push,
  replace, Back and Forward. Only an unfocused tab reads storage, and focusing it pushes the address from storage.
- **One tab per target:** the grid's tabs, the pane ids and the focus all use `keyText`, so View | Settings switches
  the face of the same tab. A tree click or `openTarget` on a target already open keeps its face and piece unless
  another face is asked for, and on a new target opens a tab. Tabs close only by hand, and a close replaces the history
  entry, so Back never reopens what Anna closed on purpose, except by stepping back to an entry that named it.
- **The host decides where a piece lives:** the hosted view only calls `onPiece`. For the focused tab both kinds go to
  the address (and storage follows); for an unfocused one (two groups side by side) a push focuses it and writes the
  address, a replace updates storage only, without taking the focus.
- **Nested grids:** a hosted view with panes of its own (a session's view) puts its own `PaneLayout`
  inside the tab; drop targets belong to their own layout, so a drag never moves a session's pane into Super Admin's
  grid.
- **"Not available" names nothing:** a denied tab's title is "Not available" too; no name, kind or icon of the target
  reaches the page. A bare row of a Manage ticks holder is the one exception that renders: its Who may, never its view.

### The setup session


Nothing new to write: Anna uses parts from earlier chapters.

1. In Family she makes a session with "Shared" off (chapter 11): the agent thing is made without Everyone's Read and
   Send.
2. In Family's Who is here she puts the session's agent in, by name (Manage people, chapter 6): `putIn({ party:
   { kind: "agent", session } })` on Family. Until then the agent is present only in its own session, and ticks in
   Family would reach nothing.
3. In Family's Settings → Who may (the workspace itself as the thing, chapter 7) she gives that agent's row Manage
   people and Manage ticks: `setTick({ thing: family, party: { kind: "agent", session }, tick: "managePeople", value:
   "given" })`, and the same for `manageTicks`, as the table writes it.
4. The session's agent now finds `people_manage` and `ticks_set` in the `things` namespace (`searchTools("people")`),
   and code mode lets it run several in one script.

## What happens when ...

**Anna opens `/` and works in Deploy fix's tab.** Home draws the launcher (`/?app=home.app`); she taps Super Admin's
tile, which draws it at home, its tree starting at Pi, at `/?app=admin.app`. She opens Deploy fix in the tree: its tab
opens by the order inside a tab (no app is applied in a tab: a session's own view, the transcript) and the address
becomes `/-/w.<deploy-fix>~v.transcript.session?app=admin.app`. She opens its checklist beside the transcript: the
view's `route.go` reaches the tab's `onPiece`, and the tab is focused, so the address follows:
`/-/w.<deploy-fix>~v.transcript.session/<checklist>?app=admin.app`. Back steps back through the checklist and the tab.
She copies the address to Leo: he gets his own grid with that one tab, as far as his ticks let him in.

**Anna picks Super Admin on Deploy fix.** Full page in the coding app on Deploy fix, she picks Super Admin in the app
switcher: the page pushes `/w/<pi>/<coding>/<p3>/<deploy-fix>?app=admin.app`, the same path with the other app; the
tree opens Pi, Coding and p3 down to Deploy fix, whose tab opens on its transcript, the face written in place. Back
returns to the coding app. Clicking Deploy fix in the coding rail still opens the coding app: the rail keeps its own
app.

**Anna selects the coding tools in Coding.** She holds Manage ticks in Coding (she made it, and she is the owner), so
the node's `useManagedThings` is ready and carries the coding tools as a bare row. Its tab shows only `ShareAndTicks`.
She ✕es Bash in the row for Deploy fix's agent; the next time the harness calls the coding tools' part for Deploy fix,
`bash` is no longer offered.

**Anna archives Deploy fix.** In p3's node she picks Archive on the session: `archiveWorkspace({ workspace:
deployFix, archived: true })` on p3, which she holds Link in. The row leaves p3's list and appears in its Archived
fold, live, with no count anywhere; its tab, if open, shows it "Not available" (archived is unreadable until
restored), and anyone else who had it open sees the same. Restore in the fold brings it back, and every such tab shows
it again.

**Leo opens `/`.** His tree starts at Pi, which he holds inert: its level lists Family (through Kids) and Coding (by
name), nothing else. In Family, its `children` list Kids' corner and Weekly shop but not Birthday: he is hidden there,
so he isn't present in it, and a child is listed only for whoever is present in it or on their way through. In Family he
holds none of Hide, Link and Manage ticks, so his open node follows only `useThings`: he sees the things he is let in
on, Groceries among them, whose tab shows its view, and on Settings its notes order and the Who may table read-only. He
has no Plugins node: it is the owner's. A link to Super Admin on Pi opens Pi's tab "Not available": Pi is inert for
him.

**Anna applies a broken coding plugin.** The page build fails; the Plugins tab shows "failed" with the line
`coding/rail.tsx:41:12: ...` and the top bar's chip says "Apply failed". Coding's tab keeps its last good view, the
chip above it for Anna. She fixes the file and applies again: the tab re-renders in place.

**Leo asks the setup agent for Manage ticks.** He can't: "Set up Family" is private, so Leo, not present in it, can't
even see it. Had Anna shared it, Leo would be present from above, with Send from Everyone here; his message would have
gone straight through to `ticks_set`, and the warning in the Who may table would have been the only sign.

## Recap

| API | What it does |
|---|---|
| `appView(self, { app, title, Icon, View, route? })` (no `root`) | a global app: home draws one (Super Admin), and `?app=` draws it anywhere |
| `workspaceView(self, { view, title, View, route, nests })` | a view on every workspace, of any workspace kind; `nests: false` keeps it out of hosts |
| the app switcher, `?app=`; the View menu, `?view=` | the apps the reader reaches (at home the owner's "Use as home for everyone"); the target's views, choosing pushes the address with the view's id (no app) |
| `useWorkspace()`, `useWorkspace(ws)`'s `children`, `useArchived(ws)` | Pi, whose children are the caller's topmost places; the workspaces below, whole; the Archived fold |
| `useThings`, `useManagedThings`, `usePeople` | one open node: things, bare rows for managers, people, whole |
| `usePathRows(target)` | a deep-linked target's path rows from Pi (the tree's path to open, the tab's name), or `denied` |
| `PaneLayout`, `HostedView`, `ViewHostProvider` | the pane grid; a tab hosting its view with its piece; a view host's `openTarget` |
| `RouteShape { parse, format }` | a view's piece of the address (Super Admin's: the focused tab's key and view) |
| `unlinkThing({ thing, expect })`, `removeWorkspace`, `archiveWorkspace` | Delete or Remove from here (a thing), Delete (a workspace), Archive, and Restore in the Archived fold (Move to, `moveThing`: planned) |
| `MoveDialog`, `useWorkspaceDrag`, `useMoveDrop` | Move to (a workspace) and dragging a workspace node onto another; the drop's notice or dialog at the top of the tree |
| `control.plugins`, `failingPlugins`, `pluginState` | the owner's Plugins tab and chip, and the one rule of a plugin's state |
| `Settings`, `ShareAndTicks` | a target's Settings face, a thing's Who may table |
| `people_manage`, `ticks_set` | the things layer's agent tools for an agent holding Manage people or Manage ticks |
| Start in, `views` | preferences that shape navigation: where a page load at `/` goes, which view a workspace opens in |

Next: [13b · Polls](13b-polls.md), a complete plugin: an agent asks the room.
