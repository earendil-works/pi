// The search feeder (plugins/search/feeder.ts) against fakes that count their calls: a start asks the server for every
// cursor in one call and catches up only the conversations with entries past theirs (a thousand archived subagents
// cost nothing); then a commit costs what it wrote (its conversations), not one server round trip and one read per
// conversation of the session; nothing is missed (entries during a pass, a new subagent in either order, a failure, a
// fork point).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CommitChange, Cursor, EntryRecord } from "@earendil-works/pi-durable";
import { BACKGROUND_CONTEXT as ctx } from "@p2/app/v1";
import type { IndexedMessage } from "../../plugins/search/contract.ts";
import { type EntrySource, Feeder } from "../../plugins/search/feeder.ts";

const DOCUMENTS = { subagents: "p2.subagents", main: "p2.main" };

/** A session of conversations with entries (IDs ascending per session), a server index, and their calls counted. */
function world(conversations: number, entriesEach: number) {
	let nextId = 1;
	const history = new Map<number, EntryRecord[]>();
	const forks = new Map<number, number>();
	const indexable = new Set<number>();
	const entry = (conversationId: number): EntryRecord =>
		({
			id: nextId++,
			conversationId,
			kind: "pi.user",
			model: [{ role: "user", content: `message ${nextId} in ${conversationId}`, timestamp: nextId }],
		}) as unknown as EntryRecord;
	const add = (conversationId: number): EntryRecord => {
		const made = entry(conversationId);
		const list = history.get(conversationId) ?? [];
		list.push(made);
		history.set(conversationId, list);
		return made;
	};
	for (let id = 1; id <= conversations; id++) {
		indexable.add(id);
		for (let index = 0; index < entriesEach; index++) add(id);
	}
	const calls = { conversations: 0, conversation: 0, entries: 0, cursors: 0, index: 0 };
	/** What the server indexed: entry IDs by conversation, and its cursors. */
	const indexed = new Map<number, Set<number>>();
	const cursors = new Map<number, number>();
	let onIndex: ((conversation: number) => void) | undefined;
	let failIndex = 0;
	const source = {
		conversations: async () => {
			calls.conversations++;
			return [...indexable].map((id) => ({
				id,
				forkedAt: forks.get(id) ?? 0,
				newest: history.get(id)?.at(-1)?.id ?? 0,
			}));
		},
		conversation: async (id: number): Promise<EntrySource | undefined> => {
			calls.conversation++;
			if (!history.has(id)) return undefined;
			return {
				id,
				entries: async (query, limit, cursor) => {
					calls.entries++;
					const all = (history.get(id) ?? [])
						.filter(
							(each) =>
								each.id >= (query.minEntryId ?? 0) && each.id <= (query.maxEntryId ?? Number.MAX_SAFE_INTEGER),
						)
						.toReversed();
					const offset = cursor === undefined ? 0 : Number(cursor);
					const items = all.slice(offset, offset + limit);
					return {
						items,
						...(offset + limit < all.length ? { next: String(offset + limit) as unknown as Cursor } : {}),
					};
				},
			};
		},
	};
	const target = {
		cursors: async () => {
			calls.cursors++;
			return Object.fromEntries([...cursors].map(([conversation, through]) => [String(conversation), through]));
		},
		index: async (batch: { conversation: number; messages: IndexedMessage[]; through: number }) => {
			calls.index++;
			if (failIndex > 0) {
				failIndex--;
				throw new Error("server reloading");
			}
			const set = indexed.get(batch.conversation) ?? new Set<number>();
			for (const message of batch.messages) set.add(message.entryId);
			indexed.set(batch.conversation, set);
			cursors.set(batch.conversation, Math.max(cursors.get(batch.conversation) ?? 0, batch.through));
			onIndex?.(batch.conversation);
			return null;
		},
	};
	const feeder = new Feeder(source, target, DOCUMENTS);
	/** A new worker's feeder over the same session and server. */
	const restart = () => new Feeder(source, target, DOCUMENTS);
	const committed = (...changes: CommitChange[]) => feeder.observe(changes);
	const entryChange = (made: EntryRecord) => ({ type: "entry", value: made }) as unknown as CommitChange;
	const documentChange = (kind: string) => ({ type: "document", record: { kind } }) as unknown as CommitChange;
	const reset = () => {
		for (const key of Object.keys(calls) as (keyof typeof calls)[]) calls[key] = 0;
	};
	/** Whether the server has every entry of every indexable conversation (after its fork point). */
	const complete = () =>
		[...indexable].every((id) =>
			(history.get(id) ?? [])
				.filter((each) => each.id > (forks.get(id) ?? 0))
				.every((each) => indexed.get(id)?.has(each.id)),
		);
	return {
		feeder,
		restart,
		calls,
		reset,
		add,
		indexable,
		forks,
		complete,
		committed,
		entryChange,
		documentChange,
		failNextIndex: () => {
			failIndex = 1;
		},
		duringIndex: (hook: ((conversation: number) => void) | undefined) => {
			onIndex = hook;
		},
	};
}

describe("search feeder", () => {
	it("catches every conversation up after a start, then a new entry in one of 500 costs O(1) calls", async () => {
		const session = world(500, 3);
		await session.feeder.pass(ctx);
		assert.equal(session.complete(), true);
		assert.equal(session.feeder.scanned, true);
		// The start: every cursor in one call, and every conversation's catch-up (all of them have new entries).
		assert.equal(session.calls.cursors, 1);
		assert.equal(session.calls.conversations, 1);
		assert.equal(session.calls.index, 500);
		session.reset();
		// One entry in conversation 250: one conversation read, its newest entry and one page, one batch; no cursor.
		assert.equal(session.committed(session.entryChange(session.add(250))), true);
		await session.feeder.pass(ctx);
		assert.deepEqual(session.calls, { conversations: 0, conversation: 1, entries: 2, cursors: 0, index: 1 });
		assert.equal(session.complete(), true);
		// A commit that wrote nothing the feed cares about costs nothing.
		session.reset();
		assert.equal(session.committed(session.documentChange("p2.other")), false);
		await session.feeder.pass(ctx);
		assert.deepEqual(session.calls, { conversations: 0, conversation: 0, entries: 0, cursors: 0, index: 0 });
	});

	it("starts a session of 1,000 archived subagents and 5 active ones with one server call and 5 catch-ups", async () => {
		// Conversations 1–1005, all indexed by an earlier worker; then 5 (the main one and 4 subagents) wrote entries.
		const session = world(1005, 3);
		await session.feeder.pass(ctx);
		const active = [1, 2, 3, 4, 5];
		for (const id of active) session.add(id);
		assert.equal(session.complete(), false);
		// A fresh worker: a new feeder over the same session and server.
		const restarted = session.restart();
		session.reset();
		await restarted.pass(ctx);
		assert.equal(session.complete(), true);
		assert.equal(restarted.scanned, true);
		// One server call for the cursors; per active conversation one read, its newest entry and a page, and a batch.
		assert.deepEqual(session.calls, { conversations: 1, conversation: 5, entries: 10, cursors: 1, index: 5 });
		// An archived subagent with a new entry since (a team message) catches up at the next start too.
		session.add(700);
		session.reset();
		await session.restart().pass(ctx);
		assert.equal(session.complete(), true);
		assert.deepEqual(session.calls, { conversations: 1, conversation: 1, entries: 2, cursors: 1, index: 1 });
	});

	it("catches up entries committed while a pass runs at the next pass", async () => {
		const session = world(20, 2);
		await session.feeder.pass(ctx);
		session.add(5);
		session.committed(session.entryChange(session.add(5)));
		let late: EntryRecord | undefined;
		session.duringIndex((conversation) => {
			if (conversation !== 5 || late) return;
			late = session.add(7);
			session.committed(session.entryChange(late));
		});
		await session.feeder.pass(ctx);
		session.duringIndex(undefined);
		assert(late);
		assert.equal(session.complete(), false, "conversation 7's entry came after the pass took its marks");
		await session.feeder.pass(ctx);
		assert.equal(session.complete(), true);
	});

	it("indexes a new subagent from its first entry, whether its registry entry or its entries commit first", async () => {
		const session = world(10, 1);
		await session.feeder.pass(ctx);
		// Entries first: not yet indexable, so nothing is sent; the registry change then catches it up from the start.
		session.committed(session.entryChange(session.add(11)));
		await session.feeder.pass(ctx);
		session.indexable.add(11);
		assert.equal(session.complete(), false);
		session.reset();
		session.committed(session.documentChange(DOCUMENTS.subagents));
		await session.feeder.pass(ctx);
		assert.equal(session.complete(), true);
		// Only the new conversation's cursor is asked for.
		assert.equal(session.calls.cursors, 1);
		// Registry first, then its entries.
		session.indexable.add(12);
		session.committed(session.documentChange(DOCUMENTS.subagents));
		await session.feeder.pass(ctx);
		session.committed(session.entryChange(session.add(12)), session.entryChange(session.add(12)));
		await session.feeder.pass(ctx);
		assert.equal(session.complete(), true);
		// A `/tree` branch: the main document changes.
		session.indexable.add(13);
		session.committed(session.documentChange(DOCUMENTS.main), session.entryChange(session.add(13)));
		await session.feeder.pass(ctx);
		assert.equal(session.complete(), true);
	});

	it("after a failed pass, keeps its marks and reads every cursor from the server again", async () => {
		const session = world(50, 2);
		await session.feeder.pass(ctx);
		session.committed(session.entryChange(session.add(3)));
		session.failNextIndex();
		await assert.rejects(session.feeder.pass(ctx), /server reloading/);
		assert.equal(session.feeder.scanned, false);
		assert.equal(session.complete(), false);
		session.reset();
		await session.feeder.pass(ctx);
		assert.equal(session.calls.cursors, 1);
		assert.equal(session.complete(), true);
		// A lost connection: the same.
		session.feeder.invalidate();
		session.reset();
		await session.feeder.pass(ctx);
		assert.equal(session.calls.cursors, 1);
	});

	it("starts a fork after its fork point: what it inherits is not sent with it", async () => {
		const session = world(2, 3);
		session.forks.set(2, 4);
		await session.feeder.pass(ctx);
		assert.equal(session.complete(), true);
		session.reset();
		session.committed(session.entryChange(session.add(2)));
		await session.feeder.pass(ctx);
		assert.equal(session.calls.cursors, 0);
		assert.equal(session.complete(), true);
	});
});
