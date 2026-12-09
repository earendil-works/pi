// Tests of `flushDir` (#12683): a directory flushed through its own handle; anything else refused.

import { execFileSync } from "node:child_process";
import { stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { flushDir } from "../../../src/node/app/sync-directory.ts";
import { recordSyncs, tempDir } from "./support.ts";

describe("syncing a directory", () => {
	it("syncs the directory itself", async () => {
		const dir = await tempDir();
		const recorded = await recordSyncs(dir);
		try {
			await flushDir(dir);
		} finally {
			recorded.restore();
		}
		expect(recorded.syncs).toEqual([{ kind: "directory", ino: (await stat(dir)).ino }]);
	});

	it("refuses a file and, on POSIX, a FIFO without blocking on it", async () => {
		const dir = await tempDir();
		await writeFile(join(dir, "file"), "");
		await expect(flushDir(join(dir, "file"))).rejects.toMatchObject({ code: "ENOTDIR" });
		if (process.platform === "win32") return;
		execFileSync("mkfifo", [join(dir, "pipe")]);
		await expect(flushDir(join(dir, "pipe"))).rejects.toMatchObject({ code: "ENOTDIR" });
	});
});
