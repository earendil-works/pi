// `AgentConversation` served on a session's worker (target §9): one conversation, admitted by its agent thing.
// One local object per conversation follows Durable's view once, however many people read it (every holder reads),
// across the harnesses the worker opens (a reload of the harness plugin replaces the harness and the view continues),
// and maps it once to images as references. A send's author is the call's caller. A queued send is taken back only by
// its sender, never by a Stop holder: a Stop withdraws every person's typed message at once, each kept for its sender
// (`returned`, `take`), this one message alone is its sender's; `take` takes all of the caller's rows at once. A compaction asked by hand is `hand-compaction.ts`'s,
// a running one's cancel `compaction-cancel.ts`'s. A send to the people (chat mode) and the chat the agent hears with
// the next input are `chat.ts`'s.

import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { InboxItem, InboxState } from "@earendil-works/pi-durable";
import {
	type Context,
	epochNow,
	type FacetHost,
	forbidden,
	invalid,
	type JsonValue,
	type PiRoamPrincipal,
	unknown,
	until,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import {
	ConversationKey,
	conversationId,
	type InputAuthor,
	inputAuthor,
	type PlacedMention,
} from "@earendil-works/pi-roam/v1/harness";
import { MENTIONS_MAX, type MentionPart } from "@earendil-works/pi-roam/v1/mentions";
import {
	AssistantEntry,
	admitBySessionAccess,
	type Conversation,
	type ConversationView,
	InboxDoc,
	LiveDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Expansion } from "@earendil-works/pi-roam/v1/worker/mentions";
import { chatDigest, chatMentions, markHeard, mentionsOwnAgent, writeChat } from "./chat.ts";
import { cancelCompaction } from "./compaction-cancel.ts";
import { AgentConversation, type EntriesQuery, type ImageRef, SAID_MAX, type SendPart } from "./contract.ts";
import { compactByHand } from "./hand-compaction.ts";
import { entryContent, imageBytes, shownEntry, viewMapper } from "./image-references.ts";
import { messages } from "./messages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { observeReturns, type ReturnRow, ReturnsDoc, stopConversation } from "./stop.ts";

/** One of a person's rows of `ReturnsDoc` as `AgentConversation.returned` gives it: without the person. */
type Returned = Omit<ReturnRow, "person">;

/**
 * One conversation's view, followed once for every reader of it: `raw` as Durable gives it (`null` for a key that is
 * no conversation of the session), `view` with images as references, and `returns`, its `ReturnsDoc` while followed
 * (`null` for a key that is no conversation).
 */
export const Followed = sessionsPlugin.local("followed-conversation", {
	version: 1,
	params: { conversation: ConversationKey },
	members: { raw: unknown(), view: unknown(), returns: whileFollowed(unknown()) },
});

/** Serves `AgentConversation` on `host`, and the one follow per conversation behind it. */
export function serveAgentConversation(host: FacetHost<PiRoamPrincipal>): void {
	// No linger: a follower left after its last reader would keep the worker from its idle stop.
	host.serve(Followed, ({ conversation }, self) => {
		const harness = self.registry(SessionHarness);
		// A failed first attachment wakes again with the next harness given (Chord's follow over a registry value).
		self.retryOn(harness);
		const id = conversationId(conversation);
		const raw = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
			if ((await open.durable.conversation(id, ctx)) === undefined) return { value: null, detach: () => {} };
			return open.durable.observeConversation(id, observer, ctx);
		});
		const mapped = viewMapper();
		// Cast: `raw` is Durable's view, `unknown` on this local contract.
		const view = self.derive([raw], ([value]) => (value === null ? null : mapped(value as ConversationView)));
		const returns = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
			if ((await open.durable.conversation(id, ctx)) === undefined) return { value: null, detach: () => {} };
			return observeReturns(open, id, observer, ctx);
		});
		return { raw, view, returns };
	});
	host.serve(
		AgentConversation,
		({ session, conversation }, principal, _admitted, self) => {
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
			// one), and a caller with none is refused. A tick added to the agent thing must give Read too (as Stop and
			// Archive do), or its holders would follow a view they may not read.
			const followed = self.get(Followed, { conversation });
			// One object per person (the host's principal key): the person's own rows of the conversation's returns.
			const person = principal?.kind === "person" ? principal.person : undefined;
			return {
				view: () => followed.view,
				returned: () => {
					let shown: Returned[] = [];
					return self.derive([followed.returns], ([value]) => {
						// Cast: `returns` is the `ReturnsDoc`'s value, `unknown` on the local contract.
						const rows = (value as { readonly items: readonly ReturnRow[] } | null)?.items ?? [];
						const mine = person === undefined ? [] : rows.filter((row) => row.person === person);
						// Another person's rows changing changes not this one's: the same value, nothing sent.
						if (mine.length === shown.length && mine.every((row, at) => row.item === shown[at]!.item))
							return shown;
						shown = mine.map(({ item, said, mentions }) => ({ item, said, mentions }));
						return shown;
					});
				},
				entries: async (query: EntriesQuery, ctx: Context) => entriesOf((await open(ctx)).conversation, query, ctx),
				image: async (ref: ImageRef, ctx: Context) => {
					const { conversation: found } = await open(ctx);
					if (ref.kind === "entry") {
						const page = await found.entries({ minEntryId: ref.entry, maxEntryId: ref.entry }, 1, undefined, ctx);
						const entry = page.items[0];
						if (entry === undefined) throw invalid("args", "sessions: no image there");
						return imageBytes(entryContent(entry, ref), ref.part);
					}
					const raw = await until(followed.raw, () => true, ctx);
					const queued = queuedItem(raw, ref.item);
					return imageBytes(queued?.mode === "write" ? undefined : queued?.content, ref.part);
				},
				// A request id is its sender's own: two people who pick the same id both send, one person's retry once.
				submit: async ({ parts, whenBusy, to, requestId }, ctx) => {
					const author = authorOf(ctx.principal);
					const { text, mentions } = said(parts);
					const { harness, conversation: opened } = await open(ctx);
					const request = `sessions:${author.person}:${requestId}`;
					// Chat mode: words for the people here, unless they ask the session's own agent (`@Pi`).
					if (to === "people" && !mentionsOwnAgent(mentions, session)) {
						const data = {
							author,
							said: text,
							mentions: chatMentions(mentions),
							sentAt: epochNow(),
						};
						await writeChat(harness, opened, data, request, ctx);
						return null;
					}
					// A text starting with `/` may be rewritten at send (a prompt template), so it is expanded too.
					const expansion =
						mentions.length === 0 && !text.startsWith("/") ? undefined : await ctx.get(Expansion, {});
					const chat = await chatDigest(harness, opened, ctx);
					await harness.submit(
						conversation,
						{
							text,
							requestId: request,
							author,
							whenBusy,
							...(chat === undefined ? {} : { chat: chat.digest }),
							// Expanded inside the submit, once ready: one readiness and one deadline for the send.
							...(expansion === undefined
								? {}
								: {
										mentions: (deadline, context) =>
											expansion.expand({ conversation, text, mentions, deadline }, context),
									}),
						},
						ctx,
					);
					if (chat !== undefined) await markHeard(opened, chat.upTo, ctx);
					return null;
				},
				// Only its sender: the queued input's author is the caller (by person, so any of their sign-ins). Read from
				// the followed view, which the page offered it from: an input placed or withdrawn since is not in it
				// (`gone`), and one placed between that read and the abort is Durable's `already_placed`.
				withdraw: async ({ item }, ctx) => {
					const caller = authorOf(ctx.principal);
					const raw = await until(followed.raw, () => true, ctx);
					const queued = queuedItem(raw, item);
					if (queued === undefined) return "gone";
					const author = queued.mode === "write" ? undefined : inputAuthor(queued.entry);
					if (author?.kind !== "person" || author.person !== caller.person)
						throw forbidden("sessions: only its sender takes back a queued message");
					const { harness: found } = await open(ctx);
					const result = await found.durable.abortSubmission(queued.id, ctx, id);
					return result === "aborted" ? "withdrawn" : "gone";
				},
				// A queued steer taken now: its own item, by its sender. Interrupts the active run's step (any partial
				// answer committed as an answer, not a Stop) and places all queued items in the next run at once, leaving
				// no ReturnsDoc rows for composers to restore.
				sendNow: async ({ item }, ctx) => {
					const caller = authorOf(ctx.principal);
					const { harness: found, conversation: opened } = await open(ctx);
					const inbox = await found.durable.snapshot(InboxDoc, id, ctx);
					const target = inbox?.items.find((each) => each.id === item);
					if (target === undefined || target.mode !== "steer") return null;
					const author = inputAuthor(target.entry);
					if (author?.kind !== "person" || author.person !== caller.person)
						throw forbidden("sessions: only its sender sends a queued message now");
					const queued = inbox?.items.filter((each) => each.mode !== "write") ?? [];
					if (queued.length === 0) return null;
					const live = await found.durable.snapshot(LiveDoc, id, ctx);
					if (live?.run === undefined) {
						// Already idle with queued inputs: place and run them now.
						await opened.submit({ type: "continue" }, ctx);
						return null;
					}
					// Mark the queued inputs to survive the abort, so the continue below places them in one new run.
					const kept = new Set<number>();
					await found.durable.commit(async (tx) => {
						const doc = await tx.doc(InboxDoc, id);
						for (const each of doc.items) {
							if (each.mode === "write" || each.onAbort === "keep") continue;
							each.onAbort = "keep";
							kept.add(each.id);
						}
						// A partial answer is kept as the answer it was writing, not a Stopped mark: an interrupt sends the
						// steer now; it does not stop the run.
						const liveDoc = await tx.doc(LiveDoc, id);
						const partial = liveDoc.generation?.message;
						if (partial !== undefined) {
							const message = plainJson(partial) as unknown as AssistantMessage;
							const content = Array.isArray(message.content) ? message.content : [];
							const said = content.some(
								(part) =>
									(part.type === "text" && part.text.trim() !== "") ||
									(part.type === "thinking" && part.thinking.trim() !== ""),
							);
							if (said && !content.some((part) => part.type === "toolCall"))
								await tx.appendEntry(AssistantEntry, id, {
									model: [{ ...message, stopReason: "stop" as const }],
								});
							delete liveDoc.generation?.message;
						}
					}, ctx);
					try {
						await opened.abort(ctx);
						await opened.submit({ type: "continue" }, ctx);
					} catch (error) {
						// A concurrent input may have placed the kept queue itself: then nothing is left to restore.
						const after = await found.durable.snapshot(InboxDoc, id, ctx);
						const remaining = after?.items.filter((each) => kept.has(each.id)) ?? [];
						if (remaining.length === 0) return null;
						await found.durable.commit(async (tx) => {
							const doc = await tx.doc(InboxDoc, id);
							for (const each of doc.items) if (each.mode !== "write" && kept.has(each.id)) delete each.onAbort;
						}, ctx);
						throw error;
					}
					return null;
				},
				// Takes all of the caller's returned messages in one commit: two composers or devices never split a Stop's
				// messages between their drafts (the first take gets them all, the other gets an empty list).
				take: async (_args, ctx) => {
					const caller = authorOf(ctx.principal);
					const { harness: found } = await open(ctx);
					return found.durable.commit(async (tx) => {
						const doc = await tx.doc(ReturnsDoc, id);
						const mine = doc.items.filter((each) => each.person === caller.person);
						if (mine.length === 0) return [];
						doc.items = doc.items.filter((each) => each.person !== caller.person);
						// Copy out of the draft before the commit settles its overlay.
						// Cast: each row is the `Returned` shape the contract's schema checks.
						return plainJson(mine.map(({ item, said, mentions }) => ({ item, said, mentions }))) as Returned[];
					}, ctx);
				},
				// A person's Stop, counted: its subagents' reporters report each stop once.
				abort: async (ctx) => {
					await stopConversation((await open(ctx)).harness, conversation, ctx);
					return null;
				},
				// Answered once the compaction ended; refused when it made no summary (nothing to cut, or a failure).
				compact: async ({ instructions }, ctx) => {
					const { harness: found, conversation: opened } = await open(ctx);
					await compactByHand(found, opened, ctx, instructions);
					return null;
				},
				// A blocking compaction's cancel is a Stop of the conversation, answered as a Stop is; any other's once marked.
				cancelCompaction: async ({ task }, ctx) => {
					await cancelCompaction((await open(ctx)).harness, conversation, task, ctx);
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
function authorOf(principal: PiRoamPrincipal | undefined): Extract<InputAuthor, { kind: "person" }> {
	// `undefined`: no principal, which Chord never runs a remote call with; refused all the same, as no person.
	if (principal?.kind !== "person") throw forbidden(`sessions: a ${principal?.kind} sends through SessionHarness`);
	return { kind: "person", person: principal.person, name: principal.name };
}

/**
 * The said text `parts` make (each mention as `@<label>`) and its mentions with where their words are, refused when the
 * text is blank or longer than `SAID_MAX`, or has more than `MENTIONS_MAX` mentions (wire input: `Send` bounds each
 * part and their count, not their sum or kinds).
 */
function said(parts: readonly SendPart[]): { text: string; mentions: PlacedMention[] } {
	let text = "";
	const mentions: PlacedMention[] = [];
	for (const part of parts) {
		if (typeof part === "string") text += part;
		else text = mentioned(text, part, mentions);
		if (text.length > SAID_MAX) throw invalid("args", `sessions: a message is at most ${SAID_MAX} characters`);
		if (mentions.length > MENTIONS_MAX)
			throw invalid("args", `sessions: a message mentions at most ${MENTIONS_MAX} things`, {
				message: messages.message("tooManyMentions", MENTIONS_MAX),
			});
	}
	if (text.trim() === "") throw invalid("args", "sessions: a message says something");
	return { text, mentions };
}

/** `text` with `mention`'s words after it, the mention added to `mentions` with their place. */
function mentioned(text: string, mention: MentionPart, mentions: PlacedMention[]): string {
	const { type, subject, label } = mention;
	const words = `@${label}`;
	mentions.push({ type, subject, label, at: text.length, end: text.length + words.length });
	return text + words;
}

/** A page of `conversation`'s entries, newest last: the ones right before `maxEntry` unless `ascending`. */
async function entriesOf(conversation: Conversation, query: EntriesQuery, context: Context) {
	const order = query.order ?? "descending";
	const page = await conversation.entries(
		{
			...(query.minEntry === undefined ? {} : { minEntryId: query.minEntry }),
			...(query.maxEntry === undefined ? {} : { maxEntryId: query.maxEntry }),
			order,
		},
		query.limit,
		undefined,
		context,
	);
	const items = page.items.map(shownEntry);
	return { items: order === "descending" ? items.reverse() : items, more: page.next !== undefined };
}

/** Queued item `item` of Durable's view `view` (its `pi.inbox` document), if it is queued there. */
function queuedItem(view: unknown, item: number): InboxItem | undefined {
	// Cast: `view` is Durable's view, `unknown` on the local contract; its `pi.inbox` is Durable's inbox document.
	const inbox = (view as ConversationView | null)?.docs["pi.inbox"] as InboxState | undefined;
	return inbox?.items.find((queued) => queued.id === item);
}

/** A plain JSON copy of `value`, outside a transaction's drafts (their overlays settle with the commit). */
function plainJson<T extends JsonValue>(value: T): T {
	if (Array.isArray(value)) return value.map((each) => plainJson(each)) as T;
	if (value !== null && typeof value === "object") {
		const copy: Record<string, JsonValue> = {};
		for (const [key, each] of Object.entries(value)) copy[key] = plainJson(each);
		return copy as T;
	}
	return value;
}
