// `AgentConversation` served on a session's worker (target §9, "Reaching the worker"): one conversation as the people
// let in on the session's agent thing see it, admitted from their answer on it (`admitBySessionAccess`). Behind it, one
// local object per conversation (`Followed`) follows Durable's view once, however many people read it, across the
// harnesses the worker opens (Chord's `self.follow(over, attach)`: a reload of the harness plugin replaces the harness
// and the view continues), and maps it once to images as references (`image-references.ts`). Every holder reads (each
// of the agent thing's ticks gives Read), so every holder shares that one follow. A send is a person's, recorded as the
// input's author from the call's caller (target §6, "Who sent an input"). The transcript plugin draws it on the page.
import {
	type Context,
	type ConversationKey,
	conversationId,
	type FacetHost,
	forbidden,
	type InputAuthor,
	invalid,
	local,
	type P4Principal,
	str,
	unknown,
	until,
} from "@earendil-works/p4/v1";
import {
	admitBySessionAccess,
	type Conversation,
	type ConversationView,
	type EntryId,
	type OpenHarness,
	SessionHarness,
} from "@earendil-works/p4/v1/worker";
import { AgentConversation, type EntriesQuery, type ImageRef } from "./contract.ts";
import { entryContent, imageBytes, shownEntry, viewMapper } from "./image-references.ts";

/**
 * One conversation's view, followed once for every reader of it: `raw` as Durable gives it (`null` for a key that is
 * no conversation of the session), `view` with images as references.
 */
const Followed = local("sessions.followed-conversation", {
	version: 1,
	params: { conversation: str() },
	members: { raw: unknown(), view: unknown() },
});

/** Serves `AgentConversation` on `host`, and the one follow per conversation behind it. */
export function serveAgentConversation(host: FacetHost<P4Principal>): void {
	// No linger: a follower left after its last reader would keep the worker from its idle stop.
	host.serve(Followed, ({ conversation }, self) => {
		const harness = self.registry(SessionHarness);
		// A failed first attachment wakes again with the next harness given (Chord's follow over a registry value).
		self.retryOn(harness);
		const id = conversationId(conversation as ConversationKey);
		const raw = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
			if ((await open.durable.conversation(id, ctx)) === undefined) return { value: null, detach: () => {} };
			return open.durable.observeConversation(id, observer, ctx);
		});
		const mapped = viewMapper();
		const view = self.derive([raw], ([value]) => (value === null ? null : mapped(value as ConversationView)));
		return { raw, view };
	});
	host.serve(
		AgentConversation,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const id = conversationId(conversation);
			// The harness may still be opening when a call comes (a worker just started): the call waits for it as long as
			// its caller's context lets it, and for the conversation, which a key of no conversation of the session
			// refuses.
			const open = async (ctx: Context): Promise<{ harness: OpenHarness; conversation: Conversation }> => {
				const value = await until(harness, (found) => found !== undefined, ctx);
				const found = await value!.durable.conversation(id, ctx);
				if (found === undefined) throw invalid("args", `sessions: no conversation ${conversation} here`);
				return { harness: value!, conversation: found };
			};
			// Every holder reads: each of the agent thing's ticks gives Read (target §3: an editing tick gives the reading
			// one), and a caller with none is refused. A tick added to the agent thing must give Read too (as Stop does;
			// so must ERNDL-1266's archive tick, at Stop's level), or its holders would follow a view they may not read.
			const followed = self.get(Followed, { conversation });
			return {
				view: () => followed.view,
				entries: async (query: EntriesQuery, ctx: Context) => entriesOf((await open(ctx)).conversation, query, ctx),
				image: async (ref: ImageRef, ctx: Context) => {
					const { conversation: found } = await open(ctx);
					if (ref.kind === "entry") {
						const page = await found.entries(
							{ minEntryId: ref.entry as EntryId, maxEntryId: ref.entry as EntryId },
							1,
							undefined,
							ctx,
						);
						const entry = page.items[0];
						if (entry === undefined) throw invalid("args", "sessions: no image there");
						return imageBytes(entryContent(entry, ref), ref.part);
					}
					const raw = await until(followed.raw, () => true, ctx);
					return imageBytes(queuedContent(raw, ref.item), ref.part);
				},
				// A request id is its sender's own: two people who pick the same id both send, one person's retry once.
				submit: async ({ text, requestId }, ctx) => {
					const author = authorOf(ctx.principal);
					await (await open(ctx)).harness.submit(
						conversation,
						{ text, requestId: `sessions:${author.id}:${requestId}`, author },
						ctx,
					);
					return null;
				},
				abort: async (ctx) => {
					await (await open(ctx)).conversation.abort(ctx);
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(AgentConversation) },
	);
}

/**
 * Who sends a call made by `principal`: the call's own caller (Chord runs a call as its hold's principal), never the
 * principal the object was made for, which another sign-in of the same person shares (by person id) and whose name may
 * be older; never what the page says. The session's own worker and the server are admitted (every tick,
 * `admitBySessionAccess`) but send nothing here: Send is the people's tick, and their code submits through
 * `SessionHarness` with an author of its own.
 */
function authorOf(principal: P4Principal | undefined): Extract<InputAuthor, { kind: "person" }> {
	// `undefined`: no principal, which Chord never runs a remote call with; refused all the same, as no person.
	if (principal?.kind !== "person") throw forbidden(`sessions: a ${principal?.kind} sends through SessionHarness`);
	return { kind: "person", person: principal.person, name: principal.name };
}

/** A page of `conversation`'s entries, newest last: the ones right before `maxEntryId` unless `ascending`. */
async function entriesOf(conversation: Conversation, query: EntriesQuery, context: Context) {
	const order = query.order ?? "descending";
	const page = await conversation.entries(
		{
			...(query.minEntryId === undefined ? {} : { minEntryId: query.minEntryId as EntryId }),
			...(query.maxEntryId === undefined ? {} : { maxEntryId: query.maxEntryId as EntryId }),
			order,
		},
		query.limit,
		undefined,
		context,
	);
	const items = page.items.map(shownEntry);
	return { items: order === "descending" ? items.reverse() : items, more: page.next !== undefined };
}

/** The content of queued input `item` in Durable's view `view` (its `pi.inbox` document). */
function queuedContent(view: unknown, item: number) {
	const inbox = (view as ConversationView | null)?.docs["pi.inbox"] as
		| { readonly items: readonly { readonly id: number; readonly content?: string | readonly { type: string }[] }[] }
		| undefined;
	return inbox?.items.find((queued) => queued.id === item)?.content;
}
