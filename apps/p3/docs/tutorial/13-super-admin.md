# 13 · Super Admin and setup agents

## The use case

Anna owns this Pi. By now it holds Family with Groceries, Kids' corner, the session "Weekly shop" and Birthday, Coding
with the project p3 and its session "Deploy fix", and logins, coding tools and session defaults spread over all of it.
She wants one place to look at the whole tree and change who may do what, without opening each app. Looking back at
chapter 6, she also wants the boring part of setting up a place done by an agent next time: inviting, putting people
into groups, ticking boxes; this chapter replays Family's setup that way. Leo opens the same admin view and sees only
his part of the tree. And both want `/` to open where they work, and a workspace to open in the view they chose last.

## What you'll learn

- **Family-wide views:** a view registered for every workspace with `workspaceView` (chapter 12), and how the View
  menu picks one.
- **The admin tree:** Super Admin built from the lists you know (`useRoots`, `useChildren`, `useThings`,
  `useManagedThings`) and the built-in parts (`Settings`, `ThingPart`, `ShareAndTicks`).
- **Setup agents:** a session's agent holding Manage people or Manage ticks (`people_manage`, `ticks_set`), and the
  Send footgun.
- **Preferences, as a person meets them:** Start in, and the View menu's memory (`views`). Chapter 14 shows how a
  plugin declares one.

## What Anna sees

*Super Admin opened on Pi by the owner: the tree on the left starts at Pi; the selected node, the coding tools in
Coding, on the right. They are a bare row: Anna isn't let in on them, but she may set their ticks.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs"><b>Pi</b> · View: Super Admin ▾</span><span class="who">Anna</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">Pi</div>
      <div class="row"><span class="badge k-workspace">W</span> Family</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-notes">N</span> Groceries</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-workspace">W</span> Kids' corner</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-workspace">W</span> Birthday</div>
      <div class="row"><span class="badge k-workspace">W</span> Coding</div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-login">L</span> OpenAI</div>
      <div class="row on muted">&nbsp;&nbsp;<span class="badge">T</span> Coding tools <span class="chip">bare row</span></div>
      <div class="row">&nbsp;&nbsp;<span class="badge k-workspace">W</span> p3</div>
      <div class="row">&nbsp;&nbsp;&nbsp;&nbsp;<span class="badge k-session">S</span> Deploy fix</div>
    </div>
    <div class="main">
      <div class="h">Coding tools · Who may</div>
      <table class="ticks">
        <tr><th></th><th>Read</th><th>Write</th><th>Edit</th><th>Bash</th></tr>
        <tr><td>Agents</td><td><span class="c given"></span></td><td><span class="c given"></span></td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
        <tr><td>Deploy fix's agent</td><td><span class="c inherited"></span></td><td><span class="c inherited"></span></td><td><span class="c inherited"></span></td><td><span class="c withheld"></span></td></tr>
      </table>
      <div class="note">No Settings part above the table: the coding tools give people no tick, so nobody, the owner included, is let in on them as a person.</div>
    </div>
  </div>
</div>
```

## The concept

### One view on every workspace

**Problem.** Super Admin must be on every workspace, of every family member, also of ones a plugin installs next year.
A family member's `views` (chapter 12) belong to that family member only. **Example:** Anna works in Deploy fix inside
the coding app and wants to manage the session's people without leaving it. **Rule:** a view registers either for the
whole workspace family, with `workspaceView`, or with one family member's page part. The **View menu** in the top bar
lists both, plus the app view the workspace inherits, for the workspace open in the address (with the coding app on
Coding and `open=Deploy fix`, the menu is Deploy fix's).

Which view opens follows the order in [chapter 12](12-an-app.md#which-view-opens); its step 2, the person's
remembered choice, is a preference (below).

- **Choosing in the menu** writes only the person's `views` preference, never `setView`, and clears a `?view=` the
  address carried. Until preferences exist (rework step 5) the menu switches by setting `?view=`.
- **A family member missing or reloading** opens the generic Settings view.

### The tree is the lists you know

Super Admin is built in (rework step 3); no plugin writes it. It is worth reading anyway, because it uses only public
lists and parts, so your app's own admin pane is built the same way.

- **Where the tree starts:** at the workspace the view is opened on, which the caller must be present in, like any
  view; opened on Pi, at the caller's topmost workspaces (`useRoots()`; Pi itself for the owner). Leo isn't present in
  Pi, so Super Admin on Pi is denied for him like any address he isn't in; he opens it on Family (through Kids) or on
  Coding (by name, chapter 6), each his topmost workspace. Birthday, where he is hidden, isn't in his tree, because he
  isn't present there.
- **Every list pages:** the roots, each node's children and its things each have their own "more".
- **Each open node** holds its own `useChildren` (workspaces right below, for whoever is present in them) and its
  things. Nodes the caller isn't present in are left out.
- **Things:** `useThings` for whoever is let in. For Hide, Link and Manage ticks holders there, the management listing
  `useManagedThings` instead (chapter 12): it adds bare rows (`letIn: false`) for things they aren't let in on. That is
  how Anna reaches the coding tools' Who may: the coding tools give people no tick, so only the management listing
  shows them.
- **The right pane** shows a workspace's `Settings` view (General, What is here, Who is here, Who may; `target` is the
  tagged `{ kind: "workspace", workspace }`), or for a thing its `ThingPart` Settings and `ShareAndTicks`. Hide and Link
  holders get bare rows too, but only Manage ticks admits to a bare thing's `WhoMay`, so the pane offers the table on a
  bare row only to a Manage ticks holder; a Hide or Link holder gets the row and its switch, nothing more.
- **A guest** sees only what the people rules allow: no other members.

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
one value per person and key, not things. Two of them shape navigation:
- **Start in:** the workspace `/` opens. Anna sets Coding; Leo keeps the default, his first topmost workspace
  (Family). A workspace the person is no longer present in falls back to that default.
- **`views`:** per workspace, the view the person last chose in the View menu (step 2 of the order above). Entries of
  workspaces that are gone are dropped.

People change both in `/me` → Preferences (Start in) or by using the menu (`views`). Chapter 14 shows how a plugin
declares its own preference and its part in `/me`.

## The code

### Registering a family-wide view

Super Admin registers like any family-wide view. The things plugin's page facet does it; an app with an admin pane of
its own would do the same:

```tsx
// excerpt: things/web.tsx
// the part that registers Super Admin
import { defineFacet, Translations } from "@earendil-works/p3/v1";
import { workspaceView } from "@earendil-works/p3/v1/web";
import { AdminView } from "./admin-view.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
  workspaceView(self, { view: "things.admin", title: messages.message("superAdmin"), View: AdminView });
  self.contribute(Translations, messages.translations);
});
```

### The tree and the pane

A sketch of the admin view with plain HTML, to show the lists and parts it uses. A family-wide view gets
`FamilyMemberViewProps`, `{ workspace, open? }`, as a family member's views do; the admin view uses `workspace`, the one
it is opened on.

```tsx
// things/admin-view.tsx
import { withGranted } from "@earendil-works/p3/v1";
import {
  type FamilyMemberViewProps, ShareAndTicks, Settings, ThingPart, useAction, useChildren, useManagedThings, useMessages, useRoots,
  useThings, useWatch, useWorkspace,
} from "@earendil-works/p3/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** What the right pane shows: a workspace, or a thing as a full row or a bare one. */
type Selected =
  | { kind: "workspace"; workspace: string }
  | { kind: "thing"; workspace: string; thing: string; letIn: boolean };

/** Super Admin: the caller's tree on the left, the selected node on the right. */
export function AdminView({ workspace }: FamilyMemberViewProps) {
  const roots = useRoots();                                        // needs no admission anywhere
  const held = useWorkspace(workspace);
  const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
  const [selected, select] = useState<Selected | undefined>(undefined);
  const action = useAction();
  const { t } = useMessages(messages);
  // Opened on Pi: the caller's topmost workspaces. Opened elsewhere: that workspace's subtree.
  const fromRoots = info?.parent === null;
  const tops = fromRoots ? (roots.kind === "ready" ? roots.rows : []) : info === undefined ? [] : [{ workspace, name: info.name }];
  if (held.kind === "denied") return <p>{t("denied")}</p>;          // not present here: denied, as any view
  return (
    <div className="admin">
      <ul>
        {tops.map((row) => <WorkspaceNode key={row.workspace} workspace={row.workspace} name={row.name} onSelect={select} />)}
        {fromRoots && roots.kind === "ready" && roots.moreAfter && (
          <li><button onClick={() => action.run((ctx) => roots.more(ctx))}>{t("more")}</button></li>
        )}
      </ul>
      {selected !== undefined && <Detail selected={selected} />}
    </div>
  );
}

/** One workspace in the tree; its children and things load only while it is open. */
function WorkspaceNode({ workspace, name, onSelect }: { workspace: string; name: string; onSelect: (s: Selected) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button onClick={() => setOpen(!open)}>{open ? "▾" : "▸"}</button>
      <button onClick={() => onSelect({ kind: "workspace", workspace })}>{name}</button>
      {open && <NodeContents workspace={workspace} onSelect={onSelect} />}
    </li>
  );
}

/** An open node: the workspaces right below, then the things linked here (bare rows too, for managers). */
function NodeContents({ workspace, onSelect }: { workspace: string; onSelect: (s: Selected) => void }) {
  const children = useChildren(workspace, {});
  const things = useThings(workspace, { from: "here" });
  const managed = useManagedThings(workspace, { from: "here" });   // denied unless Hide, Link or Manage ticks here
  const action = useAction();
  const { t } = useMessages(messages);
  const list = managed.kind === "ready" ? managed : things.kind === "ready" ? things : undefined;
  return (
    <ul>
      {children.kind === "ready" &&
        children.rows.map((child) => <WorkspaceNode key={child.workspace} workspace={child.workspace} name={child.name} onSelect={onSelect} />)}
      {children.kind === "ready" && children.moreAfter && (
        <li><button onClick={() => action.run((ctx) => children.more(ctx))}>{t("moreWorkspaces")}</button></li>
      )}
      {list?.rows.map((row) => (
        <li key={row.thing}>
          <button onClick={() => onSelect({ kind: "thing", workspace, thing: row.thing, letIn: row.letIn })}>
            {row.name} {row.letIn ? "" : t("bareRow")}
          </button>
        </li>
      ))}
      {list?.moreAfter && <li><button onClick={() => action.run((ctx) => list.more(ctx))}>{t("moreThings")}</button></li>}
    </ul>
  );
}

/** The right pane: a workspace's Settings view; a thing's Settings part (when let in) and, for Manage ticks, Who may. */
function Detail({ selected }: { selected: Selected }) {
  const held = useWorkspace(selected.workspace);
  const manageTicks = held.kind === "ready" && withGranted(held.ref, "setTick") !== undefined;
  switch (selected.kind) {
    case "workspace":
      return <Settings target={{ kind: "workspace", workspace: selected.workspace }} />;
    case "thing":
      return (
        <>
          {selected.letIn && <ThingPart workspace={selected.workspace} thing={selected.thing} part="Settings" />}
          {(selected.letIn || manageTicks) && <ShareAndTicks workspace={selected.workspace} thing={selected.thing} layout="table" />}
        </>
      );
  }
}
```

- **Both lists are held, one is shown:** hooks can't be called conditionally, so a node holds `useThings` and
  `useManagedThings`; the second answers `denied` for a caller who holds none of Hide, Link and Manage ticks there.
  The management listing already carries the full rows too, so a manager sees one list.
- **Big trees expand on demand:** a closed node holds no list. Each open node keeps its own bookmarks per screen, and
  `more` loads the next page, called through `useAction` like every call from a click.
- **`ShareAndTicks` decides what a click may write:** it is the Who may table of chapter 7. On a bare row it is the
  only thing the pane opens, and `setTick` stays the only write.
- **People** come with the workspace's Settings view (Who is here); Super Admin also shows persons and groups with
  their views (`personView`, `groupView`) as nodes. They are left out of this sketch.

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

**Anna opens Super Admin on Deploy fix.** The View menu is Deploy fix's (the address's `open`). Anna picks Super Admin;
the page writes her `views` preference for Deploy fix and drops `?view=`. The tree starts at Deploy fix, the workspace
it is opened on. Next time she opens Deploy fix outside the coding rail it opens in Super Admin; clicking it in the
rail still opens the coding app.

**Anna selects the coding tools in Coding.** She holds Manage ticks in Coding (she made it, and she is the owner), so
the node's
`useManagedThings` is ready and carries the coding tools as a bare row. The pane shows only `ShareAndTicks`. She ✕es
Bash in the row for Deploy fix's agent; the next time the harness calls the coding tools' part for Deploy fix, `bash`
is no longer offered.

**Leo opens Super Admin.** On Pi it is denied: he isn't present there. He opens it on Family (present through Kids), one
of his topmost workspaces, and the tree starts at Family; Coding (put in by name) he opens the same way. In Family,
`useChildren` lists Kids' corner and Weekly shop but not Birthday: he is hidden there, so he isn't present in it, and a
child is listed only for whoever is present in it. In Family he holds none of Hide, Link and Manage ticks, so
`useManagedThings` is denied and he sees the things he is let in on: Groceries, with its Settings part showing the order
and the Who may table read-only.

**Leo asks the setup agent for Manage ticks.** He can't: "Set up Family" is private, so Leo, not present in it, can't
even see it. Had Anna shared it, Leo would be present from above, with Send from Everyone here; his message would have
gone straight through to `ticks_set`, and the warning in the Who may table would have been the only sign.

## Recap

| API | What it does |
|---|---|
| `workspaceView(self, { view, title, View })` | a view on every workspace, of any family member (chapter 12; [16 · Reference](16-reference.md)) |
| the View menu, `?view=` | switches views; the choice is the person's `views` preference |
| `useRoots()` | the caller's topmost workspaces |
| `useChildren`, `useThings`, `useManagedThings` | one open node of a tree: workspaces below, things, bare rows for managers |
| `Settings`, `ThingPart`, `ShareAndTicks` | a workspace's Settings view, a kind's Settings part, a thing's Who may table |
| `people_manage`, `ticks_set` | the things layer's agent tools for an agent holding Manage people or Manage ticks |
| Start in, `views` | preferences that shape navigation: where `/` opens, which view a workspace opens in |

Next: [13b · Polls](13b-polls.md), a complete plugin: an agent asks the room.
