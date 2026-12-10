// A terminal's latest output for the agents' reads and waits: a bounded ring of raw bytes at absolute offsets since
// the program started (the machine's own offsets, so a read cursor stored before a restart still points at the same
// byte), with what fell out of it or never reached the server counted as skipped.

/** The last `capacity` bytes of a terminal's output, addressed by absolute offsets. */
export class OutputRing {
	readonly #buffer: Uint8Array;
	/** The absolute offset after the newest byte. */
	#end = 0;
	/** The absolute offset of the oldest byte kept. */
	#start = 0;

	constructor(capacity: number) {
		this.#buffer = new Uint8Array(capacity);
	}

	/** The offset after the newest byte. */
	get end(): number {
		return this.#end;
	}

	/** The offset of the oldest byte still kept. */
	get start(): number {
		return this.#start;
	}

	/** Appends `bytes` at the end; the oldest bytes go once it is full. */
	append(bytes: Uint8Array): void {
		const capacity = this.#buffer.length;
		// Only the newest `capacity` bytes of a large chunk can stay.
		const kept = bytes.length > capacity ? bytes.subarray(bytes.length - capacity) : bytes;
		const at = (this.#end + bytes.length - kept.length) % capacity;
		const first = Math.min(kept.length, capacity - at);
		this.#buffer.set(kept.subarray(0, first), at);
		if (first < kept.length) this.#buffer.set(kept.subarray(first), 0);
		this.#end += bytes.length;
		this.#start = Math.max(this.#start, this.#end - capacity);
	}

	/** Moves the end forward to `offset` without bytes (output the server never got): everything before is gone. */
	skipTo(offset: number): void {
		if (offset <= this.#end) return;
		this.#end = offset;
		this.#start = offset;
	}

	/** The bytes from `from` to the end; `skipped` counts those after `from` the ring no longer has. */
	since(from: number): { readonly bytes: Uint8Array; readonly skipped: number } {
		const begin = Math.min(Math.max(from, this.#start), this.#end);
		const skipped = Math.max(0, this.#start - from);
		const length = this.#end - begin;
		const capacity = this.#buffer.length;
		const at = begin % capacity;
		const bytes = new Uint8Array(length);
		const first = Math.min(length, capacity - at);
		bytes.set(this.#buffer.subarray(at, at + first));
		if (first < length) bytes.set(this.#buffer.subarray(0, length - first), first);
		return { bytes, skipped };
	}
}
