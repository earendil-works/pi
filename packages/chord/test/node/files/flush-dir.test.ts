// Tests of `flushDir` (#12683): a directory flushed through its own handle; anything else refused.

import { execFileSync } from "node:child_process";
import { type FileHandle, open, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { flushDir } from "../../../src/node/files/flush-dir.ts";
import { tempRoot } from "../plugins/support.ts";

describe("syncing a directory", () => {
	it("syncs the directory itself", async () => {
		const dir = await tempRoot();
		// Every file handle's `sync` from now on: Node's FileHandle prototype, found through a handle.
		const probe = await open(dir, "r");
		const prototype = Object.getPrototypeOf(probe) as FileHandle;
		await probe.close();
		const original = prototype.sync;
		const synced: number[] = [];
		vi.spyOn(prototype, "sync").mockImplementation(async function (this: FileHandle) {
			synced.push((await this.stat()).ino);
			return Reflect.apply(original, this, []);
		});
		await flushDir(dir);
		expect(synced).toEqual([(await stat(dir)).ino]);
	});

	it("refuses a file and, on POSIX, a FIFO without blocking on it", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "file"), "");
		await expect(flushDir(join(dir, "file"))).rejects.toMatchObject({ code: "ENOTDIR" });
		if (process.platform === "win32") return;
		execFileSync("mkfifo", [join(dir, "pipe")]);
		await expect(flushDir(join(dir, "pipe"))).rejects.toMatchObject({ code: "ENOTDIR" });
	});
});
