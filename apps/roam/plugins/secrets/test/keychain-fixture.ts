// A throwaway macOS Keychain for tests that exercise Apple's actual item store.

import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Opens a temporary Keychain and removes it when the test ends. No items in the login Keychain are used. */
export async function temporaryKeychain(t: TestContext): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-keychain-"));
	const keychain = join(dir, "fixture.keychain-db");
	const password = randomBytes(16).toString("hex");
	const security = (args: string[]) =>
		run("/usr/bin/security", args, { timeout: 5000 }).catch(() => {
			throw new Error(`temporary Keychain: ${args[0]} failed`);
		});
	try {
		await security(["create-keychain", "-p", password, keychain]);
	} catch (error) {
		await rm(dir, { force: true, recursive: true });
		throw error;
	}
	t.after(async () => {
		try {
			await security(["delete-keychain", keychain]);
		} finally {
			await rm(dir, { force: true, recursive: true });
		}
	});
	await security(["unlock-keychain", "-p", password, keychain]);
	return keychain;
}
