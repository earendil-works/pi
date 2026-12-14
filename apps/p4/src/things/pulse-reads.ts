// A value read from the store again at each pulse of the World's (`MovePreview`'s report, `move-preview.ts`;
// `WorkspaceOfKind`, `things-object.ts`): what the World can't keep itself (a read under a transaction, plugins'
// contributions, archived lines), kept live by a pulse the World raises at each change that can touch it. The value
// is read when it is attached and again after each pulse; one read is out at a time, and pulses meanwhile fold into
// one more read after it, whose answer is told: a failed read as the member's failure (Chord keeps the last value
// until the next one). Few are held at once (an open move dialog, a new Pi's onboarding).

import type { Context, FollowAttachment, FollowObserver, JsonValue } from "@earendil-works/p4/v1";

/**
 * Attaches `observer` to the value `read` reads, now and again at each pulse `attachPulse` attaches (see the file's
 * head); `undefined` when the pulse can't attach (the World ended: `attachToWorld` waits for the next).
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

/**
 * A pulsed value's reads: the first at its start, then one at each pulse, one out at a time (pulses meanwhile fold into
 * one more read after it), each answer told to `observer` unless stopped.
 */
class PulsedReads<T extends JsonValue> {
	readonly #read: (context: Context) => Promise<T>;
	readonly #observer: FollowObserver<unknown>;
	readonly #context: Context;
	/** Whether a read is out: the first counts from the start, so a pulse before it folds into one more after it. */
	#reading = true;
	/** Whether a pulse came while a read was out: one more read after it. */
	#again = false;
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

	/** The first value, read at the start; a pulse that came meanwhile reads again after it. */
	async first(): Promise<T> {
		let value: T;
		try {
			value = await this.#read(this.#context);
		} finally {
			this.#reading = false;
		}
		if (this.#again) {
			this.#reading = true;
			void this.#readAgain();
		}
		return value;
	}

	/** Stops telling: the follow detached. */
	stop(): void {
		this.#stopped = true;
	}

	/**
	 * A pulse: a read on the next microtask (a pulse comes inside a commit, where no transaction runs), or one more after
	 * the read out.
	 */
	#pulse(): void {
		if (this.#stopped) return;
		if (this.#reading) {
			this.#again = true;
			return;
		}
		this.#reading = true;
		queueMicrotask(() => void this.#readAgain());
	}

	/** Reads the value again, and again while pulses came during a read; tells each answer. */
	async #readAgain(): Promise<void> {
		do {
			this.#again = false;
			let value: T;
			try {
				value = await this.#read(this.#context);
			} catch (error) {
				if (this.#stopped) return;
				this.#observer.advance({ kind: "failed", error }, this.#context);
				continue;
			}
			if (this.#stopped) return;
			this.#observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, this.#context);
		} while (this.#again);
		this.#reading = false;
	}
}
