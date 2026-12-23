// A socket folder (`socket-folder.ts`): in TMPDIR when its socket paths fit there; on macOS, when they don't, in the
// per-user temporary folder; elsewhere TMPDIR's still.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { socketFolder } from "../socket-folder.ts";

describe("a socket folder", () => {
	/** TMPDIR as it was: a case that sets it puts it back. */
	const temp = process.env.TMPDIR;

	afterEach(() => {
		if (temp === undefined) delete process.env.TMPDIR;
		else process.env.TMPDIR = temp;
	});

	it("is in TMPDIR when its socket paths fit there, else on macOS in the per-user temporary folder", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-socket-folder-"));
		try {
			process.env.TMPDIR = dir;
			const fitting = 103 - Buffer.byteLength(join(dir, "f"));
			assert.equal(await socketFolder("f", fitting), join(dir, "f"), "the longest path fits");
			const outside = await socketFolder("f", fitting + 1);
			if (process.platform !== "darwin") {
				assert.equal(outside, join(dir, "f"), "TMPDIR's elsewhere, also when too long");
				return;
			}
			const userTemp = execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], { encoding: "utf8" }).trim();
			assert.equal(outside, join(userTemp, "f"), "one byte more: the per-user temporary folder");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
