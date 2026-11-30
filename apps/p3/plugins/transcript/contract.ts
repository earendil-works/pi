// The transcript plugin's contract: a session's main conversation as the people let into the session see it, by the
// session's ticks (decision 76: the transcript is no thing, the session kind owns it): Read gives Durable's live view
// (a window over the entries, the running answer, the queue) and the older entries, Send the composer's call, Stop
// the stop. One object per session's conversation on the worker follows Durable once, however many people watch.
// `/v1` re-exports it.

import { arr, bool, int, method, obj, opt, remote, Session, str, unknown } from "@earendil-works/p3/v1";

/** A page of entries before (or between) what a view holds: Durable's entries, newest last, and whether more lie before. */
export const EntriesPage = obj({ items: arr(unknown()), more: bool() });

/** What `entries` takes: Durable's entry query (ids from the view's entries) and a limit (at most 100). */
export const EntriesQuery = obj({
	minEntryId: opt(int()),
	maxEntryId: opt(int()),
	order: opt(str()),
	limit: int({ min: 1, max: 100 }),
});

/** A message to send: its text and a client-chosen id (a retried send with the same id is taken once). */
export const Send = obj({ text: str({ min: 1, max: 1_000_000 }), requestId: str({ min: 1, max: 200 }) });

/**
 * A session's main conversation: Durable's conversation view (`null` until it arrived) and older entries (Read),
 * `send` (Send) and `stop` (Stop), each given by a Chord tick of its own that the caller's ticks on the session grant
 * (`TRANSCRIPT_GRANTS`).
 */
export const Transcript = remote("transcript.transcript", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	admission: obj({}),
	state: { view: unknown() },
	methods: {
		entries: method(EntriesQuery, EntriesPage),
		send: method(Send),
		stop: method(),
	},
	ticks: { reader: { gives: ["view", "entries"] }, sender: { gives: ["send"] }, stopper: { gives: ["stop"] } },
});

/** The transcript's ticks each of the session kind's ticks grants (`followSession`'s table). */
export const TRANSCRIPT_GRANTS = { read: ["reader"], send: ["sender"], stop: ["stopper"] } as const;
