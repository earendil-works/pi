// A session's conversations on page stand-ins (gap R of ERNDL-1768): `AgentConversation` served on the session's
// stand-in worker host (`StandIn.session`), its view Durable's own, followed as the sessions plugin's worker follows it
// (`plugins/sessions/agent-conversation.ts`, `Followed`: Durable's `observeConversation`, attached at a conversation's
// first hold, `null` for a key that is no conversation of the session) from a Durable harness in memory that the test
// writes into as the browser tests' writers do (`test/plugins/transcript-answer/writes.ts`: an answer, a step, a call,
// an input, a run, a script's `open`; `test/plugins/transcript-probe/writes.ts`: a fixture of entries, a streaming
// answer, a run going on, messages by their senders, a follow-up queued, a compaction, a stop, a failure, the probe's
// entry kind, calls, slots and scripts), so the transcript, the steps view and the composer draw real conversations. The
// view is Durable's as it is, not the sessions plugin's (`image-references.ts`): image references are not mapped here,
// and a case about images stays in the browser. The reader's ticks are the case's; every call (`entries`, `image`,
// `submit`, `withdraw`, `abort`, `compact`, `cancelCompaction`, and the composer's mentions' `check`, `Mentions`) is
// recorded and answered by the case's `answers` (so pages before Durable's window are the case's). The messages a Stop
// withdrew (`returned`, `take`) are kept as the sessions plugin keeps them, in a conversation document of their own in
// the same harness, followed per person; a case writes them (`returns`) and the composer's takes remove them, each
// recorded and let through by the case's answer. What the agents show the people viewing the session (`ShownThings`)
// is served there too, its events emitted by the case (`show`). Built-in plugins' tests only.

import { createModels } from "@earendil-works/pi-ai/models";
import { createRegistry, Harness, MemoryStorage, type Observer } from "@earendil-works/pi-durable";
import {
	allow,
	type Context,
	constant,
	type EventSource,
	type JsonValue,
	type PersonId,
	type SessionId,
	type ThingId,
	type TickName,
} from "@earendil-works/pi-roam/v1";
import { conversationId, type ShownPart, type ShownThing, ShownThings } from "@earendil-works/pi-roam/v1/harness";
import { Mentions } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, type Returned } from "@earendil-works/pi-roam/v1/sessions";
import type { StandIn } from "@earendil-works/pi-roam/v1/testing/page";
import { type ConversationId, defineDoc, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { type AnswerWrites, answerWrites } from "./plugins/transcript-answer/writes.ts";
import { type ProbeWrites, probeClock, probeWrites } from "./plugins/transcript-probe/writes.ts";

/** `ShownThings`' tick for a reader with Read, and none for one without. */
const READ: "read"[] = ["read"];
const NO_READ: "read"[] = [];

/** `Mentions`' tick for a reader with Send, and none for one without. */
const SEND: "send"[] = ["send"];
const NO_SEND: "send"[] = [];

/** A session's conversations on page stand-ins (see the file's head). */
export type ConversationStandIn = {
	/** What the page's `serve` takes: `AgentConversation` on the session's worker host. */
	readonly standIn: StandIn;
	/** The writes into the session's conversations, as the browser tests' answer writer makes them. */
	readonly writes: AnswerWrites;
	/**
	 * The writes into the main conversation as the browser tests' probe makes them (all but its model's `letAnswer`: no
	 * model answers here). A follow-up `queue`s while a run goes on (`busy`): on an idle conversation Durable starts a
	 * run, which fails at once here, with no model.
	 */
	readonly probe: ProbeWrites;
	/**
	 * Durable's harness the conversations live in, for a test of the stand-in itself (a commit held open, Durable's own
	 * observation to compare with); a page's case writes through `writes` or `probe`.
	 */
	readonly harness: Harness;
	/**
	 * Records `rows` as withdrawn by a Stop of the main conversation, each for its person, after what is kept, in one
	 * commit (as the sessions plugin's Stop does once the run stopped).
	 */
	returns(rows: readonly ReturnRow[], context: Context): Promise<void>;
	/** Shows `thing` to every page showing the session now, as the agents' `open` does (`ShownThings`' event). */
	show(thing: ThingId): void;
	/** How many `ShownThings` objects are live now (a page showing the session holds one): what `show` reaches. */
	showing(): number;
	/** Closes the harness (its observations end with it): a case's teardown, after its page closed. */
	close(context: Context): Promise<void>;
};

/** A message a Stop withdrew, kept for its person (each mention's subject JSON, as the input stored it). */
type ReturnRow = Omit<Returned, "mentions"> & {
	person: PersonId;
	mentions: (Omit<Returned["mentions"][number], "subject"> & { subject: JsonValue })[];
};

/** The messages Stops withdrew from a conversation, as the sessions plugin's `ReturnsDoc` keeps them. */
const ReturnsDoc = defineDoc<{ items: ReturnRow[] }>({
	kind: "stand-in.returns",
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ items: [] }),
	checkpointWhen: (value) => value.items.length === 0,
});

/** The ticks a reader may have on a conversation. */
export type ConversationTick = TickName<typeof AgentConversation>;

/**
 * Session `session`'s conversations in a Durable harness in memory (its root conversation made: the main one,
 * `ROOT_CONVERSATION`), served to a reader with `ticks` (by default Read, Send and Stop).
 */
export async function conversationStandIn(
	session: SessionId,
	context: Context,
	ticks: readonly ConversationTick[] = ["read", "send", "stop"],
): Promise<ConversationStandIn> {
	const harness = await Harness.open(
		new MemoryStorage(),
		{ models: createModels(), registry: createRegistry() },
		context,
	);
	await harness.root(context);
	// The event sources of the `ShownThings` objects live now: `show` emits on each.
	const shows = new Set<EventSource<ShownThing>>();
	const show = (thing: ThingId) => {
		for (const shown of shows) shown.emit({ thing });
	};
	const standIn: StandIn = {
		session,
		serve: (host, calls) => {
			// The composer's check of its mentions on the session's worker, answered by the case.
			host.serve(
				Mentions,
				(params) => ({
					check: (args, ctx) => calls.answer({ contract: Mentions.name, params, method: "check", args }, ctx),
				}),
				{ admit: () => constant(allow({ granted: ticks.includes("send") ? SEND : NO_SEND })) },
			);
			host.serve(
				ShownThings,
				(_params, _principal, _admitted, self) => {
					const shown = self.events<ShownThing>();
					self.open(
						async () => {
							shows.add(shown);
							return null;
						},
						() => {
							shows.delete(shown);
						},
					);
					// No side entry is shown on stand-ins: a source that never emits.
					const shownPart = self.events<ShownPart>();
					return { shown: () => shown, shownPart: () => shownPart };
				},
				{ admit: () => constant(allow({ granted: ticks.includes("read") ? READ : NO_READ })) },
			);
			host.serve(
				AgentConversation,
				(params, principal, _admitted, self) => {
					const id = conversationId(params.conversation);
					// One follow per conversation, however many hold it (Chord's one object per params), attached at its first
					// hold as the worker's is.
					const view = self.follow(async (observer, ctx) => {
						if ((await harness.conversation(id, ctx)) === undefined) return { value: null, detach: () => {} };
						return harness.observeConversation(id, observer, ctx);
					});
					const answer = (method: string) => (args: unknown, ctx: Context) =>
						calls.answer({ contract: AgentConversation.name, params, method, args }, ctx);
					const person = principal?.kind === "person" ? principal.person : undefined;
					return {
						view: () => view,
						returned: () =>
							self.derive(
								// `null` for a key of no conversation, as the worker's.
								[
									self.follow(async (observer, ctx) => {
										if ((await harness.conversation(id, ctx)) === undefined)
											return { value: null, detach: () => {} };
										return observeReturns(harness, id, observer, ctx);
									}),
								],
								([value]) =>
									(value?.items ?? [])
										.filter((row) => row.person === person)
										.map(({ item, said, mentions }) => ({ item, said, mentions })),
							),
						entries: answer("entries"),
						image: answer("image"),
						submit: answer("submit"),
						withdraw: answer("withdraw"),
						// Recorded and let through by the case's answer (which may hold it), then answered as the worker's
						// commit answers: one take wins.
						take: async (args, ctx) => {
							await calls.answer({ contract: AgentConversation.name, params, method: "take", args }, ctx);
							return harness.commit(async (tx) => {
								const kept = (await tx.doc(ReturnsDoc, id)).items;
								const at = kept.findIndex((row) => row.item === args.item && row.person === person);
								if (at >= 0) kept.splice(at, 1);
								return at >= 0;
							}, ctx);
						},
						compact: answer("compact"),
						cancelCompaction: answer("cancelCompaction"),
						abort: (ctx: Context) =>
							calls.answer({ contract: AgentConversation.name, params, method: "abort", args: undefined }, ctx),
					};
				},
				{ admit: () => constant(allow({ granted: [...ticks] })) },
			);
		},
	};
	return {
		standIn,
		writes: answerWrites(
			async () => harness,
			// The probe's things are a test's text: ids of things it made.
			async (things) => {
				for (const thing of things) show(thing as ThingId);
			},
		),
		probe: probeWrites(async () => harness, probeClock()),
		harness,
		returns: async (rows, ctx) => {
			await harness.commit(async (tx) => {
				(await tx.doc(ReturnsDoc, ROOT_CONVERSATION_ID)).items.push(...rows);
			}, ctx);
		},
		show,
		showing: () => shows.size,
		close: (ctx) => harness.close(ctx),
	};
}

/** Observes conversation `id`'s returns with `observer`, the document made first where it is absent (as the worker). */
async function observeReturns(
	harness: Harness,
	id: ConversationId,
	observer: Observer<Readonly<{ items: ReturnRow[] }>>,
	context: Context,
) {
	const observed = await harness.observeDoc(ReturnsDoc, id, observer, context);
	if (observed !== undefined) return observed;
	await harness.commit(async (tx) => {
		await tx.doc(ReturnsDoc, id);
	}, context);
	// Made just now, and nothing retires it.
	return (await harness.observeDoc(ReturnsDoc, id, observer, context))!;
}
