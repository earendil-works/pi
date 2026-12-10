// The subagents' Durable tasks (target §9, "Subagents"; Durable §7.3 "A persistent background subagent", §5.5, §5.7):
// the anchor that owns a subagent's conversation and the reporter that carries one message to a subagent and its answer
// back. The anchor is a background task of the conversation that spawned it, so its Stop and idle waits never reach a
// subagent; a spawn's first reporter is the anchor's own (made in the commit that makes the anchor, so a restart before
// the subagent's registration on A resumes it, and the end of an anchor no registry row names ends it too), every later
// one a background task of the conversation that sent. Both come with an extension every conversation has
// (`worker.ts`), so pending ones resume after a restart and messages already queued are delivered even where the
// subagent tool is no longer given.
//
// A reporter parks while the subagent works: it submits the message (`notify` to itself), sleeps on the settlement, and
// wakes to what the message came to (`outcome.ts`). A spawn's first one waits before that until A's registration is in
// the settings and the harness applied its choices. A one-shot subagent with a reply schema that ended its run without
// calling `reply` is asked once more ("Call the reply tool…") and waited for again. Then it reports to the main
// conversation the settings named when the message settled (recorded
// with the outcome, so a replay reports to the same one): a steer kept through a Stop (`onAbort: "keep"`: messages
// between agents never wait for the receiver's run to end, they join it at its next step), with a
// request id of the answer it reports, so an answered run is reported once whatever inputs it took (a steer it took
// is its first input's reporter's), while a failed or stopped input reports its failure for itself: Durable keeps no
// record of a failed run's inputs once a later run starts, so a failed run that took several inputs reports once per
// input, each with the full reason and detail (as p2 did). Nothing
// is reported when the main agent stopped the run (`Quiet`), and nothing when a script waiting for the answer
// (`Awaited`) took it: the reporter then waits for that call to end, and reports after all if it did not complete (a
// one-shot with a schema is waited for through its reporter's outcome, which is then the script's). A one-shot is
// archived once answered, its answer reported like any subagent's unless a script took it.

import {
	type Context,
	type ConversationKey,
	conversationId,
	conversationKey,
	type InputAuthor,
	inputDraft,
	type NativeWatchable,
	num,
	obj,
	type RegistryValue,
	reportError,
	until,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	type ConversationId,
	chord,
	defineDoc,
	defineSignal,
	defineTask,
	type KnownSettings,
	LiveDoc,
	type OpenHarness,
	type SessionObjects,
	type SessionSettings,
	type SettledSubmissionRecord,
	type SubmissionId,
	SubmissionSettled,
	type TaskId,
	type TaskRuntime,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import { type Outcome, outcomeOf, reportAuthor, reported } from "./outcome.ts";
import { subagentsPlugin } from "./plugin.ts";

/**
 * What the subagents' tool and reporters read of the worker: the settings (the registry, the main conversation), the
 * open harness, and the session's objects as the parts are given them (each give a new value: a holding back after a
 * hand-over).
 */
export type SubagentSources = {
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	readonly harness: RegistryValue<OpenHarness | undefined>;
	readonly given: NativeWatchable<SessionObjects | undefined>;
};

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

/** "No report": the main agent stopped the run this reporter's message is in. */
export const Quiet = defineSignal({ name: subagentsPlugin.id("quiet"), version: 1, schema: obj({}) });

/** A reporter's `Quiet` key. */
export const QUIET = "quiet";

/** "A script waits for this answer": the waiting call's task, whose completion means it took the answer. */
export const Awaited = defineSignal({
	name: subagentsPlugin.id("awaited"),
	version: 1,
	schema: obj({ waiter: num() }),
});

/** A reporter's `Awaited` key. */
export const AWAITED = "awaited";

/**
 * The last message the subagent sent the main agent in the run a reporter's message is in, written once the send was
 * admitted: a final answer with the same words says so instead of saying them twice. Retires with its reporter.
 */
export const SentDoc = defineDoc<{ text?: string }>({
	kind: subagentsPlugin.id("sent"),
	version: 1,
	scope: "task",
	initial: () => ({}),
	// One small field, rewritten whole.
	checkpointWhen: () => true,
});

/** What a reporter carries: the message (`text` by `author`) to subagent `name`'s conversation `to`, and how. */
export type ReporterInput = {
	readonly to: ConversationId;
	readonly name: string;
	readonly text: string;
	readonly author: InputAuthor;
	/** A spawn's task: submitted once A's registration is in the settings and applied. */
	readonly first: boolean;
	/** A one-shot subagent's: archived once answered; `reply`: asked once more for its `reply` call. */
	readonly once?: { readonly reply: boolean };
};

/** Where a settled message's report goes and under which request id: the main conversation then, and the run's key. */
type Target = { readonly main: ConversationKey; readonly run: string };

/**
 * A reporter's phase: waiting for the registration (a spawn's); delivering; waiting for the settlement of its `attempt`
 * (the message, or the one ask for a one-shot's reply; `joined`: the first input of the run under way a steer was
 * admitted into, whose reporter reports that run if it answered); asking for the reply; reporting what the
 * message came to; waiting for the call of a script that waits for the answer to end.
 */
type ReporterState =
	| { phase: "setup" }
	| { phase: "deliver" }
	| { phase: "settled"; attempt: 1 | 2; joined?: SubmissionId }
	| { phase: "ask" }
	| { phase: "report"; outcome: Outcome; target: Target }
	| { phase: "handed"; outcome: Outcome; target: Target; waiter: number };

/** A reporter's runtime. */
type Runtime = TaskRuntime<ReporterInput, ReporterState, Outcome, object>;

/** A task phase's context. */
type PhaseContext = Parameters<Runtime["commit"]>[1];

/** What a one-shot subagent is asked once when its run ended without `reply`. */
const ASK_REPLY = "Call the reply tool with your result; your answer must be its arguments.";

/** The reporter task's definition over `sources` (the facet's: a reload makes it anew, as the extension it comes with). */
export function reporter(sources: SubagentSources) {
	return defineTask<ReporterInput, ReporterState, Outcome>({
		name: subagentsPlugin.id("reporter"),
		version: 1,
		initial: (input) => (input.first ? { phase: "setup" } : { phase: "deliver" }),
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
				) {
					const outcome: Outcome = {
						state: "failed",
						text: `Failed: the model ${model.model} of provider ${model.provider} isn't available here; the task was not sent.`,
					};
					const target = { main: settings.main, run: `t${runtime.taskId}` };
					return runtime.commit(
						() => ({ status: "running", checkpoint: { phase: "report", outcome, target } }),
						context,
					);
				}
				return runtime.commit(() => ({ status: "running", checkpoint: { phase: "deliver" } }), context);
			},
			deliver: async (task, runtime, context) => {
				const { to, text, author } = task.input;
				const target = (await runtime.conversation(to, context))!;
				// Admitted in the commit that reads the run under way: it joins it (its first input owns the report), unless
				// that run is its own message's (a spawn's task, submitted by the call too under the same request).
				return runtime.commit(async (tx) => {
					const first = (await tx.doc(LiveDoc, to)).run?.inputs[0];
					const own = await target.admit(tx, messageDraft(runtime.taskId, text, author, 1));
					const joined = first === own ? undefined : first;
					return {
						status: "sleeping",
						signals: [SubmissionSettled.key("settled-1")],
						checkpoint: { phase: "settled", attempt: 1, ...(joined === undefined ? {} : { joined }) },
					};
				}, context);
			},
			settled: async (task, runtime, context) => {
				const { attempt, joined } = task.state.checkpoint;
				const { to, once } = task.input;
				const settled = await runtime.readSignal(SubmissionSettled, `settled-${attempt}`, context);
				if (settled?.kind !== "value") throw new Error("subagents: a reporter woke without its settlement");
				const { main } = await known(sources, context);
				// What the message came to and where its report goes, decided once and kept: a replay reports the same.
				return runtime.commit(async (tx) => {
					const outcome = await outcomeOf(tx, to, settled.value);
					// A one-shot subagent with a schema whose run ended without its reply: asked once more.
					if (once?.reply === true && attempt === 1 && outcome.state === "answered" && outcome.reply === undefined)
						return { status: "running", checkpoint: { phase: "ask" } };
					// A steer an answered run took: the run's first input's reporter reports it.
					if (joined !== undefined && (await sameRun(tx, settled.value, joined)))
						return { status: "terminal", outcome: { status: "completed", result: outcome } };
					const sent = (await tx.doc(SentDoc, runtime.taskId)).text;
					const target = { main, run: runKey(settled.value) };
					return { status: "running", checkpoint: { phase: "report", outcome: reported(outcome, sent), target } };
				}, context);
			},
			ask: async (task, runtime, context) => {
				const { to, author } = task.input;
				await submitTo(runtime, to, ASK_REPLY, author, 2, context);
				return sleepOn(runtime, 2, context);
			},
			report: async (task, runtime, context) => {
				const { outcome, target } = task.state.checkpoint;
				const { to, name, once } = task.input;
				if ((await runtime.readSignal(Quiet, QUIET, context)) === undefined) {
					const awaited = await runtime.readSignal(Awaited, AWAITED, context);
					if (awaited === undefined) await report(runtime, to, name, outcome, target, context);
					// A script waits for this answer: it reports only if the script's call doesn't complete. A one-shot's with
					// a schema waits for this reporter's outcome itself (after the one ask), so the outcome is its.
					else if (awaited.kind === "value" && once?.reply !== true) {
						const { waiter } = awaited.value;
						return runtime.commit(
							() => ({
								status: "waiting",
								on: [waiter as TaskId],
								policy: "allSettled",
								checkpoint: { phase: "handed", outcome, target, waiter },
							}),
							context,
						);
					}
				}
				return answered(sources, runtime, to, once, outcome, context);
			},
			handed: async (task, runtime, context) => {
				const { outcome, target, waiter } = task.state.checkpoint;
				const { to, name, once } = task.input;
				// The script's call ended: completed, it returned the answer; else nobody took it.
				const [ended] = await runtime.outcomes([waiter as TaskId], context);
				if (ended!.status !== "completed") await report(runtime, to, name, outcome, target, context);
				return answered(sources, runtime, to, once, outcome, context);
			},
		},
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});
}

/** The settings once known (a reporter runs only on a worker with a session). */
async function known(sources: SubagentSources, context: Context): Promise<KnownSettings> {
	// `until` resolves with a value its test passed.
	return (await until(sources.settings, (now) => now?.known === true, context)) as KnownSettings;
}

/** Ends the reporter with `outcome` (what `answer` gives), a one-shot's archived first. */
async function answered(
	sources: SubagentSources,
	runtime: Runtime,
	to: ConversationId,
	once: ReporterInput["once"],
	outcome: Outcome,
	context: PhaseContext,
): Promise<void> {
	if (once !== undefined) await archived(sources, to, context);
	return completed(runtime, outcome, context);
}

/** Ends the reporter with `outcome`: what `answer` gives. */
function completed(runtime: Runtime, outcome: Outcome, context: PhaseContext) {
	return runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: outcome } }), context);
}

/**
 * Submits `text` by `author` to conversation `to` for the reporter's `attempt` (`messageDraft`), telling the reporter
 * when it settles.
 */
async function submitTo(
	runtime: Runtime,
	to: ConversationId,
	text: string,
	author: InputAuthor,
	attempt: 1 | 2,
	context: PhaseContext,
): Promise<void> {
	const target = (await runtime.conversation(to, context))!;
	await target.submit(messageDraft(runtime.taskId, text, author, attempt), context);
}

/**
 * Reporter `reporter`'s message for its `attempt`: `text` by `author`, a steer (messages between agents join the run
 * under way at its next step, never waiting for it to end), settling into the reporter's `settled-<attempt>`;
 * kept through a Stop of the subagent (`onAbort: "keep"`: another agent's message, which a person's Stop must not drop);
 * a request id per reporter and attempt, so it is admitted once however often it is submitted (a rerun after a
 * restart, the spawn's own submit beside its reporter's).
 */
export function messageDraft(reporter: TaskId, text: string, author: InputAuthor, attempt: 1 | 2) {
	return {
		...inputDraft(author, text, []),
		whenBusy: "steer" as const,
		onAbort: "keep" as const,
		requestId: `subagent:${reporter}:${attempt}`,
		notify: { taskId: reporter, key: `settled-${attempt}` },
	};
}

/**
 * Whether `mine` (an input to conversation `to`) was answered by the run whose first input is `joined` (read in `tx`):
 * both settled with the same answer, the one evidence of a common run Durable keeps. A failed input never counts as a
 * member: Durable keeps nothing of its run's inputs once a later run starts, so each failed input reports its failure
 * for itself (a failed run that took several inputs reports once per input).
 */
async function sameRun(tx: Tx, mine: SettledSubmissionRecord, joined: SubmissionId): Promise<boolean> {
	if (mine.status !== "done") return false;
	const first = await tx.submission(joined);
	return first?.status === "done" && first.answer === mine.answer;
}

/**
 * The key of what a reporter reports (its report's request id): an answered run's answer, so the inputs one run took
 * together report it once; a failed or stopped input's own submission (each reports its failure for itself).
 */
function runKey(settled: SettledSubmissionRecord): string {
	return settled.status === "done" ? `a${settled.answer}` : `s${settled.id}`;
}

/** Parks the reporter until its `attempt`'s settlement arrives (an early one wakes it at once). */
function sleepOn(runtime: Runtime, attempt: 1 | 2, context: PhaseContext) {
	return runtime.commit(
		() => ({
			status: "sleeping" as const,
			signals: [SubmissionSettled.key(`settled-${attempt}`)],
			checkpoint: { phase: "settled" as const, attempt },
		}),
		context,
	);
}

/**
 * Reports `outcome` of subagent `name` (conversation `to`) to `target`'s main conversation: an input by the subagent, a
 * steer when the main agent works (it reaches it at its next step), kept through its Stop, sent once per run of the subagent (`report:<to>:<run>`).
 */
async function report(
	runtime: Runtime,
	to: ConversationId,
	name: string,
	outcome: Outcome,
	{ main, run }: Target,
	context: PhaseContext,
): Promise<void> {
	const conversation = (await runtime.conversation(conversationId(main), context))!;
	await conversation.submit(
		{
			...inputDraft(reportAuthor(to, name, outcome), outcome.text, []),
			whenBusy: "steer",
			onAbort: "keep",
			requestId: `report:${to}:${run}`,
		},
		context,
	);
}

/**
 * Archives one-shot subagent `to` on the agent thing, as the session's agents, once its answer is in: once the session's
 * objects are there (a holding missing for a while, as at a hand-over, is waited for: it is given again). Agents that
 * lost Archive leave it listed, reported: its answer is the script's all the same, and a person or the main agent
 * archives it.
 */
async function archived(sources: SubagentSources, to: ConversationId, context: PhaseContext): Promise<void> {
	const open = sources.harness.value!;
	await open.ready(context);
	await until(sources.given, () => open.objects !== undefined, context);
	const agent = withTicks(open.objects!.agent, "archive");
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
 * The reporters of conversation `conversation`'s run under way, read in `tx`: the task each of its inputs notifies (a
 * reporter is the only one that sets `notify` on a subagent's input); none while it is idle.
 */
export async function runReporters(tx: Tx, conversation: ConversationId): Promise<TaskId<Outcome>[]> {
	const inputs: readonly SubmissionId[] = (await tx.doc(LiveDoc, conversation)).run?.inputs ?? [];
	const reporters: TaskId<Outcome>[] = [];
	for (const input of inputs) {
		const notify = (await tx.submission(input))?.notify;
		if (notify !== undefined) reporters.push(notify.taskId as TaskId<Outcome>);
	}
	return reporters;
}
