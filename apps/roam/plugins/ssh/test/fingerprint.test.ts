// A public key's fingerprint (`fingerprint.ts`): the same as `ssh-keygen -l` shows, for a host key and an
// `authorized_keys` line with its comment.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { fingerprintOf } from "../fingerprint.ts";

describe("a public key's fingerprint", () => {
	it("is ssh-keygen's, with the key's type", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-fp-"));
		try {
			const file = join(dir, "key");
			execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "a comment", "-f", file]);
			const listed = execFileSync("ssh-keygen", ["-lf", `${file}.pub`], { encoding: "utf8" }).split(" ")[1];
			const line = (await readFile(`${file}.pub`, "utf8")).trim();
			assert.deepEqual(fingerprintOf(line), { type: "ssh-ed25519", fingerprint: listed });
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
