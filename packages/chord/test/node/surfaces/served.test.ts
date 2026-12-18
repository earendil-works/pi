// Tests of the files the surfaces serve (`served.ts`): cached forever, a text file Brotli-compressed for a client that
// accepts it (compressed once, kept as long as the file), every other file and client given the bytes as they are.

import { randomBytes } from "node:crypto";
import { brotliDecompressSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import type { Ctx } from "../../../src/host/index.ts";
import type { HttpResponse } from "../../../src/node/http/index.ts";
import { CSS, JAVASCRIPT, type ServedFile, served } from "../../../src/node/surfaces/served.ts";
import { expectCollected } from "../../support.ts";

/** A script of `size` bytes of repetitive text. */
function script(size = 64 * 1024): ServedFile {
	return { mime: JAVASCRIPT, bytes: Buffer.from("globalThis.answer = 42;\n".repeat(size / 24 + 1).slice(0, size)) };
}

/** `response`'s whole body. */
async function bodyOf(response: HttpResponse): Promise<Uint8Array> {
	if (response.kind !== "bytes") throw new Error(`not bytes: ${response.kind}`);
	// A served file's read uses no request scope: the background context stands in for one.
	return response.read(0, response.size!, context as unknown as Ctx);
}

describe("served files", () => {
	it("answers 404 for no file, and caches a file forever", async () => {
		expect(await served(undefined, "br")).toEqual({ kind: "error", status: 404 });
		const answer = await served(script(), null);
		expect(answer.headers?.["Cache-Control"]).toBe("private, max-age=31536000, immutable");
	});
});

describe("Brotli copies", () => {
	it("compresses a script for a client that accepts br, the same bytes once decompressed", async () => {
		const file = script();
		const answer = await served(file, "gzip, deflate, br, zstd");
		expect(answer).toMatchObject({
			kind: "bytes",
			mime: JAVASCRIPT,
			headers: { "Content-Encoding": "br", Vary: "Accept-Encoding" },
		});
		const body = await bodyOf(answer);
		expect(answer.kind === "bytes" && answer.size).toBe(body.byteLength);
		expect(body.byteLength).toBeLessThan(file.bytes.byteLength / 10);
		expect(Buffer.from(brotliDecompressSync(body)).equals(Buffer.from(file.bytes))).toBe(true);
	});

	it("compresses a file once: later requests share its copy", async () => {
		const file: ServedFile = { mime: CSS, bytes: script().bytes };
		const first = await bodyOf(await served(file, "br"));
		const second = await bodyOf(await served(file, "br;q=1"));
		expect(second.buffer).toBe(first.buffer);
	});

	it("gives the bytes as they are to a client that doesn't accept br, with Vary", async () => {
		const file = script();
		for (const accepts of [null, "", "gzip, deflate", "br;q=0", "gzip, br; q=0.0", "*", "brotli"]) {
			const answer = await served(file, accepts);
			expect(answer.headers?.["Content-Encoding"], String(accepts)).toBeUndefined();
			expect(answer.headers?.Vary).toBe("Accept-Encoding");
			expect((await bodyOf(answer)).buffer).toBe(file.bytes.buffer);
		}
	});

	it("leaves images, fonts and files under 1 KiB alone, without Vary", async () => {
		const files: ServedFile[] = [
			{ mime: "image/png", bytes: script().bytes },
			{ mime: "font/woff2", bytes: script().bytes },
			script(1023),
		];
		for (const file of files) {
			const answer = await served(file, "br");
			expect(answer.headers?.["Content-Encoding"]).toBeUndefined();
			expect(answer.headers?.Vary).toBeUndefined();
			expect((await bodyOf(answer)).buffer).toBe(file.bytes.buffer);
		}
	});

	it("keeps a copy no longer than its file", async () => {
		const refs = await (async () => {
			// Random text compresses to more than Node's pool takes (a pooled buffer is retained by the pool, not the copy).
			const file: ServedFile = { mime: JAVASCRIPT, bytes: Buffer.from(randomBytes(32 * 1024).toString("hex")) };
			const copy = await bodyOf(await served(file, "br"));
			return [new WeakRef(file), new WeakRef(copy.buffer)];
		})();
		await expectCollected(...refs);
	});
});
