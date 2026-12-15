// What the session worker feeds into the server's search index, and when (worker.ts drives it). Each indexable
// conversation (the top-level ones and the subagents') has a cursor: the newest entry the server acknowledged. The
// cursors are the server's, read in one call (at the worker's start, and again after a failure or a lost connection),
// then kept here as batches are acknowledged. A commit names the conversations it wrote entries to: only those catch up,
// each from its cursor, so a commit costs a read of its conversations' newest entries, not one round trip to the server
// and one read per conversation of the session (a session with a thousand subagents made every entry cost a thousand of
// each). A full pass reads every conversation's newest entry ID with the list of them (one commit of local reads) and
// catches up only those past their cursor: a session of a thousand archived subagents and five active ones costs one
// server call and five catch-ups at a worker's start, not a thousand of each.
//
// Nothing is missed:
// - entries committed while a pass runs mark their conversations for the next pass (the pass takes the marks it
//   handles when it starts);
// - a new subagent (the subagent registry changes) or `/tree` branch (the main document changes) makes the next pass
//   read the indexable conversations again; a new one starts at the server's cursor, whichever came first, its registry
//   entry or its first entries;
// - compaction and resets write entries, which mark their conversation like any other;
// - a failed pass (the server unreachable or reloading) leaves its marks and makes the next pass a full one: every
//   cursor read from the server again, every conversation caught up from it. A worker's start is a full pass too.
// Indexing is idempotent by entry ID: a range sent twice does no harm.

import type { Context } from "@earendil-works/chord/context";
import {
	AssistantEntry,
	type CommitChange,
	type Cursor,
	type EntryId,
	type EntryQuery,
	type EntryRecord,
	type Page,
} from "@earendil-works/pi-durable";
import { agentMessage, messageData, peerMessage, plainReferences, SHELL_ENTRY } from "@p2/app/v1";
import type { IndexedMessage } from "./contract.ts";

const PAGE = 200;

/** A conversation's entries, newest first unless the query asks otherwise (Durable's `Conversation.entries`). */
export type EntrySource<C extends Context = Context> = {
	readonly id: number;
	entries(
		query: Omit<EntryQuery, "conversationId">,
		limit: number,
		cursor: Cursor | undefined,
		ctx: C,
	): Promise<Page<EntryRecord, Cursor>>;
};

/**
 * The server's side: its cursors of the session's conversations (by conversation ID; absent: nothing indexed), and a
 * batch of messages (the server's `SearchFeed`).
 */
export type FeedTarget<C extends Context = Context> = {
	cursors(ctx: C): Promise<Readonly<Record<string, number>>>;
	index(batch: { conversation: number; messages: IndexedMessage[]; through: number }, ctx: C): Promise<unknown>;
};

/**
 * The session's side: its indexable conversations now, with their fork points and their newest visible entry IDs (0:
 * none), and one conversation's entries.
 */
export type FeedSource<C extends Context = Context> = {
	conversations(
		ctx: C,
	): Promise<readonly { readonly id: number; readonly forkedAt: number; readonly newest: number }[]>;
	conversation(id: number, ctx: C): Promise<EntrySource<C> | undefined>;
};

/** The documents whose changes may change which conversations are indexable: the subagent registry, the main one. */
export type FeedDocuments = { readonly subagents: string; readonly main: string };

/**
 * What an input or answer said: a person's, a peer session's or a subagent's input by its data (what they typed, not a mention's
 * digest), a tool's input and an answer by their text.
 */
export function indexedMessage(entry: EntryRecord): IndexedMessage | undefined {
	const role = entry.model?.[0]?.role;
	if (role !== "user" && role !== "assistant") return undefined;
	// Durable's own entries with user messages (compaction summaries, handoffs) are not inputs; neither are user shell
	// commands (`!cmd`), whose model message is the command's output (it must not become the session's title).
	if (role === "user" && entry.kind.startsWith("pi.") && entry.kind !== "pi.user") return undefined;
	if (entry.kind === SHELL_ENTRY) return undefined;
	if (role === "assistant" && !AssistantEntry.is(entry)) return undefined;
	const messages = entry.model?.filter((message) => message.role === role) ?? [];
	const person = role === "user" ? messageData(entry.data) : undefined;
	const typed =
		role === "user"
			? // File references are indexed (and titled) by the files' names.
				person
				? plainReferences(person.text)
				: (peerMessage(entry.kind, entry.data)?.text ?? agentMessage(entry.kind, entry.data)?.text)
			: undefined;
	const text =
		typed ??
		messages
			.map((message) =>
				typeof message.content === "string"
					? message.content
					: message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"),
			)
			.join("\n");
	if (!text.trim()) return undefined;
	return {
		conversationId: entry.conversationId,
		entryId: entry.id,
		role,
		timestamp: messages[0]?.timestamp ?? 0,
		text,
	};
}

/**
 * Sends a conversation's entries after `through` up to the newest, a page at a time; each call returns once the server
 * committed it. The cursor sent with a page stays `through` until the last page, so an interruption makes the next scan
 * start over the same range (indexing is idempotent by entry ID). Returns the new cursor.
 */
export async function catchUp<C extends Context>(
	root: EntrySource<C>,
	feed: FeedTarget<C>,
	through: number,
	ctx: C,
): Promise<number> {
	const upper = (await root.entries({}, 1, undefined, ctx)).items[0]?.id;
	if (upper === undefined || upper <= through) return through;
	let cursor: Cursor | undefined;
	do {
		const page = await root.entries({ minEntryId: (through + 1) as EntryId, maxEntryId: upper }, PAGE, cursor, ctx);
		cursor = page.next;
		const messages = page.items.map(indexedMessage).filter((message) => message !== undefined);
		await feed.index({ conversation: root.id, messages, through: cursor === undefined ? upper : through }, ctx);
	} while (cursor !== undefined);
	return upper;
}

/** The feed's state between passes (see the header). */
export class Feeder<C extends Context = Context> {
	readonly #source: FeedSource<C>;
	readonly #target: FeedTarget<C>;
	readonly #documents: FeedDocuments;
	/** The indexable conversations, each with the newest entry the server has (as acknowledged). */
	readonly #cursors = new Map<number, number>();
	/** Conversations with entries committed since the last pass took its marks. */
	#marked = new Set<number>();
	/** Which conversations are indexable may have changed: read them again. */
	#refresh = false;
	/** Read every cursor from the server again and catch every conversation up (start, failure, lost connection). */
	#full = true;

	constructor(source: FeedSource<C>, target: FeedTarget<C>, documents: FeedDocuments) {
		this.#source = source;
		this.#target = target;
		this.#documents = documents;
	}

	/** Takes note of a commit's changes; whether they concern the feed (a pass should follow). */
	observe(changes: readonly CommitChange[]): boolean {
		let relevant = false;
		for (const change of changes) {
			if (change.type === "entry") {
				this.#marked.add(change.value.conversationId);
				relevant = true;
			} else if (
				change.type === "document" &&
				(change.record.kind === this.#documents.subagents || change.record.kind === this.#documents.main)
			) {
				this.#refresh = true;
				relevant = true;
			}
		}
		return relevant;
	}

	/** The next pass is a full one: the server's cursors may have changed (a lost connection). */
	invalidate(): void {
		this.#full = true;
	}

	/** Whether a full pass has completed since the last start or failure. */
	get scanned(): boolean {
		return !this.#full;
	}

	/** Catches up what changed since the last pass (everything after a start or failure). Throws what failed. */
	async pass(ctx: C): Promise<void> {
		const marked = this.#marked;
		this.#marked = new Set();
		const refresh = this.#refresh || this.#full;
		const full = this.#full;
		this.#refresh = false;
		try {
			const due = new Set<number>();
			if (refresh) {
				const now = await this.#source.conversations(ctx);
				const ids = new Set(now.map(({ id }) => id));
				for (const id of [...this.#cursors.keys()]) if (!ids.has(id)) this.#cursors.delete(id);
				const fresh = full ? now : now.filter(({ id }) => !this.#cursors.has(id));
				const cursors = fresh.length === 0 ? {} : await this.#target.cursors(ctx);
				for (const { id, forkedAt, newest } of fresh) {
					// A fork's history starts after its fork point: what it inherits is indexed with the conversation that
					// stores it, and the server refuses it in the fork's batches.
					const through = Math.max(cursors[id] ?? 0, forkedAt);
					this.#cursors.set(id, through);
					// Only a conversation with entries past its cursor catches up (an archived subagent rarely has any).
					// Entries committed after `newest` was read are marked by their commit and caught up then.
					if (newest > through) due.add(id);
				}
			}
			for (const id of marked) if (this.#cursors.has(id)) due.add(id);
			for (const id of due) {
				const conversation = await this.#source.conversation(id, ctx);
				const through = this.#cursors.get(id);
				if (!conversation || through === undefined) continue;
				this.#cursors.set(id, await catchUp(conversation, this.#target, through, ctx));
			}
			this.#full = false;
		} catch (error) {
			for (const id of marked) this.#marked.add(id);
			this.#full = true;
			throw error;
		}
	}
}
