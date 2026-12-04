# Sessions and the transcript

A **session** is a workspace with its own agents. Its agents live in the session's **agent thing**, which also owns the
session's data. The agents run on the session's **worker**; people read and write to them through the **transcript**.
The route, `SessionAgent`, `admitByAgent`, the harness and the things layer are frozen: described here to build on and
debug, changed only with Mario's yes ([process.md](process.md)). Read [plugins.md](plugins.md) first.

## What runs where

| Host | Sessions plugin (`plugins/sessions/`) | Transcript plugin (`plugins/transcript/`) |
| --- | --- | --- |
| server | `session.ts` the workspace kind; `agent-thing.ts` the agent thing over `store.ts`/`tables.ts`; `session-agent.ts` (`SessionAgent`); `own-agent.ts` (the worker's object); `facts.ts` (row facts); `start-pass.ts`, `sweep.ts`; `defaults.ts` | – |
| worker | `holding.ts` (what the agent holds), `settings.ts` (what it follows), `reporter.ts` (what it reports), `start.ts` | `worker.ts`: `TranscriptFeed`, one follow per conversation |
| page | `web.tsx`, `session-mark.tsx`, `status.ts` (`markOf`) | `Transcript`, `SessionComposer`, `Composer`, `SenderLine`, `toolCard`, `entryRenderer`; the view `transcript.session` |

The shared names come through `/v1`: `SessionWorkspace`, `AgentKind`, `ReadAt`, `SessionSummary`, `TranscriptFeed`,
`MAIN_CONVERSATION`, `conversationKey`; server code gets `SessionIndex` and `SessionStart` from `/v1/server`.

### The session workspace

`sessions.session` is a leaf workspace with `agent: true`: the things layer puts the party "this session's agent" into
it in its make commit, so the agent holds the session's providers, tools and machines from the start. Its `making`
resolves the input and names the agent thing as its **fixed thing**, made in the same commit
(`sessions/session.ts:15-42`).

- **A field the form leaves out** comes from the nearest session defaults (`sessions.defaults`), read as the server. An
  explicit `null` stays `null`: `location: null` means a folder of its own, never "inherit".
- **`requires`** is checked again just before the commit: a model the new session's agents are offered there, and the
  maker's Use (an agent's Work) on the start machine.
- **Private** (`shared: false`): people from above are hidden, and the agent thing gets no Read or Send for Everyone.
- **Where it starts** (`start-location.ts`): an asked location if the maker may use its machine (else refused); else a
  usable preset; else a folder of its own on this device's machine; else nowhere.

### The agent thing

`sessions.agent` (`AgentKind`), one per session, `makers: "plugin"`, `workspaces: "one"`. Its ticks are the
per-session rights over the agents:

| Tick | For | Gives |
| --- | --- | --- |
| `read` | all | see the transcripts (no member) |
| `send` | people | every message: a turn, a steer, a queued follow-up; includes Read |
| `stop` | people | stop a run; includes Read |
| `configure` | all | `setModel`, `moveLocation`, `setCompaction`; includes Read |

Defaults: Everyone here Read and Send, guests Read, the agents Configure (so an agent may switch its own model). The
maker gets every tick. Archiving the session is the parent's Archive, never a tick on A.

- **A is served on the server** (`thingServer` over the plugin's own store). Reading it never starts a worker: a header
  shows the model and run state of dozens of sessions for free.
- **Desired and observed stay apart.** `model`, `location`, `settings` (per conversation) are what people and agents
  chose. `conversations` is what the worker reported. A report never writes a choice.
- **Whole lists:** `conversations` and `settings` are `listOf` members read whole (`self.list` without options),
  followed only while watched: a hold names them (`follow: ["settings"]`).
- **One store, keyed by thing** (`store.ts`): A's row, each conversation's choices, each reported conversation. A's
  `making` writes its row and the session's own folder (never deleted); `deleted` stops the worker, then the rows.

### Models and locations

Every explicit choice goes through A: `setModel` / `moveLocation` with `conversation` (that conversation) or without
(the default for new top-level conversations). A's server object checks before writing (`choice-checks.ts`): a model
the session's providers offer, a conversation of the session, the machine rule for a move. On the worker the sessions
plugin publishes the choices as `SessionSettings` and the harness writes them into each conversation's Durable agent
(`configure`, applied from the next request). A model is written only once the providers offer it. A submit configures
nothing; it waits until the current choices are applied.

### Reaching the worker

**`SessionAgent { session, caller }`** (declared by the base, served by the sessions plugin) answers `null` or
`{ agent, ticks }`: the caller's ticks on the session's own agent thing, each with what it gives (Send alone is
`["read", "send"]`). It reads only the World and the store, never the worker.

- **The route** (`src/server.ts` `admitRoute`) lets a person reach `Session({ id })` only while the answer is not
  `null`, followed live. The server's own holds pass; a worker never reaches another session's worker.
- **`caller` never comes from input.** Trusted admission code fills it (`callerKey(principal)`); a person asks only
  about themselves (`mayAsk`).
- **Worker objects admit with `admitByAgent(Contract)`** (`/v1/worker`): a person is granted the contract's ticks that
  the answer carries; the session's own worker and the server get all. Name your contract's ticks like A's.

```ts
// transcript/contract.ts
ticks: {
	read: { gives: ["view", "entries", "image"] },
	send: { gives: ["submit"] },
	stop: { gives: ["abort"] },
},
// transcript/worker.ts
host.serve(TranscriptFeed, factory, { admit: admitByAgent(TranscriptFeed) });
```

### Reports and `ctx.incarnation`

The worker reports what its agents do through `OwnAgent { session }`, admitted for that session's worker only and only
while the session is live in the World. A denial is how the worker learns the session was archived or removed: the
harness closes Durable (queued inputs kept) and the worker ends; a restored session's next worker resumes the work.

`report` is fenced in its transaction by the reporting worker's incarnation (Chord's `ctx.incarnation`, never from the
report) and a `seq` the server keeps. Answers: `applied`; `sendWhole` (a new worker's first report must be whole);
`behind { seq }` (go on with a whole report); `stale` (an older worker: stop); `gone` (the agent thing went). Reports
are sent on transitions only, one at a time. After an applied report, `FactsPublisher` writes the session's World row
facts (`touchedAt`, `attention`, `SessionSummary`) only when they differ.

### Keeping work going

- The worker stays up while a run is active or a Durable sleep is armed (`WorkerBusy`), else stops after its idle time.
- **The start pass**: whenever the runner the route uses changes (the server's start, a runner reload, a wrap), the
  server sweeps worker data of sessions with no A row, then starts each session whose A row reports work or a wake
  (`agents.pending`), archived ones skipped, four at once, by holding `SessionStart { session }`.
- Other plugins' server code lists sessions through `SessionIndex` (`one`, `all` paged); nothing there starts a worker.

### The transcript

**`TranscriptFeed { session, conversation }`** on the worker: `view` (Durable's conversation view, images as
references), `entries(query)` (earlier pages, at most 100), `image(ref)` (bytes), `submit({ text, requestId })`,
`abort()`. One local object per conversation follows Durable's view once, however many people read it.

**Entries** are Durable's: committed entries never change, so the page merges each view into Durable's
`ConversationTranscript` (`conversation-model.ts`), which only grows and loads earlier pages and gaps through
`entries`. Rows are built from the entries only when they change, never per token; the streaming answer and queued
inputs are a live tail. Another plugin draws its own entry kind with `entryRenderer(self, Entry, Render)` and its tool's
card with `toolCard(self, name, card)`.

**Components** (`/v1/web` tokens, swappable one by one):
- `Transcript { session, conversation, onShown?, onQuote? }`: the rows only. No Read: it says so.
- `SessionComposer { session, conversation, ref? }`: the field wired to `submit` and `abort`, the model and thinking
  pickers over A in its footer (disabled without Configure). Renders nothing without Send.
- `Composer`: the field alone. Its `draft` key (`<session>/<conversation>`) keeps the draft per person and device across
  page loads. Picks and sends leave in order (`WriteOrder`): a send goes to the model picked before it.

`Transcript` and `SessionComposer` hold the feed through `useHeld`: one reference between them.

**Sending from server code:** hold the feed as the server (admitted with every tick) and submit (type-checked):

```ts
const runtime = self.registry(ServerRuntime); // in an object of your server facet
await runtime.value.host.root(async (ctx) => {
	const feed = withTicks(await ctx.get(TranscriptFeed, { session, conversation: MAIN_CONVERSATION }), "send");
	await feed!.submit({ text, requestId }, ctx);
}, context);
```

A `requestId` sent twice is taken once; clients choose random ids.

**Who sent an input:** an entry records no sender today (the feed's admission carries no identity). `SenderLine`
(`MessageSender`: person, subagent, agent) is offered so every transcript draws senders alike; the transcript's own
rows place it once entries record the sender
([ERNDL-1485 Who sent an input: recorded in the entry and told to the model](https://linear.app/earendil/issue/ERNDL-1485), planned).

### Read marks

`ReadAt` (`sessions.read-at`) is a mark per person and session: the newest answer's time they have seen. It only rises.
A session is unread when its summary's `answeredAt` is above the mark (`unread(ReadAt, SessionSummary.field("answeredAt"))`
in a Selection; `markOf(row)` on the page). Only what shows a session marks it: the transcript reports the newest answer
on screen with the page visible (`onShown`), and its host writes the mark with `markRead(marks, session, at, ctx)`,
where a refusal for being lower (`markBelow`) is done. Lists of sessions are World rows; see [page.md](page.md).

## Rules

- Lists never read A or the worker: they read the session's World row and summary.
- A choice goes through A's methods, never into Durable on the worker: the harness overwrites a change made there.
- A worker object of yours admits with `admitByAgent`; its ticks are named like A's, each giving Read.
- A component that shows one session or conversation is keyed by it.
- What shows a session marks it read; the transcript never writes the mark.

## Latency and cost

- **Never start a worker to show a list or a header:** A and the World row answer from the server.
- **One follow per conversation** on the worker, shared by all readers; no linger, so a worker with no reader idles out.
- **Images travel as references**, their bytes loaded when a row draws them.
- **Rows are rebuilt per commit, not per token;** a new entry renders only its row.
- **A hold names the followed members it reads** (`follow: ["settings", "conversations"]`), or the first answer misses
  them and costs a round trip.

## Footguns

**A view showing one session, not keyed by it.** The page keeps a view mounted when it shows another workspace, so
held state (the newest answer reported, a refusal, shown trackers) leaks into the next session.

```tsx
// wrong
export function SessionView(props: WorkspaceViewProps) {
	return <SessionContents {...props} />;
}
// right (transcript/session-view.tsx)
export function SessionView(props: WorkspaceViewProps) {
	return <SessionContents key={props.workspace} {...props} />;
}
```

**Writing the read mark before the marks are held.**

```ts
// wrong: throws until MyMarks is held, and the report is lost
const onShown = (at: number) => void marks!.set({ workspace: session, row: session, mark: ReadAt.name, value: at }, ctx);
// right: keep the newest report, write once held (session-view.tsx useMarkRead)
const onShown = useCallback(
	(at: number) => setShown((before) => (before?.session === session && before.at >= at ? before : { session, at })),
	[session],
);
useEffect(() => {
	if (marks === undefined || shown?.session !== session) return;
	run.current((ctx) => markRead(marks, session, shown.at, ctx));
}, [marks, shown, session]);
```

**The incarnation from the report.** A restarted or old worker could claim to be current.

```ts
// wrong
report: (report, ctx) => store.report({ session, incarnation: report.incarnation, report }, ctx),
// right (own-agent.ts)
report: (report, ctx) => store.report({ session, incarnation: ctx.incarnation, report }, ctx),
```

**A contribution that declares the server object it reads.** An object contributes only once what it declares is live,
so the harness sees no settings until the server answers. Hold it inside the routine:

```ts
// right (sessions/settings.ts): the contribution stands from the facet's load
self.onLive(async (ctx) => {
	const own = runtime.value.host.hold(OwnAgent, { session: runtime.value.session }, ctx);
	...
});
```

**A session's id taken as its agent thing's.** Today A has an id of its own.

```ts
// wrong
useThing(AgentKind, session, session);
// right (transcript/session-composer.tsx): the session's own row, linked right here
const listed = useThings(session, { of: AgentKind });
const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
const agent = useLive(useHeld(AgentKind.contract,
	nearest?.from === null ? { workspace: session, thing: nearest.id } : undefined, { follow: ["settings"] }));
```

## Reference code

Paths under `apps/p4/plugins/`, lines at origin/main.

- Facet files listing one `serveX(host)` per concept: `sessions/server.ts:20-32`, `sessions/worker.ts:12-18`.
- Kind, workspace, summary and mark: `sessions/contract.ts:147-277`; worker-server objects `:284-381`.
- A private store and its tables: `sessions/store.ts:66-373`, `sessions/tables.ts:37-92`; the smallest kind with its
  own data: `sessions/defaults.ts:47-89`.
- The agent thing: `sessions/agent-thing.ts:16-46`; the session's `making`: `sessions/session.ts:15-42`;
  `sessions/start-location.ts:33-69`; checks beyond a tick: `sessions/choice-checks.ts:24-56`.
- The report fence: `sessions/store.ts:268-300, 408-418`; live admission from the World: `sessions/own-agent.ts:25-69`.
- Publishing a projection after your own commit: `sessions/facts.ts:83-161`; the start pass:
  `sessions/start-pass.ts:48-116`; a paged walk: `sessions/pages.ts:15-22`.
- `markOf` and its component: `sessions/status.ts:22-29`, `sessions/session-mark.tsx:20-70`.
- `TranscriptFeed` and one follow for many readers: `transcript/contract.ts:76-93`, `transcript/worker.ts:34-109`.
- The page model and rows: `transcript/conversation-model.ts:45-204`, `transcript/live-store.ts:66-146`,
  `transcript/rows.ts:81-154, 251-308`, `transcript/row-cache.ts:7-29`, `transcript/write-order.ts:24-64`.
- Extension points: `transcript/contract.web.ts:170-281`; the smallest card: `transcript/codemode-card.ts:8-12`.
- Read marks: `transcript/shown.ts:7-63`, `transcript/session-view.tsx:52-75`, `transcript/mark-read.ts:9-20`.

## Don't copy

- Relative imports into the things plugin (`sessions/holding.ts:41-42`, `sessions/agent-things.ts:8`,
  `transcript/web.tsx:10`): built-in only. Your plugin imports `@earendil-works/p4/v1*`.
- `sessions/reporter.ts:435-441`: `pi.agent` read through a structural cast; use Durable's `AgentDoc`.
- An inline `subscribe` for `useSyncExternalStore` (`transcript/transcript-context.ts:37-40`,
  `transcript/session-composer.tsx:44-47`): it resubscribes every render. Keep it stable
  (`transcript/conversation-model.ts:78-82`).
- `sessions/holding.ts`, `transcript/list/virtual-list.tsx`: correct but dense; read to
  understand, don't imitate. `transcript/stand-ins/` waits for Elanor components.

## Planned (target-api §9, §20)

- Entries that record who sent an input ([ERNDL-1485 Who sent an input: recorded in the entry and told to the model](https://linear.app/earendil/issue/ERNDL-1485)).
- The agent thing gets the session's id ([ERNDL-1484 A session's agent thing has the session's id](https://linear.app/earendil/issue/ERNDL-1484)).
- Archiving subagents: the `archive` tick, `archiveAgent`, `archivedConversations`
  ([ERNDL-1266 Subagents](https://linear.app/earendil/issue/ERNDL-1266)).
- A new session's first answer unread for its maker ([ERNDL-1441 A new session's first answer unread for its maker](https://linear.app/earendil/issue/ERNDL-1441)).
- A waker on the server ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them (takes over Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).

## Where to read next

- Recipes ([recipes.md](recipes.md)): making a session and sending it an input; reading a transcript's entries; "I want
  a mark that only rises (a read-at)"; "I want a card for my tool"; "I want to draw my entry kind in the transcript";
  "I want another transcript, or a header item, in the coding app".
- Design: `reference/target-api.md` §9 (sessions, the agent thing, reaching the worker, the start pass), §18 (tool
  cards), §20 "Sessions in lists" (read marks, the rail).
- Durable (`packages/durable`): README "Watching a Conversation" (views, `ConversationTranscript`), "Busy
  Conversations" (steer, follow-up, write), "Abort and Subagents"; `docs/spec.md` §9.3 (the conversation view).
- Source: `plugins/sessions/store.ts` (`fence`), `session-agent.ts`, `own-agent.ts`, `start-pass.ts`;
  `plugins/transcript/worker.ts`, `session-view.tsx`, `conversation-model.ts`, `rows.ts`.
