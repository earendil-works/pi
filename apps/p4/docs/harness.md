# The harness: what a session's agent gets

A session's agent runs on the session's **worker** (one process per session) in Durable's harness. A plugin gives the
agent tools, prompt text, hooks, model providers and environments through a **harness part** of its kind. The harness
itself (its registries, its runtime, `/v1/worker`) is frozen: this doc says how it works, for building parts and
debugging; a change to it is a question for Mario first ([process.md](process.md)). Read [plugins.md](plugins.md)
first.

## What runs where

```text
server   things layer: what the session's agent party is given (the sessions plugin's AgentThings)
worker   sessions/holding.ts   one reference per given thing, held as the agent -> HeldThings
         harness/runtime.ts    opens Durable on the session's store; calls every part; resumes work
         harness/agent-parts.ts  one extension per kind (or per interface slot), installed in one Durable registry
         <your plugin>/worker.ts thingHarness(self, Kind, part)
```

In `plugins/harness/`: `contract.ts` (`ConversationKey`, `MAIN_CONVERSATION`, `Location`, `ModelChoice`),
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
- **No tick, not held:** the agents need a tick on a thing (`defaultTicks.agents`) to hold it.
- **No part:** `thingHarness(self, Kind)` registers a kind on the worker. A kind implementing an interface registers on
  every host. `thingHarness(self, Interface, part)` gives one part over every kind implementing it (`InterfaceHeld`).
- **A part needing a registry** is set up inside an object: `contribute(host, "tools.coding-part", (self) => ...)`.
- **A part that throws** gives its kind nothing, reported once; other kinds keep theirs.

What a part returns (all optional):

| Field | Meaning |
| --- | --- |
| `namespace` | `{ name, description, instructions? }`: listed in the `codemode` section while installed, also with no tools |
| `tools` | `defineTool(...)`; behind code mode unless `direct: true`; `scope: "main"` keeps it from subagents |
| `prompt` | one `PromptSection` (`{ key, render }`) or a list, rendered before each request |
| `hooks` | Durable hooks (`hook(ToolTask, { beforeTool })`), installed only while a thing of the kind is held |
| `tasks` | Durable task definitions, always installed: stored work survives a withhold |
| `effect(h, ctx)` | runs once per part function, before work resumes; commits and reads, never submits or waits |
| `again(refresh)` | follows live state that is not a grant; build it with `againWhen(watchables, decides)` |
| `env(location, ctx)` | the execution environment at a location (machine kinds); the first installed part that gives one wins |
| `providers` | model providers, each registered under its thing's id (model provider kinds) |
| `ready(ctx)` | resolves once what it gives is complete; a resume or a submit waits at most `READY_MS` (10 s) for all parts |

`session` (`HarnessSession`) is built once per harness: `session.session`, `session.workspace` (today the same id; don't
rely on it), `session.things(OtherKind)` (synchronous, as last published), `session.hold(Contract, params, ctx)` (a
session-scoped object for as long as a `ready` or `effect` context lasts) and `session.location(conversationId, ctx)`.

### Tools

- **Names** `<kind noun>_<verb>` (`_list`, `_read`, `_create`, `_write`). Many actions: one tool with a tagged action
  (`notes_write`'s `change`), never a flag parameter.
- **Ids from `_list`.** Every other tool takes the id `_list` answered, so descriptions stay fixed text.
- **Values for scripts.** A tool behind code mode declares `structuredOutputSchema` and returns `structuredOutput`
  (`HarnessTool`'s type enforces it); `output` is the model's text. A text-only tool declares `str()`.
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
content does. The machine part's section reads the request's environment:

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
providers) and no `tool_search`. Tools behind code mode are deferred: the model finds them with `searchTools`,
`describeTool`, `describeNamespace` and calls them from scripts (`await tools.notes_list({})`).

- Each script runs in its own worker thread with a QuickJS VM capped at 64 MiB (`CODEMODE_HEAP_BYTES`); past it the
  script fails, the worker goes on. No CPU limit beyond the script's `timeout_ms`; Stop ends the thread.
- The sandbox starts at the first script: a session that never runs one loads no wasm.
- A script survives a restart by replay: it runs again with the results it got, finished calls are not run again.
- A script awaiting a call a hook parked holds its thread and VM for the whole wait.

### Models and environments

The session's models are the model provider kinds' `providers` (the providers plugin's interface-wide part,
`plugins/providers/worker.ts`); a choice names the provider's thing id. A tool or conversation runs where its location
says, through the `env` of the first part that gives one (the environments plugin's machine part,
`plugins/environments/worker.ts`). The agent thing holds the choices; the harness writes them into Durable
([sessions.md](sessions.md#models-and-locations)). Secrets never reach the worker: a login gives request auth in memory.

## Rules

- A part is a pure function of `(things, session)`; other live state goes through `again`.
- Build hooks and prompt sections once (module level, or once per object) and return the same objects: the harness
  compares tools, sections and hooks by identity, and a new object reinstalls the kind's extension.
- Handle `things.length === 0`: return `{}` or a namespace and prompt only.
- An `effect` moves stored data once; it never submits or waits (`HarnessEffects` has neither).
- Nothing on the worker writes a model or location into Durable: choices go through the agent thing.

## Latency and cost

- **55 MiB per session worker, settled** ([testing.md](testing.md)). Code mode adds about 9 MiB after the first
  script; a provider's first request loads its SDK. A plugin that adds to the worker says so in its plan.
- **A direct tool costs tokens on every request.** `direct` only for tools the model calls all the time.
- **A resume or submit waits for the parts** (`ready`, effects) up to `READY_MS`: a slow `ready` delays every
  worker's first answer.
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

**A hook rebuilt per call.**

```ts
// wrong: a new array each give reinstalls the extension and wakes every parked call
thingHarness(self, DeployKind, (things) => ({ tools: deployTools(things), hooks: [hook(ToolTask, { beforeTool })] }));
// right
const APPROVALS = [hook(ToolTask, { beforeTool })];
thingHarness(self, DeployKind, (things) => ({ tools: deployTools(things), hooks: APPROVALS }));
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
defineTool({ name: "notes_write", replay: "safe", ... });
// right: reads are "safe"; a write keeps the default and is answered `interrupted`
defineTool({ name: "notes_write", ... });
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

**Testing a part with a stand-in reference.** Nothing shows that a withheld tick removes the member.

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
- **`beforeTool` runs again on every wake.** Idempotent side effects, memoized deadlines.
- **One wait per signal key**; a second wait needs a new key.
- **An after-run follow-up loop is yours to bound:** `maxTurns` doesn't bound it.
- **A `cancel` and an abort handler run more than once:** make them idempotent.

## Reference code

Paths under `apps/p4/plugins/`, lines at origin/main.

- A part: `notes/worker.ts:27-40`; tools `notes/worker.ts:64-122` (schema, `replay`, `withTicks` at the call, one
  tagged `change`).
- A part reading a registry from an object: `tools/worker.ts:30-40`.
- `env` and a prompt section: `environments/worker.ts:50-88`.
- Testing a part over real references: `notes/test/worker.test.ts:28-120`.
- The part's types: `things/contract.worker.ts:106-164`.
- Frozen harness code that shows a pattern to copy: `harness/again-when.ts:12-37`, `harness/waits.ts:14-43` (a shared wait callers can
  leave), `harness/installed-tool.ts:22-41`, `harness/compose.ts:12-65` (registry compose with `report`),
  `harness/worker.ts:16-24`, `harness/codemode.ts:20-47` (lazy sandbox), `harness/settings.ts:57-221` (make Durable
  match a row), `harness/wakeups.ts:13-66`.

## Don't copy

- The amount of state in `harness/agent-parts.ts` and `harness/runtime.ts`: read them to learn when a part is called,
  never as the shape of a part. A part looks like `againWhen`: small, one job.
- `environments/worker.ts:91-109` (`envsByKind`) and `providers/registries.ts:11-29`: hand-made copies of Chord's
  `keyedEntries` (`packages/chord/src/registries/entries.ts`).
- Comments citing old code, decision numbers or review rounds: say the rule instead.

## Planned (target-api §6, §13)

- Making as the agent ([ERNDL-1419 Making as the agent (session.makes, session.make, notes_create)](https://linear.app/earendil/issue/ERNDL-1419)).
- `thing_request` in namespace `things` (target §13); `location_move`
  ([ERNDL-1417 location_move, the agent's tool to move its conversation](https://linear.app/earendil/issue/ERNDL-1417)).
- A sleeping worker stops ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them (takes over Durable's sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).
- Subagents ([ERNDL-1266 Subagents](https://linear.app/earendil/issue/ERNDL-1266)).

## Where to read next

- Recipes: "I want an agent tool for my kind", "I want to put text in the agent's prompt", "I want a hook while my kind
  is held (a gate)", "I want to test an agent tool" ([recipes.md](recipes.md)).
- Design: `reference/target-api.md` §6, §12 (hooks), §15 (secrets).
- Durable (`packages/durable`), by question:

| Question | Read |
| --- | --- |
| extensions, tools, hooks, system prompt | README "Extensions", "Tools", "Hooks", "System Prompt"; `docs/spec.md` §7 |
| tools that park, who may call a tool | README "Tools that park", "Who may call a tool" |
| code mode | README "Code Mode"; spec §7.6; `src/codemode/` |
| a conversation's agent, settings, environment | README "Per-Conversation Agent", "Settings", "Environment" |
| busy, steer, follow-up, abort, subagents | README "Busy Conversations", "Abort and Subagents", "Child Tasks" |
| compaction, reset, handoff | README "Compaction", "Reset and Handoff" |
| tasks, signals, sleeps | spec §5 (§5.6 sleeps, §5.7 signals) |
| footguns | spec §12 |

- Source: `plugins/harness/runtime.ts` (lifetime, `READY_MS`, the end), `agent-parts.ts` (when a part is called, what
  is reinstalled).
