// Carriers stored by earlier versions of the subagents plugin (`tasks.ts`), finished on a path of their own so the
// current one stays plain. Version 2 is today's but for its first request id (`subagent:<carrier>`, kept). Version 1
// made the request ids today's carriers make (`subagent:<carrier>:<attempt>`), and past its delivery went on as this
// file does: a one-shot with a reply schema asked once more; a settled message reported to a target it recorded, under
// a request id per run (an answered run's inputs reported it once; a member of a run another input started was
// silent); an answer a script waited for handed to it (reported only if the script's call didn't complete); a main
// agent's stop quiet; a one-shot archived after. Migrated by what the checkpoint holds: a pending one-shot, a
// settlement to read, an ask, a report or a hand-over finishes here, a plain delivery on today's path.

import {
	type Context,
	type ConversationKey,
	conversationId,
	conversationKey,
	num,
	obj,
	until,
} from "@earendil-works/p4/v1";
import {
	defineSignal,
	type SettledSubmissionRecord,
	type SubmissionId,
	SubmissionSettled,
	type TaskId,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import { type Outcome, outcomeOf } from "./outcome.ts";
import { subagentsPlugin } from "./plugin.ts";
import {
	type CarrierInput,
	type CarrierRuntime,
	type CarrierState,
	done,
	known,
	messageDraft,
	type PhaseContext,
	QUIET,
	Quiet,
	report,
	requestOf,
	type SubagentSources,
	settlement,
} from "./tasks.ts";

/** A version 1 one-shot's: archived once answered; `reply`: asked once more for its `reply` call. */
type Once = { readonly reply: boolean };

/** Where version 1 reported: the main conversation then, and its report's request id's run key. */
type Target = { readonly main: ConversationKey; readonly run: string };

/** Version 1's "a script waits for this answer": the waiting call's task. */
const Awaited = defineSignal({ name: subagentsPlugin.id("awaited"), version: 1, schema: obj({ waiter: num() }) });

/** The phases of a version 1 carrier on its own path (`once`: a one-shot's; `joined`: the run's first input then). */
export type LegacyState =
	| { phase: "v1deliver"; once: Once }
	| { phase: "v1settled"; attempt: 1 | 2; once?: Once; joined?: SubmissionId }
	| { phase: "v1ask"; once: Once }
	| { phase: "v1report"; outcome: Outcome; target: Target; once?: Once }
	| { phase: "v1handed"; outcome: Outcome; target: Target; waiter: number; once?: Once };

/** A version 1 or 2 carrier's input and checkpoint as this version takes them (Durable's `migrate`). */
export function migrateCarrier(
	input: unknown,
	checkpoint: unknown,
	fromVersion: number,
): { input: CarrierInput; checkpoint: CarrierState } {
	const { to, name, text, author, first, once } = input as CarrierInput & { readonly once?: Once };
	const kept: CarrierInput = { to, name, text, author, first };
	const state = checkpoint as { readonly phase: string } & Record<string, unknown>;
	if (fromVersion === 2)
		return {
			input: { ...kept, plainRequest: true },
			checkpoint: state.phase === "settled" ? { phase: "settled", attempt: 1 } : (state as CarrierState),
		};
	const withOnce = once === undefined ? {} : { once };
	const at = (checkpoint: CarrierState) => ({ input: kept, checkpoint });
	switch (state.phase) {
		case "setup":
		case "deliver":
			return at(once === undefined ? { phase: state.phase } : { phase: "v1deliver", once });
		case "settled":
			return at({
				phase: "v1settled",
				attempt: state.attempt as 1 | 2,
				...withOnce,
				...(state.joined === undefined ? {} : { joined: state.joined as SubmissionId }),
			});
		case "ask":
			return at({ phase: "v1ask", once: once ?? { reply: true } });
		case "report":
			return at({
				phase: "v1report",
				outcome: state.outcome as Outcome,
				target: state.target as Target,
				...withOnce,
			});
		default:
			return at({
				phase: "v1handed",
				outcome: state.outcome as Outcome,
				target: state.target as Target,
				waiter: state.waiter as number,
				...withOnce,
			});
	}
}

/** A version 1 one-shot's message delivered once A's registration is in the settings (its spawn's setup). */
export async function v1Deliver(
	sources: SubagentSources,
	runtime: CarrierRuntime,
	input: CarrierInput,
	{ once }: { readonly once: Once },
	context: PhaseContext,
): Promise<void> {
	const { to, name, text, author } = input;
	await until(
		sources.settings,
		(now) => now?.known === true && now.conversations.get(conversationKey(to))?.name === name,
		context,
	);
	await sources.harness.value!.ready(context);
	const target = (await runtime.conversation(to, context))!;
	return runtime.commit(async (tx) => {
		await target.admit(tx, messageDraft(text, author, requestOf(runtime.taskId, input, 1), runtime.taskId, 1));
		return sleepOn(1, once);
	}, context);
}

/**
 * What a version 1 message came to, read from its settlement: a one-shot with a schema asked once more; a member of a
 * run another input started that answered it too, silent; else reported to the main conversation now.
 */
export async function v1Settled(
	sources: SubagentSources,
	runtime: CarrierRuntime,
	input: CarrierInput,
	{ attempt, once, joined }: { readonly attempt: 1 | 2; readonly once?: Once; readonly joined?: SubmissionId },
	context: PhaseContext,
): Promise<void> {
	const settled = await settlement(runtime, attempt, context);
	const { main } = await known(sources, context);
	return runtime.commit(async (tx) => {
		const outcome = await outcomeOf(tx, input.to, settled);
		if (once?.reply === true && attempt === 1 && outcome.state === "answered" && outcome.reply === undefined)
			return { status: "running", checkpoint: { phase: "v1ask", once } };
		if (joined !== undefined && (await sameRun(tx, settled, joined))) return done(null);
		const target = { main, run: runKey(settled) };
		return { status: "running", checkpoint: { phase: "v1report", outcome, target, ...(once ? { once } : {}) } };
	}, context);
}

/** A version 1 one-shot asked once more for its reply. */
export async function v1Ask(
	runtime: CarrierRuntime,
	input: CarrierInput,
	{ once }: { readonly once: Once },
	context: PhaseContext,
): Promise<void> {
	const ask = "Call the reply tool with your result; your answer must be its arguments.";
	const target = (await runtime.conversation(input.to, context))!;
	return runtime.commit(async (tx) => {
		await target.admit(tx, messageDraft(ask, input.author, requestOf(runtime.taskId, input, 2), runtime.taskId, 2));
		return sleepOn(2, once);
	}, context);
}

/**
 * A version 1 report to the target it recorded, under its run's request id: none after the main agent's stop; a script
 * waiting for it (not a one-shot with a schema, whose script never waited so) is handed it instead; a one-shot is
 * archived after.
 */
export async function v1Report(
	runtime: CarrierRuntime,
	input: CarrierInput,
	checkpoint: { readonly outcome: Outcome; readonly target: Target; readonly once?: Once },
	context: PhaseContext,
): Promise<void> {
	const { outcome, target, once } = checkpoint;
	if ((await runtime.readSignal(Quiet, QUIET, context)) !== undefined)
		return runtime.commit(() => ended(outcome, once), context);
	const awaited = await runtime.readSignal(Awaited, "awaited", context);
	if (awaited?.kind === "value" && once?.reply !== true) {
		const { waiter } = awaited.value;
		return runtime.commit(
			() => ({
				status: "waiting",
				on: [waiter as TaskId],
				policy: "allSettled",
				checkpoint: { phase: "v1handed", outcome, target, waiter, ...(once ? { once } : {}) },
			}),
			context,
		);
	}
	return reportTo(runtime, input, checkpoint, context);
}

/** A version 1 answer handed to a waiting script: reported if the script's call didn't complete. */
export async function v1Handed(
	runtime: CarrierRuntime,
	input: CarrierInput,
	checkpoint: { readonly outcome: Outcome; readonly target: Target; readonly waiter: number; readonly once?: Once },
	context: PhaseContext,
): Promise<void> {
	const [waited] = await runtime.outcomes([checkpoint.waiter as TaskId], context);
	if (waited?.status !== "completed") return reportTo(runtime, input, checkpoint, context);
	return runtime.commit(() => ended(checkpoint.outcome, checkpoint.once), context);
}

/** Reports `outcome` to `target` as version 1 did, in the commit that moves on. */
async function reportTo(
	runtime: CarrierRuntime,
	input: CarrierInput,
	{ outcome, target, once }: { readonly outcome: Outcome; readonly target: Target; readonly once?: Once },
	context: Context,
): Promise<void> {
	const conversation = (await runtime.conversation(conversationId(target.main), context))!;
	return runtime.commit(async (tx) => {
		await conversation.admit(tx, {
			...report(input.to, input.name, outcome),
			requestId: `report:${input.to}:${target.run}`,
		});
		return ended(outcome, once);
	}, context);
}

/** A version 1 carrier's end: a one-shot archived first (today's `archive` phase). */
function ended(outcome: Outcome, once: Once | undefined) {
	return once === undefined ? done(null) : ({ status: "running", checkpoint: { phase: "archive", outcome } } as const);
}

/**
 * Whether `mine` was answered by the run whose first input is `joined` (read in `tx`): both settled with the same
 * answer. A failed input never counts as a member: it reports its failure for itself.
 */
async function sameRun(tx: Tx, mine: SettledSubmissionRecord, joined: SubmissionId): Promise<boolean> {
	if (mine.status !== "done") return false;
	const first = await tx.submission(joined);
	return first?.status === "done" && first.answer === mine.answer;
}

/** Version 1's report key: an answered run's answer (its inputs report it once), else the input's own submission. */
function runKey(settled: SettledSubmissionRecord): string {
	return settled.status === "done" ? `a${settled.answer}` : `s${settled.id}`;
}

/** A version 1 carrier asleep until its `attempt`'s settlement. */
function sleepOn(attempt: 1 | 2, once: Once) {
	return {
		status: "sleeping" as const,
		signals: [SubmissionSettled.key(`settled-${attempt}`)],
		checkpoint: { phase: "v1settled" as const, attempt, once },
	};
}
