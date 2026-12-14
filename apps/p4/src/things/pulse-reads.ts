// A value read from the store again at each pulse of the World's (`MovePreview`'s report, `move-preview.ts`;
// `HasWorkspaceOfKind`, `things-object.ts`): what the World can't keep itself (a read under a transaction, plugins'
// contributions, archived lines), kept live by a pulse the World raises at each change that can touch it (`world.ts`,
// `#tellPulse`). The value is read when it is attached and again after each pulse, one read out at a time. A read a
// pulse came during answers a moment already past (a report's losses read before the change, its plugins' choices
// after it), so its answer, a value or a failure, is dropped and the value read again: only a read no pulse overtook is
// told, so a value is never a mix of two moments. A value the same as the last one told (`sameValue`) is not told
// again; after a failure the next value always is. Few are held at once (an open move dialog, a new Pi's onboarding).

import type { Context, FollowAttachment, FollowObserver, JsonValue } from "@earendil-works/p4/v1";
import { sameValue } from "./world-rows.ts";

/**
 * Attaches `observer` to the value `read` reads, now and again at each pulse `attachPulse` attaches (see the file's
 * head); `undefined` when the pulse can't attach (the World ended: `attachToWorld` waits for the next). A first read
 * that fails with no pulse during it fails the attachment.
 */
export async function attachPulsed<T extends JsonValue>(
	attachPulse: (pulses: FollowObserver<unknown>) => Promise<FollowAttachment<unknown> | undefined>,
	read: (context: Context) => Promise<T>,
	observer: FollowObserver<unknown>,
	context: Context,
): Promise<FollowAttachment<T> | undefined> {
	const reads = new PulsedReads(read, observer, context);
	const pulse = await attachPulse(reads.pulses);
	if (pulse === undefined) return undefined;
	try {
		const value = await reads.first();
		return {
			value,
			detach: () => {
				reads.stop();
				pulse.detach();
			},
		};
	} catch (error) {
		reads.stop();
		pulse.detach();
		throw error;
	}
}

/** A pulsed value's reads (see the file's head), each answer told to `observer` unless stopped. */
class PulsedReads<T extends JsonValue> {
	readonly #read: (context: Context) => Promise<T>;
	readonly #observer: FollowObserver<unknown>;
	readonly #context: Context;
	/** Whether a read is out: the first counts from the start, so a pulse before it overtakes it. */
	#reading = true;
	/** Whether a pulse came while the read out was out: its answer is past, and the value is read again. */
	#overtaken = false;
	/** The last value told (`undefined`: a failure was told last). */
	#told: { readonly value: T } | undefined;
	#stopped = false;
	/** What the World's pulse tells: each call is a change that can touch the value; its end is the value's. */
	readonly pulses: FollowObserver<unknown> = {
		advance: () => {
			this.#pulse();
		},
		end: (end) => {
			if (!this.#stopped) this.#observer.end(end);
		},
	};

	constructor(read: (context: Context) => Promise<T>, observer: FollowObserver<unknown>, context: Context) {
		this.#read = read;
		this.#observer = observer;
		this.#context = context;
	}

	/** The first value: read again until no pulse overtook the read; rejects with a failure no pulse overtook. */
	async first(): Promise<T> {
		for (;;) {
			this.#overtaken = false;
			let value: T;
			try {
				value = await this.#read(this.#context);
			} catch (error) {
				if (this.#overtaken) continue;
				this.#reading = false;
				throw error;
			}
			if (this.#overtaken) continue;
			this.#reading = false;
			this.#told = { value };
			return value;
		}
	}

	/** Stops telling: the follow detached. */
	stop(): void {
		this.#stopped = true;
	}

	/**
	 * A pulse: the read out is overtaken, or else a read starts on the next microtask (a pulse comes inside a commit,
	 * where no transaction runs) unless the follow detached meanwhile.
	 */
	#pulse(): void {
		if (this.#stopped) return;
		if (this.#reading) {
			this.#overtaken = true;
			return;
		}
		this.#reading = true;
		queueMicrotask(() => {
			if (!this.#stopped) void this.#readAgain();
		});
	}

	/** Reads the value again until no pulse overtook the read, and tells its answer unless it is the one told last. */
	async #readAgain(): Promise<void> {
		for (;;) {
			this.#overtaken = false;
			let value: T;
			try {
				value = await this.#read(this.#context);
			} catch (error) {
				if (this.#stopped) return;
				if (this.#overtaken) continue;
				this.#reading = false;
				this.#told = undefined;
				this.#observer.advance({ kind: "failed", error }, this.#context);
				return;
			}
			if (this.#stopped) return;
			if (this.#overtaken) continue;
			this.#reading = false;
			if (this.#told !== undefined && sameValue(this.#told.value, value)) return;
			this.#told = { value };
			this.#observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, this.#context);
			return;
		}
	}
}
