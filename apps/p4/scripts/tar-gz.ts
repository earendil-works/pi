// A gzip'd tar archive whose bytes depend only on its entries (docs/install.md "The pieces": a file name on dl never
// comes back with other bytes, and CI sends every piece of each build again): entries in byte order of their paths,
// every time stamp one fixed instant, owner and group 0 without names, modes 755 or 644, a link as a link. ustar
// headers, with a pax header for a path ustar can't hold. Written here, not by the system's `tar`: GNU tar and bsdtar
// write different bytes, and bsdtar can't fix the order or the times.

import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";

/** An entry of an archive: a folder, a file (its bytes read from `source` when written) or a relative link. */
export type TarEntry =
	| { readonly kind: "folder"; readonly path: string }
	| { readonly kind: "file"; readonly path: string; readonly source: string; readonly executable: boolean }
	| { readonly kind: "link"; readonly path: string; readonly target: string };

/** A written archive: its size in bytes and its SHA-256 (hex). */
export type Written = { readonly size: number; readonly sha256: string };

/**
 * Writes `entries` as a gzip'd tar archive to `file`; `check` sees each file's bytes before they are written and
 * throws to refuse it, which leaves no file.
 */
export async function writeTarGz(
	file: string,
	entries: readonly TarEntry[],
	check: (entry: TarEntry, bytes: Buffer) => void = () => {},
): Promise<Written> {
	const sorted = [...entries].sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
	const hash = createHash("sha256");
	let size = 0;
	const gzip = createGzip({ level: 9 });
	gzip.on("data", (chunk: Buffer) => {
		hash.update(chunk);
		size += chunk.length;
	});
	try {
		await pipeline(Readable.from(tarBlocks(sorted, check)), gzip, createWriteStream(file));
	} catch (error) {
		// No part of an archive stays: a refused one is no piece.
		await rm(file, { force: true });
		throw error;
	}
	return { size, sha256: hash.digest("hex") };
}

/** One fixed instant for every entry, 2026-01-01T00:00:00Z: not 0, which GNU tar warns about as implausibly old. */
const MTIME = Date.UTC(2026, 0, 1) / 1000;

/** The blocks of the archive of `entries`, in their order, ending with the two empty blocks. */
async function* tarBlocks(
	entries: readonly TarEntry[],
	check: (entry: TarEntry, bytes: Buffer) => void,
): AsyncGenerator<Buffer> {
	for (const entry of entries) {
		switch (entry.kind) {
			case "folder":
				yield* headers(`${entry.path}/`, "5", 0o755, 0, "");
				break;
			case "link":
				yield* headers(entry.path, "2", 0o777, 0, entry.target);
				break;
			case "file": {
				const bytes = await readFile(entry.source);
				check(entry, bytes);
				yield* headers(entry.path, "0", entry.executable ? 0o755 : 0o644, bytes.length, "");
				yield bytes;
				const padding = (BLOCK - (bytes.length % BLOCK)) % BLOCK;
				if (padding > 0) yield Buffer.alloc(padding);
				break;
			}
		}
	}
	yield Buffer.alloc(2 * BLOCK);
}

/** A tar block's size. */
const BLOCK = 512;

/**
 * An entry's header: one ustar header, after a pax header carrying the path or the link's target when ustar's fields
 * can't hold it.
 */
function* headers(path: string, type: string, mode: number, size: number, target: string): Generator<Buffer> {
	const split = ustarPath(path);
	const long = Buffer.byteLength(target) > 100;
	if (split === undefined || long) {
		const records = [
			...(split === undefined ? [paxRecord("path", path)] : []),
			...(long ? [paxRecord("linkpath", target)] : []),
		];
		const body = Buffer.from(records.join(""));
		yield header({ name: "././@PaxHeader", prefix: "" }, "x", 0o644, body.length, "");
		yield body;
		const padding = (BLOCK - (body.length % BLOCK)) % BLOCK;
		if (padding > 0) yield Buffer.alloc(padding);
	}
	yield header(split ?? { name: path.slice(-100), prefix: "" }, type, mode, size, long ? "" : target);
}

/** A pax record, `<length> <key>=<value>\n`, whose length counts its own digits. */
function paxRecord(key: string, value: string): string {
	const rest = ` ${key}=${value}\n`;
	let length = Buffer.byteLength(rest);
	while (String(length).length + Buffer.byteLength(rest) !== length)
		length = String(length).length + Buffer.byteLength(rest);
	return `${length}${rest}`;
}

/** `path` as ustar's name (100 bytes) and prefix (155 bytes, split at a `/`); `undefined` when it doesn't fit. */
function ustarPath(path: string): { readonly name: string; readonly prefix: string } | undefined {
	if (Buffer.byteLength(path) <= 100) return { name: path, prefix: "" };
	for (let at = path.indexOf("/"); at !== -1; at = path.indexOf("/", at + 1)) {
		const prefix = path.slice(0, at);
		const name = path.slice(at + 1);
		if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(name) <= 100 && name !== "") return { name, prefix };
	}
	return undefined;
}

/** A ustar header block. */
function header(
	path: { readonly name: string; readonly prefix: string },
	type: string,
	mode: number,
	size: number,
	target: string,
): Buffer {
	const block = Buffer.alloc(BLOCK);
	block.write(path.name, 0, 100);
	octal(block, mode, 100, 8);
	octal(block, 0, 108, 8);
	octal(block, 0, 116, 8);
	octal(block, size, 124, 12);
	octal(block, MTIME, 136, 12);
	block.write(type, 156, 1);
	block.write(target, 157, 100);
	block.write("ustar\0", 257, 6);
	block.write("00", 263, 2);
	octal(block, 0, 329, 8);
	octal(block, 0, 337, 8);
	block.write(path.prefix, 345, 155);
	// The checksum counts its own field as spaces.
	block.fill(" ", 148, 156);
	let sum = 0;
	for (const byte of block) sum += byte;
	block.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8);
	return block;
}

/** Writes `value` as a zero-padded octal number ending in NUL into the `width` bytes at `offset`. */
function octal(block: Buffer, value: number, offset: number, width: number): void {
	block.write(`${value.toString(8).padStart(width - 1, "0")}\0`, offset, width);
}
