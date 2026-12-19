// A Stop of a conversation as p4 makes it (target §9, "Subagents"): counted, then Durable's abort. Durable records no
// stop on the inputs a stop ends, so a person's Stop (`AgentConversation.abort`), an archive's (the subagents'
// follower) and server code's (`SessionControl.stop`, through `stopRunning`: only a run under way) count each in the
// conversation's `StopsDoc` first: whoever reports what a stop ended (a subagent's carriers) reports each stop once,
// however many inputs it ended. Durable's abort resumes the whole harness, so every Stop waits for the parts to be
// ready first: else another conversation's pending work would run before its tools are installed.
//
// The abort withdraws the people's typed queued messages and keeps everyone else's (the harness submits those with
// `onAbort: "keep"`: nobody could send them again; a widget's send is kept too). It answers what it withdrew once the
// run stopped, and each person's are then recorded in the conversation's `ReturnsDoc` until a composer of theirs takes
// them back into the draft (`AgentConversation.returned`, `take`), on any device. The abort empties the queue in its
// first commit, so from there the record must be written whatever the caller does: the stop runs in a context of its
// own, which neither the caller's cancellation nor a deadline reaches (an abort answers once the run is idle, which a
// slow hook can delay for long), until it is done or the harness closes.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	forbidden,
	type JsonValue,
	type PersonId,
	reportError,
} from "@earendil-works/p4/v1";
import {
	type ConversationKey,
	conversationId,
	drawnInput,
	inputAuthor,
	inputMentions,
	type SentMention,
	saidParts,
} from "@earendil-works/p4/v1/harness";
import {
	type ConversationId,
	defineDoc,
	InboxDoc,
	LiveDoc,
	type LiveState,
	type SubmissionId,
	type TaskId,
	type Tx,
} from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import type { Observation, Observer } from "@earendil-works/pi-durable";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";

/** Each p4 Stop is counted before its abort, with the run it stopped if one ran or failed. */
export const StopsDoc = defineDoc<{
	count: number;
	run?: { kind: "submission"; id: SubmissionId } | { kind: "task"; id: TaskId };
}>({
	kind: sessionsPlugin.id("stops"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ count: 0 }),
	// Each Stop replaces the previous marker.
	checkpointWhen: () => true,
});

/**
 * A person's queued message a Stop withdrew, kept until a composer of theirs takes it: its item, words and mentions
 * (each as the input stored it: its subject JSON its type's schema checked at send).
 */
export type ReturnRow = {
	item: number;
	person: PersonId;
	said: string;
	mentions: (Omit<SentMention, "subject"> & { subject: JsonValue })[];
};

/**
 * The people's queued messages Stops withdrew from a conversation, in the order queued, until each is taken (one take
 * each). A fork starts with none: a withdrawn message belongs to the conversation it was sent to.
 */
export const ReturnsDoc = defineDoc<{ items: ReturnRow[] }>({
	kind: sessionsPlugin.id("returns"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ items: [] }),
	checkpointWhen: (value) => value.items.length === 0,
});

/**
 * Observes conversation `id`'s `ReturnsDoc` with `observer` (Durable's `observeDoc`), made first when the conversation
 * has none yet: Durable observes only a document that is there, so one made by a later Stop would never be seen.
 */
export async function observeReturns(
	open: OpenHarness,
	id: ConversationId,
	observer: Observer<Readonly<{ items: ReturnRow[] }>>,
	context: Context,
): Promise<Observation<Readonly<{ items: ReturnRow[] }>>> {
	const observed = await open.durable.observeDoc(ReturnsDoc, id, observer, context);
	if (observed !== undefined) return observed;
	await open.durable.commit(async (tx) => {
		await tx.doc(ReturnsDoc, id);
	}, context);
	// Made just now, and nothing retires it.
	return (await open.durable.observeDoc(ReturnsDoc, id, observer, context))!;
}

/**
 * Stops conversation `conversation` of `open`'s session: counts the stop, aborts it (Durable's abort), and records the
 * people's queued messages it withdrew for their senders (`ReturnsDoc`). A drawn input (a widget's send) has no words to
 * take back and is kept through a Stop anyway (`inputDraft`). It waits for the harness's parts first (a cancellation
 * then does nothing); from there it runs to its end (or the harness's close) also when `context` is cancelled:
 * `context` bounds only the wait for it.
 */
export function stopConversation(open: OpenHarness, conversation: ConversationKey, context: Context): Promise<void> {
	const id = conversationId(conversation);
	return toItsEnd(
		open,
		async (own) => {
			await open.durable.commit(async (tx) => countStop(tx, id, await tx.doc(LiveDoc, id)), own);
			await abortAndReturn(open, id, own);
		},
		context,
	);
}

/** What else a `stopRunning` checks in the commit that counts it, besides a run under way. */
export type StopWhile = {
	/** A compaction task that must still be listed as blocking the run (a Cancel of it that waited past its end). */
	readonly blocking?: TaskId;
	/** The caller's own condition, read again there (an archive: the conversation still archived, not restored since). */
	readonly still?: () => boolean;
};

/**
 * `stopConversation` of a run under way only: decided in the commit that counts it, so a run that ended (or never
 * began) before it is neither counted nor aborted; nor is one once `when`'s conditions no longer hold there (they are
 * read after the wait for the parts, which may outlast what the caller saw). Answers whether it stopped one.
 */
export function stopRunning(
	open: OpenHarness,
	conversation: ConversationKey,
	context: Context,
	when: StopWhile = {},
): Promise<boolean> {
	const id = conversationId(conversation);
	return toItsEnd(
		open,
		async (own) => {
			const counted = await open.durable.commit(async (tx) => {
				const live = await tx.doc(LiveDoc, id);
				if (live.run === undefined || when.still?.() === false) return false;
				const { blocking } = when;
				if (blocking !== undefined && !live.compactions?.some((one) => one.taskId === blocking && one.blocking))
					return false;
				await countStop(tx, id, live);
				return true;
			}, own);
			if (counted) await abortAndReturn(open, id, own);
			return counted;
		},
		context,
	);
}

/**
 * Runs a stop's `work` once `open`'s parts are ready (refused once its harness is closing), under a context of its own,
 * which neither `context`'s cancellation nor a deadline reaches (see the file's head); `context` bounds the wait for
 * the parts and the wait for the work. A failure nobody waits for any more is reported here.
 */
async function toItsEnd<T>(open: OpenHarness, work: (own: Context) => Promise<T>, context: Context): Promise<T> {
	// Durable's abort resumes the whole harness (see the file's head). `ready` gives way at the session's end.
	await open.ready(context);
	// Cancelled while it waited (also as the wait gave way): no Stop starts.
	context.abortSignal?.throwIfAborted();
	if (open.closing) throw workEnded();
	const stopping = work(BACKGROUND_CONTEXT);
	stopping.catch((error: unknown) => {
		if (context.abortSignal?.aborted === true) reportError("sessions: a stop", error, BACKGROUND_CONTEXT);
	});
	return awaitWithContext(stopping, context);
}

/** The refusal of a call after the session's work ended (archived or removed). */
export function workEnded() {
	return forbidden("sessions: this session's work ended", { message: messages.message("workEnded") });
}

/** Counts a Stop of conversation `id` in its `StopsDoc`, with the run it stops (`live`'s, read in `tx`). */
async function countStop(tx: Tx, id: ConversationId, live: LiveState): Promise<void> {
	const stops = await tx.doc(StopsDoc, id);
	stops.count++;
	const run = live.run ?? live.runFailure;
	const submission = run?.inputs[0];
	// Generation tasks change during tool rounds. The run's first submission stays with it.
	if (submission !== undefined) stops.run = { kind: "submission", id: submission };
	else if (run !== undefined) stops.run = { kind: "task", id: run.taskId };
	else delete stops.run;
}

/** Aborts conversation `id` (Durable's abort) and keeps the people's queued messages it withdrew (`ReturnsDoc`). */
async function abortAndReturn(open: OpenHarness, id: ConversationId, context: Context): Promise<void> {
	const { withdrawn } = await (await open.durable.conversation(id, context))!.abort(context);
	const returned = withdrawn.flatMap((item): ReturnRow[] => {
		const author = inputAuthor(item.entry);
		if (author?.kind !== "person" || drawnInput(item.entry) !== undefined) return [];
		// Cast: an input the harness placed is a user message of pi-ai's parts, the sender block first (`inputDraft`).
		const parts = saidParts(item.content as readonly (TextContent | ImageContent)[], item.entry);
		const said = parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");
		// Cast: a stored mention's subject is JSON (its type's schema checked it at send); `SentMention` says `unknown`.
		const mentions = [...inputMentions(item.entry)] as ReturnRow["mentions"];
		return [{ item: item.id, person: author.person, said, mentions }];
	});
	if (returned.length === 0) return;
	await open.durable.commit(async (tx) => {
		(await tx.doc(ReturnsDoc, id)).items.push(...returned);
	}, context);
}

/**
 * Withdraws every input still queued in conversation `conversation`, the kept ones too (Durable's `Submission.abort`):
 * for a conversation put away (an archived subagent), whose queue nobody will place.
 */
export async function emptyQueue(open: OpenHarness, conversation: ConversationKey, context: Context): Promise<void> {
	const id = conversationId(conversation);
	for (const item of (await open.durable.snapshot(InboxDoc, id, context))?.items ?? []) {
		if (item.mode === "write") continue;
		await open.durable.abortSubmission(item.id, context, id);
	}
}
