# Sessions and the transcript

Read [plugins.md](plugins.md) first. Page work needs "The transcript", "Read marks" and the footguns; the rest is the
server and worker side.

## What runs where

| Host | Sessions plugin (`plugins/sessions/`) | Transcript plugin (`plugins/transcript/`) |
| --- | --- | --- |
| server | `session.ts` the workspace kind; `agent-thing.ts` the agent thing over `store.ts`/`tables.ts`; `session-access.ts` (`SessionAccess`); `own-agent.ts` (the worker's object), `first-message-name.ts` (its naming); `facts.ts` (row facts); `start-pass.ts`, `sweep.ts`; `defaults.ts`; `presence.ts` (`SessionPresence`, `SessionHere`: who is here) | – |
| worker | `holding.ts` (what the agent holds, and the session's objects: its `Workspace` and agent thing, held as its worker; a list published only while both are live), `tools.ts` (the agents' tools on session defaults: make, config and configure), `session-tools.ts` (on the session: make, config, configure, archive, its `location` moving the agents from their next run, its `session` reading and editing another session), `settings.ts` (what it follows), `reporter.ts` (what it reports), `spend.ts` (`SessionSpend`: what the session spent, from the reporter's views), `naming.ts` (the session's name from its first input), `start.ts`, `stop.ts` (a Stop counted, then aborted); `agent-conversation.ts`: `AgentConversation`, one follow per conversation; `session-control.ts`: `SessionControl` (server code's send, a conversation's newest answers, a Stop) | – |
| page | `web.tsx`, `session-mark.tsx`, `status.ts` (`markOf`); the folder picker `location-picker.tsx` (`LocationPicker`, the start screen's pill its `look="phrase"`), its page in the command menu `location-page.tsx` (its query read by `location-query.ts`), its words `location-words.tsx`; `session-location.tsx` (`SessionLocation`); `defaults-form.tsx` (the session defaults' rows) | `Transcript`, `SessionComposer`, `Composer`, `SenderLine`, `WorkingMark`, `AttachDrop`, `toolCard`, `entryRenderer`, `composerPart` (`ComposerParts`); the view `pi.transcript.session` |

The plugin's API is its contract files: `SessionWorkspace`, `AgentKind`, `ReadAt`, `SessionSummary`,
`AgentConversation`, `SessionControl` and `SessionSpend` come through `/v1/sessions`, `useMainConversation` and
`useSessionAgent` through `/v1/web/sessions`, `modelOfferedCheck` through `/v1/server/sessions`, `placeOf`,
`stopConversation` and `emptyQueue` through the registry `Conversations` (`/v1/worker/sessions`);
`conversationKey` is the harness plugin's (`/v1/harness`).

**The main conversation** is a choice on the agent thing (target §9, "Who is main"): A's `main`, written by the
server (`setMain`, which publishes the session's summary with it), followed by the worker in `SessionSettings.main`,
read by pages with `useMainConversation(session)` from the session's summary (`SessionSummary`'s `main`:
the session's own hold, never a list and A; loading until it answers: draw the loading rows, never another
conversation). Never compare a key with the root's
to ask "is it main"; a "main only" check is the calling conversation's record (`topLevel`, `/v1/worker/harness`).

### The session workspace

`pi.sessions.session` is a leaf workspace with `agent: true`: the things layer puts the party "this
session's agent" into it in its make commit, so the agent holds the session's providers, tools and machines from the
start. Its `making` resolves the input and names the agent thing as its **fixed thing**, made in the same commit
(`serveSessionWorkspace` in `sessions/session.ts`).

- **A field the form leaves out** comes from the nearest session defaults (`pi.sessions.defaults`),
  read as the server. An explicit `null` stays `null`: `location: null` means a scratch folder on This device, never
  "inherit". A location is a `LocationChoice`: a folder on a machine, or a scratch folder on a machine.
- **`requires`** is checked again just before the commit: a model the new session's agents are offered there, and the
  maker's Use (an agent's Work) on the start machine.
- **Private** (`shared: false`): `making` answers `private`, so the session is Private from its make's one commit: rows
  from above stop at it (an Admin's pass), and its maker (Admin, a person; agents making one Private need Admin where
  they make it) and its own agents (Editor) are in it from that commit.
- **Its name** (target §9, "A session's name"): a make with `nameFromFirstMessage` (the add sheet's form, which asks
  no name; the coding app's start) keeps the make's name as a stand-in on A's row; the worker finds the main
  conversation's first input in Durable and hands its name to `OwnAgent.name`, which renames the session, as the
  server, while its name is still the stand-in, then clears it. A name someone chose stays.
- **Where it starts** (`start-location.ts`): an asked choice if the maker may use its machine (else refused); else a
  usable preset; else a scratch folder on This device; else nowhere. A **scratch folder** is a new empty folder made at
  the make, before its commit, through the keeper (`machineScratch`): `<scratch root>/<session id>`, the root Pi's data
  family folder's `scratch` on the machine, beside its uploads folder (`scratchRootOf`). A connect or a make of the
  folder that fails refuses the make. Nothing else is made on disk, and nothing removes a scratch folder (a refused
  make, the session's removal, a fork: a forked or duplicated session works in the same one). A's input says
  `scratch` (`StartLocation`), so its `made` keeps the folder out of the maker's recent folders.

### The agent thing

`pi.sessions.agent` (`AgentKind`), one per session, no `make` (made with its session, fixed there). Its
ticks are the per-session rights over the agents, each at the lowest rung that has it:

| Tick | For | At least | Gives |
| --- | --- | --- | --- |
| `read` | all | Viewer | see the transcripts (no member) |
| `send` | people | Participant | every message: a turn, a steer, a queued follow-up, and taking back one's own queued one; includes Read |
| `stop` | people | Participant | stop a run, cancel a running compaction (`AgentConversation.cancelCompaction`); includes Read |
| `configure` | all | Editor | `setModel`, `moveLocation`, `setCompaction`, `setMain`; on the worker, `AgentConversation.compact`; includes Read |
| `archive` | all | Participant | `archiveAgent` (archive or restore a subagent); includes Read |
| `spawn` | agents | Editor | `addAgent`, `setTools` (register a subagent, choose its tools); includes Read |

A session's own agents are Editor of it (written with the session), so an agent may switch its own model; its maker is
Admin of it; whoever has a role at or above it has the ticks of their rung (target §11): `(P, G, Editor)` on a project
gives G Send, Stop and Configure on every session's agent below P. A session's own agents make, move, remove and rename
in it, but hiding what comes down and editing or overriding Defaults are agents' only at Admin: a setup agent's
(`(P, agent:Setup, Admin)`, which makes Setup Private). Send and Stop stay people's ticks: another session's agent
reaches a session through the agent to agent plugin (`pi.agent-to-agent`), whose server code places its message as
`{ kind: "agent", session, name }` and stops through `SessionControl`. Archiving the session needs Move on its parent
(`archiveWorkspace`), never a tick on A.

- **A is served on the server** (`thingServer` over the plugin's own store). Reading it never starts a worker: a header
  shows the model and run state of dozens of sessions for free.
- **Desired and observed stay apart.** `model`, `location`, `settings` (per conversation) are what people and agents
  chose. `conversations` is what the worker reported. A report never writes a choice.
- **Whole lists:** `conversations`, `subagents`, `archivedSubagents` and `settings` are `listOf` members read whole
  (`self.list` without options), followed only while watched: a holder names them in its `read` (`useSessionAgent`'s),
  so its first answer carries them.
- **One store, keyed by thing** (`store.ts`): A's row, each conversation's choices, each reported conversation. A's
  `making` writes its row; `deleted` retires it in the order below. A person's make (A's `made`, after the commit,
  from the make's own values: a refused make writes none, a retry nothing new) or move also writes their recent folder
  there (`pi.sessions.recent`, five per person and machine), which the folder picker's Recent reads through
  `RecentFolders { machine }` (the person's own only, a list). The server's readers of A's desired state (its own
  members, `SessionAccess`, the worker's `OwnAgent`) read a narrow projection of A's row (`desired`), so a report (which
  writes the observed columns) reads none of them again.
- **Its ids:** A's id is an `AgentThingId` (`IdOf<typeof AgentKind>`, `/v1/sessions`), its rows' `agentThing`; the session's
  a `SessionId` (`sessionOf(workspace)` where a session's workspace is known as one); a defaults thing's a
  `SessionDefaultsId`, its row's `sessionDefaults`; times are `lastMessageAt`, `lastActivityAt`, a busy run's
  `startedAt`.

### Permanent removal

`AgentStore.remove` runs as part of A's `deleted` hook. It removes the worker and its data first (or leaves the data
for the runner's next sweep if no runner is available), runs each `SessionRemoved` cleanup step in plugin order,
then deletes A's row and its conversation and settings rows. A failing step leaves those rows, so the things layer
can retry `deleted` with the same session id. Retrying starts from the first step, so every step must be safe to run
again. Archiving runs none of these steps. Plugins absent when cleanup runs do not get a later call for that removal.

A plugin that keeps rows by a session contributes such a step (`SessionRemoved`, `/v1/server/sessions`;
[plugins.md](plugins.md) §7, "Rows of a session or a person go with it"): search, agent-to-agent and version control do.
A plugin that keeps something outside the stores per session (a folder, a browser profile) learns of its archive,
restore and removal through `WorkspaceChanges` (`/v1/server`; target-api §8, "Telling plugins"), told for every session
in an archived or removed project too.

### Models and locations

Every explicit choice goes through A: `setModel` / `moveLocation` with `conversation` (that conversation) or without
(the default for new top-level conversations). A's server object checks before writing (`choice-checks.ts`): a model
the session's providers offer, a conversation of the session, the machine rule for a move. On the worker the sessions
plugin publishes the choices as `SessionSettings` and the harness writes them into each conversation's Durable agent
(`configure`, applied from the next request). A model is written only once the providers offer it. A submit configures
nothing and doesn't wait for a choice: a pick and a send go out unordered, so a send right after a pick may still reach
the previous model. The agents read and edit their own session with `pi__sessions__session__config` and `__configure`
(`session-tools.ts`): the fields Session defaults have plus `name` and a
`thinking` level alone; the main agent's `model` and `location` set the session's default and the main conversation's
own in one write (the store's rule: a model or a move of A's `main` is the session's default too), as a person's pick does (a subagent sets only its own, and nothing else of the session; a `location` is a folder
and a machine by id or name, applying from the next tool call or request), each field through the method that owns it (`setModel`,
`moveLocation`, `setName`, `setOpensWith`, `setPrivate`) with every tick checked first. A model choice is one value: of
two changes at once the last wins; `model` takes what a model mention (`pi.providers.model`) carries. With `session` (a
session's workspace id) the main agent edits another session as a person would: its `Workspace` and its agent thing
held for the call as the agents (`inEffectAt`: the agent thing living there), `model` and `location` written for its
main conversation (so its default too) with Configure on its agent thing (Editor), a machine named among that session's
and the machine rule checked by A for the agents and that session's agents, `name`, `opensWith` and `shared` with
Rename and Share at that session; a level alone keeps that session's model. A subagent is refused `session` on `configure`. `config`'s
`session` answers another session's settings the same way (Read there, Viewer; a subagent may read): its model and location its main
conversation's, else its default. The main agent archives its own session with `pi__sessions__session__archive`
(`archive-own.ts`): the tool marks the run (`ArchiveMarkDoc`), and once that run answered an `afterRun` hook's task
archives through `OwnAgent.archive`, which checks the agents' Move in the session (Editor) and archives as the server;
a memo written before the archive keeps the task a restore resumes from archiving again (target-api §9, "Archiving its
own session").

### Subagents on A

A subagent is a row of A's: its choices row (`pi.sessions.settings`: `name`, unique among the session's subagents not
archived (`addAgent` and a restore through `archiveAgent` refuse a name one of those holds), `forkedAt`, `reply`,
`tools`, beside model (main's, copied, where none was given: target §9, "Subagents") and location: the session's
registry, which the worker follows in `SessionSettings` and the reporter follows) written by `addAgent` (the agents'
tick Spawn) at the spawn, and its conversations row (`subagent` and `forked`, written with it; `archived`, written by
`archiveAgent` alone): A's own lists of its subagents (`subagents`, `archivedSubagents`) read those rows by `subagent`
and `archived`, so no page joins them with the registry, and the worker follows the archived ones' keys through `OwnAgent.archived`. A report updates a listed conversation's observed columns, never `archived`, and never removes the
main conversation's row or a registered subagent's (a whole report built before a registration or a move of main
included); the reporter sends nothing before the worker's settings are known. `setMain` refuses a subagent. The tools (behind code mode) and their
tasks are the subagents plugin's (target §9, "Subagents"), and so is their page: the summary chip and its list (`SubagentsBar`,
read from A's list as the page holds it, `useSessionAgent(session, ["subagents"])`: nothing once every subagent is
archived) and a subagent's tab (`SubagentPane`, its name and composer from its own `ConversationChoice`: its name,
model choice and whether it is archived, by key), the one way a subagent is viewed. The coding app's frame places them
and gives what it shows its opener (`OpenConversationProvider`, `useOpenConversation`: a subagent's tab); the session's
own view gives none, so it opens no subagent. `SessionLocation` takes the subagent's `conversation`.

A Stop (`stop.ts`, `stopConversation`) waits for the harness's parts (Durable's abort resumes the whole harness, and
another conversation's pending work would run before its tools are installed; a caller cancelled during that wait
starts nothing), then is a commit counting it in the conversation's `pi.sessions.stops` (`StopsDoc`), then Durable's
abort, then a commit keeping the people's typed messages it withdrew (the abort answers them once the run stopped) in
`pi.sessions.returns` (`ReturnsDoc`) for their senders' composers, all three in a context of its own with no deadline
(until done or the harness closes; the caller's context bounds only its wait), so a Stop call cancelled after the
abort's commit emptied the queue still writes the record. A Stop stops whatever runs when it lands: one that arrives
just after its run ended stops the next one, if any. A person's Stop (`AgentConversation.abort`), an archive's (the
subagents' follower, which then empties what stays queued, `emptyQueue`), a blocking compaction's Cancel and
`SessionControl.stop` go through it, so the subagents' carriers report a stop that ended several inputs once (target
§9, "Subagents"); the main agent's own `stop` of a subagent aborts directly, quieted.

### Reaching the worker

**`SessionAccess { session, callerKey }`** (declared by the base, served by the sessions plugin) answers `null` or
`{ agentThing, ticks }`: the caller's ticks on the session's own agent thing, each with what it gives (Send alone is
`["read", "send"]`). It reads only the World and the store, never the worker.

- **The route** (`src/server.ts` `admitRoute`) lets a person reach `Session({ session })` only while the answer is not
  `null`, followed live. The server's own holds pass; a worker never reaches another session's worker.
- **`callerKey` never comes from input.** Trusted admission code fills it (`callerKey(principal)`); a person asks only
  about themselves (`mayAsk`).
- **Worker objects admit with `admitBySessionAccess(Contract)`** (`/v1/worker`): a person is granted the contract's ticks that
  the answer carries; the session's own worker and the server get all (a method may still refuse them, as `submit`
  does). Name your contract's ticks like A's.

```ts
// sessions/contract.ts
ticks: {
	read: { gives: ["view", "entries", "image"] },
	send: { gives: ["submit", "withdraw"] },
	stop: { gives: ["abort"] },
},
// sessions/agent-conversation.ts (shortened)
host.serve(
	AgentConversation,
	({ conversation }, _principal, _admitted, self) => {
		const harness = self.registry(SessionHarness);
		// … the members (`view`, `entries`, `image`, `submit`, `withdraw`, `abort`), each opening the harness for its call
	},
	{ admit: admitBySessionAccess(AgentConversation) },
);
```

### Server code and a session

Server code acts on a session for others through `SessionControl { session }` (`/v1/sessions`,
`session-control.ts`), served on the session's worker for the server alone, which decided whom it acts for (a person's
own message and Stop go through `AgentConversation`, as the person):

- `send({ conversation?, text, author, entry?, requestId, whenBusy? })` puts an input in front of the agent (a
  widget's send, a webhook's news): `SessionHarness.submit`, waiting for the harness, the sender block from `author`.
- `answer({ conversation?, entries? })` reads the final answers among the conversation's newest `entries` entries (1 by
  default, at most 100; an entry is an input, an assistant message, a tool result or a system entry), oldest first,
  with whether it works, in one commit: never starting anything.
- `stop({ conversation? })` is a person's Stop (`stopConversation`: counted, people's queued messages kept for their
  composers) when a run is under way; `{ stopped: false }` and nothing waited for when none runs. Every Stop waits for
  the harness's parts first (`stop.ts`): Durable's abort resumes the whole harness, and another conversation's work
  would otherwise run before its tools are installed.

The main conversation when `conversation` is left out; every call is refused once the session's work ended. For
`send`, the author is the caller's decision: `{ kind: "plugin", plugin, name }` for the plugin's own news, a person
only where the plugin took them from their own signed-in call. `entry` places the input as the plugin's own entry
kind, drawn by its `entryRenderer` as that author's message (target §6, "Who sent an input"; recipes.md "I want to put
an input in front of a session's agent from server code"). Reach it as the server through `ServerRuntime`'s host:

```ts
// html-widgets/sends.ts: a widget's send, by the person whose signed-in frame sent it
await host.root(async (root) =>
	(await root.get(SessionControl, { session })).send({
		text: tag("widget-send", { widget, name, version: String(version) }, json), // its values and markup escaped
		author: { kind: "person", person: principal.person, name: principal.name },
		entry: { kind: WidgetSend.kind, data: { widget, name, version, json } },
		requestId: `${widget}:${requestId}`, // per widget: one widget's send never passes for another's
	}, root), ctx);
```

### Reports, the start pass

The worker reports through `OwnAgent { session }`, admitted for that worker only while the session is live in the
World; a denial (archived, removed) ends the worker, and a restored session's next worker resumes the work. A report is
fenced by the worker's `ctx.incarnation` (Chord's, never from the report) and a `seq` the server keeps
(`store.ts` `fence`); then `FactsPublisher` writes the session's World row facts if they changed. The worker stays up
while Durable has a task that can run or a sleep is armed. A's row is `pending` (its index column) while it reports a
conversation at work (`busy`), a task Durable can run (`active`, the harness's `wake().active`: also work outside a run,
such as a compaction asked by hand on an idle conversation or a background one that outlived its run) or a wake
(`wakeAt`). Whenever the runner changes, the start pass sweeps data of sessions with no A row and starts each pending
session (`SessionStart`), so such a compaction resumes after a restart without anyone opening the session (resumed, it
asks for its summary again). A session whose machine is gone is retried at every pass, as a busy one is. Other
plugins' server code lists sessions through a Selection of `SessionWorkspace` held as the server (the backup's
`LiveSessions`, target §9); nothing there starts a worker.

### Searching transcripts

`SessionSearch` (proposed `/v1/search`) finds committed message text, not titles. It returns the exact session,
conversation and entry ids, with a snippet and the session's current name and path. Search checks the Read tick
from `SessionAccess` before ranking and limiting the matches. It never opens a worker or restores a session.

Access and metadata are read anew on each search and rechecked for the sessions in the final results. The index
and access store are separate, so the response is not a single snapshot over concurrent writes to both.
The `/v1/search` contract is proposed under [ERNDL-1634 Session search](https://linear.app/earendil/issue/ERNDL-1634/session-search)
and pending Mario's decision.

The Search plugin registers **Search messages…** at page level. Only choosing it opens the results page and
starts searching. The command is available across apps when a plugin supplies `TranscriptEntryLink`
(`/v1/web/transcript`) through `Components`. Coding supplies the default. Search and the Inbox pass the session,
conversation and committed entry IDs and render their own links with the returned URL. The worker's history
search works independently of the page.

The optional `revealEntry` prop on `Transcript` uses the conversation's ordinary Read hold.
`ConversationModel.reveal` confirms the ID on a descending page and gets context on an ascending page,
with at most 34 and 33 records requested respectively. It uses the actual
preceding ID as the page boundary and merges the window into the live transcript. When the current Read hold already
has the ID, it can position the list without those reads. Opened at a message, the transcript offers controls to load
earlier and intervening history. The list positions and marks the rendered entry once per activation, opens a collapsed
input, and shows answer text normally grouped under Steps. Leaving cancels an outstanding read. Returning to an
unfinished activation resumes it. Back and reload can restore a committed scroll anchor from a bounded read around its
entry when that row is missing from the held window.
An anchor saved while an answer streamed resolves to the committed row when the loaded answers identify it uniquely.

#### The search index

`pi.search` indexes committed user and assistant text while a worker is open; it does not start workers. A worker
searches its own session's conversations through `SearchHistory` (`/v1/search`), which the context tools' `search`
(`pi.context`) answers from. The worker
(`plugins/search/worker.ts`, `catchUp`) reads each Durable page once per scan attempt and sends smaller batches.
An oversized message goes alone, intact. An interrupted scan discards the in-memory page and resumes from SQLite's
last acknowledged bookmark. A failed conversation does not block the others. Each wake gets one delayed retry without
keeping the worker busy; a second failure leaves the work pending until another transcript or settings change,
reconnect, or worker start.

FTS5's default tokenizer reads a run of Chinese characters as a single word. `splitCjk`
(`plugins/search/message-query.ts`) indexes Han, kana and Hangul characters individually and searches each term
as a phrase. Punctuation or whitespace between these characters gets its own token, so `压缩` matches `上下文压缩`
but skips `解压，缩小`. Searching for `压 缩` asks for the two characters separately. The index stores the split text and
removes the breaks from its excerpts; an index from before the split is upgraded in place when it opens
(`splitStoredText` in `plugins/search/database.ts`), so sessions nobody opens again stay searchable.

The index is derived data in `server/search.sqlite`, outside Radius backups. A live apply can reopen or upgrade a
compatible index, but a missing or incompatible one needs a server restart. Archiving keeps the indexed text. Permanent
removal uses `SessionRemoved` to purge it and write a marker rejecting late batches; an unavailable index makes the
cleanup retry with the agent thing's deletion hook. The index and things store do not share a transaction: power loss
can roll back an index cleanup that the things store recorded as done.

Durable and the index also recover independently. If a worker opens a conversation and finds the index bookmark
beyond Durable's recovered end, `SearchDatabase.trim` removes just the stale tail and fences old batches. This cannot
detect a lost tail whose entry IDs were already reused, or rows orphaned by loss of an entire conversation. Those
rows can still appear in search and collide with reused entry IDs.

If you manually remove `pi.search`, it no longer cleans up its index. Before reinstalling, if sessions might have
been permanently removed in the meantime, stop the server and remove the old index file and its SQLite sidecars.

### The transcript

**`AgentConversation { session, conversation }`** (`pi.sessions.agent-conversation`) on the worker,
served by the sessions plugin and drawn by the transcript plugin: `view` (Durable's conversation view, images as
references, mentions' expansions emptied, system messages without their text, which Session Info shows with Configure),
`entries(query)` (earlier pages, at most 100, the same way), `image(ref)` (bytes),
`submit({ parts, whenBusy, to?, requestId })` (words and mentions; `whenBusy`, how it reaches the agent while it works:
`steer`, at its next step, or `followUp`, once the run ended; `to`, chat mode's `people` or the default `agent`:
"Chat mode" below), `withdraw({ item })` (takes back a queued input, by its item id in
`pi.inbox`, through Durable's abort of a queued submission: `withdrawn`, or `gone` when the run already took it from the
queue), `returned` (followed state: the caller's queued messages Stops withdrew, live, from the conversation's
`ReturnsDoc`) and `take({ item })` (each taken back once), `abort()` (Stop), `compact({ instructions? })` (Configure:
Durable's manual compaction, started once the harness is ready and answered once it ended, as pi's `/compact`: refused
"Nothing to compact yet" when there was nothing to cut, and with the error when its summary failed (else the
transcript's marker would just go); one asked by hand at a time per conversation (a second meanwhile refused "A
compaction is already running"); the summary placed at once when idle, else at the run's next step;
`hand-compaction.ts`) and `cancelCompaction({ task })` (Stop: a running compaction by its task in `pi.live`'s
`compactions`, `compaction-cancel.ts`: a background or hand-asked one aborted alone (`abortTask`; the run goes on, a
waiting `compact` answers as for any aborted one), a blocking one, which its run waits for and which aborted alone would
fail the run, by stopping the conversation as Stop does (the run "Stopped", a hand-asked compaction with it); one no
longer listed is left as it ended; an automatic one cancelled may start again at the run's next step, as in pi). One
local object per conversation follows Durable's view and its `ReturnsDoc` once, however many people read them. A page's
holder built against another version of its contract gets `contract_mismatch` and reloads.

**Only its sender takes a queued input back** (`withdraw` checks the queued item's author against the caller, by
person: any of their sign-ins), never a holder of Stop: Stop withdraws every person's typed queued message at once,
each kept in the conversation's `ReturnsDoc` (`stop.ts`) until a composer of its sender's takes it back into the draft,
in queue order, on any device (`transcript/taken-back.ts`); the session's own agents' messages, plugins' inputs and a
widget's send stay queued for the next run (Durable's `onAbort: "keep"`); another session's agent's message is dropped
(its sender can send again). A person's own message is theirs alone. The session's own worker and
the server are refused, as for `submit`.

**Entries** are Durable's: committed entries never change, so the page merges each view into Durable's
`ConversationTranscript` (`conversation-model.ts`), which only grows and loads earlier pages and gaps through
`entries`; a page or a gap that fails to load says so with Retry and asks no more until it is pressed (the list asks
for earlier entries at every scroll frame), and so does a watch of the view that failed. Losing Read is not a load
failure: the hold shows the conversation as unavailable. A watch that gets `forbidden` waits for a new view. An earlier
page or gap refused for the same reason can load again once Read returns, without an error report or Retry.
The feed's `view` is `unknown` on the wire: cast it to `ConversationView | null` (`/v1/web`, with
`EntryRecord`); it holds a window of the newest 50 to 100 entries. Rows are built from the entries only when they
change, never per token; the streaming answer and queued
inputs are a live tail. An exact message or saved committed scroll anchor outside the loaded entries uses a bounded
read around the entry. The gaps left by these reads wait for **Load more**, including when the exact address is left.
Placing a message does not pull in earlier pages. Scrolling near the loaded start or pressing **Load earlier messages** does. Another plugin draws its own entry kind with `entryRenderer(self, Entry, Render)` and its tool's
card with `toolCard(self, name, card)`; a drawn input of its kind (placed by the harness with its author) is a message
by that author, the renderer drawing its body (`rows/entry-row.tsx`, `DrawnBody`; queued in `rows/live-rows.tsx`).

**The rows** (`rows.ts`): an answer's text is an `answer` row (Elanor's Markdown, `answer-markdown.tsx`, its foot once
final; the files, people and things it names drawn as their chips, target-api §18 "An answer's mentions"; GitHub's
HTML drawn, `githubTags`, a picture a link to it, `imageLinks`); a run of the
agent's work between two texts, its tool calls and every answer's thinking, is one `activity` row, the run's line on Elanor's
`Ticker` (`rows/activity-row.tsx`, Max's [Ticker](https://radius.earendil.com/artifact/01m8rx7vrqfsrsr1tawmy7khx1)
spec): while the agent works each step rolls in as it happens, a braille comet (pi's terminal loader, the `WorkingMark` token, `rows/working-mark.tsx`) starting the line in
the place of the steps' icons (a stand-in for the design's sign of a working agent), the newest in the present tense from its card
(`running`, else `describe`; `call-words.tsx`), the newest thought below the line (`Ticker.Detail`); once over, a
summary from the cards' `summary` ("Thought" for a run of only thinking, "used web_fetch 3 times" for a tool without a
summary) with its step count and the run's time. Its steps are never rows: inside a session area (`useSessionSide`)
the line is a button with a chevron that shows the run in the steps view (`StepsPane`, `steps-view.tsx` on the Timeline
stand-in, `stand-ins/timeline.tsx`; on a phone in a sheet over the transcript instead, `steps-sheet.tsx`, one per
transcript outside its rows; its open steps: the one pressed, else the newest call going on, until the reader's own
open or close) at the step in front, the run named by its first step (`stepId`), never by its
row's key, which follows the row before it; the line keeps its pressed look while its area's view shows its run
(`steps-shown.ts`, a page slot per session in which each steps view keeps its own entry with its area's key,
`SessionSide.area`, so closing one view leaves another's line pressed and two areas showing different runs each press
only their own line; a line reads only whether its own run shows in its area). The view finds the run in the rows it
builds as the transcript does, from the same model (`ConversationModels`), with the streaming answer's steps while the run goes on
(`streaming-steps.ts`); a run the loaded entries don't hold shows what to press, while the feed loads, without Read
or when it failed the view says that instead (`conversation-hold.ts`, the transcript's and the composer's hold too). What a turn's calls made for the reader
is a `results` row (each card's `result`, `rows/results-row.tsx`): after the turn's answer once the turn is over, under
a quiet heading in the cards' summary words ("Showed 2 things", `activityWords` as a run's line; from four results on
they start folded, the heading a button opening them, no card mounted while closed), a settled script's
calls' results among them at the script's place (`resultPlacement`; a card reads what such a call acted on from its
tool's `subject`, its arguments being the request), or in place right
after its call (no heading), the run's line split around it, live while the call runs (the line before it goes on
until the call is over, `goingIndex`; target-api §18, "Tool cards").
The streaming answer's row comes with its first words that show: a code fence's opening line or a table's header row,
which the Markdown holds back while it is written, adds no empty row (`tailRows`). A code block still being
written has its colors line by line (`code-growing.ts`): each finished line is colored once, going on from where the grammar
stood, the line being written with each word (one over 400 letters as it ends), so a word costs its line however long the
code is, and what stands there stays as the block settles. While its grammar is on its way, a moment at the first code of a rare language, its words wait unseen. Code that shows is
always colored, also in a hard flick, and code more than ten to thirteen views away is plain text (`code-ahead.ts`): every
colored word is an element, and tens of thousands of them are dear whenever the browser styles the page anew.
React draws the code in pieces of 32 lines
(`answer-code.tsx`); their colors are found in the background as the code is drawn, kept as ready HTML with few spans,
and put in and taken out past React, the nearest first, a few hundred words in a frame, but all a frame can show before
it paints. Ten views, as Safari scrolls on over what is painted while the page is busy. No size changes. A piece a selection ends in keeps its colors until that moves on; one still plain takes them under the
selection, as Find can bring up code from far away. An answer of only thinking
has no answer row: its run's line reports it shown (`answeredAt`), as the read mark counts it an answer. Where the conversation changed, a `marker` row
(Elanor's `Marker`): between rules for the context (compacted, handed off, begun anew), at the start for a stop.
A `pi.reset` entry with a note marks “Context handed off”, one without it “New context” (`rows/marker-row.tsx`).
The transcript never prints the note or a compaction summary. A completed compaction's or a handoff's marker is
itself a button, its words and a chevron, as a run's line is (`useOpenContext`, `steps-sheet.tsx`): in a session with
tabs it opens the committed text in a read-only tab, on a phone in a sheet over the transcript, as the steps view opens.
A live "Compacting context…" and an empty reset have no press. Each tab names the original
conversation and entry in its address, not the current main conversation or the tool call. Opening the same entry
again focuses its tab. The title uses the entry id (unique across the session, not a count of summaries) to tell
tabs apart without loading their contents. The tab takes the text from the entries the transcript already holds (the
page's model of that conversation), so opening it from its marker asks the worker for nothing; only an entry no model
holds (a tab restored after a reload, one further back than the loaded pages) is read, just that entry, with the
conversation's Read tick.
A picture in a message or a call's result opens the transcript's picture viewer (Elanor's `ImageViewer`,
`picture-viewer.tsx`; one per transcript and per steps view, outside the rows) as a sheet, so Back closes it; it steps
through that message's or result's pictures, also those its grid counts instead of showing. A picture whose bytes
failed says so on its cell, with Retry. A press on a picture is a quick look everywhere, a picture file's chip among them (its type's `look`, target-api §18 "Where a click goes": the files plugin's sheet, its Open in tab where the chip opens otherwise); a file's other way is its chip. A
result's pictures that are its card's file (`ToolCard.file`: a read of a picture) carry the file's path, so the viewer
saves them under its name and offers Open in tab, which closes the sheet first and then opens the file as its chip
would, once the conversation's path reader found it (`path-mentions.ts`); opened while the sheet is open, on a phone
the steps view leaves as the File pane shows and its sheet's close takes the page back over the move. The steps view
reads paths as the transcript does (a path reader, `KnownMentions` and `PathMentions` of its own), so a step whose
card names its file opens with the file's chip (`call-parts.tsx`, `StepFile`).

**How much of a turn shows is the reader's** (a personal preference):
`DetailLevel` (`transcript/detail.ts`, `pi.transcript.detail`, 1 to 4, default 2), declared by the transcript's server
facet and edited in the person's own modal route (`detail-picker.tsx`); `committedRows` and `tailRows` take it. 1: only
the turn's answer and its results (in-place ones join those after the answer); its notes (texts calls follow: `note` steps), thinking and calls
on one line per turn, and the answer being written has no row (it may still turn out to be a note) until it is
committed. 2: as described above. 3: each answer's thinking a closed `thought` row of its own
(`rows/thought-row.tsx`), only runs of calls on lines. 4: thinking open, and each call a `step` row of its own
(`rows/step-row.tsx`, a one-item Ticker, pressed it shows the call in the steps view); no lines but the one waiting
for a run's first step. The steps view builds its rows as at 2 (at 1 as at 1) and finds the run holding the step it
was given, so a run shows whole, its thinking among its calls, at every level; a run further back than the loaded
entries (its address opened again after a reload) offers Load earlier, and once the conversation's start is loaded and
no run holds the step, it says the run isn't there. Live thinking stays on the run's line at every level until its answer is committed.

A run's line and a compaction's marker are each one element from their live start to their committed end (Elanor: else
the line doesn't roll and the end isn't announced): both are keyed by the row before them (`afterKey`), so the live
tail's `working` row ("Working…" before the first step, a thought streaming) and `compacting` row ("Compacting
context…", with its task) carry the key their committed row takes. A running compaction's marker has one control for a
reader with Stop, "· Cancel" (Elanor's `Marker.Action`, named "Cancel compaction"; Max's Marker spec), which calls
`cancelCompaction` with its row's task: the marker goes with nothing in its place (a blocking one's run shows
"Stopped"); one that ended meanwhile shows "Context compacted" only when it placed a summary, one that failed or had
nothing to cut just goes; a failure of the cancel is said above the composer's field, as a Stop's. While the agent works, the last committed activity is its run's
line (`goingRow`,
`RunState`): `going`, showing the streaming answer's steps before its text itself, until that answer has words, which
end the run (`answered`: quiet, its summary); a run ended by an answer of only thinking stays settled. The line rolls
only for what its element saw happen: a conversation opened again mounts every line at its newest item. Ticker and
Marker announce themselves (a run's line as it starts and ends, a compaction as it starts and ends), so the transcript
is a named region, never a live region (`role="log"` would have them read twice).

**Written in, kept room, an answer in its place** (Max's [Text reveal](https://radius.earendil.com/artifact/01m8rftzv7f6y8d4qr0y7sg74s)
and Ticker specs): text that arrives while the reader watches, the streaming answer, an answer committed whole at the
end, the newest thought below a running line (plain words: `thoughtWords` takes Markdown's markers and blank lines
out), is written in letter by letter, painted over what React rendered with no render of its own, so a token still
renders only the component showing its text: a thought by Elanor's `TextReveal` (`written-in.tsx`), an answer by
`answer-reveal.ts`, which reads only the parts of it that still wait. Each text's handle is kept by its key for the shown conversation (`reveals.ts`, `Reveals`: `answerKey`, `thoughtId`), so a row drawn again goes
on where it was; texts there as the transcript opened (`openedTexts`) start from what shows, and history has no
handle: it shows at once. An answer's foot fades in after the last letter appears. With reduced motion, text appears
as it arrives and the foot appears without a fade once the answer is complete.
The list holds no room at its end: a row that gets shorter brings the rows below it up. A running
line's thought keeps its room while the run goes on (it only grows, within its own few lines:
`rows/activity-row.tsx`, `onlyGrows`), so a shorter thought after a longer one moves nothing below; the room goes with
the thought once the run is over. Room held at the list's end for every row that shrank (a call's output folding, a
card settling) would stand as blank below the rows for the rest of the turn. A turn's answer with nothing before it (`alone`, the key of the line it replaces:
`tailRows`, `inPlaceOf` in `committedRows`) stands where its "Working…" line waited, at least its 40 px with its first
line in their middle; arriving while that line was on screen it fades in over a copy of the line fading out
(`in-place.ts`, `WaitingLines`: the line shows itself there, the answer copies its element as it mounts).

**The list** (`list/plain-list.tsx`, Max's [Transcript](https://radius.earendil.com/artifact/01m987bf1afxj88zqbbexn6k25)
spec): a fade at its top (rows scrolling up fade out under it; the column starts its height lower), its rows 16px
apart (8px above and below each) in the conversation's column (`column.module.css`: at most 832px with its padding,
32px at each side in a view wider than 42rem, 12px in a narrower one), and over its lower edge the to-end button, an
Elanor `IconButton` (secondary, "Scroll to the end"), always mounted so it fades and scales in and out
(`[data-transcript-to-end][data-shown]` while it shows, out of the tab order while hidden). It shows while the reader
scrolled away from the end; a press glides to the end (`list/glide.ts`: from at most one height before it, in
`movement.scroll`'s time, at once under reduced motion), keeps the focus where it was, and the button stays for a press
and a release once there. A press on the rows, or the button fading out while it has the focus, focuses the
scroller, so the scrolling keys scroll it; it is no control and shows no outline. The browser takes End to
the end it saw at the key press. Landing there follows the answer even if it has grown since. The to-end
button stands outside the scroller: a vertical wheel turn over it goes to the list too (`list/gesture.ts`).
Every row drawn is plain DOM, laid out by the browser; no row is placed by hand, and no height is estimated. A row is
laid out whole as it is drawn; from the next frame on (`data-seen`) it is skipped while off screen
(`content-visibility: auto`) at the height the browser remembered from that layout (`contain-intrinsic-block-size: auto
0px`), and the browser's scroll anchoring keeps the reader's row where rows come above it. A selection, find in page and
copy see every row drawn: a selection dragged past the list's edge keeps every row it spans. The list sets an absolute
scroll position only to follow the end, keep a row, glide to the end, reveal a message or restore on Back, never under
the reader's gesture (a finger or the mouse down, a fling's, wheel's or key's scroll still going). What is drawn: a conversation opens with its
newest 30 rows (`KEEP_ROWS`), however many its model holds; within three viewports of the top (ten in Safari) the list draws 10 more
rows above (`STEP_ROWS`: one row can be screens high, and each step moves the scroll bar; after eight steps with no scroll between them each is twice the one before, short of React's limit of nested commits), from the model, and once every
row it holds is drawn asks for an earlier page, which is drawn 10 rows at a time too. Back at the end and at rest, a
conversation drawn past 100 rows (`TRIM_PAST`) goes back to its newest 30, never cutting a row a selection holds (the
rows' data stays in the model). In Safari during a run, a long wheel gesture can keep the list from drawing above
the reader for seconds. After a quarter of a second of quiet, it draws ahead up to 30 viewports, two rows per frame
(`STOCK_VIEWS`, `STOCK_STEP`), checking for new input before each step. While following the end it stocks at most
150 rows and trims back to 150 past 220. This extra work skips addressed visits. The top edge says earlier messages
are loading while rows above wait to be drawn. A gap loads once it is within a viewport of the viewport (`list/near.ts`). The first
row (the edge) is never the row kept (`overflow-anchor: none` on it, and on a run's or compaction's row right after it
or after a gap, whose key follows the row before it, so it is drawn anew as a page arrives there): it stays first as an earlier page arrives below it, and a reader kept by it would be
carried page by page to the conversation's start. Chromium keeps no row at the scroller's first pixel, so there nothing
is asked for: the list steps a pixel down first, once no finger is down. The next earlier page is asked for once fewer
than 30 rows are left above the drawn ones, so a fast flick finds it there. In Safari the list doesn't count on scroll
anchoring: before 27 it has none, and from 27 on it keeps no row while a flick glides, and a finger caught on a glide, of
which the page hears nothing, puts back the position from before it, which threw the reader up by every step drawn above.
Safari also drops a scroll position written while its scroll moves (iOS stops the fling; macOS draws it for a frame and goes on
from where it was). The browser's anchoring is off on the scroller. Instead the list stands on its end
(`flex-direction: column-reverse`, zero at the end, negative above; `list/edges.ts`). An earlier page or a
message folding above the reader moves nothing, even mid-flick. During a run, until the last letter shows
and the answer's foot is drawn (`growing`), a reader leaving the end holds that end. If new lines below
move the reader's row up by 20 px, the list takes 20 px off the column's lower margin: the row stays
put and the new lines are reachable at positive positions. It subtracts the reader's own scroll from
the measurement. The column keeps its natural height: a newly drawn card above can still fold before
the next frame. The list tells Back the new end in pixels (`data-scroll-end` on a list marked
`data-follows-end`); zero alone needn't mean the reader wants to follow. The margin goes at rest at
the end, or at rest after the run. There is no scroll write to draw history under a finger.

Where the browser needs the fallback but cannot actually scroll past zero (`scrollsPastZero`), the list
turns to stand on its top while a run goes on. Rows above wait for rest, except when an upward wheel
keeps asking at the loaded top for 700 ms. There, once the rubber band is over and the scroll is still at
zero, the list draws up to 30 rows and scrolls by how far the reader's row moved (`scrollBy`, so WebKit
sends its scrolling thread the difference, not an old absolute position). A finger never takes this step.
A text that starts to appear outside a run doesn't turn the list (`written-in.tsx`).
A finger's scroll rests there at its `scrollend`, which waits also for a finger that caught the glide. A trackpad's
rests after the last wheel or scroll event and two quiet frames, never while pulled past the top or just because it
bounced back (`list/gesture.ts`). The list turns at rest, a flex container on both sides (`data-turns`: a changed
`display` has WebKit build every row anew). The steps due at rest are committed together with one write to
put the reader back, before the next wheel event can intervene (`list/keep-row.ts`). Further steps drawn ahead
keep measuring from the same row so that rounding each write doesn't add up to a drift. A compaction's scroll anchor
follows its entry, not its render key. A run's names its last step and the entry it came from: two answers can
use the same tool call id. An earlier page changing the render key leaves the list cut at the same row.
Back draws from 10 rows above the row the chrome asks for to the end,
each laid out whole as it is drawn, before the frame paints. A row is marked seen two frames after it mounts (the
browser remembers a height only from a frame it laid out), and not in a pane hidden from its start until it shows. A
seen row is skipped only where the browser anchors and widens a row's clip (`overflow-clip-margin`, not in Safari):
skipping contains its paint, on screen too, so it is the containing block of a `position: fixed` inside it and clips
what it paints more than the clip margin outside its box (a finger target hanging past the row stays inside it), which
a tool card drawn in a row has to keep in mind. The top edge is always drawn: while rows above the drawn ones wait, it
says there is more (`list/rows-above.ts`), and its going would move a reader at the top, where no scroll position is
left to keep them by.

**A long answer in parts** (`answer-parts.ts`): an answer stays one row with one `[data-transcript-markdown]` that holds
its whole text, as published plugins count on it (`test/published-plugins.test.tsx`). From some 30 lines on, as wide as a
phone's, its Markdown blocks stand in several elements there, each of some 800 px at most unless one block is taller. While
it is written only the last one changes. The cut depends only on the blocks before it, so nothing is drawn anew once all of
it is there. Elanor's Prose and plugins space the blocks by what stands beside each: a part begins with an empty element
like the block above it, never drawn, so those rules hold from part to part.

**Drawing inside a row.** In Safari, on phones too, the list asks WebKit to paint short groups of rows as
separate layers. It paints one of those whole as soon as the first pixel is needed. A long layer gets tiles
instead, and a flick can outrun them. Even a single loose row can put the whole scroller back on tiles, so
the column, its groups, the top edge and even rows being written all have a layer. WebKit stops looking
for loose rows after 200 children, so the groups come in bundles (`list/row-groups.ts`). Rows stay
direct children of the column, so a plugin can walk from one to the next. Only the paint groups are
in its shadow root, with one slot per row (`list/row-sheets.ts`). An element a plugin adds to the
column, like the starters in an empty chat, gets a slot too but doesn't count as a row. Assign a slot once, **before** it
joins the shadow root: even a single assignment afterwards can make WebKit rebuild the column and
reset its scroll position. Only where a new slot failed to take its row is its assignment retried.
A group that grows too tall gives its rows separate layers without moving
them or changing layers under a selection. Nothing clips the
buttons' touch targets or focus rings. The layers (`will-change: opacity`) let a plugin's fixed part
count from the window. A layer can put that part behind a later row. For a dialog or menu opened
inside the row, the layers above it go until it closes (`list/row-popups.ts`). For a popup of your
own, put the trigger in the row and the popup outside it with
`Menu.Portal` or `Popover.Portal` from `/v1/web` ([page.md](page.md), "Commands and keys").

A settled row the transcript marks safe to set aside (`mayRest`), far from the reader, keeps its measured
height and searchable text but lets go of its elements. A long answer's parts do so one by one, its own row never
(`useFarAway`); each has a layer of its own, and so has its foot. Not a tool card or gap, nor a row with focus,
a selection, an open fold or a block scrolled sideways. And nothing of a plugin's: no entry of a renderer or tool's card,
no row with a part a plugin replaced (`AnswerFoot`, `RunLine`, `SenderLine`) or filled (`MessageFoot`), no row or part
holding the chip of a plugin's mention type or an element somebody else put there (`list/plugin-parts.ts`,
`test/far-rows.test.tsx`). The list puts the elements back ahead of the
reader and keeps them through the flick. At rest it keeps ten views ready on either side. A selection
brings the elements back too, a hit of Find where Find put it; a Tab those of the next one its way that has a
control; another width or text size all of them, to be measured anew. The list sets the height **before** the elements
go and keeps it through their return until the scroll rests. Even one shorter layout can move the reader.

Changes to the edge fades of wide code, tables and formulas wait for 350 ms of quiet after a scroll,
then take effect one per frame (`row-effects.ts`). A long code block has a layer for each piece;
its corners and edge fades are narrow strips, not a mask the height of the whole block.

**Components** (the transcript's tokens, `/v1/web/transcript`, swappable one by one):
- `Transcript { session, conversation, revealEntry?, onShown?, onQuote? }`: the rows only. No Read: it says so. The reader's own
  queued messages (with Send) have Edit and Cancel (`rows/live-rows.tsx` `OwnQueued`): small dimmed icons under the
  bubble at the footer line's start (Elanor's `Message.Actions` in `Message.Footer`), as an answer's Copy and Quote, at
  every width. Both call `withdraw`; Edit then puts the message's words and mentions back into the composer's draft
  (`DraftStore.takenBack`: before what is written there, the focus in the field), Cancel drops it. One the run
  already took (`gone`) stays as it is, and the composer says so above the field.
- `RunLine { session, conversation, run, root, children }` (`rows/run-row.tsx`): around each run's line, its `children`;
  built in it draws them. A plugin's draws the run its own way from `run` (`run-source.ts`: its steps as plain values,
  live, a step's object the same while nothing of it changes); nothing of the run is read until it asks, so the built-in
  line pays nothing. Its `root` does for the plugin's element what the built-in line does for its own: an answer of only
  thinking reported shown, the waiting line an answer takes the place of.
- `MessageFoot { session, conversation, entry, author }` (`rows/user-row.tsx`, `Foot`): below the bubble of every stored
  message, a drawn input's and a chat message's too, never a queued or handed one's. `author` is the entry's own
  (`inputAuthor`, a chat message's person), none for a `pi.user` or another plugin's kind. Nothing is built in, and
  without a plugin's no element is there.
- `RunHead { session, conversation, after }` (`rows/run-head-row.tsx`): a row above each run, from the agent's first row
  after a message to it (also one it takes while it works), a reset or handoff, or a final answer (`withRunHeads` in
  `rows.ts`, over the committed rows and the live tail alike); a chat message begins none, and what goes on after a
  stopped or failed answer is the same run. Keyed by the entry it follows (`head:<entry>`): the row stays as the live run is committed and as earlier pages load, and Back finds it by
  that entry. Nothing is built in, and without a plugin's the list has no such row.
- `SessionComposer { session, conversation, ref? }`: the field wired to `submit` and `abort`, `ModelPicker` over its
  conversation's choice (`ConversationChoice`) in its footer (the ghost look; plain text without Configure on A), and
  `check` over the mentions plugin's `Mentions` (held beside the feed: the same worker, never a start of its own).
  It mounts once the feed's Send is known, so what it reads first (the choice, the models offered: both on the server)
  is held ahead by whatever knows the conversation sooner (`preHoldSessionComposer(preHold, session, conversation)`,
  `/v1/web/transcript`): the session screens once they know the main conversation, a session row's press in the coding
  rail.
  For a reader with Configure on the feed, a send whose said text is `/compact [instructions]` compacts the context
  instead (`compact-command.ts`; pi's built-in command: never a message, and a prompt template named `compact` is left
  out, `COMPACT_COMMAND`); the `/` list offers it as a command (`compact-completion.tsx`), and the command menu's
  Compact context… (`menu-commands.tsx`) asks for the instructions as its query. A refusal ("Nothing to compact yet")
  is said above the field: a `/compact` send's as any refused send's, the menu's as a refused model pick's. Without Configure the text goes to the
  agent as typed. The transcript's "Compacting context…" marker shows the compaction from its start.
  Renders nothing without Send, and nothing while A or the choice loads; a refused or failed A or choice says so where
  the composer goes. A pick and a send go out at once, unordered: a send right after a pick may go to the previous
  model. No model to answer is said above the field, Elanor's warning `Notice` in the composer's `header`, announced
  only when it starts while the person watches: none offered here, or the chosen model not offered (`useModelNotice`,
  the providers' words), or none chosen while some is offered ("No model is chosen", the transcript's); with Choose
  model (it opens the footer's picker) for a reader with Configure while some model is offered, which on a touch screen
  takes the focus out of the text first (the keyboard goes down, the footer and its picker come back), the picker
  opening as a tap opens it, its search not focused. So is an archived subagent's "Sending restores this subagent" to a
  reader with Archive (whose send calls `archiveAgent` first; without Archive, no composer there), and the models' hold
  refused or failed, its words. At the footer's end the machine icon, when shown, sits immediately before the
  conversation's figures (`ConversationFigures`, `figures.tsx`). The figures are always there, in tertiary text with
  tabular figures, 16px apart (8px in a narrow composer): how full the context is (Elanor's `Meter`, 48px, 32px narrow,
  grey until it warns, and "9.3K/128K" against the chosen model's `contextWindow`; a narrow composer leaves "/128K"
  out), the newest request's cache hit rate ("CH 99%") and what the session cost (its main conversation's and every
  subagent's, archived ones too): cents through $99.99 ("<$0.01", "$12.40"), whole dollars once the cents round to
  $100, compact from $1,000 ("$1.2K" in English). Empty before the first answer ("0/128K", "CH –", "$0.00"), a
  skeleton while one loads (and while the view isn't current: a failed one, which the transcript says; the cost's
  until the worker counted every conversation, "–" where its hold was refused or failed, the popover saying why). Each opens an
  Elanor `Popover` with the figure in detail (a bar of its parts, a row per part). The context's and the cache's are
  derived on the page from committed state only (`conversation-figures.ts`), so they render once per commit, never per
  token: the context's size as Durable's `estimateContext` measures it (the newest answer's `usage` after the newest
  compaction, plus pi-ai's estimate of what came after it, counted on the page, a mention's emptied expansion and the
  emptied system prompt as the size they held; "–" while that answer is further back than the loaded entries: the size
  waits for the reader's earlier pages, never counts the loaded part as all of it), the cache split from the newest
  answer's `usage` (also across a compaction), the conversation's rate from its ledger `docs["pi.usage"]` (Durable's `UsageState`), summed once per
  ledger. The cost is the session's, from its worker: `SessionSpend` (the sessions plugin's, `sessions/spend.ts`)
  serves each conversation the settings name with its spend by kind and its newest answer that sent a prompt (by entry
  id: Durable's ids rise across the session), read off the views the reporter already observes (one observer per
  conversation; the ledger summed only when Durable gives a new one; the entries a commit appended counted too, also
  those it spliced out of the window), read back to the newest answer where a new worker's first view held none and
  didn't start the transcript (at most ten pages of 50: none found there, or the read failing, is `"unknown"`, and the
  session's newest answer shows "–" until that conversation answers again), and `null` until every one is known, so a page never holds a subagent's transcript
  for it and never shows a partial sum. The cost figure alone holds it (`CostFigure`), so a subagent's response renders
  none of the other figures. Its popover shows the session by kind with the newest answer's cost, then "By agent":
  "Session" (pressed while the session shows), then main, then the costliest, those that spent nothing left out,
  scrolling past eight and a half rows; a press on an agent shows only its cost and its newest answer's, "Session" the
  session's again. The context's split into system prompt and tools needs estimates only the worker can make (the
  prompt sections and tool definitions a request sends): not shown.
- `Composer`: the field alone, its parts from `ComposerParts` (buttons beside Send and below, chips in a centred row
  under its frame, `below`, completions at their triggers; target §18). `send(parts, whenBusy, ctx, files?)` says how the message reaches an agent that works: Send and
  Enter steer (taken at its next step), Alt+Enter queues it until the run ended (`followUp`); in a session
  (`where.session`) a right click or a long press on Send opens its menu (`send-menu.tsx`, Max's Composer spec), Steer
  and Queue with their keys, just above Send. Its `draft` key (`<session>/<conversation>`) keeps the draft per person
  and device across page loads: its words are the transcript's stored page slot `draft` (`draft.ts`, `evict: "last"`: a
  full storage gives up every layout and width before them), the failure, the sends put back and the send count a page
  slot beside it; a stored draft the chips' schema refuses (an older shape) is dropped, and storage that can't keep the
  words (refused, or full even then) shows "This draft can't be saved on this device". `header` is what the placing view
  shows above the field, in Elanor's `Composer.Header` before the composer's own notices (its notices among it, Elanor's
  `Notice`s; the placing view memoizes it); `notice` an event with a × after it. Its handle's `fill(text)` replaces the
  draft's whole value (`DraftStore.edit`), the caret at its end, focused but on a touch screen: a prompt the onboarding
  tour puts in the box for the person to send. It fills its place;
  `--transcript-composer-hang: 1` there hangs its field out by its text inset (Elanor's `--composer-hang`), so its text
  and the footer's line up with the content around it (`composer.module.css`). With the field focused on a device worked
  by touch alone and the on-screen keyboard up (the viewport shorter by it, `keyboard.ts`: Android's Back puts the
  keyboard down and leaves the focus in the field) the footer hides, but for the parts' buttons in it, which are pressed while
  writing. A press of a control inside the composer (a part's button, a notice's ×, Retry or action, a control in
  `header`) keeps the focus in the text, so the keyboard stays up and nothing moves under the tap (a notice's text still
  selects with the mouse); the footer comes back at once when the field loses the focus or the keyboard goes down. Files from the browser (pasted,
  dropped, picked with Attach) go in through the first `attach` part (`attachers.tsx`; the files plugin's uploads into
  the session's uploads folder on the conversation's machine): each an upload chip at the caret at once, uploading at
  once (`uploads.ts`: how each goes is data in a page slot per draft beside the draft's, so an upload goes on while the
  composer is away and lands into the draft), its mention in place once landed; files over 25 MB left out and failures
  said above the field (`upload-notices.tsx`); a send holding a failed upload sends nothing, one holding uploads under
  way leaves the field and goes once they landed (one failing puts it back where it was sent, without taking the focus);
  one holding an upload the code before a plugin reload started sends nothing and says to wait or remove it; while a
  send waits on its files, an information notice above the field says so with how far they went. Outside a session (the
  coding app's start screen; the composer takes every slot there too), files are held instead (`DraftUploads.hold`):
  pending chips with their name and size, nothing uploaded while the place or location may change. Every send there
  gives the host's `send` a fourth argument, `handOver` (`HandOver`): the host makes the session and hands the message
  over to it, and from then on the page sends it (`handed-sends.tsx`, a page hold, so the send goes on when the
  composer goes), whatever shows; a refusal before the handover puts the message back with its files held again. A
  handed send waits for the session's main conversation (the session's own hold, from the server), then belongs to
  that conversation's draft: its held files go over into that draft's uploads (`Deferred.handOver`,
  `DraftUploads.adopt`) and upload through the `attach` parts the page renders at the session while its worker starts,
  their progress, failures and Retry that draft's; the message shows in that conversation's transcript while on its
  way (a `handed` tail row, faded, "Uploading files…" then "Sending…"; while the conversation still loads, in the
  list's own layout under the start's edge), and is submitted once its files landed and the conversation is held with
  Send; a failure puts it back into that conversation's draft with why (back into the composer it came from while the
  main conversation isn't known: the session gone, its hold failed). The session's composer sends what the person
  writes meanwhile once every message handed into its conversation settled (`handedOut`): the two never race for the
  worker. A failed upload or held file the code before a plugin reload had says to attach it again (no Retry: that code
  never had the file); a handed send under way when the transcript plugin's code is replaced comes back not sent, once
  its files settled (into the start screen's draft with those words while they were still held there). The notices and the waiting line are read from the draft's data by the
  running code, against its own jobs. Upload chips are never stored (`draft.ts`: while a draft holds one, the draft as
  the composer holds it is page state beside the stored words), so a page load drops them.
- `TranscriptColumn`: the conversation's column (`column.tsx`, `column.module.css`, Max's Transcript spec, "Column"),
  where the rows, the transcript's own lines and the dock stand, and what another plugin lines up with them (the coding
  app's start composer): at most 832px, padded 32px in a view wider than 42rem and 12px in a narrower one (a named
  container, the conversation's view), so all share their keylines. In a wide one it sets
  `--transcript-composer-hang`, so a composer's text stands on the keylines, the frame 16px past them, and
  `--transcript-composer-hang-inset`, the 16px written out once, by which what stands beside the composer hangs with it
  (the subagents' bar, the start composer's first-login card); in a narrow one the frame stands on the column's edges
  and the footer's texts 2px inside it. 42rem, not Max's 40rem: Elanor's footer goes narrow at a 40rem panel, which a
  hung panel is at a 42rem view. What reaches past a row's text in the column (a run line's fill, a touch target)
  stays within its padding (`--transcript-column-padding`): the list never scrolls sideways.
- `TranscriptDock`: the area below the transcript's list that holds what a conversation's view shows there (the
  subagents' bar, the composer; `dock.tsx`, `dock.module.css`, Max's Transcript spec, "Dock"), in the conversation's
  column. Its foot is the room below the composer to the window's bottom edge: 16px (24px in a narrow view on a touch
  screen), or the bottom safe area an app's host gives and 6px where that is more, the composer's own 6px below it
  included; none with the on-screen keyboard up, the field then 6px above it. It carries the chrome's
  `data-main-foot`, so the chrome's main area and the coding app's session frame leave out their own bottom padding
  below it.
- `AttachDrop { to, children }`: the conversation's view (transcript and composer) as a drop zone for files, its scrim
  shown while files are dragged over and the composer `to` names can attach; the session's own view and the coding
  app's frame wrap their conversation in it, the start screen its block (`attach-drop.tsx`).

**The folder picker** (`LocationPicker`, target §18; its words `LocationWords`): one component wherever a machine and
folder are chosen, the start screen (`look="phrase"`: the folder's path below the home, "at <machine>" after it off This device,
"~/code/webshop" or "~/code/webshop at build-box", its full path in a tooltip and the words' description; picked for one session's make only: a pick never changes
the Defaults it starts from), a project's make step, the session defaults' rows
and where backups go (settings rows). The start screen and the session defaults pick a `LocationChoice`
(`takes: "choice"`): the location page offers "Scratch folder" first on the machine shown, and the words say
"Scratch folder" ("a scratch folder" in a phrase, "on build-box" after it off This device; `null` one on This device);
the place's own location (`preset`: the start screen's project folder; for a session's moves the nearest defaults'
folder, `location-preset.ts`) comes first in a group of its own, the way back to it; a project's folder, where backups go and
a session's move pick folders only. A move's dialog offers no folder where the destination's default is a scratch
folder (`follow-folder.ts`). A press opens the command menu (the commands plugin's `useOpenCommandMenu`) on
the location page, the one Change location… and Change default location… answer: the machine a chip in the menu's
field (`useCommandMenuChip`; Backspace in the empty field takes it away and the page lists the machines), its home,
Recent, Browse… and the other machines below an empty query; words search the machine's folders below the base
folder (`Files.search` with `only: "folders"`), a path typed (`~/code/`, a full one, a relative one read in the base)
lists that folder's subfolders (`Files.complete`) under "Use <path>" (a path the machine says isn't there,
`Files.nearestFolder`, asked only for a person with Use on it: after them "Create <path>", its hint how many folders
it makes past one, its pick making them, `Files.makeFolder`), and Tab on a folder (`onContinue`) types its path to go
into it, as Browse… does for the current folder. While the next search or listing of the same folder runs, the last
answer stays visible but disabled, including its Use or Create. Only the new answer can be picked or continued.
The base is the folder the location works in on the
machine shown (a worktree, a folder picked at Global), or the preset's folder where it lies below that or is a scratch
folder (below the machine's scratch root, `Files`' `home` read's `scratch`); a second chip after the machine's
(Backspace takes it away first), the folders below it said by their path there (`apps/roam`); none at the home, or once
taken away: the home. A search of a whole home is cut by its bounds and misses a repository's subfolders. A path typed or found is placed by the machine at the pick (`Files.folder`). It reads the
machines through `useMachines` (`Machines`, the rows' `status`: an offline one shown, not picked), the home through a
held `Files { workspace, machine }` (its `home()` with the scratch root, asked once per reference and shared by every caller on the page),
Recent through `RecentFolders { machine }` (held only while the page shows). `SessionLocation` reads the session's
location as the composer's hold of A gives it and draws it in the same words.

`Transcript` and `SessionComposer` hold the feed through `useHeld`: one reference between them. A plugin swaps one for
every session view with `componentOf(Transcript, Terse, { replaces: true })` (`Components`: the declared replacement
wins whatever its place in plugin order, a second one is reported). What a plugin adds around the conversation, header
items and side entries with their own piece of the address, is `SessionParts` (target §18, §20 "The session frame"):
the coding app's session frame shows it; the session's own view shows none of it.

**Sending an input** is a person's, over their own hold of the feed (a page's `useHeld`, a test's person client):

```ts
// the main conversation: A's `main`; a test's person client (a page: `useMainConversation(session)`, then the
// feed's `held.can.send`)
const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: agent.main.value }), "send");
await feed!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx); // ctx: the person's
```

A request id is its sender's own, a new `uuidv7()` (`/v1`) per input: a retry with the same id sends once. The server and the session's own worker may
hold worker objects (the route and `admitBySessionAccess` admit them; the start pass holds `SessionStart`), but an input has an
author, so `submit` refuses them; agents' inputs go through `SessionHarness.submit` with an author of their own, and
server code's (a widget's send, a webhook, another session's agent's message) through `SessionControl` ("Server code
and a session").

**Who sent an input:** the feed records the admitted person as the input's author: Durable's entry `pi.harness.input`
(`INPUT_ENTRY`) with `{ author, mentions? }` (`InputAuthor`: a person, another session's agent, a subagent's report, an
agent of the session, a plugin's code), and the
model's user message starts with a sender block the harness writes. Read the author with `inputAuthor(entry)`, the
mentions with `inputMentions(entry)` and the words with `saidParts(parts, entry)` (`/v1/harness`), never by parsing text. The
transcript places `SenderLine` on anyone else's message and names the reader's own "You".

**Mentions** (target §6, "Mentions"; §18, "Mentions on the page"): a send carries at most `MENTIONS_MAX` (100)
mentions (`MentionPart`; more refuse the send, `invalid`). They are expanded on the worker as the agent, at send, by
the mentions plugin's `Expansion`: `AgentConversation.submit` hands `SessionHarness.submit` a callback (only when there
are mentions, or the text starts with `/`), which the harness calls after its one `ready` with the send's deadline. A
text starting with `/` may first be rewritten whole (a prompt template filled in, target §6, "Mentions": the slash
rewrite), its mentions moved into the new text; the model, the transcript and a session named from its first
message take the text as sent. The expansions are placed after the said text; the input stores each mention's place in
the said text, block count and outcome. The feed empties the expansion blocks in place (a window of inputs carries none of a file's text; every
block keeps its index), each saying what it held, never the text (`emptied`: a text's characters, or an image), so the
composer's context figure counts what the model was sent; the user row draws a chip per stored mention from its place,
never from the words.

### Who is here

**`SessionPresence { session }`** (server, `presence.ts`, target §9 "Who is here") is held by every page showing the
session: holding it is being here. It answers `{ count, first }`, the people holding it (each once however many tabs)
and the first `FIRST_HERE` (4) by name, so a join sends its holders a number, and a face only when the first ones
change. Nothing is stored or timed: a closed tab, a dropped link or a lost `SessionAccess` takes the person out.
Everyone by name is **`SessionHere { session }`**, one whole live list held only while someone looks at it (the coding
app's Share sheet, which gives `Share` who is here: their rows first and marked); a join or a leave tells it that row
alone. Both come
through `/v1/sessions`; the coding app draws them in `plugins/coding/session-here.tsx`, a chip in the session's dock
above the composer.

### Chat mode

With more than one person in a session, people talk to each other in its transcript and Pi acts only when asked
([ERNDL-952 Chat mode](https://linear.app/earendil/issue/ERNDL-952)). Whom a message goes to is the sender's own
choice, not the session's: two people may be in different modes at once.

- **When chat is available** (`useOtherSender` in `transcript/chat-mode.tsx`): only in the main conversation when
  another person has Send on the session's agent thing. An offline participant counts; a viewer, an agent or an empty
  group does not. `ChatMember` checks the actual grants of the people listed in Share and of group members,
  starting with one per group and checking further only where needed. Without another sender the switch and alternate
  send actions disappear and sends go to Pi. Sharing again restores the person's choice. If that choice is chat,
  the field stays editable while access loads, but Send and its shortcuts wait for a known recipient. Nothing is
  queued: the person presses Send once the check finishes.
- **The choice** (`transcript/chat-mode.tsx`): per person, session and device, a stored page slot. It is decided once,
  the first time the person's composer shows the session's main conversation: on when someone else is here then
  (`SessionPresence`, waiting until it counts the reader), off when they are alone. From then on only the person
  switches it: Anna talking to Pi alone stays in direct mode when Ben joins, and Ben starts in chat mode. A subagent's
  composer has none.
- **The composer**: a switch right after Attach (pressed while on), Mod+Shift+Enter (`pi.transcript.chat-mode`) in the
  field; while on, the field says "Message the people here… @Pi asks Pi". Send and Enter go as the mode says; Send
  other (Mod+Enter, `pi.transcript.send-other`) and Send's menu ("Send to Pi", "Send to people") the other way. The
  composer's `send(parts, how, ctx)` gets `how: SendHow`, `{ whenBusy, to }`.
- **The send** (`AgentConversation.submit`'s `to`, `SendTo`; left out: `agent`): `people` writes a chat message, a
  `ChatEntry` (`pi.sessions.chat`, data `ChatData`: the person, the said text, the mentions at their places as sent,
  `sentAt`) as a display-only Durable write, so it shows at once, also while the agent works, and starts no run; a
  retry of its request id writes nothing again. A chat message mentioning the session's own agent (the party type's
  `{ kind: "agent", session }`, `@Pi`) goes to the agent instead.
- **What the agent hears** (`sessions/chat.ts`): every person's input to the agent, in either mode, carries the chat it
  hasn't heard yet, a `<chat>` block of a line per message by name (`digestText`), placed by the harness right after
  the sender block (`OpenHarness.submit`'s `chat`, `ChatDigest`; the entry's `chat: { messages }`, read with
  `inputChat`; `saidParts` drops it by position). What waits is kept in the conversation's `ChatDoc`, written in the
  chat entry's own commit: at most 100 messages (`MAX_DIGEST_MESSAGES`), the ones dropped counted in the digest. A
  digest is marked heard after its input was submitted: a failed send passes nothing on, two sends at once may both
  carry it. The senders prompt section says how to read the block.
- **The transcript** draws a chat message as its person's message (`saidOf`, a `user` row) with the note "Chat" below.

### Read marks

`ReadAt` (`pi.sessions.read-at`) is a mark per person and session: the newest answer's time they
have seen, an answer's time being its assistant message's `timestamp` (`entry.model[0].timestamp`), the clock of the
summary's `answeredAt` (the newest final answer: no tool call, words or thinking to read; a step of a run never moves
it). It only rises. The session is unread while `answeredAt` is above the mark (`unread(ReadAt, ...)` in a Selection,
`markOf(row)` on the page); a row with no stored mark is never unread.

**Reading it:** the reader's marks ride on the session's row in its parent's children (type-checked):

```ts
const own = useWorkspace(session, ["info"]);
const parent = own.kind === "ready" ? (own.held.data.info.parent ?? undefined) : undefined;
const above = useWorkspace(parent, ["children"]); // children: a whole list, in the first answer
const row =
	above.kind === "ready" ? above.held.data.children.rows.find((child) => child.workspace === session) : undefined;
const value = row?.presence.kind === "present" ? row.presence.marks[ReadAt.name] : undefined;
// no row yet: still loading; then the mark, or "none" (never marked: not unread)
const mark = row === undefined ? "loading" : typeof value === "number" ? value : "none";
```

Entries since the mark: take it once, as soon as it leaves `"loading"` (reading raises it later). They are a suffix of
the conversation: every entry after the newest answer whose `timestamp` is at or below the mark, inputs, tool results
and other untimed entries included; page earlier (`entries`, or `ConversationTranscript.loadEarlier`) until that answer
or the start. `"none"` has no such answer. `<Transcript>` takes no cutoff: such a view is built on the feed, or is a
change to the transcript plugin (`Conversation` -> `committedRows` in `transcript-view.tsx`).

**Writing it:** only what shows a session marks it. The transcript reports the newest answer on screen (`onShown`);
the host sets `MyMarks.set({ workspace: session, row: session, mark: ReadAt.name, value }, ctx)` once the marks are
held, and a refusal with message key `markBelow` is done. The transcript's `useMarkRead(session)` (`/v1/web/transcript`)
does this over the held `MyMarks` (`set` is plain): its `onShown` goes to the transcript, its `error` is a refusal
other than `markBelow` for the host to show (the session's own view and the coding app's frame).

## Rules

- Lists never read A or the worker: they read the session's World row and summary.
- A choice goes through A's methods, never into Durable on the worker: the harness overwrites a change made there.
- A worker object of yours admits with `admitBySessionAccess` and names its ticks like A's; every tick on A includes
  Read, so your `read` must give what every holder reads.
- A view is keyed by its target by its host; a component inside one that switches among sessions or conversations
  itself is keyed by the one it shows (the session view's composer, by its conversation).
- What shows a session marks it read; the transcript never writes the mark.

## Latency and cost

- **Never start a worker to show a list or a header:** A and the World row answer from the server.
- **One follow per conversation** on the worker, shared by all readers; no linger, so a worker with no reader idles out.
- **Images travel as references**, their bytes loaded when a row draws them.
- **Rows are rebuilt per commit, not per token;** a new entry renders only its row
  (`transcript/test/transcript-view.test.ts` counts renders: "a new entry renders only its row"). A run's line renders
  when a step comes or a call's status changes; a streamed token renders only the thought below it ("a run's line: a
  new step renders only the line, a streamed thought only its Detail").

## Footguns

**Writing the read mark yourself.**

```ts
// wrong: a report that comes before MyMarks is held writes nothing, and is lost; a failure goes nowhere
const onShown = (answeredAt: EpochMs) => {
	if (marks !== undefined) void marks.plain.set({ workspace: session, row: session, mark: ReadAt.name, value: answeredAt }, ctx);
};
// right: the transcript's hook keeps the newest report, writes it once the marks are held, takes a lower mark as done,
// and answers any other refusal (or the marks' hold failing) as its `error`
const { onShown, error } = useMarkRead(session);
```

**The incarnation from the report.** A restarted or old worker could claim to be current.

```ts
// wrong
report: (report, ctx) => store.report({ session, incarnation: report.incarnation, report }, ctx),
// right (own-agent.ts)
report: (report, ctx) => store.report({ session, incarnation: ctx.incarnation, report }, ctx),
```

**A session's id taken as its agent thing's.** A has an id of its own (see Planned below).

```ts
// wrong
useThing(AgentKind, session, session);
// right (sessions/session-agent.ts, useSessionAgent): the session's own row, living right here
const listed = useThings(session, { kind: AgentKind });
const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
const own = nearest?.from === null ? idOf(AgentKind, nearest) : undefined;
const hold = useThing(AgentKind, session, own, read);
// and a caller reads what it shows: useSessionAgent(session, ["settings"])
```

## Reference code

Paths under `apps/roam/plugins/`.

- Facet files listing one `serveX(host)` per concept: `sessions/server.ts`, `sessions/worker.ts`.
- Kind, workspace, summary and mark: `sessions/contract.ts` (`AgentKind`, `SessionWorkspace`,
  `SessionSummary`, `ReadAt`); worker-server objects there too (`OwnAgent`, `AgentThings`, `SessionStart`).
- A private store and its tables: `sessions/store.ts`, `sessions/tables.ts` (`Agents`); the
  smallest kind with its own data: `sessions/defaults.ts` (`DefaultsStore`).
- The agent thing: `sessions/agent-thing.ts` (`serveAgentThing`); the session's `making`: `sessions/session.ts`;
  `sessions/start-location.ts` (`startLocation`); checks beyond a tick: `sessions/choice-checks.ts` (`checkModel`,
  `placedMove`: the machine rule, then the folder placed).
- The report fence: `sessions/store.ts` (`report`, `fence`); live admission from the World: `sessions/own-agent.ts`
  (`serveOwnAgent`, `admitOwnAgent`).
- Publishing a projection after your own commit: `sessions/facts.ts` (`serveFacts`); the start pass:
  `sessions/start-pass.ts` (`serveStartPass`); a paged walk: `sessions/pages.ts` (`pages`).
- `markOf` and its component: `sessions/status.ts`, `sessions/session-mark.tsx` (`SessionMarkView`).
- `AgentConversation` and one follow for many readers: `sessions/contract.ts` (`AgentConversation`),
  `sessions/agent-conversation.ts` (`Followed`, `serveAgentConversation`).
- The page model and rows: `transcript/conversation-model.ts` (`ConversationModel`), `transcript/live-store.ts`
  (`LiveStore`), `transcript/rows.ts` (`committedRows`, `Activity`, `tailRows`), `transcript/row-cache.ts`
  (`RowCache`); a run's line, `transcript/rows/activity-row.tsx`; a step's words, `transcript/call-words.tsx`; the
  steps view, `transcript/steps-view.tsx` (`StepsPane` in `contract.web.ts`); a personal preference declared and
  edited by its plugin, `transcript/detail.ts`, `transcript/server.ts`, `transcript/detail-picker.tsx`.
- Figures from committed state: `transcript/conversation-figures.ts` (`transcriptFigures`, `promptsOf`), drawn by
  `transcript/figures.tsx` (`ConversationFigures`).
- Extension points: `transcript/contract.web.ts` (`entryRenderer`, `toolCard`, `SessionParts`, `composerPart`, the tokens
  `RunLine`, `MessageFoot`, `RunHead`; a plugin using all three, `docs/recipes/rc-runs`); the
  smallest card: `transcript/codemode-card.ts`.
- Read marks: `transcript/shown.ts` (`ShownTracker`), `transcript/mark-read.ts` (`useMarkRead`, `markRead`).

## Don't copy

- `sessions/reporter.ts` (`modelOf`): `pi.agent` read through a structural cast; use Durable's `AgentDoc`.
- `sessions/holding.ts`: correct but dense; read to understand, don't imitate.

## Planned (target-api §9, §20)

- The agent thing gets the session's id
  ([ERNDL-1484 A session's agent thing has the session's id](https://linear.app/earendil/issue/ERNDL-1484)).
- A new session's first answer unread for its maker
  ([ERNDL-1441 A new session's first answer unread for its maker](https://linear.app/earendil/issue/ERNDL-1441)).
- A waker on the server: [harness.md](harness.md).

## Where to read next

- Recipes ([recipes.md](recipes.md)): "I want to make a session and send it an input", "I want to read a session's
  transcript", "I want a mark that only rises (a read-at)", "I want a card for my tool", "I want to draw my entry kind
  in the transcript".
- Design: `target-api.md` §9 (sessions, the agent thing, reaching the worker, the start pass), §18 (tool
  cards), §20 "Sessions in lists" (read marks, the rail).
- Durable (`packages/durable`): README "Watching a Conversation" (views, `ConversationTranscript`), "Busy
  Conversations" (steer, follow-up, write), "Abort and Subagents"; `docs/spec.md` §9.3 (the conversation view).
- Source: `plugins/sessions/store.ts` (`fence`), `session-access.ts`, `own-agent.ts`, `start-pass.ts`,
  `agent-conversation.ts`; `plugins/transcript/session-view.tsx`, `conversation-model.ts`, `rows.ts`.
