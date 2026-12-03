# 13 · Super Admin and setup agents

## The use case

Anna owns this Pi. By now it holds Family with Groceries, Kids' corner, the session "Weekly shop" and Birthday, Coding
with the project p3 and its session "Deploy fix", and logins, coding tools and session defaults spread over all of it.
She wants one place to look at the whole tree, open what she needs side by side and change who may do what, without
opening each app; and when she changes a plugin, to see it reload there. Looking back at chapter 6, she also wants the
boring part of setting up a place done by an agent next time: inviting, putting people into groups, ticking boxes; this
chapter replays Family's setup that way. Leo opens the same page and sees only his part of the tree.

## What you'll learn

- **Home and all-workspace views:** Super Admin registered as a home view (`homeView`) and on every workspace
  (`workspaceView`, `nests: false`), which home view `/` shows, and how the View menu picks one.
- **The tree:** Super Admin built from the holds and lists you know (`useWorkspace` and its `children`, `useArchived`,
  `useThings`, `useManagedThings`, `usePeople`), deep links through `useLocate`, and the actions a node offers.
- **Tabs in a pane grid:** one tab per target in `PaneLayout`, each hosting a view with its piece of the address
  (`HostedView`, a tab key's `RouteShape`), and `ViewHostProvider` so a view inside a tab opens other targets as tabs.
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
      <div class="note">The address: /w.&lt;coding&gt;~v.coding.app/&lt;deploy-fix&gt;/&lt;checklist&gt;?view=things.admin. Back steps back through what Anna clicked, in the tab as full page.</div>
    </div>
  </div>
</div>
```

## The concept

### Home, and one view on every workspace

**Problem.** Super Admin must be everyone's start, and on every workspace of every workspace kind, also of ones a
plugin installs next year. A workspace kind's `views` (chapter 12) belong to that workspace kind only. **Example:** Anna
opens `/`; later she works in Deploy fix inside the coding app and wants Super Admin on Deploy fix without leaving it.
**Rule:**
- **`/` is home:** a home view over the person's topmost workspaces, for everyone (the owner's is Pi). Any number
  register with `homeView`, each with an id: Super Admin is one, an app switcher could be another. Which one `/`
  shows follows the same order as a workspace's view: the address's `?view=`, the person's remembered choice (with
  preferences), the owner's default for everyone, the first by plugin name; the address then names it
  (`/?view=things.admin`). There is no launcher; `things.pi` names Super Admin as its own view.
- **A view registers for every workspace** with `workspaceView`, or with one workspace kind's `workspacePage`.
  The **View menu** in the top bar lists both, plus the app view the workspace inherits, for the workspace the page
  shows (inside the coding app with Deploy fix open, the menu is Deploy fix's); at home it lists the home views, and
  for the owner "Use as home for everyone". Choosing pushes the address with the view's id:
  `/w/<deploy-fix>?view=things.admin`. Which view opens follows the order in
  [chapter 12](12-an-app.md#which-view-opens).
- **Super Admin never runs inside a host** (`nests: false`): it hosts every other view in its tabs, so no tab, app or
  remembered choice renders it nested; the order skips it there.

### The tree is the lists you know

Super Admin is built in; no plugin writes it. It is worth reading anyway, because it uses only public lists and parts,
so your app's own admin pane is built the same way.

- **Where the tree starts:** at home, at Pi (`useWorkspace()`): its children are the caller's topmost places. Leo isn't
  present in Pi, so he holds it inert: its level lists Family (through Kids) and Coding (by name, chapter 6), and only
  those (a workspace off his paths never shows). Opened on a workspace (`/w/<family>?view=things.admin`), the tree
  starts at that workspace, which the caller must be present in, like any view; Super Admin on Pi is an inert target for
  Leo, which opens nothing. Birthday, where he is hidden, isn't in his tree.
- **Each open node** holds its own lists; a closed node holds none (watching a node's `children` is expanding it). The
  levels, things and people come whole, the Archived fold a page at a time, and nothing shows a count, so nothing tells
  a reader how much there is that they can't open. An open workspace lists:
  - the workspaces right below the caller is present in or on their way through (`useWorkspace(ws)`'s `children`); an
    inert one is a level that opens nothing but its own children;
  - **Archived**, a fold: the archived workspaces right below the caller would be present in (`useArchived(ws)`), each
    with Restore for a Link holder here. An archived workspace is unreadable until restored: its node doesn't open;
  - its things: `useThings` for whoever is let in, the management listing `useManagedThings` for Hide, Link and Manage
    ticks holders (chapter 12), with bare rows (`letIn: false`) for things they aren't let in on. That is how Anna
    reaches the coding tools' Who may;
  - **From above**, with **Hidden** inside it for Hide holders: one list of what comes down, the management
    listing for managers, so a Hide holder can hide an inherited thing they can't open;
  - **People**: `usePeople(ws)`, the persons, groups and agents put in or coming down, under chapter 6's rules
    (a guest sees no other members).
- **Actions** sit in each node's ⋯ menu (a sheet on a long press on a phone) and show only when the reference has the
  member their tick gives, so nothing is offered and then refused: Open, Open to the side, Go to (the target's own
  address, full page; Back returns), New, Add existing, Rename (a workspace through `renameWorkspace` on its parent),
  Move to, Hide here, Delete or Remove from here, Archive or Restore, Who may, Invite, Copy link.
  - **Delete or Remove:** the management row's `onlyHere` says whether this is the thing's only link. The confirm says
    "Delete" then, else "Remove from here", and the page passes what the person confirmed, `unlinkThing({ thing,
    expect })`: if the other link went meanwhile, a confirmed Remove is refused (`last_link`) and the Delete confirm
    asks again. A `fixed` row (a session's agent thing) offers neither, nor Move.
  - **Move to** is one commit, `moveThing({ thing, from })` on the destination, never an unlink then a link, so a
    failure leaves the thing where it was. A kind linked in many workspaces asks Move here or Link here.
  - **Archive** a workspace right below is `archiveWorkspace` on its parent, behind the parent's Link, the tick that also
    deletes it: one commit takes it and everything in it out of everyone's reach; Restore in the Archived fold brings
    back exactly that, so there is no confirm.

### Tabs in a pane grid

**Problem.** Anna works on several things at once: the coding app, a session's transcript, a login's settings. An app
must behave inside Super Admin as it really runs, its own panes included. **Rule:** the right side is `PaneLayout`, the
pane grid every view uses (splits and tab groups when wide, chips when narrow), with **one tab per target**:
- a click on a node opens its tab or focuses it; Ctrl/⌘-click opens it to the side; a tab closes only by hand;
- a tab is its target: View | Settings and the View menu change its face, never which tab it is, and each face keeps
  the place Anna left it at;
- each tab's header has **View | Settings** and a View menu when the target has more than one view or inherits an app;
  a workspace's tab opens Opens with, else its own view, else Settings (with preferences, Anna's remembered choice comes
  first, chapter 14), and offers the app it inherits in that menu. A choice in a tab's View menu changes that tab only;
  with preferences, its "Use as my default" is the only way a tab remembers a view for the workspace;
- an app view runs in its tab as it is, its rail and its own grid nested inside the tab: grids nest, and a drag never
  crosses into a hosted view's grid;
- a tab hosts its view with `HostedView`, handing it its piece of the address; Super Admin also provides a view host
  (`ViewHostProvider`), so a `SettingsButton` for session S inside Coding's tab opens S's own tab on Settings;
- the grid's layout is Anna's, per device: which tabs are open and how they are split is never in the address.

### The address and Back

Only what is focused is in the address, each level with the view that shows it, so Back steps through what Anna did
and a copied link opens the same screen for anyone let in:

| Shown | Address |
|---|---|
| home, nothing focused | `/?view=things.admin` |
| home, Coding's tab with the coding app, Deploy fix open, its checklist focused | `/w.<coding>~v.coding.app/<deploy-fix>/<checklist>?view=things.admin` |
| home, the coding tools' tab on Who may (Settings) | `/t.<coding>.<tools>~settings?view=things.admin` |
| Super Admin opened on Family, Groceries' tab | `/w/<family>/t.<family>.<groceries>~v.notes.notes?view=things.admin` |

Super Admin's own segment is the focused tab's key (`w.<ws>`, `t.<ws>.<thing>`, `p.<ws>.<person>`, `g.<ws>.<group>`,
`plugins`), always with its face (`~v.<viewId>` or `~settings`); the rest is the hosted view's piece. Opening or
focusing a tab, switching View and Settings, and every navigation inside a tab are Back steps; closing a tab isn't (the
focus moves to the next one). Opening a tree level on a phone (`w.<ws>~tree`) is a step too; such an address opened at
desktop width is replaced with Super Admin's own, that node opened and selected. A dialog or sheet is a Back step
without an address: Back closes it first. A tab whose target goes or is revoked shows "Not available", naming nothing,
and stays until closed. A deep-linked tab knows only ids: it finds its target with `useLocate`, which also gives the
tree the path to open, without paging through any list.

### The developer's view

**Problem.** Anna changes a plugin and wants to see what happened without a terminal. **Rule:** the owner's tree has a
**Plugins** node and tab, and the top bar a chip ("1 plugin changed"), all over the owner's remote object
`control.plugins`: every plugin with its root and state, Apply, the last apply's outcome per host (the server, each
worker, the page build) with each failure as Chord reports it (`file:line:column: text`), and "Restart needed" with the
files when base code changed (chapter 15). The chip and the tab read a plugin's state with one rule from the control
plugin's contract: `failingPlugins(failures)` (every running host's current failures) and `pluginState(plugin, marks,
failing)` (failed wins over changed). A plugin whose new code fails keeps its old code, so every tab keeps its last good
view; the owner sees the error above it. A good apply of the coding plugin re-renders Coding's tab in place.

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
  ([chapter 12](12-an-app.md#which-view-opens)), in a Super Admin tab too (before Opens with). A tab's own View menu
  changes that tab only; its "Use as my default" writes `views` for the tab's workspace. The preference only resolves an
  address that names no view; the address then names it, so a link Anna copies still opens the same view for Leo.
  Entries of workspaces that are gone are dropped. At home the same memory holds the home view the person chose, which
  comes before the owner's default for everyone.

People change Start in in `/me` → Preferences, and `views` by using the menu. Chapter 14 shows how a plugin declares
its own preference and its part in `/me`.

## The code

The real Super Admin is the things plugin's (`admin-view.tsx` and its neighbours); the sketches below show each
mechanism with the real names and shapes, in plain HTML.

### Registering home and an all-workspace view

```tsx
// excerpt: things/web.tsx
// Super Admin as home and on every workspace; never inside a host
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { homeView, workspaceView } from "@earendil-works/p4/v1/web";
import { adminRoute } from "./admin-route.ts";
import { AdminHome, AdminView } from "./admin-view.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  homeView(self, { view: "things.admin", title: messages.message("superAdmin"), View: AdminHome, route: adminRoute });
  workspaceView(self, { view: "things.admin", title: messages.message("superAdmin"), View: AdminView, route: adminRoute, nests: false });
  self.contribute(Translations, messages.translations);
});
```

- **`homeView`** takes an id and a title as a workspace view does (here the same id as Super Admin's all-workspace
  view: home's views and a workspace's are separate lists), and its `View` gets `{ route }`, no workspace: home has
  none. A second home view of one id is reported and the first by plugin name keeps it.
- **`nests: false`** keeps Super Admin out of every host: a tab's View menu doesn't offer it, and a `setView` naming it
  is skipped inside a tab.
- **Pi's own view** is this one by id: `things.pi`'s page part lists `{ view: "things.admin" }` without a `View`.

### A tab key's `RouteShape`

Super Admin's piece of the address is the focused tab's segment: its **target key** (the tab's identity) and its face;
what follows is the tab's hosted view's piece. `parse` is a trust boundary (anything may be typed into an address): a
segment it can't read is `undefined`, and the host falls back to no tab focused, with a replace.

```ts
// things/admin-route.ts: Super Admin's piece of the address: the focused tab (its target and face), then that face's piece.
import type { RouteShape, Target } from "@earendil-works/p4/v1/web";

/** A tab's target: a workspace, a thing, person or group as seen from a workspace (the base's `Target`), or Plugins. */
export type TabTarget = Target | { readonly kind: "plugins" };
/** What the tab shows: a view by id, the Settings face, or nothing named yet (the order resolves it, in place). */
export type TabFace = { kind: "view"; view: string } | { kind: "settings" } | { kind: "unnamed" };
/** The address's tab segment: which tab, and which face of it. */
export type Focus = { readonly target: TabTarget; readonly face: TabFace };

/** The focused tab, or undefined when none is. No `opens`: the View menu stays the page's workspace's. */
export const adminRoute: RouteShape<Focus | undefined> = {
  parse: (segments) => {
    if (segments.length === 0) return { value: undefined, inner: [] };
    const focus = parseSegment(segments[0]);
    return focus === undefined ? undefined : { value: focus, inner: segments.slice(1) };
  },
  format: (focus) => (focus === undefined ? [] : [targetKey(focus.target) + faceSuffix(focus.face)]),
};

/** A tab's identity, and the grid's key and pane id: `w.<ws>`, `t.<ws>.<thing>`, `p.`, `g.`, `plugins`. Never a face. */
export function targetKey(target: TabTarget): string {
  return target.kind === "workspace" ? `w.${target.workspace}`
    : target.kind === "thing" ? `t.${target.workspace}.${target.thing}`
    : target.kind === "person" ? `p.${target.workspace}.${target.person}`
    : target.kind === "group" ? `g.${target.workspace}.${target.group}`
    : "plugins";
}

/** `~v.coding.app`, `~settings`, or nothing while unnamed. */
export function faceSuffix(face: TabFace): string {
  return face.kind === "view" ? `~v.${face.view}` : face.kind === "settings" ? "~settings" : "";
}

const ID = /^[^.~]+$/;                                    // ids never hold the key's separators
const VIEW = /^[a-z0-9][a-z0-9._-]{0,63}$/;               // a view id's characters

function parseSegment(segment: string): Focus | undefined {
  const [front, suffix, ...extra] = segment.split("~");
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

- **The target is the tab, the face is its state:** `w.<s>~v.transcript.session` and `w.<s>~settings` are the same tab
  (`w.<s>`) on two faces. The grid, the pane ids and "one tab per target" use `targetKey` only.
- **Every address names its view:** a segment without one (`w.<coding>`, Go to's input, an old link) is resolved by the
  order inside a tab and replaced in place with the id, so a copied address opens the same view for anyone. A denied
  tab's segment carries none.
- **The phone's tree levels** (`w.<ws>~tree`, `~above`, `~people`, `~archived`) are further suffixes the real parser
  reads; the sketch leaves them out. Opening one on a phone is a Back step; opened at desktop width, the address is
  replaced with Super Admin's own, no tab focused, that node opened and selected in the tree.

### An open node

One open workspace in the tree: its children, its Archived fold, its things, and People. A closed node renders none of
this, so it holds no list.

```tsx
// things/admin-tree.tsx (sketch): one open workspace node and its groups. The real tree writes these rows into one
// tree store that Elanor's FileTree draws.
import { type ReactNode, useState } from "react";
import { type ChildRow, withTicks } from "@earendil-works/p4/v1";
import {
  compareNames, useAction, useArchived, useManagedThings, useMessages, usePeople, useThings, useWatch, useWorkspace,
} from "@earendil-works/p4/v1/web";
import type { TabTarget } from "./admin-route.ts";
import { messages } from "./messages.ts";

type Open = (target: TabTarget) => void;

export function OpenNode({ workspace, onOpen }: { workspace: string; onOpen: Open }) {
  const { t } = useMessages(messages);
  const held = useWorkspace(workspace);
  const ws = held.kind === "ready" ? held.ref : undefined;
  const level = useWatch(ws?.children);                       // whole, live: watching it is expanding the node
  const present = useWatch(ws?.info)?.present === true;       // an inert node: its level only
  // Hide, Link or Manage ticks here: the management listing (bare rows too); anyone else: what they are let in on.
  const manager = ws !== undefined && (withTicks(ws, "hide") ?? withTicks(ws, "link") ?? withTicks(ws, "manageTicks")) !== undefined;
  const manageTicks = ws !== undefined && withTicks(ws, "manageTicks") !== undefined;
  return (
    <ul>
      {[...(level?.rows ?? [])].sort(compareNames).map((row) => <WorkspaceNode key={row.id} row={row} onOpen={onOpen} />)}
      <Fold title={t("archived")}><ArchivedChildren workspace={workspace} /></Fold>
      {present && (manager
        ? <ManagedThings workspace={workspace} manageTicks={manageTicks} onOpen={onOpen} />
        : <PlainThings workspace={workspace} onOpen={onOpen} />)}
      {present && <Fold title={t("people")}><People workspace={workspace} onOpen={onOpen} /></Fold>}
    </ul>
  );
}

/** A manager's things here, bare rows included: a bare row opens (Who may only) for a Manage ticks holder. */
function ManagedThings({ workspace, manageTicks, onOpen }: { workspace: string; manageTicks: boolean; onOpen: Open }) {
  const things = useManagedThings(workspace, { from: "here" });
  return things.kind === "ready" ? <ThingRows rows={things.rows} workspace={workspace} manageTicks={manageTicks} onOpen={onOpen} /> : null;
}

/** The things here the reader is let in on. */
function PlainThings({ workspace, onOpen }: { workspace: string; onOpen: Open }) {
  const things = useThings(workspace, { from: "here" });
  return things.kind === "ready" ? <ThingRows rows={things.rows} workspace={workspace} manageTicks={false} onOpen={onOpen} /> : null;
}

type ThingRow = { id: string; name: string; letIn: boolean; fixed: boolean };

/** One list's rows, by name. */
function ThingRows({ rows, workspace, manageTicks, onOpen }: {
  rows: readonly ThingRow[]; workspace: string; manageTicks: boolean; onOpen: Open;
}) {
  const { t } = useMessages(messages);
  return (
    <>
      {[...rows].sort(compareNames).map((row) => (
        <li key={row.id}>
          <button disabled={!row.letIn && !manageTicks} onClick={() => onOpen({ kind: "thing", workspace, thing: row.id })}>
            {row.fixed && "🔒 "}{row.name} {row.letIn ? "" : t("bareRow")}
          </button>
        </li>
      ))}
    </>
  );
}

/** A folded group: its list is mounted, so read, only while it is open. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <li><button onClick={() => setOpen(!open)}>{open ? "▾" : "▸"} {title}</button>{open && children}</li>;
}

/** The archived workspaces right below, paged, no count: unreadable until restored, so a name and Restore (Link here). */
function ArchivedChildren({ workspace }: { workspace: string }) {
  const { t } = useMessages(messages);
  const held = useWorkspace(workspace);
  const link = held.kind === "ready" ? withTicks(held.ref, "link") : undefined;
  const action = useAction();
  const archived = useArchived(workspace);
  if (archived.kind !== "ready") return null;
  return (
    <ul>
      {archived.rows.map((row) => (
        <li key={row.id} className="archived">
          {row.name}
          {link && <button onClick={() => action.run((ctx) => link.archiveWorkspace({ workspace: row.id, archived: false }, ctx))}>{t("restore")}</button>}
        </li>
      ))}
      {archived.moreAfter && <li><button onClick={() => action.run((ctx) => archived.more(ctx))}>{t("more")}</button></li>}
    </ul>
  );
}

/** Persons, groups and agents here and coming down, under the people rules; whole, no count. */
function People({ workspace, onOpen }: { workspace: string; onOpen: Open }) {
  const { t } = useMessages(messages);
  const people = usePeople(workspace);
  if (people.kind !== "ready") return null;
  return (
    <ul>
      {[...people.rows].sort(compareNames).map((row) => (
        <li key={row.id}>
          {row.party.kind === "person" ? <button onClick={() => onOpen({ kind: "person", workspace, person: row.party.person })}>{row.name}</button>
            : row.party.kind === "group" ? <button onClick={() => onOpen({ kind: "group", workspace, group: row.party.group })}>{row.name}</button>
            : row.unnamed ? t("anAgent") : row.name}
        </li>
      ))}
    </ul>
  );
}

/** A workspace in the tree: closed, it holds no list; open, its groups. An inert one opens nothing but its level. */
function WorkspaceNode({ row, onOpen }: { row: ChildRow; onOpen: Open }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button onClick={() => setOpen(!open)}>{open ? "▾" : "▸"}</button>
      {row.presence.kind === "present"
        ? <button onClick={() => onOpen({ kind: "workspace", workspace: row.id })}>{row.name}</button>
        : <span>{row.name}</span>}
      {open && <OpenNode workspace={row.id} onOpen={onOpen} />}
    </li>
  );
}
```

- **One list each, held while open:** a node's lists exist only while it is open, whole (the Archived fold paged), no
  count; the page sorts them by name. A manager follows only the management listing (`ManagedThings`), everyone else
  only `useThings` (`PlainThings`): one live list per group. From above and Hidden (left out here) are one more such
  list, `useManagedThings(workspace, { from: "above" })` for managers, else `useThings(workspace, { from: "above" })`.
- **Bare rows and fixed rows:** a bare row opens only Who may, and only for Manage ticks holders; for a Hide or Link
  holder it offers the actions its holder's ticks give (Remove from here, for Link; Hide is for things from above) and
  no Open. A fixed row (the agent thing) carries a lock and offers no
  Move, Remove or Delete.
- **A session's agent** in People is a party row, not a thing: it opens its session's tab when the reader is present
  in that session, and names the session only then (else `unnamed`: "an agent").
- **Deep links:** a tab restored from the address whose node isn't loaded yet comes from `useLocate`, whose `path` opens
  its ancestors.

### Tabs: hosting a view in each

A tab is its target; its face and the last piece of each face are its state, kept in the stored grid. Each tab hosts
its face's view with `HostedView`, given its piece: the focused tab's from the address (`route.inner`), an unfocused
one's from storage. Super Admin is a view host itself: its `ViewHostProvider` turns a view's `openTarget` into a tab.

```tsx
// things/admin-tabs.tsx (sketch): the right side: one tab per target in the pane grid, each hosting its face's view.
import { useEffect } from "react";
import { withTicks } from "@earendil-works/p4/v1";
import {
  closePanes, HostedView, type OnPiece, PaneLayout, type PaneNode, Settings, ShareAndTicks, type Target, useComponent,
  useLocate, useMessages, useWorkspace, ViewHostProvider, type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { type Focus, faceSuffix, type TabFace, type TabTarget, targetKey } from "./admin-route.ts";
import { PluginsTab } from "./plugins-tab.tsx";
import { messages } from "./messages.ts";

/** One tab's state: its target, its face, the last view face it showed, and the last piece of each face. */
export type TabState = {
  readonly target: TabTarget;
  readonly face: TabFace;
  readonly lastView: TabFace | undefined;                    // what "View" means for this tab (`openTarget(t, "view")`)
  readonly pieces: Readonly<Record<string, readonly string[]>>;
};
/** The grid, per person and device: the pane tree and the tabs, keyed by target only. */
export type Grid = { readonly tree: PaneNode; readonly tabs: ReadonlyMap<string, TabState> };

type Props = { grid: Grid; setGrid: (grid: Grid) => void; route: ViewRoute<Focus | undefined>; under: string | undefined };

export function AdminTabs({ grid, setGrid, route, under }: Props) {
  const Layout = useComponent(PaneLayout);                   // undefined until the layout plugin's component is there
  const focus = route.value;
  const focused = focus === undefined ? undefined : targetKey(focus.target);
  // The focused tab's face and piece are the address's. Storage follows the address on every push, replace, Back and
  // Forward; a target the address names that has no tab yet gets one.
  // Runs on address changes only: `grid` is left out on purpose, the write below being what changes it.
  useEffect(() => {
    if (focus === undefined) return;
    const stored = grid.tabs.get(targetKey(focus.target));
    // Nothing to write when storage already matches (a host may parse the same address again on every render).
    const same = stored !== undefined && sameFace(stored.face, focus.face);
    if (same && samePiece(stored.pieces[faceSuffix(focus.face)], route.inner)) return;
    const tab = stored ?? { target: focus.target, face: focus.face, lastView: undefined, pieces: {} };
    setGrid(withTab(grid, {
      ...tab,
      face: focus.face,
      lastView: focus.face.kind === "view" ? focus.face : tab.lastView,
      pieces: { ...tab.pieces, [faceSuffix(focus.face)]: route.inner },
    }));
  }, [focus, route.inner]);
  // Open or focus a target's tab (a click in the tree, `openTarget`). An open tab asked for no face, or for the one it
  // shows, keeps its face and piece; another face switches as a face switch (View: the tab's last view face, with its
  // piece); a new tab starts unnamed (the order resolves it).
  const show = (target: TabTarget, asked: "view" | "settings" | undefined) => {
    const tab = grid.tabs.get(targetKey(target));
    const keep = tab !== undefined && (asked === undefined || (asked === "settings") === (tab.face.kind === "settings"));
    const face: TabFace = keep ? tab.face
      : asked === "settings" ? { kind: "settings" }
      : tab?.lastView ?? { kind: "unnamed" };
    route.go({ target, face }, tab?.pieces[faceSuffix(face)] ?? []);
  };
  if (Layout === undefined) return null;
  const panes = [...grid.tabs.entries()].map(([key, tab]) => {
    const here = focus !== undefined && key === focused;
    const face = here ? focus.face : tab.face;               // the focused tab from the address, the others from storage
    const piece = here ? route.inner : tab.pieces[faceSuffix(tab.face)] ?? [];
    // A face switch keeps the pane and pushes the new face with its remembered piece (the leaving one is stored).
    const onFace = (next: TabFace) => route.go({ target: tab.target, face: next }, tab.pieces[faceSuffix(next)] ?? []);
    // Focused: push or replace the address (storage follows it). Unfocused: a push focuses and pushes; a replace
    // changes storage only.
    const onPiece: OnPiece = (next, how) =>
      here ? (how === "push" ? route.go({ target: tab.target, face }, next) : route.replace({ target: tab.target, face }, next))
      : how === "push" ? route.go({ target: tab.target, face }, next)
      : setGrid(withTab(grid, { ...tab, pieces: { ...tab.pieces, [faceSuffix(face)]: next } }));
    return {
      id: key,
      title: tabTitle(tab.target),
      closable: true,
      header: <TabHeader target={tab.target} face={face} onFace={onFace} />,
      render: () => (
        <ViewHostProvider value={{ openTarget: show }}>
          <TabBody target={tab.target} face={face} piece={piece} onPiece={onPiece} under={under} />
        </ViewHostProvider>
      ),
    };
  });
  // A click focuses a tab: the address takes its stored face and that face's piece (a history entry).
  const onFocus = (key: string) => {
    const tab = grid.tabs.get(key);
    if (tab !== undefined) route.go({ target: tab.target, face: tab.face }, tab.pieces[faceSuffix(tab.face)] ?? []);
  };
  // Closing is the host's: the grid without the closed tabs, and, when the focus moved, the address replaced (no Back
  // step).
  const onClose = (closed: readonly string[]) => {
    const next = closePanes(grid.tree, closed, focused);
    const tabs = new Map([...grid.tabs].filter(([key]) => !closed.includes(key)));
    setGrid({ tree: next.tree, tabs });
    const tab = next.focus === undefined ? undefined : tabs.get(next.focus);
    if (next.focus === focused) return;
    if (tab === undefined) route.replace(undefined);
    else route.replace({ target: tab.target, face: tab.face }, tab.pieces[faceSuffix(tab.face)] ?? []);
  };
  return (
    <Layout panes={panes} tree={grid.tree} onChange={(tree) => setGrid({ ...grid, tree })} focused={focused}
      onFocus={onFocus} onClose={onClose} />
  );
}

/** Whether two faces are the same, field by field. */
function sameFace(a: TabFace, b: TabFace): boolean {
  return a.kind === b.kind && (a.kind !== "view" || (b.kind === "view" && a.view === b.view));
}

/** Whether a stored piece is the address's, segment by segment. */
function samePiece(stored: readonly string[] | undefined, piece: readonly string[]): boolean {
  return stored !== undefined && stored.length === piece.length && stored.every((segment, i) => segment === piece[i]);
}

/** What a tab shows: the owner's Plugins tab, or a target's. */
function TabBody({ target, face, piece, onPiece, under }: {
  target: TabTarget; face: TabFace; piece: readonly string[]; onPiece: OnPiece; under: string | undefined;
}) {
  if (target.kind === "plugins") return <PluginsTab />;
  return <TargetBody target={target} face={face} piece={piece} onPiece={onPiece} under={under} />;
}

/** "Not available" naming nothing, a bare row's Who may, the Settings face, or the target's view with its piece. */
function TargetBody({ target, face, piece, onPiece, under }: {
  target: Target; face: TabFace; piece: readonly string[]; onPiece: OnPiece; under: string | undefined;
}) {
  const { t } = useMessages(messages);
  const located = useLocate({ ...locateArgs(target), under });   // keyed and live: a revoke turns it denied
  const held = useWorkspace(target.workspace);
  const manageTicks = held.kind === "ready" && withTicks(held.ref, "manageTicks") !== undefined;
  if (located.kind === "loading") return null;
  if (located.kind === "denied") return <p>🔒 {t("notAvailable")}</p>;
  if (target.kind === "thing" && !located.row.letIn) {
    // A bare row: Who may only, and only for a Manage ticks holder; for anyone else the same neutral tab.
    return manageTicks ? <ShareAndTicks workspace={target.workspace} thing={target.thing} /> : <p>🔒 {t("notAvailable")}</p>;
  }
  if (face.kind === "view") return <HostedView target={target} view={face.view} piece={piece} onPiece={onPiece} />;
  if (face.kind === "settings" && (target.kind === "workspace" || target.kind === "thing")) return <Settings target={target} />;
  return null;   // unnamed: resolved by the order and replaced in place first; persons and groups have their views only
}
```

`tabTitle` (the target's name; "Not available" for a denied target, its close label "Close"), `TabHeader` (the name,
View | Settings, the View menu), `withTab` (the grid with one tab's state stored; a new tab also joins the pane tree)
and `locateArgs` (a `Target` as `useLocate`'s `{ workspace, thing?, person?, group? }`) are small and left out;
`PaneNode` comes with `PaneLayout` from the layout plugin's contract (re-exported by `/v1/web`). `PluginsTab` renders
`control.plugins`. `under` is the workspace Super Admin is opened on (none at home), so a copied tab of something
outside that tree is denied there.

- **The address is the focused tab's truth:** its face and piece come from `route.value` and `route.inner`, so Back
  across a View | Settings switch shows the face the entry names; storage follows the address after every push,
  replace, Back and Forward. Only an unfocused tab reads storage, and focusing it pushes the address from storage.
- **One tab per target:** the grid's map, the pane ids and `focused` all use `targetKey`, so View | Settings switches
  the face of the same tab. `show` (a tree click, `openTarget`) on a target already open keeps its face and piece unless
  another face is asked for, and on a new target opens a tab, which the effect stores. Tabs close only by hand, and a
  close replaces the history entry, so Back never reopens what Anna closed on purpose, except by stepping back to an
  entry that named it.
- **The host decides where a piece lives:** the hosted view only calls `onPiece`. For the focused tab both kinds go to
  the address (and storage follows), so coming back to the tab later restores exactly that piece; for an unfocused one
  (two groups side by side) a push focuses it and writes the address, a replace (a fallback inside it) updates storage
  only, without taking the focus.
- **Nested grids:** a hosted view with panes of its own (the coding app, a session's view) puts its own `PaneLayout`
  inside the tab; drop targets belong to their own layout, so a drag never moves a session's pane into Super Admin's
  grid.
- **"Not available" names nothing:** a denied tab's title is "Not available" too; no name, kind or icon of the target
  reaches the page. A bare row of a Manage ticks holder is the one exception that renders: its Who may, never its view
  or Settings.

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

**Anna opens `/` and works in Coding's tab.** Home shows Super Admin over her roots, Pi (the only home view here), and
the address becomes `/?view=things.admin` in place. She clicks Coding: its tab opens by the order inside a tab (Coding
has no Opens with; its own view is the coding app) and the address becomes `/w.<coding>~v.coding.app?view=things.admin`.
In the app she clicks Deploy fix, then its checklist: the app's `route.go` reaches the tab's `onPiece`, and the tab is
focused, so the address follows: `/w.<coding>~v.coding.app/<deploy-fix>/<checklist>?view=things.admin`. Back steps
back through the checklist, Deploy fix and the tab. She copies the address to Leo: he gets his own grid with that
one tab, as far as his ticks let him in.

**Anna picks Super Admin on Deploy fix.** Full page in the coding app, the View menu is Deploy fix's (the app's
`opens`). She picks Super Admin: the page pushes `/w/<deploy-fix>?view=things.admin`, and the tree starts at Deploy fix,
the workspace it is opened on. Back returns to the coding app. With preferences, the choice is also remembered for
Deploy fix, so an address naming no view opens it there; clicking Deploy fix in the coding rail still opens the app.

**Anna selects the coding tools in Coding.** She holds Manage ticks in Coding (she made it, and she is the owner), so
the node's `useManagedThings` is ready and carries the coding tools as a bare row. Its tab shows only `ShareAndTicks`.
She ✕es Bash in the row for Deploy fix's agent; the next time the harness calls the coding tools' part for Deploy fix,
`bash` is no longer offered.

**Anna archives Hello world.** In pi-mono's node she picks Archive on the session: `archiveWorkspace({ workspace: hello,
archived: true })` on pi-mono, which she holds Link in. The row leaves pi-mono's list and appears in its Archived fold,
live, with no count anywhere; its tab, if open, shows it "Not available" (archived is unreadable until restored), and
Leo, who had it open, sees the same. Restore in the fold brings it back, and both tabs show it again.

**Leo opens `/`.** His tree starts at Pi, which he holds inert: its level lists Family (through Kids) and Coding (by
name), nothing else. In Family, its `children` list Kids' corner and Weekly shop but not Birthday: he is hidden there,
so he isn't present in it, and a child is listed only for whoever is present in it or on their way through. In Family he
holds none of Hide, Link and Manage ticks, so his open node follows only `useThings`: he sees the things he is let in
on, Groceries among them, whose tab shows its view, and on Settings its notes order and the Who may table read-only. He
has no Plugins node: it is the owner's. A link to Super Admin on Pi shows Not available: Pi is inert for him.

**Anna applies a broken coding plugin.** The page build fails; the Plugins tab shows "failed" with the line
`coding/rail.tsx:41:12: ...` and the chip says "apply failed". Coding's tab keeps its last good view, with the error
above it for Anna. She fixes the file and applies again: the tab re-renders in place.

**Leo asks the setup agent for Manage ticks.** He can't: "Set up Family" is private, so Leo, not present in it, can't
even see it. Had Anna shared it, Leo would be present from above, with Send from Everyone here; his message would have
gone straight through to `ticks_set`, and the warning in the Who may table would have been the only sign.

## Recap

| API | What it does |
|---|---|
| `homeView(self, { view, title, View, route? })` | a view `/` shows over the person's topmost workspaces (Super Admin), by home's order |
| `workspaceView(self, { view, title, View, route, nests })` | a view on every workspace, of any workspace kind; `nests: false` keeps it out of hosts |
| the View menu, `?view=` | the page's workspace's views (at home the home views, and the owner's "Use as home for everyone"); choosing pushes the address with the view's id |
| `useWorkspace()`, `useWorkspace(ws)`'s `children`, `useArchived(ws)` | Pi, whose children are the caller's topmost places; the workspaces below, whole; the Archived fold |
| `useThings`, `useManagedThings`, `usePeople` | one open node: things, bare rows for managers, people, whole |
| `useLocate({ workspace, thing?, person?, group?, under? })` | where a deep-linked target sits, or one `denied` |
| `PaneLayout`, `HostedView`, `ViewHostProvider` | the pane grid; a tab hosting its view with its piece; a view host's `openTarget` |
| `RouteShape { parse, format }` | a view's piece of the address (Super Admin's: the focused tab's key and view) |
| `moveThing`, `unlinkThing({ thing, expect })`, `removeWorkspace`, `archiveWorkspace` | Move to, Delete or Remove from here (a thing), Delete (a workspace), Archive, and Restore in the Archived fold |
| `control.plugins`, `failingPlugins`, `pluginState` | the owner's Plugins tab and chip, and the one rule of a plugin's state |
| `Settings`, `ShareAndTicks` | a target's Settings face, a thing's Who may table |
| `people_manage`, `ticks_set` | the things layer's agent tools for an agent holding Manage people or Manage ticks |
| Start in, `views` | preferences that shape navigation: where a page load at `/` goes, which view a workspace opens in |

Next: [13b · Polls](13b-polls.md), a complete plugin: an agent asks the room.
