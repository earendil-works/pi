// The subagents' Durable tasks (target §9, "Subagents"; Durable §7.3 "A persistent background subagent", §5.5, §5.7):
// the anchor that owns a subagent's conversation and the reporter that carries one message an agent sends a subagent
// (without `wait`) and its answer back. The anchor is a background task of the conversation that spawned it, so its
// Stop and idle waits never reach a subagent; a spawn's first reporter is the anchor's own (made in the commit that
// makes the anchor, so a restart before the subagent's registration on A resumes it, and the end of an anchor no
// registry row names ends it too), every later one a background task of the conversation that sent. Both come with an
// extension every conversation has (`worker.ts`), so pending ones resume after a restart and messages already queued
// are delivered even where the subagent tool is no longer given.
//
// A reporter submits its message as a steer (`notify` to itself), sleeps on the settlement, and reports what it came
// to to the main conversation the settings name then, as a steer, in the commit that ends it (so a replay never
// reports twice). An answered run reaches main once however many messages it took: the subagent's `DeliveredDoc` keeps
// the newest answer delivered, and only a newer one is reported (a script's waited answer is marked delivered too, so
// main hears nothing of it). A failed input reports its failure, in full, for itself (each input of a failed run). A
// person's Stop of the running input is reported once ("The user stopped this subagent.": the newest entry it reported
// at is kept), an input withdrawn before it ran says nothing, and the main agent's own stop says nothing (`Quiet`).
// A spawn's first message waits until A's registration is in the settings and the harness applied its choices.

import {
	type Context,
	conversationId,
	conversationKey,
	type InputAuthor,
	inputDraft,
	obj,
	type RegistryValue,
	until,
} from "@earendil-works/p4/v1";
import {
	type ConversationId,
	defineDoc,
	defineSignal,
	defineTask,
	type EntryId,
	type KnownSettings,
	LiveDoc,
	type OpenHarness,
	type SessionSettings,
	type SettledSubmissionRecord,
	type SubmissionId,
	SubmissionSettled,
	type TaskId,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import { type Outcome, outcomeOf, reportAuthor } from "./outcome.ts";
import { subagentsPlugin } from "./plugin.ts";

/** What the subagents' tool and reporters read of the worker: the settings (the registry, the main conversation), the open harness. */
export type SubagentSources = {
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
	readonly harness: RegistryValue<OpenHarness | undefined>;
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

/**
 * What of a subagent's conversation has reached the main agent: the newest answer entry reported or taken by a script's
 * wait (`delivered`), and the newest entry a person's Stop was reported at (`stopped`); 0, none yet. A fork starts
 * with none: its own answers are new.
 */
export const DeliveredDoc = defineDoc<{ delivered: number; stopped: number }>({
	kind: subagentsPlugin.id("delivered"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ delivered: 0, stopped: 0 }),
	// Two numbers, rewritten whole.
	checkpointWhen: () => true,
});

/** What a reporter carries: the message (`text` by `author`) to subagent `name`'s conversation `to`. */
export type ReporterInput = {
	readonly to: ConversationId;
	readonly name: string;
	readonly text: string;
	readonly author: InputAuthor;
	/** A spawn's task: submitted once A's registration is in the settings and applied. */
	readonly first: boolean;
};

/** A reporter's phase: waiting for the registration (a spawn's); delivering; waiting for the settlement. */
type ReporterState = { phase: "setup" } | { phase: "deliver" } | { phase: "settled" };

/** The reporter task's definition over `sources` (the facet's: a reload makes it anew, as the extension it comes with). */
export function reporter(sources: SubagentSources) {
	return defineTask<ReporterInput, ReporterState, null>({
		name: subagentsPlugin.id("reporter"),
		version: 2,
		initial: (input) => (input.first ? { phase: "setup" } : { phase: "deliver" }),
		// Version 1 carried how to deliver (`steer`) and a one-shot's archive (`once`), and went on after the settlement
		// to ask a one-shot once more, report, or hand the answer to a waiting script: now every message steers, one-shots
		// are a script's waited calls, and what a settled message came to is reported from the settlement alone.
		migrate: (input, checkpoint) => {
			const { to, name, text, author, first } = input as ReporterInput;
			const { phase } = checkpoint as { phase: string };
			return {
				input: { to, name, text, author, first },
				checkpoint: phase === "setup" || phase === "deliver" ? { phase } : { phase: "settled" },
			};
		},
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
					const main = (await runtime.conversation(conversationId(settings.main), context))!;
					return runtime.commit(async (tx) => {
						await main.admit(tx, report(to, name, outcome));
						return done;
					}, context);
				}
				return runtime.commit(() => ({ status: "running", checkpoint: { phase: "deliver" } }), context);
			},
			deliver: async (task, runtime, context) => {
				const { to, text, author } = task.input;
				const target = (await runtime.conversation(to, context))!;
				return runtime.commit(async (tx) => {
					await target.admit(tx, messageDraft(text, author, `subagent:${runtime.taskId}`, runtime.taskId));
					return {
						status: "sleeping",
						signals: [SubmissionSettled.key(SETTLED)],
						checkpoint: { phase: "settled" },
					};
				}, context);
			},
			settled: async (task, runtime, context) => {
				const { to, name } = task.input;
				const settled = await runtime.readSignal(SubmissionSettled, SETTLED, context);
				if (settled?.kind !== "value") throw new Error("subagents: a reporter woke without its settlement");
				const quiet = (await runtime.readSignal(Quiet, QUIET, context)) !== undefined;
				const { main } = await known(sources, context);
				const conversation = (await runtime.conversation(conversationId(main), context))!;
				// Decided and reported in the commit that ends the reporter: a replay reports nothing twice.
				return runtime.commit(async (tx) => {
					if (quiet) return done;
					const outcome = await news(tx, to, settled.value);
					if (outcome !== undefined) await conversation.admit(tx, report(to, name, outcome));
					return done;
				}, context);
			},
		},
		abort: (_task, runtime, context) =>
			runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
	});
}

/** A reporter's settlement key (version 1's first attempt's: its messages admitted then still deliver to it). */
const SETTLED = "settled-1";

/** A reporter's end. */
const done = { status: "terminal", outcome: { status: "completed", result: null } } as const;

/** The settings once known (a reporter runs only on a worker with a session). */
async function known(sources: SubagentSources, context: Context): Promise<KnownSettings> {
	// `until` resolves with a value its test passed.
	return (await until(sources.settings, (now) => now?.known === true, context)) as KnownSettings;
}

/**
 * What of `settled` (an input to conversation `to`) the main agent hasn't heard, read and recorded in `tx`: its run's
 * answer when newer than the delivered one; its failure, for itself; a person's Stop of it while it ran, once per stop
 * (the newest entry then is recorded); nothing for an answer already delivered, a Stop reported already, or an input
 * withdrawn before it ran.
 */
async function news(tx: Tx, to: ConversationId, settled: SettledSubmissionRecord): Promise<Outcome | undefined> {
	// A reporter submits inputs only (`outcomeOf` refuses anything else).
	if (settled.type !== "input") return outcomeOf(tx, to, settled);
	const delivered = await tx.doc(DeliveredDoc, to);
	if (settled.status === "done") {
		if (settled.answer <= delivered.delivered) return undefined;
		delivered.delivered = settled.answer;
		return outcomeOf(tx, to, settled);
	}
	if (settled.reason !== "aborted") return outcomeOf(tx, to, settled);
	// Withdrawn while queued: it never ran.
	if (settled.entry === undefined) return undefined;
	const newest = (await tx.scanEntries({ conversationId: to, order: "descending" }, 1)).items[0]?.id ?? 0;
	if (newest <= delivered.stopped) return undefined;
	delivered.stopped = newest;
	return outcomeOf(tx, to, settled);
}

/** Marks conversation `to`'s answer at entry `answer` delivered (a script took it), in `tx`: no report repeats it. */
export async function markDelivered(tx: Tx, to: ConversationId, answer: EntryId): Promise<void> {
	const delivered = await tx.doc(DeliveredDoc, to);
	if (answer > delivered.delivered) delivered.delivered = answer;
}

/**
 * A message to a subagent: `text` by `author`, a steer (messages between agents join the run under way at its next
 * step, never waiting for it to end), kept through a Stop of the subagent (`onAbort: "keep"`: another agent's message,
 * which a person's Stop must not drop), under `requestId` (a resubmission after a restart is admitted once), settling
 * into task `notify`'s `settled` signal when one is given.
 */
export function messageDraft(text: string, author: InputAuthor, requestId: string, notify?: TaskId) {
	return {
		...inputDraft(author, text, []),
		whenBusy: "steer" as const,
		onAbort: "keep" as const,
		requestId,
		...(notify === undefined ? {} : { notify: { taskId: notify, key: SETTLED } }),
	};
}

/**
 * The report of `outcome` of subagent `name` (conversation `to`) to the main conversation: an input by the subagent, a
 * steer (it reaches a busy main agent at its next step), kept through its Stop.
 */
function report(to: ConversationId, name: string, outcome: Outcome) {
	return {
		...inputDraft(reportAuthor(to, name, outcome), outcome.text, []),
		whenBusy: "steer" as const,
		onAbort: "keep" as const,
	};
}

/**
 * The reporters of conversation `conversation`'s run under way, read in `tx`: the task each of its inputs notifies (a
 * reporter is the only one that sets `notify` on a subagent's input); none while it is idle. The main agent's stop
 * quiets them.
 */
export async function runReporters(tx: Tx, conversation: ConversationId): Promise<TaskId[]> {
	const inputs: readonly SubmissionId[] = (await tx.doc(LiveDoc, conversation)).run?.inputs ?? [];
	const reporters: TaskId[] = [];
	for (const input of inputs) {
		const notify = (await tx.submission(input))?.notify;
		if (notify !== undefined) reporters.push(notify.taskId);
	}
	return reporters;
}
