// The base files' code comparison (`src/base-code-changes.ts`): a file's code is hashed through Chord's counted
// `esbuildBuild`, so esbuild's idle stop never lands on a hash under way (a direct `transform` left one pending for good
// when it did: every later apply with a base file pending waited on it); a comparison never waits for a record still
// being hashed (its files count as changed until it is, by the real path Chord names them by).

import assert from "node:assert/strict";
import childProcess, { type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { afterEach, beforeEach, describe, it } from "node:test";
import { esbuildBuild } from "@earendil-works/chord/plugins";
import { stop } from "esbuild";
import { BaseCodeChanges, codeOf } from "../src/base-code-changes.ts";

let dir: string;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-base-code-")));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

describe("the base files' code", () => {
	it("is hashed while esbuild's idle stop comes due under it", { timeout: 20_000 }, async (t) => {
		// Chord's idle stop is a `setTimeout` armed when its last counted build ends: mocked, it fires on `tick`.
		t.mock.timers.enable({ apis: ["setTimeout"] });
		await esbuildBuild({ stdin: { contents: "export const a = 1;" }, write: false });
		// A file big enough that its build is still under way after the request went out.
		const lines = Array.from({ length: 40_000 }, (_, at) => `export const v${at}: number = ${at};`);
		const hashing = codeOf(join(dir, "big.ts"), Buffer.from(lines.join("\n")));
		// The request is on its way to the service; the idle stop is due now: were it armed, it would stop the service
		// under the hash (a direct `transform` is not counted, so it would be, and the hash would never settle).
		await new Promise((resolve) => setImmediate(resolve));
		t.mock.timers.tick(2000);
		assert.match(await hashing, /^code:/);
	});

	it("is hashed when the idle stop comes due once its request reached the service", { timeout: 20_000 }, async (t) => {
		// A fresh service, its process seen as it starts: the request's bytes out on its stdin are the condition.
		stop();
		let service: ChildProcess | undefined;
		const spawn = childProcess.spawn;
		t.mock.method(childProcess, "spawn", (...args: Parameters<typeof spawn>) => {
			service = spawn(...args);
			return service;
		});
		t.mock.timers.enable({ apis: ["setTimeout"] });
		await esbuildBuild({ stdin: { contents: "export const a = 1;" }, write: false });
		const stdin = service!.stdin! as Writable & { readonly bytesWritten: number };
		const before = stdin.bytesWritten;
		const lines = Array.from({ length: 40_000 }, (_, at) => `export const v${at}: number = ${at};`);
		const hashing = codeOf(join(dir, "big.ts"), Buffer.from(lines.join("\n")));
		// The request written out, the answer not back yet: the idle stop due now would leave an uncounted call pending
		// for good (the live hang); counted, the stop isn't armed.
		while (stdin.bytesWritten === before || stdin.writableLength > 0)
			await new Promise((resolve) => setImmediate(resolve));
		t.mock.timers.tick(2000);
		assert.match(await hashing, /^code:/);
	});

	it("is the same for an edit of a comment, whitespace or a type, and not for a code edit", async () => {
		const file = join(dir, "code.ts");
		await writeFile(file, "// Doubles.\nexport function double(value: number): number {\n\treturn value * 2;\n}\n");
		const code = new BaseCodeChanges();
		const hash = createHash("sha256")
			.update(await readFile(file))
			.digest("hex");
		await code.record(new Map([[file, hash]]), () => {});
		await writeFile(
			file,
			"/** Twice. */\nexport function double(value: unknown): number {\n\treturn value  *  2;\n}\n",
		);
		assert.deepEqual(await code.changed([file]), []);
		await writeFile(file, "export const double = (value: number) => value * 3;\n");
		assert.deepEqual(await code.changed([file]), [file]);
	});

	it("counts a file as changed while its record is still hashed, and compares it once it is", async () => {
		const file = join(dir, "code.ts");
		await writeFile(file, "export const a = 1;\n");
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		const code = new BaseCodeChanges({
			codeOf: async (path, bytes) => {
				await held;
				return codeOf(path, bytes);
			},
		});
		const hash = createHash("sha256")
			.update(await readFile(file))
			.digest("hex");
		let told = 0;
		const recorded = code.record(new Map([[file, hash]]), () => told++);
		// The comparison answers at once, the file in it: the record isn't done.
		assert.deepEqual(await code.changed([file]), [file]);
		release();
		await recorded;
		assert.equal(told, 1);
		assert.deepEqual(await code.changed([file]), []);
	});

	it("counts a file as changed while a later record of it is hashed, the record naming it by another path", async () => {
		// The file at a real path, the record naming it through a link: Chord names it by its real path.
		await mkdir(join(dir, "real"));
		await symlink(join(dir, "real"), join(dir, "link"));
		const real = join(dir, "real", "code.ts");
		const first = join(dir, "real", "first.ts");
		await writeFile(real, "export const a = 1;\n");
		await writeFile(first, "export const b = 1;\n");
		let open = true;
		let release = () => {};
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		const code = new BaseCodeChanges({
			codeOf: async (path, bytes) => {
				if (!open) await held;
				return codeOf(path, bytes);
			},
		});
		const hashOf = async (path: string) =>
			createHash("sha256")
				.update(await readFile(path))
				.digest("hex");
		await code.record(new Map([[real, await hashOf(real)]]), () => {});
		// A comment only since: the first record's code is the same.
		await writeFile(real, "// Only a comment.\nexport const a = 1;\n");
		assert.deepEqual(await code.changed([real]), []);
		// A later base read other bytes of it (a code edit, gone again since); its record names the file through the
		// link, and is held at the file before it: until it is hashed, the file counts as changed.
		open = false;
		const recorded = code.record(
			new Map([
				[join(dir, "link", "first.ts"), await hashOf(first)],
				[join(dir, "link", "code.ts"), createHash("sha256").update("export const a = 2;\n").digest("hex")],
			]),
			() => {},
		);
		assert.deepEqual(await code.changed([real]), [real]);
		release();
		await recorded;
		// Hashed: that base read other bytes than are there now, so it differs for good.
		assert.deepEqual(await code.changed([real]), [real]);
	});
});
