// The subagents' Durable tasks (target §9, "Subagents"; Durable §7.3 "A persistent background subagent", §5.5, §5.7):
// the anchor that owns a subagent's conversation, and the carrier of one message an agent sends a subagent (`Carrier`).
// The anchor is a background task of the conversation that spawned it, so its Stop and idle waits never reach a
// subagent; a spawn's first carrier is the anchor's own (made in the commit that makes the anchor, so a restart before
// the subagent's registration on A resumes it, and the end of an anchor no registry row names ends it too), every later
// one a background task of the conversation that sent. Both come with an extension every conversation has
// (`worker.ts`), so pending ones resume after a restart and messages already queued are delivered even where the
// subagent tool is no longer given.
//
// A carrier submits its message as a steer (`notify` to itself), sleeps on the settlement, and then:
// - **reports** (a message sent without `wait`) what it came to back to whoever sent the message (the main agent's: to
//   the main conversation the settings name then), as a steer, in the commit that ends it (a replay reports nothing
//   twice); an archived sender gets it written into its transcript, no run started. An answered run reaches each of its
//   senders once however many of its messages it took: the subagent's `DeliveredDoc` keeps the newest answer delivered
//   to each sender, and only a newer one is reported. A failed input reports its failure, in full, for itself. A Stop is
//   reported to each sender once however many inputs it ended (the conversation's `StopsDoc` counts p4's stops; the
//   count reported is kept); an input withdrawn before it ran says nothing, and the main agent's own stop of the run
//   says nothing (`Quiet`);
// - or **answers** (a script's waiting call, `waits`): its outcome is the task's, its answer marked delivered so no
//   report repeats it; with a reply schema, a run that ended without `reply` is asked once more; a one-shot is
//   archived once it answered, freeing its name, whether or not its caller still waits.
// A spawn's first message waits until A's registration is in the settings and the harness applied its choices. Tasks
// stored by earlier versions finish on their own path (`legacy.ts`).

import {
	type Context,
	type NativeWatchable,
	obj,
	type RegistryValue,
	reportError,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import { conversationId, conversationKey, type InputAuthor, inputDraft } from "@earendil-works/p4/v1/harness";
import {
	type ConversationId,
	chord,
	defineDoc,
	defineSignal,
	defineTask,
	type EntryId,
	LiveDoc,
	type SessionObjects,
	type SettledSubmissionRecord,
	type SubmissionId,
	SubmissionSettled,
	type TaskId,
	type TaskRuntime,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import type { KnownSettings, OpenHarness, SessionSettings } from "@earendil-works/p4/v1/worker/harness";
import { type SessionAgentRef, StopsDoc } from "@earendil-works/p4/v1/worker/sessions";
import { type LegacyState, migrateCarrier, v1Ask, v1Deliver, v1Handed, v1Report, v1Settled } from "./legacy.ts";
import { type Outcome, outcomeOf, reportAuthor } from "./outcome.ts";
import { subagentsPlugin } from "./plugin.ts";

/**
 * What the subagents' tool and carriers read of the worker: the settings (the registry, the main conversation), the
 * open harness, and the session's objects as the parts are given them (each give a new value: a holding back after a
 * hand-over, which a one-shot's archive waits for).
 */
export type SubagentSources = {
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	readonly harness: RegistryValue<OpenHarness | undefined>;
	readonly given: NativeWatchable<SessionObjects | undefined>;
	/** The session's agent thing as its agents hold it (the sessions plugin's `SessionAgent`). */
	readonly agent: RegistryValue<SessionAgentRef | undefined>;
};

/** The session's agent thing as its agents hold it, once the sessions plugin's holding offers it. */
export function sessionAgent(sources: SubagentSources, context: Context): Promise<SessionAgentRef> {
	return until(sources.agent, (agent): agent is SessionAgentRef => agent !== undefined, context);
}

/**
 * The anchor of a subagent's conversation: a background task that completes at once and stays `completing` while the
 * conversation it owns has work (Durable §5.5), so the conversation outlives the turn that made it.
 */
export const Anchor = defineTask<null, { phase: "done" }, null>({
	name: subagentsPlugin.id("anchor"),
	version: 1,
	initial: () => ({ phase: "done" }),
	phases: {
		done: (_anchor, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context),
	},
	abort: (_anchor, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** "No report": the main agent stopped the run this carrier's message is in. */
export const Quiet = defineSignal({ name: subagentsPlugin.id("quiet"), version: 1, schema: obj({}) });

/** A carrier's `Quiet` key. */
export const QUIET = "quiet";

/** What of a subagent's conversation reached one sender: its newest answer entry, and the count of its stops (`StopsDoc`). */
export type Delivered = { answer: number; stops: number };

/**
 * What of a subagent's conversation has reached each sender (`senders`, by `senderKey`: `main` for the main agent's,
 * whichever conversation is main, else the subagent's conversation id): the newest answer entry reported to it or taken
 * by its script's wait, and the count of the stops reported to it. A sender not there has had none; a fork starts with
 * none.
 */
export const DeliveredDoc = defineDoc<{ senders: { [sender: string]: Delivered } }>({
	kind: subagentsPlugin.id("delivered"),
	version: 3,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ senders: {} }),
	// Versions 1 and 2 kept one mark, the main agent's (every report went to it then); version 1 kept the newest entry
	// a Stop was reported at, no count, so no stop counts as reported.
	migrate: (value, from) => {
		const { delivered, stops } = value as { delivered: number; stops?: number };
		return { senders: { [MAIN_SENDER]: { answer: delivered, stops: from === 2 ? stops! : 0 } } };
	},
	// A mark per sender (the session's subagents at most), rewritten whole.
	checkpointWhen: () => true,
});

/** The main agent's key in `DeliveredDoc`. */
const MAIN_SENDER = "main";

/** Carrier `input`'s sender's key in `DeliveredDoc`: the subagent that sent it, else the main agent. */
function senderKey(input: Pick<CarrierInput, "from">): string {
	return input.from === undefined ? MAIN_SENDER : String(input.from);
}

/** What a carrier carries: the message (`text` by `author`) to subagent `name`'s conversation `to`, and for whom. */
export type CarrierInput = {
	readonly to: ConversationId;
	readonly name: string;
	readonly text: string;
	readonly author: InputAuthor;
	/** A spawn's task: submitted once A's registration is in the settings and applied. */
	readonly first: boolean;
	/** A script's waiting call's: answered, not reported; `reply`: a schema's, asked once more; `archive`: a one-shot. */
	readonly waits?: { readonly reply: boolean; readonly archive: boolean };
	/** Its first submission's request id without the attempt (version 2's): admitted once with what it submitted. */
	readonly plainRequest?: true;
	/** The subagent that sent it, which its report goes back to; absent: the main agent's (main as A names it then). */
	readonly from?: ConversationId;
};

/**
 * A carrier's phase: waiting for the registration (a spawn's); delivering; waiting for its `attempt`'s settlement (the
 * message, or the one ask for a schema's reply); asking for the reply; archiving a one-shot that answered; and the
 * phases of a task an earlier version stored (`legacy.ts`).
 */
export type CarrierState =
	| { phase: "setup" }
	| { phase: "deliver" }
	| { phase: "settled"; attempt: 1 | 2 }
	| { phase: "ask" }
	| { phase: "archive"; outcome: Outcome }
	| LegacyState;

/** A carrier's runtime. */
export type CarrierRuntime = TaskRuntime<CarrierInput, CarrierState, Outcome | null, object>;

/** A task phase's context. */
export type PhaseContext = Parameters<CarrierRuntime["commit"]>[1];

/** What a one-shot subagent is asked once when its run ended without `reply`. */
export const ASK_REPLY = "Call the reply tool with your result; your answer must be its arguments.";

/** The carrier task's definition over `sources` (the facet's: a reload makes it anew, as the extension it comes with). */
export function carrier(sources: SubagentSources) {
	return defineTask<CarrierInput, CarrierState, Outcome | null>({
		// The stored name of version 1 and 2's reporter: renaming it would orphan stored tasks.
		name: subagentsPlugin.id("reporter"),
		version: 3,
		initial: (input) => (input.first ? { phase: "setup" } : { phase: "deliver" }),
		migrate: migrateCarrier,
		phases: {
			setup: async (task, runtime, context) => {
				const { to, name } = task.input;
				const key = conversationKey(to);
				// A choice made at the spawn applies before the first request: the settings name it, Durable matches them.
				const settings = (await until(
					sources.settings,
					(now) => now?.known === true && now.conversations.get(key)?.name === name,
					context,
				)) as KnownSettings;
				await sources.harness.value!.ready(context);
				// Never on another model than the one asked for: a model this worker lacks (a restart in between) sends nothing.
				const model = settings.conversations.get(key)?.model;
				if (
					model !== undefined &&
					model !== null &&
					runtime.models.getModel(model.provider, model.model) === undefined
				)
					return endUnsent(sources, runtime, task.input, notSent(model), context);
				return runtime.commit(() => ({ status: "running", checkpoint: { phase: "deliver" } }), context);
			},
			deliver: async (task, runtime, context) => {
				const { to, text, author } = task.input;
				const target = (await runtime.conversation(to, context))!;
				return runtime.commit(async (tx) => {
					await target.admit(
						tx,
						messageDraft(text, author, requestOf(runtime.taskId, task.input, 1), runtime.taskId, 1),
					);
					return sleepOn(1);
				}, context);
			},
			settled: async (task, runtime, context) => {
				const { attempt } = task.state.checkpoint;
				const settled = await settlement(runtime, attempt, context);
				const { to, waits } = task.input;
				// A waiting call's: answered here, its answer marked delivered (no report repeats it); with a schema, a run
				// that ended without `reply` is asked once more; a one-shot archived once it answered.
				if (waits !== undefined)
					return runtime.commit(async (tx) => {
						const outcome = await outcomeOf(tx, to, settled);
						if (settled.type === "input" && settled.status === "done")
							await markDelivered(tx, to, senderKey(task.input), settled.answer);
						if (waits.reply && attempt === 1 && outcome.state === "answered" && outcome.reply === undefined)
							return { status: "running", checkpoint: { phase: "ask" } };
						return waits.archive
							? { status: "running", checkpoint: { phase: "archive", outcome } }
							: done(outcome);
					}, context);
				const quiet = (await runtime.readSignal(Quiet, QUIET, context)) !== undefined;
				const back = await sender(sources, task.input, context);
				const conversation = (await runtime.conversation(back.id, context))!;
				// Decided and reported in the commit that ends the carrier: a replay reports nothing twice.
				return runtime.commit(async (tx) => {
					// The main agent's stop silences only what its abort ended: an answer that won the race is reported.
					const stopped = settled.status === "unanswered" && settled.reason === "aborted";
					const outcome = quiet && stopped ? undefined : await news(tx, to, senderKey(task.input), settled);
					if (outcome !== undefined)
						await conversation.admit(tx, delivered(report(to, task.input.name, outcome), back, runtime.now()));
					return done(null);
				}, context);
			},
			ask: async (task, runtime, context) => {
				const { to, author } = task.input;
				const target = (await runtime.conversation(to, context))!;
				return runtime.commit(async (tx) => {
					await target.admit(
						tx,
						messageDraft(ASK_REPLY, author, requestOf(runtime.taskId, task.input, 2), runtime.taskId, 2),
					);
					return sleepOn(2);
				}, context);
			},
			archive: async (task, runtime, context) => {
				await archived(sources, task.input.to, context);
				return runtime.commit(() => done(task.state.checkpoint.outcome), context);
			},
			v1deliver: (task, runtime, context) => v1Deliver(sources, runtime, task.input, task.state.checkpoint, context),
			v1settled: (task, runtime, context) => v1Settled(sources, runtime, task.input, task.state.checkpoint, context),
			v1ask: (task, runtime, context) => v1Ask(runtime, task.input, task.state.checkpoint, context),
			v1report: (task, runtime, context) => v1Report(runtime, task.input, task.state.checkpoint, context),
			v1handed: (task, runtime, context) => v1Handed(runtime, task.input, task.state.checkpoint, context),
		},
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});
}

/** The settings once known (a carrier runs only on a worker with a session). */
export async function known(sources: SubagentSources, context: Context): Promise<KnownSettings> {
	// `until` resolves with a value its test passed.
	return (await until(sources.settings, (now) => now?.known === true, context)) as KnownSettings;
}

/**
 * Where a carrier's report goes: back to whoever sent its message, the main agent's to main as A names it then; and
 * whether that sender is archived now (a subagent's: the main one never is).
 */
async function sender(
	sources: SubagentSources,
	input: CarrierInput,
	context: Context,
): Promise<{ readonly id: ConversationId; readonly archived: boolean }> {
	const settings = await known(sources, context);
	if (input.from === undefined) return { id: conversationId(settings.main), archived: false };
	return { id: input.from, archived: settings.conversations.get(conversationKey(input.from))?.archived === true };
}

/**
 * Report `draft` as it reaches sender `to`: admitted (a steer); for an archived sender written into its transcript
 * instead, starting no run (it isn't restored): its model reads it with its next input.
 */
function delivered(draft: ReturnType<typeof report>, to: { readonly archived: boolean }, now: number) {
	if (!to.archived) return draft;
	const message = { role: "user" as const, content: draft.content, timestamp: now };
	return { type: "write" as const, entry: { ...draft.entry, model: [message] } };
}

/** A carrier's end with `outcome` (what a waiting call gets; `null`: a report's). */
export function done(outcome: Outcome | null) {
	return { status: "terminal", outcome: { status: "completed", result: outcome } } as const;
}

/**
 * A carrier asleep until its `attempt`'s settlement arrives (an early one wakes it at once), at `checkpoint` (today's
 * `settled`; a version 1 carrier's own, `legacy.ts`).
 */
export function sleepOn(attempt: 1 | 2, checkpoint: CarrierState = { phase: "settled", attempt }) {
	return { status: "sleeping" as const, signals: [SubmissionSettled.key(settledKey(attempt))], checkpoint };
}

/** The settlement signal's key of `attempt` (version 1's keys: its messages admitted then still wake it). */
function settledKey(attempt: 1 | 2): string {
	return `settled-${attempt}`;
}

/** The settlement of the carrier's `attempt`, there once it woke for it. */
export async function settlement(
	runtime: CarrierRuntime,
	attempt: 1 | 2,
	context: PhaseContext,
): Promise<SettledSubmissionRecord> {
	const settled = await runtime.readSignal(SubmissionSettled, settledKey(attempt), context);
	if (settled?.kind !== "value") throw new Error("subagents: a carrier woke without its settlement");
	return settled.value;
}

/** A spawn's task not sent: its model isn't on this worker (a restart after the spawn). */
function notSent(model: { readonly provider: string; readonly model: string }): Outcome {
	return {
		state: "failed",
		text: `Failed: the model ${model.model} of provider ${model.provider} isn't available here; the task was not sent.`,
	};
}

/**
 * A carrier ends with `outcome` before it sent anything: reported, or a waiting call's answer (a one-shot archived
 * first: its name is free again).
 */
async function endUnsent(
	sources: SubagentSources,
	runtime: CarrierRuntime,
	input: CarrierInput,
	outcome: Outcome,
	context: PhaseContext,
): Promise<void> {
	const { waits } = input;
	if (waits !== undefined)
		return runtime.commit(
			() => (waits.archive ? { status: "running", checkpoint: { phase: "archive", outcome } } : done(outcome)),
			context,
		);
	const back = await sender(sources, input, context);
	const conversation = (await runtime.conversation(back.id, context))!;
	return runtime.commit(async (tx) => {
		await conversation.admit(tx, delivered(report(input.to, input.name, outcome), back, runtime.now()));
		return done(null);
	}, context);
}

/**
 * What of `settled` (an input to conversation `to`) its sender (`sender`, a `DeliveredDoc` key) hasn't heard, read and
 * recorded in `tx`: its run's answer when newer than the one delivered to it; its failure, for itself; a Stop that ended
 * it while it ran, once per stop (`StopsDoc`); nothing for an answer it has, a Stop reported to it already, or an input
 * withdrawn before it ran. Each sender of a run's inputs hears its answer.
 */
async function news(
	tx: Tx,
	to: ConversationId,
	sender: string,
	settled: SettledSubmissionRecord,
): Promise<Outcome | undefined> {
	if (settled.type !== "input") throw new Error(`subagents: a carrier woke on a ${settled.type}`);
	const mark = await markOf(tx, to, sender);
	if (settled.status === "done") {
		if (settled.answer <= mark.answer) return undefined;
		mark.answer = settled.answer;
		return outcomeOf(tx, to, settled);
	}
	if (settled.reason !== "aborted") return outcomeOf(tx, to, settled);
	// Withdrawn while queued: it never ran.
	if (settled.entry === undefined) return undefined;
	const stops = (await tx.doc(StopsDoc, to)).count;
	if (stops <= mark.stops) return undefined;
	mark.stops = stops;
	return outcomeOf(tx, to, settled);
}

/** Marks conversation `to`'s answer at entry `answer` delivered to `sender`, in `tx`: no report to it repeats it. */
async function markDelivered(tx: Tx, to: ConversationId, sender: string, answer: EntryId): Promise<void> {
	const mark = await markOf(tx, to, sender);
	if (answer > mark.answer) mark.answer = answer;
}

/** What of conversation `to` reached `sender`, read in `tx` to be recorded (none yet: made). */
async function markOf(tx: Tx, to: ConversationId, sender: string): Promise<Delivered> {
	const { senders } = await tx.doc(DeliveredDoc, to);
	senders[sender] ??= { answer: 0, stops: 0 };
	return senders[sender];
}

/**
 * The request id of a carrier's `attempt`: `subagent:<carrier>:<attempt>`, as version 1 made it (a version 2 carrier's
 * first: `subagent:<carrier>`). The spawn submits its task under the same id as its carrier: admitted once.
 */
export function requestOf(carrierId: TaskId, input: Pick<CarrierInput, "plainRequest">, attempt: 1 | 2): string {
	return attempt === 1 && input.plainRequest === true ? `subagent:${carrierId}` : `subagent:${carrierId}:${attempt}`;
}

/**
 * A message to a subagent: `text` by `author`, a steer (messages between agents join the run under way at its next
 * step, never waiting for it to end), kept through a Stop of the subagent (`onAbort: "keep"`: another agent's message,
 * which a person's Stop must not drop), under `requestId` (a resubmission after a restart is admitted once), settling
 * into carrier `notify`'s signal for `attempt` when one is given.
 */
export function messageDraft(
	text: string,
	author: InputAuthor,
	requestId: string,
	notify?: TaskId,
	attempt: 1 | 2 = 1,
) {
	return {
		...inputDraft(author, text, []),
		whenBusy: "steer" as const,
		onAbort: "keep" as const,
		requestId,
		...(notify === undefined ? {} : { notify: { taskId: notify, key: settledKey(attempt) } }),
	};
}

/**
 * The report of `outcome` of subagent `name` (conversation `to`) to the main conversation: an input by the subagent, a
 * steer (it reaches a busy main agent at its next step), kept through its Stop.
 */
export function report(to: ConversationId, name: string, outcome: Outcome) {
	return {
		...inputDraft(reportAuthor(to, name, outcome), outcome.text, []),
		whenBusy: "steer" as const,
		onAbort: "keep" as const,
	};
}

/**
 * Archives one-shot subagent `to` on the agent thing, as the session's agents, once it answered: once the session's
 * objects are there (a holding missing for a while, as at a hand-over, is waited for: it is given again). Agents that
 * lost Archive leave it listed (its name stays taken), reported.
 */
export async function archived(sources: SubagentSources, to: ConversationId, context: PhaseContext): Promise<void> {
	const open = sources.harness.value!;
	await open.ready(context);
	await until(sources.given, () => open.objects !== undefined, context);
	const agent = withTicks(await sessionAgent(sources, context), "archive");
	if (agent === undefined) {
		reportError(
			"subagents: a one-shot subagent stays listed",
			new Error(`the session's agents may no longer archive conversation ${conversationKey(to)}`),
			context,
		);
		return;
	}
	await chord((ctx) => agent.archiveAgent({ conversation: conversationKey(to), archived: true }, ctx), context);
}

/**
 * The carriers of conversation `conversation`'s run under way, read in `tx`: the task each of its inputs notifies (a
 * carrier is the only one that sets `notify` on a subagent's input); none while it is idle. The main agent's stop
 * quiets them.
 */
export async function runCarriers(tx: Tx, conversation: ConversationId): Promise<TaskId[]> {
	const inputs: readonly SubmissionId[] = (await tx.doc(LiveDoc, conversation)).run?.inputs ?? [];
	const carriers: TaskId[] = [];
	for (const input of inputs) {
		const notify = (await tx.submission(input))?.notify;
		if (notify !== undefined) carriers.push(notify.taskId);
	}
	return carriers;
}
