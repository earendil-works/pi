# 2 · Agents use it: the agent reads and adds groceries

## The use case

Anna plans the week's meals with an agent in the session "Weekly shop", a session in Family. She
writes: "We're out of eggs and coffee, put them on the list." The agent should find Groceries, see what is on it
already, and add what is missing, so the note shows up on Leo's phone like any other. This chapter gives the session's
agent notes tools: a list of its notebooks, a read, and a write. The notes it adds show under the session's name,
"Weekly shop", to the people present in it.

## What you'll learn

- **Held things and the harness part:** the server works out which things a session's agent holds and with which
  ticks; your worker facet turns them into tools with `thingHarness`.
- **Tools with `execute`:** `defineTool`, one tool per verb (`notes_list`, `notes_read`, `notes_write`), each taking a
  notebook's id from `notes_list`.
- **Code mode and structured output:** kind tools sit behind code mode (the model calls them from scripts), and each
  returns `structuredOutput`, so a script gets values, not text.
- **Rechecking at the call:** a tool checks its tick again on the live reference when it runs.

## What Anna sees

*The session "Weekly shop": Anna's message, the agent's script with its nested calls, and the notes it added.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Weekly shop</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="row"><b>Anna</b> We're out of eggs and coffee, put them on the list.</div>
    <div class="card">
      <div class="row"><span class="chip">Ran a script · 4 calls</span></div>
      <div class="row muted">notes_list → Groceries (write)</div>
      <div class="row muted">notes_read Groceries → Bread, Milk, Apples</div>
      <div class="row muted">notes_write Groceries "Eggs" · notes_write Groceries "Coffee"</div>
    </div>
    <div class="row"><b>Agent</b> Added Eggs and Coffee to Groceries; Milk was already on it.</div>
  </div>
</div>
```

*Groceries a moment later, on Leo's phone: the agent's notes, like anyone's.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Family › <b>Groceries</b></span><span class="who">Leo</span></div>
  <div class="body">
    <div class="row"><span class="badge k-notes">N</span> Coffee <span class="muted">· Weekly shop, 18:31</span></div>
    <div class="row"><span class="badge k-notes">N</span> Eggs <span class="muted">· Weekly shop, 18:31</span></div>
    <div class="row"><span class="badge k-notes">N</span> Bread <span class="muted">· Leo, 10:05</span></div>
    <div class="note">The agent's notes come through the same add as Leo's; the view names their author by the session, "Weekly shop": Leo is present in it.</div>
  </div>
</div>
```

## Held things and the harness part

**Problem.** An agent's tools must follow what it may do right now. The agent of Weekly shop may write Groceries
today; if Anna takes Write away from the agents tomorrow, its next request must not offer writing, and a call already
offered must be refused.

**Example.** The server decides what the session's agent holds: every thing it is let in on where the session is
(Groceries, through Family), each with what its ticks give. It publishes that list to the session's **worker**, the
third host, which runs the agent's **harness** (the loop that prompts the model and runs its tools). The worker holds a
live reference to each held thing and calls each kind's **harness part** with the things of that kind. The notes part
answers "these tools", and the harness installs them.

**Rule.**
- A **held thing** is `{ thing, workspace, depth, kind, implements, ref, granted }`: the thing's id, where
  the agent holds it, its kind and the interface it implements (`""`: none; interfaces are chapter 9), the agent's
  live **reference** (`ref`, as the agent) and what its ticks gave when the list was published (`granted`, a set of the
  ticks granted and the members they give).
- A **harness part** is a function `(things, session) => { ... }` registered with `thingHarness(self, Kind, fn)` in
  `worker.ts`. `things` is every held thing of the kind, nearest last. It may be empty: the part checks for that.
- **It is called again** whenever the list or a grant changes, so the tools always match what the agent may do.
- **The agents need a tick to be let in,** like people. This chapter gives them Write by default
  (`defaultTicks.agents`); without it, Groceries wouldn't exist for the agent at all.

*Who decides what, on which host: the server publishes the held things, the notes part turns them into tools.*

```mermaid
flowchart TB
  subgraph WORKER["Worker · the agent of Weekly shop"]
    H["held Groceries<br/><small>ref, granted: add</small>"]:::plugin
    P["notes part<br/><small>thingHarness(self, NotesKind, fn)</small>"]:::focus
    C["code mode<br/><small>scripts call tools.notes_*</small>"]:::plugin
  end
  subgraph SERVER["Server"]
    T["things store<br/><small>links, ticks, presence</small>"]:::things
    O["Groceries object for the agent<br/><small>list, more, page, add</small>"]:::plugin
  end
  T == "publishes: held things" ==> H
  H -- "things of the kind" --> P
  P -- "notes_list, notes_read, notes_write" --> C
  C -- "add({ text }) on the agent's ref" --> O
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## Code mode and structured output

**Problem.** Every tool offered to the model costs tokens on every request. An agent that holds notebooks, a checklist,
terminals and skills would carry a dozen tool descriptions it rarely uses.

**Example.** The model gets a short `codemode` prompt section listing namespaces: "notes: Notebooks: lists of notes
everyone here sees." When Anna asks for groceries, it looks into the namespace (`describeNamespace("notes")`) and runs a
script:

```js
// excerpt: code-mode script (Weekly shop)
const books = await tools.notes_list({});
const groceries = books.find((b) => b.name === "Groceries");
const page = await tools.notes_read({ notebook: groceries.id });
const have = new Set(page.rows.map((n) => n.text.toLowerCase()));
for (const text of ["Eggs", "Coffee", "Milk"]) {
  if (!have.has(text.toLowerCase())) await tools.notes_write({ notebook: groceries.id, text });
}
return page.rows.map((n) => n.text);
```

**Rule.**
- **Kind tools are behind code mode:** the harness marks them deferred and callable from scripts only, so the model
  doesn't see them in its tool list. It finds them with `searchTools`, `describeTool` and `describeNamespace`, and
  calls them from a script. p4's harness installs code mode itself; the plugin only names its **namespace**
  (`{ name, description }`).
- **Values for scripts:** each tool declares a `structuredOutputSchema` and returns `structuredOutput`. That is why
  `books` above is an array and `groceries.id` a string, not JSON text to parse. `output` stays the model's text.
- **Ids from `_list`:** every other tool takes a notebook's id that `notes_list` answered, so the tool descriptions
  stay fixed text whatever the agent holds.
- **Replay:** tools that only read set `replay: "safe"`, so a worker restart may run them again; writes keep the
  default and are never repeated by a replay.

*One script, three kinds of nested calls: values come back as `structuredOutput`, and the write reaches the server on
the agent's reference.*

```mermaid
sequenceDiagram
  participant M as Worker: the model
  participant C as Worker: code mode
  participant N as Worker: notes tools
  participant S as Server: Groceries object (agent)
  M->>C: run the script
  C->>N: notes_list({})
  N-->>C: [{ id, name: "Groceries", write: true }]
  C->>N: notes_read({ notebook })
  N->>S: page({}, ctx)
  S-->>N: { rows, next? }
  rect rgb(255,244,229)
  C->>N: notes_write({ notebook, text: "Eggs" })
  Note over N: recheck: ref.add still there?
  N->>S: add({ text: "Eggs" }, ctx)
  end
  S-->>N: note id
  N-->>C: { id }
  C-->>M: the script's result
```

## Rechecking at the call

**Problem.** `granted` is the grant at the moment the tools were built. A tick can be taken back a second later,
while a script is halfway through.

**Example.** The agent's script has added "Eggs". Anna, in Groceries' Share modal (chapter 7), takes Write away from
the agents. The script's next call is `notes_write` for "Coffee".

**Rule.** A grant is checked twice. `granted` decides which tools to offer; the live reference decides at the call.
- **Here Write is the agents' only tick,** so taking it away lets them out of Groceries altogether: the held list drops
  it, and a call on the old reference is refused on the server as revoked.
- **From chapter 3 on, an agent may keep Read and lose Write.** Then the reference stays and only `add` goes from it.
  Inside `execute` the tool reads `ref.add` again; absent, it refuses with `forbidden`, and the model reads why. The
  server would refuse anyway (the method is gone from the agent's object); checking first gives the model a clear
  message. `notes_write` checks this way from now on, so it stays right when chapter 3 adds Read.

## The code

The agent needs three changes: the kind gets a read for tools (`page`) and gives the agents Write by default, the
server implements `page`, and a new `worker.ts` holds the part and its tools.

### `contract.ts`: a page read, and Write for the agents

**Why a second read.** `list` is followed live while a view follows it, which suits a page. A tool wants one page now,
not followed, and a cursor to the next. Add `NotesPage` below `Note`, and change `NotesKind`:

```ts
// excerpt: notes/contract.ts
// add to the imports: arr, opt

/** A page of notes read now, newest first; `next` goes into `after` for the next page (absent: no more). */
export const NotesPage = obj({ rows: arr(Note), next: opt(str()) });
export type NotesPage = Static<typeof NotesPage>;

/** A notebook: a list of notes, newest first. Write adds notes. */
export const NotesKind = defineThing("notes.notes", {
  version: 1,
  // no view ids: the page's thingPage lists them (ERNDL-1404, planned; main still declares `views`)
  state: {
    list: listOf(Note),
  },
  methods: {
    more: method(),
    page: method(obj({ after: opt(str()) }), NotesPage),   // new: one page now, for tools
    add: method(obj({ text: NoteText }), str()),
  },
  ticks: {
    write: { label: messages.message("tickWrite"), gives: ["add"] },
  },
  defaultTicks: { everyone: ["write"], agents: ["write"] },   // new: the agents of sessions here
});
```

- **`agents`** is the party "the agents of every session here and below": a notebook linked in Family gives Weekly
  shop's agent Write because the session is in Family.
- **`page` is under no tick,** like `list`: everyone let in may read. So it is never in `granted`, which holds the
  granted ticks and what they give (here `write` and `add`).
- **Defaults are written when a thing is linked.** Changing `defaultTicks` changes what new links start with;
  Groceries' link in Family keeps the rows it got in chapter 1, Write for Everyone here only. So Anna gives the agents
  Write on Groceries once, with one click in its Share modal (the Agents row, Write; chapter 7 explains the table).
  Notebooks made from now on start with both.

### `server.ts`: `page`

Add `page` to the members `implement` returns:

```ts
// excerpt: notes/server.ts
// in the members implement returns
        page: ({ after }, ctx) => pageOf(store, people, { notebook: thing, after }, ctx),
```

and this helper below `notesList` (import `type NotesPage` from `./contract.ts`):

```ts
// excerpt: notes/server.ts
/** A page read now, not followed (what an agent's tool pages through), with its authors' names read once. */
async function pageOf(
  store: Reference<typeof NotesStore>,
  people: Reference<typeof People>,
  { notebook, after }: { notebook: string; after: string | undefined },
  ctx: Ctx,
): Promise<NotesPage> {
  const found = await store.notes.of.page({ notebook }, PAGE, ctx, after === undefined ? {} : { after });
  const persons = personsOf(found.items);
  const names = persons.length === 0 ? [] : (await people.persons.ofIds.page({ persons }, persons.length, ctx)).items;
  return { rows: named(found.items, names), ...(found.next === undefined ? {} : { next: found.next }) };
}
```

- **A named query reads two ways:** live in `self.list` (chapter 1), or once with `.page(args, count, ctx, { after })`,
  which answers `{ items, next }`.
- **Names are read once** for the page, not followed: the tool's answer is a snapshot.

### `worker.ts` (new)

The worker facet: one harness part with three tools.

```ts
// notes/worker.ts
import { arr, bool, defineFacet, forbidden, invalid, obj, opt, str } from "@earendil-works/p4/v1";
import { defineTool, type HeldThing, thingHarness } from "@earendil-works/p4/v1/worker";
import { NotesKind, NotesPage, NoteText } from "./contract.ts";

/** A notebook the agent holds. */
type Notebook = HeldThing<typeof NotesKind>;

export default defineFacet((_host, self) => {
  thingHarness(self, NotesKind, (things) => {
    const writable = things.filter((n) => n.granted.has("add"));
    return {
      namespace: { name: "notes", description: "Notebooks: lists of notes everyone here sees." },
      tools: [
        ...(things.length > 0 ? [notesList(things), notesRead(things)] : []),
        ...(writable.length > 0 ? [notesWrite(writable)] : []),
      ],
    };
  });
});

/** notes_list: the notebooks the agent holds, with whether it may write each. */
function notesList(things: readonly Notebook[]) {
  return defineTool({
    name: "notes_list",
    description: "Lists your notebooks: each one's `id` (what the other notes tools take), `name`, and whether you may `write` it.",
    parameters: obj({}),
    structuredOutputSchema: arr(obj({ id: str(), name: str(), write: bool() })),
    replay: "safe",
    execute: async () => {
      const rows = things.map(({ thing, ref, granted }) => ({ id: thing, name: ref.name.value, write: granted.has("add") }));
      return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
    },
  });
}

/** notes_read: a page of a notebook's notes, newest first. */
function notesRead(things: readonly Notebook[]) {
  return defineTool({
    name: "notes_read",
    description: "Reads a page of a notebook's notes, newest first (`notebook` from notes_list). `next` goes into `after` for the next page; without `next` there are no more.",
    parameters: obj({ notebook: str(), after: opt(str()) }),
    structuredOutputSchema: NotesPage,
    replay: "safe",
    execute: async ({ notebook, after }, _api, context) => {
      const page = await find(things, notebook).ref.page(after === undefined ? {} : { after }, context);
      return { output: [{ type: "text", text: JSON.stringify(page) }], structuredOutput: page };
    },
  });
}

/** notes_write: adds a note to a notebook the agent may write. */
function notesWrite(things: readonly Notebook[]) {
  return defineTool({
    name: "notes_write",
    description: "Adds the note `text` to a notebook you may write (`notebook` from notes_list). Answers the new note's `id`.",
    parameters: obj({ notebook: str(), text: NoteText }),
    structuredOutputSchema: obj({ id: str() }),
    execute: async ({ notebook, text }, _api, context) => {
      const add = find(things, notebook).ref.add;                        // Write, as it is now
      if (add === undefined) throw forbidden(`notes: you may not write ${notebook}`);
      const result = { id: await add({ text }, context) };
      return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
    },
  });
}

/** The held notebook `id`; another id is the model's mistake, answered so it can correct itself. */
function find(things: readonly Notebook[], id: string): Notebook {
  const found = things.find(({ thing }) => thing === id);
  if (found === undefined) throw invalid("args", `notes: you have no notebook ${JSON.stringify(id)} (see notes_list)`);
  return found;
}
```

- **When each tool is offered:** `notes_list` and `notes_read` while the agent holds any notebook; `notes_write` while
  one gives it `add`. With nothing held, the part returns no tools; the `notes` namespace is still listed.
- **`notes_write` is offered with only the writable notebooks,** so `find` answers an id the agent may only read as
  "you have no notebook", pointing back at `notes_list`, whose `write` flag says why.
- **`invalid` vs `forbidden`:** an id the agent doesn't hold is a mistake in the arguments (`invalid("args")`); a
  notebook it holds but may no longer write is a refusal (`forbidden`). Both reach the model as the tool's error text.
- **`ref.name.value`:** outside React a watchable's current value is `.value`. The name is on every reference.
- **Every call takes `context` last,** the tool's context, so a cancelled script cancels the call on the server.
- **The author** of the agent's note is `{ kind: "agent", session }`: `thingServer` passes the admitted caller to the
  store exactly as for Anna (chapter 1). The page names it with `useAgentName(session)`: "Weekly shop" for Leo,
  who is present in the session, "an agent" for a reader who isn't.

## What happens when Anna asks for eggs and coffee

1. Weekly shop's worker starts. The server publishes what the session's agent holds: Groceries from Family, granted
   `add` (the Write Anna gave the agents on Groceries). The worker calls the notes part with that list; it answers all
   three tools in the namespace `notes`.
2. Anna's message reaches the model. Its prompt lists the `notes` namespace, not the tools. The model looks into the
   namespace and runs the script shown above.
3. `notes_list` answers `[{ id, name: "Groceries", write: true }]` as a value. `notes_read` calls `page` on the agent's
   reference: Bread, Milk, Apples.
4. `notes_write` for "Eggs": `find` returns the held notebook, `ref.add` is there, `add` reaches the server on the
   agent's reference, and the store writes the note with the agent as author. Leo's open list shows "Eggs · Weekly shop".
5. "Milk" is already there, so the script skips it. The script returns, and the model answers Anna.

**And if Write goes mid-script.** Anna takes Write away from the agents between "Eggs" and "Coffee". Write was their
only tick on Groceries, so the server publishes a new list without Groceries. The worker calls the part again with no
notebooks, and the new tools are gone. If the call for "Coffee" started just before, it reaches the server on a
reference that was revoked and is refused; the script gets an error result for that call. "Eggs" stays.

## Recap

| API | What it does |
|---|---|
| `defaultTicks: { agents }` | the agents of every session here and below start with these ticks ([reference](16-reference.md)) |
| `HeldThing` `{ thing, workspace, depth, kind, implements, ref, granted }` | one thing the agent holds, with its live reference and the published grant |
| `thingHarness(self, Kind, (things, session) => part)` | a kind's harness part, called again on every change |
| part `{ namespace, tools }` | the part's code-mode namespace and its tools |
| `defineTool({ name, description, parameters, structuredOutputSchema, replay, execute })` | one agent tool; `execute(args, api, context)` |
| `structuredOutput` | the tool's answer as a value for scripts; `output` is the model's text |
| `forbidden(text)`, `invalid("args", text)` | a refusal; a mistake in the arguments |
| named query `.page(args, count, ctx, { after })` | one page now, not followed |

Next: [3 · Read and write](03-read-and-write.md), where Leo may read Groceries but not change it.
