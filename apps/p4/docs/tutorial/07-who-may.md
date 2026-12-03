# 7 · Who may: ticks, cell by cell

## The use case

In chapter 3 Anna took Leo's Write on Groceries with one click. Now she wants the rest of the
table to make sense, and more than one click: in Weekly shop the agent may read the groceries, but no agent should
change the family list from there; Kids' corner is Leo's own place, so he should get Make, Link and Hide in it; and
in Weekly shop she wants one simple switch per person, "may write to the agent": on for Kim, who wants to ask for
recipes, off for Leo, who keeps asking for candy.

## What you'll learn

- **Cells:** per thing, party and tick, a cell is none, given or withheld; a click cycles through them; below the link
  only withholding is offered.
- **Adding up and withholding:** a party's ticks are the union of every route it counts as; a ✕ on a person's row beats
  every route, a ✕ on the Agents row vetoes every agent route.
- **Who may, three layers:** the data and its one write (`WhoMay`, `Workspace.setTick`), the headless hook
  (`useWhoMay` with `set` and `toggle`), and the component (`ShareAndTicks`, in the Share modal that `ManageDialog`
  opens).
- **Keeping someone out:** which tool for which goal, and the "Leo off" footgun.
- **`makeTick` and `partyKey`:** a kind's Make tick by name, and a party as a stable key.

## What Anna sees

*Groceries' Share modal in Family: Everyone here and the agents have Read and Write; Leo's own row withholds Write,
so his Read shows greyed (it comes from Everyone here).*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Groceries</b></span><span class="who">Anna</span></div>
  <div class="sheet">
    <div class="h">Share · Groceries · Who may</div>
    <table class="ticks">
      <tr><th></th><th>Read</th><th>Write</th></tr>
      <tr><td>Everyone here</td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
      <tr><td>Agents</td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
      <tr><td>Anna <span class="muted">(owner)</span></td><td><span class="c inherited"></span></td><td><span class="c inherited"></span></td></tr>
      <tr><td>Leo</td><td><span class="c inherited"></span></td><td><span class="c withheld"></span></td></tr>
      <tr><td><span class="btn">+ Add a person or group</span></td><td></td><td></td></tr>
    </table>
    <div class="note">Leo: Read "from Everyone here"; Write withheld by every route.</div>
  </div>
</div>
```

*The same notebook's Who may in Weekly shop, below the link: everything is greyed from Family; the only local cell
is the ✕ on the Agents row.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Weekly shop</b></span><span class="who">Anna</span></div>
  <div class="sheet">
    <div class="h">Share · Groceries (from Family) · Who may</div>
    <table class="ticks">
      <tr><th></th><th>Read</th><th>Write</th></tr>
      <tr><td>Everyone here</td><td><span class="c inherited"></span></td><td><span class="c inherited"></span></td></tr>
      <tr><td>Agents</td><td><span class="c inherited"></span></td><td><span class="c withheld"></span></td></tr>
    </table>
    <div class="note">Below the link a click only withholds or clears. The agents' ✕ holds for every agent route here.</div>
  </div>
</div>
```

*Weekly shop's own form: one switch per person for Send on the session's agent thing.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Weekly shop</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="h">Who may write to the agent</div>
    <div class="row"><span class="switch on"></span> Anna</div>
    <div class="row"><span class="switch on"></span> Gran</div>
    <div class="row"><span class="switch"></span> Leo <span class="muted">· switched off here</span></div>
    <div class="row"><span class="switch on"></span> Kim <span class="muted">· guest</span></div>
  </div>
</div>
```

## Cells: none, given, withheld

**Problem.** Ticks reach a party by several routes, so a table of ✓ and empty boxes can't tell "Leo gets Write because
everyone does" from "Leo is given Write here", and can't say "not Leo, whatever else gives it".

**Example.** In Groceries' table in Family, Leo's row had no cells of its own at first: his Read and Write showed
greyed, from Everyone here. Chapter 3's change took two clicks on his Write cell: one to ✓ (given on his own row, now
given twice), one more to ✕ (withheld). A third click would clear it again: greyed ✓, from Everyone here.

**Rule.** Per thing, party and tick, written in one workspace, a cell is **none**, **given** or **withheld**:

| Cell shows | Means |
|---|---|
| ✓ | given here, on this row |
| ✕ | withheld here, on this row |
| greyed ✓ | none here; another route gives it (the form names it: "Everyone here", "given by Moderate") |
| empty | none here; no route gives it |

- **A click cycles** none → given → withheld → none. **Below the link** (a thing linked above, as Groceries in Weekly
  shop) only none ↔ withheld: what comes from above only gets less.
- **The server computes every cell:** its look, its effective value, and the values a click may write. A value that
  can't take effect (a ✓ under a veto from above) isn't offered.
- **Writing a cell needs Manage ticks** in that workspace. The maker of a workspace has it; Anna made Family and Weekly
  shop. On things from above Manage ticks may only withhold.

*The click cycle: three values where the thing is linked, two below the link.*

```mermaid
flowchart TB
  N["none<br/><small>other routes count</small>"]:::things
  G["given ✓<br/><small>this row gives it</small>"]:::focus
  X["withheld ✕<br/><small>this row takes it away</small>"]:::focus
  N2["none, below the link<br/><small>greyed ✓ from above</small>"]:::things
  X2["withheld ✕, below the link<br/><small>takes away what comes down</small>"]:::later
  N -- "click" --> G
  G -- "click" --> X
  X -- "click" --> N
  N2 -- "click" --> X2
  X2 -- "click" --> N2
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## Adding up, and withholding

**Problem.** If routes had an order of precedence ("the group row wins over Everyone"), nobody could predict a cell.
But taking something away from one person must still be possible without rewriting every route that gives it.

**Example.** Leo counts as himself, as Kids, and as Everyone here in Family (chapter 6). Groceries gives Everyone here
Read and Write, so Leo has both: the routes add up. Anna's ✕ on Write in Leo's own row takes Write from him by every
route, Everyone's included, here and below. A ✕ on Write in the Kids row would take away only the Kids route, and Leo
would keep Write from Everyone here.

**Rule.** No precedence: a party's ticks are the union of every route it counts as. The routes:
- Everyone here, the person's groups, rows written above (for a thing linked above), being the maker, being an owner,
  and other ticks that give this one (a tick may give another tick: notes' Write gives Read, chapter 3; chapter 13b's
  Moderate gives Export, a tick that gives no member, only a yes the kind checks with `granted.has("export")`).

Withholding:
- **✕ on a person's own row withholds the tick by every route** for that person, here and below, the owner route
  included, but not where another tick they hold gives it: with Write in effect, a ✕ on Leo's Read leaves Read in
  effect, and the cell shows the ✕ with "given by Write".
- **✕ on Everyone here or a group** takes away only that route.
- **✕ on the Agents row vetoes every agent route** here and below: the session agent rows, an agent maker's rows, all of
  them. A local ✓ under such a veto draws ✓ with "withheld for agents".
- **The owner's Manage ticks can't be withheld:** the cell shows locked and the write is refused, so an owner can always
  clear any ✕, their own included.
- **Management ticks go to named parties only:** Manage people and Manage ticks go to a person, a group or one named
  session's agent, never to the Agents row (chapter 13).

*Leo's Write on Groceries: Everyone here gives it; his own ✕ beats it. A ✕ on Kids would remove only the Kids route.*

```mermaid
flowchart TB
  E["Everyone here row<br/><small>Write given</small>"]:::things
  K["Kids row<br/><small>none</small>"]:::things
  L["Leo's own row<br/><small>Write withheld ✕</small>"]:::focus
  U["union of routes<br/><small>Write</small>"]:::plugin
  A["Leo's answer<br/><small>Read only</small>"]:::focus
  E -- "gives Write" --> U
  K -- "gives nothing" --> U
  U -- "Read, Write" --> A
  L == "beats every route" ==> A
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

### Keeping someone out

| Goal | How |
|---|---|
| Leo off one thing | ✕ on every tick in Leo's row |
| Leo out of a workspace | Manage people: take him out if put in here; hide him if he comes from above or through a group (chapter 6) |
| all agents off a thing | ✕ on every tick in the Agents row (every session below, every agent route) |
| one session's agent off a thing | in that session, a row for its agent, ✕ |
| a thing gone from one workspace for everyone | Hide it there (chapter 5) |

**Footgun: "Leo off".** A ✕ on every tick covers the ticks that exist today. If a later version of the notes plugin
adds a tick and gives it to Everyone here by default, it reaches Leo. To keep a person away from everything in a
workspace for good, hide them from the workspace instead.

## Who may: three layers

Every form that gives or withholds ticks stands on the same three layers. Use the highest that fits.

1. **Data and write.** `WhoMay { workspace, thing }` is live, one line per party with its label and cells, filtered by
   the people rules of chapter 6. `Workspace.setTick({ thing, party, tick, value })` writes one local cell (this
   workspace, party, tick): its manual row, an act by hand (who clicked isn't stored, and no cleanup takes it back);
   `value` is `"none" | "given" | "withheld"`. Other sources' rows (the maker's, the kind's defaults) stay, as routes.
   `thing` may be the workspace itself: its own ticks (Make, Link, Hide, ...) are set the same way. A row for a party
   not shown yet is added by setting a tick for it.
2. **Headless.** `useWhoMay(workspace, thing, { ticks?, parties? })` answers `{ kind: "loading" }`,
   `{ kind: "denied" }` or `{ kind: "ready", ticks, lines, moreAfter, more, set, toggle }`. A line is
   `{ party, key, rank, label, unnamed, sort, cells }` (Everyone here and Agents first, then by label, an agent the
   reader may not name last: `label: ""`, `unnamed: true`, worded by the page; `cells` by column name); a cell is
   `{ local, effective, others, look, next, canTurn: { on, off }, reason? }`:
   - `local` is the cell's own value, `effective` whether the party has the tick after every route (a tick another
     tick gives included), `others` whether another route gives it;
   - `look` is `"given" | "withheld" | "inherited" | "empty" | "locked"` (✓, ✕, greyed ✓, empty, an owner's Manage
     ticks);
   - `next` lists the values a click may write, in the cycle's order; `canTurn` whether a switch may turn the effect
     on or off (only where its write changes the effect); `reason` says why a change isn't offered, or by which route
     a tick in effect comes.
   - `set(party, tick, value, ctx)` writes the local cell, as `setTick` does. `toggle(party, tick, on, ctx)` sets the
     local cell so that `effective` becomes `on`: off withholds when another route gives the tick, else clears; on
     gives, or clears a local ✕ when another route gives it. It is what a switch wants.
3. **Component.** `<ShareAndTicks workspace thing layout? ticks? parties? />` draws the Who may table (`layout`:
   `"table"` or `"cards"`, by the viewport when left out: cards on a phone); the Share modal is that table in a modal or
   a phone sheet.

*The three layers: the component and any custom form share the hook; the hook reads `WhoMay` and writes through
`setTick`.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    C["ShareAndTicks<br/><small>the Who may table</small>"]:::plugin
    F["SendSwitches<br/><small>a custom form</small>"]:::plugin
    H["useWhoMay<br/><small>lines, cells, set, toggle</small>"]:::focus
  end
  subgraph SERVER["Server"]
    W["WhoMay<br/><small>live lines, computed cells</small>"]:::things
    T["Workspace.setTick<br/><small>one local cell</small>"]:::focus
  end
  C --> H
  F --> H
  H -- "watches: lines, live" --> W
  H == "toggle → setTick({ thing, party, tick, value })" ==> T
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## The code

### The Share modal: nothing to write

Every thing's Settings view already has a Share button, and Super Admin shows the same table (chapter 13). Where an
app lists things in its own way, it opens the same modal from a row: chapter 5's Context list gets a "Who may" button
per row.

```tsx
// excerpt: sessions/context-list.tsx
import { useState } from "react";
import { ManageDialog } from "@earendil-works/p4/v1/web";

// in ContextList (chapter 5), beside its other hooks: which thing's Share modal is open, if any
const [share, setShare] = useState<string | undefined>(undefined);

// inside the map, per row: a button that opens it
<button onClick={() => setShare(row.thing)}>{t("whoMay")}</button>

// once, after the map: the Share modal for that thing, as seen from this workspace
{share !== undefined && <ManageDialog workspace={workspace} part="share" thing={share} onClose={() => setShare(undefined)} />}
```

The modal holds `<ShareAndTicks workspace thing />`, which any view may also embed directly.

- **Who sees the table:** anyone let in on the thing sees the lines the people rules allow; only Manage ticks holders
  may change cells. For Leo every cell's `next` is empty, so nothing is clickable.
- **The workspace's own ticks** use the same component with `thing={workspace}`: Kids' corner's Who may lists Make
  (one column per kind), Link, Hide, Rename, Manage people and Manage ticks.

### `send-switches.tsx`: "may write to the agent"

**Problem.** A session's ticks on its agents live on one thing, its agent thing (chapter 11). Its full table has five
ticks (Read, Send, Stop, Configure, Archive subagents) and every party; Anna wants one question per person. **Example.**
Everyone here has Send on Weekly shop's agent thing by default, so Leo has it; Kim, a guest, doesn't (the agent thing
gives guests Read only). Turning Leo off must withhold Leo's own row, not take Everyone's Send from Gran too; turning
Kim on must give her row Send. **Rule.** A switch is one tick for one kind of party: show `effective`, write with
`toggle`, and let the server decide whether off means ✕ or clearing.

```tsx
// sessions/send-switches.tsx
import { partyKey } from "@earendil-works/p4/v1";
import { useAction, useMessages, useWhoMay } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** One switch per person: may they write to this session's agents (Send on its agent thing, `agent`). */
export function SendSwitches({ session, agent }: { session: string; agent: string }) {
  const form = useWhoMay(session, agent, { ticks: ["send"], parties: ["person"] });
  const action = useAction();
  const { t } = useMessages(messages);
  if (form.kind !== "ready") return null;
  return (
    <fieldset>
      <legend>{t("whoMaySend")}</legend>
      {form.lines.map((line) => {
        const cell = line.cells.send!;                            // the form asked for exactly this tick
        return (
          <label key={partyKey(line.party)} title={cell.reason}>
            <input type="checkbox" checked={cell.effective}
              disabled={cell.effective ? !cell.canTurn.off : !cell.canTurn.on}
              onChange={(e) => action.run((ctx) => form.toggle(line.party, "send", e.target.checked, ctx))} />
            {line.label}
          </label>
        );
      })}
      {action.error && <p role="alert">{action.error}</p>}
    </fieldset>
  );
}
```

Add to `messages.ts`: `whoMay: "Who may"` and `whoMaySend: "Who may write to the agent"`.

- **`effective`, not `local`:** Leo's local cell is none and his effective Send is on, from Everyone here. Toggling
  him off writes ✕ on his row; toggling him on again clears that ✕. Gran keeps Send throughout.
- **Kim's switch** gives Send on her own row, a row naming her as a person. The cap of chapter 6 (a guest has a tick
  only if Everyone here has it) is the target API's rule for the share's guest group; it says nothing of a row naming a
  guest, and this form follows the cell `canTurn` reports for her.
- **`partyKey(party)`** turns a party into a stable text key, for React's `key`.
- **`agent`** is the id of the session's agent thing, the thing that holds a session's ticks on its agents. Chapter 11
  introduces it and shows how a session's view finds it.

### Giving Leo his own place: the workspace's ticks

Anna opens Kids' corner's Who may (`<ShareAndTicks workspace={kidsCorner} thing={kidsCorner} />`), adds Leo's row and
clicks. Each click is one `setTick` on the workspace itself:

```ts
// excerpt: page code
import { makeTick } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1";

// what Anna's four clicks write: Leo may make notebooks, link, hide and rename in Kids' corner
// (ws: Kids' corner's Workspace, from useWorkspace, narrowed with withTicks(ws, "manageTicks"): Anna's Manage ticks)
const leo = { kind: "person", person: leoId } as const;
for (const tick of [makeTick(NotesKind), "link", "hide", "rename"])
  await ws.setTick({ thing: kidsCorner, party: leo, tick, value: "given" }, ctx);
```

- **`thing` is the workspace** for its own ticks. These ticks never come from above and never go down: Leo gets
  nothing in Family or Birthday from them.
- **No Manage people or Manage ticks for Leo** here: Anna could give them to him (he is a named person), but then Leo
  could invite people into Kids' corner and change everyone's ticks there.

## What happens when ...

**Anna withholds Write on Groceries from Leo while his notebook is open.** Her click is one `setTick` with
`value: "withheld"` on Leo's row in Family. [Chapter 3](03-read-and-write.md#what-happens-when-anna-withholds-leos-write)
traced what his page does; [chapter 15](15-under-the-hood.md#admission-and-seals) traces the server's side.

**Anna withholds Write on the Agents row in Weekly shop.** Groceries is linked above, so ✕ is the only value
offered. It vetoes Write for every agent route in Weekly shop and below. The session's held list publishes Groceries
with Read only; the notes part of chapter 2 is called again and offers `notes_read` on Groceries but no
`notes_write`, so the next request's tools have none. A script that already holds the old tool list is refused at the
call: `notes_write` is no longer installed ("Tool notes_write is not available"); a call already past that point meets
the reference's own check (`withTicks` in `execute`).

**Anna tries to withhold Manage ticks from herself in Family.** The cell shows locked: she is an owner, and an owner's
Manage ticks can't be withheld. `next` offers nothing, and a hand-made `setTick` is refused.

**Gran opens the Who may table of Groceries.** She is let in, so she sees the lines the people rules allow, but she
holds no Manage ticks in Family: every cell's `next` is empty and `canTurn` is false both ways.

## Recap

| API | What it does |
|---|---|
| cell: none, given, withheld | one party's one tick on one thing in one workspace ([reference](16-reference.md)) |
| ✓, ✕, greyed ✓, empty, locked | how a cell looks: given here, withheld here, given by another route, nothing, an owner's Manage ticks |
| adding up | a party's ticks are the union of every route; ✕ on a person beats every route; ✕ on Agents vetoes every agent route |
| `WhoMay { workspace, thing }` | live lines per party with computed cells |
| `Workspace.setTick({ thing, party, tick, value })` | writes one local cell (Manage ticks); `thing` may be the workspace |
| `useWhoMay(workspace, thing, { ticks?, parties? })` | the headless form: `lines`, `set`, `toggle`, per-cell `next` and `canTurn` |
| `<ShareAndTicks workspace thing layout? />` | the Who may table, as in the Share modal |
| `partyKey(party)` | a stable text key for a party |
| `makeTick(Kind)` | the Make tick's name for a kind, `@make:<kind>` (chapter 4) |

Next: [8 · Contributions](08-contributions.md), where ticks give the agent something: instructions and skills.
