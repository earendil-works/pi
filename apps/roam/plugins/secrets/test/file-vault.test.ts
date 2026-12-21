// The file vault's key file: private provisioning (also into a key folder left without its key), exact lookup and
// refusal of unsafe filesystem entries, a typed key restored only for its fingerprint and a key removed (its file only,
// its folder when empty, refused through a link only, with what a write cut off left by its exact name), by POSIX's
// rules (an owner and modes) and by Windows' (no modes; real entries only), the latter on every system, Windows stood
// in for by `process.platform`.

import assert from "node:assert/strict";
import { createHash, timingSafeEqual } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, PluginError } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { gateKeyRead, fileVaultKeyPath as helperKeyPath } from "../../../test/vault-key.ts";
import { FileVaults, fileVaultBackend, fileVaultKeyPath, provisionFileVaultKey } from "../file-vault.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";
import { SECRET_KEY_BYTES } from "../vault-backends.ts";

const VAULT = ids.thing("test-vault");

// The system the tests run on, before a case stands in Windows for it.
const ON_WINDOWS = process.platform === "win32";

async function setup(t: TestContext) {
	// Give each test an isolated filesystem root and remove every key artifact when it finishes.
	const root = await mkdtemp(join(tmpdir(), "pi-roam-file-vault-"));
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

describe("the file vault key store", { skip: ON_WINDOWS }, () => {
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

	it("publishes a key into its folder left without one, never replacing a key there, following a link or using an exposed folder", async (t) => {
		const { dataDir, path, custodian } = await setup(t);
		const first = await provisionFileVaultKey(dataDir, VAULT);
		await unlink(path);
		const second = await provisionFileVaultKey(dataDir, VAULT);
		assert.notEqual(second, first, "a new key in the folder left");
		assert.equal((await lstat(path)).mode & 0o7777, 0o600);
		assert.equal(await provisionFileVaultKey(dataDir, VAULT), second, "the key there stays");
		(await custodian.loadKey(VAULT, second, context)).fill(0);

		await rename(path, `${path}.saved`);
		await symlink(`${path}.saved`, path);
		await refused(provisionFileVaultKey(dataDir, VAULT), "access-denied");
		assert.ok((await lstat(path)).isSymbolicLink(), "the link is neither followed nor replaced");
		await unlink(path);

		await chmod(dirname(path), 0o755);
		await refused(provisionFileVaultKey(dataDir, VAULT), "access-denied");
		await assert.rejects(lstat(path), { code: "ENOENT" }, "nothing written into an exposed folder");
	});

	it("restores a typed key only for its fingerprint, keeps one there, and removes it again", async (t) => {
		const { dataDir, path, custodian } = await setup(t);
		const backend = fileVaultBackend(() => dataDir);
		const key = Buffer.alloc(SECRET_KEY_BYTES, 7);
		const fingerprint = createHash("sha256").update(key).digest("hex");
		await assert.rejects(backend.restoreKey(VAULT, "0".repeat(64), key, context), {
			code: secretsPlugin.id("recovery-key-wrong"),
		});
		await assert.rejects(lstat(dirname(path)), { code: "ENOENT" }, "a wrong key leaves no file");
		await backend.restoreKey(VAULT, fingerprint, key, context);
		(await custodian.loadKey(VAULT, fingerprint, context)).fill(0);
		const other = Buffer.alloc(SECRET_KEY_BYTES, 8);
		await refused(
			backend.restoreKey(VAULT, createHash("sha256").update(other).digest("hex"), other, context),
			"key-missing",
		);
		(await custodian.loadKey(VAULT, fingerprint, context)).fill(0);
		await backend.removeKey(VAULT, context);
		await backend.removeKey(VAULT, context);
		await assert.rejects(lstat(dirname(path)), { code: "ENOENT" }, "removed, and again with nothing to remove");
	});

	it("refuses to remove a key whose folder was swapped for a link, removing nothing", async (t) => {
		const { dataDir, path } = await setup(t);
		const backend = fileVaultBackend(() => dataDir);
		await provisionFileVaultKey(dataDir, VAULT);
		const saved = `${dirname(path)}.saved`;
		await rename(dirname(path), saved);
		await symlink(saved, dirname(path));
		await refused(backend.removeKey(VAULT, context), "access-denied");
		assert.equal((await lstat(join(saved, "key"))).isFile(), true, "the key the link points at stays");
	});

	it("removes what a key write cut off left beside and in the key's folder", async (t) => {
		const { dataDir, path } = await setup(t);
		const backend = fileVaultBackend(() => dataDir);
		await provisionFileVaultKey(dataDir, VAULT);
		const besideFolder = `${dirname(path)}.tmp-abc123`;
		await mkdir(besideFolder, { mode: 0o700 });
		await writeFile(join(besideFolder, "key"), "half", { mode: 0o600 });
		await writeFile(join(dirname(path), ".key-0a1b2c3d4e5f"), "half", { mode: 0o600 });
		// Look-alikes of other names stay: only the writers' exact names go.
		const lookAlike = `${dirname(path)}.tmp-abc123-mine`;
		await mkdir(lookAlike, { mode: 0o700 });
		await writeFile(join(lookAlike, "notes"), "kept", { mode: 0o600 });
		await backend.removeKey(VAULT, context);
		await assert.rejects(lstat(besideFolder), { code: "ENOENT" }, "the folder staged beside it goes");
		await assert.rejects(lstat(dirname(path)), { code: "ENOENT" }, "the file staged in it goes, the folder with it");
		assert.equal(await readFile(join(lookAlike, "notes"), "utf8"), "kept", "a look-alike folder stays, whole");
	});

	it("removes a key whose real folder another hand made, whatever its mode", async (t) => {
		const { dataDir, path } = await setup(t);
		const backend = fileVaultBackend(() => dataDir);
		await provisionFileVaultKey(dataDir, VAULT);
		// A folder copied by hand: readable by others, which reading the key refuses, removing it doesn't.
		await chmod(dirname(path), 0o755);
		await backend.removeKey(VAULT, context);
		await assert.rejects(lstat(dirname(path)), { code: "ENOENT" });
	});

	it("removes only the key file it published, keeping a file beside it and its folder", async (t) => {
		const { dataDir, path } = await setup(t);
		const backend = fileVaultBackend(() => dataDir);
		await provisionFileVaultKey(dataDir, VAULT);
		const beside = join(dirname(path), "notes");
		await writeFile(beside, "kept", { mode: 0o600 });
		await backend.removeKey(VAULT, context);
		await assert.rejects(lstat(path), { code: "ENOENT" }, "the key file goes");
		assert.equal(await readFile(beside, "utf8"), "kept", "the file beside it stays, its folder with it");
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

describe("the file vault by Windows' rules", () => {
	async function windowsSetup(t: TestContext) {
		const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
		Object.defineProperty(process, "platform", { ...platform, value: "win32" });
		t.after(() => Object.defineProperty(process, "platform", platform));
		const s = await setup(t);
		const fingerprint = await provisionFileVaultKey(s.dataDir, VAULT);
		return { ...s, fingerprint };
	}

	it("provisions a key the backend loads, and keeps it on a retry", async (t) => {
		const { dataDir, path, fingerprint } = await windowsSetup(t);
		assert.equal((await lstat(path)).size, 5 + SECRET_KEY_BYTES);
		const backend = fileVaultBackend(() => dataDir);
		const key = await backend.loadKey(VAULT, fingerprint, context);
		try {
			assert.equal(key.length, SECRET_KEY_BYTES);
			assert.equal(await backend.provisionKey(VAULT, context), fingerprint);
		} finally {
			key.fill(0);
		}
		await refused(backend.loadKey(VAULT, "0".repeat(64), context), "key-missing");
	});

	it("leaves modes to the profile's access list: a key file others could read on POSIX still loads", async (t) => {
		const { path, custodian, fingerprint } = await windowsSetup(t);
		await chmod(path, 0o644);
		await chmod(dirname(path), 0o755);
		(await custodian.loadKey(VAULT, fingerprint, context)).fill(0);
	});

	it("refuses a missing, linked, resized or rewritten key file, and a linked directory", async (t) => {
		const { path, custodian, fingerprint } = await windowsSetup(t);
		const directory = dirname(path);
		const saved = `${path}.saved`;
		await rename(path, saved);
		await refused(custodian.loadKey(VAULT, fingerprint, context), "key-missing");
		// Creating a file link needs a privilege on Windows; a directory link (a junction) does not.
		if (!ON_WINDOWS) {
			await symlink(saved, path);
			await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
			await unlink(path);
		}
		const bytes = await readFile(saved);
		try {
			await writeFile(path, bytes.subarray(0, bytes.length - 1), { flag: "wx" });
			await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
			bytes[0] = (bytes[0]! + 1) & 255;
			await writeFile(path, bytes);
			await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		} finally {
			bytes.fill(0);
		}
		await unlink(path);
		await rename(saved, path);

		const savedDirectory = `${directory}.saved`;
		await rename(directory, savedDirectory);
		await symlink(savedDirectory, directory, "junction");
		await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		await unlink(directory);
		await rename(savedDirectory, directory);
		(await custodian.loadKey(VAULT, fingerprint, context)).fill(0);
	});

	it("refuses a key file swapped for another between its check and its open", async (t) => {
		const { path, custodian, fingerprint } = await windowsSetup(t);
		const copy = `${path}.copy`;
		const bytes = await readFile(path);
		try {
			await writeFile(copy, bytes, { flag: "wx" });
		} finally {
			bytes.fill(0);
		}
		// The same bytes in another file: only the file's identity tells the swap.
		gateKeyRead(t, () => rename(copy, path));
		await refused(custodian.loadKey(VAULT, fingerprint, context), "access-denied");
		(await custodian.loadKey(VAULT, fingerprint, context)).fill(0);
	});
});
