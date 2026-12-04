# 1 · Hello, thing: a shared grocery list

## The use case

Anna wants the family's grocery list in Pi (her p4 installation, whose top workspace is also called Pi): one list that
everyone in the workspace Family sees, where anyone adds "Milk" and the others see it appear without reloading. In p4
that list is a **notebook** named Groceries. This chapter builds the first version of the notes plugin: a notebook is
one list of short notes with an add box. Leo and Gran, who are in Family too, see the same list and add to it the same
way.

In one breath, what the chapter builds: Anna types "Milk" and presses Add; her page calls `add({ text: "Milk" })` on her
reference to Groceries; the server writes one row; Leo's open list shows "Milk · Anna" without a reload.

**Before you start.** This tutorial teaches p4's target API (`apps/p4/docs/target-api.md` and its decisions), the API
the rework builds; it isn't released yet, so the code is for reading, not for running against a published package. Every
code block says what it is on its first line: `// notes/contract.ts` (a path, perhaps followed by what the file is for)
is that whole file as of the chapter; `// excerpt: notes/server.ts` is part of one. An excerpt that belongs to no single
file names its place instead: `page code`, `worker code`, a code-mode script, or an API entry point it quotes. File
listings (the plugin's folder) carry no marker.

## What you'll learn

- **Thing, kind, reference:** what Groceries is (a thing), what a notebook is (a kind, `defineThing`), and how code
  uses it (a reference, as the caller). One tick, Write, given to everyone by default.
- **The plugin's store:** a `local` object that owns the notes table (`defineTable`), declares named queries
  (`queries`) and writes in transactions (`self.tx`).
- **The three hosts:** server (`thingServer`, one object per caller), page (`thingPage`, the view as the person) and,
  from chapter 2, the worker that runs a session's agent (a session is a place where people work with an agent).
- **Messages:** texts a person reads (`defineMessages`, `messages.message`, `useMessages`), in their language; an agent
  author's name (`useAgentName`).

## How to read the diagrams

Every diagram in this tutorial uses the same picture language. Boxes inside a grey frame run on that host: the page
(one person's browser tab) and the worker (one session's agent) are the callers, the server the host they call. The
hosts are declared in that order; most diagrams draw the callers on top, though the layout may put one beside the server.

*The legend: hosts as frames, five kinds of boxes, three kinds of arrows. Orange is what the chapter introduces.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    V["NotesView<br/><small>plugin code (white)</small>"]:::plugin
  end
  subgraph WORKER["Worker · the session's agent"]
    L["notes tools<br/><small>optional or later (dashed)</small>"]:::later
  end
  subgraph SERVER["Server"]
    F["thingServer<br/><small>new in this chapter (orange)</small>"]:::focus
    T["things store<br/><small>p4's things layer (blue)</small>"]:::things
    S[("NotesStore<br/><small>storage (grey cylinder)</small>")]:::store
  end
  V -- "a call: add({ text })" --> F
  F == "the step that matters" ==> S
  F -- "asks" --> T
  F -. "a reply or live update" .-> V
  L -. "a call in a later chapter" .-> F
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

- **Boxes:** orange is new in this chapter (at most two); white is plugin code you write; blue is p4's things layer;
  a grey cylinder is storage or an outside system; dashed is optional or comes in a later chapter. Each box shows the
  real name, then in small type what it holds or does.
- **Arrows** carry the real call or data. A solid arrow is a call, a dotted one a reply or a live update, a thick one
  the step that matters.
- **Sequence diagrams** show order: one column per participant, named with its host ("Anna's page", "Server: things
  store"), time running down. The orange band marks the step that matters.
- **Captions** sit right above each diagram in italics: what it shows, then the point.

## What Anna sees

*Groceries as Anna sees it in Family: the notes, newest first, and the add box.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › <b>Groceries</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="row"><span class="input">A new note</span> <span class="btn primary">Add</span></div>
    <div class="row"><span class="badge k-notes">N</span> Bread <span class="muted">· Leo, 10:05</span></div>
    <div class="row"><span class="badge k-notes">N</span> Milk <span class="muted">· Anna, 10:02</span></div>
    <div class="row"><span class="badge k-notes">N</span> Apples <span class="muted">· Gran, yesterday</span></div>
    <div class="note">Leo and Gran see the same list. When Leo adds "Bread", it appears here at once.</div>
  </div>
</div>
```

Groceries is linked in **Family**, a workspace: a place that holds things and people. Anna, Leo and Gran are in Family.
Chapter 5 is about workspaces; here it is enough that Family is where Groceries is, and that the three of them are
there. Notebooks of this chapter may be made only by server code (chapter 4 lets people make them), so Groceries was
made once by trusted server code when Anna set Family up, with no maker of its own; Anna holds everything on it as the
owner of this Pi.

## The model: thing, kind, reference

**Problem.** Groceries is used by several people at once, from several places: Anna's phone, Leo's laptop, and from
chapter 2 an agent. Each of them must get exactly what they may do, and the notes must live in one place.

**Example.** Anna opens Groceries. Her page doesn't get the notes table; it gets an object for Groceries *as Anna*:
it has the notes (`list`), a way to load more (`more`) and, because Anna may write, `add`. Leo gets his own object for
the same notebook. When Anna calls `add`, the server knows the call is Anna's, writes the note with her as its author,
and Leo's object shows the new note.

**Rule.**
- A **thing** is anything people and agents use: Groceries, a login, a machine, a session's agent.
- A **kind** says once what a thing is: its **state** (values a reference shows, live), its **methods** (calls) and its
  **ticks**. State and methods together are the kind's **members**. You declare it with `defineThing`. Notebooks are the
  kind `notes.notes`.
- A **tick** is one thing a kind can give a party in a workspace; a **party** is whoever ticks are given to: a person, a
  group, everyone in the workspace, or the agents. This chapter's notebook has one, **Write**, which gives `add`. A
  party with at least one tick on a thing is let in; members no tick gives (here `list` and `more`) are there for
  everyone let in. Chapter 3 adds a second tick and says more.
- A **default tick** is what a new link starts with: notebooks give Write to everyone in the workspace
  (`defaultTicks: { everyone: ["write"] }`). That is why Anna, Leo and Gran all may add.
- A **reference** is the typed object through which code uses a thing, as the caller. Members the caller's ticks
  don't give are absent from it.

*One notebook, one store, an object per caller: Anna and Leo each hold their own reference, and both read the same
rows.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    VA["NotesView<br/><small>Anna's reference to Groceries</small>"]:::plugin
  end
  subgraph SERVER["Server"]
    OA["notebook object for Anna<br/><small>list, more, add</small>"]:::focus
    OL["notebook object for Leo<br/><small>list, more, add</small>"]:::focus
    S[("NotesStore<br/><small>notes.rows table</small>")]:::store
  end
  VA -- "add({ text: 'Milk' })" --> OA
  OA == "add({ notebook, text, author: Anna })" ==> S
  OL -- "reads the list" --> S
  S -. "live update: Milk" .-> OL
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

## Three hosts

**Problem.** Plugin code runs in three places, and each place acts as someone different. If each place checked rights
on its own, one would forget.

**Example.** Anna's notes view runs in her browser tab and acts as Anna. The agent of a session (chapter 2) runs in
that session's worker and acts as the agent. The notes store runs on the server and is trusted. All three use the same
reference shape for Groceries; only the server decides what each caller's reference has.

**Rule.** A plugin has up to three facet files, one per host, each with one default export
`defineFacet((host, self) => { ... })`. p4 finds them by file name:

| Host | Facet file | Acts as | In this chapter |
|---|---|---|---|
| server | `server.ts` | trusted server code | the store, and `thingServer` building Groceries' object per caller |
| page | `web.tsx` | the signed-in person | `thingPage`: the title, icon and view of notebooks |
| worker (one per session) | `worker.ts` | that session's agent | chapter 2 |

Every change goes through a reference: there is no side door from the page or a tool straight into the store, so the
same checks apply to every caller.

*Where each file runs: `contract.ts` and `messages.ts` are shared data; only the server touches the store.*

```mermaid
flowchart TB
  subgraph PAGE["Page · Anna"]
    W["web.tsx, notes-view.tsx<br/><small>thingPage: the view</small>"]:::plugin
  end
  subgraph WORKER["Worker · the session's agent"]
    K["worker.ts<br/><small>chapter 2</small>"]:::later
  end
  subgraph SERVER["Server"]
    SV["server.ts<br/><small>thingServer: object per caller</small>"]:::focus
    ST[("store.ts: NotesStore<br/><small>tables, queries, writes</small>")]:::store
  end
  W -- "Anna's reference" --> SV
  K -. "the agent's reference" .-> SV
  SV == "reads and writes" ==> ST
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

A plugin imports p4 only through four entry points: `@earendil-works/p4/v1` (shared: schema builders, `defineThing`,
`defineFacet`, `local`, `defineTable`), `/v1/server` (`thingServer`, `People`), `/v1/web` (`thingPage`, hooks, icons)
and `/v1/worker` (chapter 2). It never imports another plugin's files directly.

## Messages

**Problem.** Texts appear in the reader's language, but some are written far from the page: a tick's label is
declared in the kind, which the server reads too.

**Example.** Write's label shows in the Share modal (the dialog that says who may do what with a thing, chapter 7) as
"Write" for Anna and "Schreiben" for Gran, who reads German. The kind can't hold an English string.

**Rule.** A text a person reads is a **message**: data with a namespace and a key, made with `messages.message(key)`
and rendered where it is shown with `useMessages(messages).t(key)`. Text only agents read (tool descriptions, chapter 2)
is plain English in the code.

## The code

The plugin's files after this chapter:

```
plugins/notes/
  package.json      the package
  messages.ts       every text a person sees
  contract.ts       the kind: types, members, the Write tick (shared by every host)
  store.ts          the plugin's store object (server only)
  server.ts         the server facet: thingServer
  web.tsx           the page facet: thingPage
  notes-view.tsx    the components the view uses
```

### `package.json`

The package only names the plugin; p4 finds the facets by file name. Other plugins never import its files: p4 promises
every built-in kind through `@earendil-works/p4/v1`, so another plugin imports `NotesKind` from there (a third party's
kind comes as a pinned dependency instead: the target API, section 2).

```jsonc
// notes/package.json
{
  "name": "@earendil-works/p4-notes",
  "private": true,
  "type": "module"
}
```

### `messages.ts`

```ts
// notes/messages.ts
import { defineMessages, formatTime } from "@earendil-works/p4/v1";

/** How `written` shows a time: one options object, so each language keeps one formatter for it. */
const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };

/** The notes plugin's texts, by key. */
export const messages = defineMessages("notes", {
  en: {
    kindTitle: "Notebook",
    view: "Notes",
    tickWrite: "Write",
    loading: "Loading…",
    empty: "No notes yet.",
    more: "More notes",
    newNote: "A new note",
    add: "Add",
    byPi: "Pi",
    written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
  },
});
```

A message may be a function of its arguments: `written` shows who wrote a note and when, the time through `formatTime`
in the reader's language. The first catalog (`en`) is the fallback. Another plugin may add a language by contributing a catalog for the namespace
`notes`; keys it leaves out fall back to English.

### `contract.ts`

The kind, as data. Every facet of the plugin imports this file (other plugins get `NotesKind` through `/v1`); it holds
no server, page or worker code.

```ts
// notes/contract.ts
import { defineThing, int, listOf, lit, method, obj, type Static, str, union } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** A note's text: 1 to 10,000 characters. */
export const NoteText = str({ min: 1, max: 10_000 });

/** Who wrote a note, as readers see them: a person with their name now, a session's agent, or the server. */
export const Author = union([
  obj({ kind: lit("person"), person: str(), name: str() }),
  obj({ kind: lit("agent"), session: str() }),
  obj({ kind: lit("server") }),
]);
export type Author = Static<typeof Author>;

/** A note as readers see it: its id in its notebook, its text, when it was written (ms, unique in its notebook), by whom. */
export const Note = obj({ id: str(), text: str(), at: int(), author: Author });
export type Note = Static<typeof Note>;

/** A notebook: a list of notes, newest first. Write adds notes. */
export const NotesKind = defineThing("notes.notes", {
  version: 1,
  // no view ids here: thingPage's registration is the kind's one list (ERNDL-1404, planned; main still wants `views`)
  state: {
    list: listOf(Note),          // the pages this caller loaded: { rows, moreAfter }, live while followed
  },
  methods: {
    more: method(),              // load the next page into `list`
    add: method(obj({ text: NoteText }), str()),
  },
  ticks: {
    write: { label: messages.message("tickWrite"), gives: ["add"] },
  },
  defaultTicks: { everyone: ["write"] },
});
```

- **`listOf(Note)`** declares a list member: its value is `{ rows, moreAfter }`, the pages this caller loaded. The
  server follows it only while someone follows it (a hold naming it, a watch), so a notebook held but not shown costs
  no reads.
- **Write gives `add` only.** `list` and `more` are under no tick, so everyone let in has them. With one tick, "let in"
  and "may write" are the same thing; chapter 3 separates them.
- **No `for` on the tick** means `"all"`: people and agents. `defaultTicks` names only `everyone` (the people in the
  workspace) for now; chapter 2 gives the agents Write too.
- **`name`** is on every reference without being declared; the things layer keeps it (Groceries' name).
- **One Chord contract.** `defineThing` hands the members and the tick (its label and what it gives) to Chord, the
  layer under p4 that runs every object: `NotesKind.contract` is that contract, with one `version` for members and
  ticks together. `defaultTicks` and the rest are the things layer's own data beside it.

### `store.ts`

**Problem.** The object for Groceries exists once per caller, but the notes must live in one place and be written in
transactions. **Example.** Anna adds a note while Leo's page shows the list; both objects must read the same table, and
Leo's list must update. **Rule.** The plugin keeps its data in its own **store object**: a `local` with empty params,
one per server. It owns the tables, declares **named queries** that the per-caller objects read live, and does every
write in its own transaction. It checks no caller: only the plugin's server code holds it.

```ts
// notes/store.ts
import { Caller, defineTable, eq, type FacetHost, int, json, local, method, obj, type P4Principal, queries, query, type Static, str, type Tx } from "@earendil-works/p4/v1";
import { NoteText } from "./contract.ts";

/** A note as stored: the author as their admission said (a person's id, not their name). */
export const StoredNote = obj({ id: str(), text: str(), at: int(), author: Caller });
export type StoredNote = Static<typeof StoredNote>;

/** Every notebook's notes, keyed by the notebook's thing id; its named query and its writes. */
export const NotesStore = local("notes.store", {
  version: 1,
  params: {},
  members: {
    notes: queries(StoredNote, { of: obj({ notebook: str() }) }),
    add: method(obj({ notebook: str(), text: NoteText, author: Caller }), str()),
    /** Removes a notebook's notes. Safe to repeat. */
    clear: method(obj({ notebook: str() })),
  },
});

/** One row per note. Index `by_time`: a notebook's notes in the order they were written. */
const Rows = defineTable("notes.rows", {
  version: 1,
  columns: { notebook: str(), id: str(), text: str(), at: int(), author: json(Caller, { version: 1 }) },
  key: ["notebook", "id"],
  indexes: { by_time: ["notebook", "at"] },
});

/** Serves `NotesStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
  host.serve(NotesStore, (_params, self) => {
    const rows = self.table(Rows);

    /** Now, or just after the notebook's newest note, so `at` stays unique in a notebook (index by_time, one row). */
    const nextAt = async (tx: Tx, notebook: string) => {
      const last = query(Rows).where((n) => eq(n.notebook, notebook)).orderBy((n) => n.at, "desc");
      const [newest] = (await tx.page(rows, last, 1)).items;
      return Math.max(Date.now(), (newest?.at ?? 0) + 1);
    };

    return {
      notes: self.queries(rows, { map: ({ id, text, at, author }) => ({ id, text, at, author }), reads: ["id", "text", "at", "author"] }, {
        // Index by_time: the notebook fixed, newest first.
        of: ({ notebook }: { notebook: string }) => query(Rows).where((n) => eq(n.notebook, notebook)).orderBy((n) => n.at, "desc"),
      }),
      add: async ({ notebook, text, author }, ctx) => {
        const id = crypto.randomUUID();
        await self.tx(async (tx) => {
          tx.put(rows, { notebook, id, text, at: await nextAt(tx, notebook), author });
          return null;
        }, ctx);
        return id;
      },
      clear: ({ notebook }, ctx) => self.tx(async (tx) => {
        tx.deleteWhere(rows, (n) => eq(n.notebook, notebook));     // the key's prefix: one statement
        return null;
      }, ctx),
    };
  });
}
```

- **`at` is unique in a notebook** because it is the note's place in the list: the list pages by `at`, and two notes
  with the same `at` would make a page boundary ambiguous. `nextAt` takes now, or one millisecond after the newest
  note, inside the write's own transaction.
- **Authors are stored as `Caller`** (a person's id, an agent's session, or the server), never as names: names change.
  The server facet reads the names when it shows the notes.
- **`clear` is safe to repeat:** deleting nothing is fine. The things layer may run the `deleted` hook that calls it
  more than once (chapter 15 explains why).

### `server.ts`

**Problem.** Who may call which member is decided by ticks, and every plugin would get that slightly wrong if it
checked them itself. **Example.** A caller without Write must not get `add`, and a hand-made call to `add` must fail.
**Rule.** `thingServer` admits the caller (at least one tick on the notebook), works out what their ticks give, and asks
your `implement` for one notebook's members for that caller. It exposes only the granted ones. You write what the
members do; the things layer decides who gets them.

```ts
// notes/server.ts
import { type Ctx, defineFacet, mapShared, type Reference, type Self, type Watchable } from "@earendil-works/p4/v1";
import { People, thingServer } from "@earendil-works/p4/v1/server";
import { type Note, NotesKind } from "./contract.ts";
import { NotesStore, type StoredNote, serveStore } from "./store.ts";

/** How many notes a page holds. */
const PAGE = 50;

/** How many distinct authors of a caller's loaded notes get their names; past that a person shows by id. */
const AUTHORS = 1_000;

export default defineFacet((host) => {
  serveStore(host);

  thingServer(host, NotesKind, {
    implement: ({ thing, caller, self }) => {
      const store = self.get(NotesStore, {});
      const people = self.get(People, {});
      // No tick gives `list` or `more`: plain members, built here for every caller let in.
      const list = notesList(self, store, people, thing);
      return {
        list: list.value,
        more: (ctx) => list.more(ctx),
        add: ({ text }, ctx) => store.add({ notebook: thing, text, author: caller }, ctx),
      };
    },

    /** Its notes go with it. The things layer may run this again; `clear` is safe to repeat. */
    deleted: async (thing, ctx) => {
      await (await ctx.get(NotesStore, {})).clear({ notebook: thing }, ctx);
    },
  });
});

/** The pages one caller loaded, and how to load the next. */
type NotesList = { value: Watchable<{ rows: Note[]; moreAfter: boolean }>; more: (ctx: Ctx) => Promise<null> };

/**
 * The caller's loaded pages, with their authors' names. A `listOf` member: the list and every read declared here are
 * followed only while the caller follows `list` (its hold names it, or a watch). A change costs what it changed: a
 * note is named once per note object, all of them again only when the names read change.
 */
function notesList(self: Self, store: Reference<typeof NotesStore>, people: Reference<typeof People>, notebook: string): NotesList {
  const list = self.list("notes", [[store.notes.of, { notebook }]], { first: PAGE });
  const ids = self.derive([list.value], ([{ rows }]) => ({ persons: personsOf(rows).slice(0, AUTHORS) }));
  const persons = self.liveQuery(people.persons.ofIds, ids, { first: AUTHORS });
  let naming = { names: [] as readonly PersonName[], map: namedBy([]) };
  const value = self.derive([list.value, persons], ([{ rows, moreAfter }, found]) => {
    if (naming.names !== found.rows) naming = { names: found.rows, map: namedBy(found.rows) };
    return { rows: naming.map(rows), moreAfter };
  });
  return { value, more: (ctx) => list.more(ctx) };
}

/** The persons among `notes`' authors, each once, sorted (the same authors are the same query arguments). */
function personsOf(notes: readonly StoredNote[]): string[] {
  return [...new Set(notes.flatMap(({ author }) => (author.kind === "person" ? [author.person] : [])))].sort();
}

type PersonName = { readonly person: string; readonly name: string };

/** Names notes' authors by `persons` (a person without a name read shows their id), each note object once. */
function namedBy(persons: readonly PersonName[]): (notes: readonly StoredNote[]) => Note[] {
  const names = new Map(persons.map(({ person, name }) => [person, name]));
  return mapShared(({ author, ...note }: StoredNote) =>
    author.kind === "person" ? { ...note, author: { ...author, name: names.get(author.person) ?? author.person } } : { ...note, author },
  );
}
```

- **`implement` runs once per caller,** with `thing` (Groceries' id), `caller` (the admitted caller as data, a
  `Caller`) and `self` (to declare reads). `add` passes `caller` to the store as the author, so the page can't claim to
  be someone else.
- **`self.get` only in the factory:** `store` and `people` are declared while `implement` runs; the methods use those
  references. The hook `deleted` runs outside any caller and uses `ctx.get`.
- **Reads sleep while unwatched:** `list` is built for every caller let in, but as a `listOf` member it and its names
  read start only when someone watches it, and stop when nobody does.
- **Plain members are values, not functions:** `list` and `more` are given by no tick, so `implement` returns them as
  they are. A member a tick gives may be a builder instead (chapter 3), run only for a caller granted it.
- **`People`** is the things layer's object for persons; its named query `persons.ofIds({ persons })` answers
  `{ person, name }`. The names read is bounded (`AUTHORS`): it is one query with every distinct author as an argument.
- **A derive keeps what did not change** (Chord's `mapShared`): the list keeps an unchanged note's object, and
  `namedBy` maps each note object once, so a note added builds one named note, not one per loaded note. A derive
  that builds new objects for unchanged data costs the whole value on every change, for every reader.
- **Every write is awaited inside the method.** The things layer counts running calls for deletion (chapter 15); work
  started and not awaited isn't counted.

### `web.tsx`

**Problem.** The page must name and draw notebooks (in Family's list of things, in its own view) without knowing
anything about notes. **Rule.** The page facet registers the kind's title, icon and views with `thingPage`, and the
plugin's texts.

```tsx
// notes/web.tsx
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, thingPage } from "@earendil-works/p4/v1/web";
import { NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { NotesView } from "./notes-view.tsx";

export default defineFacet((_host, self) => {
  thingPage(self, NotesKind, {
    title: messages.message("kindTitle"),
    Icon: DescriptionIcon,
    views: [{ view: "notes.notes", title: messages.message("view"), area: "main", View: NotesView, follow: ["list"] }],
  });
  self.contribute(Translations, messages.translations);
});
```

- **`views`:** the kind's views, in order: this registration is its one list of them, and `defineThing` declares no
  view ids ([ERNDL-1404 p4: kinds declare no view ids; the page's registration is the one
  list](https://linear.app/earendil/issue/ERNDL-1404), planned; on main the kind still declares `views:
  ["notes.notes"]` and this list must match it). `area: "main"` draws the view beside the navigation (`"page"` would
  take the whole page). The first view is the default.
- **`thingPage` draws loading and denied itself:** the view always gets a held reference, so it never handles "not
  yet" or "not allowed" for the notebook as a whole.
- **`follow: ["list"]`:** the list is a followed member (`listOf`): it runs, and crosses the link, only while
  something follows it. The view names it, so the page's hold of the notebook follows it from the start and the
  notebook arrives with its notes: one round trip. Without it the view would follow the list only once it renders,
  after the notebook's first answer: a second round trip. Plain members always come; `follow` takes only the kind's
  followed members (checked by the types), or `"all"`.

### `notes-view.tsx`

Plain HTML, so the example shows only the API; a real plugin uses the design system's components.

```tsx
// notes/notes-view.tsx
import { type ThingViewProps, useAction, useAgentName, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { memo, useState } from "react";
import { type Author, type Note, NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The notebook: an add box for a caller with Write, then the notes, newest first. */
export function NotesView({ ref }: ThingViewProps<typeof NotesKind>) {
  const list = useWatch(ref.list);                 // followed since the hold (`follow: ["list"]`): here at once
  const add = ref.add;                             // absent without Write
  const action = useAction();
  const { t } = useMessages(messages);
  return (
    <section>
      {add && <AddNote onAdd={(text) => action.run((ctx) => add({ text }, ctx))} />}
      {list === undefined ? (
        <p>{t("loading")}</p>
      ) : list.rows.length === 0 ? (
        <p>{t("empty")}</p>
      ) : (
        <ul>{list.rows.map((note) => <NoteRow key={note.id} note={note} />)}</ul>
      )}
      {list?.moreAfter && <button onClick={() => action.run((ctx) => ref.more(ctx))}>{t("more")}</button>}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}

/** One note: its text, its author and when it was written; drawn again only when the note changes. */
const NoteRow = memo(function NoteRow({ note }: { note: Note }) {
  return (
    <li>
      <p>{note.text}</p>
      <Written author={note.author} at={note.at} />
    </li>
  );
});

/** Who wrote a note and when: a person by name, Pi's server code as Pi, an agent by its session's name. */
function Written({ author, at }: { author: Author; at: number }) {
  const { t } = useMessages(messages);
  if (author.kind === "agent") return <AgentWritten session={author.session} at={at} />;
  return <small>{t("written", author.kind === "person" ? author.name : t("byPi"), at)}</small>;
}

/** A note an agent wrote: its session's name for a reader present in that session, else "an agent". */
function AgentWritten({ session, at }: { session: string; at: number }) {
  const { t } = useMessages(messages);
  return <small>{t("written", useAgentName(session), at)}</small>;
}

/** The box a writer adds a note with. */
function AddNote({ onAdd }: { onAdd: (text: string) => void }) {
  const [text, setText] = useState("");
  const { t } = useMessages(messages);
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (text.trim() !== "") { onAdd(text); setText(""); } }}>
      <textarea value={text} placeholder={t("newNote")} onChange={(e) => setText(e.target.value)} />
      <button type="submit">{t("add")}</button>
    </form>
  );
}
```

- **`ThingViewProps<K>`** is `{ workspace, thing, ref, route }`; `ref` is the live reference as the person, `route` the
  view's piece of the address, from whatever shows it (chapter 12).
- **State is a watchable:** `useWatch(ref.list)` gives its value (`undefined` until the first read arrives) and
  re-renders on every change.
- **`ref.add` is absent without Write.** The view draws the add box only when it is there. Grants are live: if Write
  went, `ref.add` would be gone on the next render.
- **`useAgentName(session)`** names an agent author by its session's name for a reader present in that session,
  and as "an agent" for anyone else, so a note never leaks the name of a session the reader isn't in (chapter 5
  explains this rule). It holds the session's `Workspace` while the line is shown; every line naming that session
  shares one hold on the wire.
- **`memo` on the row:** the server keeps an unchanged note's object, so a note added draws one row, not every row.
- **Every call goes through `useAction`,** from an event handler, never during render. Every method takes `ctx` last.
  A refusal shows as `action.error`, the message as text.

## What happens when Anna adds "Milk"

1. Anna types "Milk" and presses Add. `AddNote` calls `onAdd`; `NotesView` runs `add({ text: "Milk" }, ctx)` through
   `useAction`.
2. The call reaches the server on Anna's reference. `thingServer` admitted Anna on Groceries with Write (the default
   grant to everyone in Family), so her object has `add`.
3. `implement`'s `add` calls `store.add` with `author: caller`, Anna as a person.
4. The store puts the row with a fresh `at` in one transaction and answers the note's id.
5. Leo's page watches `list`. The commit wakes the live query behind his list; his object reads the new row, names its
   author through `People`, and his view shows "Milk · Anna" without a reload.

*Anna's note reaches Leo's open page: the store's commit wakes every live query that reads the row.*

```mermaid
sequenceDiagram
  participant A as Anna's page
  participant O as Server: Groceries object (Anna)
  participant S as Server: NotesStore
  participant L as Leo's page
  A->>O: add({ text: "Milk" }, ctx)
  O->>S: add({ notebook, text, author: Anna })
  rect rgb(255,244,229)
  Note over S: one transaction: a row with a new at
  end
  S-->>O: note id
  O-->>A: note id
  S-->>L: list changes (live query): Milk · Anna
```

## Recap

| API | What it does |
|---|---|
| `defineThing(name, { version, state, methods, ticks, defaultTicks })` | declares a kind as data ([reference](16-reference.md)) |
| `listOf(Row)`, `method(args?, result?)` | a list member followed while a hold names it or a watch follows it; a method |
| tick `{ label, gives }` | one thing a kind gives a party; Write gives `add` |
| `defaultTicks: { everyone }` | what a new link starts with |
| `local`, `defineTable`, `queries`, `self.tx`, `host.serve` | the plugin's store: tables, named queries, writes in transactions |
| `thingServer(host, Kind, { implement, deleted })` | one thing's members per admitted caller; cleanup when it goes |
| `self.list`, `self.derive`, `self.liveQuery`, `People` | live reads in `implement`; persons' names |
| `thingPage(self, Kind, { title, Icon, views })` | how the page names and shows the kind |
| `ThingViewProps`, `useWatch`, `useAction` | the view's live reference, its state as values, calls from events |
| `defineMessages`, `messages.message`, `useMessages`, `Translations` | texts in the reader's language |
| `useAgentName(session)` | an agent author's name, under the hidden-names rule |

Next: [2 · Agents use it](02-agents-use-it.md), where the agent of a family session reads and adds groceries.
