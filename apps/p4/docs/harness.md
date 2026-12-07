# The harness: what a session's agent gets

Read [plugins.md](plugins.md) first.

## What runs where

```text
server   things layer: what the session's agent party is given (the sessions plugin's AgentThings)
worker   sessions/holding.ts   one reference per given thing, held as the agent -> HeldThings
         harness/runtime.ts    opens Durable on the session's store; calls every part; resumes work
         harness/agent-parts.ts  one extension per kind (or per interface slot), installed in one Durable registry
         <your plugin>/worker.ts thingHarness(self, Kind, part)
```

In `plugins/harness/`: `contract.ts` (`ConversationKey`, `MAIN_CONVERSATION`, `Location`, `ModelChoice`; an input:
`inputDraft`, `InputData` with its `SentMention`s, `saidParts`),
`contract.worker.ts` (the registries `HarnessPlugins`, `HarnessSettings`, `HeldThings`, `SessionSettings`,
`SessionHarness`), `runtime.ts` (open, ready, resume, submit, end), `agent-parts.ts` and `installs.ts` (calling parts,
installing them), `settings.ts` (choices into Durable), `codemode.ts`.

A plugin takes `thingHarness`, `defineTool`, `HeldThing`, `againWhen`, `chord` and the Durable values p4 ships
(`hook`, `ToolTask`, `defineExtension`, `section`) from `@earendil-works/p4/v1/worker`: the worker loads one copy.

### A part

`thingHarness(self, Kind, part)` in the worker facet. The harness calls `part(things, session)` with **every held thing
of the kind, nearest last**, again whenever that list or a grant changes, and also with none.

```ts
// notes/worker.ts
thingHarness(self, NotesKind, (things) => {
	const readable = things.filter((notebook) => notebook.granted.has("read"));
	const writable = things.filter((notebook) => notebook.granted.has("write"));
	return {
		namespace: { name: "notes", description: "Notebooks: lists of notes everyone here sees." },
		tools: [
			...(things.length > 0 ? [notesList(things)] : []),
			...(readable.length > 0 ? [notesRead(readable)] : []),
			...(writable.length > 0 ? [notesWrite(writable)] : []),
		],
	};
});
```

- **`HeldThing`** is `{ thing, workspace, depth, kind, implements, ref, granted }`. `granted` is the grant as published:
  it decides what to offer. `ref` is the agent's live reference: it decides at the call.
- **No tick, not held:** the agents need a tick on a thing to hold it: their rung there (Editor of their own session;
  at most Participant on things from above, target §11) must reach a tick `for` agents. The party is `{ kind: "agent",
  session }`, the session's agents (a role row, an author).
- **No part:** `thingHarness(self, Kind)` registers a kind on the worker. A kind implementing an interface registers on
  every host. `thingHarness(self, Interface, part)` gives one part over every kind implementing it (`InterfaceHeld`).
- **A part needing a registry** is set up inside an object:
  `contribute(host, toolsPlugin.id("coding-part"), (self) => ...)`.
- **A part that throws** gives its kind nothing, reported once; other kinds keep theirs.

What a part returns (all optional):

| Field | Meaning |
| --- | --- |
| `namespace` | `{ name, description, instructions? }`: listed in the `codemode` section while installed, also with no tools |
| `tools` | `defineTool(...)`; behind code mode unless `direct: true`; `scope: "main"` keeps it from subagents |
| `prompt` | one `PromptSection` (`{ key, render }`) or a list, rendered before each request |
| `hooks` | Durable hooks (`hook(ToolTask, { beforeTool })`), installed only while a thing of the kind is held |
| `tasks` | Durable task definitions, always installed: stored work survives a lost tick |
| `effect(h, ctx)` | runs once per part function, before work resumes; commits and reads, never submits or waits |
| `again(refresh)` | follows live state that is not a grant; build it with `againWhen(watchables, decides)` |
| `env(location, ctx)` | the execution environment at a location (machine kinds); the first installed part that gives one wins |
| `providers` | model providers, each registered under its thing's id (model provider kinds) |
| `ready(ctx)` | resolves once what it gives is complete; a resume or a submit waits at most `READY_MS` (10 s) for all parts |

**Following a thing's state.** The harness calls a part again for its held list and grants, never for a thing's state.
A part that offers by state (the coding tools' switches, `disabled`) gives `again: againWhen([watchable], decides)`:
`decides` maps a value to what the part's answer depends on, compared with `===`, so only a change of that calls the
part again. The coding tools decide on the tools switched off as one string in the kind's order (a rare change,
simplicity over the no-serialized-compare rule): a switch flipped gives the part again, a rename doesn't. The call
still checks the state at `execute` (a call emitted before the refresh is refused), as it checks the grant.

`session` (`HarnessSession`) is built once per harness: `session.session`, `session.workspace` (today the same id; don't
rely on it), `session.things(OtherKind)` (synchronous, as last published), `session.hold(Contract, params, ctx)` (a
session-scoped object for as long as a `ready` or `effect` context lasts), `session.location(conversationId, ctx)` and
`session.env(location, ctx)` (the environment the installed parts give there, `undefined` where none does). The open
harness (`SessionHarness`) gives the same `session` and `ready(ctx)`, for work done as the agent outside a part;
its `session` is `undefined` until a holding was applied (before that nothing of the agent's is known). Its
`submit(conversation, { text, requestId, author, mentions? }, ctx)` takes the send's one deadline (`READY_MS` from its
start), waits for one `ready`, then calls `mentions(deadline, ctx)`: the mentions plugin expands a send's mentions
there, as the agent, by that deadline (target §6, "Mentions"). Each image of the expansions is fitted to the
conversation's model before the input is stored (Durable's `fitImages` with the model's `imageLimits`, as a tool
result's); one that can't be fitted is left out with a note after it.

### Tools

- **Names** follow [names.md](names.md) (`notes__list`, `models__list`). Many actions: one tool with a tagged action
  (`notes__write`'s `change`), never a flag parameter.
- **Ids from `__list`.** Every other tool takes the id `__list` answered, so descriptions stay fixed text.
- **Values for scripts.** A tool behind code mode declares `structuredOutputSchema` and returns `structuredOutput`
  (`HarnessTool`'s type requires the schema, not the value); `output` is the model's text. A text-only tool declares
  `str()`. A missing `structuredOutput` passes tsc and `giving`, which calls `execute` directly: only a script catches
  it (`harness/test/codemode.test.ts:652-724`; its helpers are that file's own: copy the pattern).
- **Replay.** Reads set `replay: "safe"`; writes keep Durable's default (`"unsafe"`): a restart answers them
  `interrupted` instead of running them twice.
- **Checked twice.** Offer from `granted`; at the call, take the tick again from the reference with
  `withTicks(ref, "write")` and throw `forbidden(...)` when it is gone. An id the agent doesn't hold is
  `invalid("args", ...)`, worded so the model can correct itself.
- **Context last:** pass the tool's `context` on, so Stop cancels the call on the server.
- **An object for one call:** `chord(async (ctx) => (await ctx.get(Contract, params)).method(...), context)` runs as the
  session's worker and releases what it took when it settles.
- **`direct: true`** offers the tool to the model too. The harness owns Durable's `deferred` and `callers`.

### Prompt sections

A section is Durable's `{ key, render(input, ctx) }` (or `section(key, render)`), rendered before every request;
`undefined` omits it. Durable sends only what changed since the last request, so the text must change only when its
content does. The harness's own `senders` section follows code mode's: it tells the model that every user message
starts with a sender block. The mentions plugin's `mentions` section (an always-installed extension, `HarnessPlugins`)
tells it how to read the `<mention>` blocks after an input's said text. A key matches `^[a-z][a-z0-9_-]*$`, unique in the part; `instructions` is
reserved. The machine part's section reads the request's environment:

```ts
// environments/worker.ts
return {
	key: "machine",
	render: ({ env }) => {
		if (env === undefined) return NO_MACHINE;
		const machine = given.get(env);
		return machine === undefined ? undefined : `Tools run on ${machine}, in ${env.cwd}.`;
	},
};
```

Test a kind's section by calling its `render` with the fields it reads (`environments/test/worker.test.ts:160-166`),
or as the model gets it with `testHarness`'s `sections` ([testing.md](testing.md), "The part with an agent"):

```ts
section.render({ conversationId: conversation as ConversationId, env } as never, context);
```

### Hooks while held

`hooks` from a part apply only while a thing of the kind is held. A gate is `beforeTool` returning `undefined` (pass),
`{ block: "why" }`, or `{ sleep: { signals, until } }` (park until a signal). The base has no approvals machinery: the
plugin asks people and delivers the answer (Durable's `harness.signal()` with the slot's task id).

- Every wake (an answer, an extension installed or removed, a reopen) runs every `beforeTool` again from the top: key
  the question by the arguments, memoize deadlines (`api.memo`), keep side effects idempotent.
- When the kind's last thing goes, a call parked by its gate wakes and is checked again without that gate.
- Order is install order (code mode, the `HarnessPlugins` present at open, then the rest as added; image fitting last).
  Nothing reorders, so a gate can't count on running after an argument rewrite.
- A throwing `beforeTool` blocks the call silently; any other throwing hook is reported and skipped.
- Never `terminate` as a gate: it ends a run only when every call of the round asks for it.

Hooks in every conversation come from an always-installed extension: `self.contribute(HarnessPlugins,
[defineExtension({ name, hooks, tools })])`. Its tools follow the same install rules. `HarnessSettings` gives Durable's
run settings (`retry`, `compaction`, ...): each top-level field has one owner, a second is reported.

### Code mode

The harness installs Durable's code mode first, with `models: false` (models come only through the session's model
providers) and no `tool_search`. Tools behind code mode are deferred: the `codemode` section lists each namespace in one
line, the model looks up its tools with `api("notes")` and calls them from scripts (`await tools.notes__list({})`).
A namespace of a few tools is shown whole, descriptions included; in larger ones and in search results past the top
two hits (which show a description of up to 600 characters whole) only each description's first sentence shows, so
write it to stand alone, and word errors so they say the fix (`invalid(...)`).

- Each script runs in its own worker thread with a QuickJS VM capped at 64 MiB (`CODEMODE_HEAP_BYTES`); past it the
  script fails, the worker goes on. No CPU limit beyond the script's `timeout_ms`; Stop ends the thread.
- The sandbox starts at the first script: a session that never runs one loads no wasm.
- A script survives a restart by replay: it runs again with the results it got, finished calls are not run again.
- A script awaiting a call a hook parked holds its thread and VM for the whole wait.

### Models and environments

`providers` and `env` come from the providers plugin (`plugins/providers/worker.ts`) and the environments plugin
(`plugins/environments/worker.ts`); who chooses is in [sessions.md](sessions.md#models-and-locations). A secret's
value never reaches the worker; a login gives it request auth, in memory, for model requests only.

### Making as the agent

`makeAsAgent` (`/v1/worker`) is built: a make through the session's `Workspace` held as its worker, answered once the
held list has the new thing. `session.makes` and `session.make`, which wire it into `HarnessSession`, are not
([ERNDL-1419 Making as the agent (session.makes, session.make, notes_create)](https://linear.app/earendil/issue/ERNDL-1419)).
Today a tool makes through the workspace itself (the agents need Make there; the new thing joins
`session.things(Kind)` with the next published list):

```ts
const made = await chord(async (ctx) => {
	const workspace = await ctx.get(Workspace, { workspace: session.workspace });
	if (workspace.makeThing === undefined) throw forbidden("no Make here");
	return workspace.makeThing({ kind: NotesKind.name, name, input: {} }, ctx);
}, context);
```

## Rules

- A part is a pure function of `(things, session)`; other live state goes through `again`.
- The part runs only when its things, a grant or its function change, or `again` asks. Tools and sections that close
  over `things` are built in the call (notes, environments). What doesn't depend on `things` (a gate's hooks, a fixed
  section) is built once: the harness compares tools, sections and hooks by identity, in order, and a call that
  returns the same objects installs nothing.
- Handle `things.length === 0`. A namespace with no tools is still listed in the `codemode` section (notes keeps
  `notes` listed); `{}` lists nothing.
- An `effect` moves stored data once; it never submits or waits (`HarnessEffects` has neither).
- Nothing on the worker writes a model or location into Durable: choices go through the agent thing.

## Latency and cost

- **The worker's memory budget** is in [testing.md](testing.md); code mode and a provider's first request add to it.
- **A direct tool costs tokens on every request.** `direct` only for tools the model calls all the time.
- **A resume or submit waits for the parts** (`ready`, effects) up to `READY_MS`: a slow `ready` delays that
  session's submits and resumes.
- **A sleeping session keeps its worker up** until the sleep is due: a process per long sleep.

## Footguns

**Deciding at the call from the published grant.** `granted` is the grant when the tools were offered.

```ts
// wrong: a tick taken back mid-script passes this check
if (!held.granted.has("write")) throw forbidden(`notes: you may not write ${notebook}`);
// right (notes/worker.ts): the reference decides now
const write = withTicks(held.ref, "write");
if (write === undefined) throw forbidden(`notes: you may not write ${notebook}`);
```

**Assuming a reference stays live.** A thing can go away mid-turn ([plugins.md](plugins.md) §7, "References go
away"): the holding reruns the part without it, and a turn already running reads its last state once. A call on it
rejects: let "it's gone" reach the agent, never fail the turn.

```ts
// right: a thing gone since the part ran renders its last text in this turn; the next turn no longer has it
render: () => things.map(({ ref }) => withTicks(ref, "read")?.text.value ?? "").join("\n\n"),
await edit.add(args, ctx).catch((error) => reportGone(thing, error)); // or let the rejection reach the agent
```

**Text where a script wants a value.**

```ts
// wrong: the script gets a JSON string to parse
return { output: [{ type: "text", text: JSON.stringify(rows) }] };
// right
return { output: [{ type: "text", text: JSON.stringify(rows) }], structuredOutput: rows };
```

**A write marked replay-safe.**

```ts
// wrong: a restart runs it again and the note is added twice
defineTool({ name: "notes__write", replay: "safe", ... });
// right: reads are "safe"; a write keeps the default and is answered `interrupted`
defineTool({ name: "notes__write", ... });
```

**Unstable prompt text.**

```ts
// wrong: a new system delta on every request, the provider's cache missed
section("now", () => `It is ${new Date().toISOString()}.`);
// right: text that changes with its content only (the machine and folder above)
```

**`session.hold` for one call.** It holds until its context is cancelled or the harness closes.

```ts
// wrong, inside execute
const models = session.hold(SessionModels, { session: session.session }, context);
// right: released when the call settles
await chord(async (ctx) => (await ctx.get(Contract, params)).method(args, ctx), context);
```

**A gate approving another command.**

```ts
// wrong: one yes lets every later bash call through
const answer = await api.readSignal(Approval, "bash", context);
// right: other arguments, another question
const answer = await api.readSignal(Approval, digest(call.arguments), context);
```

**Testing a part with a stand-in reference.** Nothing shows that a tick lost removes the member.

```ts
// wrong
const part = notesPart([{ thing: "n1", granted: new Set(["write"]), ref: fakeRef }], session);
// right (notes/test/worker.test.ts): real references held as the session's worker
await n.giving({ session: "s1", workspace: s1 }, [notebook], async (part, ctx, held) => { ... });
```

### Durable's rules that bite

From Durable's spec §12 (read it once before writing hooks or tasks):

- **Never await anything slow inside a commit** (models, tools, network, a person, another commit): it holds the
  session's mutation line. Session reads inside a commit (`snapshot`, `getTask`) can hang: read through `tx`.
- **Read every table row before the first table write** in a transaction; `admit(tx, draft)` comes before the commit's
  own writes, once per commit.
- **Only the harness appends to a busy conversation:** send a write submission, never a raw `tx.appendEntry()`.
- **One wait per signal key**; a second wait needs a new key.
- **An after-run follow-up loop is yours to bound:** `maxTurns` doesn't bound it.
- **A `cancel` and an abort handler run more than once:** make them idempotent.

## Reference code

Paths under `apps/p4/plugins/`.

- A part: `notes/worker.ts:27-40`; tools `notes/worker.ts:64-122` (schema, `replay`, `withTicks` at the call, one
  tagged `change`).
- A part reading a registry from an object, following a thing's state with `againWhen` and checking it again at the
  call: `tools/worker.ts:37-61`.
- `env` and a prompt section: `environments/worker.ts:59-97`.
- Testing a part over real references: `notes/test/worker.test.ts:29-121`.
- The part's types: `things/contract.worker.ts:118-176`.
- Frozen harness code that shows a pattern to copy: `harness/again-when.ts:12-37`, `harness/waits.ts:14-43` (a shared wait callers can
  leave), `harness/installed-tool.ts:22-41`, `harness/compose.ts:12-65` (registry compose with `report`),
  `harness/worker.ts:17-25`, `harness/codemode.ts:20-47` (lazy sandbox), `harness/settings.ts:56-220` (make Durable
  match a row), `harness/wakeups.ts:13-68`.

## Don't copy

- The amount of state in `harness/agent-parts.ts` and `harness/runtime.ts`: read them to learn when a part is called,
  never as the shape of a part. A part looks like `againWhen`: small, one job.
- `environments/worker.ts:100-118` (`envsByKind`): see plugins.md's Don't copy.

## Planned (target-api §6, §13)

- `session.makes`, `session.make`, `notes__create` ([ERNDL-1419 Making as the agent (session.makes, session.make, notes_create)](https://linear.app/earendil/issue/ERNDL-1419)).
- `thing__request` in namespace `things` (target §13); `location__move`
  ([ERNDL-1417 location_move, the agent's tool to move its conversation](https://linear.app/earendil/issue/ERNDL-1417)).
- A sleeping worker stops ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them (takes over Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).
- Subagents: [sessions.md](sessions.md).

## Where to read next

- Recipes: "I want an agent tool for my kind", "I want to put text in the agent's prompt", "I want a hook while my kind
  is held (a gate)", "I want to test an agent tool" ([recipes.md](recipes.md)).
- Design: `target-api.md` §6, §12 (hooks), §15 (secrets).
- Durable: the README's table "Durable: what to read for which question"; for parts also Durable's README "Tools that
  park" and "Who may call a tool".
- Source: `plugins/harness/runtime.ts` (lifetime, `READY_MS`, the end), `agent-parts.ts` (when a part is called, what
  is reinstalled).
