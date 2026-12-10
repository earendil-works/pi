// The `subagent` tool (target §9, "Subagents"; ERNDL-1631): one direct tool, six actions, in every conversation of the
// session; each action checks who calls it. The main agent (a top-level conversation) spawns, messages, configures,
// stops and lists its subagents; a subagent (a conversation the agent thing's registry names) messages the main agent
// and its siblings, reads an answer and lists. Subagents belong to the session: they are A's registry rows (`addAgent`),
// their choices A's (`setModel`, `moveLocation`, `setTools`, `archiveAgent`), each Durable conversation owned by a
// background anchor task of the conversation that spawned it.
//
// Spawn, in order: in one Durable commit the anchor, the conversation it owns (made, or forked before the caller's
// current turn), idle, and the anchor's reporter carrying the task (`tasks.ts`), which waits; then its row on A with its
// first choices (one write, the checks of each choice's own method; a refusal aborts the anchor, its reporter with it);
// once the worker applied them, the task is submitted (the call, and its reporter: one request, admitted once). A crash
// before A's row leaves an idle conversation and its anchor with no row: the worker ends such anchors when it opens
// (`worker.ts`, `orphans`); after it, the reporter submits the task when the harness opens again.

import {
	bool,
	type Context,
	type ConversationKey,
	conversationId,
	conversationKey,
	forbidden,
	type InputAuthor,
	inputDraft,
	invalid,
	type JsonValue,
	ModelChoice,
	map,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	ToolsAllowlist,
	union,
	unknown,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	AssistantEntry,
	answered,
	CODEMODE_TOOL_NAME,
	type ConversationId,
	chord,
	defineTool,
	type EntryId,
	type HarnessTool,
	type KnownSettings,
	LiveDoc,
	namespacesOf,
	type OpenHarness,
	PlaceInput,
	placeOf,
	type SessionObjects,
	type TaskId,
	type ToolExecutionApi,
	type Tx,
	topLevel,
} from "@earendil-works/p4/v1/worker";
import { MAIN_NAME, REPLY_TOOL, SUBAGENT_TOOL } from "./names.ts";
import { answeredAt, ended, type Outcome, outcomeOf } from "./outcome.ts";
import {
	Anchor,
	AWAITED,
	Awaited,
	messageDraft,
	QUIET,
	Quiet,
	type ReporterInput,
	type reporter,
	runReporters,
	SentDoc,
	type SubagentSources,
} from "./tasks.ts";

/** The tool's arguments: the action and the fields it takes. */
const Args = obj({
	action: oneOf("spawn", "send", "answer", "configure", "stop", "list"),
	name: opt(str({ min: 1, max: 200 })),
	task: opt(str({ min: 1 })),
	context: opt(oneOf("fresh", "fork")),
	model: opt(union([ModelChoice, nul()])),
	location: opt(PlaceInput),
	tools: opt(union([ToolsAllowlist, nul()])),
	once: opt(bool()),
	schema: opt(map(unknown())),
	to: opt(str({ min: 1, max: 200 })),
	message: opt(str({ min: 1 })),
	steer: opt(bool()),
	wait: opt(bool()),
	archive: opt(bool()),
	archived: opt(bool()),
});

/** The tool's arguments (see `Args`). */
type Args = Static<typeof Args>;

/** The description the model reads (the others' lessons: when to spawn, end the turn, never poll). */
const DESCRIPTION =
	"Subagents: other agents of this session working beside you, each in a conversation of its own. Don't spawn " +
	"subagents unless the person asks or the work clearly splits; give parallel ones disjoint files. After spawning or " +
	"sending, end your turn: answers arrive as messages and start your next turn. Never poll; `answer` with `wait` is " +
	"for scripts (a direct call with wait is refused). A direct spawn makes a kept subagent you can message again; " +
	"`once` and `schema` are for scripts (fan-out, structured results; a direct call with them is refused). Actions: " +
	"spawn {name, task, context: fresh|fork (fork: it starts from your context before this turn), " +
	"model, location {folder, machine: an id or a name, left out: yours}, tools (an allowlist from `list`'s tools: " +
	"direct tools, codemode, code-mode namespaces (a namespace brings codemode); left out: all of yours; subagent is " +
	"always kept, so [] is subagent alone; the answer says exactly what it got), once (scripts: a one-shot, archived once answered; with schema, a JSON Schema of an object, it answers " +
	"through its `reply` tool and `answer` gives `result`)}; send {to: a subagent's name or main, message, steer}; " +
	"answer {name, wait}: its latest answer {state: working|idle|failed|stopped, text, result}; configure {name, model, " +
	"location, tools} (null: inherit again); stop {name, archive}; list {archived}: the subagents, and for the main " +
	"agent the tools it may give. A subagent may send, answer and list.";

/** The `subagent` tool for the session's `objects`, over `sources`, its reporters `Reporter`'s. */
export function subagentTool(
	objects: SessionObjects,
	sources: SubagentSources,
	Reporter: ReturnType<typeof reporter>,
): HarnessTool {
	return defineTool({
		name: SUBAGENT_TOOL,
		description: DESCRIPTION,
		direct: true,
		parameters: Args,
		structuredOutputSchema: unknown(),
		execute: async (args, api, context) => {
			const call = { args, api, objects, sources, Reporter, context };
			switch (args.action) {
				case "spawn":
					return answered(await spawn(call));
				case "send":
					return answered(await send(call));
				case "answer":
					return answered(await answer(call));
				case "configure":
					return answered(await configureAgent(call));
				case "stop":
					return answered(await stop(call));
				case "list":
					return answered(await list(call));
			}
		},
	});
}

/** One call of the tool: its arguments and what it acts through. */
type Call = {
	readonly args: Args;
	readonly api: ToolExecutionApi;
	readonly objects: SessionObjects;
	readonly sources: SubagentSources;
	readonly Reporter: ReturnType<typeof reporter>;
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
 * a name), made once per map (a change of the choices makes a new map) and let go with it.
 */
const registries = new WeakMap<KnownSettings["conversations"], ReadonlyMap<string, ConversationKey>>();

/** The registry of `settings` (see `registries`). */
function registryOf({ conversations }: KnownSettings): ReadonlyMap<string, ConversationKey> {
	let named = registries.get(conversations);
	if (named === undefined) {
		named = new Map(
			[...conversations].flatMap(([key, own]) => (own.name === undefined ? [] : [[own.name, key] as const])),
		);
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

/** Spawns a subagent (see the file's head); answers its name and conversation. */
async function spawn(call: Call) {
	const { args, api, sources, context } = call;
	await mainOnly(call, "spawn");
	const { name, task, model, location, tools, once, schema } = args;
	if (name === undefined || task === undefined) throw invalid("args", "subagents: spawn takes a `name` and a `task`");
	if ((once === true || schema !== undefined) && !fromScript(api))
		throw invalid("args", "subagents: once is for scripts; spawn a normal subagent");
	if (schema !== undefined && once !== true) throw invalid("args", "subagents: `schema` is for a one-shot (`once`)");
	if (schema !== undefined && schema.type !== "object")
		throw invalid("args", 'subagents: `schema` is a JSON Schema of an object (`type: "object"`)');
	// `main` names the main agent in a send: no subagent takes it.
	if (name === MAIN_NAME)
		throw invalid("args", "subagents: main names the main agent; give the subagent another name");
	if (model !== undefined && model !== null) available(api, model);
	const settings = await settingsOf(call, context);
	if (registryOf(settings).has(name)) throw invalid("args", `subagents: ${name} exists already: send to it`);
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
		const first: ReporterInput = {
			to: child.id,
			name,
			text: task,
			author: {
				kind: "conversation",
				conversation: caller(api),
				name: MAIN_NAME,
				// Main as it writes (another top-level conversation spawns too).
				...(caller(api) === settings.main ? { main: true as const } : {}),
			},
			steer: false,
			first: true,
			...(once === true ? { once: { reply: schema !== undefined } } : {}),
		};
		const reporter = await tx.createTask(call.Reporter, first, ownership);
		return { anchor, reporter, conversation: child.id, at, first };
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
						...(tools === undefined ? {} : { tools }),
						...(schema === undefined ? {} : { reply: schema }),
					},
					ctx,
				),
			context,
		);
	} catch (error) {
		// Never a subagent on a choice A refused (target §9): its conversation and reporter end with the anchor.
		await open(call).durable.abortTask(made.anchor, context);
		throw error;
	}
	// Its choices applied before its first request: the settings name it, and the harness made Durable match them. Then
	// the task is submitted here, so the subagent works when the call returns (its reporter's own submit of it, the
	// same request, is admitted once).
	await until(sources.settings, (now) => now?.known === true && now.conversations.get(key)?.name === name, context);
	await open(call).ready(context);
	// Its model gone meanwhile: not sent here; its reporter finds it gone too and says so.
	if (model === undefined || model === null || api.models.getModel(model.provider, model.model) !== undefined) {
		const child = (await api.conversation(made.conversation, context))!;
		await child.submit(messageDraft(made.reporter, task, made.first.author, "followUp", 1), context);
	}
	const uncached = fork && (model !== undefined || tools !== undefined);
	return {
		name,
		conversation: key,
		tools: granted(tools ?? null, await offered(api, context), schema !== undefined),
		...(uncached ? { note: "Context not cached: a fork on another model or with fewer tools pays it in full." } : {}),
	};
}

/**
 * Refuses `model` when this worker's models don't have it (A offers a provider the worker wasn't given): a subagent
 * never runs on another model than the one asked for.
 */
function available(api: ToolExecutionApi, model: ModelChoice): void {
	if (api.models.getModel(model.provider, model.model) === undefined)
		throw invalid("args", `subagents: model ${model.model} of provider ${model.provider} isn't available here`);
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

/** Starts a reporter carrying `text` by `author` to subagent `name` (conversation `to`), a background task of the caller. */
async function startReporter(
	{ api, Reporter, context }: Call,
	to: ConversationId,
	name: string,
	text: string,
	author: InputAuthor,
	steer: boolean,
): Promise<void> {
	const input: ReporterInput = { to, name, text, author, steer, first: false };
	await api.commit(
		(tx) =>
			tx.createTask(Reporter, input, {
				ownership: { kind: "conversation" },
				conversationId: api.conversationId,
				background: true,
			}),
		context,
	);
}

/**
 * Sends a message: the main agent's to a subagent (restoring an archived one; its answer comes back as a report), a
 * subagent's to the main agent or a sibling (refused when the sibling is archived: only the main agent restores one).
 */
async function send(call: Call) {
	const { args, api, context } = call;
	const { to, message, steer } = args;
	if (to === undefined || message === undefined) throw invalid("args", "subagents: send takes `to` and a `message`");
	const settings = await settingsOf(call, context);
	const self = settings.conversations.get(caller(api))?.name;
	if (self === undefined) {
		// The main agent (or another top-level conversation) to a subagent.
		const key = agentNamed(settings, to);
		if (settings.conversations.get(key)?.archived === true)
			await chord(
				(ctx) => agentWith(call, "archive").archiveAgent({ conversation: key, archived: false }, ctx),
				context,
			);
		const author: InputAuthor = {
			kind: "conversation",
			conversation: caller(api),
			name: MAIN_NAME,
			...(caller(api) === settings.main ? { main: true as const } : {}),
		};
		await startReporter(call, conversationId(key), to, message, author, steer === true);
		return { sent: true };
	}
	const key = to === MAIN_NAME ? settings.main : agentNamed(settings, to);
	if (to !== MAIN_NAME && settings.conversations.get(key)?.archived === true)
		throw forbidden(`subagents: ${to} is archived; ask main`);
	const target = await api.conversation(conversationId(key), context);
	if (target === undefined) throw invalid("args", `subagents: no conversation ${key}`);
	await target.submit(
		{
			...inputDraft({ kind: "conversation", conversation: caller(api), name: self }, message, []),
			whenBusy: steer === true ? ("steer" as const) : ("followUp" as const),
			onAbort: "keep" as const,
			requestId: `subagent:${api.taskId}`,
		},
		context,
	);
	// Admitted: a final answer of this run with the same words says so instead of repeating them (`tasks.ts`). A
	// commit per reporter: one that writes reads nothing after.
	if (to === MAIN_NAME)
		for (const reporter of await api.commit((tx) => runReporters(tx, api.conversationId), context))
			await api.commit(async (tx) => {
				(await tx.doc(SentDoc, reporter)).text = message;
			}, context);
	return { sent: true };
}

/** What `answer` gives: a subagent's state, its latest answer's text, and a one-shot's reply. */
type Answer = {
	readonly state: "working" | "idle" | "failed" | "stopped";
	readonly text?: string;
	readonly result?: JsonValue;
};

/**
 * Whether the call is a code-mode script's (a nested call): its id is `<callId>/<key>` (Durable spec §7.3, nested
 * calls), a model's own has no `/`. Waiting on an answer and one-shots are a script's.
 */
function fromScript(api: Call["api"]): boolean {
	return api.callId.includes("/");
}

/**
 * Subagent `name`'s latest answer: working while a run is under way (with `wait`, until it ends: then that run's
 * answer, which no report repeats once this call returned it), else the newest run's end (its failure or Stop, or its
 * final answer). A one-shot's run is waited for through its reporter, which may ask once more for its reply.
 */
async function answer(call: Call): Promise<Answer> {
	const { args, api, context } = call;
	const settings = await settingsOf(call, context);
	const key = agentNamed(settings, args.name);
	const conversation = conversationId(key);
	// A model waits by ending its turn (the answer comes to it as a message); a script's nested call waits here.
	if (args.wait === true && !fromScript(api))
		throw invalid(
			"args",
			"subagents: answer with wait is for scripts; end your turn: the answer comes to you as a message",
		);
	if (args.wait !== true) {
		const running = (await api.snapshot(LiveDoc, conversation, context))?.run?.inputs[0];
		return running === undefined ? api.commit((tx) => lastAnswer(tx, conversation), context) : { state: "working" };
	}
	// The run to wait for and its reporter, read in one commit; this call takes that run's answer, so the reporter of
	// its first input (the run's report) is told there, while the run is still under way: it reports only if this call
	// doesn't complete. A one-shot with a reply schema answers through its reporter, after its one ask.
	const reply = settings.conversations.get(key)?.reply !== undefined;
	const run = await api.commit(async (tx) => {
		const running = (await tx.doc(LiveDoc, conversation)).run?.inputs[0];
		if (running === undefined) return undefined;
		const reporter = (await tx.submission(running))?.notify?.taskId as TaskId<Outcome> | undefined;
		if (reporter !== undefined) await tx.signal(reporter, Awaited, AWAITED, { waiter: api.taskId });
		return { running, reporter };
	}, context);
	// Ended before this call read it: its answer was reported, and this call reads it as history.
	if (run === undefined) return api.commit((tx) => lastAnswer(tx, conversation), context);
	if (reply && run.reporter !== undefined) {
		const settled = await api.waitForTask(run.reporter, context);
		if (settled.state.outcome.status === "completed") return answerOf(settled.state.outcome.result);
	}
	// Another's input (a person's into the subagent's transcript): its own outcome.
	const record = await (await open(call).durable.submission(run.running, context))!.wait(context);
	return answerOf(await api.commit((tx) => outcomeOf(tx, conversation, record), context));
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
 * How conversation `conversation`'s newest run ended, while it is idle: its failure or Stop (`pi.live.runFailure`, kept
 * until the next run), else its final answer: the newest assistant entry, read back from the newest entry (only what
 * the run's end wrote after it lies between); none yet: idle, nothing said.
 */
async function lastAnswer(tx: Tx, conversation: ConversationId): Promise<Answer> {
	const failure = (await tx.doc(LiveDoc, conversation)).runFailure;
	if (failure !== undefined) return answerOf(ended(failure.reason, failure.detail));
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
	if (args.model !== undefined && args.model !== null) available(call.api, args.model);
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
		if (args.tools !== undefined) await configure.setTools({ conversation, tools: args.tools }, ctx);
	}, context);
	return {
		configured: true,
		...(args.tools === undefined ? {} : { tools: granted(args.tools, await offered(api, context), reply) }),
		note: "A model or location applies from its next run.",
	};
}

/** Stops a subagent's work (no report: the main agent knows), and archives it when asked. */
async function stop(call: Call) {
	const { args, api, context } = call;
	await mainOnly(call, "stop");
	const settings = await settingsOf(call, context);
	const key = agentNamed(settings, args.name);
	const conversation = conversationId(key);
	// Every reporter of the run it stops, a consumed steer's too: the main agent knows. A commit per signal (it reads
	// its task, so none comes after another's write).
	for (const reporter of await api.commit((tx) => runReporters(tx, conversation), context))
		await api.commit((tx) => tx.signal(reporter, Quiet, QUIET, {}), context);
	await (await api.conversation(conversation, context))!.abort(context);
	if (args.archive === true)
		await chord(
			(ctx) => agentWith(call, "archive").archiveAgent({ conversation: key, archived: true }, ctx),
			context,
		);
	return { stopped: true };
}

/**
 * The subagents (archived ones too with `archived`), each with its conversation, state, model, location and tools;
 * for the main agent, the tools it may give: its direct tools and code-mode namespaces, one line each.
 */
async function list(call: Call): Promise<JsonValue> {
	const { args, api, objects, context } = call;
	const settings = await settingsOf(call, context);
	const read = objects.agent;
	// What each subagent got is told from the main agent's tools; a subagent asking sees the allowlists as given.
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
					tools === undefined
						? [...(own.tools ?? []), SUBAGENT_TOOL]
						: granted(own.tools ?? null, tools, own.reply !== undefined),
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

/** A description's first sentence: what a list line shows. */
function firstSentence(text: string): string {
	const end = text.search(/\.(\s|$)/);
	return end === -1 ? text : text.slice(0, end + 1);
}
