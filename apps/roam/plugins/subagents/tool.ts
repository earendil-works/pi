// The subagent tools (target §9, "Subagents"): one tool per action behind code mode, in the subagent tools kind's
// namespace (`pi__subagents__tools`), in every conversation of the session; spawn, update and stop the main agent's.
//
// Spawn, in order: one Durable commit makes the anchor, its idle conversation and the anchor's carrier, which waits;
// then the row on A with its first choices, in one write (a refusal aborts the anchor, its carrier with it); once the
// worker applied them (a model the session hasn't used yet is defined then, and readiness waits for it), the task is
// submitted with its carrier: one request, admitted once. If this worker's models still lack the model, the carrier
// ends it unsent and reports why, as after a restart. A crash before A's row leaves an anchor with no row, which the
// worker ends when it opens; after it, the carrier submits the task when the harness opens again.
//
// Called without `wait`, a subagent's answer comes to its sender as a message. An answer a call with `wait` takes is
// marked delivered, so the main agent hears nothing of it. `once` archives the subagent once it answered, freeing its
// name (unique among the subagents not archived), whether or not the script still waits.

import {
	AssistantEntry,
	arr,
	bool,
	type Context,
	described,
	forbidden,
	invalid,
	type JsonObject,
	type JsonValue,
	lit,
	map,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
	unknown,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type InputAuthor,
	Location,
	ModelChoice,
	ToolsAllowlist,
} from "@earendil-works/pi-roam/v1/harness";
import {
	CODEMODE_TOOL_NAME,
	type ConversationId,
	chord,
	type EntryId,
	LiveDoc,
	namespacesOf,
	type TaskId,
	type ToolExecutionApi,
	type ToolOutcome,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	type KnownSettings,
	mainOnlyTool,
	type OpenHarness,
	type SessionObjects,
	topLevel,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { PlaceInput, placeOf } from "@earendil-works/pi-roam/v1/worker/sessions";
import { MAIN_NAME, REPLY_TOOL, SUBAGENTS_NAMESPACE, subagentTool } from "./names.ts";
import { answeredAt, ended, type Outcome } from "./outcome.ts";
import {
	Anchor,
	type CarrierInput,
	type carrier,
	messageDraft,
	QUIET,
	Quiet,
	requestOf,
	runCarriers,
	type SubagentSources,
} from "./tasks.ts";

/** A subagent's name, as the tools take it. */
const Name = described(
	str({ min: 1, max: 200 }),
	"The subagent's name: unique among the session's subagents not archived",
);

/** A spawn's or update's model: `null` (at a spawn, left out too) the main agent's as it is then, copied by A. */
const Model = described(union([ModelChoice, nul()]), "Its model; null (or left out at spawn): yours as it is now");

/** Where a subagent works: `null` (or left out) the caller's folder on the caller's machine. */
const Where = described(
	PlaceInput,
	"Where it works: a full folder path and a machine by id or name (machine left out: yours); left out or null: your folder on your machine",
);

/** The tools a subagent is given: `null` (or left out) the caller's. */
const Tools = described(
	union([ToolsAllowlist, nul()]),
	"An allowlist from list's tools: direct tools, codemode, and whole code-mode namespaces (all their tools). Left " +
		'out or null: all of yours; []: none at all, it can only answer (for text you don\'t trust); ["codemode"]: only messages',
);

/** `spawn`'s arguments. */
const SpawnArgs = obj({
	name: Name,
	task: described(str({ min: 1 }), "Its first message, with everything it needs to know"),
	context: opt(
		described(
			oneOf("fresh", "fork"),
			"fresh (default) starts with the task alone; fork starts from your conversation as it was before this turn " +
				"(it knows what you discussed)",
		),
	),
	model: opt(Model),
	location: opt(Where),
	tools: opt(Tools),
	wait: opt(
		described(
			bool(),
			"Resolve with its answer, { text } ({ result } with a schema) or { error }; nothing is reported to you",
		),
	),
	once: opt(described(bool(), "wait, then archive it once it answered")),
	schema: opt(
		described(
			map(unknown()),
			"With wait or once: a JSON Schema of an object; it answers through its reply tool and you get { result }",
		),
	),
});

/** `send`'s arguments. */
const SendArgs = obj({
	to: described(str({ min: 1, max: 200 }), "A subagent's name, or main"),
	message: described(str({ min: 1 }), "The message"),
	wait: opt(described(bool(), "Resolve with its answer, { text } or { error }; nothing is reported to you")),
});

/** `update`'s arguments: each field given changes, `null` goes back to the main agent's. */
const UpdateArgs = obj({ name: Name, model: opt(Model), location: opt(Where), tools: opt(Tools) });

/** `stop`'s arguments. */
const StopArgs = obj({ name: Name, archive: opt(described(bool(), "Also archive it (a send restores it)")) });

/** `list`'s arguments. */
const ListArgs = obj({ archived: opt(described(bool(), "Include archived subagents")) });

/** A run's state as `answer` and `list` say it. */
const State = oneOf("working", "idle", "failed", "stopped");

/** What a waiting call resolves with (a script's `wait` or `once`). */
const WaitedOutput = obj({ text: opt(str()), result: opt(unknown()), error: opt(str()) });

/** What a spawn answers: its name, conversation and the tools it got; with wait or once, its answer. */
const SpawnOutput = union([
	WaitedOutput,
	obj({ name: str(), conversation: str(), tools: arr(str()), note: opt(str()) }),
]);

/** What a send answers: sent; with wait, the answer. */
const SendOutput = union([WaitedOutput, obj({ sent: lit(true) })]);

/** What `list` answers: the subagents, and for the main agent the tools it may give. */
const ListOutput = obj({
	agents: arr(
		obj({
			name: str(),
			conversation: str(),
			state: State,
			model: union([ModelChoice, nul()]),
			location: union([Location, nul()]),
			tools: union([arr(str()), nul()]),
			archived: bool(),
		}),
	),
	tools: opt(arr(obj({ name: str(), about: str() }))),
});

/**
 * The subagent tools for the session's `objects`, over `sources`, their carriers `Carrier`'s: behind code mode, each
 * named under the kind's namespace (`subagentTool`); spawn, update and stop the main agent's (`scope: "main"`).
 */
export function subagentTools(objects: SessionObjects, sources: SubagentSources, Carrier: ReturnType<typeof carrier>) {
	const at = (api: ToolExecutionApi, context: Context): Call => ({ api, objects, sources, Carrier, context });
	return [
		defineTool({
			name: subagentTool("spawn"),
			description:
				"Starts a subagent on `task` at once, in your folder unless `location` says otherwise (parallel ones can " +
				"edit the same files). Answers `{ name, conversation, tools, note? }`, or with wait or once its answer.\n" +
				'const all = await Promise.all(dirs.map((d) => tools.pi__subagents__tools__spawn({ name: "dead-" + d, task: `List dead code in $' +
				'{d}/.`, tools: ["read"], once: true })));',
			scope: "main",
			parameters: SpawnArgs,
			structuredOutputSchema: SpawnOutput,
			subject: spawned,
			execute: async (args, api, context) => {
				const { value, conversation } = await spawn(at(api, context), args);
				return resolved(value, conversation);
			},
		}),
		defineTool({
			name: subagentTool("send"),
			description:
				"Messages a subagent, or `main`, at its next step (also mid-turn). The main agent's send restores an archived " +
				"subagent; a subagent's send to an archived one is refused.",
			parameters: SendArgs,
			structuredOutputSchema: SendOutput,
			execute: async (args, api, context) => {
				const { value, conversation } = await send(at(api, context), args);
				return resolved(value, conversation);
			},
		}),
		defineTool({
			name: subagentTool("answer"),
			description:
				"A subagent's latest answer now, never waiting: { state: working | idle | failed | stopped, text?, result? }.",
			parameters: obj({ name: Name }),
			structuredOutputSchema: obj({ state: State, text: opt(str()), result: opt(unknown()) }),
			replay: "safe",
			execute: async (args, api, context) => {
				const { value, conversation } = await answer(at(api, context), args.name);
				return resolved(value, conversation);
			},
		}),
		defineTool({
			name: subagentTool("update"),
			description: "Updates a subagent: its model, location or tools; null goes back to yours.",
			scope: "main",
			parameters: UpdateArgs,
			structuredOutputSchema: obj({ updated: lit(true), tools: opt(arr(str())), note: str() }),
			execute: async (args, api, context) => {
				const { value, conversation } = await updateAgent(at(api, context), args);
				return resolved(value, conversation);
			},
		}),
		defineTool({
			name: subagentTool("stop"),
			description: "Stops a subagent's work; archive also puts it away.",
			scope: "main",
			parameters: StopArgs,
			structuredOutputSchema: obj({ stopped: lit(true) }),
			execute: async (args, api, context) => {
				const { value, conversation } = await stop(at(api, context), args);
				return resolved(value, conversation);
			},
		}),
		defineTool({
			name: subagentTool("list"),
			description: "The session's subagents, and the tools you may give them.",
			parameters: ListArgs,
			structuredOutputSchema: ListOutput,
			replay: "safe",
			execute: async (args, api, context) => answered(await list(at(api, context), args)),
		}),
	];
}

/**
 * An action's answer with the conversation it resolved, kept with the call (its details, never the model's): its card
 * opens it, whoever has the name later.
 */
function resolved<const T extends JsonValue>(value: T, conversation: ConversationKey) {
	return { ...answered(value), details: { conversation } };
}

/**
 * A spawn's subject, for a script's list of its calls: the conversation it started (its details'), so its card opens
 * that one after the script settled (a settled script keeps no details), whoever has the name then; none for a spawn
 * that failed or was stopped.
 */
function spawned(_args: object, outcome: ToolOutcome | undefined): JsonObject {
	const details = outcome?.details;
	// The tool's own details (`{ conversation }`), as Durable kept them.
	const conversation =
		details !== null && typeof details === "object" && !Array.isArray(details) ? details.conversation : undefined;
	return typeof conversation === "string" ? { conversation } : {};
}

/** What an action naming one conversation answers, and that conversation. */
type Resolved<T> = { readonly value: T; readonly conversation: ConversationKey };

/** One call of a tool: what it acts through. */
type Call = {
	readonly api: ToolExecutionApi;
	readonly objects: SessionObjects;
	readonly sources: SubagentSources;
	readonly Carrier: ReturnType<typeof carrier>;
	readonly context: Context;
};

/** The settings, once known (a worker without them has no session, or its work ended before they came: refused). */
async function settingsOf({ sources }: Call, context: Context): Promise<KnownSettings> {
	const known = await until(sources.settings, (value) => value !== undefined, context);
	if (known === null || known === undefined || !known.known)
		throw invalid("args", "subagents: this worker has no session's settings");
	return known;
}

/**
 * The registry of each conversations map the settings give: each subagent's conversation by its name (the entries with
 * a name; of a name an archived one shares with one not archived, the latter, which holds it), made once per map (a
 * change of the choices makes a new map) and let go with it.
 */
const registries = new WeakMap<KnownSettings["conversations"], ReadonlyMap<string, ConversationKey>>();

/** The registry of `settings` (see `registries`). */
function registryOf({ conversations }: KnownSettings): ReadonlyMap<string, ConversationKey> {
	let named = registries.get(conversations);
	if (named === undefined) {
		const byName = new Map<string, ConversationKey>();
		for (const [key, own] of conversations) {
			if (own.name === undefined) continue;
			if (own.archived !== true || !byName.has(own.name)) byName.set(own.name, key);
		}
		named = byName;
		registries.set(conversations, named);
	}
	return named;
}

/** Subagent `name`'s conversation; refused when no subagent has that name. */
function agentNamed(settings: KnownSettings, name: string): ConversationKey {
	const key = registryOf(settings).get(name);
	if (key === undefined) throw invalid("args", `subagents: no subagent is named ${name} (see list)`);
	return key;
}

/** The agent thing narrowed to `tick` as the session's agents hold it (they are Editor of their session). */
function agentWith<T extends "configure" | "archive" | "spawn">({ objects }: Call, tick: T) {
	return withTicks(objects.agent, tick) ?? missing(tick);
}

/** The refusal of a tick the session's agents lost. */
function missing(tick: string): never {
	throw forbidden(`subagents: the session's agents may no longer ${tick} its subagents (ask a person)`);
}

/**
 * Spawns a subagent (see the file's head): answers its name, conversation and the tools it got; with `wait` or `once`
 * (a script's), what its task came to.
 */
async function spawn(call: Call, args: Static<typeof SpawnArgs>) {
	const { api, sources, context } = call;
	const { name, task, location, tools, wait, once, schema } = args;
	const model = args.model ?? undefined;
	const waits = wait === true || once === true;
	if (schema !== undefined && !waits) throw invalid("args", "subagents: schema needs wait or once");
	if (schema !== undefined && schema.type !== "object")
		throw invalid("args", 'subagents: `schema` is a JSON Schema of an object (`type: "object"`)');
	// `main` names the main agent in a send: no subagent takes it.
	if (name === MAIN_NAME)
		throw invalid("args", "subagents: main names the main agent; give the subagent another name");
	const settings = await settingsOf(call, context);
	const holder = registryOf(settings).get(name);
	if (holder !== undefined && settings.conversations.get(holder)?.archived !== true)
		throw invalid("args", `subagents: ${name} exists already: send to it`);
	const fork = args.context === "fork";
	// Where it works, resolved as pi__sessions__session__configure resolves it (its machine left out: the caller's).
	const place =
		location === undefined || location === null
			? undefined
			: await chord(
					async (ctx) =>
						(
							await placeOf(
								call.objects.here,
								location,
								(await open(call).location(caller(api), ctx)) ?? null,
								ctx,
							)
						).location,
					context,
				);
	const offers = await offered(api, context);
	// What A stores is what applies and what the call answers: the selectors given that name something offered.
	const allowed = tools === undefined || tools === null ? tools : recognized(tools, offers);
	const author = mainAuthor(api, settings);
	const made = await api.commit(async (tx) => {
		const at = fork ? await forkPoint(tx, api.conversationId) : undefined;
		const anchor = await tx.createTask(Anchor, null, {
			ownership: { kind: "conversation" },
			conversationId: api.conversationId,
			background: true,
		});
		const ownership = { ownership: { kind: "task", taskId: anchor } } as const;
		const child =
			at === undefined
				? await tx.createConversation(ownership)
				: await tx.forkConversation(api.conversationId, at, ownership);
		const first: CarrierInput = {
			to: child.id,
			name,
			text: task,
			author,
			first: true,
			...(waits ? { waits: { reply: schema !== undefined, archive: once === true } } : {}),
		};
		const carrier = await tx.createTask(call.Carrier, first, ownership);
		return { anchor, carrier, conversation: child.id, at };
	}, context);
	const key = conversationKey(made.conversation);
	try {
		await chord(
			(ctx) =>
				agentWith(call, "spawn").addAgent(
					{
						conversation: key,
						name,
						...(made.at === undefined ? {} : { forkedAt: made.at }),
						...(model === undefined ? {} : { model }),
						...(place === undefined ? {} : { location: place }),
						...(allowed === undefined ? {} : { tools: allowed }),
						...(schema === undefined ? {} : { reply: schema }),
					},
					ctx,
				),
			context,
		);
	} catch (error) {
		// Never a subagent on a choice A refused (target §9): its conversation and carrier end with the anchor.
		await open(call).durable.abortTask(made.anchor, context);
		throw error;
	}
	// A script's waiting call: its carrier submits the task once A's registration applied, and answers.
	if (waits) return { value: await waitFor(call, made.carrier, schema !== undefined), conversation: key };
	// Its choices applied before its first request: the settings name it, and the harness made Durable match them. Then
	// the task is submitted here, so the subagent works when the call returns (its carrier's own submit of it, the same
	// request, is admitted once).
	const applied = (await until(
		sources.settings,
		(now) => now?.known === true && now.conversations.get(key)?.name === name,
		context,
	)) as KnownSettings;
	await open(call).ready(context);
	const given = granted(allowed ?? null, offers, false);
	// Never on another model than its row names: still missing here once ready (refused meanwhile, the readiness
	// bound passed, a kind without request code on this worker), nothing is submitted; its carrier applies the same rule
	// and reports that the task was not sent (`tasks.ts`, `notSent`; `api.models` is read at each access).
	const named = applied.conversations.get(key)?.model ?? undefined;
	if (named !== undefined && api.models.getModel(named.provider, named.model) === undefined) {
		const note = `It never ran: the model ${named.model} of provider ${named.provider} isn't available here; the task was not sent.`;
		return { value: { name, conversation: key, tools: given, note }, conversation: key };
	}
	const child = (await api.conversation(made.conversation, context))!;
	await child.submit(messageDraft(task, author, requestOf(made.carrier, 1), made.carrier), context);
	const uncached = fork && (model !== undefined || tools !== undefined);
	const value = {
		name,
		conversation: key,
		tools: given,
		...(uncached ? { note: "Context not cached: a fork on another model or with fewer tools pays it in full." } : {}),
	};
	return { value, conversation: key };
}

/** What a waiting call resolves with: the answer's text, a schema's `result`, or what ended the run. */
type Waited = { readonly text: string } | { readonly result: JsonValue } | { readonly error: string };

/**
 * Waits for carrier `id` of a script's waiting call: what its message came to (`reply`: a schema's, its `reply` value).
 */
async function waitFor({ api, context }: Call, id: TaskId<Outcome | null>, reply: boolean): Promise<Waited> {
	const { outcome: ended } = (await api.waitForTask(id, context)).state;
	if (ended.status !== "completed" || ended.result === null)
		return { error: `It ended without an answer (${ended.status}).` };
	const outcome = ended.result;
	if (outcome.state !== "answered") return { error: outcome.text };
	if (!reply) return { text: outcome.text };
	return outcome.reply === undefined ? { error: "It answered without calling reply." } : { result: outcome.reply };
}

/** Archives subagent `key` (`archived`), or restores it, as the session's agents. */
async function archiveAgent(call: Call, key: ConversationKey, archived: boolean): Promise<void> {
	await chord((ctx) => agentWith(call, "archive").archiveAgent({ conversation: key, archived }, ctx), call.context);
}

/** The author of a top-level conversation's message to a subagent: `main` while it is the main one. */
function mainAuthor(api: ToolExecutionApi, settings: KnownSettings): InputAuthor {
	const conversation = caller(api);
	return {
		kind: "conversation",
		conversation,
		name: MAIN_NAME,
		...(conversation === settings.main ? { main: true } : {}),
	};
}

/**
 * Where a fork of conversation `caller` starts (decided: before the main agent's current turn): the newest visible entry
 * before its run's first entry (`pi.live.run.first`); none (its first turn, or a run with no `first` recorded):
 * no fork, a fresh conversation.
 */
async function forkPoint(tx: Tx, caller: ConversationId): Promise<EntryId | undefined> {
	const first = (await tx.doc(LiveDoc, caller)).run?.first;
	if (first === undefined) return undefined;
	return (await tx.scanEntries({ conversationId: caller, maxEntryId: (first - 1) as EntryId }, 1)).items[0]?.id;
}

/** The calling conversation's key. */
function caller(api: ToolExecutionApi): ConversationKey {
	return conversationKey(api.conversationId);
}

/**
 * Starts a carrier of `text` by `author` to subagent `name` (conversation `to`), a background task of the caller:
 * `waits`, a script's waiting call's; `from`, a subagent sender's (its answer reported back to it).
 */
async function startCarrier(
	{ api, Carrier, context }: Call,
	to: ConversationId,
	name: string,
	text: string,
	author: InputAuthor,
	how: Pick<CarrierInput, "waits" | "from">,
): Promise<TaskId<Outcome | null>> {
	const input: CarrierInput = { to, name, text, author, first: false, ...how };
	return api.commit(
		(tx) =>
			tx.createTask(Carrier, input, {
				ownership: { kind: "conversation" },
				conversationId: api.conversationId,
				background: true,
			}),
		context,
	);
}

/**
 * Sends a message: the main agent's to a subagent (restoring an archived one), a subagent's to the main agent or a
 * sibling (refused when the sibling is archived: only the main agent restores one). A message to a subagent is carried
 * by a carrier: its answer comes back to whoever sent it as a report; with `wait` (a script's), the call resolves with
 * what it came to.
 */
async function send(call: Call, { to, message, wait }: Static<typeof SendArgs>) {
	const { api, context } = call;
	const waits = wait === true;
	if (waits && to === MAIN_NAME) throw invalid("args", "subagents: wait is for a subagent's answer, not main's");
	const settings = await settingsOf(call, context);
	// The caller's name when it is a subagent; else the main agent (or another top-level conversation).
	const self = settings.conversations.get(caller(api))?.name;
	const key = self !== undefined && to === MAIN_NAME ? settings.main : agentNamed(settings, to);
	if (waits && key === caller(api)) throw invalid("args", "subagents: a subagent cannot wait for itself");
	if (settings.conversations.get(key)?.archived === true) {
		if (self !== undefined) throw forbidden(`subagents: ${to} is archived; ask main`);
		await archiveAgent(call, key, false);
	}
	const author: InputAuthor =
		self === undefined ? mainAuthor(api, settings) : { kind: "conversation", conversation: caller(api), name: self };
	// A subagent sender's answer comes back to it (and is marked delivered to it).
	const from = self === undefined ? {} : { from: api.conversationId };
	if (waits) {
		const carried = await startCarrier(call, conversationId(key), to, message, author, { waits: NOT_ONCE, ...from });
		return { value: await waitFor(call, carried, false), conversation: key };
	}
	if (to === MAIN_NAME) {
		const main = (await api.conversation(conversationId(key), context))!;
		await main.submit(messageDraft(message, author, `subagent:${api.taskId}`), context);
	} else await startCarrier(call, conversationId(key), to, message, author, from);
	return { value: { sent: true as const }, conversation: key };
}

/** A send's waiting carrier: no reply schema, nothing archived. */
const NOT_ONCE = { reply: false, archive: false } as const;

/** What `answer` gives: a subagent's state, its latest answer's text, and a one-shot's reply. */
type Answer = {
	readonly state: Static<typeof State>;
	readonly text?: string;
	readonly result?: JsonValue;
};

/**
 * Subagent `name`'s latest answer, now: working while a run is under way, else the newest run's end (its failure or
 * Stop, or its final answer), read in the commit that finds it idle (a run's tool step is never its answer).
 */
async function answer(call: Call, name: string): Promise<Resolved<Answer>> {
	const { api, context } = call;
	const settings = await settingsOf(call, context);
	const key = agentNamed(settings, name);
	const conversation = conversationId(key);
	const value = await api.commit(async (tx): Promise<Answer> => {
		const live = await tx.doc(LiveDoc, conversation);
		if (live.run !== undefined) return { state: "working" };
		if (live.runFailure !== undefined) return answerOf(ended(live.runFailure.reason, live.runFailure.detail));
		return lastAnswer(tx, conversation);
	}, context);
	return { value, conversation: key };
}

/** The open harness (there while a tool runs). */
function open({ sources: { harness } }: Call): OpenHarness {
	return harness.value!;
}

/** An outcome as `answer` gives it. */
function answerOf(outcome: Outcome): Answer {
	switch (outcome.state) {
		case "answered":
			return {
				state: "idle",
				text: outcome.text,
				...(outcome.reply === undefined ? {} : { result: outcome.reply }),
			};
		case "failed":
		case "stopped":
			return { state: outcome.state, text: outcome.text };
	}
}

/**
 * The final answer of conversation `conversation`'s newest run, which answered (it is idle, `pi.live.runFailure`
 * unset): the newest assistant entry, read back from the newest entry (only what the run's end wrote after it lies
 * between); none yet: idle, nothing said.
 */
async function lastAnswer(tx: Tx, conversation: ConversationId): Promise<Answer> {
	let cursor: Parameters<Tx["scanEntries"]>[2];
	do {
		const page = await tx.scanEntries({ conversationId: conversation, order: "descending" }, PAGE, cursor);
		const last = page.items.find((entry) => AssistantEntry.is(entry));
		if (last !== undefined) return answerOf(await answeredAt(tx, conversation, last.id));
		cursor = page.next;
	} while (cursor !== undefined);
	return { state: "idle" };
}

/** How many entries one read back takes. */
const PAGE = 20;

/** Changes a subagent's model (`null`: A copies main's), location or tools (`null`: its own dropped, inherited again). */
async function updateAgent(call: Call, args: Static<typeof UpdateArgs>) {
	const { api, context } = call;
	const settings = await settingsOf(call, context);
	const conversation = agentNamed(settings, args.name);
	const reply = settings.conversations.get(conversation)?.reply !== undefined;
	const offers = args.tools === undefined ? undefined : await offered(api, context);
	// As at spawn: A stores the selectors given that name something offered.
	const tools = args.tools === undefined || args.tools === null ? args.tools : recognized(args.tools, offers!);
	const configure = agentWith(call, "configure");
	await chord(async (ctx) => {
		if (args.model !== undefined) await configure.setModel({ conversation, model: args.model }, ctx);
		// `null`: its own dropped (it follows its owner again); else resolved as
		// pi__sessions__session__configure resolves it.
		if (args.location !== undefined) {
			const now = (await open(call).location(conversation, ctx)) ?? null;
			const location =
				args.location === null ? null : (await placeOf(call.objects.here, args.location, now, ctx)).location;
			await configure.moveLocation({ conversation, location }, ctx);
		}
		if (tools !== undefined) await agentWith(call, "spawn").setTools({ conversation, tools }, ctx);
	}, context);
	const value = {
		updated: true as const,
		...(tools === undefined ? {} : { tools: granted(tools, offers!, reply) }),
		note: "A model or location applies from its next tool call or request.",
	};
	return { value, conversation };
}

/** Stops a subagent's work (no report: the main agent knows), and archives it when asked. */
async function stop(call: Call, args: Static<typeof StopArgs>) {
	const { api, context } = call;
	const settings = await settingsOf(call, context);
	const key = agentNamed(settings, args.name);
	const conversation = conversationId(key);
	// Every carrier of the run it stops, a consumed steer's too: the main agent knows. A commit per signal (it reads
	// its task, so none comes after another's write).
	for (const carrier of await api.commit((tx) => runCarriers(tx, conversation), context))
		await api.commit((tx) => tx.signal(carrier, Quiet, QUIET, {}), context);
	await (await api.conversation(conversation, context))!.abort(context);
	if (args.archive === true) await archiveAgent(call, key, true);
	return { value: { stopped: true as const }, conversation: key };
}

/**
 * The subagents (archived ones too with `archived`), each with its conversation, state, model, location and tools;
 * for the main agent, the tools it may give: its direct tools and code-mode namespaces, one line each.
 */
async function list(call: Call, args: Static<typeof ListArgs>): Promise<Static<typeof ListOutput>> {
	const { api, objects, context } = call;
	const settings = await settingsOf(call, context);
	const read = objects.agent;
	// What each subagent got is told from the main agent's tools; a subagent asking sees the allowlists as given
	// (`null`: none, everything the main agent has).
	const main = await topLevel(api, context);
	const tools = main ? await offered(api, context) : undefined;
	const rows = [
		...(await until(read.subagents, () => true, context)).rows,
		...(args.archived === true ? (await until(read.archivedSubagents, () => true, context)).rows : []),
	];
	// The registry's rows name each subagent and its tools (A's lists carry the name, not the tools).
	const agents = rows.flatMap((row) => {
		const own = settings.conversations.get(row.conversation);
		if (own === undefined) return [];
		return [
			{
				name: row.name,
				conversation: row.conversation,
				state: row.run.kind === "busy" ? ("working" as const) : row.run.kind,
				model: row.model,
				location: row.location,
				tools:
					tools !== undefined
						? granted(own.tools ?? null, tools, own.reply !== undefined)
						: own.tools === undefined || own.tools === null
							? null
							: [...own.tools, ...keptWith(own.tools), ...(own.reply === undefined ? [] : [REPLY_TOOL])],
				archived: own.archived === true,
			},
		];
	});
	if (tools === undefined) return { agents };
	return { agents, tools: [...tools.direct, ...tools.codemode, ...tools.namespaces] };
}

/** Code mode with the subagent tools a subagent may call. */
const KEPT = [CODEMODE_TOOL_NAME, subagentTool("send"), subagentTool("answer"), subagentTool("list")];

/**
 * What a subagent with allowlist `allowed` keeps besides what it names (`plugins/harness/tool-allowlist.ts`): `KEPT`,
 * nothing with an empty one.
 */
const keptWith = (allowed: readonly string[] | null): readonly string[] => (allowed?.length === 0 ? [] : KEPT);

/** A tool the main agent may give, as `list` shows it: its name and its description's first sentence. */
type Offered = { readonly name: string; readonly about: string };

/**
 * The tools the main agent may give (the subagent tools' namespace it never gives: a subagent given any tool keeps what it may call): its direct
 * tools, code mode (`codemode`, its own tool) and its code-mode namespaces with a tool not kept to the main conversation,
 * one line each.
 */
async function offered(
	api: ToolExecutionApi,
	context: Context,
): Promise<{ readonly direct: Offered[]; readonly codemode: Offered[]; readonly namespaces: Offered[] }> {
	const agent = await api.agent(context);
	const direct: Offered[] = [];
	const codemode: Offered[] = [];
	for (const { name, description } of agent.tools)
		(name === CODEMODE_TOOL_NAME ? codemode : direct).push({ name, about: firstSentence(description) });
	const namespaces = new Map<string, string>();
	const of = namespacesOf(agent.extensions);
	// A namespace of the main conversation's tools alone (`scope: "main"`) is never offered: no subagent may call them.
	const mainOnly = new Set(api.registry.tools().flatMap(({ tool }) => (mainOnlyTool(tool) ? [tool.name] : [])));
	for (const { name } of agent.callable) {
		const namespace = of.get(name);
		if (namespace === undefined || namespace.name === SUBAGENTS_NAMESPACE || mainOnly.has(name)) continue;
		if (!namespaces.has(namespace.name)) namespaces.set(namespace.name, firstSentence(namespace.description));
	}
	return { direct, codemode, namespaces: [...namespaces].map(([name, about]) => ({ name, about })) };
}

/**
 * What a subagent with allowlist `allowed` gets of the `tools` the main agent offers, by name, as the harness makes its
 * filter (`plugins/harness/tool-allowlist.ts`): `null` everything; `[]` nothing; else the names it gives that are
 * offered, and code mode with the subagent tools (each with a one-shot's `reply`).
 */
function granted(
	allowed: readonly string[] | null,
	tools: Awaited<ReturnType<typeof offered>>,
	reply: boolean,
): string[] {
	const given = (names: readonly Offered[]) =>
		allowed === null
			? names.map(({ name }) => name)
			: names.flatMap(({ name }) => (allowed.includes(name) ? [name] : []));
	return [...given(tools.direct), ...keptWith(allowed), ...given(tools.namespaces), ...(reply ? [REPLY_TOOL] : [])];
}

/** The selectors of allowlist `allowed` that name a tool, code mode or a namespace of the main agent's `tools`. */
function recognized(allowed: readonly string[], tools: Awaited<ReturnType<typeof offered>>): string[] {
	const names = new Set([...tools.direct, ...tools.codemode, ...tools.namespaces].map(({ name }) => name));
	return allowed.filter((name) => names.has(name));
}

/** A description's first sentence: what a list line shows. */
function firstSentence(text: string): string {
	const end = text.search(/\.(\s|$)/);
	return end === -1 ? text : text.slice(0, end + 1);
}
