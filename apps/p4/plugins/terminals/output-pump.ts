// What the attach socket delivered, parsed into the page's terminal in time slices: up to `OUTPUT_BUDGET_MS` of the
// main thread per animation frame, then drawn in the same frame. Parsing everything as it arrived starved drawing
// during a flood (`find /`): the screen changed only when the main thread found a gap. A snapshot is parsed in the same
// slices (a large screen and its scrollback would block the page otherwise): its terminal made anew first (`reset`), its
// bytes in slices, its end told last (`restored`). Acknowledgements follow parsing, each byte once, so the server slows
// down for a busy page. A snapshot and another viewer's resize keep their place in the stream.

/** One thing the socket delivered, in order. */
export type Delivered =
	| { readonly kind: "bytes"; readonly bytes: Uint8Array }
	/** The screen as it is: the terminal starts over at this size with these bytes. */
	| { readonly kind: "snapshot"; readonly cols: number; readonly rows: number; readonly bytes: Uint8Array }
	/** The terminal's size changed (another viewer, the agent, or this page's own resize coming back). */
	| { readonly kind: "size"; readonly cols: number; readonly rows: number };

/**
 * One step the pump applies, in order: output, a resize, or a snapshot's parts: its terminal made anew at its size
 * (`reset`), its bytes (as output, in slices), then its end (`restored`: the screen is whole now).
 */
export type Applied =
	| { readonly kind: "bytes"; readonly bytes: Uint8Array }
	| { readonly kind: "reset"; readonly cols: number; readonly rows: number }
	| { readonly kind: "restored" }
	| { readonly kind: "size"; readonly cols: number; readonly rows: number };

/** What the pump parses into. */
export type PumpTarget = {
	/** Whether the terminal can take output now (libghostty loaded); the pump waits until `resume`. */
	readonly ready: () => boolean;
	readonly apply: (applied: Applied) => void;
	/** `bytes` of output were parsed (to acknowledge) and the screen is to be drawn now. */
	readonly parsed: (bytes: number) => void;
};

/** Main-thread time per animation frame for parsing output. */
const OUTPUT_BUDGET_MS = 8;

/** The largest piece of output parsed at once. */
const OUTPUT_SLICE_BYTES = 64 * 1024;

/** A snapshot's end: one value. */
const RESTORED: Applied = { kind: "restored" };

/** A queue of delivered output, parsed into `target` frame by frame. */
export class OutputPump {
	readonly #target: PumpTarget;
	#queue: Applied[] = [];
	#frame = 0;

	constructor(target: PumpTarget) {
		this.#target = target;
	}

	/** Queues `delivered` (a snapshot as its parts); it is parsed from the next frame on. */
	push(delivered: Delivered): void {
		if (delivered.kind === "snapshot") {
			const { cols, rows, bytes } = delivered;
			this.#queue.push({ kind: "reset", cols, rows }, { kind: "bytes", bytes }, RESTORED);
		} else this.#queue.push(delivered);
		this.resume();
	}

	/** Drops what is queued (a snapshot or a new socket replaces it), answering the bytes dropped. */
	drop(): number {
		let bytes = 0;
		for (const applied of this.#queue) if (applied.kind === "bytes") bytes += applied.bytes.length;
		this.#queue = [];
		return bytes;
	}

	/** Parses at the next frame, if anything is queued (after the terminal became ready). */
	resume(): void {
		if (this.#frame !== 0 || this.#queue.length === 0) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.#parse();
		});
	}

	/** Stops parsing. */
	stop(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#queue = [];
	}

	/** Parses for up to `OUTPUT_BUDGET_MS`, tells the target, and goes on next frame while output is queued. */
	#parse(): void {
		if (!this.#target.ready()) return;
		const deadline = performance.now() + OUTPUT_BUDGET_MS;
		let parsed = 0;
		while (this.#queue.length > 0 && performance.now() < deadline) {
			const next = this.#queue[0]!;
			if (next.kind === "bytes" && next.bytes.length > OUTPUT_SLICE_BYTES) {
				this.#queue[0] = { kind: "bytes", bytes: next.bytes.subarray(OUTPUT_SLICE_BYTES) };
				this.#target.apply({ kind: "bytes", bytes: next.bytes.subarray(0, OUTPUT_SLICE_BYTES) });
				parsed += OUTPUT_SLICE_BYTES;
				continue;
			}
			this.#queue.shift();
			this.#target.apply(next);
			if (next.kind === "bytes") parsed += next.bytes.length;
		}
		this.#target.parsed(parsed);
		this.resume();
	}
}
