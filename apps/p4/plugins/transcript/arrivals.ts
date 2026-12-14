// Which tool calls ended while a transcript watched (target §18, `ToolCard.arrived`): a call of a tool the cards ask
// about, in a top-level call the transcript saw running (its live slot not done yet), that ends without error is told
// to its tool's card once. A top-level call ends with its result entry (its error flag). A script's calls take
// milliseconds, so the transcript may never see one run (the live slices keep only a frame's newest state, and Durable
// commits progress at its own pace): each is told when it first shows ended (its slot's summary), or, when it never
// showed, by its line in its script's result (`details.calls`, its arguments a cut text), with its last details seen,
// if any. What had ended when the transcript came is never told: a top-level call already over, and the calls of a
// script running then that had ended by then (a reload during a script reopens nothing). What it keeps is bounded by the calls running now: a top-level call is dropped once its result came or its
// slot went.

import type { JsonObject, JsonValue, SessionId } from "@earendil-works/p4/v1";
import type { EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { CODEMODE_TOOL } from "./cards.ts";
import type { ArrivedCall } from "./contract.web.ts";
import type { LiveNestedSlot, LiveSlot } from "./live-store.ts";
import type { CallRef } from "./rows.ts";

/** A top-level call seen running: its tool, its last details, and its calls told or seen so far (a script's). */
type Watched = {
	readonly name: string;
	readonly details: JsonValue | undefined;
	/** Its calls told already, by call id. */
	readonly told: Set<string>;
	/** Its calls seen running, by call id: their last arguments and details. */
	readonly running: Map<string, { readonly args: JsonObject; readonly details: JsonValue | undefined }>;
};

/** Tracks one conversation's running calls and tells each one that ends (see the file's head). */
export class Arrivals {
	readonly #session: SessionId;
	readonly #tell: (call: ArrivedCall) => void;
	readonly #wanted: (tool: string) => boolean;
	/** Top-level calls seen running, by call id. */
	readonly #watched = new Map<string, Watched>();
	/** The committed calls, by call id: whose turn a call is in. */
	#refs: ReadonlyMap<string, CallRef> = new Map();
	/** Whether the first live slots were read: what showed then was there when the transcript came. */
	#started = false;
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
			const watched = this.#watched.get(id);
			if (watched === undefined && slot.status !== "done") {
				// A script running when the transcript came: its calls ended by then ended before it, never told.
				const before = this.#started
					? []
					: (nested.get(id) ?? []).filter((each) => each.summary !== undefined).map((each) => each.callId);
				this.#watched.set(id, {
					name: slot.name,
					details: slot.details,
					told: new Set(before),
					running: new Map(),
				});
			} else if (watched !== undefined && slot.details !== watched.details)
				this.#watched.set(id, { ...watched, details: slot.details });
		}
		this.#started = true;
		// Its slot gone: its result came first (read in `items`), or it ended without one.
		for (const id of this.#watched.keys()) if (!slots.has(id)) this.#watched.delete(id);
		for (const [parent, group] of nested) {
			const watched = this.#watched.get(parent);
			if (watched === undefined) continue;
			for (const slot of group) if (this.#wanted(slot.name)) this.#nestedSlot(slot, parent, watched);
		}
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
		if (this.#watched.size === 0) return;
		for (const entry of fresh.toReversed()) if (entry.kind === "pi.tool-result") this.#result(entry);
	}

	/** A script's call's slot: kept while it runs, told once it shows ended without error. */
	#nestedSlot(slot: LiveNestedSlot, parent: string, watched: Watched): void {
		if (watched.told.has(slot.callId)) return;
		if (slot.summary === undefined) {
			watched.running.set(slot.callId, { args: slot.arguments, details: slot.details });
			return;
		}
		// Durable clears a slot's progress, its details too, as it ends it: the details last seen running stand in.
		const seen = watched.running.get(slot.callId);
		watched.told.add(slot.callId);
		watched.running.delete(slot.callId);
		if (!slot.summary.isError) this.#end(slot.name, slot.arguments, slot.details ?? seen?.details, parent);
	}

	/** Result entry `entry`: its call ends, and a script's calls not told yet end by its list. */
	#result(entry: EntryRecord): void {
		const message = entry.model?.[0] as ResultMessage | undefined;
		const id = message?.toolCallId;
		const watched = id === undefined ? undefined : this.#watched.get(id);
		if (message === undefined || id === undefined || watched === undefined) return;
		this.#watched.delete(id);
		if (this.#wanted(watched.name) && message.isError !== true)
			this.#end(watched.name, this.#refs.get(id)?.args ?? {}, message.details ?? watched.details, id);
		if (message.toolName !== CODEMODE_TOOL) return;
		// Code mode's result lists a script's calls in `details.calls` (its schema).
		for (const each of (message.details as { calls?: readonly ListedCall[] } | undefined)?.calls ?? []) {
			const callId = `${id}/c${each.id}`;
			if (each.status !== "ok" || watched.told.has(callId) || !this.#wanted(each.name)) continue;
			const seen = watched.running.get(callId);
			this.#end(each.name, seen?.args ?? argumentsOf(each.args), seen?.details, id);
		}
	}

	#end(name: string, args: JsonObject, details: JsonValue | undefined, topLevel: string): void {
		this.#tell({ name, session: this.#session, args, details, turn: this.#refs.get(topLevel)?.turn });
	}
}

/** A listed call's arguments from their cut text (a model's: a trust boundary); none when cut short. */
function argumentsOf(text: string): JsonObject {
	try {
		const value: unknown = JSON.parse(text);
		return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
	} catch {
		// Cut short (code mode keeps 200 characters): nothing to read.
		return {};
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
type ListedCall = { readonly id: number; readonly name: string; readonly args: string; readonly status: string };
