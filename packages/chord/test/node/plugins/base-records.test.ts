// Tests of the base records (`base-records.ts`; decisions "A base change answers restart needed", "The plugins state
// names the changed base files"): a recorded file named while it differs from what a running base read, both ways (an
// edit, its revert, a burst of writes ending where it began); a source file new in a base directory (not a swap file or
// a note), also once a later record names it; an edit made before its record came; a base directory moved away and
// back; an ancestor of a recorded file moved away and its subtree made again (on Windows that rename is refused while
// the directory is watched); a recorded file's whole directory removed beneath a directory another record's target sees
// only as an entry; its directory removed while a read of it was pending; two records reading other bytes; a pipe put
// where a file was; and the list kept as one array until a file enters or leaves it.

import { EventEmitter } from "node:events";
import type * as Fs from "node:fs";
import { mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { FileWatcher } from "../../../src/node/files/file-watcher.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { BaseRecords } from "../../../src/node/plugins/base-records.ts";
import { waitFor } from "../../wait-for.ts";
import { makePipe } from "../pipes.ts";
import { settleFileEvents, tempRoot, writeFiles } from "./support.ts";

/** `deaf` makes new watches deliver nothing: no event asks for a scan, only the test's own sweeps and verifies run. */
const watches = vi.hoisted(() => ({ deaf: false }));

vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof Fs>();
	return {
		...actual,
		watch: (...args: Parameters<typeof Fs.watch>) =>
			watches.deaf ? Object.assign(new EventEmitter(), { close() {} }) : actual.watch(...args),
	};
});

/** The hash of `text`'s bytes. */
function hashOf(text: string): string {
	return contentHash(new TextEncoder().encode(text));
}

/** Base records over the server's own `base` (files and directories), on a file watcher; how often the list changed. */
async function recordsOf(base: readonly string[]) {
	let records: BaseRecords | undefined;
	let published = 0;
	const files = new FileWatcher({
		changed: (changes) => records?.changed(changes),
		failed: () => {},
		unread: () => {},
	});
	records = new BaseRecords(files, base, () => published++);
	await records.inventory(context);
	/** The list after a sweep: every save before it counts. */
	const listed = async () => {
		await files.sweep(context);
		return records.list();
	};
	return { files, records, listed, published: () => published };
}

describe("a recorded file", () => {
	it("is named while it differs: a same-bytes save names nothing, an edit names it, its revert clears it", async () => {
		const base = await realpath(await tempRoot());
		await writeFiles(base, { "core.ts": "v1" });
		const { files, listed } = await recordsOf([base]);
		const file = join(base, "core.ts");
		await writeFile(file, "v1");
		expect(await listed()).toEqual([]);
		await writeFile(file, "v2");
		expect(await listed()).toEqual([file]);
		await writeFile(file, "v1");
		expect(await listed()).toEqual([]);
		// A burst of writes ending where it began.
		for (let round = 0; round < 20; round++) await writeFile(file, `v${round + 2}`);
		await writeFile(file, "v1");
		expect(await listed()).toEqual([]);
		files.close();
	});

	it("is named for an edit made before its record came, with no later event", async () => {
		const elsewhere = await realpath(await tempRoot());
		await writeFiles(elsewhere, { "entry.ts": "edited after the build" });
		const { files, records } = await recordsOf([]);
		await records.record(new Map([[join(elsewhere, "entry.ts"), hashOf("as built")]]), context);
		expect(records.list()).toEqual([join(elsewhere, "entry.ts")]);
		files.close();
	});

	it("is named once its whole directory is removed, though the checkout's own directory sees an ancestor as an entry", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "main.ts": "A", "src/v1/x.ts": "A" });
		const { files, records } = await recordsOf([]);
		const file = join(root, "src", "v1", "x.ts");
		await records.record(
			new Map([
				[join(root, "main.ts"), hashOf("A")],
				[file, hashOf("A")],
			]),
			context,
		);
		await files.verify(context);
		expect(records.list()).toEqual([]);
		await rm(join(root, "src", "v1"), { recursive: true });
		await files.verify(context);
		expect(records.list()).toEqual([file]);
		files.close();
	});

	it("stays named when its directory is removed while a read of it was pending, through later verifies", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "main.ts": "A", "src/x.ts": "A" });
		// No scan but the verifies below: the held read must be the verify's, whose scan lists the root too. No events
		// (deaf), and macOS's settling scans of the new watches never come (their timers faked while they are made).
		watches.deaf = true;
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		let made: Awaited<ReturnType<typeof recordsOf>>;
		try {
			made = await recordsOf([]);
			await made.records.record(
				new Map([
					[join(root, "main.ts"), hashOf("A")],
					[join(root, "src", "x.ts"), hashOf("B")],
				]),
				context,
			);
			await made.files.verify(context);
		} finally {
			vi.useRealTimers();
			watches.deaf = false;
		}
		const { files, records } = made;
		const sub = join(root, "src");
		const file = join(sub, "x.ts");
		expect(records.list()).toEqual([file]);
		// Its bytes become the recorded ones while the verify reads them; its directory goes before the read comes back.
		await writeFile(file, "B");
		const read = files.reads.read.bind(files.reads);
		const list = files.reads.list.bind(files.reads);
		const seen = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		files.reads.read = async (path, ctx) => {
			const result = await read(path, ctx);
			if (path === file) {
				seen.resolve();
				await release.promise;
			}
			return result;
		};
		files.reads.list = async (path, ctx) => {
			if (path !== root) return list(path, ctx);
			await seen.promise;
			await rm(sub, { recursive: true });
			const result = await list(path, ctx);
			setImmediate(() => release.resolve());
			return result;
		};
		await files.verify(context);
		files.reads.read = read;
		files.reads.list = list;
		await files.verify(context);
		await files.verify(context);
		expect(records.list()).toEqual([file]);
		files.close();
	});

	it("stays named while two records read other bytes, whatever it holds", async () => {
		const elsewhere = await realpath(await tempRoot());
		const file = join(elsewhere, "shared.ts");
		await writeFiles(elsewhere, { "shared.ts": "first" });
		const { files, records, listed } = await recordsOf([]);
		await records.record(new Map([[file, hashOf("first")]]), context);
		await records.record(new Map([[file, hashOf("second")]]), context);
		expect(await listed()).toEqual([file]);
		await writeFile(file, "second");
		expect(await listed()).toEqual([file]);
		files.close();
	});

	// Windows refuses to rename a watched directory's ancestor (a watch keeps it open).
	it.skipIf(process.platform === "win32")(
		"is named once its directory's ancestor moved away, and again only while its new subtree differs",
		async () => {
			const root = await realpath(await tempRoot());
			const file = join(root, "parent", "child", "entry.ts");
			await writeFiles(root, { "parent/child/entry.ts": "v1" });
			const { files, records } = await recordsOf([]);
			await records.record(new Map([[file, hashOf("v1")]]), context);
			expect(records.list()).toEqual([]);
			await settleFileEvents();
			// Live, through the watches of its ancestors: no sweep.
			await rename(join(root, "parent"), join(root, "moved"));
			await waitFor(() => expect(records.list()).toEqual([file]));
			await writeFiles(root, { "parent/child/entry.ts": "v1" });
			await waitFor(() => expect(records.list()).toEqual([]));
			await writeFile(file, "v2");
			await waitFor(() => expect(records.list()).toEqual([file]));
			files.close();
		},
	);

	// What Windows does instead: a watch keeps the directory open, and Windows refuses to rename its ancestors.
	it.runIf(process.platform === "win32")(
		"keeps a recorded file's directory's ancestor from being renamed while it is watched (Windows)",
		async () => {
			const root = await realpath(await tempRoot());
			const file = join(root, "parent", "child", "entry.ts");
			await writeFiles(root, { "parent/child/entry.ts": "v1" });
			const { files, records } = await recordsOf([]);
			await records.record(new Map([[file, hashOf("v1")]]), context);
			await expect(rename(join(root, "parent"), join(root, "moved"))).rejects.toMatchObject({ code: "EPERM" });
			expect(records.list()).toEqual([]);
			files.close();
			// Watched no more: free to move.
			await rename(join(root, "parent"), join(root, "moved"));
		},
	);

	it.skipIf(process.platform === "win32")(
		"differs when a pipe is put where it was, read without waiting",
		async () => {
			const dir = await realpath(await tempRoot());
			const file = join(dir, "main.ts");
			await writeFiles(dir, { "main.ts": "v1" });
			const { files, records, listed } = await recordsOf([]);
			await records.record(new Map([[file, hashOf("v1")]]), context);
			makePipe(join(dir, "main.pipe"));
			await rename(join(dir, "main.pipe"), file);
			expect(await listed()).toEqual([file]);
			files.close();
		},
	);
});

describe("a base directory", () => {
	it("names a new source file (not a swap file or a note) until it is removed, also once a later record names it", async () => {
		const base = await realpath(await tempRoot());
		await writeFiles(base, { "core.ts": "" });
		const { files, records, listed } = await recordsOf([base]);
		await writeFile(join(base, ".core.ts.swp"), "swap");
		await writeFile(join(base, "notes.md"), "notes");
		expect(await listed()).toEqual([]);
		const extra = join(base, "extra.ts");
		await writeFile(extra, "export {};");
		expect(await listed()).toEqual([extra]);
		await records.record(new Map([[extra, hashOf("export {};")]]), context);
		expect(await listed()).toEqual([extra]);
		await rm(extra);
		expect(await listed()).toEqual([extra]);
		files.close();
	});

	it("names its files while it is moved away, none once it is back; a subdirectory removed and made again", async () => {
		const parent = await realpath(await tempRoot());
		const base = join(parent, "app");
		await writeFiles(base, { "core.ts": "v1", "sub/inner.ts": "inner" });
		const { files, listed } = await recordsOf([base]);
		// The scans its new watches asked for are done (on Windows a file a scan reads keeps its directory from being
		// renamed meanwhile).
		expect(await listed()).toEqual([]);
		await rename(base, join(parent, "moved"));
		expect(await listed()).toEqual([join(base, "core.ts"), join(base, "sub", "inner.ts")]);
		await rename(join(parent, "moved"), base);
		expect(await listed()).toEqual([]);
		await writeFile(join(base, "sub", "inner.ts"), "edited");
		expect(await listed()).toEqual([join(base, "sub", "inner.ts")]);
		await rm(join(base, "sub"), { recursive: true });
		expect(await listed()).toEqual([join(base, "sub", "inner.ts")]);
		await mkdir(join(base, "sub"));
		await writeFile(join(base, "sub", "inner.ts"), "inner");
		expect(await listed()).toEqual([]);
		files.close();
	});
});

describe("the list", () => {
	it("stays one array until a file enters or leaves it, a reason gained or lost included; changes publish once each", async () => {
		const base = await realpath(await tempRoot());
		await writeFiles(base, { "core.ts": "v1" });
		const { files, records, listed, published } = await recordsOf([base]);
		const empty = records.list();
		expect(await listed()).toBe(empty);
		const extra = join(base, "extra.ts");
		await writeFile(extra, "x");
		const one = await listed();
		expect(one).toEqual([extra]);
		const count = published();
		// A record naming it with other bytes: a second reason, the same list.
		await records.record(new Map([[extra, hashOf("y")]]), context);
		expect(records.list()).toBe(one);
		await writeFile(extra, "y");
		expect(await listed()).toBe(one);
		expect(published()).toBe(count);
		await writeFile(join(base, "core.ts"), "v2");
		expect(await listed()).toEqual([join(base, "core.ts"), extra]);
		expect(published()).toBe(count + 1);
		files.close();
	});
});
