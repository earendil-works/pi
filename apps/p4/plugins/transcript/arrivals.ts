// Which tool calls ended while a transcript watched (target §18, `ToolCard.arrived`): a call seen running (a top-level
// call's live slot not done yet, a script's call's slot without its summary) that then ends without error is told to
// its tool's card once. A top-level call ends with its result entry (its error flag); a script's call with its slot's
// summary, or, when the script settled in the same moment (the live slices keep only the newest state of a frame),
// with its line in the script's result (`details.calls`), its details then the last ones seen. Calls already over when
// the transcript came were never seen running: a reload tells nothing. What it keeps is bounded by the calls running
// now: a call is dropped once it ended or its slot went without an end.

import type { JsonObject, JsonValue, SessionId } from "@earendil-works/p4/v1";
import type { EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { CODEMODE_TOOL } from "./cards.ts";
import type { ArrivedCall } from "./contract.web.ts";
import type { LiveNestedSlot, LiveSlot } from "./live-store.ts";
import type { CallRef } from "./rows.ts";

/**
 * A call seen running: its tool, its arguments (a top-level call's are its committed call's: `undefined` here), its
 * last details, and the top-level call it is in (itself, or its script).
 */
type Running = {
	readonly name: string;
	readonly args: JsonObject | undefined;
	readonly details: JsonValue | undefined;
	readonly topLevel: string;
};

/** Tracks one conversation's running calls and tells each one that ends (see the file's head). */
export class Arrivals {
	readonly #session: SessionId;
	readonly #tell: (call: ArrivedCall) => void;
	readonly #wanted: (tool: string) => boolean;
	/** Top-level calls seen running, by call id. */
	readonly #calls = new Map<string, Running>();
	/** Scripts' calls seen running, by call id. */
	readonly #nested = new Map<string, Running>();
	/** The committed calls, by call id: whose turn a call is in. */
	#refs: ReadonlyMap<string, CallRef> = new Map();
	/** The newest entry read: entries up to it were read once. */
	#newest: EntryRecord["id"] | undefined;

	/**
	 * Tells `tell` of each call of a tool `wanted` answers for (one whose card has `arrived`) that ended in
	 * `session`'s conversation.
	 */
	constructor(session: SessionId, wanted: (tool: string) => boolean, tell: (call: ArrivedCall) => void) {
		this.#session = session;
		this.#wanted = wanted;
		this.#tell = tell;
	}

	/** The committed calls now (the rows' `CallRef`s), for the turns. */
	refs(refs: ReadonlyMap<string, CallRef>): void {
		this.#refs = refs;
	}

	/** The live slots now: top-level ones by call id, scripts' by their script's call id. */
	live(slots: ReadonlyMap<string, LiveSlot>, nested: ReadonlyMap<string, readonly LiveNestedSlot[]>): void {
		for (const [id, slot] of slots) {
			if (slot.status !== "done" && !this.#calls.has(id) && this.#wanted(slot.name))
				this.#calls.set(id, { name: slot.name, args: undefined, details: slot.details, topLevel: id });
		}
		for (const id of this.#calls.keys()) if (!slots.has(id)) this.#calls.delete(id);
		const present = new Set<string>();
		for (const [parent, group] of nested) {
			for (const slot of group) {
				present.add(slot.callId);
				this.#nestedSlot(slot, parent);
			}
		}
		// Gone without a summary: kept for the script's result, which may come with the same view (read in `items`).
		for (const [id, call] of this.#nested) if (!present.has(id) && !slots.has(call.topLevel)) this.#nested.delete(id);
	}

	/** The transcript's items now: the entries newer than those read before end the calls whose results they are. */
	items(items: readonly TranscriptItem[]): void {
		const fresh: EntryRecord[] = [];
		for (let i = items.length - 1; i >= 0; i--) {
			const item = items[i]!;
			if (item.kind !== "entry") continue;
			if (this.#newest !== undefined && item.entry.id <= this.#newest) break;
			fresh.push(item.entry);
		}
		if (fresh.length === 0) return;
		this.#newest = fresh[0]!.id;
		if (this.#calls.size === 0 && this.#nested.size === 0) return;
		for (const entry of fresh.toReversed()) if (entry.kind === "pi.tool-result") this.#result(entry);
	}

	#nestedSlot(slot: LiveNestedSlot, parent: string): void {
		const seen = this.#nested.get(slot.callId);
		if (seen === undefined) {
			if (slot.summary !== undefined || !this.#wanted(slot.name)) return;
			const running = { name: slot.name, args: slot.arguments, details: slot.details, topLevel: parent };
			this.#nested.set(slot.callId, running);
			return;
		}
		if (slot.summary === undefined) {
			if (slot.details !== seen.details) this.#nested.set(slot.callId, { ...seen, details: slot.details });
			return;
		}
		this.#nested.delete(slot.callId);
		if (!slot.summary.isError) this.#end({ ...seen, details: slot.details ?? seen.details });
	}

	/** Result entry `entry`: its call ends, or its script's calls seen running end by its list. */
	#result(entry: EntryRecord): void {
		const message = entry.model?.[0] as ResultMessage | undefined;
		const id = message?.toolCallId;
		if (message === undefined || id === undefined) return;
		const call = this.#calls.get(id);
		if (call !== undefined) {
			this.#calls.delete(id);
			if (message.isError !== true) this.#end({ ...call, details: message.details ?? call.details });
		}
		if (message.toolName !== CODEMODE_TOOL) return;
		// Code mode's result lists a script's calls in `details.calls` (its schema).
		for (const each of (message.details as { calls?: readonly ListedCall[] } | undefined)?.calls ?? []) {
			const nestedId = `${id}/c${each.id}`;
			const seen = this.#nested.get(nestedId);
			if (seen === undefined) continue;
			this.#nested.delete(nestedId);
			if (each.status === "ok") this.#end(seen);
		}
	}

	#end(call: Running): void {
		this.#tell({
			name: call.name,
			session: this.#session,
			args: call.args ?? this.#refs.get(call.topLevel)?.args ?? {},
			details: call.details,
			turn: this.#refs.get(call.topLevel)?.turn,
		});
	}
}

/** A result entry's model message, as far as arrivals read it. */
type ResultMessage = {
	readonly toolCallId?: string;
	readonly toolName?: string;
	readonly isError?: boolean;
	readonly details?: JsonValue;
};

/** A script's call as code mode's result lists it, as far as arrivals read it. */
type ListedCall = { readonly id: number; readonly status: string };
