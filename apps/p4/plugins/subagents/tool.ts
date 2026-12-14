// The `subagent` tool (target §9, "Subagents"; ERNDL-1631): one direct tool, six actions, in every conversation of the
// session; each action checks who calls it. The main agent (a top-level conversation) spawns, messages, configures,
// stops and lists its subagents; a subagent (a conversation the agent thing's registry names) messages the main agent
// and its siblings, reads an answer and lists. Subagents belong to the session: they are A's registry rows (`addAgent`),
// their choices A's (`setModel`, `moveLocation`, `setTools`, `archiveAgent`), each Durable conversation owned by a
// background anchor task of the conversation that spawned it.
//
// Spawn, in order: in one Durable commit the anchor, the conversation it owns (made, or forked before the caller's
// current turn), idle, and the anchor's carrier of the task (`tasks.ts`), which waits; then its row on A with its
// first choices (one write, the checks of each choice's own method: a model the session's providers don't offer is
// refused there; a refusal aborts the anchor, its carrier with it); once the worker applied them (a model the session
// hasn't used yet is defined then: the settings name it, so the providers fetch its definition, and readiness waits
// for it), the task is submitted (the call, and its carrier: one request, admitted once), unless this worker's models
// still lack the model: then the carrier ends it unsent and reports why, as after a restart. A crash
// before A's row leaves an idle conversation and its anchor with no row: the worker ends such anchors when it opens
// (`worker.ts`, `orphans`); after it, the carrier submits the task when the harness opens again.
//
// Each message an agent sends a subagent is carried by a carrier (a message to the main agent needs none). Without
// `wait` its answer comes back to whoever sent the message: the main agent's to main, a sibling's to that sibling. A script's call with `wait` (spawn or send) waits for its carrier
// instead and resolves with `{ text }`, `{ result }` (with `schema`, after one more ask when the run ended without
// `reply`) or `{ error }`; the answer is marked delivered, so the main agent hears nothing of it. `once` on a spawn
// waits the same, and its carrier archives the subagent once it answered, which frees its name (names are unique among
// the subagents not archived), whether or not the script still waits.

import {
	AssistantEntry,
	arr,
	bool,
	type Context,
	described,
	forbidden,
	invalid,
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
} from "@earendil-works/p4/v1";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	type InputAuthor,
	ModelChoice,
	ToolsAllowlist,
} from "@earendil-works/p4/v1/harness";
import {
	CODEMODE_TOOL_NAME,
	type ConversationId,
	chord,
	type EntryId,
	LiveDoc,
	namespacesOf,
	type TaskId,
	type ToolExecutionApi,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import {
	answered,
	defineTool,
	type HarnessTool,
	type KnownSettings,
	type OpenHarness,
	type SessionObjects,
	topLevel,
} from "@earendil-works/p4/v1/worker/harness";
import { PlaceInput, placeOf } from "@earendil-works/p4/v1/worker/sessions";
import { MAIN_NAME, REPLY_TOOL, SUBAGENT_TOOL } from "./names.ts";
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

/** The tool's arguments: the action and the fields it takes, each described as the model reads it. */
const Args = obj({
	action: oneOf("spawn", "send", "answer", "configure", "stop", "list"),
	name: opt(described(str({ min: 1, max: 200 }), "The subagent's name (spawn, answer, configure, stop)")),
	task: opt(described(str({ min: 1 }), "spawn: its first message, everything it needs to know")),
	context: opt(
		described(
			oneOf("fresh", "fork"),
			"spawn: fresh (default) starts with the task alone; fork starts from your conversation as it was before this " +
				"turn (it knows what you discussed, and still works in your folder unless location says otherwise)",
		),
	),
	model: opt(described(union([ModelChoice, nul()]), "spawn, configure: its model; left out or null: yours")),
	location: opt(
		described(
			PlaceInput,
			"spawn, configure: where it works, a full folder path and a machine by id or name (machine left out: yours); " +
				"left out or null: your folder on your machine",
		),
	),
	tools: opt(
		described(
			union([ToolsAllowlist, nul()]),
			"spawn, configure: an allowlist from list's tools: direct tools, codemode, and whole code-mode namespaces (a " +
				"namespace gives all its tools, writing ones too, and brings codemode; without the namespace a subagent " +
				"can't use any of its tools, reading ones included; single tools inside a namespace can't be named). Left " +
				"out or null: all of yours; []: only subagent: it can talk, not act, not even read a file",
		),
	),
	wait: opt(
		described(
			bool(),
			"spawn, send, scripts only: the call resolves with its answer, { text } (a spawn with a schema: { result }) " +
				"or { error }; nothing is reported to you",
		),
	),
	once: opt(described(bool(), "spawn, scripts only: wait, then archive it once it answered")),
	schema: opt(
		described(
			map(unknown()),
			"spawn, with wait or once: a JSON Schema of an object; it answers through its reply tool and you get { result }",
		),
	),
	to: opt(described(str({ min: 1, max: 200 }), "send: a subagent's name, or main")),
	message: opt(described(str({ min: 1 }), "send: the message")),
	archive: opt(described(bool(), "stop: also archive it (a send restores it)")),
	archived: opt(described(bool(), "list: include archived subagents")),
});

/** The tool's arguments (see `Args`). */
type Args = Static<typeof Args>;

/** The description the model reads (two evaluation rounds' text: when to spawn, end the turn, never poll, scripts). */
const DESCRIPTION = [
	"Subagents: other agents of this session, each in a conversation of its own beside you. Spawn them only when the " +
		"person asks or the work clearly splits. A subagent starts working at once, in your folder on your machine unless " +
		"`location` says otherwise; parallel subagents in one folder can edit the same files.",
	"Called directly, this tool gives you kept subagents. Their answers come to you as messages, also in the middle of " +
		"your turn: keep working, and when you have nothing left, end your turn (answer without a tool call). Never poll " +
		"with answer or list.\n" +
		'  {"action":"spawn","name":"docs","task":"Document the new CLI flags in README.md.","tools":["read","edit"]}\n' +
		'  {"action":"send","to":"docs","message":"Also add an example for --watch."}',
	"In a codemode script, when its next step needs the answer (to fan work out with Promise.all, wait on a kept " +
		"subagent, merge the answers before it returns): `wait: true` on spawn or send makes the call resolve " +
		"with it, `{ text }` (`{ result }` with a schema, `{ error }` if it failed), and nothing is reported to you; the " +
		"subagent stays for more. The script, and you with it, waits until then: to hand a kept subagent work and carry " +
		"on, send directly instead. `once: true` on spawn waits the same and archives it once it answered: for fan-out. " +
		"`schema` (a JSON Schema of an object, on spawn with wait or once) makes it answer through its `reply` tool. " +
		"wait, once and schema are refused in a direct call.\n" +
		'  const r = await tools.subagent({ action: "send", to: "critic", message: "Does this plan hold?\\n" + plan, wait: true }); // r.text\n' +
		'  const all = await Promise.all(["src", "test"].map((dir) => tools.subagent({ action: "spawn", name: "dead-" + dir, task: `List dead code in $' +
		'{dir}/.`, tools: ["read"], once: true, schema: { type: "object", properties: { items: { type: "array", items: { type: "string" } } }, required: ["items"] } })));\n' +
		"  return all.map((a) => a.result?.items ?? a.error);",
	"Actions (spawn, configure and stop are the main agent's; a subagent may send, answer and list):\n" +
		"- spawn {name, task, context, model, location, tools, wait | once, schema}: answers its name and exactly the " +
		"tools it got. Names are unique among the session's subagents that aren't archived; a one-shot frees its name " +
		"once it answered.\n" +
		"- send {to, message, wait}: reaches the receiver at its next step, also mid-turn; its answer comes back to " +
		"whoever sent the message; restores an archived subagent.\n" +
		"- answer {name}: its latest answer now, never waiting: {state: working|idle|failed|stopped, text, result}.\n" +
		"- configure {name, model, location, tools}: null goes back to yours.\n" +
		"- stop {name, archive}: stops its work; archive also puts it away.\n" +
		"- list {archived}: the subagents, and for the main agent the tools it may give.",
].join("\n\n");

/** A run's state as `answer` and `list` say it. */
const State = oneOf("working", "idle", "failed", "stopped");

/** What each action answers (scripts read it typed): a waited answer first, then spawn, send, answer, configure, stop, list. */
const Output = union([
	obj({ text: opt(str()), result: opt(unknown()), error: opt(str()) }),
	obj({ name: str(), conversation: str(), tools: arr(str()), note: opt(str()) }),
	obj({ sent: lit(true) }),
	obj({ state: State, text: opt(str()), result: opt(unknown()) }),
	obj({ configured: lit(true), tools: opt(arr(str())), note: str() }),
	obj({ stopped: lit(true) }),
	obj({
		agents: arr(
			obj({
				name: str(),
				conversation: str(),
				state: State,
				model: opt(unknown()),
				location: opt(unknown()),
				tools: union([arr(str()), nul()]),
				archived: bool(),
			}),
		),
		tools: opt(arr(obj({ name: str(), about: str() }))),
	}),
]);

/** The `subagent` tool for the session's `objects`, over `sources`, its carriers `Carrier`'s. */
export function subagentTool(
	objects: SessionObjects,
	sources: SubagentSources,
	Carrier: ReturnType<typeof carrier>,
): HarnessTool {
	return defineTool({
		name: SUBAGENT_TOOL,
		description: DESCRIPTION,
		direct: true,
		parameters: Args,
		structuredOutputSchema: Output,
		execute: async (args, api, context) => {
			const call = { args, api, objects, sources, Carrier, context };
			if (args.once === true && args.action !== "spawn") throw invalid("args", "subagents: once is for spawn");
			if (args.action === "list") return answered(await list(call));
			// The conversation the action resolved, kept with the call (its details, never the model's): its card opens
			// it, whoever has the name later.
			const { value, conversation } = await ACTIONS[args.action](call);
			return { ...answered(value), details: { conversation } };
		},
	});
}

/** What an action naming one conversation answers, and that conversation. */
type Resolved<T> = { readonly value: T; readonly conversation: ConversationKey };

/** The actions that resolve one conversation (a subagent, or main for a subagent's send), by name. */
const ACTIONS = { spawn, send, answer, configure: configureAgent, stop };

/** One call of the tool: its arguments and what it acts through. */
type Call = {
	readonly args: Args;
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
function agentNamed(settings: KnownSettings, name: string | undefined): ConversationKey {
	if (name === undefined) throw invalid("args", "subagents: give the subagent's `name`");
	const key = registryOf(settings).get(name);
	if (key === undefined) throw invalid("args", `subagents: no subagent is named ${name} (see list)`);
	return key;
}

/** Refuses a call from a subagent: what only the main agent does (spawn, configure, stop). */
async function mainOnly({ api, context }: Call, action: string): Promise<void> {
	if (!(await topLevel(api, context))) throw forbidden(`subagents: ${action} is the main agent's; a subagent can't`);
}

/** The agent thing narrowed to `tick` as the session's agents hold it (they are Editor of their session). */
function agentWith<T extends "configure" | "archive">({ objects }: Call, tick: T) {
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
async function spawn(call: Call) {
	const { args, api, sources, context } = call;
	await mainOnly(call, "spawn");
	const { name, task, model, location, tools, wait, once, schema } = args;
	if (name === undefined || task === undefined) throw invalid("args", "subagents: spawn takes a `name` and a `task`");
	const waits = wait === true || once === true;
	if (waits) scriptOnly(api);
	if (schema !== undefined && !waits) throw invalid("args", "subagents: schema needs wait or once (from a script)");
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
	// Where it works, resolved as session__edit resolves it (its machine left out: the caller's).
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
				agentWith(call, "configure").addAgent(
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
	await until(sources.settings, (now) => now?.known === true && now.conversations.get(key)?.name === name, context);
	await open(call).ready(context);
	const given = granted(allowed ?? null, offers, false);
	// Never on another model than the one asked for: still missing here once ready (refused since, the readiness bound
	// passed, a kind without request code on this worker), nothing is submitted; its carrier applies the same rule and
	// reports that the task was not sent (`tasks.ts`, `notSent`; `api.models` is read at each access).
	if (model !== undefined && model !== null && api.models.getModel(model.provider, model.model) === undefined) {
		const note = `It never ran: the model ${model.model} of provider ${model.provider} isn't available here; the task was not sent.`;
		return { value: { name, conversation: key, tools: given, note }, conversation: key };
	}
	const child = (await api.conversation(made.conversation, context))!;
	await child.submit(messageDraft(task, author, requestOf(made.carrier, {}, 1), made.carrier), context);
	const uncached = fork && (model !== undefined || tools !== undefined);
	const value = {
		name,
		conversation: key,
		tools: given,
		...(uncached ? { note: "Context not cached: a fork on another model or with fewer tools pays it in full." } : {}),
	};
	return { value, conversation: key };
}

/** Refuses a direct call's wait, once or schema: they are a script's. */
function scriptOnly(api: ToolExecutionApi): void {
	if (!fromScript(api))
		throw invalid(
			"args",
			"subagents: wait, once and schema are for scripts; called directly, end your turn: the answer comes to you as a message",
		);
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
 * before its run's first entry (`pi.live.run.first`); none (its first turn, or a run from before `first` was recorded):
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
async function send(call: Call) {
	const { args, api, context } = call;
	const { to, message } = args;
	if (to === undefined || message === undefined) throw invalid("args", "subagents: send takes `to` and a `message`");
	if (args.schema !== undefined) throw invalid("args", "subagents: schema is for spawn");
	const waits = args.wait === true;
	if (waits) scriptOnly(api);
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
	return { value: { sent: true }, conversation: key };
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
 * Whether the call is a code-mode script's (a nested call): its id is `<callId>/<key>` (Durable spec §7.3, nested
 * calls), a model's own has no `/`. Waiting for an answer, one-shots and schemas are a script's.
 */
function fromScript(api: Call["api"]): boolean {
	return api.callId.includes("/");
}

/**
 * Subagent `name`'s latest answer, now: working while a run is under way, else the newest run's end (its failure or
 * Stop, or its final answer), read in the commit that finds it idle (a run's tool step is never its answer).
 */
async function answer(call: Call): Promise<Resolved<Answer>> {
	const { args, api, context } = call;
	const settings = await settingsOf(call, context);
	const key = agentNamed(settings, args.name);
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

/** Changes a subagent's model, location or tools (each `null`: its own dropped, inherited again). */
async function configureAgent(call: Call) {
	const { args, api, context } = call;
	await mainOnly(call, "configure");
	const settings = await settingsOf(call, context);
	const conversation = agentNamed(settings, args.name);
	const reply = settings.conversations.get(conversation)?.reply !== undefined;
	const offers = args.tools === undefined ? undefined : await offered(api, context);
	// As at spawn: A stores the selectors given that name something offered.
	const tools = args.tools === undefined || args.tools === null ? args.tools : recognized(args.tools, offers!);
	const configure = agentWith(call, "configure");
	await chord(async (ctx) => {
		if (args.model !== undefined) await configure.setModel({ conversation, model: args.model }, ctx);
		// `null`: its own dropped (it follows its owner again); else resolved as session__edit resolves it.
		if (args.location !== undefined) {
			const now = (await open(call).location(conversation, ctx)) ?? null;
			const location =
				args.location === null ? null : (await placeOf(call.objects.here, args.location, now, ctx)).location;
			await configure.moveLocation({ conversation, location }, ctx);
		}
		if (tools !== undefined) await configure.setTools({ conversation, tools }, ctx);
	}, context);
	const value = {
		configured: true,
		...(tools === undefined ? {} : { tools: granted(tools, offers!, reply) }),
		note: "A model or location applies from its next run.",
	};
	return { value, conversation };
}

/** Stops a subagent's work (no report: the main agent knows), and archives it when asked. */
async function stop(call: Call) {
	const { args, api, context } = call;
	await mainOnly(call, "stop");
	const settings = await settingsOf(call, context);
	const key = agentNamed(settings, args.name);
	const conversation = conversationId(key);
	// Every carrier of the run it stops, a consumed steer's too: the main agent knows. A commit per signal (it reads
	// its task, so none comes after another's write).
	for (const carrier of await api.commit((tx) => runCarriers(tx, conversation), context))
		await api.commit((tx) => tx.signal(carrier, Quiet, QUIET, {}), context);
	await (await api.conversation(conversation, context))!.abort(context);
	if (args.archive === true) await archiveAgent(call, key, true);
	return { value: { stopped: true }, conversation: key };
}

/**
 * The subagents (archived ones too with `archived`), each with its conversation, state, model, location and tools;
 * for the main agent, the tools it may give: its direct tools and code-mode namespaces, one line each.
 */
async function list(call: Call): Promise<JsonValue> {
	const { args, api, objects, context } = call;
	const settings = await settingsOf(call, context);
	const read = objects.agent;
	// What each subagent got is told from the main agent's tools; a subagent asking sees the allowlists as given
	// (`null`: none, everything the main agent has).
	const main = await topLevel(api, context);
	const tools = main ? await offered(api, context) : undefined;
	const rows = [
		...(await until(read.conversations, () => true, context)).rows,
		...(args.archived === true ? (await until(read.archivedConversations, () => true, context)).rows : []),
	];
	const agents = rows.flatMap((row) => {
		const own = settings.conversations.get(row.conversation);
		if (own?.name === undefined) return [];
		return [
			{
				name: own.name,
				conversation: row.conversation,
				state: row.run.kind === "busy" ? "working" : row.run.kind,
				model: row.model,
				location: row.location,
				tools:
					tools !== undefined
						? granted(own.tools ?? null, tools, own.reply !== undefined)
						: own.tools === undefined || own.tools === null
							? null
							: [...own.tools, SUBAGENT_TOOL, ...(own.reply === undefined ? [] : [REPLY_TOOL])],
				archived: own.archived === true,
			},
		];
	});
	if (tools === undefined) return { agents } satisfies JsonValue;
	return { agents, tools: [...tools.direct, ...tools.codemode, ...tools.namespaces] } satisfies JsonValue;
}

/** A tool the main agent may give, as `list` shows it: its name and its description's first sentence. */
type Offered = { readonly name: string; readonly about: string };

/**
 * The tools the main agent may give (`subagent` it never gives: every subagent keeps it): its direct tools, code mode
 * (`codemode`, its own tool, when it has it) and its code-mode namespaces, one line each.
 */
async function offered(
	api: ToolExecutionApi,
	context: Context,
): Promise<{ readonly direct: Offered[]; readonly codemode: Offered[]; readonly namespaces: Offered[] }> {
	const agent = await api.agent(context);
	const direct: Offered[] = [];
	const codemode: Offered[] = [];
	for (const { name, description } of agent.tools) {
		if (name === SUBAGENT_TOOL) continue;
		(name === CODEMODE_TOOL_NAME ? codemode : direct).push({ name, about: firstSentence(description) });
	}
	const namespaces = new Map<string, string>();
	const of = namespacesOf(agent.extensions);
	for (const { name } of agent.callable) {
		const namespace = of.get(name);
		if (namespace !== undefined && !namespaces.has(namespace.name))
			namespaces.set(namespace.name, firstSentence(namespace.description));
	}
	return { direct, codemode, namespaces: [...namespaces].map(([name, about]) => ({ name, about })) };
}

/**
 * What a subagent with allowlist `allowed` gets of the `tools` the main agent offers, by name, as the harness makes its
 * filter (`plugins/harness/tool-allowlist.ts`): `null` everything; else the names it gives that are offered, code mode
 * when it names it or a namespace, and `subagent` always (with a one-shot's `reply`).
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
	const namespaces = given(tools.namespaces);
	const codemode =
		tools.codemode.length > 0 && (allowed === null || allowed.includes(CODEMODE_TOOL_NAME) || namespaces.length > 0);
	return [
		...given(tools.direct),
		...(codemode ? [CODEMODE_TOOL_NAME] : []),
		...namespaces,
		SUBAGENT_TOOL,
		...(reply ? [REPLY_TOOL] : []),
	];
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
