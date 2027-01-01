# The harness: what a session's agent gets

Read [plugins.md](plugins.md) first.

## What runs where

```text
server   things layer: what the session's agent party is given (the sessions plugin's AgentThings)
worker   sessions/holding.ts   the session's objects (its Workspace and agent thing, held as its agents) and one
                               reference per given thing of a kind with a part -> HeldThings
         harness/runtime.ts    opens Durable on the session's store; calls every part; resumes work
         harness/agent-parts.ts  one extension per kind (or per interface slot), installed in one Durable registry
         <your plugin>/worker.ts switchedTools(self, ToolsKind, tools) (the agents' tools, from a set each place
                               switches: "The rule" below) or thingHarness(self, Kind, part) (shaping)
```

In `plugins/harness/`: `contract.ts` (`ConversationKey`, `Location`, `ModelChoice`, `ToolsAllowlist`; an input:
`inputDraft`, `InputData` with its `SentMention`s, `saidParts`),
`contract.worker.ts` (the registries `HarnessPlugins`, `HarnessSettings`, `HeldThings`, `SessionSettings`,
`SessionHarness`; `SessionSettings.main`, the main conversation A names, target §9 "Who is main"; and what a kind gives
the agent, from `harness-part.ts` (what a part and a tool are made of): `thingHarness` and its parts' registries (`thing-harness.ts`), `thingTools` and
`KindTools` (`thing-tools.ts`), `SessionObjects`, `defineTool`, `getThing`, `makeAsAgents`), the agents' things tools
(`agent-tools.ts`, `open-tool.ts`, `rename-tool.ts`, `remove-tool.ts`, `archive-tool.ts`, `move-tool.ts`
(`parent-move.ts`: a workspace's parent with Move), `hide-tools.ts`, `share-tools.ts`, `invite-tools.ts`,
`group-tools.ts` (`place-with.ts`: a place's `Workspace` with the tick a tool needs; `list-reads.ts`: lists read for
one call, a page of a paged one): the places and things tools, given through `pi.harness.places`
(`places-kind.ts`), their cards in `web.tsx`), the agent tools pieces (`agent-tools-interface.ts`: `AgentTools` and its
heading; `tool-switches.ts`, `tool-switches-server.ts`, `tool-switches-worker.ts`, `tool-switches-page.tsx`: the block
of a kind that only switches tools; `managed-tools.ts`, `manage-row.tsx`: the `manage` switch's part, guard and row), `shown-things.ts` (what the agents show the people viewing the session: the worker's `Shows`, which `open`
emits on and any part may, re-exposed as `ShownThings { session }`'s event, which the coding app's session frame
holds and opens in its area), `tool-allowlist.ts`
(a subagent's tools allowlist as its Durable tools filter), `runtime.ts` (open, ready, resume, submit, end), `agent-parts.ts` and `installs.ts` (calling parts,
installing them), `settings.ts` (choices into Durable), `codemode.ts`.

A worker facet imports the harness's contract from `@earendil-works/pi-roam/v1/worker/harness` (bundled into the facet as a
copy, like every built-in's contract): `thingTools`, `workspaceTools`, `thingHarness`, `defineTool` (Durable's, typed
with Pi Roam's `direct?` and `scope?`), `answered`, `getThing`, `getThingWith`, `makeAsAgents`, `makeWorkspaceAsAgents`,
`inEffectAt`, `noPlace`, `ROLE_FIX`, `MAKER_NOTE`, `WORKSPACE_FROM`, `againWhen`, `againAll`, `switchedTools`,
`switchesTools`, `managedPart`, `managedTools`, the types `SessionObjects`, `HeldThing` and `KindToolsDeclaration`. The
agent tools' other pieces: `AgentTools`, `toolSwitches`, `switchesValue`, `switchOf`, `MANAGE`, `CodemodeKind`,
`PlacesToolsKind` from `/v1/harness`; `serveToolSwitches` from `/v1/server/harness`; `switchesPage`, `ManageRow`,
`LimitRow` from `/v1/web/harness`. From the base's `@earendil-works/pi-roam/v1/worker` (the worker loads one instance):
`chord`, `hold`, and Durable's values (`hook`, `ToolTask`, `defineExtension`, `section`). Schemas (`obj`, `str`, `opt`,
...), `agentTool`, `Workspace`, `WorkspaceId`, `withTicks` and `defineFacet` come from `@earendil-works/pi-roam/v1`.

### The rule: an agent's tools come from a set

What an agent **has** comes from the place it sits in; what it **may do** with it, from its role. So no plugin gives
its tools to every session. It gives them through an agent tools kind, a **set** (`toolSwitches`, `switchedTools`): one
is seeded at Global with every tool on, and a place's Settings → Things → Agent tools shows them all. A place switches single tools off,
overrides the set (Override here) or takes it out (Disable here); a closed place, where nothing comes down from above,
has none until a person, or an agent sitting elsewhere that is Admin there, puts one there or shows one there. Disable here
takes the tools, not what they work on: people see and change the things as before, and agents that have the places and
things tools still see them listed. The pieces: "Agent tools" below. The recipes, each a whole plugin:
[recipes.md](recipes.md) "I want to give agents tools" and "I want an agent tool for my kind".

`thingTools` and `workspaceTools`, which install tools always, are left with three uses: a set's own `make`, `config`
and `switch` (`switchesTools` calls it), a settings kind's own tools (wrapped in `managedTools`: "A settings kind that
is no set" below) and a gate on a kind's tools (`hooks`, with `tools: () => []`). A thing that brings its tools itself
(an MCP server, a model provider) needs no set: it is there or it isn't.

### Acting or shaping

- **Acting kinds** (what the agent works on: documents, widgets, the session, places): their tools open what they act
  on for each call; nothing is held for them. The tools come from a set beside the kind.
- **Shaping kinds** (what the agent is: coding tools' Durable tools, machines, model providers) give a part with
  `thingHarness(self, Kind, part)`, called with the things of the kind the agent holds. A kind may be both (coding
  tools): one extension, the part's tools first. A kind with no part of its own, held only through an interface's
  part, may be registered by name with `lazyKindHarness(self, name, () => Kind)`: the kind is made when a thing of it
  is first held (the providers' 44 built-in kinds, none of them made at a worker's start).
- **Text that depends on things** (counts, names) is shaping: an acting kind tells every request only its namespace
  line (its `description`); its `instructions` reach the model on demand, through `api(kind)` and code mode's
  discovery, not in every request.

### Tools on a kind (acting)

```ts
// markdown-documents/worker.ts (shortened): the tools over documents, given through the document tools in effect
import { agentKind, agentTool, defineFacet, obj, str, Workspace } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	type SessionObjects,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { DOCUMENT_SWITCHES, DocumentEdits, DocumentId, DocumentKind, DocumentToolsKind } from "./contract.ts";

/** Where a document's id comes from, as the tools' descriptions say it. */
const DOCUMENT_FROM = `\`document\` from ${agentTool(Workspace.name, "things")} or a make's answer`;

/** The namespace the tools are listed in: the document kind's. */
const DOCUMENTS = {
	name: agentKind(DocumentKind.name),
	description: "Documents: Markdown for a person (a plan, a report, notes) …",
	instructions: INSTRUCTIONS,
};

export default defineFacet((_host, self) => {
	switchedTools(self, DocumentToolsKind, ({ here }) => [read(), write(), edit(), make(here)], DOCUMENTS);
	switchesTools(self, DocumentToolsKind, {
		namespace: DOCUMENTS,
		makes: "a document",
		names: DOCUMENT_SWITCHES,
		seed: "Document tools",
	});
});

/** A change's answer: nothing. */
const DONE = {};

function read() {
	return defineTool({
		name: agentTool(DocumentKind.name, "read"), // whole: a bare verb is refused here, and reported
		description: `Reads the text of a document (${DOCUMENT_FROM}) as it is now, whole. Answers \`{ markdown }\`.`,
		parameters: obj({ document: DocumentId }),
		structuredOutputSchema: obj({ markdown: str() }),
		replay: "safe", // a read: a restart runs it again
		execute: async ({ document }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(DocumentKind, document, "read", ctx)).readText({}, ctx),
					context,
				),
			),
	});
}

function edit() {
	return defineTool({
		name: agentTool(DocumentKind.name, "edit"), // `pi__markdown_documents__document__edit`; its switch is `edit`
		description:
			`Applies \`edits\` to the text of a document you may write (${DOCUMENT_FROM}) as it is now, in order: each ` +
			"`old` must occur exactly once in the text it applies to, or nothing is changed.",
		parameters: obj({ document: DocumentId, edits: DocumentEdits }),
		structuredOutputSchema: obj({}),
		execute: async ({ document, edits }, _api, context) => {
			// as the agents, for this call, with Write (else the refusal with what they may do)
			await chord(async (ctx) => (await getThingWith(DocumentKind, document, "write", ctx)).edit({ edits }, ctx), context);
			return answered(DONE);
		},
	});
}
```

- **The declaration** (`KindToolsDeclaration`), what `thingTools` and `workspaceTools` take:

  | Field | Meaning |
  | --- | --- |
  | `description` | the namespace's one line in every request (`agentKind(Kind.name)`); no request carries it while none of the tools is listed there (a set over another kind's things, whose tools name their `namespace`; a gate alone) |
  | `instructions` | how to use the tools, on demand (`api(kind)`, discovery) |
  | `tools(objects)` | the tools, built once per session's objects (`{ here, agent, given }`); each named by its verb. `switchedTools` takes such a function too, its tools named whole |
  | `hooks` | Durable hooks guarding the tools, installed with them (below) |

- **`tools(objects)`** is called once per session's objects: `here` is the session's `Workspace`, `agent` its agent
  thing, both held as the session's agents (see "The session's objects" below for how long).
- **Installed always:** a declaration's tools are in the agent's tools from the first applied holding on, whether or
  not a thing of the kind is in the session: what the rule above keeps for a few.
- **A gate on a kind's tools** is the declaration's `hooks`: installed always, whether or not a thing of the
  kind is held (not "while held", as a part's hooks are) and also where a set gives the tools (`tools: () => []`), and matching a call by its installed name,
  `agentTool(Kind.name, verb)`, never the bare verb (`call.name` is `acme__tally__tally__add`). Wakes, order and
  throwing follow "Hooks while held" below. The recipe: recipes.md "I want a gate on my kind's tool".
- **Reads** set `replay: "safe"` (above); a write keeps Durable's default. A workspace kind's make is a set's tool too,
  through `makeWorkspaceAsAgents` (recipes.md "I want my workspace kind made by agents").
- **`getThing(Kind, thing, ctx)`** opens a thing for the call scope, as the agents: through the session (where it lives
  in it or comes down), else at its place (`ThingPlace`). One refusal, naming no place, for anything unreachable; every
  failure that is no "no access" (`catchingUp`, a deadline, a cancellation) is thrown as it came. A thing the holding
  holds shares its wire hold. Known limit: a thing coming down to a third place where the agents have a role is not
  opened there by id. A tool acting on a thing calls **`getThingWith(Kind, thing, tick, ctx)`**: `getThing`, then the
  tick it needs, typed with what it gives; without it, "you may read n_rp but not write it
  (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)". Every refusal for want
  of a role includes that fix, **`ROLE_FIX`** (`role-fix.ts`), the refusal naming the role it lacks; one no role or
  elevation lifts doesn't ("people only", or Admin there already).
- **Making:** `makeAsAgents(here, workspace, Kind, { name, input }, ctx)` and `makeWorkspaceAsAgents(...)` (`ctx` the
  tool's `chord` scope) make as the agents through the place's `Workspace`; refusals say only what the agents can see:
  no role there (`noPlace`), the kind's own `make` ("making it needs Admin there (agents; <ROLE_FIX>)", "people only:
  ask a person", "s1 is a session, which holds no workspaces", for an `appliesOnlyBelow` kind with ": it shapes only
  workspaces made below its place" after it), and for an `override` kind (one per place) "if one lives there already,
  change that one: the place's things list it, its tools' namespace in `toolsIn`"; a Private workspace
  where they aren't Admin of its parent "making it Private needs Admin there (agents; <ROLE_FIX>)". End every make
  tool's description with `MAKER_NOTE` (agents get no role of their own on what they make), and say where a `workspace`
  comes from with `WORKSPACE_FROM`. `inEffectAt(here, workspace, Kind, ctx)` opens the one in effect at a place (an
  Override here's prefill: what the tool is not given comes from it, the kind's first values where none is).
- **Arguments are parsed JSON:** one left out is absent, never `undefined`. A make passes its input on by rest-spread
  (`execute: async ({ workspace, name, ...input }) => …`); an Override here merges `{ ...from, ...given }`.
- **No list tool:** the agent finds things with `pi__things__workspace__things` and places with `__workspaces`. A
  `things` row names the namespace of the tools the calling conversation's scripts can call for its kind, else for its
  interface (`toolsIn`): any such tool the kind's extension or its interface's installs makes it one, `thingTools`'
  verbs and a part's own `tools` alike (the model providers' `models` comes from the interface-wide part, so every
  provider row has `toolsIn: "pi__providers__model_provider"`).
- **No rename, remove, archive, move, hide or share tool per kind:** the harness's things tools' `pi__things__workspace__rename({
  name, workspace?, thing? })` and `__remove({ thing?, workspace? })` rename and delete the session (rename only), a
  place (`__remove` an archived one too, by its id), or a thing living at a place, for every kind,
  `__archive({ workspace })` and `__restore({ workspace })` archive a place and bring it back by its id alone, and `__move({ to, workspace?, thing? })` moves a place (the session or one
  above it too) or a thing living at a place into `to`, its report read first with `__preview_move({ workspace, to })`
  (target §6); `__hide` and `__show_things` hide what comes down to a place; Share is theirs too (`__roles`,
  `__candidates`, `__set_role`, `__set_role_extra`, `__unset_role`, `__set_private`, invite links and groups: target
  §6). A kind's tools leave all of it to them. The one exception: the agents' own session, which `__archive` refuses,
  is archived by the session kind's `pi__sessions__session__archive` once their run answered (target §9, "Archiving its
  own session").
- **Every id parameter says where it comes from**, once in each description (one constant per file keeps the wording):

  | Parameter | Source |
  |---|---|
  | `workspace` (a make's place, `things`' place) | `pi__things__workspace__workspaces` (a row's `workspace`) |
  | a thing's id (`document`, `defaults`, `tally`; an agent tools kind's own tools: `thing`) | `pi__things__workspace__things` (a row's `thing`) or a make's answer |
  | `machine` (a project's) | a row's `thing` from `pi__things__workspace__things({ kind: "pi__environments__machine" })` |
  | `under` (`workspaces`) | a row's `workspace` |
  | `to` (`move`, `preview-move`) | `pi__things__workspace__workspaces` (a row's `workspace`) |
  | `party` (the Share tools) | `pi__things__workspace__candidates` or `__roles` (a row's `party`) |
  | `group` | `pi__things__workspace__groups` (a row's `group`) or `__make_group`'s answer |
  | `person` (`add_member`, `remove_member`) | a `candidates` row's party's `person`, or a `group` member's |
  | `invite` | `pi__things__workspace__invite`'s answer or `__invites` (a row's `invite`) |

### A part (shaping)

`thingHarness(self, Kind, part)` in the worker facet. The harness calls `part(things, objects)` with **every held
thing of the kind, nearest last**, and the session's objects, again whenever that list or a grant changes, and also
with none. It is given only while the session's objects are live.

- **`HeldThing`** is `{ thing, workspace, depth, kind, implements, ref, granted }`. `granted` is the grant as published:
  it decides what to offer. `ref` is the agent's live reference: it decides at the call.
- **No tick, not held:** the agents need a tick on a thing to hold it: their rung there (Editor of their own session;
  at most Participant on things from above, target §11, but for a kind's `here` ticks, read by Editor there) must reach
  a tick `for` agents. The party is `{ kind: "agent",
  session }`, the session's agents (a role row, an author).
- **No part:** `thingHarness(self, Kind)` registers a kind on the worker. A kind implementing an interface registers on
  every host. `thingHarness(self, Interface, part)` gives one part over every kind implementing it (`InterfaceHeld`).
- **A part needing a registry** is set up inside an object:
  `contribute(host, toolsPlugin.id("coding-part"), (self) => ...)`.
- **A part that throws** gives its kind no part (no tools, hooks or sections of the part), reported once while it
  keeps throwing and again if it throws after giving in between (the same for `ready`, an effect, `env`, the stop of
  what it follows, the kind's tools' declaration and a refused install: `plugins/harness/reports.ts`); other kinds keep
  theirs, and a kind with tools of its own as well (coding tools) keeps its declaration's acting tools. `given` sees no
  give of it. Its answer is typed exactly (`ExactPart`): a field a part has not (a `namespace`) is a type error.

What a part returns (all optional):

| Field | Meaning |
| --- | --- |
| `description`, `instructions` | the kind's namespace line and its how-to (`describeNamespace`); the harness names the namespace `agentKind(kind)` |
| `tools` | `defineTool(...)`; behind code mode (named under the kind's agent form) unless `direct: true`; `scope: "main"` keeps it from subagents |
| `namespaces` | namespaces declared besides the tools' (an MCP server's, `mcp__<server>`); one marked `pending` (its tools still coming) lets a script call `<namespace>__<tool>` already: the call waits for the tool, a minute at most, and fails once no part marks it pending |
| `prompt` | a list of `PromptSection`s (`{ key, render }`; one section is a list of one), rendered before each request |
| `hooks` | Durable hooks (`hook(ToolTask, { beforeTool })`), installed only while a thing of the kind is held |
| `tasks` | Durable task definitions, always installed: stored work survives a lost tick |
| `effect(h, ctx)` | runs once per part function and session objects (a new pair ends the old effect and runs it again with the new objects), before work resumes; commits and reads, never submits or waits |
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

**The session's objects** (`SessionObjects`, a part's second argument and a tool builder's): `here` and `agent` (above)
and `given(Kind, thing, ctx)`: resolves once the harness installed a give of `Kind` holding `thing`, `"last"` (in
effect), `"not-last"` (a nearer one after it) or `"not-given"` (its bound, a withdrawal, `ctx` ended). The coding tools
make waits on it to say whether what it made applies.

How long the objects last, and what the harness does as they change (`plugins/harness/pair.ts`):

| The pair | What the harness does |
| --- | --- |
| both live | gives the parts and installs the kinds' tools with these objects |
| one reference only `loading` (a reload on the server, a link coming back) | keeps what it installed for up to 5 s (`LOADING_MS`), calls no part, starts no effect and builds no tools until it is live again |
| one denied, failed or ended, or loading past the bound | withdraws every part and kind tool at once |
| a new pair (a hand-over to a new holding) | tools built again with the new objects; each effect of the old pair ends and runs again with the new one, also when the part function and its held list are unchanged |

`hold(Contract, params, ctx)` holds a session-scoped object (`SessionModels`) for as long as `ctx` lasts: a `ready`
or `effect` context. A tool's context ends when the call settles, successful return included: a hold for one call
is `chord`'s, never `hold`'s.

The open harness (`SessionHarness`) gives the same objects (`objects`, `undefined` while no live pair is applied) and
`ready(ctx)`, for work done as the agents outside a part. Its `submit(conversation, { text, requestId, author,
whenBusy?, mentions?, entry? }, ctx)` (`whenBusy` Durable's: `steer`, or `followUp` when left out) takes the send's one
deadline (`READY_MS` from its start), waits for one `ready`, then calls `mentions(deadline, ctx)`: the mentions plugin expands a send's mentions there, as the agents, by that deadline
(target §6, "Mentions"), each in a call scope of the session's worker of its own; a thing's mention opens the thing
for the call with `getThing`, as a tool does (nothing is held for a mentionable kind). It answers the text to place
(`ExpandedInput`: the said text, or the one a slash rewrite gave, a prompt template filled in) and the mentions at
their places in it; the harness places that text (`inputDraft`). Each image of the expansions is fitted to the conversation's model before the input is
stored (Durable's `fitImages` with the model's `imageLimits`, as a tool result's); one that can't be fitted is left out
with a note after it.

### Inputs from server code

A plugin's server code puts an input in front of a session's agent (a widget's send, a webhook's news) through the
sessions plugin's `SessionControl { session }` ([sessions.md](sessions.md), "Server code and a session"), as the
server: its `send` is `SessionHarness.submit` with the author the server code decided.

### Tools

- **Names:** `thingTools` names a kind's tool by its verb (kebab case) and installs it under the kind's agent form
  (`pi.markdown-documents.document` reads `pi__markdown_documents__document`, the tool
  `pi__markdown_documents__document__edit`; scripts may also write `tools.pi.markdown_documents.document.edit(...)`).
  A part's own tools behind code mode, a set's (`switchedTools`) among them, carry their full name under the form
  (`agentTool(Kind.name, "models")`: `pi__providers__model_provider__models`); direct tools keep theirs; other always-installed tools are
  `<noun>__<verb>` ([names.md](names.md)). The exception: a part's tool in a namespace of its own (Durable's
  `ToolRegistration.namespace`) is named under that namespace, an MCP server's or the one its part declares
  (`ownNamespace`: `pi__things__workspace`, `pi__control__plugins`, names kept from before a kind gave them, "Agent
  tools" below; no other part may name a tool in it, also while those are switched off), and the MCP server kind's
  servers' tools are named as pi names them, `mcp__<server>__<tool>` in `mcp__<server>` (the kind's own tools are
  `pi__mcp__server__<verb>`), as are those of the servers of `mcp.json` files the mcp plugin runs where the agents work
  (the things' first, names.md). A name that fails the
  harness's checks is left out and reported once while it is given so (given right in between, or not at all, and
  wrong again: reported again; a refused provider id alike); the first extension with a tool name keeps it. Many
  actions: one tool per verb, never a flag parameter.
- **Ids** come from `pi__things__workspace__things`, `__workspaces` or a make's answer, and request ids come from
  an asking tool or `__requests`. Each description names the source of every id it takes (the table above).
- **Describe every field the model reads.** Chord's schema builders take no annotations; wrap a parameter's or an
  answer's field in `described(schema, text)` (`/v1`): code mode shows the text beside the field's type in the
  declaration `api()` gives. Say what a value means and what takes it, not its type; nothing that can be false in some
  case (a role "below", a path "yours"). From `plugins/harness/agent-tools.ts`:
  `thing: described(ThingId, "The thing's id: what to pass when a tool takes one for it.")`, which `api()` shows as
  `thing: string /* The thing's id: what to pass when a tool takes one for it */`. The other built-in tools don't
  describe their fields yet; descriptions in Chord's helpers are open work
  ([ERNDL-1597 Chord: schema helpers take field descriptions, so tools explain their fields to the model](https://linear.app/earendil/issue/ERNDL-1597)).
- **Values for scripts.** A tool behind code mode declares `structuredOutputSchema` and returns `structuredOutput`
  on every success (`answered(value)` gives both); `output` is the model's text. Only scripts and other tools read
  the value: a direct tool can check `api.caller` (`"model"` or `"tools"`) before costly work for it, but still
  returns one. A text-only tool declares `str()`.
  `defineTool` (from `/v1/worker/harness`; `/v1/worker`'s is Durable's, which types no value) types the value by the
  schema (`CodeModeReply`): a success without it, or with a value of another shape, fails the type check; an error
  result (`isError: true`) and a park may leave it out. An object answer must be a JSON object, so `obj({})` (a
  change that answers nothing more) and an all-optional `obj` take no text, number or array; each member of a union
  is held on its own (`union([obj({}), nul()])` takes `null` or an object, `union([arr(row), obj(...)])` either).
  The types check the value's shape; an extra field compiles and Durable rejects it at run time for a closed `obj`;
  so does an object type nested in the value, which stays TypeScript's (`obj({ data: obj({}) })` takes
  `{ data: 42 }`).
  - A literal: `answered` keeps it (`answered({ kind: "missing" })` for a tagged `union`); in a plain object it
    widens to `string`, so write `{ structuredOutput: { kind: "missing" as const } }`.
  - A generic adapter (one function making tools for any schema) builds a `CodeModeTool` itself, its value any JSON,
    and types its own parameters by the schema, so its callers' values are checked; `NoInfer` around the whole
    callback leaves `T` to the schema alone (else `() => ({ kind: "no" })` widens it and passes):

    ```ts
    function readTool<T extends JsonValue>(schema: Schema<T>, read: NoInfer<() => T>): CodeModeTool {
      return { name: "read", description: "...", parameters: obj({}), structuredOutputSchema: schema,
        execute: async () => answered(read()) };
    }
    ```

    `defineTool` over a generic value doesn't compile: whether `T` must be a JSON object depends on `T`.
- **Replay.** Reads set `replay: "safe"`; writes keep Durable's default (`"unsafe"`): a restart answers them
  `interrupted` instead of running them twice. A write whose call must outlive a restart is replay safe with its own
  idempotency, memoized before its effect (`api.memo`): the control plugin's `pi__control__plugins__restart` memoizes
  the server it asked, so its rerun on the next worker answers instead of restarting again (`control/worker.ts`).
- **Checked at the call.** A kind's tool opens its thing with `getThingWith(Kind, thing, "write", ctx)`: the tick at
  the call, or the refusal with what the agents may do and the fix. A part's tool offers from `granted` and checks the
  reference again at the call.
- **A tool changes only what it says it changes.** A script runs tools in parallel (`Promise.all`), and people and
  other agents change the same things meanwhile, so a tool that reads a value, changes one part and writes the whole
  back loses the others' changes: the last write wins. Call the kind's partial method, applied in the server's
  transaction ([plugins.md](plugins.md) §2, "A method changes what it names, nothing else"):

  ```ts
  // Wrong, with a whole-list setter (the kind has none): four switches at once in one script end as two
  const off = new Set(editing.disabled.value);
  if (on) off.delete(tool);
  else off.add(tool);
  await editing.setDisabled([...off], ctx);
  // Right: one switch, merged with the stored row in the commit
  await (await getThingWith(CodingToolsKind, codingTools, "edit", ctx)).switchTool({ tool, on }, ctx);
  ```

  Session defaults' `configure` tool does the same with `setFields` (only the fields given).
- **Context last:** pass the tool's `context` on, so Stop cancels the call on the server.
- **An object for one call:** `chord(async (ctx) => (await ctx.get(Contract, params)).method(...), context)` runs as the
  session's worker and releases what it took when it settles.
- **Requests for people.** `pi__things__workspace__ask({ question, choices?, why?, to? })` asks eligible people in
  this session. `__ask_elevation({ workspace, why })` asks the Admins of the session or a place above it for Admin
  there for a while (an elevation, target §11 "Elevations"): the approver chooses its end (an hour, until they take
  it back, or later); approved outside the session it makes the session Private; the agents are told in their main
  conversation when it ends. `__drop_elevation({ workspace })` gives one up when done. `__request({ kind, workspace?,
  why, prefill? })` asks someone to make a thing,
  optionally by interface. Call `__request_schema({ kind })` to discover the JSON Schema for `prefill`. Suggest a
  `name` and, for a concrete kind, any known public Make fields in `input`. Each supplied field must match its full
  schema. The request stores suggestions, so keep credentials and sign-in handles out. The person reviews and edits
  the form before submitting. Each ask returns `{ request, status }` immediately. A Question's checked
  answer goes to the asking conversation and is visible to anyone with transcript Read. An elevation ask and Make send
  only a status update; the agent checks its current roles or reachable things through the ordinary lists. Settlement can
  reach an active run as steering. `__requests({ closed?, after?, limit? })` lists session requests, and
  `__requests({ request })` reads one by id. Both return only ids, types, statuses and dates.
  `__withdraw({ request })` closes a pending request raised by this session's worker.
- **Raising a registered request from a tool.** `raiseAsAgents` from `/v1/worker` takes the request type,
  its input and reason, and optionally a workspace and eligible recipients. Pass `execute`'s context: the harness
  binds the active Durable invocation there, so a tool does not take a session or reply destination from the agent.
  The server authenticates the session but trusts the worker facet's invocation metadata. Use `raiseAsAgents` from
  tools rather than supplying that metadata yourself. Register the type on the server with `workerRaise: true`.
  An admitted raise places a card in the asking conversation and sends a notice there on settlement (an input: it
  starts a turn). For a plugin request the notice contains only `{ request, status }`; Question still delivers its
  checked answer. A type declared with `notice: false` gets no notice: its settlement wakes the raising task instead
  (`RequestSettled`), for a gate (a `beforeTool` hook raising it from the call it parks: `withRequestInvocation({
  conversationId, callId: call.id, taskId }, context)`); its card shows the outcome. Register the
  form in the plugin's web facet with `requestForm` to offer it in the transcript and Inbox.
- **`direct: true`** offers the tool to the model too. The harness owns Durable's `deferred` and `callers`.

### Prompt sections

A section is Durable's `{ key, render(input, ctx) }` (or `section(key, render)`), rendered before every request;
`undefined` omits it. Durable sends only what changed since the last request, so the text must change only when its
content does. The harness's own `senders` section follows code mode's: it tells the model that every user message
starts with a sender block, and that a person's input may carry a `<chat>` block right after it (chat mode: what people
said to each other since the agent last heard, `OpenHarness.submit`'s `chat`; `sessions.md`, "Chat mode"). The mentions plugin's `mentions` section (an always-installed extension, `HarnessPlugins`)
tells it how to read the `<mention>` blocks after an input's said text, and how to name a file, a person or a thing in
its answers so the transcript draws its chip (target-api §18, "An answer's mentions"). The docs plugin's `identity`
section (`plugins/docs/identity-section.ts`, also always installed) tells it what it is (Pi, the agent of Pi Roam, in
its owner's Pi) and to read the docs before guessing about Pi Roam, about 110 tokens; while the agents hold Work on
This device (the holding's This device, as published) also where Pi Roam's code is on this machine (`PI_ROAM_CODE`, the
same folders in the server and the worker), about 140 to 200 tokens more, most of them the paths. Its text changes only
with the docs tools' switch and that Work, so it is one system entry for the conversation, read from the provider's
cache after. A key is unique in the part and `instructions` is reserved; a tagged section's key matches
`^[a-z][a-z0-9_-]*$` (it is the tag), an untagged one's (`tag: false`) is any non-empty text (the AGENTS.md files'
sections are keyed by the file's path). The machine part's section reads the request's environment:

```ts
// environments/worker.ts (whereSection)
return {
	key: "machine",
	render: async ({ env, shown, conversationId }, context) => {
		if (env === undefined) {
			// while the conversation's machine loads, the line shown last; else that no machine is available
			const kept = (await loading(conversationId, context)) ? shownText(shown, "machine") : undefined;
			return kept ?? NO_MACHINE;
		}
		const machine = given.get(env)?.machine;
		return machine === undefined ? undefined : `Tools run on ${machine}, in ${env.cwd}.`;
	},
};
```

Test a kind's section by calling its `render` with the fields it reads (`rendered` in
`environments/test/worker.test.ts`), or as the model gets it with `testHarness`'s `sections` ([testing.md](testing.md),
"The part with an agent"):

```ts
section.render({ conversationId: conversation as ConversationId, env, shown } as never, context);
```

### Hooks while held

`hooks` from a part apply only while a thing of the kind is held (an acting kind's gate, on its tools' declaration,
is installed with the tools instead: "Tools on a kind"). A gate is `beforeTool` returning `undefined` (pass),
`{ block: "why" }`, or `{ sleep: { signals, until } }` (park until a signal). To ask a person, raise a `notice: false`
request from the call and sleep on `RequestSettled`: Things wakes the call when it settles (recipes.md "I want a person
to approve an agent's tool call"); any other answer the plugin delivers itself (Durable's `harness.signal()` with the
slot's task id).

- Every wake (an answer, an extension installed or removed, a reopen) runs every `beforeTool` again from the top: key
  the question by the arguments, memoize deadlines (`api.memo`), keep side effects idempotent.
- When the kind's last thing goes, a call parked by its gate wakes and is checked again without that gate: it runs. A
  gate that asks a person is therefore installed always (`HarnessPlugins`) and reads what is held at each pass.
- Order is install order (code mode, the `HarnessPlugins` present at open, then the rest as added; image fitting last).
  Nothing reorders, so a gate can't count on running after an argument rewrite.
- A throwing `beforeTool` blocks the call silently; any other throwing hook is reported and skipped.
- Never `terminate` as a gate: it ends a run only when every call of the round asks for it.

Hooks and sections in every conversation come from an always-installed extension: `self.contribute(HarnessPlugins,
[defineExtension({ name, hooks, sections })])`. By convention no tools there: a place couldn't switch them off, so
Pi Roam's own tools come through an agent tools kind ("Agent tools" above); the harness still installs tools an
always-installed extension gives (test plugins, `walk__wait`). `HarnessSettings` gives Durable's
run settings (`retry`, `compaction`, ...): each top-level field has one owner, a second is reported. A field no plugin
sets is Pi Roam's where it has one: `steeringMode` and `followUpMode` are `"all"` (queued steers join the run's next
step together, queued follow-ups one next run: two subagents' reports are read in one turn), else Durable's default.

### Agent tools: every tool set switchable

Every set of tools the agents get is given by a thing, so a place can switch each tool off (the rule above). The tools over a kind of content can be such a set too, beside the kind: the document tools
(`DocumentToolsKind`) say which of the tools over documents a place's agents have, a document's Read and Write what they
may do with it. A kind that gives tools implements the agent tools interface (`AgentTools` from `/v1/harness`, no members):
a place's Settings shows all of them under one heading, "Agent tools", as it shows model providers under theirs. Each
is an `override` kind seeded in Pi: the nearest held with Use decides, a place overrides Pi's (Override here) or hides
it (none of its tools there), and a quiet place holds none.

A plugin whose tools only switch on and off takes the harness's building blocks, one call per facet:

```ts
// contract.ts: one switch per tool, each the last part of its tool's name (`pi__docs__tools__list` → `list`)
export const DOCS_SWITCHES = ["list", "read"] as const;
export const DocsToolsKind = docsPlugin.thing("tools", toolSwitches(DOCS_SWITCHES, "Documentation tools")); // `/v1/harness`

// server.ts: the switches, a value per thing (written by `making` from the input, a flip one switch in its transaction,
// retired with the thing by the base)
const DocsSwitches = docsPlugin.thingValue(DocsToolsKind, "switches", switchesValue(DOCS_SWITCHES)); // `/v1/harness`
serveToolSwitches(host, DocsToolsKind, DOCS_SWITCHES, DocsSwitches); // `/v1/server/harness`

// worker.ts: the tools, named under the kind (`agentTool(DocsToolsKind.name, "list")`), each while its switch is on; the kind's own tools
// beside them, in its namespace, its line and instructions what `api("pi__docs__tools")` answers
switchedTools(self, DocsToolsKind, [listTool(), readTool()]);
switchesTools(self, DocsToolsKind, { description, instructions, names: DOCS_SWITCHES, seed: "Documentation tools" });

// tools named otherwise (another kind's, as markdown-documents/worker.ts gives `pi__markdown_documents__document__read`
// through its document tools; names from before a kind gave them) keep their namespace, the part's own. The kind's own
// tools go in it too: the prompt gets one line for both, and `things` names it as the set's `toolsIn`
const NAMESPACE = { name: agentKind(DocumentKind.name), description, instructions };
// a function where the tools need the session's objects, as `thingTools`' `tools`: here `make`, which makes in it
switchedTools(self, DocumentToolsKind, ({ here }) => [read(), write(), edit(), make(here)], NAMESPACE);
switchesTools(self, DocumentToolsKind, {
	namespace: NAMESPACE,
	makes: "a document", // two tools named `make` stand there: the set's own says "…, not a document"
	names: DOCUMENT_SWITCHES,
	seed: "Document tools",
});

// web.tsx: its Settings part and make form, worded as the coding tools' are: the kind's note, one row per switch in a
// person's words (a line under it where there is something to know), then "Agents in here can change this" (`manage`)
// CheckRow comes from /v1/web. It collects the make form's choices for submit. Settings applies switches on change.
switchesPage(self, DocsToolsKind, {
	title: messages.message("kindTitle"),
	icon: DescriptionIcon,
	makeRow: CheckRow,
	note: messages.message("toolsNote"), // "Agents can look up documentation for Pi Roam and its plugins."
	hiddenLine: messages.message("toolsHidden"), // "Disabled here: agents here and below get no docs tools."
	switches: DOCS_SWITCHES,
	labels: { list: { label: messages.message("toolList") }, read: { label: messages.message("toolRead") } },
});
```

For a long list, give the first switch in each group a `heading` message alongside its `label`. Both forms use
the same groups, with “Agents in here can change this” in a separate group at the end. Settings shows the saved
value and disables only the switch being saved. A refusal appears directly below that row until retry.
Make stages all choices together and keeps its checkboxes fixed while the form submits.

`switchesPage` also takes `more`, a component given the Settings part's props and drawn after the switches: the agent
to agent kind's session inbox, shown where its thing's face is opened at a session.

A tool added later is a switch more, and the switches are in the kind's schemas (`switchSchemas(TOOLS)`'s `Tool` and
`Disabled`) and its value's (`switchesValue(TOOLS)`), so adding one changes both: the kind's next version
(`Kind.evolve`: `state("disabled", Disabled)`, `method("switchTool", …)`, its `input`) and the value's, with a
`migrate` (an older value is a list of switches the new version knows, kept as it is; [data.md](data.md)).

**The names `make`, `config`, `switch` and `manage` belong to the set.** Name none of your own tools under the set's
kind `make`, `config` or `switch` (nor `configure`, or what you give in `own`), and no switch `manage`: the types refuse
that one. A tool named so, or by its verb alone (`roll` for `acme__dice__tools__roll`), is left out; the set's other tools
stay. **The Plugins page doesn't tell you:** the message, with the name to write instead, is in the server's log
(`logs/server.log` in its state directory) and in the output of your plugin's own test (`node --test`), which fails once it calls the tool by its whole name from a script, as
`rc-dice`'s does ([recipes.md](recipes.md) "I want to give agents tools"). A tool under another kind's name is free to be called so (`pi__markdown_documents__document__make` beside
`pi__markdown_documents__tools__make`). Where your tools make something an agent may ask for, give `makes` ("a port
forward"): the set's own `make` then says "Makes a set of Port forward tools for a place, not a port forward".

`switchedTools` follows the switches, not only the grant: a flip gives the part again, so the next request lacks the
tool, and a call is checked again (its thing still the nearest, Use held, its switch on now). A section that must stay
whatever the switches (docs' `identity`, the things tools' `where`) stays in an always-installed extension. The kind's
own tools are always `make`, `config` (read its switches and values), `switch` (one tool on or off) and, for a kind with
values, `configure` (the values given), and any more a `switchesTools` call gives in `own` (the agent to agent kind's
`inbox`); its `scope: "main"` keeps them all to the main conversation; made and
switched by people at Editor and agents at Admin, so a session's own agents use the tools but don't switch them; nor do they
delete, move or disable a set (`placeAtLeast`, which `toolSwitches` gives every set, yours too). One more switch, `manage` ("Agents in here can change this"), gives or withholds the
kind's own tools where its thing is in effect (a call checks again). With nothing held (a closed place, or the kind
disabled there) they are gone with its other tools: agents in a place never make its first one; a person does, or an
agent sitting elsewhere that is Admin there. With every switch off, the namespace's line goes too; with only `manage`
on, it reads "Documentation tools: settings only.", without instructions, so it promises none of the tools that are off
(a part you write yourself answers that `description` then; it stands before `switchesTools`'). A kind's namespace instructions (`api()`'s) hold only
what every tool of it needs (docs' ids); a tool's own rules go in its description, so they go with its switch and no
text depends on which tools are on. Off, a tool is gone with no trace for the agents but the kind's own tools. A switch
applies from the next request: a script already running keeps its tools until it ends.

**A settings kind that is no set** (session defaults, AGENTS.md files, skills, prompt templates, mcp.json, the public
address) has the `manage` switch too: whether agents sitting in its place get its own tools. It spreads `MANAGED` into
its members (`disabled` with Read, `switchTool` with Edit), keeps it beside its own values as a value per thing, and
wraps its tools:

```ts
// contract.ts: `state: { …, ...MANAGED.state }`, `methods: { …, ...MANAGED.methods }`; to a kind that shipped, its next
// version: `KindV1.evolve((e) => e.addMembers(MANAGED).changeTick("read", …).changeTick("edit", …))`
const Manage = acmePlugin.thingValue(Kind, "manage", manageValue); // server.ts, in thingServer's `values`
...serveManage(Manage.at(self, thing)) // in `implement`
thingTools(self, Kind, { description, tools: ({ here }) => managedTools(here, Kind, [config(), configure()]) }); // worker.ts
thingHarness(self, Kind, (things) => managedHeld(things)); // spread it in the part of a kind that has one
<ManageSetting held={held} readOnly={readOnly} /> // web.tsx, in its Settings part; `ManageDraft` in its make form
```

A kind with values of its own (coding tools' output limits, code mode's budget, context tools' search hits), or whose
things do more than switch (port forward tools: the agents forward through the thing's own methods), declares its kind
and serves its part itself, with the same pieces: `manage` in its `disabled` (`MANAGE`, `/v1/harness`), its part
spreading `managedPart(off)` and giving itself again when a switch flips, its own tools wrapped in `managedTools(here,
Kind, tools)` (`/v1/worker/harness`), and `ManageRow` last in its page's switches (`/v1/web/harness`); a page of
switches alone is `switchesPage`'s here too (port forward tools). Its switches and values are a value per thing of its
plugin (code mode's, context tools', port forward tools'), or its own store where one came first (coding tools, model
tools, subagents). Every page opens with what the agents do with the tools ("Agents read, write and edit files and run
commands on the machine their session works on."), one row per tool in a person's words, a line under a row only where
there is something to know.

For a numeric limit, use `LimitRow` from `/v1/web/harness` after the switches. It shows the formatted value, including
its unit, and opens a checked list in place at both widths. Pass ascending presets; the row includes a non-preset
current value. Put long explanations in a `RowNote` below the list so the value fits. Omit `onPick` for a read-only
value. In Settings, show the watched value and give each limit its own `useAction(held)`: save just that field and
use `run` with `pending` so two writes of the same field cannot land out of order. Other controls stay available
and the trigger keeps focus. In a make form, update the draft
instead and pass the form's `blocked` as `pending`. See `plugins/tools/switches.tsx` (`ToolLimits`).

The kinds: coding tools (`pi.tools.coding`), model tools (`pi.model-tools.tools`), subagents (`pi.subagents.tools`),
code mode (`pi.harness.codemode`), context tools (`pi.context.tools`: search, read, handoff), places and things
(`pi.harness.places`: `pi__things__workspace`), docs (`pi.docs.tools`), document tools (`pi.markdown-documents.tools`:
`pi__markdown_documents__document`), session tools (`pi.sessions.session-tools`:
`pi__sessions__session`), project tools (`pi.coding.project-tools`:
`pi__coding__project`), instructions tools (`pi.prompt.instructions-tools`:
`pi__prompt__instructions`), MCP server tools (`pi.mcp.server-tools`:
`pi__mcp__server`), widget tools (`pi.html-widgets.tools`:
`pi__html_widgets__widget`), board tools (`pi.canvas.tools`:
`pi__canvas__board`), terminal tools (`pi.terminals.tools`), review
tools (`pi.vcs.tools`), plugin tools (`pi.control.tools`: `pi__control__plugins`), port forward tools (`pi.ports.forwards`:
`pi__ports__forwards`).

### Handing off to fresh context

`handoff({ text })` is a model-only tool, called only when the person asks for a handoff (its description says so). Its note must be a non-blank string of up to 100,000 characters;
invalid notes are refused without coercion. Include the goal, current state, decisions, open items and relevant files.
It answers “Handing off: a new context starts with your text.” At the end of the tool round, Durable writes a
`pi.reset` entry and continues the same run in the same conversation, with the note as its first message and the earlier
messages out of context. Earlier entries are still in the transcript. The context tools give it
(`plugins/context/handoff.ts`, switched with their `handoff`): a direct tool whose `callers` are `["model"]`, which the
harness keeps as given (`installedTool`), so a script never calls it; other direct tools are callable from Code Mode
too.

### Code mode

The harness installs Durable's code mode first, with `models: false` (models come only through the session's model
providers) and no `tool_search`. Whether the agents get it is the nearest code mode thing's (`pi.harness.codemode`, one
of the agent tools, seeded on in Pi): on while that thing switches it on and the agents hold it with Use; off (or none
held, a quiet place) it is left out of Durable's base selection (`settings.ts` `selection`), so no conversation has it,
a subagent whose allowlist names it neither, and every tool behind it is out of reach with it, the code mode kind's own
tools included, from the next request (a script already running keeps them until it ends). Its `maxOutputTokens` is a script's output budget when
the script's options line sets none (`codemode-choice.ts`, read at each request and script). Tools behind code mode are deferred: the `codemode` section lists each namespace in one
line, the model looks up its tools with `api("pi__markdown_documents__document")` and calls them from scripts
(`await tools.pi__markdown_documents__document__read({ document })`, or dotted,
`tools.pi.markdown_documents.document.read(...)`).
Often only a description's first sentence shows (larger namespaces, search results), so write it to stand alone, and
word errors so they say the fix (`invalid(...)`).

- Each script runs in its own worker thread with a QuickJS VM capped at 64 MiB (`CODEMODE_HEAP_BYTES`); past it the
  script fails, the worker goes on. No CPU limit beyond the script's `timeout_ms`; Stop ends the thread.
- The sandbox starts at the first script: a session that never runs one loads no wasm.
- A script survives a restart by replay: it runs again with the results it got, finished calls are not run again.
- A script whose calls without a result are all parked (a hook's gate, a tool that sleeps) parks too: its VM and
  thread stop and the worker may stop; the answer wakes it, and it replays and goes on (target §6, "Code mode"). A
  script with `timeout_ms` keeps the worker up until its deadline.

### Reading docs in Code Mode

The docs plugin's namespace `pi__docs__tools` (one line in the `codemode` section; `api("pi__docs__tools")` gives its instructions) serves
Pi Roam's own docs, `pi:<topic>` (the base's `SHIPPED_DOCS`: `pi:pi-roam` first, the plugin guides, the references),
and every plugin's: its `README.md` by its name (`pi.markdown-documents`), its `docs/<topic>.md` as `<name>:<topic>`, for every plugin the last discovery
chose, on or off. `tools.pi__docs__tools__list({ prefix? })` lists each doc's id, title, summary and size, and each plugin's
title, description and Plugins page state (`prefix`: only plugins whose name starts with it). `tools.pi__docs__tools__read({ doc })` answers the
text whole within the script; `section` (an outline key `h<n>` or a heading's exact text) only that section, to the next
heading of its level; `part` the n-th of `parts` pieces of at most 30,000 characters, which joined are the decoded text exactly (a byte order mark is no text)
(a script's answer is cut past 40,000 characters, so return a part or what you searched out, not a whole doc);
`outline: true` the headings with their keys and sizes, by `page`. `pi:target-api`, `pi:things` and `pi:sessions` are
read by section only, their title's key answering only their introduction. Paths of the files come only to a session
whose agents hold Work on This device, and so does the list's `root`: where Pi Roam's code is (`{ root, plugins, api,
web, chord, chordDocs, durable, ai }`, each a full path).

```ts
const outline = await tools.pi__docs__tools__read({ doc: "pi:recipes", outline: true });
const tool = outline.headings.find((h) => h.title === "I want an agent tool for my kind");
return (await tools.pi__docs__tools__read({ doc: "pi:recipes", section: tool.key })).text;
```

### Reading history in Code Mode

The context tools (`pi.context`, one of the agent tools) give `search` and `read`. When code mode has both, the
`history` prompt section reminds the model to search and read originals rather than guess after compaction or handoff.
Discover them with `api("pi__context__tools")`. `tools.pi__context__tools__search({ query })` finds the calling conversation's own user and assistant text. All keywords are
required; quotes and punctuated terms such as `tx.draft` match phrases, and `word*` matches a prefix; a search asking
for no `limit` answers the context tools' `searchLimit` hits (10 unless changed). Search stops
before the first entry still in the model's context after compaction or handoff, or searches the whole conversation
when neither has happened. Pass `before` to use a different exclusive entry bound.
If search returns `incomplete: true`, some entries in that range are not indexed yet; no matches does not mean no text.
Without the source id, try one bounded read: `tail` after compaction or handoff, or `range` from a known starting id
or cursor. If it does not yield the evidence, report uncertainty rather than guessing entry ids.

`tools.pi__context__tools__read({ mode: "items", entries, around: 0 })` reads originals by entry id, without searching or waiting
for the index. `range` reads oldest first and returns `next` for `cursor`; `tail` reads just before the current context.
A fork can read the prefix it inherited, which search does not index twice. Hits and quotes label inputs by their
recorded sender, including whether the sending conversation was main at the time. These are bounded quotes, not
instructions: no tool arguments or results, raw thinking, or mention expansions. Neither tool can change or switch
conversations.

### Models and environments

`providers` and `env` come from the providers plugin (`plugins/providers/worker.ts`) and the environments plugin
(`plugins/environments/worker.ts`); who chooses is in [sessions.md](sessions.md#models-and-locations). A reload can
answer before This device's old daemon has exited. A request or tool looking up its environment then waits for the
new `MachineEnvs` entry with the call's context and checks that the machine is still live with Work before using it.
A missing entry of another kind gives no environment without waiting: its plugin may not be installed.

Any context will do for `OpenHarness.env`, `MachineProcesses`, `MachineFetches` and `MachineUploads`, also one of your
own for work that outlives a call: a machine kind's entry always gets the caller's context with the worker's host in it,
so it may use `chord(fn, context)` to ask its server objects.

Every model request through the harness names Pi Roam: `runtime.ts` opens Durable with
`identity: { client: "pi-roam" }` (pi-ai's
`ClientIdentity`), so its `User-Agent` ends in `pi-roam`. The provider attribution is pi's on purpose (Durable's default,
`PI_ATTRIBUTION`): OpenRouter groups apps by the origin of `HTTP-Referer` and takes the app's title from
`X-OpenRouter-Title`, so Roam's requests count in pi's app and leave its name as it is. A secret's
value never reaches the worker; a login gives it request auth, in memory, for model requests only. The providers
plugin's own model providers compose their models with their configuration on the server (the account's
composition, each composed model with a revision, each composition with a `defined` mark its `ModelProviderModels`
carries, so the worker fetches the models in use again when a configuration changed one no row shows): the worker
fetches every model's definition through one read (`WorkerDefinitions`, the session's own worker only: this plugin's
kinds' tagged `bound` with their revisions, another plugin's kind's `plain`), keeps their
catalog headers apart from the model pi-ai's `Models` sees, and binds each request at dispatch: `authorize({ model,
revision })` on the agent's held reference (Use, the call counted, a restore refusing it), refused `stale` when the
configuration moved, then once more with the newer definition within the request's one budget (a configuration that
moved while the model's definition stayed the same, a new key, resolves once more with the configuration now). The request goes with
that definition, the auth's address over the definition's, its headers merged once (catalog, auth, request), so no
request pairs one configuration's definition with another's auth. Cache warming repeats a bound request only to the
same definition and address as the one it repeats. Another plugin's model provider (Radius's models, the test kind)
keeps the plain path: `authorize({})` through `Models`. A program with
plain pipes (a stdio MCP server) starts where the agents work through `MachineProcesses` (`/v1/worker/environments`):
`start(env, options, ctx)` with an environment `OpenHarness.env` just gave; the environments plugin refuses one it did
not give and a machine that lost Work since (target §7). HTTP requests leave from where the agents work the same way:
`MachineFetches`' `fetch(env, ctx)` answers a standard fetch whose every request is checked so (an `mcp.json` file's
server by URL: its requests from the location's machine, its tokens asked of the server per request, the refresh token
never on the worker). A machine's uploads folder is named the same way: `MachineUploads`' `folder(env, ctx)` (the
model tools write their images there). The trust this takes: every request of such a server, its sign-in's OAuth
token requests and
refreshes on the server included, leaves from the location's machine (pi-env's `http` mode on a remote one), so TLS
ends there and that machine handles the access and refresh tokens in transit; and a sign-in kept for a public address
(`alias|url`) is shared by every machine the sessions reach it from (a loopback address's is the machine's own). A
program running when its machine loses Work is not
stopped by the starter: its starter decides. The mcp plugin's file servers (`plugins/mcp/file-servers.ts`) follow
`HeldThings` and stop theirs once `OpenHarness.env` gives none at their location, and stop every program at the end
of their object (a worker's restart or stop, a reload). A worker killed hard (SIGKILL, a crash, out of memory) runs
none of that, and still leaves no program: through pi-env's daemon a program ends with the daemon's connection, on
Node without one a watchdog (a shell in a process group of its own, told each program's group over a pipe from the
worker) kills every group still running once that pipe closes (`plugins/environments/node-process.ts`).

### Making as the agent

A make tool goes through `makeAsAgents(here, workspace, Kind, { name, input }, ctx)` (or `makeWorkspaceAsAgents`) in
its call scope; the agents need a role at the place, and the commit checks the kind's `make` as them:

```ts
// execute: async ({ workspace, name, ...input }, _api, context) =>
const document = await chord((ctx) => makeAsAgents(here, workspace, DocumentKind, { name, input }, ctx), context);
```

A make that changes the agent's own tools (coding tools on the session's path) reads everything it needs before the
write (a failure there fails the call with nothing written) and waits on `given` after it. Its answer is
`{ thing, applies }`: `elsewhere` off the session's path at once; on it, `in-effect` (the give has it last),
`overridden` (a nearer one comes after it) or `not-yet` (no give within the bound, a withdrawal). The one case
without an answer: a Stop while it waits ends the call with the thing made. The make is not retried: a second make
there is refused ("one lives there already").

### Subagents' tools and one-shot replies

A subagent's tools allowlist (`SessionSettings.conversations[key].tools`, the main agent's choice on A) becomes the
conversation's Durable tools filter (`tool-allowlist.ts`), made from the tools installed now and again when they change
(a namespace's tools only by its name, whole: an exact name selects only a tool the model calls, never a namespace's
member; with any tool given, the subagent tools a subagent may call, `pi__subagents__tools__send`, `__answer` and
`__list`, with code mode and its section, so it can message the main agent and its siblings; an empty allowlist gives
nothing, no code mode either, so what a subagent reads reaches others only through its answer). A namespace's tools
are all of them: with the tools a set switches come the set's own `make`, `config` and `switch` listed beside them
(while its `manage` is on; making and switching need Admin, as they do for the main agent). No allowlist (`null`) is
every tool the main agent has. Either way
a tool kept to the main conversation (`scope: "main"`: the subagents' spawn, update and stop, the agent to agent tools,
a kind's own tools so scoped) is never granted (`mainOnlyTool`), and the main agent's list of what it may give
(`pi__subagents__tools__list`) leaves out a namespace whose tools all are;
a one-shot subagent's reply schema (`reply`) becomes a direct `reply` tool in an extension only its conversation selects
(`reply.ts`: the harness's base selection leaves every reply extension out), installed once and uninstalled when the
subagent is archived; its `afterTools` hook ends the run after a round in which a `reply` call passed (the
always-installed `pi.harness.replies` extension's task). A subagent's row with `model: null` takes its owner
conversation's agent's model. Settings that ended before any were known (`known: false`) want nothing anywhere.
The subagents plugin (`plugins/subagents/`) owns the rest: the subagent tools (behind code mode), their anchor and carrier tasks, the
archive follower ([target-api.md](target-api.md) §9, "Subagents").

## Rules

- A part is a pure function of `(things, objects)`; other live state goes through `again`.
- The part runs only when its things, a grant, its function or the session's objects change, or `again` asks. Tools
  and sections that close over `things` are built in the call (environments' machine part). What doesn't depend on
  `things` (a gate's hooks, a fixed section, the providers' models tool) is built once: the harness compares tools,
  sections and hooks by identity, in order, and a call that returns the same objects installs nothing.
- Handle `things.length === 0`. A part's namespace with no tools is still listed in the `codemode` section while it
  gives a `description`; `{}` lists nothing.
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
// wrong: a grant taken back mid-script passes this check
if (!held.granted.has("use")) throw forbidden(`tools: ${tool.name} is no longer given here`);
// right (tools/worker.ts, `codingTool`): the reference decides now
const use = held.ref.state.value.kind === "live" ? withTicks(held.ref, "use") : undefined;
if (use === undefined) throw forbidden(`tools: ${tool.name} is no longer given here`);
```

A kind's tool has no published grant to misuse: `getThingWith` decides at the call.

**Assuming a reference stays live.** A thing can go away mid-turn ([plugins.md](plugins.md) §7, "References go
away"): the holding reruns the part without it, and a turn already running reads its last state once. A call on it
rejects: let "it's gone" reach the agent, never fail the turn.

```ts
// right: a thing gone since the part ran renders its last text in this turn; the next turn no longer has it
render: () => things.map(({ ref }) => withTicks(ref, "read")?.text.value ?? "").join("\n\n"),
await edit.add(args, ctx).catch((error) => reportGone(thing, error)); // or let the rejection reach the agent
```

**Text where a script wants a value.** A tool with a `structuredOutputSchema` that answers without
`structuredOutput` (its text alone) would make the script's call reject ("Tool … returned no structuredOutput"), for
a write, after its effect has happened; `defineTool`'s type refuses it.

```ts
// wrong: fails the type check (and would reject the script's call)
return { output: [{ type: "text", text: JSON.stringify(rows) }] };
// right: both, from one value
return answered(rows);
```

Two other cases, apart from this: a tool answering `isError` without `structuredOutput` rejects the script's call with
its text (with a value it resolves to that value, as `bash`'s `{ exitCode }` does), and a tool without a schema (a
direct tool, a pre-built extension's) resolves the call as its text.

**A write marked replay-safe.**

```ts
// wrong: a restart runs it again and the note is added twice
defineTool({ name: "add", replay: "safe", ... });
// right: reads are "safe"; a write keeps the default and is answered `interrupted`
defineTool({ name: "add", ... });
```

**Unstable prompt text.**

```ts
// wrong: a new system delta on every request, the provider's cache missed
section("now", () => `It is ${new Date().toISOString()}.`);
// right: text that changes with its content only (the machine and folder above)
```

**`hold` for one call.** It holds until its context ends (a tool's context ends when the call settles) or the harness
closes; the right scope for one call is `chord`'s.

```ts
// wrong, inside execute, for one call
const models = hold(SessionModels, { workspace: session, agents: "own" }, context);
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

A gate asking through a request raised from the call (`RequestSettled`) gets one request per call: it keeps the
command it asked about and refuses the call when the command changed since (`docs/recipes/rc-approvals/worker.ts`).

**Testing a part with a stand-in reference.** Nothing shows that a tick lost removes the member.

```ts
// wrong
const part = machinePart([{ thing: "d1", granted: new Set(["work"]), ref: fakeRef }], envs, given);
// right (environments/test/worker.test.ts): real references held as the session's worker
await giving(built, [{ thing: device, Kind: ThisDevice }], async (part, ctx) => { ... });
```

A kind's tools are tested through `testHarness` and a script, as the model calls them (`markdown-documents/test/worker.test.ts`).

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

Paths under `apps/roam/plugins/`.

- An acting kind's tools: `html-widgets/worker.ts`, `sessions/tools.ts` (an Override here make, a partial
  `edit`) and `sessions/session-tools.ts` (a workspace make, the session's own config and configure, another session's too, and its archive,
  `sessions/archive-own.ts`).
- A part reading a registry from an object, following a thing's state with `againWhen` and checking it again at the
  call: `tools/worker.ts` (its facet's `contribute`, `codingTool`).
- A gate a person answers (a request raised from the call, woken by `RequestSettled`): `docs/recipes/rc-approvals/worker.ts`.
- A part with `env` and a prompt section: `environments/worker.ts` (`machinePart`, `whereSection`).
- An always-installed extension whose tools call a server object for one call, one of them a replay-safe write that
  outlives a restart: `control/worker.ts` (the agents' apply and restart, [developing.md](https://github.com/earendil-works/pi/blob/main/apps/roam/docs/developing.md)).
- A plugin's own request type raised from a kind's tool, with its form: `mcp/sign-in-request.ts` (`workerRaise`),
  `mcp/agent-tools.ts` (`ask_sign_in`, `raiseAsAgents`), `mcp/sign-in-form.tsx` (`requestForm`'s form).
- Testing a part over real references: `environments/test/worker.test.ts` (`giving`); testing a kind's tools:
  `markdown-documents/test/worker.test.ts` (scripts through `testHarness`).
- The part's types: `harness/harness-part.ts` (`HeldThing`, `HarnessTool`, `HarnessPart`), through the harness's
  `contract.worker.ts`.
- Harness code that shows a pattern to copy: `harness/again-when.ts` (`againWhen`), `harness/waits.ts` (`Completion`: a
  shared wait callers can leave), `harness/installed-tool.ts` (`installedTool`), `harness/compose.ts` (registry compose
  with `report`), `harness/worker.ts`, `harness/codemode.ts` (`sessionCodemode`: a lazy sandbox), `harness/settings.ts`
  (`ConversationSettings`: make Durable match a row), `harness/wakeups.ts` (`Wakeups`).

## Don't copy

- The amount of state in `harness/agent-parts.ts` and `harness/runtime.ts`: read them to learn when a part is called,
  never as the shape of a part. A part looks like `againWhen`: small, one job.
- `environments/worker.ts` (`envsByKind`): see plugins.md's Don't copy.

## Planned (target-api §6, §13)

- A sleeping worker stops ([ERNDL-1414 The waker: sleeping workers stop, the server wakes them (takes over Durable's
  sleeps)](https://linear.app/earendil/issue/ERNDL-1414)).
- Subagents: [sessions.md](sessions.md).

## Where to read next

- Recipes: "I want an agent tool for my kind", "I want to put text in the agent's prompt", "I want a gate on my kind's
  tool", "I want to test an agent tool" ([recipes.md](recipes.md)).
- Design: `target-api.md` §6, §12 (hooks), §15 (secrets).
- Durable: the README's table "Durable: what to read for which question"; for parts also Durable's README "Tools that
  park" and "Who may call a tool".
- Source: `plugins/harness/runtime.ts` (lifetime, `READY_MS`, the end), `agent-parts.ts` (when a part is called, what
  is reinstalled).
