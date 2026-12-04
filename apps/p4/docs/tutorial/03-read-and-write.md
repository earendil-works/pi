# 3 · Read and write: Leo may read, not change

## The use case

Leo, who is nine, has found the add box: Groceries now holds "Candy, 10 bags" and "a horse". Anna
wants Leo to keep *reading* the list, so he knows what to bring home from the corner shop, but not to change it. She
also wants to fix and delete notes herself, and to have the list read oldest first, in the order things ran out. This
chapter splits the notebook's one tick in two, Read and Write, puts edit, delete and the order under Write, and makes
the view and the agent's tools draw only what each caller may use.

## What you'll learn

- **Ticks as permissions:** a kind declares several ticks, and each **gives** members (Read gives the notes, Write the
  changes) and other ticks (Write gives Read: an editing tick includes the reading one). The two rules: at least one
  tick lets a party in; its reference has what its ticks give plus every member no tick gives.
- **Default ticks** for several parties, and why Leo still gets Read when Anna withholds his Write.
- **`withTicks`:** narrowing a reference by tick, on the page and in a tool.
- **The Settings part:** a setting is state plus a method behind a tick (`order`, `setOrder`), shown with
  `thingPage`'s `Settings`.

## What Leo sees

*Groceries on Leo's phone after Anna withheld his Write: the notes, no add box, no Edit or Delete.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Family › <b>Groceries</b></span><span class="who">Leo</span></div>
  <div class="body">
    <div class="row"><span class="badge k-notes">N</span> Apples <span class="muted">· Gran, Monday</span></div>
    <div class="row"><span class="badge k-notes">N</span> Milk <span class="muted">· Anna, 10:02</span></div>
    <div class="row"><span class="badge k-notes">N</span> Eggs <span class="muted">· Weekly shop, 18:31</span></div>
    <div class="note">No add box, no Edit or Delete: Leo has Read, not Write. Oldest first: Anna set the order.</div>
  </div>
</div>
```

*What Anna did, in Groceries' Share modal (chapter 7 explains every cell): ✕ on Write in Leo's row. His Read still
comes from Everyone here, the row for every person in Family (greyed ✓).*

```mock
<div class="win">
  <div class="sheet">
    <div class="h">Share · Groceries</div>
    <table class="ticks">
      <tr><th></th><th>Read</th><th>Write</th></tr>
      <tr><td>Everyone here</td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
      <tr><td>Leo</td><td><span class="c inherited"></span></td><td><span class="c withheld"></span></td></tr>
      <tr><td>Agents</td><td><span class="c given"></span></td><td><span class="c given"></span></td></tr>
    </table>
    <div class="note">← Leo: Read from Everyone here, Write withheld for him alone.</div>
  </div>
</div>
```

## Ticks: what each gives

**Problem.** With one tick, "let in" and "may change" are the same thing. In chapter 1's notebook Write gives `add`, and
`list` is under no tick. If Anna withholds Write from Leo, Leo holds no tick on Groceries at all, and the notebook
disappears for him: he can't read the list either.

**Example.** Give the notebook two ticks. **Read** gives what reading needs: `list`, `more`, `page`, and the new
`order`. **Write** gives Read and every change: `add`, `edit`, `remove` and the new `setOrder`. Everyone here gets both
by default. Anna puts ✕ on Write in Leo's row; Leo keeps Read from Everyone here. He is let in (one tick), and his
reference has Read's members only.

**Rule.** These are the two rules every thing follows:
1. **At least one tick on a thing lets a party in.** It sees the thing, opens its views, and holds a reference. With
   no tick, the thing doesn't exist for it.
2. **Its reference has what its ticks give, plus every member no tick gives.** Members another tick gives are absent:
   Leo's reference has no `add`, and a hand-made call to `add` fails on the server.

A tick declares `label`, `gives` (member names, or other ticks) and `for` (`"people"`, `"agents"` or `"all"`, the
default). Read and Write are for everyone and agents alike. Forgetting to put a member under a tick leaves it open to
everyone let in; the API doesn't guard against that, so list every member under a tick on purpose.

*What each tick gives: a party's reference has exactly the members its ticks give (plus `name`).*

```mermaid
flowchart TB
  subgraph SERVER["Server"]
    R["Read<br/><small>tick, people and agents</small>"]:::focus
    W["Write<br/><small>tick, people and agents</small>"]:::focus
    RM["order, list, more, page<br/><small>see the notes</small>"]:::plugin
    WM["add, edit, remove, setOrder<br/><small>change the notes</small>"]:::plugin
    L["Leo's reference<br/><small>Read only: order, list, more, page</small>"]:::things
  end
  R -- "gives" --> RM
  W -- "gives" --> WM
  W -- "gives" --> R
  RM == "Leo holds Read" ==> L
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

- **An editing tick gives the reading one.** Write lists `read` in its `gives`, so whoever may write may read: nobody
  adds notes they can't see, and Read's members are listed once. A ✕ withholds a tick on its own row only, so with
  Write given, a ✕ on Read leaves Read in effect (the Share modal says "given by Write"). Writing without reading, a
  drop box where someone adds notes they can't see, would be a tick of its own (`drop: { label, gives: ["add"] }`),
  never Write with Read withheld.
- **A setting is state plus a method behind a tick.** The order is plain state behind Read: seeing it is part of
  reading. Changing it changes what every reader sees, so `setOrder` sits under Write with the other changes. p4 has no
  separate "settings" concept.

### Default ticks and how ticks add up

**Problem.** A new notebook should work for everyone at once, but a person must still be narrowed one tick at a time.

**Example.** Notebooks start with `everyone: ["read", "write"]` and `agents: ["read", "write"]`. Leo counts as
"Everyone here" in Family, so he gets both. Anna's ✕ on Leo's own Write row withholds Write from Leo by every route;
Read still comes from Everyone here. That is why Read is in the defaults although Write gives it: Read needs a route of
its own, or withholding Write would take it too.

**Rule.** A party's ticks are the union of every route it reaches the thing by (its own row, its groups, Everyone here,
the agents' row for an agent). A ✕ on a person's own row takes that tick away by every route, but not where another
tick they hold gives it (Write gives Read). Default ticks are where the routes start; chapter 7 covers the full rules
of the Who may table.

**Groceries was linked before Read existed.** Default ticks are written when a thing is linked; a new tick in the
declaration writes nothing on links that already exist. Everyone still reads Groceries, because its Write rows give
Read, but Read has no route of its own there. So before narrowing Leo, Anna ticks Read for Everyone here and for the
agents on Groceries (two cells in its Share modal). Had she withheld Leo's Write first, Leo would hold no tick at all
and Groceries would disappear for him.

## The Settings part

**Problem.** The order is something people change rarely and from a different place than the list: a thing's
Settings view, next to its name.

**Example.** Anna opens Groceries' Settings and picks "Oldest first". Leo opens it too: he sees "Order: Oldest first"
as text, no picker, because he has Read but not Write.

**Rule.** `thingPage` takes a `Settings` component: the kind's part in the thing's Settings view. It gets the same
`ThingViewProps` as a view, and narrows the reference by tick like a view does.

*Groceries' Settings as Anna sees it (Write: a picker) and as Leo sees it (Read only: text).*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Pi › Family › Groceries › <b>Settings</b></span><span class="who">Anna</span></div>
  <div class="body">
    <div class="row">Order <span class="input">Oldest first ▾</span></div>
    <div class="row muted">Leo sees: Order · Oldest first</div>
  </div>
</div>
```

## Narrowing by tick: `withTicks`

**Problem.** The view serves a reader and a writer (who reads too), and their ticks can change while it is open.
Checking member by member (`ref.add`, `ref.edit`, `ref.remove`) gets long, and TypeScript can't tell they come and go
together.

**Example.** Anna withholds Write from Leo while he has Groceries open. His add box and every Edit and Delete button
must go at once.

**Rule.** `withTicks(ref, ...ticks)` returns the reference typed with every member those ticks give when the caller is
granted every one of them, else `undefined`.
Narrow Read and Write separately: `read` and `write` each are an object or `undefined`, and the view draws what is
there. Grants are live, so the next render after a change draws the new state. Tools use the same function at the call.

*Leo opens Groceries: `thingServer` admits him with Read and builds only Read's members; a hand-made `add` is refused.*

```mermaid
sequenceDiagram
  participant L as Leo's page
  participant N as Server: thingServer (notes)
  participant T as Server: things store
  L->>N: hold Groceries
  N->>T: Leo's ticks on Groceries?
  T-->>N: Read (Write withheld for Leo)
  rect rgb(255,244,229)
  Note over N: build members for Leo: order, list, more, page only
  end
  N-->>L: reference: order, list, more, page
  L->>N: add({ text: "a horse" }) (hand-made)
  N-->>L: refused: not granted
```

## The code

Every file changes. The kind gets its second tick and the new members, the store a second table and three writes,
the server the order, the view and the Settings part narrow by tick, and the tools check Read and Write separately.
The files are shown whole.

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
    tickRead: "Read",
    tickWrite: "Write",
    newest: "Newest first",
    oldest: "Oldest first",
    order: "Order",
    loading: "Loading…",
    empty: "No notes yet.",
    more: "More notes",
    newNote: "A new note",
    add: "Add",
    edit: "Edit",
    remove: "Delete",
    save: "Save",
    cancel: "Cancel",
    byPi: "Pi",
    noNote: "This note is not here any more.",
    orderChanged: "The notebook's order changed; read it again from the start.",
    written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
  },
});
```

`noNote` and `orderChanged` are refusals the server sends as messages, so Leo or Anna read them in their language
(below).

### `contract.ts`

```ts
// notes/contract.ts
import { arr, defineThing, int, listOf, lit, method, obj, oneOf, opt, type Static, str, union } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** A note's text: 1 to 10,000 characters. */
export const NoteText = str({ min: 1, max: 10_000 });

/** Who wrote a note last, as readers see them: a person with their name now, a session's agent, or the server. */
export const Author = union([
  obj({ kind: lit("person"), person: str(), name: str() }),
  obj({ kind: lit("agent"), session: str() }),
  obj({ kind: lit("server") }),
]);
export type Author = Static<typeof Author>;

/** A note as readers see it: its id, its text, when it was written last (ms, unique in its notebook), by whom. */
export const Note = obj({ id: str(), text: str(), at: int(), author: Author });
export type Note = Static<typeof Note>;

/** The order a notebook shows its notes in: the last written first, or the least recently written first. */
export const NotesOrder = oneOf("newest", "oldest");
export type NotesOrder = Static<typeof NotesOrder>;

/** A page of notes read now, in the order named; `next` goes into `after` for the next page (absent: no more). */
export const NotesPage = obj({ order: NotesOrder, rows: arr(Note), next: opt(str()) });
export type NotesPage = Static<typeof NotesPage>;

/** A notebook: Read sees its notes and order, Write adds, edits and removes notes and sets the order. */
export const NotesKind = defineThing("notes.notes", {
  version: 1,
  // no view ids: the page's thingPage lists them (ERNDL-1404, planned; main still declares `views`)
  state: {
    order: NotesOrder,
    list: listOf(Note),
  },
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
    write: { label: messages.message("tickWrite"), gives: ["read", "add", "edit", "remove", "setOrder"] },   // Write includes Read
  },
  defaultTicks: { everyone: ["read", "write"], agents: ["read", "write"] },
});
```

- **Every member is under a tick now.** Nothing is left open to "everyone let in" by accident.
- **Write gives `read`,** a tick, not Read's members again: one list, so the two can't drift apart. Chord takes the
  closure, so a writer's `granted` holds `read`, `list`, `more`, `page` and `order` too.
- **`version` stays 1** although the contract changed: until p4's first lasting deploy (the team's own p4; the test
  instance p4.mariozechner.at is wiped whenever that is simpler) stored data may be wiped and contracts change in place
  at version 1. From then on this change could not be a next version: `list`, `more` and `page` were members no tick
  gave and are now given by Read, and whether a tick gives a member is fixed over a contract's history. It would start a
  new history, and the tick rows written before it would count for nothing (chapter 15). So decide what each tick gives
  in version 1.
- **`NotesPage` names its order,** because a page is a position in one order (the cursor below).
- **New notebooks start with both ticks** for everyone and the agents. Groceries, linked since chapter 1, keeps its
  rows: Write for Everyone here and the agents. Read is a new tick: no row gives it there, though Write does (next
  section).

### `store.ts`

The store gets a table for each notebook's order, the order as an argument of the notes query, and the writes `edit`,
`remove` and `setOrder`.

```ts
// notes/store.ts
import { Caller, defineTable, eq, type FacetHost, int, invalid, json, local, method, obj, type P4Principal, queries, query, type Static, str, type Tx } from "@earendil-works/p4/v1";
import { NotesOrder, NoteText } from "./contract.ts";
import { messages } from "./messages.ts";

/** A note as stored: the author as their admission said (a person's id, not their name). */
export const StoredNote = obj({ id: str(), text: str(), at: int(), author: Caller });
export type StoredNote = Static<typeof StoredNote>;

/** Every notebook's notes and order, keyed by the notebook's thing id; its named queries and every write. */
export const NotesStore = local("notes.store", {
  version: 1,
  params: {},
  members: {
    notes: queries(StoredNote, { of: obj({ notebook: str(), order: NotesOrder }) }),
    orders: queries(obj({ order: NotesOrder }), { of: obj({ notebook: str() }) }),
    add: method(obj({ notebook: str(), text: NoteText, author: Caller }), str()),
    edit: method(obj({ notebook: str(), id: str(), text: NoteText, author: Caller })),
    remove: method(obj({ notebook: str(), id: str() })),
    setOrder: method(obj({ notebook: str(), order: NotesOrder })),
    /** Removes a notebook's notes and order. Safe to repeat. */
    clear: method(obj({ notebook: str() })),
  },
});

/** One row per note. Index `by_time`: a notebook's notes in the order they were written last. */
const Rows = defineTable("notes.rows", {
  version: 1,
  columns: { notebook: str(), id: str(), text: str(), at: int(), author: json(Caller, { version: 1 }) },
  key: ["notebook", "id"],
  indexes: { by_time: ["notebook", "at"] },
});

/** One row per notebook whose order someone set; no row means "newest". */
const Orders = defineTable("notes.orders", {
  version: 1,
  columns: { notebook: str(), order: json(NotesOrder, { version: 1 }) },
  key: ["notebook"],
});

/** Serves `NotesStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
  host.serve(NotesStore, (_params, self) => {
    const rows = self.table(Rows);
    const orders = self.table(Orders);

    /** Now, or just after the notebook's newest note, so `at` stays unique in a notebook (index by_time, one row). */
    const nextAt = async (tx: Tx, notebook: string) => {
      const last = query(Rows).where((n) => eq(n.notebook, notebook)).orderBy((n) => n.at, "desc");
      const [newest] = (await tx.page(rows, last, 1)).items;
      return Math.max(Date.now(), (newest?.at ?? 0) + 1);
    };

    return {
      notes: self.queries(rows, { map: ({ id, text, at, author }) => ({ id, text, at, author }), reads: ["id", "text", "at", "author"] }, {
        // Index by_time: the notebook fixed, then `at` either way.
        of: ({ notebook, order }: { notebook: string; order: NotesOrder }) =>
          query(Rows).where((n) => eq(n.notebook, notebook)).orderBy((n) => n.at, order === "newest" ? "desc" : "asc"),
      }),
      orders: self.queries(orders, { map: ({ order }) => ({ order }), reads: ["order"] }, {
        of: ({ notebook }: { notebook: string }) => query(Orders).where((o) => eq(o.notebook, notebook)),
      }),
      add: async ({ notebook, text, author }, ctx) => {
        const id = crypto.randomUUID();
        await self.tx(async (tx) => {
          tx.put(rows, { notebook, id, text, at: await nextAt(tx, notebook), author });
          return null;
        }, ctx);
        return id;
      },
      edit: ({ notebook, id, text, author }, ctx) => self.tx(async (tx) => {
        if ((await tx.get(rows, { notebook, id })) === undefined) throw noNote(notebook, id);
        tx.update(rows, { notebook, id }, { text, at: await nextAt(tx, notebook), author });
        return null;
      }, ctx),
      remove: ({ notebook, id }, ctx) => self.tx(async (tx) => {
        if ((await tx.get(rows, { notebook, id })) === undefined) throw noNote(notebook, id);
        tx.delete(rows, { notebook, id });
        return null;
      }, ctx),
      setOrder: ({ notebook, order }, ctx) => self.tx(async (tx) => {
        tx.put(orders, { notebook, order });
        return null;
      }, ctx),
      clear: ({ notebook }, ctx) => self.tx(async (tx) => {
        tx.deleteWhere(rows, (n) => eq(n.notebook, notebook));     // the key's prefix: one statement
        tx.delete(orders, { notebook });
        return null;
      }, ctx),
    };
  });
}

/** The refusal of a note the notebook doesn't have (removed meanwhile, or another notebook's). */
function noNote(notebook: string, id: string) {
  return invalid("args", `notes: ${notebook} has no note ${id}`, { message: messages.message("noNote") });
}
```

- **An edit writes the note again** with a new `at` and its editor as author, so an edited note moves to the front of
  "newest".
- **`edit` and `remove` refuse a missing note** because a person can cause it: Anna deletes "a horse" while Gran is
  editing it. `invalid("args", text, { message })` carries both: the text for logs and agents, the message for
  people. Gran reads "This note is not here any more." as `action.error`.
- **`add` and `setOrder` can't miss,** so they don't check.

### `server.ts`

`implement` adds `order`, `edit`, `remove` and `setOrder`; the list and `page` follow the order.

```ts
// notes/server.ts
import { type Ctx, defineFacet, invalid, type Reference, type Self, type Watchable } from "@earendil-works/p4/v1";
import { People, thingServer } from "@earendil-works/p4/v1/server";
import { type Note, NotesKind, type NotesOrder, type NotesPage } from "./contract.ts";
import { messages } from "./messages.ts";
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
      // Set by the `list` builder. Chord runs it for every caller granted `more`: both are Read's.
      let loaded: NotesList | undefined;
      return {
        order: () => orderOf(self, store, thing),
        list: () => (loaded = notesList(self, store, people, thing)).value,
        more: (ctx) => loaded!.more(ctx),
        page: ({ after }, ctx) => pageOf(store, people, { notebook: thing, after }, ctx),
        add: ({ text }, ctx) => store.add({ notebook: thing, text, author: caller }, ctx),
        edit: ({ id, text }, ctx) => store.edit({ notebook: thing, id, text, author: caller }, ctx),
        remove: ({ id }, ctx) => store.remove({ notebook: thing, id }, ctx),
        setOrder: ({ order }, ctx) => store.setOrder({ notebook: thing, order }, ctx),
      };
    },

    /** Its notes and order go with it. The things layer may run this again; `clear` is safe to repeat. */
    deleted: async (thing, ctx) => {
      await (await ctx.get(NotesStore, {})).clear({ notebook: thing }, ctx);
    },
  });
});

/** The pages one caller loaded, and how to load the next. */
type NotesList = { value: Watchable<{ rows: Note[]; moreAfter: boolean }>; more: (ctx: Ctx) => Promise<null> };

/** The notebook's order: its stored row, "newest" while none was set. */
function orderOf(self: Self, store: Reference<typeof NotesStore>, notebook: string): Watchable<NotesOrder> {
  const set = self.liveQuery(store.orders.of, { notebook }, { first: 1 });
  return self.derive([set], ([{ rows }]) => rows[0]?.order ?? "newest");
}

/**
 * The caller's loaded pages, with their authors' names. A `listOf` member: the list and every read declared here are
 * followed only while the caller follows `list` (its hold names it, or a watch). A new order starts the list again at
 * its first page.
 */
function notesList(self: Self, store: Reference<typeof NotesStore>, people: Reference<typeof People>, notebook: string): NotesList {
  const args = self.derive([orderOf(self, store, notebook)], ([order]) => ({ notebook, order }));
  const list = self.list("notes", [[store.notes.of, args]], { first: PAGE });
  const ids = self.derive([list.value], ([{ rows }]) => ({ persons: personsOf(rows).slice(0, AUTHORS) }));
  const persons = self.liveQuery(people.persons.ofIds, ids, { first: AUTHORS });
  const value = self.derive([list.value, persons], ([{ rows, moreAfter }, found]) => ({ rows: named(rows, found.rows), moreAfter }));
  return { value, more: (ctx) => list.more(ctx) };
}

/**
 * A page read now, not followed, in the order stored now. `next` names its order (`newest:<cursor>`); an `after` of
 * another order is refused: the order changed, read again from the start.
 */
async function pageOf(
  store: Reference<typeof NotesStore>,
  people: Reference<typeof People>,
  { notebook, after }: { notebook: string; after: string | undefined },
  ctx: Ctx,
): Promise<NotesPage> {
  const order = (await store.orders.of.page({ notebook }, 1, ctx)).items[0]?.order ?? "newest";
  const prefix = `${order}:`;
  if (after !== undefined && !after.startsWith(prefix)) {
    throw invalid("args", "notes: the notebook's order changed; read again from the start (without after)", {
      message: messages.message("orderChanged"),
    });
  }
  const found = await store.notes.of.page({ notebook, order }, PAGE, ctx, after === undefined ? {} : { after: after.slice(prefix.length) });
  const persons = personsOf(found.items);
  const names = persons.length === 0 ? [] : (await people.persons.ofIds.page({ persons }, persons.length, ctx)).items;
  return { order, rows: named(found.items, names), ...(found.next === undefined ? {} : { next: `${prefix}${found.next}` }) };
}

/** The persons among `notes`' authors, each once, sorted (the same authors are the same query arguments). */
function personsOf(notes: readonly StoredNote[]): string[] {
  return [...new Set(notes.flatMap(({ author }) => (author.kind === "person" ? [author.person] : [])))].sort();
}

/** `notes` with their authors named; a person without a name read shows their id. */
function named(notes: readonly StoredNote[], persons: readonly { person: string; name: string }[]): Note[] {
  const names = new Map(persons.map(({ person, name }) => [person, name]));
  return notes.map(({ author, ...note }) =>
    author.kind === "person" ? { ...note, author: { ...author, name: names.get(author.person) ?? author.person } } : { ...note, author },
  );
}
```

- **Members a tick gives are built only for granted callers.** `order: () => ...` and `list: () => ...` are builders:
  Chord (the layer under p4 that runs every object and its live reads) runs one only for a caller granted that member,
  so its reads are declared only then. A caller granted no tick that gives `list` (a drop box's Drop) declares no
  read at all; a reader has no `add` to call.
  `implement` itself never checks a tick.
- **`order` stays live** for a caller with Read even while the list sleeps (the Settings part watches only `order`).
  The list derives its arguments from the order, so `setOrder` restarts every open list at its first page.
- **The cursor names its order:** reading on in the other order after `setOrder` would skip or repeat notes, so `page`
  refuses an `after` from the old order and the agent starts again.

### `web.tsx`

Add the Settings part to `thingPage`:

```tsx
// notes/web.tsx
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, thingPage } from "@earendil-works/p4/v1/web";
import { NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { NotesSettings } from "./notes-settings.tsx";
import { NotesView } from "./notes-view.tsx";

export default defineFacet((_host, self) => {
  thingPage(self, NotesKind, {
    title: messages.message("kindTitle"),
    Icon: DescriptionIcon,
    views: [{ view: "notes.notes", title: messages.message("view"), area: "main", View: NotesView, follow: ["list"] }],
    Settings: NotesSettings,
  });
  self.contribute(Translations, messages.translations);
});
```

### `notes-view.tsx`

```tsx
// notes/notes-view.tsx
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingViewProps, useAction, useAgentName, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { memo, useMemo, useState } from "react";
import type { Author, Note, NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The notebook: its notes for a reader, with an add box and each note's Edit and Delete for a writer. */
export function NotesView({ ref }: ThingViewProps<typeof NotesKind>) {
  const read = withTicks(ref, "read");                         // typed | undefined; every drawn caller has Read
  const write = withTicks(ref, "write");                        // undefined without Write
  const list = useWatch(read?.list);                             // followed since the hold (`follow: ["list"]`)
  const action = useAction();
  const { run } = action;                                        // one function while the language stays
  const { t } = useMessages(messages);
  // One function each while the writer stays: an unchanged row keeps its props, and `memo` skips it.
  const onEdit = useMemo(() => write && ((id: string, text: string) => run((ctx) => write.edit({ id, text }, ctx))), [write, run]);
  const onRemove = useMemo(() => write && ((id: string) => run((ctx) => write.remove({ id }, ctx))), [write, run]);
  return (
    <section>
      {write && <AddNote onAdd={(text) => action.run((ctx) => write.add({ text }, ctx))} />}
      {list === undefined ? (
        <p>{t("loading")}</p>
      ) : list.rows.length === 0 ? (
        <p>{t("empty")}</p>
      ) : (
        <ul>
          {list.rows.map((note) => (
            <NoteRow key={note.id} note={note} onEdit={onEdit} onRemove={onRemove} />
          ))}
        </ul>
      )}
      {read && list?.moreAfter && <button onClick={() => action.run((ctx) => read.more(ctx))}>{t("more")}</button>}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}

/** One note: its text and author, with Edit and Delete for a writer. */
const NoteRow = memo(function NoteRow({ note, onEdit, onRemove }: {
  note: Note; onEdit?: (id: string, text: string) => void; onRemove?: (id: string) => void;
}) {
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const { t } = useMessages(messages);
  if (editing !== undefined && onEdit !== undefined) {
    return (
      <li>
        <textarea value={editing} onChange={(e) => setEditing(e.target.value)} />
        <button onClick={() => { onEdit(note.id, editing); setEditing(undefined); }}>{t("save")}</button>
        <button onClick={() => setEditing(undefined)}>{t("cancel")}</button>
      </li>
    );
  }
  return (
    <li>
      <p>{note.text}</p>
      <Written author={note.author} at={note.at} />
      {onEdit && <button onClick={() => setEditing(note.text)}>{t("edit")}</button>}
      {onRemove && <button onClick={() => onRemove(note.id)}>{t("remove")}</button>}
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

- **Two callers, one view:** Write (Anna, who reads through it) gets the list, the add box, Edit and Delete; Read only
  (Leo) gets the list; no tick means no view at all (`thingPage` draws "denied"). Every caller the view is drawn for
  holds Read, so the list needs no other branch.
- **`useWatch(read?.list)`:** `withTicks` is typed `| undefined` (and answers `undefined` while the hold fails), and
  `useWatch(undefined)` is `undefined`, so the view needs no branch for it: nothing is watched and the server opens no
  list read.
- **`withTicks(ref, "read")?.order`** in the Settings part: the same narrowing, for the one member it shows.
- **A note added draws one row:** the server keeps every other note's object, `useAction().run` stays one function, and
  the handlers take the note's id, so each other row gets the props it had and `memo` skips it.

### `notes-settings.tsx`

The Settings part: the order, which a caller with Write changes.

```tsx
// notes/notes-settings.tsx
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingViewProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { useId } from "react";
import type { NotesKind, NotesOrder } from "./contract.ts";
import { messages } from "./messages.ts";

/** The Settings part: the order, which a caller with Write changes. */
export function NotesSettings({ ref }: ThingViewProps<typeof NotesKind>) {
	// `undefined` without Read; `set` without Write.
	const order = useWatch(withTicks(ref, "read")?.order);
	const set = withTicks(ref, "write");
	const action = useAction();
	const { t } = useMessages(messages);
	const id = useId();
	if (order === undefined) return null;
	return (
		<div>
			{set === undefined ? (
				<span>
					{t("order")} {t(order)}
				</span>
			) : (
				<>
					<label htmlFor={id}>{t("order")}</label>{" "}
					<select
						id={id}
						value={order}
						onChange={(event) => {
							const next: NotesOrder = event.target.value === "oldest" ? "oldest" : "newest";
							action.run((ctx) => set.setOrder({ order: next }, ctx));
						}}
					>
						<option value="newest">{t("newest")}</option>
						<option value="oldest">{t("oldest")}</option>
					</select>
				</>
			)}
			{action.error && <span role="alert">{action.error}</span>}
		</div>
	);
}
```

### `worker.ts`

The agent's tools follow the same split: `notes_read` needs Read, `notes_write` needs Write and now carries a tagged
change (add, edit, remove, order). Replace the file:

```ts
// notes/worker.ts
import { arr, bool, defineFacet, forbidden, invalid, lit, obj, opt, str, union, withTicks } from "@earendil-works/p4/v1";
import { defineTool, type HeldThing, thingHarness } from "@earendil-works/p4/v1/worker";
import { NotesKind, NotesOrder, NotesPage, NoteText } from "./contract.ts";

/** A notebook the agent holds. */
type Notebook = HeldThing<typeof NotesKind>;

export default defineFacet((_host, self) => {
  thingHarness(self, NotesKind, (things) => {
    const readable = things.filter((n) => n.granted.has("read"));
    const writable = things.filter((n) => n.granted.has("write"));
    return {
      namespace: { name: "notes", description: "Notebooks: lists of notes everyone here sees." },
      tools: [
        ...(things.length > 0 ? [notesList(things)] : []),
        ...(readable.length > 0 ? [notesRead(readable)] : []),
        ...(writable.length > 0 ? [notesWrite(writable)] : []),
      ],
    };
  });
});

/** notes_list: the notebooks the agent holds, with what it may do in each. */
function notesList(things: readonly Notebook[]) {
  return defineTool({
    name: "notes_list",
    description: "Lists your notebooks: each one's `id` (what the other notes tools take), `name`, and whether you may `read` and `write` it.",
    parameters: obj({}),
    structuredOutputSchema: arr(obj({ id: str(), name: str(), read: bool(), write: bool() })),
    replay: "safe",
    execute: async () => {
      const rows = things.map(({ thing, ref, granted }) => ({ id: thing, name: ref.name.value, read: granted.has("read"), write: granted.has("write") }));
      return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
    },
  });
}

/** notes_read: a page of a notebook's notes, in its order. */
function notesRead(things: readonly Notebook[]) {
  return defineTool({
    name: "notes_read",
    description: "Reads a page of a notebook's notes in its order (`notebook` from notes_list). `next` goes into `after` for the next page; without `next` there are no more.",
    parameters: obj({ notebook: str(), after: opt(str()) }),
    structuredOutputSchema: NotesPage,
    replay: "safe",
    execute: async ({ notebook, after }, _api, context) => {
      const read = withTicks(find(things, notebook, "read").ref, "read");                 // Read, as it is now
      if (read === undefined) throw forbidden(`notes: you may not read ${notebook}`);
      const page = await read.page(after === undefined ? {} : { after }, context);
      return { output: [{ type: "text", text: JSON.stringify(page) }], structuredOutput: page };
    },
  });
}

/** What notes_write does: add, edit or remove a note, or set the order. */
const Change = union([
  obj({ kind: lit("add"), text: NoteText }),
  obj({ kind: lit("edit"), id: str(), text: NoteText }),
  obj({ kind: lit("remove"), id: str() }),
  obj({ kind: lit("order"), order: NotesOrder }),
]);

/** notes_write: one change to a notebook the agent may write. */
function notesWrite(things: readonly Notebook[]) {
  return defineTool({
    name: "notes_write",
    description:
      "Changes a notebook you may write (`notebook` from notes_list): `change` is `{ kind: \"add\", text }`, " +
      "`{ kind: \"edit\", id, text }` (an id from notes_read), `{ kind: \"remove\", id }` or `{ kind: \"order\", order }` " +
      "(`newest` or `oldest`). Answers `{ id }` for an added note, else `{}`.",
    parameters: obj({ notebook: str(), change: Change }),
    structuredOutputSchema: obj({ id: opt(str()) }),
    execute: async ({ notebook, change }, _api, context) => {
      const write = withTicks(find(things, notebook, "write").ref, "write");   // Write, as it is now
      if (write === undefined) throw forbidden(`notes: you may not write ${notebook}`);
      const result: { id?: string } =
        change.kind === "add" ? { id: await write.add({ text: change.text }, context) }
        : change.kind === "edit" ? (await write.edit({ id: change.id, text: change.text }, context), {})
        : change.kind === "remove" ? (await write.remove({ id: change.id }, context), {})
        : (await write.setOrder({ order: change.order }, context), {});
      return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
    },
  });
}

/** The notebook `id` among those the tool was offered for; another id is the model's mistake, answered so it can correct itself. */
function find(things: readonly Notebook[], id: string, may: "read" | "write"): Notebook {
  const found = things.find(({ thing }) => thing === id);
  if (found === undefined) throw invalid("args", `notes: you have no notebook ${JSON.stringify(id)} you may ${may} (see notes_list)`);
  return found;
}
```

- **`granted.has("read")` and `granted.has("write")`** ask for the ticks: `granted` holds the ticks granted and the
  members they give, so `granted.has("add")` would answer the same as `granted.has("write")`.
- **One write tool with a tagged change** keeps the namespace at one tool per verb; each branch is a method Write
  gives, so one `withTicks(ref, "write")` covers them all.
- **An agent with Write gets `notes_read` too:** Write includes Read, so `writable` is always within `readable`, and a
  ✕ on the agent's Read alone takes no tool away.

## What happens when Anna withholds Leo's Write

1. Anna opens Groceries' Share modal, where she has given Everyone here and the agents Read, and clicks Leo's Write cell
   to ✕. The server works out Leo's ticks on Groceries again: Read (from Everyone here), Write withheld for him.
2. Leo's page holds a reference to Groceries. It loses `add`, `edit`, `remove` and `setOrder` without a reload.
3. `NotesView` renders again: `withTicks(ref, "write")` is now `undefined`, so the add box and every
   Edit and Delete button go. `read` is still there; the list stays.
4. In Settings, `withTicks(ref, "write")` is `undefined`: Leo sees "Order · Oldest first" as text.
5. If Leo had an old tab that still drew an Edit button, its call would be refused: his object on the server has no
   `edit`, and the refusal shows as `action.error`.

**And if Anna had withheld Read instead.** With Write still given, Leo would keep Read: Write gives it, and a ✕
withholds a tick on its own row only. His Read cell would show her ✕, still in effect, with "given by Write"; a greyed
✓ means no row of his own, which is what clearing the ✕ gives back.

**And if Anna had withheld both.** Leo would hold no tick on Groceries. By rule 1 it would no longer exist for him: it
leaves Family's list on his phone, and his open view shows "denied".

## Recap

| API | What it does |
|---|---|
| tick `{ label, for?, gives }` | one permission; `gives` names the members and ticks it grants ([reference](16-reference.md)) |
| `write: { gives: ["read", ...] }` | an editing tick includes the reading one; writing without reading is a tick of its own (`drop`) |
| the two rules | at least one tick lets a party in; its reference has what its ticks give plus every member no tick gives |
| `defaultTicks: { everyone, agents }` with several ticks | where every route starts; a ✕ on a person's row takes a tick from them alone |
| `withTicks(ref, ...ticks)` | the reference with the members those ticks give if all are granted, else `undefined`; on the page and in tools |
| `thingPage(..., { Settings })` | the kind's part in a thing's Settings view |
| state + method behind a tick (`order`, `setOrder`) | what a "setting" is in p4 |
| `invalid("args", text, { message })` | a refusal with a text for logs and agents and a message for people |
| `HeldThing.granted.has(tick)` | which tools to offer: `granted` holds the ticks granted and the members they give |

Next: [4 · Making things](04-making-things.md), where Anna and the agent make new notebooks.
