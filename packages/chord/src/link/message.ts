// Messages (§22, R1, R4, 2b): the one `Message` type every link carries, defined as a schema and checked after every
// decode, and the codecs that turn it into bytes.

import { map, obj as openObj, type Schema } from "@earendil-works/pi-schema";
import type { Context } from "../context/index.ts";
import { arr, int, lit, obj, oneOf, opt, type Static, str, union, unknown } from "../contracts/index.ts";
import { validatorFor } from "../data/internal.ts";
import { chordMetrics } from "../telemetry.ts";
import type { Part } from "./part.ts";

/** A link-local id, chosen by its origin: a counter, unique per link, direction and origin while in use. */
const id = int({ min: 0 });

/**
 * Whose work a message is (decision "Relay flow control per origin"): a relay's number for one downstream link (and
 * the origin that link's messages carried), never reused on a link; absent for the sender's own work. Holds, calls,
 * windows and acks are keyed by (origin, id), and replies carry the origin of what they answer.
 */
const origin = int({ min: 1 });

/**
 * A name as an index into the hold's bound version: a member into the granted members' names of its kind, a granted
 * name into the version's ticks and the members they give (D149), each list sorted.
 */
const index = int({ min: 0 });

/** A hold's follow set (ERNDL-1242): followed members by index, and the set's number. */
const followSet = obj({ members: arr(index), n: id });

/** A followed member a state entry starts anew, with the number of the follow set that started it. */
const freshMember = obj({ member: index, n: id });

/** An error that may come from plugin code: a ChordError's JSON (checked by L1), or a plugin's code and message. */
const wireError = union([
	obj({ kind: lit("chord"), error: unknown() }),
	obj({ kind: lit("plugin"), code: str(), message: str(), details: opt(unknown()) }),
]);

/** The members of a hold that failed with this message (W1). */
const failed = arr(obj({ member: index, error: wireError }));

/** A part's envelope: the codec built it, so any value passes (its content is the owner's to parse). */
const part = unknown() as Schema<Part>;

/**
 * The byte segments of a payload part whose method's schema has a `bytes()` leaf, referenced from its JSON by
 * `{"$bytes": i}`; absent for every other payload. Built by the codec, like the part.
 */
const segments = opt(unknown() as Schema<readonly Uint8Array[]>);

/**
 * The longest name a message carries (a type's, a host kind's): a relay records them in its spans unparsed, so a peer
 * cannot hand it an unbounded string (slice 9 review M1).
 */
export const NAME_LENGTH = 256;

/** A type's or a host kind's name. */
const name = str({ max: NAME_LENGTH });

/** An address as a hold names it: its host kind and params, checked against the kind where it is routed. */
const address = obj({ kind: name, params: unknown() });

/** Whom a hold acts for, on the `hold` and in a later `principal`: JSON with a `kind`, honoured only on a parent link. */
const principal = openObj({ kind: str() }, { open: true });

/** A uuidv7 as text. */
const incarnation = str({ pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$" });

/** The most keys a trace carrier has, and the longest key or value (R5). */
export const CARRIER = { keys: 8, length: 256 } as const;

/**
 * The caller's trace carrier on a `hold` or `call` (R5, slice 9): an adapter's opaque string record, bounded, of
 * printable ASCII only (keys without spaces), as W3C's headers and Chord's adapters are; anything else fails this schema
 * as any malformed header does, so no control character becomes a stored trace or span id (review M2). The provider
 * extracts it with its own adapter (absent or unknown: the adapter's root).
 */
const trace = opt({
	...map(str({ max: CARRIER.length, pattern: "^[\\x20-\\x7e]*$" })),
	propertyNames: { maxLength: CARRIER.length, pattern: "^[\\x21-\\x7e]+$" },
	maxProperties: CARRIER.keys,
} as Schema<Record<string, string>>);

/** The longest activation chain a hold carries (Q5): a longer one keeps its last entries. */
export const CHAIN = 32;

/** A `retry`'s hop budget as the first host sends it (dependency model §3.7, audit A5): one less per host after it. */
export const RETRY_HOPS = 16;

/** The kinds of a `failed` message's cause, in their codes' order (the binary codec's byte, the text codec's letter). */
export const CAUSE_KINDS: ["transient", "broken", "waiting", "denied"] = ["transient", "broken", "waiting", "denied"];

/** The protocol's messages, one tagged union. Parts are opaque here (the owners parse them). */
const MESSAGE = union([
	// `calls`: how many concurrent calls of one origin this side accepts (the call window); absent: no window (a link
	// this side was given as trusted, decision "Call windows only for untrusted links").
	obj({ kind: lit("hello"), protocol: int({ min: 0 }), incarnation, calls: opt(int({ min: 1 })) }),
	obj({
		kind: lit("hold"),
		origin: opt(origin),
		hold: id,
		type: name,
		version: int({ min: 1 }),
		fingerprint: str({ pattern: "^[0-9a-f]{16}$" }),
		params: part,
		// The address the caller computed with the type's `hostAddress`: it routes the hold.
		address,
		// Whom the hold acts for and the origin's incarnation; read only on a parent link.
		principal: opt(principal),
		incarnation: opt(incarnation),
		// The instance ids of the activations waiting for this hold (Q5); read only on a trusted link.
		chain: opt(arr(incarnation, { max: CHAIN })),
		// The decoded limit per part of the link the hold was admitted on (Q2); read only on a parent link.
		limit: opt(int({ min: 0 })),
		trace,
		// The followed members its consumer follows (ERNDL-1242), as indexes into the version's sorted state members
		// (grantable ones included), and the number its consumer gave that set (`follow`); absent: none, number 0.
		follows: opt(followSet),
		// A relay holding again a downstream hold that had its first `bound` (decision "Answers go past the window"):
		// its binding is a rebinding, a push under the window, not an answer.
		rebind: opt(lit(true)),
	}),
	// The followed members a hold's consumer follows now (ERNDL-1242), the whole set as `hold.follows` names it, and its
	// number `n` (one more than the hold's previous set): sent a microtask after it changed, when it differs from the
	// last one sent. Control: outside the window. Relays forward it.
	obj({ kind: lit("follow"), origin: opt(origin), hold: id, members: arr(index), n: id }),
	obj({ kind: lit("release"), origin: opt(origin), hold: id }),
	obj({
		kind: lit("call"),
		origin: opt(origin),
		call: id,
		hold: id,
		method: index,
		args: opt(part),
		segments,
		trace,
		// Old work of a reload (decision "Reload restarts every affected object"): honoured only from a trusted link.
		old: opt(lit(true)),
	}),
	obj({ kind: lit("abort"), origin: opt(origin), call: id }),
	// Asks the provider for an attempt of a failed hold's object now (`ref.retry()`); `hops` is its budget: the host
	// there passes it on to its remote dependencies with one less, never at 0, so a waiting ring of hosts stops. Relays
	// forward it as it is.
	obj({ kind: lit("retry"), origin: opt(origin), hold: id, hops: int({ min: 1, max: RETRY_HOPS }) }),
	// Binds several holds at once (first bindings, re-holds), applied in one batch.
	obj({
		kind: lit("bound"),
		origin: opt(origin),
		// `granted`: the names its admission granted (slice 15 §1.4), as indexes into the version's sorted grants;
		// `follows`: the number of the last follow set the provider applied before the snapshot (ERNDL-1242: a followed
		// member a later set started is not the consumer's in it); absent: 0.
		holds: arr(
			obj({
				hold: id,
				granted: arr(index),
				members: arr(obj({ member: index, value: part })),
				failed,
				follows: opt(id),
			}),
		),
	}),
	obj({
		kind: lit("state"),
		origin: opt(origin),
		// `retired`: the members whose document was retired since the hold's last message (decision "One retirement
		// mechanism"); a `bound` snapshot carries no flag. `fresh`: the followed members this entry starts anew, each with
		// the number of the follow set that started it (ERNDL-1242: their encoder starts here, their ops or failure from
		// here on are the consumer's if it started the member with that set; it drops what came before).
		holds: arr(
			obj({
				hold: id,
				members: arr(obj({ member: index, ops: part })),
				failed,
				retired: arr(index),
				fresh: arr(freshMember),
			}),
		),
	}),
	// One per applied `bound` or `state` message of its origin (the window); with `events`, none of those: the number of
	// `event` messages of the origin consumed since the last such ack (the event window, decision "Events:
	// fire-and-forget members").
	obj({ kind: lit("ack"), origin: opt(origin), events: opt(int({ min: 1 })) }),
	// A relay's downstream link closed: the origin's holds are released and its calls aborted.
	obj({ kind: lit("closed"), origin }),
	// A revocation from the parent, applied with this host's own `revokedBy` (no origin).
	obj({ kind: lit("revoke"), revocation: unknown() }),
	// From the parent: those holds of the origin act for `principal` from now on (design §4, "Principal updates"); from
	// anyone else it is ignored.
	obj({ kind: lit("principal"), origin: opt(origin), holds: arr(id), principal }),
	obj({ kind: lit("ping") }),
	obj({ kind: lit("pong") }),
	obj({
		kind: lit("failed"),
		origin: opt(origin),
		hold: id,
		// A failure cause's error in the wire error format (a ChordError, checked by L1's envelope check, or a plugin's).
		// `waiting`: not the object's fault (no provider, no fitting version, a dependency failed); an event wakes it.
		cause: obj({ kind: oneOf(...CAUSE_KINDS), error: wireError }),
		// The rest of the object's backoff window in milliseconds: when it retries by itself (absent: broken, waiting).
		retryIn: opt(int({ min: 0 })),
	}),
	// The failed object of a hold started a new attempt.
	obj({ kind: lit("loading"), origin: opt(origin), hold: id }),
	obj({ kind: lit("result"), origin: opt(origin), call: id, value: opt(part), segments }),
	obj({ kind: lit("error"), origin: opt(origin), call: id, error: wireError }),
	obj({ kind: lit("gone"), origin: opt(origin), hold: id, error: wireError }),
	// Events of bound holds (decision "Events: fire-and-forget members"): `member` an index into the binding's event
	// members, `at` the emitting host's `Date.now()` at the emit, `value` a part; one message per flush per link and
	// origin, possibly without entries (a relay forwards what is left after filtering).
	obj({
		kind: lit("event"),
		origin: opt(origin),
		events: arr(obj({ hold: id, member: index, at: int({ min: 0 }), value: part })),
	}),
]);

/**
 * A protocol message. `args` absent: a method without arguments; `value` absent: `null`. A `state` entry's `retired`
 * and `fresh` lists are read-only (the schema's type is mutable): entries without any share `NO_RETIRED`, `NO_FRESH`.
 */
export type Message =
	| Exclude<WireMessage, WireState>
	| (Omit<WireState, "holds"> & { readonly holds: readonly StateEntry[] });

type WireMessage = Static<typeof MESSAGE>;

type WireState = Extract<WireMessage, { readonly kind: "state" }>;

/** An error as it crosses a link. */
export type WireError = Static<typeof wireError>;

/** A message that may carry an origin (every kind but `hello`, `revoke`, `ping` and `pong`). */
export type OriginMessage = Exclude<Message, { readonly kind: "hello" | "revoke" | "ping" | "pong" }>;

/** A message for a provider side: the direction from the consumer (`closed` is the link's). */
export type ProviderMessage = Extract<
	Message,
	{ readonly kind: "hold" | "follow" | "release" | "call" | "abort" | "retry" | "ack" | "principal" }
>;

/** A message for a consumer side: the direction from the provider. */
export type ConsumerMessage = Extract<
	Message,
	{ readonly kind: "bound" | "state" | "failed" | "loading" | "result" | "error" | "gone" | "event" }
>;

/** One entry of an `event` message. */
export type WireEvent = Extract<Message, { readonly kind: "event" }>["events"][number];

/** One hold's entry of a `bound` message. */
export type BoundEntry = Extract<Message, { readonly kind: "bound" }>["holds"][number];

/** One hold's entry of a `state` message. */
export type StateEntry = Omit<WireState["holds"][number], "retired" | "fresh"> & {
	readonly retired: readonly number[];
	readonly fresh: readonly FreshMember[];
};

/** A followed member a state entry starts anew, and the number of the follow set that started it (ERNDL-1242). */
export type FreshMember = { readonly member: number; readonly n: number };

/** The followed members a hold's consumer follows and the number it gave that set (`hold.follows`, ERNDL-1242). */
export type FollowSet = Static<typeof followSet>;

/** No follow set: a hold whose consumer follows nothing yet (number 0), shared; never written. */
export const NO_FOLLOW_SET: FollowSet = { members: [], n: 0 };

/** The `retired` list of a state entry without retirements, shared (no allocation per message). */
export const NO_RETIRED: readonly number[] = [];

/** The `fresh` list of a state entry that starts no member anew, shared (no allocation per message). */
export const NO_FRESH: readonly FreshMember[] = [];

/** An address as a `hold` carries it. */
export type WireAddress = Static<typeof address>;

/** A member of a hold that failed, by index, as `bound` and `state` list it. */
export type FailedMember = Static<typeof failed>[number];

/** How a link turns messages into bytes and back; both ends of a link use the same one. */
export interface Codec {
	readonly name: string;
	encode(message: Message): Uint8Array;
	/** Throws on bytes that are no message of this codec (a protocol error); the envelope is checked afterwards. */
	decode(bytes: Uint8Array): Message;
}

const MESSAGE_SCHEMA = { schema: MESSAGE };

/**
 * Checks a decoded message's envelope with the compiled schema (the wire is a trust boundary, after any codec): kinds,
 * ids and indexes, lists and error shapes; not the parts. Throws on a mismatch (a protocol error). Counted in
 * `chord.link.checks`.
 */
export function checkMessage(message: unknown, context: Context): Message {
	chordMetrics(context.telemetry.metrics).counter("chord.link.checks").add(1);
	if (!validatorFor(MESSAGE_SCHEMA, context).check(message)) throw new Error("message: fails the message schema");
	// The check above establishes the type.
	return message as Message;
}

/** The origin a message carries; none for the kinds that never carry one (`hello`, `revoke`, `ping`, `pong`). */
export function originOf(message: Message): number | undefined {
	switch (message.kind) {
		case "hello":
		case "revoke":
		case "ping":
		case "pong":
			return undefined;
		default:
			return message.origin;
	}
}
