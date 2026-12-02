// Secrets stores authenticated ciphertext in Chord, clears transient keys and keeps each token bound to its owner and vault.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	openStore,
	type P3Principal,
	PluginError,
	Server,
	sqliteBackend,
} from "@earendil-works/p3/v1";
import { ServerRuntime } from "@earendil-works/p3/v1/server";
import { FILE_VAULT, MAX_SECRET_VALUE_BYTES, Secrets, withSecret } from "../contract.server.ts";
import secretsServer from "../server.ts";
import { type SecretVaultAvailability, type SecretVaultBackend, SecretVaultBackends } from "../vaults.ts";

const OWNER = "thing:owner";
const OTHER_OWNER = "thing:other";
const VAULT = "test.keys";
const TABLE = '"secrets.store:secrets.entries"';
const encode = (value: string) => new TextEncoder().encode(value);

/** A backend holds only keys, returning fresh buffers that the test can inspect after each call. */
function keyVault(id = VAULT, seed = 0x6a) {
	let active = "first";
	const keys = new Map([[active, new Uint8Array(32).fill(seed)]]);
	const returned: Uint8Array[] = [];
	const calls: string[] = [];
	let availability: SecretVaultAvailability = "available";
	let nextActive: (() => Promise<void>) | undefined;
	const backend: SecretVaultBackend = {
		id,
		availability: () => availability,
		activeKey: async () => {
			calls.push("active");
			const reference = active;
			const wait = nextActive;
			nextActive = undefined;
			await wait?.();
			return { reference, value: copyKey(reference) };
		},
		keyByReference: async (reference) => {
			calls.push(reference);
			return copyKey(reference);
		},
	};
	function copyKey(reference: string) {
		const source = keys.get(reference);
		if (source === undefined) throw new PluginError("secrets.item_missing", "unsanitized key-vault diagnostics");
		const copy = source.slice();
		returned.push(copy);
		return copy;
	}
	return {
		backend,
		keys,
		returned,
		calls,
		setAvailability: (next: SecretVaultAvailability) => {
			availability = next;
		},
		rotate: (reference: string, nextSeed: number) => {
			keys.set(reference, new Uint8Array(32).fill(nextSeed));
			active = reference;
		},
		pauseNextActive: () => {
			const started = Promise.withResolvers<void>();
			const waiting = Promise.withResolvers<void>();
			nextActive = () => {
				started.resolve();
				return waiting.promise;
			};
			return { started: started.promise, resume: waiting.resolve };
		},
	};
}

/** A restartable production Secrets host with optional key custodians, each outside its Chord store. */
async function world(t: TestContext, options: { path?: string; dataDir?: string; vaults?: SecretVaultBackend[] } = {}) {
	const database = new DatabaseSync(options.path ?? ":memory:");
	const store = await openStore(sqliteBackend(new NodeSqliteDatabase(database)), context);
	const runtime = defineFacet((host) => {
		host.serve(ServerRuntime, {
			compose: () => ({ dataDir: options.dataDir }) as ServerRuntime,
		});
	});
	const extensions = defineFacet((_host, self) => self.contribute(SecretVaultBackends, options.vaults ?? []));
	let host: Host<P3Principal>;
	const start = async () => {
		host = createHost<P3Principal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (error) => assert.fail(error.kind),
		});
		const loaded = await host.load(
			[
				{ name: "p3.server", facet: runtime },
				{ name: "@earendil-works/p3-secrets", facet: secretsServer },
				{ name: "@test/key-vaults", facet: extensions },
			],
			context,
		);
		assert.deepEqual(loaded.failed, []);
		return host.get(Secrets, {}, context);
	};
	let secrets = await start();
	t.after(async () => {
		await host.close(context);
		await store.close(context);
	});
	return {
		database,
		secrets: () => secrets,
		row: (token: string) => database.prepare(`SELECT * FROM ${TABLE} WHERE token = ?`).get(token),
		restart: async () => {
			await host.close(context);
			secrets = await start();
		},
	};
}

async function directory(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), "p3-secrets-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

/** Matches one safe Secrets error exactly, without using backend-provided diagnostics. */
function secretError(code: string, message: string): (error: unknown) => boolean {
	return (error) => error instanceof PluginError && error.code === `secrets.${code}` && error.message === message;
}

const accessDenied = secretError("access_denied", "Secret vault denied access");
const unavailable = secretError("unavailable", "Secret is unavailable");

/** Reads the expected dummy plaintext without retaining the returned bytes. */
async function reads(secrets: Awaited<ReturnType<typeof world>>["secrets"], token: string, expected: string) {
	return withSecret(
		secrets(),
		{ owner: OWNER, token },
		(value, revision) => {
			assert.equal(new TextDecoder().decode(value), expected);
			return revision;
		},
		context,
	);
}

describe("Secrets with a key custodian", () => {
	it("keeps ciphertext in Chord, checks the owner before key lookup, and clears key and callback bytes", async (t) => {
		const vault = keyVault();
		const w = await world(t, { vaults: [vault.backend] });
		const marker = "test-credential-not-in-the-database";
		const token = await w.secrets().put({ owner: OWNER, vault: VAULT, value: encode(marker) }, context);
		const row = w.row(token)!;
		assert.equal(row.owner, OWNER);
		assert.equal(row.vault, VAULT);
		assert.equal(row.keyReference, "first");
		assert.equal(typeof row.ciphertext, "string");
		assert.equal(JSON.stringify(row).includes(marker), false);
		await assert.rejects(w.secrets().get({ owner: OTHER_OWNER, token }, context), unavailable);
		await w.secrets().remove({ owner: OTHER_OWNER, token }, context);
		assert.deepEqual(vault.calls, ["active"]);
		assert.deepEqual(w.row(token), row);
		for (const fails of [false, true]) {
			let callbackBytes: Uint8Array | undefined;
			const using = withSecret(
				w.secrets(),
				{ owner: OWNER, token },
				(value) => {
					callbackBytes = value;
					assert.equal(new TextDecoder().decode(value), marker);
					if (fails) throw new Error("callback failed");
				},
				context,
			);
			if (fails) await assert.rejects(using, /callback failed/);
			else await using;
			assert.ok(callbackBytes?.every((byte) => byte === 0));
		}
		assert.deepEqual(vault.calls, ["active", "first", "first"]);
		assert.ok(vault.returned.every((key) => key.length === 32 && key.every((byte) => byte === 0)));
		assert.ok(vault.keys.get("first")?.every((byte) => byte === 0x6a));
	});

	it("keeps the winning ciphertext when a stale replacement finishes after it", async (t) => {
		const vault = keyVault();
		const w = await world(t, { vaults: [vault.backend] });
		const token = await w.secrets().put({ owner: OWNER, vault: VAULT, value: encode("same value") }, context);
		const before = w.row(token)!;
		const expected = await reads(w.secrets, token, "same value");
		const gate = vault.pauseNextActive();
		const stale = assert.rejects(
			w.secrets().replace({ owner: OWNER, token, expected, value: encode("stale") }, context),
			secretError("changed", "Secret value changed"),
		);
		await gate.started;
		let winner: ReturnType<typeof w.row>;
		try {
			await w.secrets().replace({ owner: OWNER, token, expected, value: encode("same value") }, context);
			winner = w.row(token)!;
			for (const column of ["nonce", "ciphertext", "tag", "revision"]) {
				assert.notEqual(winner[column], before[column]);
			}
		} finally {
			gate.resume();
		}
		await stale;
		assert.deepEqual(w.row(token), winner);
		await reads(w.secrets, token, "same value");
	});

	it("uses the persisted key version for reads and the existing vault's active key for replacements", async (t) => {
		const vault = keyVault();
		const otherVault = keyVault("test.other", 0x35);
		const w = await world(t, { vaults: [vault.backend, otherVault.backend] });
		const token = await w.secrets().put({ owner: OWNER, vault: VAULT, value: encode("old") }, context);
		vault.rotate("second", 0x4b);
		await w.restart();
		const expected = await reads(w.secrets, token, "old");
		await w.secrets().replace({ owner: OWNER, token, expected, value: encode("new") }, context);
		assert.equal(w.row(token)!.keyReference, "second");
		assert.equal(w.row(token)!.vault, VAULT);
		await reads(w.secrets, token, "new");
		assert.deepEqual(otherVault.calls, []);
	});

	it("can remove a row twice without consulting an unavailable vault", async (t) => {
		const vault = keyVault();
		const w = await world(t, { vaults: [vault.backend] });
		const token = await w.secrets().put({ owner: OWNER, vault: VAULT, value: encode("remove") }, context);
		vault.setAvailability("unavailable");
		await w.secrets().remove({ owner: OWNER, token }, context);
		await w.secrets().remove({ owner: OWNER, token }, context);
		assert.equal(w.row(token), undefined);
		assert.deepEqual(vault.calls, ["active"]);
	});

	it("enforces the common size limit and sanitizes missing, wrong and malformed keys", async (t) => {
		const vault = keyVault();
		const w = await world(t, { vaults: [vault.backend] });
		const put = (value: Uint8Array) => w.secrets().put({ owner: OWNER, vault: VAULT, value }, context);
		await assert.rejects(put(new Uint8Array(MAX_SECRET_VALUE_BYTES + 1)));
		vault.setAvailability("user-action-required");
		await assert.rejects(
			put(encode("test")),
			secretError("user_action_required", "Secret vault requires user action"),
		);
		assert.deepEqual(vault.calls, []);
		vault.setAvailability("available");
		const token = await put(new Uint8Array(MAX_SECRET_VALUE_BYTES));
		const get = () => w.secrets().get({ owner: OWNER, token }, context);
		await withSecret(
			w.secrets(),
			{ owner: OWNER, token },
			(value) => assert.equal(value.length, MAX_SECRET_VALUE_BYTES),
			context,
		);
		vault.keys.delete("first");
		await assert.rejects(get(), secretError("item_missing", "Secret value is missing"));
		vault.keys.set("first", new Uint8Array(32).fill(9));
		await assert.rejects(get(), accessDenied);
		vault.keys.set("first", new Uint8Array(31).fill(9));
		await assert.rejects(get(), secretError("vault_failed", "Secret vault failed"));
		assert.ok(vault.returned.every((key) => key.every((byte) => byte === 0)));
	});

	it("refuses ciphertext moved to another token even under the same key", async (t) => {
		const vault = keyVault();
		const w = await world(t, { vaults: [vault.backend] });
		const put = (value: string) => w.secrets().put({ owner: OWNER, vault: VAULT, value: encode(value) }, context);
		const source = w.row(await put("source"))!;
		const token = await put("target");
		w.database
			.prepare(`UPDATE ${TABLE} SET nonce = ?, ciphertext = ?, tag = ? WHERE token = ?`)
			.run(source.nonce!, source.ciphertext!, source.tag!, token);
		await assert.rejects(w.secrets().get({ owner: OWNER, token }, context), accessDenied);
	});

	it("refuses a malformed nonce or tag without leaking diagnostics or retaining key bytes", async (t) => {
		const vault = keyVault();
		const w = await world(t, { vaults: [vault.backend] });
		const token = await w.secrets().put({ owner: OWNER, vault: VAULT, value: encode("test") }, context);
		const row = w.row(token)!;
		const update = w.database.prepare(`UPDATE ${TABLE} SET nonce = ?, tag = ? WHERE token = ?`);
		for (const [nonce, tag] of [
			["invalid", row.tag!],
			[row.nonce!, "invalid"],
		]) {
			update.run(nonce!, tag!, token);
			await assert.rejects(w.secrets().get({ owner: OWNER, token }, context), accessDenied);
		}
		assert.ok(vault.returned.every((key) => key.every((byte) => byte === 0)));
	});

	it("backs up ciphertext without the external key and restores with the referenced key only", async (t) => {
		const root = await directory(t);
		const path = join(root, "backup.sqlite");
		const vault = keyVault();
		const otherVault = keyVault(VAULT, 0xa3);
		const original = await world(t, { vaults: [vault.backend] });
		const marker = "external-vault-backup-test-credential";
		const token = await original.secrets().put({ owner: OWNER, vault: VAULT, value: encode(marker) }, context);
		await backup(original.database, path);
		const bytes = await readFile(path);
		assert.ok(!bytes.includes(marker));
		assert.ok(!bytes.includes(Buffer.from(vault.keys.get("first")!)));
		const restored = await world(t, { path, vaults: [otherVault.backend] });
		assert.deepEqual(restored.row(token), original.row(token));
		await assert.rejects(restored.secrets().get({ owner: OWNER, token }, context), accessDenied);
		otherVault.keys.delete("first");
		await assert.rejects(
			restored.secrets().get({ owner: OWNER, token }, context),
			secretError("item_missing", "Secret value is missing"),
		);
		otherVault.keys.set("first", vault.keys.get("first")!.slice());
		await reads(restored.secrets, token, marker);
	});
});

describe("the file key custodian", () => {
	it("keeps its key beside dataDir, denies missing or unsafe keys and reads again after key recovery", async (t) => {
		const root = await directory(t);
		const dataDir = join(root, "data");
		await mkdir(dataDir);
		const w = await world(t, { dataDir, path: join(dataDir, "store.sqlite") });
		const keyPath = join(root, ".data.secrets-key");
		const marker = "file-vault-test-credential";
		const put = (value: string) =>
			w.secrets().put({ owner: OWNER, vault: FILE_VAULT, value: encode(value) }, context);
		const [token, concurrent] = await Promise.all([put(marker), put("second")]);
		assert.equal((await stat(keyPath)).mode & 0o777, 0o600);
		assert.equal(w.row(token)!.vault, FILE_VAULT);
		assert.equal(w.row(token)!.keyReference, w.row(concurrent)!.keyReference);
		await reads(w.secrets, concurrent, "second");
		assert.equal(JSON.stringify(w.row(token)).includes(marker), false);
		const recoveryKey = await readFile(keyPath);
		t.after(() => {
			recoveryKey.fill(0);
		});
		assert.equal(recoveryKey.length, 32);
		await reads(w.secrets, token, marker);
		await chmod(keyPath, 0o644);
		await assert.rejects(w.secrets().get({ owner: OWNER, token }, context), accessDenied);
		await unlink(keyPath);
		await w.restart();
		await assert.rejects(w.secrets().get({ owner: OWNER, token }, context), accessDenied);
		await assert.rejects(stat(keyPath), { code: "ENOENT" });
		await writeFile(keyPath, recoveryKey, { flag: "wx", mode: 0o600 });
		await reads(w.secrets, token, marker);
	});
});
