// Secrets and the sealed file vault: owner-bound tokens, encryption, byte clearing and retryable vault cleanup.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import { NodeSqliteDatabase, openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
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
import { eventually } from "../../../test/until.ts";
import { FILE_VAULT, Secrets, withSecret } from "../contract.server.ts";
import secretsServer from "../server.ts";
import { serveSecrets } from "../store.ts";
import { type SecretVaultBackend, SecretVaultBackends, serveSecretVaultBackends } from "../vaults.ts";

const VAULT = "test.memory";
const OWNER = "thing:owner";
const OTHER_OWNER = "thing:other";

/** The production core without its machine-specific built-in vault contributions. */
const coreFacet = defineFacet((host) => {
	serveSecretVaultBackends(host);
	serveSecrets(host);
});

/** One in-memory vault whose values stand in for storage outside Chord. */
function memoryVault(): MemoryVault {
	let next = 1;
	let available = true;
	let getError: Error | undefined;
	let removeFailures = 0;
	const entries = new Map<string, { readonly owner: string; readonly value: Uint8Array }>();
	const implementation: SecretVaultBackend = {
		id: VAULT,
		maxValueBytes: 64,
		availability: () => (available ? "available" : "unavailable"),
		put: async (owner, value) => {
			const reference = `value-${next++}`;
			entries.set(reference, { owner, value: value.slice() });
			return reference;
		},
		get: async (owner, reference) => {
			if (getError !== undefined) throw getError;
			const entry = entries.get(reference);
			if (entry === undefined) throw new PluginError("secrets.item_missing", "leaked missing value");
			if (entry.owner !== owner) throw new PluginError("secrets.access_denied", "leaked owner");
			return entry.value.slice();
		},
		remove: async (owner, reference) => {
			if (removeFailures > 0) {
				removeFailures--;
				throw new PluginError("secrets.vault_failed", "leaked remove failure");
			}
			const entry = entries.get(reference);
			if (entry === undefined) return;
			if (entry.owner !== owner) throw new PluginError("secrets.access_denied", "leaked owner");
			entries.delete(reference);
		},
	};
	return {
		facet: defineFacet((_host, self) => self.contribute(SecretVaultBackends, [implementation])),
		entries,
		setAvailable: (nextAvailable) => {
			available = nextAvailable;
		},
		failGet: (error) => {
			getError = error;
		},
		failRemove: () => {
			removeFailures++;
		},
	};
}

type MemoryVault = {
	readonly facet: ReturnType<typeof defineFacet>;
	readonly entries: ReadonlyMap<string, { readonly owner: string; readonly value: Uint8Array }>;
	readonly setAvailable: (available: boolean) => void;
	readonly failGet: (error: Error | undefined) => void;
	readonly failRemove: () => void;
};

/** A source host over one retained SQLite database, restartable without losing the Secrets tables. */
async function world(t: TestContext) {
	const database = new DatabaseSync(":memory:");
	const store = await openStore(sqliteBackend(new NodeSqliteDatabase(database)), context);
	const vault = memoryVault();
	const errors: unknown[] = [];
	let host: Host<P3Principal>;
	const start = async () => {
		host = createHost<P3Principal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (error) => errors.push(error),
		});
		const loaded = await host.load(
			[
				{ name: "@earendil-works/p3-secrets", facet: coreFacet },
				{ name: "@test/memory-vault", facet: vault.facet },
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
		vault,
		errors,
		secrets: () => secrets,
		restart: async () => {
			await host.close(context);
			secrets = await start();
		},
	};
}

/** A restartable production Secrets host with its SQLite file inside `dataDir` and its key beside that directory. */
async function fileWorld(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), "p3-secrets-file-"));
	const dataDir = join(root, "data");
	await mkdir(dataDir);
	const path = join(dataDir, "store.sqlite");
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	let host: Host<P3Principal>;
	const runtime = defineFacet((facetHost) => {
		facetHost.serve(ServerRuntime, {
			compose: () =>
				({
					dataDir,
					get host() {
						return host;
					},
					store,
				}) as unknown as ServerRuntime,
		});
	});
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
		await rm(root, { recursive: true, force: true });
	});
	return {
		dataDir,
		path,
		keyPath: join(dirname(dataDir), `.${basename(dataDir)}.secrets-key`),
		secrets: () => secrets,
		restart: async () => {
			await host.close(context);
			secrets = await start();
		},
	};
}

/** Bytes as text for test assertions only. */
function text(value: Uint8Array): string {
	return new TextDecoder().decode(value);
}

/** Matches one safe Secrets error exactly. */
function secretError(code: string, message: string): (error: unknown) => boolean {
	return (error) => error instanceof PluginError && error.code === `secrets.${code}` && error.message === message;
}

describe("the sealed file vault", () => {
	it("keeps only ciphertext in Chord, keeps its private key outside dataDir and denies a restore without that key", async (t) => {
		const w = await fileWorld(t);
		const marker = "file-vault-private-marker-4d551b43";
		const token = await w
			.secrets()
			.put({ owner: OWNER, vault: FILE_VAULT, value: new TextEncoder().encode(marker) }, context);

		const database = new DatabaseSync(w.path, { readOnly: true });
		try {
			const row = database.prepare('SELECT * FROM "secrets.file-store:secrets.file-values"').get()!;
			assert.equal(JSON.stringify(row).includes(marker), false);
		} finally {
			database.close();
		}
		assert.equal(w.keyPath.startsWith(`${w.dataDir}/`), false);
		assert.equal((await stat(w.keyPath)).mode & 0o077, 0);
		assert.equal((await readFile(w.keyPath)).byteLength, 32);
		await withSecret(w.secrets(), { owner: OWNER, token }, (value) => assert.equal(text(value), marker), context);

		await unlink(w.keyPath);
		await w.restart();
		await assert.rejects(
			w.secrets().get({ owner: OWNER, token }, context),
			secretError("access_denied", "Secret vault denied access"),
		);
	});
});

describe("the Secrets core", () => {
	it("stores only an opaque owner-bound token and clears callback bytes", async (t) => {
		const w = await world(t);
		const original = new TextEncoder().encode("baseline credential value");
		const token = await w.secrets().put({ owner: OWNER, vault: VAULT, value: original }, context);
		assert.equal(token.includes("baseline"), false);
		assert.equal(w.vault.entries.size, 1);

		const stored = w.database.prepare('SELECT * FROM "secrets.store:secrets.entries"').get()!;
		assert.equal(JSON.stringify(stored).includes("baseline credential value"), false);
		assert.equal(stored.owner, OWNER);
		assert.equal(stored.vault, VAULT);

		const read = await w.secrets().get({ owner: OWNER, token }, context);
		assert.equal(text(read.value), "baseline credential value");
		read.value.fill(0);
		let callbackBytes: Uint8Array | undefined;
		await withSecret(
			w.secrets(),
			{ owner: OWNER, token },
			(value) => {
				callbackBytes = value;
				assert.equal(text(value), "baseline credential value");
			},
			context,
		);
		assert.equal(
			callbackBytes?.every((byte) => byte === 0),
			true,
		);
		let rejectedBytes: Uint8Array | undefined;
		await assert.rejects(
			withSecret(
				w.secrets(),
				{ owner: OWNER, token },
				(value) => {
					rejectedBytes = value;
					throw new Error("callback failed");
				},
				context,
			),
			/callback failed/,
		);
		assert.equal(
			rejectedBytes?.every((byte) => byte === 0),
			true,
		);

		await assert.rejects(
			w.secrets().get({ owner: OTHER_OWNER, token }, context),
			secretError("unavailable", "Secret is unavailable"),
		);
	});

	it("replaces immutably and refuses a stale revision", async (t) => {
		const w = await world(t);
		const token = await w
			.secrets()
			.put({ owner: OWNER, vault: VAULT, value: new TextEncoder().encode("first") }, context);
		const first = await w.secrets().get({ owner: OWNER, token }, context);
		first.value.fill(0);
		const nextRevision = await w.secrets().replace(
			{
				owner: OWNER,
				token,
				expected: first.revision,
				value: new TextEncoder().encode("second"),
			},
			context,
		);
		assert.notEqual(nextRevision, first.revision);
		assert.equal(w.vault.entries.size, 1);
		await assert.rejects(
			w.secrets().replace(
				{
					owner: OWNER,
					token,
					expected: first.revision,
					value: new TextEncoder().encode("stale"),
				},
				context,
			),
			secretError("changed", "Secret value changed"),
		);
		assert.equal(w.vault.entries.size, 1);
		const current = await w.secrets().get({ owner: OWNER, token }, context);
		assert.equal(text(current.value), "second");
		current.value.fill(0);
	});

	it("removes a vault item once and is safe to repeat", async (t) => {
		const w = await world(t);
		const token = await w
			.secrets()
			.put({ owner: OWNER, vault: VAULT, value: new TextEncoder().encode("remove me") }, context);
		await w.secrets().remove({ owner: OWNER, token }, context);
		assert.equal(w.vault.entries.size, 0);
		assert.equal(w.database.prepare('SELECT count(*) AS n FROM "secrets.store:secrets.entries"').get()!.n, 0);
		await w.secrets().remove({ owner: OWNER, token }, context);
	});

	it("sanitizes vault failures and enforces availability and size", async (t) => {
		const w = await world(t);
		await assert.rejects(
			w.secrets().put({ owner: OWNER, vault: VAULT, value: new Uint8Array(65) }, context),
			secretError("value_too_large", "Secret value is too large for this vault"),
		);
		w.vault.setAvailable(false);
		await assert.rejects(
			w.secrets().put({ owner: OWNER, vault: VAULT, value: new Uint8Array([1]) }, context),
			secretError("vault_unavailable", "Secret vault is unavailable"),
		);
		w.vault.setAvailable(true);
		const token = await w.secrets().put({ owner: OWNER, vault: VAULT, value: new Uint8Array([1]) }, context);
		w.vault.failGet(new PluginError("secrets.item_missing", "leaked sensitive provider output"));
		await assert.rejects(
			w.secrets().get({ owner: OWNER, token }, context),
			secretError("item_missing", "Secret value is missing"),
		);
	});

	it("records failed stale-item cleanup and retries it after restart", async (t) => {
		const w = await world(t);
		const token = await w
			.secrets()
			.put({ owner: OWNER, vault: VAULT, value: new TextEncoder().encode("old") }, context);
		w.vault.failRemove();
		await w.secrets().replace({ owner: OWNER, token, value: new TextEncoder().encode("new") }, context);
		assert.equal(w.vault.entries.size, 2);
		assert.equal(w.database.prepare('SELECT count(*) AS n FROM "secrets.store:secrets.garbage"').get()!.n, 1);
		await w.restart();
		await eventually(
			() => w.database.prepare('SELECT count(*) AS n FROM "secrets.store:secrets.garbage"').get()!.n,
			(count) => count === 0,
		);
		assert.equal(w.vault.entries.size, 1);
		const current = await w.secrets().get({ owner: OWNER, token }, context);
		assert.equal(text(current.value), "new");
		current.value.fill(0);
	});
});
