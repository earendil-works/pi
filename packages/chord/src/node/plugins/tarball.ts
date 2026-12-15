// How many bytes a gzipped tarball's entries hold extracted (what npm reports as a package's `unpackedSize`), read from
// its tar headers as the archive streams through gunzip, nothing extracted and no entry's data kept: an install bounds
// a package with it before extracting it.

import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import type { Context } from "../../context/index.ts";

/**
 * The bytes the entries of the gzipped tarball `file` hold extracted, summed from their headers; past `max` it stops
 * reading and answers the sum so far (more than `max`). Rejects when the archive isn't a tar archive (a header whose
 * checksum doesn't match: also one whose entries it can't follow), and when the context aborts.
 */
export async function unpackedSize(file: string, max: number, context: Context): Promise<number> {
	const stream = createReadStream(file).pipe(createGunzip());
	const reader = new HeaderReader(max);
	try {
		for await (const chunk of stream) {
			context.abortSignal?.throwIfAborted();
			if (reader.take(chunk as Buffer)) break;
		}
		return reader.total;
	} finally {
		stream.destroy();
	}
}

/** A tar block: a header, or a unit of an entry's data. */
const BLOCK = 512;

/** Entry types whose data describes the next entry (pax and GNU long names), not a file's bytes. */
const METADATA_TYPES = new Set(["x", "g", "L", "K"]);

/** Reads tar headers from a stream of blocks, skipping each entry's data, summing the sizes of the entries. */
class HeaderReader {
	readonly #max: number;
	/** The bytes of a header read so far. */
	#header = Buffer.alloc(0);
	/** The data (and padding) bytes still to skip. */
	#skip = 0;
	total = 0;

	constructor(max: number) {
		this.#max = max;
	}

	/** Takes `chunk`; answers whether reading is done (the end marker, or the sum past the bound). */
	take(chunk: Buffer): boolean {
		let at = 0;
		while (at < chunk.length) {
			if (this.#skip > 0) {
				const skipped = Math.min(this.#skip, chunk.length - at);
				this.#skip -= skipped;
				at += skipped;
				continue;
			}
			const need = BLOCK - this.#header.length;
			this.#header = Buffer.concat([this.#header, chunk.subarray(at, at + need)]);
			at += Math.min(need, chunk.length - at);
			if (this.#header.length < BLOCK) return false;
			const header = this.#header;
			this.#header = Buffer.alloc(0);
			if (header.every((byte) => byte === 0)) return true;
			const size = entrySize(header);
			if (!METADATA_TYPES.has(String.fromCharCode(header[156] ?? 0))) this.total += size;
			if (this.total > this.#max) return true;
			this.#skip = Math.ceil(size / BLOCK) * BLOCK;
		}
		return false;
	}
}

/**
 * The data size a tar header gives, its checksum checked: octal, or base-256 (a size past 8 GiB) answered as infinite.
 * Throws for a header that isn't one.
 */
function entrySize(header: Buffer): number {
	let sum = 0;
	for (let index = 0; index < BLOCK; index++) sum += index >= 148 && index < 156 ? 0x20 : (header[index] ?? 0);
	if (sum !== octal(header.subarray(148, 156))) throw new Error("the packed package is not a tar archive");
	if (((header[124] ?? 0) & 0x80) !== 0) return Number.POSITIVE_INFINITY;
	return octal(header.subarray(124, 136));
}

/** An octal field's value (NUL- or space-terminated). */
function octal(field: Buffer): number {
	const text = field
		.toString("latin1")
		.replace(/[\0 ]+$/, "")
		.trim();
	return text === "" ? 0 : Number.parseInt(text, 8);
}
