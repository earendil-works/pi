// A Stop of a conversation as p4 makes it (target §9, "Subagents"): counted, then Durable's abort. Durable records no
// stop on the inputs a stop ends, so a person's Stop (`AgentConversation.abort`) and an archive's (the subagents'
// follower) count each in the conversation's `StopsDoc` first: whoever reports what a stop ended (a subagent's
// carriers) reports each stop once, however many inputs it ended.
//
// The abort withdraws the people's typed queued messages and keeps everyone else's (the harness submits those with
// `onAbort: "keep"`: nobody could send them again; a widget's send is kept too). It answers what it withdrew once the
// run stopped, and each person's are then recorded in the conversation's `ReturnsDoc` until a composer of theirs takes
// them back into the draft (`AgentConversation.returned`, `take`), on any device. The abort empties the queue in its
// first commit, so from there the record must be written whatever the caller does: the stop runs in a context of its
// own, which the caller's cancellation doesn't reach.

import {
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type JsonValue,
	type PersonId,
	reportError,
	withAbortSignal,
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
import { type ConversationId, defineDoc, InboxDoc } from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import type { Observation, Observer } from "@earendil-works/pi-durable";
import { sessionsPlugin } from "./plugin.ts";

/** How many times p4 stopped a conversation (each a commit before its abort). A fork starts with none. */
export const StopsDoc = defineDoc<{ count: number }>({
	kind: sessionsPlugin.id("stops"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ count: 0 }),
	// One number, rewritten whole.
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
 * take back and is kept through a Stop anyway (`inputDraft`). Once called, the stop runs to its end (at most `STOP_MS`)
 * also when `context` is cancelled: `context` bounds only the wait for it.
 */
export function stopConversation(open: OpenHarness, conversation: ConversationKey, context: Context): Promise<void> {
	const stopping = stopped(
		open,
		conversationId(conversation),
		withAbortSignal(AbortSignal.timeout(STOP_MS), BACKGROUND_CONTEXT),
	);
	// A failure nobody waits for any more (the caller cancelled) is reported here; the caller gets it otherwise.
	stopping.catch((error: unknown) => {
		if (context.abortSignal?.aborted === true) reportError("sessions: a stop", error, BACKGROUND_CONTEXT);
	});
	return awaitWithContext(stopping, context);
}

/**
 * How long a stop may take, from its count to its record: Durable's abort answers once the run's tasks ended, which an
 * aborted model call or tool does at once; past a minute the withdrawn messages are not recorded (the queue stays
 * emptied) and the stop is reported failed.
 */
const STOP_MS = 60_000;

/** `stopConversation`'s work on conversation `id`, under the stop's own `context`. */
async function stopped(open: OpenHarness, id: ConversationId, context: Context): Promise<void> {
	await open.durable.commit(async (tx) => {
		(await tx.doc(StopsDoc, id)).count++;
	}, context);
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
