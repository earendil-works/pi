// The transcript plugin's contract (target §9, "Reaching the worker"; §18): `TranscriptFeed`, one conversation of a
// session as the people let in on the session's agent thing see it. Read gives Durable's conversation view (a window
// over the entries, the running answer, the queue), earlier pages and an image's bytes; Send gives `submit` (every
// message: a turn, a steering message, a queued one); Stop gives `abort`. Its ticks are named like the agent thing's,
// so `admitBySessionAccess` grants each one the caller's answer on A carries (Send and Stop include Read). Images
// travel as references (`ImageReference`), never as bytes: a window of screenshots would weigh megabytes. `/v1`
// re-exports it.

import {
	arr,
	bool,
	bytes,
	ConversationKey,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	remote,
	Session,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/p4/v1";

/** Where an image's bytes are: a part of a committed entry's model message, or of a queued input. */
export const ImageRef = union([
	obj({ kind: lit("entry"), entry: int({ min: 1 }), message: int({ min: 0 }), part: int({ min: 0 }) }),
	obj({ kind: lit("queued"), item: int({ min: 1 }), part: int({ min: 0 }) }),
]);

/** Where an image's bytes are (see `ImageRef`). */
export type ImageRef = Static<typeof ImageRef>;

/**
 * An image part as the feed sends it, in place of pi-ai's `{ type: "image", data, mimeType }`: its type, where its
 * bytes are, and its size in pixels when its header says it (`null` otherwise), so a row lays it out before it loads.
 */
export type ImageReference = {
	readonly type: "image";
	readonly mimeType: string;
	readonly ref: ImageRef;
	readonly width: number | null;
	readonly height: number | null;
};

/** A page of entries before (or between) what a view holds, newest last, and whether more lie before it. */
export const EntriesPage = obj({ items: arr(unknown()), more: bool() });

/** A page of entries (see `EntriesPage`); its items are Durable's entries with images as references. */
export type EntriesPage = Static<typeof EntriesPage>;

/**
 * What `entries` takes: Durable's entry query (bounds inclusive, ids from the entries a view holds) and how many: 100
 * at most, one page as p2 measured it (about 1 MB with long tool outputs, images aside).
 */
export const EntriesQuery = obj({
	minEntryId: opt(int({ min: 1 })),
	maxEntryId: opt(int({ min: 1 })),
	order: opt(oneOf("ascending", "descending")),
	limit: int({ min: 1, max: 100 }),
});

/** What `entries` takes (see `EntriesQuery`). */
export type EntriesQuery = Static<typeof EntriesQuery>;

/** A message to send: its text and an id the client chose (a retried send with the same id is taken once). */
export const Send = obj({ text: str({ min: 1, max: 1_000_000 }), requestId: str({ min: 1, max: 200 }) });

/**
 * One conversation of a session, on the session's worker: Durable's conversation view (`null` until it arrived, and
 * for a key that is no conversation of the session) with images as references, earlier pages and an image's bytes
 * (Read), `submit` (Send) and `abort` (Stop).
 */
export const TranscriptFeed = remote("transcript.feed", {
	version: 1,
	params: { session: str(), conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ id: session }),
	admission: obj({}),
	state: { view: unknown() },
	methods: {
		entries: method(EntriesQuery, EntriesPage),
		image: method(ImageRef, bytes()),
		submit: method(Send),
		abort: method(),
	},
	ticks: {
		read: { gives: ["view", "entries", "image"] },
		send: { gives: ["submit"] },
		stop: { gives: ["abort"] },
	},
});
