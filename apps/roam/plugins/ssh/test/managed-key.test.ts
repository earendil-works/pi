// A key Pi makes (`managed-key.ts`): OpenSSH reads its private key (`ssh-keygen -y` derives the same public key from
// it), its public key is an `authorized_keys` line with the comment, and each make is a new key.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { makeManagedKey } from "../managed-key.ts";

describe("a key Pi makes", () => {
	it("is an ed25519 key OpenSSH reads, its public key an authorized_keys line, new each time", async () => {
		const key = makeManagedKey("pi-roam-ssh-test");
		assert.match(key.publicKey, /^ssh-ed25519 [A-Za-z0-9+/]+=* pi-roam-ssh-test$/);
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-key-"));
		try {
			const file = join(dir, "key");
			await writeFile(file, key.privateKey, { mode: 0o600 });
			const derived = execFileSync("ssh-keygen", ["-y", "-f", file], { encoding: "utf8" }).trim();
			assert.equal(derived, key.publicKey, "OpenSSH derives the same public key");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
		assert.notEqual(makeManagedKey("pi-roam-ssh-test").publicKey, key.publicKey, "a new key each time");
	});
});
