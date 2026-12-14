// Indexes committed transcripts while the session's harness is open. Notifications schedule scans; the server's
// bookmarks, not the notifications, determine what is left to read.

import { Buffer } from "node:buffer";
import { setTimeout as delay } from "node:timers/promises";
import {
	awaitWithContext,
	type Context,
	contribute,
	defineFacet,
	epochOf,
	isChordError,
	type Reference,
	type RegistryValue,
	reportError,
	withCancel,
} from "@earendil-works/p4/v1";
import { conversationKey, INPUT_ENTRY, saidParts } from "@earendil-works/p4/v1/harness";
import {
	type ConversationId,
	type ConversationRecord,
	type Cursor,
	type EntryId,
	type EntryRecord,
	type Harness,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import {
	HarnessPlugins,
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/p4/v1/worker/harness";
import { historyTools } from "./history-tools.ts";
import { BATCH_SIZE, type Bookmark, type FeedBatch, SearchFeed } from "./own.ts";
import { searchPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	self.contribute(HarnessPlugins, [historyTools()]);
	contribute(host, searchPlugin.id("indexer"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		self.onLive(async (ctx) => {
			// Search is not a dependency of the session's work. Its observer can wait through a missing feed.
			const feed = runtime.value.host.hold(SearchFeed, {}, ctx);
			try {
				await follow(feed, harness, settings, (count) => busy.set(count), ctx);
			} finally {
				feed.release();
			}
		});
	});
});

const SCAN_INTERRUPTED = new Error("search: the transcript or feed changed during a scan");

async function follow(
	feed: Reference<typeof SearchFeed>,
	harness: RegistryValue<OpenHarness | undefined>,
	settings: RegistryValue<SessionSettings | null | undefined>,
	busy: (count: number) => void,
	context: Context,
): Promise<void> {
	const indexer = new Indexer(feed, busy);
	const stops: (() => Promise<unknown>)[] = [];
	try {
		const opened = await harness.watch(context);
		stops.push(() => opened.stop());
		opened.start(async () => indexer.attach(harness.value));
		indexer.attach(harness.value);
		const choices = await settings.watch(context);
		stops.push(() => choices.stop());
		let previous = choices.value?.known ? choices.value : undefined;
		choices.start(async (call) => {
			if (call.kind !== "value") return;
			const next = call.value?.known ? call.value : undefined;
			// The settings follower keeps the same conversation map when only session defaults change.
			if (
				next?.ended !== previous?.ended ||
				next?.main !== previous?.main ||
				next?.conversations !== previous?.conversations
			)
				indexer.rediscover();
			previous = next;
		});
		const connected = await feed.state.watch(context);
		stops.push(() => connected.stop());
		connected.start(async (call) => {
			if (call.kind !== "value") return;
			indexer.interrupt();
			if (call.value.kind === "live") indexer.rediscover();
		});
		await indexer.run(harness, settings, context);
	} catch (error) {
		if (!context.abortSignal?.aborted) throw error;
	} finally {
		indexer.close();
		await Promise.all(stops.map((stop) => stop()));
	}
}

type Wake = "change" | "retry";

// A real wake gets one delayed retry. Pending ranges survive a failed attempt without scheduling another wake.
class Indexer {
	readonly #feed: Reference<typeof SearchFeed>;
	readonly #busy: (count: number) => void;
	#wake = Promise.withResolvers<Wake>();
	#discover = false;
	#dirty = new Set<ConversationId>();
	#visible = new Map<ConversationId, ConversationRecord>();
	#observation: { detach(): void } | undefined;
	#pass: ReturnType<typeof withCancel> | undefined;

	constructor(feed: Reference<typeof SearchFeed>, busy: (count: number) => void) {
		this.#feed = feed;
		this.#busy = busy;
	}

	attach(harness: OpenHarness | undefined): void {
		this.interrupt();
		this.#observation?.detach();
		this.#dirty.clear();
		this.#visible.clear();
		this.#observation = harness?.durable.observeCommits({
			advance: ({ changes }) => {
				for (const change of changes) {
					if (change.type === "conversation") this.rediscover();
					if (change.type === "entry") {
						this.#dirty.add(change.value.conversationId);
						this.#wake.resolve("change");
					}
				}
			},
			end: () => this.interrupt(),
		});
		this.rediscover();
	}

	rediscover(): void {
		this.#discover = true;
		this.#wake.resolve("change");
	}

	interrupt(): void {
		this.#pass?.cancel(SCAN_INTERRUPTED);
	}

	close(): void {
		this.#observation?.detach();
	}

	async run(
		harness: RegistryValue<OpenHarness | undefined>,
		settings: RegistryValue<SessionSettings | null | undefined>,
		context: Context,
	): Promise<void> {
		let next: "wait" | "backoff" = "wait";
		for (;;) {
			const wake = await this.#wait(next, context);
			this.#wake = Promise.withResolvers();
			next = "wait";
			const open = harness.value;
			const config = settings.value;
			if (
				this.#feed.state.value.kind !== "live" ||
				open === undefined ||
				open.closing ||
				!config?.known ||
				config.ended
			)
				continue;

			await this.#attempt(open.durable, config, context);
			if (wake === "change" && (this.#discover || this.#dirty.size > 0)) next = "backoff";
		}
	}

	async #wait(next: "wait" | "backoff", context: Context): Promise<Wake> {
		if (next === "wait") return awaitWithContext(this.#wake.promise, context);
		const timer = withCancel(context);
		try {
			return await Promise.race([
				this.#wake.promise,
				delay<Wake>(1000, "retry", { signal: timer.context.abortSignal }),
			]);
		} finally {
			timer.cancel();
		}
	}

	async #attempt(harness: Harness, config: KnownSettings, context: Context): Promise<void> {
		const all = this.#discover;
		const changed = this.#dirty;
		this.#discover = false;
		this.#dirty = new Set();
		const pass = withCancel(context);
		this.#pass = pass;
		this.#busy(1);
		try {
			if (all) this.#visible = await conversations(harness, config, pass.context);
			for (const id of all ? this.#visible.keys() : changed) {
				if (pass.context.abortSignal?.aborted) return;
				const record = this.#visible.get(id);
				if (record === undefined) continue;
				try {
					await catchUp(this.#feed, harness, record, pass.context);
				} catch (error) {
					if (pass.context.abortSignal?.aborted) return;
					this.#dirty.add(id);
					reportFailure(error, context);
				}
			}
		} catch (error) {
			if (pass.context.abortSignal?.aborted) return;
			this.#discover = true;
			reportFailure(error, context);
		} finally {
			this.#pass = undefined;
			if (!context.abortSignal?.aborted) this.#busy(0);
		}
	}
}

function reportFailure(error: unknown, context: Context): void {
	// Do not log errors containing request or transcript data.
	reportError("search: indexing failed", new Error(isChordError(error) ? error.code : "scan failed"), context);
}

async function conversations(
	harness: Harness,
	settings: KnownSettings,
	context: Context,
): Promise<Map<ConversationId, ConversationRecord>> {
	const visible = new Map<ConversationId, ConversationRecord>();
	let cursor: Cursor | undefined;
	do {
		const page = await harness.commit((tx) => tx.scanConversations({}, BATCH_SIZE, cursor), context);
		for (const record of page.items) {
			const key = conversationKey(record.id);
			const choice = settings.conversations.get(key);
			if (
				record.owner === undefined ||
				key === settings.main ||
				choice?.name !== undefined ||
				choice?.archived === true
			)
				visible.set(record.id, record);
		}
		cursor = page.next;
	} while (cursor !== undefined);
	return visible;
}

// Durable materializes whole records, including images and tool results that are not sent to search.
const READ_SIZE = 32;

// Keep common batches small without losing the tail of a single long message.
const BATCH_BYTES = 256 * 1024;

async function catchUp(
	feed: Reference<typeof SearchFeed>,
	harness: Harness,
	record: ConversationRecord,
	context: Context,
): Promise<void> {
	const conversation = conversationKey(record.id);
	let bookmark = await feed.bookmark({ conversation }, context);
	if (bookmark === null) return;
	const transcript = await harness.conversation(record.id, context);
	if (transcript === undefined) return;
	const upper = (await transcript.entries({}, 1, undefined, context)).items[0]?.id ?? 0;
	const inherited = record.parent?.at ?? 0;
	if (bookmark.through > upper) {
		// These databases can recover to different commits after a power loss. Keep the surviving indexed prefix.
		context.abortSignal?.throwIfAborted();
		const ack = await feed.trim({ conversation, bookmark, through: upper > inherited ? upper : 0 }, context);
		if (ack === null || ack.through > upper) throw new Error("search: the trim needs a fresh bookmark");
		return;
	}
	while (Math.max(bookmark.through, inherited) < upper) {
		context.abortSignal?.throwIfAborted();
		// Durable scans inclusive bounds; the next integer excludes the bookmark and the inherited prefix.
		const minEntryId = (Math.max(bookmark.through, inherited) + 1) as EntryId;
		const page = await transcript.entries(
			{ minEntryId, maxEntryId: upper, order: "ascending" },
			READ_SIZE,
			undefined,
			context,
		);
		if (page.items.length === 0) return;
		bookmark = await indexPage(feed, conversation, bookmark, page.items, context);
	}
}

async function indexPage(
	feed: Reference<typeof SearchFeed>,
	conversation: FeedBatch["conversation"],
	bookmark: Bookmark,
	entries: readonly EntryRecord[],
	context: Context,
): Promise<Bookmark> {
	let through = bookmark.through;
	let bytes = 0;
	let messages: FeedBatch["messages"][number][] = [];
	const flush = async () => {
		context.abortSignal?.throwIfAborted();
		const { generation, through: after } = bookmark;
		const ack = await feed.index({ conversation, generation, after, through, messages }, context);
		// On loss or replacement keep no page: the next attempt starts at SQLite's committed bookmark.
		if (ack === null || ack.through < through) throw new Error("search: the batch needs a fresh bookmark");
		bookmark = ack;
		through = ack.through;
		bytes = 0;
		messages = [];
	};
	for (const entry of entries) {
		if (entry.id <= bookmark.through) continue;
		const message = searchable(entry);
		if (message !== undefined) {
			const size = Buffer.byteLength(message.text);
			if (bytes > 0 && bytes + size > BATCH_BYTES) await flush();
			// A previous worker may have committed more of this page before we got its bookmark.
			if (entry.id <= bookmark.through) continue;
			messages.push(message);
			bytes += size;
		}
		through = entry.id;
	}
	if (through > bookmark.through) await flush();
	return bookmark;
}

function searchable(entry: EntryRecord): FeedBatch["messages"][number] | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "user" && message?.role !== "assistant") return undefined;
	if (message.role === "user" ? entry.kind !== INPUT_ENTRY && entry.kind !== "pi.user" : entry.kind !== "pi.assistant")
		return undefined;
	const content =
		message.role === "user" && entry.kind === INPUT_ENTRY && typeof message.content !== "string"
			? saidParts(message.content, entry)
			: message.content;
	const text =
		typeof content === "string"
			? content
			: content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");
	return text.trim() === ""
		? undefined
		: { entry: entry.id, role: message.role, messageAt: epochOf(message.timestamp), text };
}
