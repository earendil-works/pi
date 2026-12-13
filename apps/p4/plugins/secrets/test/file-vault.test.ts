// The file vault's key file: private provisioning, exact lookup and refusal of unsafe filesystem entries. On Windows
// (that case runs there only) the backend refuses every key in the words every Windows refusal of p4 shares.

import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, PluginError } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { gateKeyRead, fileVaultKeyPath as helperKeyPath } from "../../../test/vault-key.ts";
import { FileVaults, fileVaultBackend, fileVaultKeyPath, provisionFileVaultKey } from "../file-vault.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";
import { SECRET_KEY_BYTES } from "../vault-backends.ts";

const VAULT = ids.thing("test-vault");

async function setup(t: TestContext) {
	// Give each test an isolated filesystem root and remove every key artifact when it finishes.
	const root = await mkdtemp(join(tmpdir(), "p4-file-vault-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	// The key store derives a private sibling path from this stand-in for Pi's data directory.
	const dataDir = join(root, "data");
	await mkdir(dataDir, { mode: 0o700 });
	const path = fileVaultKeyPath(dataDir, VAULT);
	// The custodian resolves the current Pi data directory at each call.
	return { root, dataDir, path, custodian: new FileVaults(() => dataDir) };
}

const ERROR_MESSAGES = {
	"key-missing": messages.message("keyMissing"),
	"access-denied": messages.message("accessDenied"),
	"vault-failed": messages.message("vaultFailed"),
} as const;

async function refused(promise: Promise<unknown>, code: keyof typeof ERROR_MESSAGES) {
	await assert.rejects(promise, (error: unknown) => {
		assert.ok(error instanceof PluginError);
		assert.equal(error.code, secretsPlugin.id(code));
		assert.deepEqual(error.details, { message: ERROR_MESSAGES[code] });
		return true;
	});
}

describe("the file vault key store", () => {
	it("lays its key where the shared test helper (`test/vault-key.ts`) looks for it, and the helper gates its read", async (t) => {
		const { dataDir, path, custodian } = await setup(t);
		assert.equal(helperKeyPath(dataDir, VAULT), path);
		const fingerprint = await provisionFileVaultKey(dataDir, VAULT);
		let gated = false;
		gateKeyRead(t, async () => {
			gated = true;
		});
		(await custodian.loadKey(VAULT, fingerprint, context)).fill(0);
		assert.ok(gated, "the key's read went through the gate");
	});

	it("provisions one private key and returns fresh buffers for its exact fingerprint", async (t) => {
		const { dataDir, path, custodian } = await setup(t);
		// Reading never provisions a missing key; only the vault's make may create one.
		await refused(custodian.loadKey(VAULT, "0".repeat(64), context), "key-missing");
		await assert.rejects(lstat(path), { code: "ENOENT" });

		const fingerprint = await provisionFileVaultKey(dataDir, VAULT);
		assert.match(fingerprint, /^[a-f0-9]{64}$/);
		// The containing directory is private to the OS user.
		const directory = await lstat(dirname(path));
		assert.equal(directory.mode & 0o7777, 0o700);
		// The key file is private and contains only its five-byte header and the required key bytes.
		const keyFile = await lstat(path);
		assert.equal(keyFile.mode & 0o7777, 0o600);
		assert.equal(keyFile.size, 5 + SECRET_KEY_BYTES);

		// Keep one temporary comparison copy; every copy made by the test is cleared in the final block.
		const first = await custodian.loadKey(VAULT, fingerprint, context);
		const expected = Uint8Array.from(first);
		let second: Uint8Array | undefined;
		try {
			assert.equal(first.length, SECRET_KEY_BYTES);
			first.fill(0);
			second = await custodian.loadKey(VAULT, fingerprint, context);
			assert.ok(timingSafeEqual(second, expected), "vault key changed");
			assert.ok(second !== first, "custodian reused a key buffer");
			await refused(custodian.loadKey(VAULT, "0".repeat(64), context), "key-missing");

			// Provisioning is make-time setup, not rotation; retrying it preserves the established fingerprint.
			assert.ok((await provisionFileVaultKey(dataDir, VAULT)) === fingerprint);
		} finally {
			first.fill(0);
			expected.fill(0);
			second?.fill(0);
		}
	});

	it("refuses missing, exposed, malformed and substituted key paths", async (t) => {
		const { dataDir, path, custodian } = await setup(t);
		const fingerprint = await provisionFileVaultKey(dataDir, VAULT);
		const directory = dirname(path);
		const savedKeyFile = `${path}.saved`;

		// A key file readable by other OS users is unsafe even when its contents are otherwise valid.
		await chmod(path, 0o644);
		await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		await chmod(path, 0o600);
		// A genuinely absent key file is reported as missing rather than unsafe.
		await rename(path, savedKeyFile);
		await refused(custodian.loadKey(VAULT, fingerprint, context), "key-missing");
		// The custodian never follows a symlink to a key file.
		await symlink(savedKeyFile, path);
		await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		await unlink(path);

		const bytes = await readFile(savedKeyFile);
		try {
			// The key file must have its exact fixed length; truncated data is never partially accepted.
			await writeFile(path, bytes.subarray(0, bytes.length - 1), { flag: "wx", mode: 0o600 });
			await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
			// The versioned format header must also match even when the key file's length and permissions are valid.
			bytes[0] = (bytes[0]! + 1) & 255;
			await writeFile(path, bytes);
			await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		} finally {
			// This buffer includes key material from the valid saved key file.
			bytes.fill(0);
		}
		// Restore the original key file before testing the directory boundary around it.
		await unlink(path);
		await rename(savedKeyFile, path);

		// A private key file is still unsafe when its containing directory is exposed.
		await chmod(directory, 0o755);
		await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		await chmod(directory, 0o700);
		// Replacing the vault directory with a symlink is refused just like replacing the key file itself.
		const savedDirectory = `${directory}.saved`;
		await rename(directory, savedDirectory);
		await symlink(savedDirectory, directory);
		await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		await unlink(directory);
		await rename(savedDirectory, directory);

		// Restoring the exact private directory and key file restores access without provisioning another key.
		const recovered = await custodian.loadKey(VAULT, fingerprint, context);
		recovered.fill(0);
	});

	it("sanitizes provisioning failures without exposing filesystem diagnostics", async (t) => {
		const { root } = await setup(t);
		// A missing parent forces a native filesystem failure whose diagnostics contain this private path.
		const unavailable = join(root, "missing-parent", "data");
		await assert.rejects(provisionFileVaultKey(unavailable, VAULT), (error: unknown) => {
			// Callers receive only the stable generic code and message, never the native path or error text.
			assert.ok(error instanceof PluginError);
			assert.equal(error.code, secretsPlugin.id("vault-failed"));
			assert.deepEqual(error.details, { message: messages.message("vaultFailed") });
			assert.ok(!JSON.stringify({ message: error.message, details: error.details }).includes(unavailable));
			return true;
		});
	});
});

describe("the file vault on Windows", { skip: process.platform !== "win32" }, () => {
	it("refuses every key, saying p4 on Windows is in progress", async (t) => {
		const { dataDir } = await setup(t);
		const backend = fileVaultBackend(() => dataDir);
		for (const refused of [backend.provisionKey(VAULT, context), backend.loadKey(VAULT, "0".repeat(64), context)]) {
			await assert.rejects(refused, (error: unknown) => {
				assert.ok(error instanceof PluginError);
				assert.equal(error.code, secretsPlugin.id("not-on-windows"));
				assert.match(error.message, /p4 on Windows is in progress \(ERNDL-1059\)/);
				return true;
			});
		}
	});
});
