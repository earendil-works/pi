# 13b · Polls: an agent asks the room

## The use case

Caren's use case, from her sketches. Anna, Leo and Gran share a session, "Weekly shop", below Family. The agent
there wants to know what the family prefers: "Pizza on Friday or Saturday?" Instead of asking in prose and counting
replies, it makes a **poll**: a thing linked in the session, which shows in the transcript as a live card where each
person votes with one click and everyone sees the tally move. Anna, the owner, may close the poll and see who
voted; Kim, a guest, sees it only if Anna lets her. This chapter writes the whole plugin, using what chapters 1 to 11
introduced, plus one new member type and three small additions.

## What you'll learn

- **Events:** a kind member that announces that something happened (`events: { voted }`), lossy and never stored,
  beside the live state (the tally): served from one `local` per poll, read with `useEvents` on the page.
- **A complete plugin** from earlier chapters' pieces: a kind with a people-only tick that gives another tick, a store
  with three tables, `thingServer` with `making` and `deleted`, `thingPage` with a view, a Settings part and a `Make`
  step, a `toolCard` that renders a live thing in the transcript, and a `thingHarness` with `poll_create`.
- **Three small additions:** `useThing(Kind, workspace, thing)` holds a thing by id outside its own view (loading,
  denied or ready); a card's call names its session (`call.session`) and a tool result's `details` name the thing; a
  card's `Result` (with `hasResult`) draws it in the transcript.
- **What changed from Caren's sketch:** the old API's settings, `configure`, `ThingParts`, `PluginTitles` and
  `ToolRenderers` in the target API.

## What the room sees

*The transcript of "Weekly shop": the agent's `poll_create` call renders as the live poll. Leo has Vote; his vote
shows as his own, and the counts move as others vote.*

```mock
<div class="win">
  <div class="bar"><span class="crumbs">Family › <b>Weekly shop</b></span><span class="who">Leo</span></div>
  <div class="body">
    <div class="row"><span class="badge k-person">A</span> Anna: can you ask everyone when we do pizza?</div>
    <div class="row"><span class="badge k-session">π</span> <span class="muted">Asked · Pizza on Friday or Saturday?</span></div>
    <div class="card">
      <div class="h">Poll · Pizza on Friday or Saturday?</div>
      <div class="row"><span class="btn primary">Friday ✓</span> <span class="chip">2 votes</span> <span class="muted">+1</span></div>
      <div class="row"><span class="btn">Saturday</span> <span class="chip">1 vote</span></div>
      <div class="muted">3 votes · open</div>
    </div>
    <div class="note">Leo's vote is "Friday" (✓); clicking Saturday moves it. "+1": someone just voted (an event).</div>
  </div>
</div>
```

## The concept

### State for what is, events for what happened

**Problem.** Caren's sketch says "tally updates live via events". In p4 every state member is already followed live:
a page that watches `tally` re-renders when the counts change, with no event at all. But some things aren't state: the
moment someone votes, which the card shows as a short "+1" beside the choice. Storing such moments would be wasted
work, and a page that missed one loses nothing. **Example:** Gran votes Saturday; Leo's card shows Saturday's count go
from 0 to 1 (state) and a "+1" flash for a second (event). Leo, opening the session a minute later, sees the count but
no flash. **Rule:** state is what is, followed live and complete; an **event** is a member that announces what
happened, delivered to whoever watches at that moment, never stored. A kind declares both in its contract
(`state`, `events`); the reference has them like methods, under the same ticks.

### The poll in the target API

Caren's kind definition carries over nearly line by line. The differences are where the target API removed concepts:

| Caren's sketch (old API) | Here (target API) | Why |
|---|---|---|
| `settings: anonymous, closes`, changed through `configure` | `anonymous` is make input, kept as state; `closed` is state with `close` and `reopen` behind Moderate | no settings: a setting is state plus a method behind a tick (chapter 3) |
| `closes` (a closing time) | left out | it needs a timer; Moderate closes by hand |
| `ThingKinds`, `ThingsHooks` (`create`, `configure`, `delete`) | `thingServer` with `making` and `deleted` | one helper per host (chapter 1) |
| `ThingParts` (title, icon), `Views` | `thingPage` with `title`, `Icon`, `views`, `Settings`, `Make` | chapter 1, chapter 4 |
| `PluginTitles` | `pluginTitle` | |
| `ToolRenderers` (`poll-create`, `poll-show`) | `toolCard(self, "poll_create", ...)` with a `Result` | the card of the creating call renders the live poll, so no `polls_show` tool is needed |
| `ThingHarnessParts` (`polls-create`, `polls-read`, `polls-show`) | `thingHarness` with `poll_create` (direct, so its card can show the live poll), `poll_list` and `poll_read` behind code mode | tool names `<kind noun>_<verb>` (chapter 2) |
| Vote (all), Moderate (people, gives close, reopen, voters), Export (people, a flag) | the same; `voters` is called `ballots` (who, and what unless anonymous), the method Vote gives is `castVote` (one name is never a member and a tick); Moderate also gives the Export tick, which gives no member | a ✕ on Export with Moderate given leaves Export in effect, and the table notes "still given by Moderate" (chapter 7) |

*The poll across the three hosts: the agent makes it, the server keeps it, every person's page holds its own
reference through the tool card. Votes change state (live) and fire an event (once).*

```mermaid
flowchart TB
  subgraph PAGE["Page · Leo"]
    CARD["poll_create's card<br/><small>Result: useThing, vote</small>"]
  end
  subgraph WORKER["Worker · Weekly shop"]
    PART["polls harness part<br/><small>poll_create, poll_read</small>"]
  end
  subgraph SERVER["Server"]
    THINGS["things store<br/><small>poll linked in the session</small>"]
    OBJ["thingServer: PollsKind<br/><small>one object per caller</small>"]
    EV["PollVoted<br/><small>voted events, per poll</small>"]
    ST[("PollsStore<br/><small>polls, counts, votes</small>")]
  end
  PART -- "session.make(PollsKind)" --> THINGS
  THINGS -- "making: store.create" --> ST
  CARD -- "castVote({ choice })" --> OBJ
  OBJ == "store.vote" ==> ST
  OBJ -- "announce" --> EV
  ST -. "tally (live)" .-> CARD
  EV -. "voted (once)" .-> CARD
  class EV focus;
  class CARD,PART,OBJ plugin;
  class THINGS things;
  class ST store;
classDef focus fill:#fff4e5,stroke:#d9822b,stroke-width:2px,color:#1d2126;
classDef plugin fill:#ffffff,stroke:#5b6472,color:#1d2126;
classDef things fill:#e8f0fd,stroke:#2f6fdb,color:#1d2126;
classDef store fill:#f1f3f6,stroke:#9aa3ad,color:#1d2126;
classDef later fill:#ffffff,stroke:#9aa3ad,stroke-dasharray:4 3,color:#69707a;
```

Who gets what, from the rules you know:
- **Everyone here votes:** `defaultTicks.everyone: ["vote"]`, so Anna, Leo and Gran are let in and have `castVote`.
- **The agent is let in as the maker:** agents get no default tick, but the maker gets every tick that fits it, and
  Vote is `for: "all"`. So the agent holds the poll and reads its tally; the part offers no tool to vote.
- **Moderate is for people,** given by nobody by default: Anna holds it because the owner gets every tick for people.
  The agent can't hold it (people only); anyone else gets it from a ✓ in the poll's Share.
- **Kim, a guest,** gets the share's guest grant, `guests: []`: no tick, so the poll doesn't exist for her. Her card
  says she can't open it, until Anna ticks Vote in Kim's row.

## The code

The plugin's files, in the order a reader needs them:

```
plugins/polls/
  package.json
  messages.ts      texts
  contract.ts      PollsKind
  store.ts         PollsStore: polls, counts, votes
  voted.ts         PollVoted: one poll's voted events
  server.ts        thingServer
  poll-view.tsx    the poll, its moderation part, its make step, its tool card
  web.tsx          thingPage, pluginTitle, toolCard
  worker.ts        thingHarness
```

### `package.json` and `messages.ts`

```jsonc
// polls/package.json
{
  "name": "@earendil-works/p4-polls",
  "private": true,
  "type": "module"
}
```

```ts
// polls/messages.ts
import { defineMessages } from "@earendil-works/p4/v1";

/** The polls plugin's texts, by key. */
export const messages = defineMessages("polls", {
  en: {
    plugin: "Polls",
    kindTitle: "Poll",
    view: "Poll",
    tickVote: "Vote",
    tickModerate: "Moderate",
    tickExport: "Export",
    open: "open",
    closed: "This poll is closed.",
    noChoice: "This poll has no such choice.",
    votes: "votes",
    close: "Close poll",
    reopen: "Reopen",
    voters: "Voters",
    noVoters: "No votes yet.",
    ballotsCut: "Showing the first 1,000 voters only.",
    download: "Download results",
    question: "Question",
    choices: "Choices, one per line",
    anonymous: "Anonymous",
    ask: "Ask",
    cannotOpen: "You can't open this poll.",
    loading: "Loading…",
    cardAsked: "Asked",
    byPi: "Pi",
  },
});
```

### `contract.ts`

```ts
// polls/contract.ts
import { arr, bool, defineThing, int, lit, method, nul, obj, opt, type Static, str, union } from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";

/** A poll's question and one choice's text. */
export const Question = str({ min: 1, max: 500 });
export const ChoiceText = str({ min: 1, max: 200 });

/** Between 2 and 10 choices; a choice is named by its index. */
export const Choices = arr(ChoiceText, { min: 2, max: 10 });
export const Choice = int({ min: 0, max: 9 });

/** Who voted, as readers see them: a person with their name now, a session's agent, or the server. */
export const Voter = union([
  obj({ kind: lit("person"), person: str(), name: str() }),
  obj({ kind: lit("agent"), session: str() }),
  obj({ kind: lit("server") }),
]);

/** One vote as Moderate sees it: who, and what (absent in an anonymous poll). */
export const Ballot = obj({ voter: Voter, choice: opt(Choice) });
export type Ballot = Static<typeof Ballot>;

/** The most ballots Moderate's list reads: a session's people are tens; past this the list says it is cut. */
export const BALLOTS = 1_000;

/** What `voted` announces: a vote for `choice` just now (never who). */
export const Voted = obj({ choice: Choice });
export type Voted = Static<typeof Voted>;

/**
 * A poll: everyone let in sees the question, the choices, the tally and their own vote; Vote votes (again: changes
 * the vote); Moderate, for people, closes and reopens, sees the ballots and gives Export.
 */
export const PollsKind = defineThing("polls.poll", {
  version: 1,
  // no view ids: the page's thingPage lists them (ERNDL-1404, planned; main still declares `views`)
  makers: "anyone",
  state: {
    question: str(),
    choices: arr(str()),
    anonymous: bool(),
    closed: bool(),
    tally: arr(int({ min: 0 })),            // votes per choice, by index
    mine: union([Choice, nul()]),           // the caller's own vote
    ballots: arr(Ballot),                   // Moderate's: a session's people, tens of rows
  },
  methods: {
    castVote: method(obj({ choice: Choice })),
    close: method(),
    reopen: method(),
  },
  events: { voted: Voted },
  ticks: {
    vote: { label: messages.message("tickVote"), gives: ["castVote"] },
    moderate: { label: messages.message("tickModerate"), for: "people", gives: ["close", "reopen", "ballots", "export"] },
    export: { label: messages.message("tickExport"), for: "people" },   // gives no member: may download the results
  },
  defaultTicks: { everyone: ["vote"], agents: [], guests: [] },
  input: obj({ question: Question, choices: Choices, anonymous: opt(bool()) }),
});
```

- **Members no tick gives** (`question`, `choices`, `anonymous`, `closed`, `tally`, `mine`, `voted`) are there for
  everyone let in: one tick is enough to see the poll and watch it move.
- **`export` gives no member:** Moderate gives it, and it can be given alone (to Gran, who keeps the family's
  records). Such a tick guards what the plugin decides; here the view offers the download only with it. The tally
  is readable by everyone let in anyway, so Export is a convenience, not a secret; the ballots in a download still need
  `ballots`, Moderate's.
- **`ballots` is a plain array,** not a `listOf`: a poll's voters are the people and agents of one session, and the
  server reads at most `BALLOTS` of them (below).

### `store.ts`

```ts
// polls/store.ts
import { and, arr, bool, Caller, defineTable, eq, type FacetHost, forbidden, int, invalid, json, local, method, obj, type P4Principal, queries, query, type Static, str, type Tx } from "@earendil-works/p4/v1";
import { Choice, Choices, Question } from "./contract.ts";
import { messages } from "./messages.ts";

/** A poll as stored. */
export const StoredPoll = obj({ question: str(), choices: arr(str()), anonymous: bool(), closed: bool() });
export type StoredPoll = Static<typeof StoredPoll>;

/** A vote as stored: the voter as their admission said. */
export const StoredVote = obj({ voter: Caller, choice: int() });
export type StoredVote = Static<typeof StoredVote>;

/** Every poll, its counts and its votes, keyed by the poll's thing id; its named queries and every write. */
export const PollsStore = local("polls.store", {
  version: 1,
  params: {},
  members: {
    polls: queries(StoredPoll, { one: obj({ poll: str() }) }),
    counts: queries(obj({ choice: int(), votes: int() }), { of: obj({ poll: str() }) }),
    votes: queries(StoredVote, { of: obj({ poll: str() }), mine: obj({ poll: str(), voterKey: str() }) }),
    create: method(obj({ poll: str(), question: Question, choices: Choices, anonymous: bool() })),
    /** Answers whether the vote changed anything (the same choice again changes nothing). */
    vote: method(obj({ poll: str(), voter: Caller, choice: Choice }), bool()),
    setClosed: method(obj({ poll: str(), closed: bool() })),
    /** Removes a poll, its counts and votes. Safe to repeat. */
    clear: method(obj({ poll: str() })),
  },
});

/** One row per poll. */
const Polls = defineTable("polls.polls", {
  version: 1,
  columns: { poll: str(), question: str(), choices: json(arr(str()), { version: 1 }), anonymous: bool(), closed: bool() },
  key: ["poll"],
});

/** One row per choice: its count, kept in the vote's transaction, so the tally reads 10 rows, not every vote. */
const Counts = defineTable("polls.counts", {
  version: 1,
  columns: { poll: str(), choice: int(), votes: int() },
  key: ["poll", "choice"],
});

/** One row per voter: their current vote. */
const Votes = defineTable("polls.votes", {
  version: 1,
  columns: { poll: str(), voterKey: str(), voter: json(Caller, { version: 1 }), choice: int() },
  key: ["poll", "voterKey"],
});

/** Serves `PollsStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
  host.serve(PollsStore, (_params, self) => {
    const polls = self.table(Polls);
    const counts = self.table(Counts);
    const votes = self.table(Votes);

    /** Adds `by` to one choice's count, in the vote's transaction. */
    const bump = async (tx: Tx, poll: string, choice: number, by: number) => {
      const row = await tx.get(counts, { poll, choice });
      tx.put(counts, { poll, choice, votes: (row?.votes ?? 0) + by });
    };

    return {
      polls: self.queries(polls, { map: ({ question, choices, anonymous, closed }) => ({ question, choices, anonymous, closed }), reads: ["question", "choices", "anonymous", "closed"] }, {
        one: ({ poll }: { poll: string }) => query(Polls).where((p) => eq(p.poll, poll)),
      }),
      counts: self.queries(counts, { map: ({ choice, votes: n }) => ({ choice, votes: n }), reads: ["choice", "votes"] }, {
        of: ({ poll }: { poll: string }) => query(Counts).where((c) => eq(c.poll, poll)).orderBy((c) => c.choice, "asc"),
      }),
      votes: self.queries(votes, { map: ({ voter, choice }) => ({ voter, choice }), reads: ["voter", "choice"] }, {
        of: ({ poll }: { poll: string }) => query(Votes).where((v) => eq(v.poll, poll)),
        mine: ({ poll, voterKey }: { poll: string; voterKey: string }) => query(Votes).where((v) => and(eq(v.poll, poll), eq(v.voterKey, voterKey))),
      }),
      create: ({ poll, question, choices, anonymous }, ctx) => self.tx(async (tx) => {
        tx.put(polls, { poll, question, choices, anonymous, closed: false });
        choices.forEach((_, choice) => tx.put(counts, { poll, choice, votes: 0 }));
        return null;
      }, ctx),
      vote: ({ poll, voter, choice }, ctx) => self.tx(async (tx) => {
        const found = await tx.get(polls, { poll });
        if (found === undefined) throw invalid("args", `polls: no poll ${poll}`);
        if (found.closed) throw forbidden(`polls: ${poll} is closed`, { message: messages.message("closed") });
        if (choice >= found.choices.length) throw invalid("args", `polls: ${poll} has no choice ${choice}`, { message: messages.message("noChoice") });
        const key = { poll, voterKey: voterKeyOf(voter) };
        const before = await tx.get(votes, key);
        if (before?.choice === choice) return false;
        if (before !== undefined) await bump(tx, poll, before.choice, -1);
        await bump(tx, poll, choice, 1);
        tx.put(votes, { ...key, voter, choice });
        return true;
      }, ctx),
      setClosed: ({ poll, closed }, ctx) => self.tx(async (tx) => {
        tx.update(polls, { poll }, { closed });
        return null;
      }, ctx),
      clear: ({ poll }, ctx) => self.tx(async (tx) => {
        tx.delete(polls, { poll });
        tx.deleteWhere(counts, (c) => eq(c.poll, poll));
        tx.deleteWhere(votes, (v) => eq(v.poll, poll));
        return null;
      }, ctx),
    };
  });
}

/** A voter's key in a poll: one vote per person, per session's agent, and one for the server. */
export function voterKeyOf(voter: Caller): string {
  switch (voter.kind) {
    case "person":
      return `person:${voter.person}`;
    case "agent":
      return `agent:${voter.session}`;
    case "server":
      return "server";
  }
}
```

- **Counts are kept, not counted:** a vote moves one count down and one up in its own transaction, so every page's
  `tally` reads at most ten rows however many voted.
- **Voting again changes the vote:** the vote row is keyed by voter. The same choice twice is a no-op.
- **Closed is checked in the transaction:** a vote racing Anna's close either lands before it or is refused with the
  message people read.
- **No gone check:** a vote that lands after the poll was deleted is removed when the things layer runs `deleted`
  again (chapter 15).

### `voted.ts`: one poll's events

Every caller holds their own object of the poll, but an event must reach all of them. So the events live in one
`local` per poll that each caller's object shares, as canvas does with its pointers on main:

```ts
// polls/voted.ts
import { event, type FacetHost, local, method, type P4Principal, str } from "@earendil-works/p4/v1";
import { Voted } from "./contract.ts";

/** One poll's `voted` events, and `announce`, which each caller's object calls after a vote. Nothing is stored. */
export const PollVoted = local("polls.voted", {
  version: 1,
  params: { poll: str() },
  members: { voted: event(Voted), announce: method(Voted) },
});

/** Serves `PollVoted` on `host`. */
export function serveVoted(host: FacetHost<P4Principal>): void {
  host.serve(PollVoted, (_params, self) => {
    const voted = self.events<Voted>();
    return {
      voted,
      announce: async (value) => {
        voted.emit(value);
        return null;
      },
    };
  });
}
```

### `server.ts`

```ts
// polls/server.ts
import { type Ctx, defineFacet, type JsonValue, type Reference, type Self, type Watchable } from "@earendil-works/p4/v1";
import { People, thingServer } from "@earendil-works/p4/v1/server";
import { BALLOTS, type Ballot, PollsKind } from "./contract.ts";
import { PollsStore, serveStore, type StoredPoll, type StoredVote, voterKeyOf } from "./store.ts";
import { PollVoted, serveVoted } from "./voted.ts";

/** The most choices a poll has. */
const CHOICES = 10;

export default defineFacet((host) => {
  serveStore(host);
  serveVoted(host);

  thingServer(host, PollsKind, {
    implement: ({ thing, caller, self }) => {
      const store = self.get(PollsStore, {});
      const people = self.get(People, {});
      const events = self.get(PollVoted, { poll: thing });
      const poll = self.liveQuery(store.polls.one, { poll: thing }, { first: 1 });
      const counts = self.liveQuery(store.counts.of, { poll: thing }, { first: CHOICES });
      const mine = self.liveQuery(store.votes.mine, { poll: thing, voterKey: voterKeyOf(caller) }, { first: 1 });
      const field = <T extends JsonValue>(pick: (p: StoredPoll) => T, none: T) => self.derive([poll], ([{ rows }]) => (rows[0] === undefined ? none : pick(rows[0])));
      return {
        question: field((p) => p.question, ""),
        choices: field((p) => p.choices, []),
        anonymous: field((p) => p.anonymous, true),
        closed: field((p) => p.closed, true),
        tally: self.derive([counts], ([{ rows }]) => rows.map((row) => row.votes)),
        mine: self.derive([mine], ([{ rows }]) => rows[0]?.choice ?? null),
        voted: events.voted,
        ballots: () => ballotsOf(self, store, people, thing, poll),     // a builder: only for Moderate
        castVote: async ({ choice }, ctx) => {
          // Announced only after a committed change: the same choice again flashes nothing.
          if (await store.vote({ poll: thing, voter: caller, choice }, ctx)) await events.announce({ choice }, ctx);
          return null;
        },
        close: (ctx) => store.setClosed({ poll: thing, closed: true }, ctx),
        reopen: (ctx) => store.setClosed({ poll: thing, closed: false }, ctx),
      };
    },

    /** A new poll: its question, choices and zero counts, before the commit that makes the thing. */
    making: async ({ thing, input }, ctx) => {
      const store = await ctx.get(PollsStore, {});
      await store.create({ poll: thing, question: input.question, choices: input.choices, anonymous: input.anonymous ?? false }, ctx);
    },

    /** Its rows go with it. The things layer may run this again; `clear` is safe to repeat. */
    deleted: async (thing, ctx) => {
      await (await ctx.get(PollsStore, {})).clear({ poll: thing }, ctx);
    },
  });
});

/** Moderate's ballots, with the voters' names now; an anonymous poll's without their choices. */
function ballotsOf(
  self: Self,
  store: Reference<typeof PollsStore>,
  people: Reference<typeof People>,
  poll: string,
  stored: Watchable<{ rows: StoredPoll[] }>,
): Watchable<Ballot[]> {
  const votes = self.liveQuery(store.votes.of, { poll }, { first: BALLOTS });
  const ids = self.derive([votes], ([{ rows }]) => ({ persons: personsOf(rows) }));
  const names = self.liveQuery(people.persons.ofIds, ids, { first: BALLOTS });
  return self.derive([votes, names, stored], ([{ rows }, found, current]) => {
    const anonymous = current.rows[0]?.anonymous ?? true;
    const byId = new Map(found.rows.map(({ person, name }) => [person, name]));
    return rows.map(({ voter, choice }) => ({
      voter: voter.kind === "person" ? { ...voter, name: byId.get(voter.person) ?? voter.person } : voter,
      ...(anonymous ? {} : { choice }),
    }));
  });
}

/** The persons among the voters, each once, sorted (the same voters are the same query arguments). */
function personsOf(votes: readonly StoredVote[]): string[] {
  return [...new Set(votes.flatMap(({ voter }) => (voter.kind === "person" ? [voter.person] : [])))].sort();
}
```

- **`ballots` is a builder,** so only a caller granted it (Moderate) declares the votes read and the names read. A
  voter's page reads three small live queries: the poll, its counts, its own vote.
- **`vote` announces after the commit, and only a change:** the store answers whether the vote changed anything, so the
  same choice twice flashes nothing; the event names the choice, never the voter, so an anonymous poll stays anonymous.
- **`mine` is per caller:** each caller's object has its own `voterKeyOf(caller)`, which is how one poll shows Leo
  his vote and Gran hers.

### `poll-view.tsx`

The poll body is shared by the full view and the tool card. Plain HTML, so the example shows only the API.

```tsx
// polls/poll-view.tsx
import { type JsonValue, withTicks } from "@earendil-works/p4/v1";
import { type MakeProps, type ThingViewProps, type ToolCall, useAction, useAgentName, useEvents, useMessages, useThing, useWatch } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { BALLOTS, type Ballot, PollsKind } from "./contract.ts";
import { messages } from "./messages.ts";

type PollRef = ThingViewProps<typeof PollsKind>["ref"];

/** The poll's own view: the body, opened from the session's things or the add dialog. */
export function PollView({ ref }: ThingViewProps<typeof PollsKind>) {
  return <PollBody poll={ref} />;
}

/** poll_create's card in the transcript: the live poll, as the reader, if they are let in on it. */
export function PollCard({ call }: { call: ToolCall }) {
  const poll = pollOf(call.details);
  const { t } = useMessages(messages);
  return poll === undefined ? <p>{t("cannotOpen")}</p> : <LivePoll session={call.session} poll={poll} />;
}

/** The poll's id, from the tool's details. Trust boundary: details come from a stored tool result. */
function pollOf(details: JsonValue | undefined): string | undefined {
  if (typeof details !== "object" || details === null || Array.isArray(details)) return undefined;
  return typeof details.poll === "string" ? details.poll : undefined;
}

/** The poll held as the reader, in the session where the agent made it. */
function LivePoll({ session, poll }: { session: string; poll: string }) {
  const held = useThing(PollsKind, session, poll);                    // loading | denied | ready { ref }
  const { t } = useMessages(messages);
  if (held.kind === "loading") return <p>{t("loading")}</p>;
  return held.kind === "denied" ? <p>{t("cannotOpen")}</p> : <PollBody poll={held.ref} />;
}

/** The question, a button per choice with its count, the reader's vote marked, a flash when someone votes. */
function PollBody({ poll }: { poll: PollRef }) {
  const question = useWatch(poll.question);
  const choices = useWatch(poll.choices) ?? [];
  const tally = useWatch(poll.tally) ?? [];
  const mine = useWatch(poll.mine);
  const closed = useWatch(poll.closed);
  const ballots = useWatch(withTicks(poll, "moderate")?.ballots);   // undefined without Moderate
  const vote = withTicks(poll, "vote");                                 // undefined without Vote
  const flashed = useFlash(poll);
  const action = useAction();
  const { t } = useMessages(messages);
  return (
    <section>
      <h3>{question}</h3>
      {choices.map((choice, index) => (
        <div key={index}>
          <button disabled={vote === undefined || closed} onClick={() => vote && action.run((ctx) => vote.castVote({ choice: index }, ctx))}>
            {choice} {mine === index ? "✓" : ""}
          </button>{" "}
          <span>{tally[index] ?? 0} {t("votes")}</span> {flashed === index && <span>+1</span>}
        </div>
      ))}
      <p>{closed ? t("closed") : t("open")}</p>
      {poll.granted.has("export") && (
        <a download="poll.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(csvOf(choices, tally, ballots))}`}>{t("download")}</a>
      )}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}

/** The choice someone just voted for, for a second: the `voted` event, never stored. */
function useFlash(poll: PollRef): number | undefined {
  const [flashed, setFlashed] = useState<number | undefined>(undefined);
  useEvents(poll.voted, ({ value }) => setFlashed(value.choice));
  useEffect(() => {
    if (flashed === undefined) return;
    const timer = setTimeout(() => setFlashed(undefined), 1_000);
    return () => clearTimeout(timer);
  }, [flashed]);
  return flashed;
}

/** The results as CSV: one line per choice, then the ballots when the reader may see them, and a line if they are cut. */
function csvOf(choices: readonly string[], tally: readonly number[], ballots: readonly Ballot[] | undefined): string {
  const lines = choices.map((choice, index) => `${csvField(choice)},${tally[index] ?? 0}`);
  const named = (ballots ?? []).map(({ voter, choice }) =>
    `${csvField(voter.kind === "person" ? voter.name : voter.kind)},${choice === undefined ? "" : csvField(choices[choice] ?? "")}`);
  const cut = ballots !== undefined && ballots.length >= BALLOTS ? [`${csvField(`first ${BALLOTS} ballots only`)},`] : [];
  return [...lines, ...named, ...cut].join("\n");
}

/** One CSV field: quoted, with its quotes doubled. */
function csvField(text: string): string {
  return `"${text.replaceAll('"', '""')}"`;
}

/** The poll's Settings part: Moderate closes or reopens it and sees the ballots. Nothing for others. */
export function PollModeration({ ref }: ThingViewProps<typeof PollsKind>) {
  const moderate = withTicks(ref, "moderate");
  const ballots = useWatch(moderate?.ballots);
  const closed = useWatch(ref.closed);
  const choices = useWatch(ref.choices) ?? [];
  const action = useAction();
  const { t } = useMessages(messages);
  if (moderate === undefined) return null;
  return (
    <section>
      {closed ? (
        <button onClick={() => action.run((ctx) => moderate.reopen(ctx))}>{t("reopen")}</button>
      ) : (
        <button onClick={() => action.run((ctx) => moderate.close(ctx))}>{t("close")}</button>
      )}
      <h4>{t("voters")}</h4>
      {ballots?.length === 0 ? <p>{t("noVoters")}</p> : (
        <ul>
          {ballots?.map(({ voter, choice }, index) => (
            <li key={index}>
              {voter.kind === "person" ? voter.name : voter.kind === "agent" ? <AgentName session={voter.session} /> : t("byPi")}
              {choice === undefined ? "" : ` · ${choices[choice]}`}
            </li>
          ))}
        </ul>
      )}
      {ballots !== undefined && ballots.length >= BALLOTS && <p>{t("ballotsCut")}</p>}
      {action.error && <p role="alert">{action.error}</p>}
    </section>
  );
}

/** An agent voter: its session's name for a reader present in that session, else "an agent". */
function AgentName({ session }: { session: string }) {
  return <>{useAgentName(session)}</>;
}

/** The add dialog's make step: a person asks a question with its choices. */
export function PollMake({ onReady }: MakeProps<{ question: string; choices: string[]; anonymous?: boolean }>) {
  const [question, setQuestion] = useState("");
  const [choices, setChoices] = useState("");
  const [anonymous, setAnonymous] = useState(false);
  const { t } = useMessages(messages);
  const lines = choices.split("\n").map((line) => line.trim()).filter((line) => line !== "");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onReady({ question, choices: lines, anonymous }); }}>
      <label>{t("question")} <input value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
      <label>{t("choices")} <textarea value={choices} onChange={(e) => setChoices(e.target.value)} /></label>
      <label><input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} /> {t("anonymous")}</label>
      <button type="submit" disabled={question.trim() === "" || lines.length < 2}>{t("ask")}</button>
    </form>
  );
}
```

- **The card holds the poll as the reader:** `useThing` with the call's session (`call.session`, the session workspace
  the card's transcript belongs to) and the poll id that `poll_create` put into its details. Anna, Leo and Gran each
  hold their own reference, with their own `mine` and their own ticks; the transcript itself grants nothing.
- **No tick, no poll:** `useThing` answers `denied` for Kim, so her card says so; while the poll loads it answers
  `loading`, so nobody reads "can't open" by mistake. The transcript still shows that the agent asked (the card's
  `describe` label), because she has Read on the session's agent thing.
- **Narrowed by tick, as in chapter 3:** `vote` and `ballots` are `undefined` without their ticks; the Export link
  reads the tick with `granted.has("export")`.

### `web.tsx`

```tsx
// polls/web.tsx
import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { HowToVoteIcon, pluginTitle, thingPage, toolCard } from "@earendil-works/p4/v1/web";
import { PollsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { PollCard, PollMake, PollModeration, PollView } from "./poll-view.tsx";

export default defineFacet((_host, self) => {
  pluginTitle(self, { title: messages.message("plugin"), Icon: HowToVoteIcon });
  thingPage(self, PollsKind, {
    title: messages.message("kindTitle"),
    Icon: HowToVoteIcon,
    views: [{ view: "polls.poll", title: messages.message("view"), area: "main", View: PollView }],
    Settings: PollModeration,
    Make: PollMake,
  });
  toolCard(self, "poll_create", {
    describe: (call) => ({ label: { kind: "tool", verb: messages.message("cardAsked"),
      object: call.args.kind === "object" ? String(call.args.value.question) : undefined } }),
    hasResult: (call) => (call.status === "done" ? "inline" : false),
    Result: ({ call }) => <PollCard call={call} />,
  });
  self.contribute(Translations, messages.translations);
});
```

- **The icon:** `HowToVoteIcon` comes from `/v1/web`'s icon set (Material icons by name); an `Icon` may also be any
  React component of the plugin's own.
- **`hasResult: "inline"`** draws `Result` inside the card once the call is done; while it runs, the card shows only
  its label. Only a top-level call has a `Result`; that is why `poll_create` is `direct` (below).

### `worker.ts`

```ts
// polls/worker.ts
import { arr, bool, defineFacet, invalid, mayMake, obj, opt, str, int } from "@earendil-works/p4/v1";
import { defineTool, type HarnessSession, type HeldThing, thingHarness } from "@earendil-works/p4/v1/worker";
import { Choices, PollsKind, Question } from "./contract.ts";

/** A poll the agent holds. */
type Poll = HeldThing<typeof PollsKind>;

export default defineFacet((_host, self) => {
  thingHarness(self, PollsKind, (things, session) => ({
    namespace: { name: "polls", description: "Polls: ask the people in this session a question; they vote in the transcript." },
    tools: [
      ...(mayMake(session.makes, PollsKind) ? [pollCreate(session)] : []),
      ...(things.length > 0 ? [pollList(things), pollRead(things)] : []),
    ],
  }));
});

/** poll_create: a poll in this session, shown live in the transcript. */
function pollCreate(session: HarnessSession) {
  return defineTool({
    name: "poll_create",
    description: "Asks the people in this session a question with 2 to 10 choices; they vote on the card in the transcript. Answers the poll's `id`; read the tally later with poll_read.",
    parameters: obj({ question: Question, choices: Choices, anonymous: opt(bool()) }),
    structuredOutputSchema: obj({ id: str() }),
    direct: true,      // in the model's tool list, so its call is top-level and its card shows the live poll
    execute: async ({ question, choices, anonymous }, _api, context) => {
      const made = await session.make(PollsKind, { name: question.slice(0, 80), input: { question, choices, anonymous } }, context);
      return {
        output: [{ type: "text", text: made.thing }],
        structuredOutput: { id: made.thing },
        details: { poll: made.thing },                                // which poll the card holds
      };
    },
  });
}

/** poll_list: the polls the agent holds. */
function pollList(things: readonly Poll[]) {
  return defineTool({
    name: "poll_list",
    description: "Lists the polls you hold: each one's `id`, `question` and whether it is `closed`.",
    parameters: obj({}),
    structuredOutputSchema: arr(obj({ id: str(), question: str(), closed: bool() })),
    replay: "safe",
    execute: async () => {
      const rows = things.map(({ thing, ref }) => ({ id: thing, question: ref.question.value, closed: ref.closed.value }));
      return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
    },
  });
}

/** poll_read: a poll's choices and tally now. */
function pollRead(things: readonly Poll[]) {
  return defineTool({
    name: "poll_read",
    description: "Reads a poll's question, choices with their vote counts, and whether it is closed (`poll` from poll_list or poll_create).",
    parameters: obj({ poll: str() }),
    structuredOutputSchema: obj({ question: str(), closed: bool(), choices: arr(obj({ choice: str(), votes: int() })) }),
    replay: "safe",
    execute: async ({ poll }) => {
      const found = things.find(({ thing }) => thing === poll);
      if (found === undefined) throw invalid("args", `polls: you hold no poll ${JSON.stringify(poll)} (see poll_list)`);
      const { ref } = found;
      const tally = ref.tally.value;
      const result = { question: ref.question.value, closed: ref.closed.value, choices: ref.choices.value.map((choice, i) => ({ choice, votes: tally[i] ?? 0 })) };
      return { output: [{ type: "text", text: JSON.stringify(result) }], structuredOutput: result };
    },
  });
}
```

- **`direct: true`** puts `poll_create` in the model's own tool list instead of behind code mode, so the model calls it
  on its own and the call is top-level: its card has the result's `details` and draws `Result`. Called from a script, it
  would be a nested call inside the script's card: nested calls keep no `details` and draw only their label
  (`describe`, `CallInput`, `CallDetail`), so the room would see "Asked · …" but no live poll.
- **`poll_create` is offered by `session.makes`:** a session's agents get `@make:*` there (chapter 11), capped by
  `makers: "anyone"`, so every session's agent may ask the room. Withhold Make for polls in a session, and the tool
  goes.
- **`details` carries the poll's id:** the card gets the session from its call (`call.session`) and the poll from the
  result's details. `structuredOutput` is for scripts; a stored result doesn't keep it.
- **`poll_read` needs no tick check:** everything it reads is given by no tick, so being let in is enough, and a poll
  the agent lost drops out of `things` on the next call.

## What happens when ...

**The agent asks, and Gran votes.**

*From the agent's call to Gran's "+1" on Leo's card.*

```mermaid
sequenceDiagram
  participant W as Worker (Weekly shop)
  participant S as Server: things store + polls
  participant G as Gran's page
  participant L as Leo's page
  W->>S: poll_create → session.make(PollsKind, { question, choices })
  S->>S: making: store.create (poll, zero counts), then the commit: linked, everyone Vote
  S-->>W: { thing, held }
  W-->>L: tool result, details { poll }
  L->>S: useThing(PollsKind, call.session, poll) as Leo
  G->>S: castVote({ choice: 1 }) as Gran
  rect rgb(255,244,229)
  S->>S: store.vote: Saturday 0 → 1, then announce({ choice: 1 })
  S-->>L: tally [2, 1] (live state)
  S-->>L: voted { choice: 1 } (event): "+1" for a second
  end
```

1. The agent calls `poll_create({ question: "Pizza on Friday or Saturday?", choices: ["Friday", "Saturday"] })`
   directly, not from a script (`direct: true`). `session.make` makes the poll in the session; `making` writes its rows
   before the commit, and the commit links it with Everyone's Vote and the agent's maker rows.
2. The result carries `details`; every page showing the transcript renders `PollCard`, which holds the poll as its
   reader.
3. Gran clicks Saturday. Her object's `vote` runs the store's transaction (count up, her vote row in), then
   announces. Leo's card re-renders with the new tally and flashes "+1".

**Gran changes her mind.** She clicks Friday: one transaction moves Saturday down and Friday up. The tally stays
correct without anyone counting rows.

**Anna closes the poll.** Anna holds Moderate as the owner. In the poll's Settings she clicks "Close poll"; `closed`
turns true on every card, the buttons disable, and a vote racing her click is refused in the store's transaction with
"This poll is closed.".

**Kim opens the session.** She has Read on the session's agent thing (the guest grant) and sees the agent's "Asked ·
Pizza on Friday or Saturday?". Her card says "You can't open this poll": `guests: []`. Anna opens the poll's Share and
ticks Vote in Kim's row; Kim's `useThing` answers at once, and her card shows the poll with buttons.

**The agent reads the result.** Later it calls `poll_read`: `{ question, closed: true, choices: [{ choice: "Friday",
votes: 3 }, { choice: "Saturday", votes: 0 }] }`, and writes "Pizza on Friday it is."

## Recap

| API | What it does here |
|---|---|
| `events: { voted }`, `event(Schema)`, `self.events()`, `useEvents(member, listener)` | announce what happened, delivered to whoever watches, never stored; a worker listens with `member.on(listener, ctx)` ([16 · Reference](16-reference.md)) |
| a tick given by a tick (`moderate` gives `export`) | `granted.has("export")`, still in effect when ✕ on Export but Moderate given |
| `making`, `deleted` | the poll's rows, before the commit; gone with the poll |
| `thingPage` `Make` | the add dialog's form for the make input |
| `toolCard(..., { hasResult, Result })` | the creating call's card renders the live thing |
| `useThing(Kind, workspace, thing)` | a thing's reference as the reader, by id: `loading`, `denied` or `ready` |
| `call.session`, tool result `details` | the card's session, and which thing the tool made there |
| `session.make`, `mayMake` | the agent makes a poll in its session |

Next: [14 · Approvals and more](14-approvals-and-more.md), gates before a tool runs, preferences, export.
