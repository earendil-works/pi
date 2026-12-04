# 4 · Making things: new notebooks from the page and from an agent

## The use case

Server code made Groceries in chapter 1. Now Anna wants a second notebook in Family, "Hardware store", for the
weekend's repairs, and she makes it herself from Family's add dialog. In the session "Weekly shop" she
asks the agent: "Start a packing list for Saturday's picnic, blanket first." The agent makes a notebook "Picnic" with
its first note. This chapter lets people and agents make notebooks, and says who may and what the maker gets.

## What you'll learn

- **Make:** the workspace tick that lets a party make things of a kind there (`@make:notes.notes`), what a workspace
  offers to make (`makes`) and the make itself (`make`), the same on every host.
- **`makers`:** the kind's cap on who may make it at all (`"anyone"`, `"people"`, `"plugin"`).
- **Making:** `input` and the `making` hook, which writes a new notebook's first note before it exists.
- **The add dialog** (`pluginTitle`) on the page, and `notes_create` with `session.makes` and `session.make` for the
  agent.
- **The maker's ticks:** what the party who made a thing holds on it.

## What Anna sees

*Family's add dialog: the plugins' headings, each with the kinds Anna may make here. She picks Notebook and names it.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › <b>Family</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="row"><span class="badge k-notes">N</span> Groceries</div>
  </div>
  <div class="sheet">
    <div class="h">Add to Family</div>
    <div class="h">Notes</div>
    <div class="row on"><span class="badge k-notes">N</span> Notebook</div>
    <div class="h">Checklists</div>
    <div class="row"><span class="badge">C</span> Checklist</div>
    <div class="row">Name <span class="input">Hardware store</span> <span class="btn primary">Make</span></div>
    <div class="note">"Notes" is the plugin's heading (pluginTitle), "Notebook" the kind's title (thingPage).</div>
  </div>
</div>
```

*The agent in Weekly shop makes "Picnic" from a script; Anna sees the new notebook in the session.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Weekly shop</b></span><span class="who">Anna</span></div>
  <div class="body cols">
    <div class="rail">
      <div class="h">In this session</div>
      <div class="row on"><span class="badge k-notes">N</span> Picnic</div>
    </div>
    <div class="main">
      <div class="row"><b>Anna</b> Start a packing list for Saturday's picnic, blanket first.</div>
      <div class="card"><div class="row"><span class="chip">Ran a script · 3 calls</span> <span class="muted">notes_create "Picnic" · notes_write ×2</span></div></div>
      <div class="row"><b>Agent</b> Made the notebook Picnic: Blanket, Plates, Lemonade.</div>
    </div>
  </div>
</div>
```

## Make: who may make what, where

**Problem.** A notebook is always made *in* a workspace, and the people of that workspace decide who may add things to
it. Groceries' own ticks can't decide that: the new notebook doesn't exist yet.

**Example.** Anna opens Family's add dialog. It lists Notebook because Anna holds Make for notebooks in Family. Anna is
the owner of this Pi, and the owner holds every tick for people, Make included. The agent of Weekly shop may make
notebooks in its own session: a session gives the agents of its session Make for everything there.

**Rule.**
- **Make is a workspace tick,** given and withheld per party like any tick (chapter 5 is about workspace ticks):
  `@make:notes.notes` lets a party make notebooks in that workspace, `@make:*` anything.
- **`makes`** is what the caller may make in a workspace: their Make ticks there, minus what is withheld, capped by
  each kind's `makers`. For an agent it also holds only kinds that give agents at least one tick (`for: "agents"` or
  `"all"`): an agent never makes a thing it couldn't hold. The add dialog shows what `makes` offers; the agent's part
  reads `session.makes`.
- **The make** accepts only what `makes` offers at its commit, and checks the input against the kind's schema on the
  server; after `making` it checks again that the caller still has Make there and the parent is still there. The
  call has one shape on every host, `make(Kind, { name, input }, ctx)`, answering the new `thing`: the add dialog calls
  the workspace's `makeThing`, the agent's tool `session.make`, server code `makeThing(things, Kind, ...)` (chapter 11).

### `makers`: the kind's cap

**Problem.** Some kinds may only be made by server code (a session's agent thing, which holds a session's agents,
chapter 11), some only by people (a project), some by people and agents alike.

**Example.** A notebook is something anyone may start: Anna from the add dialog, the agent from a script. Before this
chapter `NotesKind` had no `makers`, so it was `"plugin"`, server code only, and nobody saw Notebook in an add
dialog, whatever their Make ticks.

**Rule.** `makers` is `"anyone"` (people and agents), `"people"` or `"plugin"` (the default). It caps `makes`: Make
ticks can't offer a kind to someone its `makers` leaves out.

*What `makes` is made of: the caller's Make ticks in the workspace, capped by the kind's `makers`. It feeds the add
dialog and the agent's `notes_create`.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    D["add dialog<br/><small>offers what makes has</small>"]:::plugin
  end
  subgraph WORKER["Worker · the agent of Weekly shop"]
    C["notes_create<br/><small>offered if mayMake(session.makes)</small>"]:::plugin
  end
  subgraph SERVER["Server"]
    M["makes<br/><small>thing and workspace kinds</small>"]:::focus
    T["things store<br/><small>Make ticks per workspace</small>"]:::things
    K["NotesKind<br/><small>makers: anyone</small>"]:::focus
  end
  D -- "reads makes in Family" --> M
  C -- "reads session.makes" --> M
  M -- "Make ticks: @make:notes.notes, @make:*" --> T
  M -- "capped by makers" --> K
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## Making: `input` and `making`

**Problem.** The agent was asked for a packing list "blanket first". If it made an empty notebook and then added the
note, there would be a moment with an empty Picnic, and a failure between the two calls would leave it empty for good.

**Example.** `notes_create` passes `{ name: "Picnic", input: { text: "Blanket" } }`. The things layer calls the notes
plugin's `making` hook *before* the commit that makes the thing; `making` writes the first note. Then the commit
links Picnic in Weekly shop. Readers never see it without its note.

**Rule.**
- **`input`** is the schema of what a make hands over (an object; `{}` when nothing is asked). Notebooks take an
  optional first note.
- **`making({ thing, workspace, input, by }, ctx)`** runs before the commit and prepares the thing's contents. A
  throw makes nothing. If the make is refused after `making` wrote (the caller lost Make meanwhile), the things layer
  runs `deleted`, so the first note goes too; after a crash during `making` it runs `deleted` as well, unless the make
  committed.
- **`by`** is who made it, as a **source** (whoever caused the make: a person, an agent, a thing, a sign-in provider
  or a plugin); `callerOf(by)` turns it into the note's author: a person or a session's agent
  as itself, anything else as the server.
- **The name** comes beside the input (`make` takes `name`): the add dialog asks for it, the tool takes it.

## The maker's ticks

**Problem.** A maker must be able to use what they just made, even where the defaults wouldn't give it to them.

**Example.** Anna makes Hardware store. Later she puts ✕ on Everyone here's Write on it, to keep the list hers while
she plans. She still writes: as its maker, she holds Read and Write as her own rows. The agent that made Picnic holds
Read and Write on it as Weekly shop's agent, apart from the Agents row's defaults.

**Rule.** The maker gets every tick that fits it, as ordinary tick rows people can change: a person the ticks for
people and all, an agent those for agents and all. The default ticks are written beside them in the same commit. A ✕
set later on the Agents row (chapter 7) still vetoes every agent route, the agent maker's included. At the make there
is none yet: a thing just made has no tick rows, so the agent that made it always holds it.

*Anna makes Hardware store: the make is checked against `makes`, `making` runs before the commit, and the commit
writes the link, the default ticks and Anna's maker rows together.*

```mermaid
sequenceDiagram
  participant P as Anna's page: add dialog
  participant T as Server: things store
  participant N as Server: notes (thingServer)
  P->>T: Workspace.makeThing({ kind: "notes.notes", name: "Hardware store", input: {} })
  T->>T: makes offers notebooks to Anna in Family?
  T->>N: making({ thing, workspace: Family, input: {}, by: Anna })
  N-->>T: done (no first note)
  rect rgb(255,244,229)
  Note over T: one commit: the thing, its link in Family, default ticks, Anna's maker rows
  end
  T-->>P: { thing }
```

## The code

Five small changes: the kind says who may make one and what a make hands over, the server writes the first note, the
page gives the add dialog its heading, and the agent gets `notes_create`.

### `contract.ts`

Add `makers` and `input` to `NotesKind`; everything else stays as in chapter 3:

```ts
// excerpt: notes/contract.ts
export const NotesKind = defineThing("notes.notes", {
  version: 1,
  // no view ids: the page's thingPage lists them (ERNDL-1404, planned; main still declares `views`)
  makers: "anyone",                                   // new: people and agents, where Make offers it
  state: { order: NotesOrder, list: listOf(Note) },
  methods: {
    more: method(),
    page: method(obj({ after: opt(str()) }), NotesPage),
    add: method(obj({ text: NoteText }), str()),
    edit: method(obj({ id: str(), text: NoteText })),
    remove: method(obj({ id: str() })),
    setOrder: method(obj({ order: NotesOrder })),
  },
  ticks: {
    read: { label: messages.message("tickRead"), gives: ["order", "list", "more", "page"] },
    write: { label: messages.message("tickWrite"), gives: ["read", "add", "edit", "remove", "setOrder"] },
  },
  defaultTicks: { everyone: ["read", "write"], agents: ["read", "write"] },
  input: obj({ text: opt(NoteText) }),    // new: an optional first note
});
```

### `server.ts`: `making`

Import `callerOf` from `/v1/server` and add the hook beside `deleted`:

```ts
// excerpt: notes/server.ts
import { callerOf, People, thingServer } from "@earendil-works/p4/v1/server";

    /** A new notebook: its first note, if the make gave one, before the commit that makes the thing. */
    making: async ({ thing, input, by }, ctx) => {
      if (input.text === undefined) return;
      await (await ctx.get(NotesStore, {})).add({ notebook: thing, text: input.text, author: callerOf(by) }, ctx);
    },
```

- **`making` is a hook, not a caller's object:** it runs outside `implement`, so it reaches the store with `ctx.get`,
  as `deleted` does.
- **`input` is typed** by the kind's `input` schema: `input.text` is `string | undefined`.
- **Nothing checks that the notebook exists yet:** `thing` is the new id, reserved for this make. If the commit is
  refused, `deleted` clears the note (`clear` is safe to repeat).

### `messages.ts` and `web.tsx`: the add dialog's heading

The add dialog groups kinds under their plugin's heading. Add the text to `messages.ts`:

```ts
// excerpt: notes/messages.ts
    plugin: "Notes",
```

and register it in `web.tsx`:

```tsx
// notes/web.tsx
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { NotesSettings, NotesView } from "./notes-view.tsx";

export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: DescriptionIcon });   // new: the add dialog's heading
  thingPage(self, NotesKind, {
    title: messages.message("kindTitle"),
    Icon: DescriptionIcon,
    views: [{ view: "notes.notes", title: messages.message("view"), area: "main", View: NotesView, follow: ["list"] }],
    Settings: NotesSettings,
  });
  self.contribute(Translations, messages.translations);
});
```

- **The dialog is p4's own** (`AddThing`): it lists what the workspace's `makes` offers the person, under each plugin's
  heading, with each kind's title and icon from `thingPage`, and calls the workspace's `makeThing` with the name typed.
- **No `Make` step:** a kind whose input needs a form gives `thingPage` a `Make` component (a sign-in, chapter 10).
  A notebook's only input field is optional, so the dialog asks only for the name and makes it with an empty input.

### `worker.ts`: `notes_create`

The part now uses its second argument, `session`. Change the imports and the part, and add the tool:

```ts
// excerpt: notes/worker.ts
// the imports, the part and the new tool; notesList, notesRead, Change, notesWrite and find stay as in chapter 3
import { arr, bool, defineFacet, forbidden, invalid, lit, mayMake, obj, opt, str, union, withTicks } from "@earendil-works/p4/v1";
import { defineTool, type HarnessSession, type HeldThing, thingHarness } from "@earendil-works/p4/v1/worker";
import { NotesKind, NotesOrder, NotesPage, NoteText } from "./contract.ts";

export default defineFacet((_host, self) => {
  thingHarness(self, NotesKind, (things, session) => {
    const readable = things.filter((n) => n.granted.has("read"));
    const writable = things.filter((n) => n.granted.has("write"));
    return {
      namespace: { name: "notes", description: "Notebooks: lists of notes everyone here sees." },
      tools: [
        ...(things.length > 0 ? [notesList(things)] : []),
        ...(readable.length > 0 ? [notesRead(readable)] : []),
        ...(mayMake(session.makes, NotesKind) ? [notesCreate(session)] : []),      // new
        ...(writable.length > 0 ? [notesWrite(writable)] : []),
      ],
    };
  });
});

/** notes_create: a notebook in this session, optionally with a first note. */
function notesCreate(session: HarnessSession) {
  return defineTool({
    name: "notes_create",
    description: "Makes a notebook in this session; everyone here sees it. Optional first note `text`. Answers its `id`.",
    parameters: obj({ name: str(), text: opt(NoteText) }),
    structuredOutputSchema: obj({ id: str() }),
    execute: async ({ name, text }, _api, context) => {
      // Answers once the new notebook is in this agent's held list, so its next tool call finds it; a refused make
      // (Make lost meanwhile, the session gone) throws, and the script gets that error.
      const { thing } = await session.make(NotesKind, { name, input: text === undefined ? {} : { text } }, context);
      return { output: [{ type: "text", text: thing }], structuredOutput: { id: thing } };
    },
  });
}
```

`notesList`, `notesRead`, `Change`, `notesWrite` and `find` stay as in chapter 3.

- **`mayMake(session.makes, NotesKind)`** says whether the session offers notebooks to this agent. The part is called
  again when `makes` changes, so the tool comes and goes with the Make tick.
- **`session.make(Kind, { name, input }, ctx)`** makes the thing in the session and answers `{ thing, held }`, `held`
  being the new `HeldThing`, once the thing is in the agent's published held list. `makes` offers an agent only kinds
  that give agents a tick, so there is no "made but not held" answer; a make is still refused for ordinary reasons
  (Make lost meanwhile, the session gone). The tool never waits for the held list itself, and a committed make is
  never asked to repeat. `session.makes` and `session.make` come after the holding, with [ERNDL-1419 Making as the
  agent (session.makes, session.make, notes_create)](https://linear.app/earendil/issue/ERNDL-1419) (planned), which
  wires `make` over `makeAsAgent` (`/v1/worker`), and `notes_create` with them.
- **No `replay: "safe"`:** a make is a write. If the worker restarts in the middle, the call is not run again.

## What happens when the agent makes "Picnic"

1. Weekly shop's worker calls the notes part with the session's `makes`: the session gives its agents `@make:*`, and
   `NotesKind.makers` is `"anyone"`, so `makes` offers notebooks. The part answers `notes_create` among its tools.
2. Anna asks for the packing list. The model runs a script:

```js
// excerpt: code-mode script (Weekly shop)
const { id } = await tools.notes_create({ name: "Picnic", text: "Blanket" });
for (const text of ["Plates", "Lemonade"]) await tools.notes_write({ notebook: id, change: { kind: "add", text } });
```

3. `notes_create` calls `session.make`. The server checks that `makes` still offers notebooks to the agent in Weekly
   shop and that `{ text: "Blanket" }` fits `input`.
4. The things layer calls `making`: the store adds "Blanket" with the agent as author. Then one commit links Picnic
   in Weekly shop with the default ticks (everyone and the agents: Read and Write) and the agent's maker rows.
5. The server publishes the agent's new held list with Picnic; the worker calls the part again, and `notes_write` now
   accepts Picnic's id. Only then does `session.make` answer `{ thing, held }`, and the tool `{ id }`.
6. The script has the id as a value and writes the two notes; the next call finds Picnic because the held list already
   has it. Had Anna taken away the agents' Make in Weekly shop while `making` ran, the make would have been refused
   after `making` (its note cleared again), and the script would have stopped with that error.
7. Anna sees Picnic in the session with its three notes.

*An agent makes a notebook from a script: the make goes through the session's Make, `making` writes the first note,
and the new notebook reaches the part before the next tool call.*

```mermaid
sequenceDiagram
  participant C as Worker: code mode
  participant P as Worker: notes part
  participant T as Server: things store
  participant N as Server: notes (thingServer)
  C->>P: tools.notes_create({ name: "Picnic", text: "Blanket" })
  P->>T: session.make(NotesKind, { name, input: { text } })
  T->>N: making: add "Blanket" (author: the agent)
  rect rgb(255,244,229)
  Note over T: commit: link in Weekly shop, default ticks, the agent's maker rows
  end
  T-->>P: held list with Picnic: the part is called again
  T-->>P: { thing, held }
  P-->>C: { id }
  C->>P: tools.notes_write({ notebook: id, change: add "Plates" })
```

## Recap

| API | What it does |
|---|---|
| Make (`@make:<kind>`, `@make:*`) | the workspace tick that lets a party make things of a kind there ([reference](16-reference.md)) |
| `makes` | what the caller may make in a workspace: Make ticks capped by each kind's `makers` |
| `makers: "anyone" \| "people" \| "plugin"` | who may make things of the kind at all; `"plugin"` by default |
| `input` | the schema of what a make hands over |
| `making({ thing, workspace, input, by }, ctx)` | prepares a new thing before the commit; a throw makes nothing |
| `callerOf(by)` | the maker as a `Caller` (person, agent, or the server) |
| `pluginTitle(self, { title, Icon })` | the plugin's heading in the add dialog |
| `mayMake(makes, Kind)` | whether `makes` offers the kind |
| `session.make(Kind, { name, input }, ctx)` | the agent makes a thing in its session; answers `{ thing, held }`; refused only for ordinary reasons (Make lost, the session gone) |
| the maker's ticks | the maker holds every tick that fits it, as editable rows |

Next: [5 · Workspaces](05-workspaces.md), where Groceries in Family is seen from the sessions below it.
