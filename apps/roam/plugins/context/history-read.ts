// Reads a bounded page of original Durable entries of the calling conversation.

import { Buffer } from "node:buffer";
import {
	arr,
	checkValue,
	described,
	int,
	invalid,
	obj,
	oneOf,
	opt,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { HistoryEntryId } from "@earendil-works/pi-roam/v1/search";
import type { ConversationId, EntryId, EntryRecord, Tx } from "@earendil-works/pi-roam/v1/worker";
import { READ_TOOL, SEARCH_TOOL } from "./own.ts";

/** Arguments to read selected entries, an ascending range, or the tail before the current context. */
export const ReadParameters = obj({
	mode: described(oneOf("items", "range", "tail"), "Read exact items, a range, or the tail before current context."),
	entries: opt(
		described(arr(HistoryEntryId, { max: 20 }), `Items mode: entry ids from ${SEARCH_TOOL} or ${READ_TOOL}.`),
	),
	around: opt(described(int({ min: 0, max: 5 }), "Items mode: neighbors on each side, zero by default.")),
	from: opt(described(HistoryEntryId, `Range mode: first entry id to include, from ${SEARCH_TOOL} or ${READ_TOOL}.`)),
	to: opt(described(HistoryEntryId, "Range mode: last entry id to include.")),
	limit: opt(described(int({ min: 1, max: 50 }), "Range mode: maximum entries to scan, 20 by default.")),
	cursor: opt(described(str({ max: 2000 }), "Range mode: pass next from the previous page.")),
	count: opt(described(int({ min: 1, max: 20 }), "Tail mode: maximum entries before current context, 10 by default.")),
});

type ReadParameters = Static<typeof ReadParameters>;

const RangeCursor = obj({ from: HistoryEntryId, to: opt(HistoryEntryId) });
type RangeCursor = Static<typeof RangeCursor>;

type ReadPage = {
	records: readonly EntryRecord[];
	boundary?: EntryId;
	note?: string;
	next?: EntryId;
	to?: EntryId;
};

/** Returns original entries, oldest first, and the next range position when the scan has more. */
export async function readEntries(tx: Tx, conversationId: ConversationId, args: ReadParameters): Promise<ReadPage> {
	switch (args.mode) {
		case "items":
			return items(tx, conversationId, args);
		case "range":
			return range(tx, conversationId, args);
		case "tail": {
			const boundary = (await tx.latestHeadMarker(conversationId))?.head;
			if (boundary === undefined)
				return { records: [], note: "No compaction or handoff yet: the whole conversation is in your context." };
			// Durable's scan bounds are inclusive; the boundary itself is still in context.
			const maxEntryId = (boundary - 1) as EntryId;
			const page = await tx.scanEntries({ conversationId, maxEntryId }, args.count ?? 10);
			return { records: page.items.toReversed(), boundary };
		}
	}
}

/** Opaque continuation; it carries bounds, never a session or conversation selector. */
export function rangeCursor(from: EntryId, to: EntryId | undefined): string {
	return Buffer.from(JSON.stringify({ from, to })).toString("base64url");
}

async function items(
	tx: Tx,
	conversationId: ConversationId,
	{ entries, around = 0 }: ReadParameters,
): Promise<ReadPage> {
	const requested = new Set(entries);
	if (requested.size === 0) throw invalid("args", "context: items needs entries");
	const found = new Map<EntryId, EntryRecord>();
	for (const id of requested) {
		const [record] = (await tx.scanEntries({ conversationId, minEntryId: id, maxEntryId: id }, 1)).items;
		if (record === undefined) continue;
		found.set(id, record);
		if (around === 0) continue;
		// The neighboring bounds exclude the requested entry itself.
		const before = await tx.scanEntries({ conversationId, maxEntryId: (id - 1) as EntryId }, around);
		const after = await tx.scanEntries(
			{ conversationId, minEntryId: (id + 1) as EntryId, order: "ascending" },
			around,
		);
		for (const neighbor of before.items) found.set(neighbor.id, neighbor);
		for (const neighbor of after.items) found.set(neighbor.id, neighbor);
	}
	const missing = [...requested].filter((id) => !found.has(id));
	return {
		records: [...found.values()].sort((a, b) => a.id - b.id),
		...(missing.length === 0
			? {}
			: { note: `Not in this conversation: ${missing.map((id) => `#${id}`).join(", ")}.` }),
	};
}

async function range(tx: Tx, conversationId: ConversationId, args: ReadParameters): Promise<ReadPage> {
	const cursor = args.cursor === undefined ? undefined : decodeCursor(args.cursor);
	const from = cursor?.from ?? args.from;
	if (from === undefined) throw invalid("args", "context: range needs from (or a cursor)");
	const to = args.to ?? cursor?.to;
	const limit = args.limit ?? 20;
	const page = await tx.scanEntries(
		{ conversationId, minEntryId: from, ...(to === undefined ? {} : { maxEntryId: to }), order: "ascending" },
		limit + 1,
	);
	const next = page.items[limit]?.id;
	return {
		records: next === undefined ? page.items : page.items.slice(0, limit),
		...(to === undefined ? {} : { to }),
		...(next === undefined ? {} : { next }),
	};
}

function decodeCursor(cursor: string): RangeCursor {
	try {
		// A model supplies opaque cursor strings, so check the decoded data before using its bounds.
		const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
		// checkValue validates the cursor's full shape but does not narrow its type.
		if (checkValue(RangeCursor, value) === undefined) return value as RangeCursor;
	} catch {
		// All malformed cursors give the same guidance, without echoing their contents.
	}
	throw invalid("args", `context: invalid range cursor; pass the next value from ${READ_TOOL}`);
}
