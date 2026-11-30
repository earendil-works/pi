# 13 · Super Admin and setup agents

## The use case

Anna owns this Pi. By now it holds Family with Groceries, Kids' corner, the session "Weekly shop" and Birthday, Coding
with the project p3 and its session "Deploy fix", and logins, coding tools and session defaults spread over all of it.
She wants one place to look at the whole tree, open what she needs side by side and change who may do what, without
opening each app; and when she changes a plugin, to see it reload there. Looking back at chapter 6, she also wants the
boring part of setting up a place done by an agent next time: inviting, putting people into groups, ticking boxes; this
chapter replays Family's setup that way. Leo opens the same page and sees only his part of the tree.

## What you'll learn

- **Home and family-wide views:** Super Admin registered as the home view (`homeView`) and on every workspace
  (`workspaceView`, `nests: false`), and how the View menu picks one.
- **The tree:** Super Admin built from the lists you know (`useRoots`, `useChildren` with its Archived fold,
  `useThings`, `useManagedThings`, `useWorkspacePeople`), deep links through `useLocate`, and the actions a node offers.
- **Tabs in a pane grid:** one tab per target in `PaneLayout`, each hosting a view with its piece of the address
  (`HostedView`, a tab key's `RouteShape`), and `HostProvider` so a view inside a tab opens other targets as tabs.
- **The developer's view:** the owner's Plugins tab over `control.plugins`.
- **Setup agents:** a session's agent holding Manage people or Manage ticks (`people_manage`, `ticks_set`), and the
  Send footgun.
- **Preferences, as a person meets them:** Start in, and the View menu's memory (`views`). Chapter 14 shows how a
  plugin declares one.

## What Anna sees

*Home (`/`) for the owner: the tree from Pi on the left; on the right two tabs, the coding app running as it is with
Deploy fix open, and the coding tools' Who may. The coding tools are a bare row: Anna isn't let in on them, but she may
set their ticks.*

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
      <div class="row on"><span class="badge k-workspace">W</span> Coding</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-login">L</span> OpenAI</div>
      <div class="row muted">&nbsp;&nbsp;<span class="badge">T</span> Coding tools <span class="chip">bare row</span></div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-workspace">W</span> p3</div>
      <div class="row">&nbsp;&nbsp;&nbsp;&nbsp;<span class="badge k-session">S</span> Deploy fix</div>
      <div class="row">&nbsp;&nbsp;&nbsp;&nbsp;<span class="muted">▸ Archived</span></div>
      <div class="row">&nbsp;&nbsp;<span class="muted">▸ From above</span></div>
    </div>
    <div class="main">
      <div class="row"><span class="chip">Coding ×</span> <span class="chip">Coding tools ×</span></div>
      <div class="row"><b>Coding</b> <span class="btn">View</span><span class="btn">Settings</span> <span class="muted">View ▾</span></div>
      <div class="row"><span class="muted">the coding app: its rail, Deploy fix with its transcript and checklist panes</span></div>
      <div class="note">The address: /w.&lt;coding&gt;~v.coding.app/&lt;deploy-fix&gt;/&lt;checklist&gt;. Back steps back through what Anna clicked, in the tab as full page.</div>
    </div>
  </div>
</div>
```

## The concept

### Home, and one view on every workspace

**Problem.** Super Admin must be everyone's start, and on every workspace of every family member, also of ones a
plugin installs next year. A family member's `views` (chapter 12) belong to that family member only. **Example:** Anna
opens `/`; later she works in Deploy fix inside the coding app and wants Super Admin on Deploy fix without leaving it.
**Rule:**
- **`/` is home:** the base's home view over the person's topmost workspaces, for everyone (the owner's is Pi). One
  view per install registers for it with `homeView`: Super Admin. There is no launcher; `things.pi` names Super Admin
  as its own view.
- **A view registers for the whole workspace family** with `workspaceView`, or with one family member's page part.
  The **View menu** in the top bar lists both, plus the app view the workspace inherits, for the workspace the page
  shows (inside the coding app with Deploy fix open, the menu is Deploy fix's); at home there is none. Choosing pushes
  the address with the view's id: `/w/<deploy-fix>?view=things.admin`. Which view opens follows the order in
  [chapter 12](12-an-app.md#which-view-opens).
- **Super Admin never runs inside a host** (`nests: false`): it hosts every other view in its tabs, so no tab, app or
  remembered choice renders it nested; the order skips it there.

### The tree is the lists you know

Super Admin is built in; no plugin writes it. It is worth reading anyway, because it uses only public lists and parts,
so your app's own admin pane is built the same way.

- **Where the tree starts:** at home, at the caller's topmost workspaces (`useRoots()`; Pi for the owner). Opened on a
  workspace (`/w/<family>?view=things.admin`), at that workspace, which the caller must be present in, like any view.
  Leo isn't present in Pi: at home his tree starts at Family (through Kids) and Coding (by name, chapter 6); Super
  Admin on Pi is denied for him like any address he isn't in. Birthday, where he is hidden, isn't in his tree.
- **Each open node** holds its own lists; a closed node holds none. Every list pages with its own "more" and shows no
  count, so nothing tells a reader how much there is that they can't open. An open workspace lists:
  - the workspaces right below the caller is present in (`useChildren(ws, { archived: false })`);
  - **Archived**, a fold: those archived by their own mark (`useChildren(ws, { archived: true })`); a child archived
    from above stays in the list, greyed, marked "archived", never naming the workspace above;
  - its things: `useThings` for whoever is let in, the management listing `useManagedThings` for Hide, Link and Manage
    ticks holders (chapter 12), with bare rows (`letIn: false`) for things they aren't let in on. That is how Anna
    reaches the coding tools' Who may;
  - **From above**, with **Hidden** inside it for Hide holders: one paged list of what comes down, the management
    listing for managers, so a Hide holder can hide an inherited thing they can't open;
  - **People**: `useWorkspacePeople(ws)`, the persons, groups and agents put in or coming down, under chapter 6's rules
    (a guest sees no other members).
- **Actions** sit in each node's ⋯ menu (a sheet on a long press on a phone) and show only when the reference has the
  member their tick gives, so nothing is offered and then refused: Open, Open to the side, Go to (the target's own
  address, full page; Back returns), New, Add existing, Rename, Move to, Hide here, Delete or Remove from here, Archive
  or Restore, Who may, Invite, Copy link.
  - **Delete or Remove:** the management row's `onlyHere` says whether this is the thing's only link. The confirm says
    "Delete" then, else "Remove from here", and the page passes what the person confirmed, `unlinkThing({ thing,
    expect })`: if the other link went meanwhile, a confirmed Remove is refused (`last_link`) and the Delete confirm
    asks again. A `fixed` row (a session's agent thing) offers neither, nor Move.
  - **Move to** is one commit, `moveThing({ thing, from })` on the destination, never an unlink then a link, so a
    failure leaves the thing where it was. A kind linked in many workspaces asks Move here or Link here.
  - **Archive** a workspace right below is `archiveThing` on its parent, behind the parent's Link, the tick that also
    deletes it; Restore undoes it, so there is no confirm.

### Tabs in a pane grid

**Problem.** Anna works on several things at once: the coding app, a session's transcript, a login's settings. An app
must behave inside Super Admin as it really runs, its own panes included. **Rule:** the right side is `PaneLayout`, the
pane grid every view uses (splits and tab groups when wide, chips when narrow), with **one tab per target**:
- a click on a node opens its tab or focuses it; Ctrl/⌘-click opens it to the side; a tab closes only by hand;
- each tab's header has **View | Settings** and a View menu when the target has more than one view; a workspace's tab
  opens Opens with, else its own view, else Settings, and offers the app it inherits in that menu;
- an app view runs in its tab as it is, its rail and its own grid nested inside the tab: grids nest, and a drag never
  crosses into a hosted view's grid;
- a tab hosts its view with `HostedView`, handing it its piece of the address; Super Admin also provides a host
  (`HostProvider`), so a `SettingsButton` for session S inside Coding's tab opens S's own tab on Settings;
- the grid's layout is Anna's, per device: which tabs are open and how they are split is never in the address.

### The address and Back

Only what is focused is in the address, each level with the view that shows it, so Back steps through what Anna did
and a copied link opens the same screen for anyone let in:

| Shown | Address |
|---|---|
| home, nothing focused | `/` |
| home, Coding's tab with the coding app, Deploy fix open, its checklist focused | `/w.<coding>~v.coding.app/<deploy-fix>/<checklist>` |
| home, the coding tools' tab on Who may (Settings) | `/t.<coding>.<tools>~settings` |
| Super Admin opened on Family, Groceries' tab | `/w/<family>/t.<family>.<groceries>~v.notes.notes?view=things.admin` |

The tab key (`w.<ws>`, `t.<ws>.<thing>`, `p.<ws>.<person>`, `g.<ws>.<group>`, `plugins`) is Super Admin's own segment,
always with its view (`~v.<viewId>` or `~settings`); the rest is the hosted view's piece. Opening or focusing a tab,
switching View and Settings, and every navigation inside a tab are Back steps; closing a tab isn't (the focus moves to
the next one). A dialog or sheet is a Back step without an address: Back closes it first. A tab whose target goes or is
revoked shows "Not available", naming nothing, and stays until closed. A deep-linked tab knows only ids: it finds its
target with `useLocate`, which also gives the tree the path to open, without paging through any list.

### The developer's view

**Problem.** Anna changes a plugin and wants to see what happened without a terminal. **Rule:** the owner's tree has a
**Plugins** node and tab, and the top bar a chip ("1 plugin changed"), all over the owner's remote object
`control.plugins`: every plugin with its root and state, Apply, the last apply's outcome per host (the server, each
worker, the page build) with each failure as Chord reports it (`file:line:column: text`), and "Restart needed" with the
files when base code changed (chapter 15). A plugin whose new code fails keeps its old code, so every tab keeps its
last good view; the owner sees the error above it. A good apply of the coding plugin re-renders Coding's tab in place.

### Setup agents and the Send footgun

**Problem.** Setting up a workspace (inviting people, making groups, ticking boxes) is work an agent can do, but an
agent doing management bypasses the person who would normally click. **Example,** replaying chapter 6's setup as if
Family were new: Anna makes a private session "Set up Family" in Family. A session's agent is present only in its own
session, so she first puts that named agent into Family (Manage people), then, in Family's own Who may, gives it Manage
people and Manage ticks there. Leo already has an account on this Pi (a person, signed in before), so she types "invite Gran as a
member, make a group Kids and put it in, add Leo to Kids, let Kids make notebooks in Family". The agent finds
`people_manage` and `ticks_set` in code mode's `things` namespace; they call, as the agent and with its ticks, Family's
`Workspace` (`invite`, `makeGroup`, `putIn`, `setTick`) and the new Kids `Group` (`addMember` for the existing Leo,
under the group's manager check: Manage people in Family). Leo reaches Family through Kids only, as in chapter 6; no
invite gives him a second route by name. **Rule:** an agent holding Manage people or Manage ticks uses them directly,
without approval: no gate holds a management call (chapter 14). So whoever may Send to its session can have it use those
ticks.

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
  Note over K,S: no approval gate: management calls go straight through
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
- **`views`:** per workspace, the view the person last chose in the View menu, the order's remembered choice
  ([chapter 12](12-an-app.md#which-view-opens)). It only resolves an address that names no view; the address then names
  it, so a link Anna copies still opens the same view for Leo. Entries of workspaces that are gone are dropped.

People change Start in in `/me` → Preferences, and `views` by using the menu. Chapter 14 shows how a plugin declares
its own preference and its part in `/me`.

## The code

The real Super Admin is the things plugin's (`admin-view.tsx` and its neighbours); the sketches below show each
mechanism with the real names and shapes, in plain HTML.

### Registering home and a family-wide view

```tsx
// excerpt: things/web.tsx
// Super Admin as home and on every workspace; never inside a host
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { homeView, workspaceView } from "@earendil-works/p4/v1/web";
import { adminRoute } from "./admin-route.ts";
import { AdminHome, AdminView } from "./admin-view.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  homeView(self, { View: AdminHome, route: adminRoute });
  workspaceView(self, { view: "things.admin", title: messages.message("superAdmin"), View: AdminView, route: adminRoute, nests: false });
  self.contribute(Translations, messages.translations);
});
```

- **`homeView`** has no `view` id and its `View` gets `{ route }`, no workspace: home has none. A second registration is
  reported and the first by plugin name wins.
- **`nests: false`** keeps Super Admin out of every host: a tab's View menu doesn't offer it, and a `setView` naming it
  is skipped inside a tab.
- **Pi's own view** is this one by id: `things.pi`'s page part lists `{ view: "things.admin" }` without a `View`.

### A tab key's `RouteShape`

Super Admin's piece of the address is the focused tab's key and its view; what follows is the tab's hosted view's
piece. `parse` is a trust boundary (anything may be typed into an address): a key it can't read is `undefined`, and the
host falls back to no tab focused, with a replace.

```ts
// things/admin-route.ts: Super Admin's piece of the address: the focused tab (its target and view), then that view's piece.
import type { RouteShape, Target } from "@earendil-works/p4/v1/web";

/** A tab's target: a workspace, a thing, person or group as seen from a workspace (the base's `Target`), or Plugins. */
export type TabTarget = Target | { readonly kind: "plugins" };
/** What the tab shows: a view by id, the Settings face, or nothing named yet (the order resolves it, in place). */
export type TabFace = { kind: "view"; view: string } | { kind: "settings" } | { kind: "unnamed" };
export type Tab = { readonly target: TabTarget; readonly face: TabFace };

/** The focused tab, or undefined when none is. No `opens`: the View menu stays the page's workspace's. */
export const adminRoute: RouteShape<Tab | undefined> = {
  parse: (segments) => {
    if (segments.length === 0) return { value: undefined, inner: [] };
    const tab = parseKey(segments[0]);
    return tab === undefined ? undefined : { value: tab, inner: segments.slice(1) };
  },
  format: (tab) => (tab === undefined ? [] : [keyOf(tab)]),
};

/** `w.<ws>~v.coding.app`, `t.<ws>.<thing>~settings`, `plugins`. */
export function keyOf({ target, face }: Tab): string {
  const front =
    target.kind === "workspace" ? `w.${target.workspace}`
    : target.kind === "thing" ? `t.${target.workspace}.${target.thing}`
    : target.kind === "person" ? `p.${target.workspace}.${target.person}`
    : target.kind === "group" ? `g.${target.workspace}.${target.group}`
    : "plugins";
  return face.kind === "view" ? `${front}~v.${face.view}` : face.kind === "settings" ? `${front}~settings` : front;
}

const ID = /^[^.~]+$/;                                    // ids never hold the key's separators
const VIEW = /^[a-z0-9][a-z0-9._-]{0,63}$/;               // a view id's characters

function parseKey(key: string): Tab | undefined {
  const [front, suffix, ...extra] = key.split("~");
  if (extra.length > 0) return undefined;
  const face: TabFace | undefined =
    suffix === undefined ? { kind: "unnamed" }
    : suffix === "settings" ? { kind: "settings" }
    : suffix.startsWith("v.") && VIEW.test(suffix.slice(2)) ? { kind: "view", view: suffix.slice(2) }
    : undefined;
  if (face === undefined) return undefined;
  if (front === "plugins") return { target: { kind: "plugins" }, face };
  const [tag, workspace, id, ...rest] = front.split(".");
  if (rest.length > 0 || workspace === undefined || !ID.test(workspace)) return undefined;
  if (tag === "w" && id === undefined) return { target: { kind: "workspace", workspace }, face };
  if (id === undefined || !ID.test(id)) return undefined;
  if (tag === "t") return { target: { kind: "thing", workspace, thing: id }, face };
  if (tag === "p") return { target: { kind: "person", workspace, person: id }, face };
  if (tag === "g") return { target: { kind: "group", workspace, group: id }, face };
  return undefined;
}
```

- **Every address names its view:** a key without one (`w.<coding>`, Go to's input, an old link) is resolved by the
  order inside a tab (Opens with, its own view, Settings) and replaced in place with the id, so a copied address opens
  the same view for anyone. A denied tab's key carries none.
- **The phone's tree levels** (`w.<ws>~tree`, `~above`, `~people`, `~archived`) are further suffixes the real parser
  reads; the sketch leaves them out.

### An open node

One open workspace in the tree: its children, its Archived fold, its things, and People. A closed node renders none of
this, so it holds no list.

```tsx
// things/admin-tree.tsx (sketch): one open workspace node and its groups. The real tree writes these rows into one
// tree store that Elanor's FileTree draws.
import { type ReactNode, useState } from "react";
import { partyKey } from "@earendil-works/p4/v1";
import {
  useAction, useChildren, useManagedThings, useMessages, useThings, useWorkspacePeople,
} from "@earendil-works/p4/v1/web";
import type { TabTarget } from "./admin-route.ts";
import { messages } from "./messages.ts";

type Open = (target: TabTarget) => void;

export function OpenNode({ workspace, onOpen }: { workspace: string; onOpen: Open }) {
  const { t } = useMessages(messages);
  const children = useChildren(workspace, { archived: false });
  const things = useThings(workspace, { from: "here" });
  const managed = useManagedThings(workspace, { from: "here" });     // denied unless Hide, Link or Manage ticks here
  const list = managed.kind === "ready" ? managed : things.kind === "ready" ? things : undefined;
  const action = useAction();
  return (
    <ul>
      {children.kind === "ready" && children.rows.map((row) => (
        <WorkspaceNode key={row.workspace} workspace={row.workspace} name={row.name} archived={row.archived.kind === "above"} onOpen={onOpen} />
      ))}
      {children.kind === "ready" && children.moreAfter && <li><button onClick={() => action.run((ctx) => children.more(ctx))}>{t("more")}</button></li>}
      <Fold title={t("archived")}><ArchivedChildren workspace={workspace} onOpen={onOpen} /></Fold>
      {list?.rows.map((row) => (
        <li key={row.thing}>
          <button disabled={!row.letIn} onClick={() => onOpen({ kind: "thing", workspace, thing: row.thing })}>
            {row.fixed && "🔒 "}{row.name} {row.letIn ? "" : t("bareRow")}
          </button>
        </li>
      ))}
      {list?.moreAfter && <li><button onClick={() => action.run((ctx) => list.more(ctx))}>{t("more")}</button></li>}
      <Fold title={t("people")}><People workspace={workspace} onOpen={onOpen} /></Fold>
    </ul>
  );
}

/** A folded group: its list is mounted, so read, only while it is open. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <li><button onClick={() => setOpen(!open)}>{open ? "▾" : "▸"} {title}</button>{open && children}</li>;
}

/** The workspaces right below archived by their own mark, paged, no count. */
function ArchivedChildren({ workspace, onOpen }: { workspace: string; onOpen: Open }) {
  const archived = useChildren(workspace, { archived: true });
  if (archived.kind !== "ready") return null;
  return <ul>{archived.rows.map((row) => <WorkspaceNode key={row.workspace} workspace={row.workspace} name={row.name} archived onOpen={onOpen} />)}</ul>;
}

/** Persons, groups and agents here and coming down, under the people rules. */
function People({ workspace, onOpen }: { workspace: string; onOpen: Open }) {
  const people = useWorkspacePeople(workspace);
  if (people.kind !== "ready") return null;
  return (
    <ul>
      {people.rows.map((row) => (
        <li key={partyKey(row.party)}>
          {row.party.kind === "person" ? <button onClick={() => onOpen({ kind: "person", workspace, person: row.party.person })}>{row.label}</button>
            : row.party.kind === "group" ? <button onClick={() => onOpen({ kind: "group", workspace, group: row.party.group })}>{row.label}</button>
            : row.label}
        </li>
      ))}
    </ul>
  );
}

/** A workspace in the tree: closed, it holds no list; open, its groups. Greyed when archived. */
function WorkspaceNode({ workspace, name, archived, onOpen }: { workspace: string; name: string; archived: boolean; onOpen: Open }) {
  const [open, setOpen] = useState(false);
  return (
    <li className={archived ? "archived" : undefined}>
      <button onClick={() => setOpen(!open)}>{open ? "▾" : "▸"}</button>
      <button onClick={() => onOpen({ kind: "workspace", workspace })}>{name}</button>
      {open && <OpenNode workspace={workspace} onOpen={onOpen} />}
    </li>
  );
}
```

- **One list each, held while open:** a node's lists exist only while it is open, each with its own "more" and no
  count. From above and Hidden (left out here) are one more list, `useManagedThings(workspace, { from: "above" })` for
  managers, else `useThings(workspace, { from: "above" })`.
- **Bare rows and fixed rows:** a bare row opens only Who may, and only for Manage ticks holders; a fixed row (the
  agent thing) carries a lock and offers no Move, Remove or Delete.
- **A session's agent** in People is a party row, not a thing: it opens its session's tab when the reader is present
  in that session, and names the session only then (here it is just its label).
- **Deep links:** a tab restored from the address whose node isn't loaded yet comes from `useLocate`, whose `path` opens
  and pins its ancestors before their parents' pages load.

### Tabs: hosting a view in each

Each tab hosts its view with `HostedView`, given its piece: the focused tab's from the address (`route.inner`), an
unfocused one's from the stored grid. Super Admin is a host itself: its `HostProvider` turns a view's `openTarget` into
a tab.

```tsx
// things/admin-tabs.tsx (sketch): the right side: one tab per target in the pane grid, each hosting its view.
import {
  HostedView, HostProvider, type OnPiece, PaneLayout, type PaneNode, Settings, type Target, useComponent, useLocate,
  useMessages, type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { keyOf, type Tab } from "./admin-route.ts";
import { PluginsTab } from "./plugins-tab.tsx";
import { messages } from "./messages.ts";

/** The grid's state: the pane tree and each tab with the piece it had last (kept per person and device). */
export type Grid = { readonly tree: PaneNode; readonly tabs: ReadonlyMap<string, { tab: Tab; piece: readonly string[] }> };

export function AdminTabs({ grid, setGrid, route }: { grid: Grid; setGrid: (grid: Grid) => void; route: ViewRoute<Tab | undefined> }) {
  const Layout = useComponent(PaneLayout);
  const focused = route.value === undefined ? undefined : keyOf(route.value);
  // Open or focus a target's tab, with a face: a history entry (Super Admin's openTarget, and a click in the tree).
  const show = (tab: Tab) => route.go(tab, grid.tabs.get(keyOf(tab))?.piece ?? []);
  const panes = [...grid.tabs.entries()].map(([key, { tab, piece }]) => ({
    id: key,
    title: tabTitle(tab),
    closable: true,
    header: <TabHeader tab={tab} onFace={(face) => route.go({ ...tab, face })} />,
    render: () => {
      const here = key === focused;
      // The focused tab's piece lives in the address; an unfocused tab's in the grid, and only a push focuses it.
      const onPiece: OnPiece = (next, how) =>
        here ? (how === "push" ? route.go(tab, next) : route.replace(tab, next))
        : how === "push" ? route.go(tab, next)
        : setGrid({ ...grid, tabs: new Map(grid.tabs).set(key, { tab, piece: next }) });
      return (
        <HostProvider value={{ openTarget: (target, face) => show({ target, face: face === "settings" ? { kind: "settings" } : { kind: "unnamed" } }) }}>
          <TabBody tab={tab} piece={here ? route.inner : piece} onPiece={onPiece} />
        </HostProvider>
      );
    },
  }));
  return (
    <Layout panes={panes} tree={grid.tree} onChange={(tree) => setGrid({ ...grid, tree })} focused={focused}
      onFocus={(key) => { const entry = grid.tabs.get(key); if (entry) route.go(entry.tab, entry.piece); }} />
  );
}

/** What a tab shows: the owner's Plugins tab, or a target's. */
function TabBody({ tab, piece, onPiece }: { tab: Tab; piece: readonly string[]; onPiece: OnPiece }) {
  if (tab.target.kind === "plugins") return <PluginsTab />;
  return <TargetBody target={tab.target} face={tab.face} piece={piece} onPiece={onPiece} />;
}

/** "Not available" naming nothing, the Settings face, or the target's view hosted with its piece. */
function TargetBody({ target, face, piece, onPiece }: { target: Target; face: Tab["face"]; piece: readonly string[]; onPiece: OnPiece }) {
  const { t } = useMessages(messages);
  const located = useLocate(locateArgs(target));            // keyed and live: a revoke turns it denied
  if (located.kind === "loading") return null;
  if (located.kind === "denied") return <p>🔒 {t("notAvailable")}</p>;
  if (face.kind === "view") return <HostedView target={target} view={face.view} piece={piece} onPiece={onPiece} />;
  if (face.kind === "settings" && (target.kind === "workspace" || target.kind === "thing")) return <Settings target={target} />;
  return null;   // unnamed: resolved by the order and replaced in place first; persons and groups have their views only
}
```

`tabTitle`, `TabHeader` (the target's name, View | Settings, the View menu) and `locateArgs` (a `Target` as
`useLocate`'s `{ workspace, thing?, person?, group? }`) are small and left out; `PaneNode` comes with `PaneLayout` from
the layout plugin's contract (re-exported by `/v1/web`). `PluginsTab` renders `control.plugins`.

- **The host decides where a piece lives:** the hosted view only calls `onPiece`. For the focused tab both kinds go to
  the address; for an unfocused one (two groups side by side) a push focuses it and writes the address, a replace (a
  fallback inside it) updates its stored piece only, without taking the focus.
- **One tab per target:** `show` focuses an open tab with the piece it had, or opens a new one; tabs close only by
  hand, and a close replaces the history entry, so Back never reopens what Anna closed on purpose, except by stepping
  back to an entry that named it.
- **Nested grids:** a hosted view with panes of its own (the coding app, a session's view) puts its own `PaneLayout`
  inside the tab; drop targets belong to their own layout, so a drag never moves a session's pane into Super Admin's
  grid.
- **"Not available" names nothing:** a denied tab's title is "Not available" too; no name, kind or icon of the target
  reaches the page.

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

**Anna opens `/` and works in Coding's tab.** Home shows Super Admin over her roots: Pi. She clicks Coding: its tab
opens by the order inside a tab (Coding has no Opens with; its own view is the coding app) and the address becomes
`/w.<coding>~v.coding.app`. In the app she clicks Deploy fix, then its checklist: the app's `route.go` reaches the tab's
`onPiece`, and the tab is focused, so the address follows: `/w.<coding>~v.coding.app/<deploy-fix>/<checklist>`. Back
steps back through the checklist, Deploy fix and the tab. She copies the address to Leo: he gets his own grid with that
one tab, as far as his ticks let him in.

**Anna picks Super Admin on Deploy fix.** Full page in the coding app, the View menu is Deploy fix's (the app's
`opens`). She picks Super Admin: the page pushes `/w/<deploy-fix>?view=things.admin`, and the tree starts at Deploy fix,
the workspace it is opened on. Back returns to the coding app. With preferences, the choice is also remembered for
Deploy fix, so an address naming no view opens it there; clicking Deploy fix in the coding rail still opens the app.

**Anna selects the coding tools in Coding.** She holds Manage ticks in Coding (she made it, and she is the owner), so
the node's `useManagedThings` is ready and carries the coding tools as a bare row. Its tab shows only `ShareAndTicks`.
She ✕es Bash in the row for Deploy fix's agent; the next time the harness calls the coding tools' part for Deploy fix,
`bash` is no longer offered.

**Anna archives Hello world.** In pi-mono's node she picks Archive on the session: `archiveThing({ thing: hello,
archived: true })` on pi-mono, which she holds Link in. The row leaves pi-mono's list and appears in its Archived fold,
live, with no count anywhere; its tab, if open, shows an "Archived" chip. Restore moves it back.

**Leo opens `/`.** His tree starts at his topmost workspaces, Family (through Kids) and Coding (by name). In Family,
`useChildren` lists Kids' corner and Weekly shop but not Birthday: he is hidden there, so he isn't present in it, and a
child is listed only for whoever is present in it. In Family he holds none of Hide, Link and Manage ticks, so
`useManagedThings` is denied and he sees the things he is let in on: Groceries, whose tab shows its view, and on
Settings its order and the Who may table read-only. He has no Plugins node: it is the owner's. A link to Super Admin
on Pi is denied for him: he isn't present there.

**Anna applies a broken coding plugin.** The page build fails; the Plugins tab shows "failed" with the line
`coding/rail.tsx:41:12: ...` and the chip says "apply failed". Coding's tab keeps its last good view, with the error
above it for Anna. She fixes the file and applies again: the tab re-renders in place.

**Leo asks the setup agent for Manage ticks.** He can't: "Set up Family" is private, so Leo, not present in it, can't
even see it. Had Anna shared it, Leo would be present from above, with Send from Everyone here; his message would have
gone straight through to `ticks_set`, and the warning in the Who may table would have been the only sign.

## Recap

| API | What it does |
|---|---|
| `homeView(self, { View, route })` | the view `/` shows over the person's topmost workspaces (Super Admin) |
| `workspaceView(self, { view, title, View, route, nests })` | a view on every workspace, of any family member; `nests: false` keeps it out of hosts |
| the View menu, `?view=` | the page's workspace's views; choosing pushes the address with the view's id |
| `useRoots()`, `useChildren(ws, { archived })` | the caller's topmost workspaces; the workspaces below, and the Archived fold |
| `useThings`, `useManagedThings`, `useWorkspacePeople` | one open node: things, bare rows for managers, people |
| `useLocate({ workspace, thing?, person?, group? })` | where a deep-linked target sits, or one `denied` |
| `PaneLayout`, `HostedView`, `HostProvider` | the pane grid; a tab hosting its view with its piece; a host's `openTarget` |
| `RouteShape { parse, format }` | a view's piece of the address (Super Admin's: the focused tab's key and view) |
| `moveThing`, `unlinkThing({ thing, expect })`, `archiveThing` | Move to, Delete or Remove from here, Archive and Restore |
| `control.plugins` | the owner's Plugins tab and chip |
| `Settings`, `ShareAndTicks` | a target's Settings face, a thing's Who may table |
| `people_manage`, `ticks_set` | the things layer's agent tools for an agent holding Manage people or Manage ticks |
| Start in, `views` | preferences that shape navigation: where a page load at `/` goes, which view a workspace opens in |

Next: [13b · Polls](13b-polls.md), a complete plugin: an agent asks the room.
