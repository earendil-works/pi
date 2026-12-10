// Two real file custodians over the Things, Secrets and Provider stores, including interrupted writes.

import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import fs, { rename, stat } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type Provider,
	type Reference,
	type ThingId,
	withCancel,
} from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { OneThing, ThingRecords } from "@earendil-works/p4/v1/server";
import { ModelProviderStore } from "@earendil-works/p4/v1/server/providers";
import { SECRETS_OWNER } from "@earendil-works/p4/v1/server/secrets";
import { ids } from "@earendil-works/p4/v1/testing";
import { fauxProvider } from "@earendil-works/p4/v1/worker";
import { RecordWrites } from "../../../src/things/thing-records.ts";
import { eventually } from "../../../test/until.ts";
import { own } from "../../providers/test/own-ids.ts";
import { type ProvidersServer, providersServer, storedProvider } from "../../providers/test/server-world.ts";
import { Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { FileVaults, fileVaultKeyPath, provisionFileVaultKey } from "../file-vault.ts";
import { secretsPlugin } from "../plugin.ts";
import { creationLock, VaultMigration } from "../vault-migration.ts";
import type { RegisteredVault, VaultSelection } from "../vault-selection.ts";

const VALUE = Uint8Array.of(1, 3, 5);

async function storesOf(server: ProvidersServer) {
	const secrets = await server.host.get(Secrets, {}, context);
	const things = await server.host.get(ThingRecords, {}, context);
	const values = await server.host.get(EncryptedValueStore, {}, context);
	const migration = await server.host.get(VaultMigration, {}, context);
	const vault = (await server.host.get(OneThing, { kind: FileVaultKind.name }, context)).thing.value;
	assert.ok(vault);
	const dataDir = dirname(server.w.path);
	return { secrets, things, values, migration, vault, dataDir, files: new FileVaults(() => dataDir) };
}

type Stores = Awaited<ReturnType<typeof storesOf>>;

async function makeVault(server: ProvidersServer) {
	const { person } = await server.things.machineOwner({}, context);
	return server.things.make(
		{
			kind: FileVaultKind.name,
			workspace: server.pi,
			name: "Secondary key vault",
			input: {},
			by: { kind: "person", person },
		},
		context,
	);
}

async function prepareVault(
	server: ProvidersServer,
	migration: Reference<typeof VaultMigration>,
	ctx: Context = context,
) {
	const { person } = await server.things.machineOwner({}, context);
	return migration.prepare({ kind: FileVaultKind.name, person, name: "Secondary key vault", input: {} }, ctx);
}

async function readSaved({ secrets }: Stores, thing: ThingId, token: string) {
	await withSecret(
		secrets,
		{ thing, token },
		(value) => {
			assert.ok(timingSafeEqual(value, VALUE), "decrypted value changed");
		},
		context,
	);
}

async function rowOf({ things, values }: Stores, thing: ThingId, token: string) {
	const [record] = (await things.records.one.page({ owner: SECRETS_OWNER, thing, token }, 1, context)).items;
	assert.ok(record);
	const binding = { thing, token };
	const row = await values.read(binding, context);
	assert.ok(row);
	return { binding, row };
}

function interruptAfterCommit(t: TestContext, reached: () => boolean) {
	const interrupted = withCancel(context);
	const exec = DatabaseSync.prototype.exec;
	const gate = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
		exec.call(this, sql);
		if (sql !== "COMMIT" || !reached()) return;
		gate.mock.restore();
		interrupted.cancel(new Error("interrupted after commit"));
	});
	return interrupted.context;
}

function assertPrepared(
	state: VaultSelection,
): asserts state is VaultSelection & { activeMigration: { target: RegisteredVault } } {
	assert.ok(
		state.activeMigration && "target" in state.activeMigration && state.activeMigration.target.fingerprint !== null,
	);
}

function assertMoving(state: VaultSelection) {
	assert.ok(state.activeMigration && "source" in state.activeMigration);
}

describe("the private file migration", () => {
	it("uses a second vault of the same kind without consulting the source key during preparation", async () => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const { migration, dataDir, vault } = stores;
			const thing = await server.thing();
			const saved = await stores.secrets.put({ thing, value: VALUE }, context);
			const path = fileVaultKeyPath(dataDir, vault);
			await rename(path, `${path}.retained`);
			const ready = await prepareVault(server, migration);
			assertPrepared(ready);
			assert.equal(ready.primaryVault?.vault, vault);
			const target = ready.activeMigration.target.vault;
			assert.notEqual(target, vault);
			const vaultRows = () => server.w.rows("things").filter((row) => row.kind === FileVaultKind.name);
			assert.equal(vaultRows().length, 2);
			assert.equal(vaultRows().find((row) => row.thing === vault)?.fixed, 1);
			assert.equal(vaultRows().find((row) => row.thing === target)?.fixed, 0);
			assert.equal((await server.host.get(OneThing, { kind: FileVaultKind.name }, context)).thing.value, vault);
			await rename(`${path}.retained`, path);
			await migration.switchVault({}, context);
			await migration.finish({}, context);
			assert.deepEqual(await migration.status({}, context), {
				primaryVault: ready.activeMigration.target,
				activeMigration: null,
			});
			assert.equal(vaultRows().length, 2);
			assert.ok((await stat(path)).isFile());
			await rename(path, `${path}.retained`);
			await readSaved(stores, thing, saved);
			const fresh = await stores.secrets.put({ thing, value: VALUE }, context);
			assert.equal((await rowOf(stores, thing, fresh)).row.vault, target);
		} finally {
			await server.close();
		}
	});

	it("refuses to provision a missing or non-vault Thing", async () => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const thing = await server.thing();
			const { person } = await server.things.machineOwner({}, context);
			await assert.rejects(
				stores.migration.prepare({ kind: NotesKind.name, person, name: "Not a vault", input: {} }, context),
				{ code: "pi.secrets.vault-failed" },
			);
			assert.ok(!server.w.rows("things").some((row) => row.name === "Not a vault"));
			const removed = await makeVault(server);
			await server.things.remove({ workspace: server.pi, thing: removed }, context);
			for (const vault of [thing, removed]) {
				await stores.values.advance({ kind: "prepare", vault }, context);
				await assert.rejects(prepareVault(server, stores.migration), { code: "pi.secrets.vault-failed" });
				await assert.rejects(stat(fileVaultKeyPath(stores.dataDir, vault)), { code: "ENOENT" });
				await stores.migration.cancel({}, context);
			}
			assert.equal((await stores.migration.status({}, context)).primaryVault?.vault, stores.vault);
		} finally {
			await server.close();
		}
	});

	it("refuses to switch when the destination is deleted after its key is loaded", async (t) => {
		const server = await providersServer();
		try {
			const { migration, vault } = await storesOf(server);
			const ready = await prepareVault(server, migration);
			assertPrepared(ready);
			const target = ready.activeMigration.target.vault;
			const load = FileVaults.prototype.loadKey;
			t.mock.method(
				FileVaults.prototype,
				"loadKey",
				async function (this: FileVaults, ...args: Parameters<typeof load>) {
					const key = await load.call(this, ...args);
					if (args[0] === target) await server.things.remove({ workspace: server.pi, thing: target }, context);
					return key;
				},
			);
			await assert.rejects(migration.switchVault({}, context), { code: "pi.secrets.vault-failed" });
			assert.deepEqual(await migration.status({}, context), ready);
			await migration.cancel({}, context);
			assert.equal((await migration.status({}, context)).primaryVault?.vault, vault);
		} finally {
			await server.close();
		}
	});

	it("a lost reply to destination creation leaves the primary vault unchanged", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const thing = await server.thing();
			const token = await stores.secrets.put({ thing, value: VALUE }, context);
			const ordinaryVaults = () =>
				server.w.rows("things").filter((row) => row.kind === FileVaultKind.name && row.fixed === 0);
			const interrupted = interruptAfterCommit(t, () => ordinaryVaults().length === 1);
			await assert.rejects(prepareVault(server, stores.migration, interrupted), /interrupted after commit/);
			const abandoned = ordinaryVaults()[0];
			assert.ok(typeof abandoned?.thing === "string");
			assert.equal((await stores.migration.status({}, context)).activeMigration, null);
			await assert.rejects(stat(fileVaultKeyPath(stores.dataDir, ids.thing(abandoned.thing))), { code: "ENOENT" });
			await readSaved(stores, thing, token);
			const ready = await prepareVault(server, stores.migration);
			assertPrepared(ready);
			assert.notEqual(ready.activeMigration.target.vault, abandoned.thing);
			assert.equal(ready.primaryVault?.vault, stores.vault);
		} finally {
			await server.close();
		}
	});

	it("a lost reply to destination registration leaves the primary vault unchanged", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const thing = await server.thing();
			const token = await stores.secrets.put({ thing, value: VALUE }, context);
			const interrupted = interruptAfterCommit(t, () => {
				using db = new DatabaseSync(server.w.path, { readOnly: true });
				return (
					db
						.prepare(`SELECT 1 FROM chord_revisions r JOIN chord_documents d ON r.document_id=d.id
					WHERE d.kind='pi.secrets.vault-custody' AND json_type(r.content, '$.activeMigration.target')='object'`)
						.get() !== undefined
				);
			});
			await assert.rejects(prepareVault(server, stores.migration, interrupted), /interrupted after commit/);
			const state = await stores.migration.status({}, context);
			assert.ok(state.activeMigration && "target" in state.activeMigration);
			const { vault: target, fingerprint } = state.activeMigration.target;
			assert.equal(fingerprint, null);
			assert.equal(state.primaryVault?.vault, stores.vault);
			await readSaved(stores, thing, token);
			const ready = await prepareVault(server, stores.migration);
			assertPrepared(ready);
			assert.equal(ready.activeMigration.target.vault, target);
		} finally {
			await server.close();
		}
	});

	it("reuses a prepared key across restart, refuses a substituted key, and can cancel before cutover", async () => {
		let server = await providersServer();
		try {
			let stores = await storesOf(server);
			const thing = await server.thing();
			const token = await stores.secrets.put({ thing, value: VALUE }, context);
			const target = await makeVault(server);
			const preparing = await stores.values.advance({ kind: "prepare", vault: target }, context);
			assert.deepEqual(preparing.activeMigration, {
				target: { vault: target, fingerprint: null },
			});
			await assert.rejects(stores.migration.switchVault({}, context), { code: "pi.secrets.vault-failed" });
			const fingerprint = await provisionFileVaultKey(stores.dataDir, target);
			await server.w.crash(context);
			server = await server.restart();
			stores = await storesOf(server);
			const ready = await prepareVault(server, stores.migration);
			assert.deepEqual(ready.activeMigration, {
				target: { vault: target, fingerprint },
			});
			assert.deepEqual(ready.primaryVault, preparing.primaryVault);
			const path = fileVaultKeyPath(stores.dataDir, target);
			await rename(dirname(path), `${dirname(path)}.retained`);
			await provisionFileVaultKey(stores.dataDir, target);
			await assert.rejects(stores.migration.switchVault({}, context), { code: "pi.secrets.key-missing" });
			await stores.migration.cancel({}, context);
			assert.equal((await stores.migration.status({}, context)).activeMigration, null);
			await readSaved(stores, thing, token);
		} finally {
			await server.close();
		}
	});

	it("does not let a delayed prepare recreate the published key", async (t) => {
		const server = await providersServer();
		try {
			const { migration, values, dataDir } = await storesOf(server);
			const target = await makeVault(server);
			await values.advance({ kind: "prepare", vault: target }, context);
			const directory = dirname(fileVaultKeyPath(dataDir, target));
			const reading = Promise.withResolvers<void>();
			const deliver = Promise.withResolvers<void>();
			const lstat = fs.lstat;
			let paused = false;
			const gate = t.mock.method(fs, "lstat", async (...args: Parameters<typeof lstat>) => {
				if (!paused && args[0] === directory) {
					paused = true;
					reading.resolve();
					await deliver.promise;
				}
				return lstat(...args);
			});
			syncBuiltinESMExports();
			const first = prepareVault(server, migration);
			try {
				await Promise.race([reading.promise, first.then(() => assert.fail("prepare did not reach provisioning"))]);
				const second = (async () => {
					assertPrepared(await prepareVault(server, migration));
					assertMoving(await migration.switchVault({}, context));
					await migration.finish({}, context);
					await rename(directory, `${directory}.retained`);
				})();
				let secondDone = false;
				void second.then(
					() => {
						secondDone = true;
					},
					() => {
						secondDone = true;
					},
				);
				try {
					const name = `${secretsPlugin.id("vault-migration")}:${dataDir}`;
					// Either the second attempt queues behind provisioning or it has already run the whole migration.
					await eventually(
						() => navigator.locks.query(),
						(state) =>
							secondDone ||
							(state.held?.some((lock) => lock.name === name) === true &&
								state.pending?.some((lock) => lock.name === name) === true),
					);
					deliver.resolve();
					await first;
					await second;
					assert.equal((await migration.status({}, context)).activeMigration, null);
					await assert.rejects(
						stat(directory),
						{ code: "ENOENT" },
						"a delayed prepare recreated the published key",
					);
				} finally {
					deliver.resolve();
					await Promise.allSettled([second]);
				}
			} finally {
				deliver.resolve();
				await Promise.allSettled([first]);
				gate.mock.restore();
				syncBuiltinESMExports();
			}
		} finally {
			await server.close();
		}
	});

	it("keeps a committed put when its response is lost before cutover", async (t) => {
		let server = await providersServer();
		try {
			let stores = await storesOf(server);
			const thing = await server.thing();
			const interrupted = interruptAfterCommit(t, () =>
				server.w.rows("secrets").some((row) => row.thing === thing && row.committed === 1),
			);
			await assert.rejects(stores.secrets.put({ thing, value: VALUE }, interrupted), /interrupted after commit/);
			const [record] = (await stores.things.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items;
			assert.ok(record);
			const binding = { thing, token: record.token };
			assert.ok(await stores.values.read(binding, context), "lost response discarded a committed put");
			await server.w.crash(context);
			server = await server.restart();
			stores = await storesOf(server);
			await prepareVault(server, stores.migration);
			const switched = await stores.migration.switchVault({}, context);
			assertMoving(switched);
			await stores.migration.finish({}, context);
			assert.equal((await stores.values.read(binding, context))?.vault, switched.primaryVault?.vault);
			await readSaved(stores, thing, binding.token);
		} finally {
			await server.close();
		}
	});

	it("an interrupted switch before publication leaves source creation open", async () => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const thing = await server.thing();
			const ready = await prepareVault(server, stores.migration);
			assertPrepared(ready);
			const interrupted = withCancel(context);
			await navigator.locks.request(creationLock(stores.dataDir), { mode: "shared" }, async () => {
				const switching = assert.rejects(stores.migration.switchVault({}, interrupted.context));
				try {
					await eventually(
						() => navigator.locks.query(),
						(state) => state.pending?.some((lock) => lock.name === creationLock(stores.dataDir)) === true,
					);
					interrupted.cancel(new Error("interrupted before publication"));
					await switching;
				} finally {
					interrupted.cancel();
					await switching;
				}
			});
			assert.deepEqual(await stores.migration.status({}, context), ready);
			const token = await stores.secrets.put({ thing, value: VALUE }, context);
			assert.equal((await rowOf(stores, thing, token)).row.vault, stores.vault);
			await stores.migration.cancel({}, context);
			await readSaved(stores, thing, token);
		} finally {
			await server.close();
		}
	});

	it("recovers a lost reply to active vault publication", async (t) => {
		let server = await providersServer();
		try {
			let stores = await storesOf(server);
			const thing = await server.thing();
			const original = await stores.secrets.put({ thing, value: VALUE }, context);
			const ready = await prepareVault(server, stores.migration);
			assertPrepared(ready);
			const interrupted = interruptAfterCommit(t, () => {
				using db = new DatabaseSync(server.w.path, { readOnly: true });
				return (
					db
						.prepare(`SELECT 1 FROM chord_revisions r JOIN chord_documents d ON r.document_id=d.id
					WHERE d.kind='pi.secrets.vault-custody' AND json_type(r.content, '$.activeMigration.source')='object'`)
						.get() !== undefined
				);
			});
			await assert.rejects(stores.migration.switchVault({}, interrupted), /interrupted after commit/);
			await server.w.crash(context);
			server = await server.restart();
			stores = await storesOf(server);
			const state = await stores.migration.status({}, context);
			assertMoving(state);
			assert.deepEqual(state.primaryVault, ready.activeMigration.target);
			assert.deepEqual(state.activeMigration, { source: ready.primaryVault });
			assert.deepEqual(await stores.migration.switchVault({}, context), state);
			const fresh = await stores.secrets.put({ thing, value: VALUE }, context);
			assert.equal((await rowOf(stores, thing, fresh)).row.vault, state.primaryVault?.vault);
			await readSaved(stores, thing, original);
			await stores.migration.finish({}, context);
			await readSaved(stores, thing, original);
		} finally {
			await server.close();
		}
	});

	it("reopens on the correct custodian across Secrets facet reloads", async () => {
		const server = await providersServer();
		try {
			let stores = await storesOf(server);
			const thing = await server.thing();
			const saved = await stores.secrets.put({ thing, value: VALUE }, context);
			await prepareVault(server, stores.migration);
			await server.w.reload(secretsPlugin.name, context);
			stores = await storesOf(server);
			assertPrepared(await stores.migration.status({}, context));
			const before = await stores.secrets.put({ thing, value: VALUE }, context);
			assert.equal((await rowOf(stores, thing, before)).row.vault, stores.vault);
			const switched = await stores.migration.switchVault({}, context);
			assertMoving(switched);
			await server.w.reload(secretsPlugin.name, context);
			stores = await storesOf(server);
			const after = await stores.secrets.put({ thing, value: VALUE }, context);
			assert.equal((await rowOf(stores, thing, after)).row.vault, switched.primaryVault?.vault);
			await stores.migration.finish({}, context);
			const path = fileVaultKeyPath(stores.dataDir, stores.vault);
			await rename(path, `${path}.retained`);
			for (const token of [saved, before, after]) await readSaved(stores, thing, token);
		} finally {
			await server.close();
		}
	});

	it("pauses only creation and rejects a put that already selected the source", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const { secrets, migration } = stores;
			const thing = await server.thing();
			const keep = await secrets.put({ thing, value: VALUE }, context);
			const remove = await secrets.put({ thing, value: VALUE }, context);
			await prepareVault(server, migration);
			const encrypting = Promise.withResolvers<void>();
			const deliver = Promise.withResolvers<void>();
			const loadKey = FileVaults.prototype.loadKey;
			const gate = t.mock.method(
				FileVaults.prototype,
				"loadKey",
				async function (this: FileVaults, ...args: Parameters<typeof loadKey>) {
					gate.mock.restore();
					const key = await loadKey.apply(this, args);
					encrypting.resolve();
					await deliver.promise;
					return key;
				},
			);
			const old = assert.rejects(secrets.put({ thing, value: VALUE }, context), { code: "pi.secrets.vault-failed" });
			try {
				await Promise.race([encrypting.promise, old.then(() => assert.fail("put did not reach the source key"))]);
				await navigator.locks.request(creationLock(stores.dataDir), async () => {
					await assert.rejects(secrets.put({ thing, value: VALUE }, context), { code: "pi.secrets.vault-failed" });
					await readSaved(stores, thing, keep);
					await secrets.replace({ thing, token: keep, value: VALUE }, context);
					await secrets.remove({ thing, token: remove }, context);
					await assert.rejects(secrets.get({ thing, token: remove }, context), {
						code: "pi.secrets.access-denied",
					});
				});
				const switched = await migration.switchVault({}, context);
				assertMoving(switched);
				deliver.resolve();
				await old;
				const retry = await secrets.put({ thing, value: VALUE }, context);
				assert.equal((await rowOf(stores, thing, retry)).row.vault, switched.primaryVault?.vault);
				assert.equal(server.w.rows("secrets").filter((row) => row.committed === 0).length, 0);
			} finally {
				deliver.resolve();
				await old;
			}
		} finally {
			await server.close();
		}
	});

	it("waits for a source promotion already on its commit line", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const thing = await server.thing();
			await prepareVault(server, stores.migration);
			const entered = Promise.withResolvers<void>();
			const deliver = Promise.withResolvers<void>();
			const commit = RecordWrites.prototype.commit;
			const gate = t.mock.method(
				RecordWrites.prototype,
				"commit",
				async function (this: RecordWrites, ...args: Parameters<typeof commit>) {
					gate.mock.restore();
					entered.resolve();
					await deliver.promise;
					return commit.apply(this, args);
				},
			);
			const put = stores.secrets.put({ thing, value: VALUE }, context);
			try {
				await Promise.race([entered.promise, put.then(() => assert.fail("put did not reach promotion"))]);
				const switching = stores.migration.switchVault({}, context);
				try {
					await eventually(
						() => navigator.locks.query(),
						(state) => state.pending?.some((lock) => lock.name === creationLock(stores.dataDir)) === true,
					);
					assertPrepared(await stores.migration.status({}, context));
					deliver.resolve();
					const token = await put;
					const state = await switching;
					assertMoving(state);
					assert.equal((await rowOf(stores, thing, token)).row.vault, stores.vault);
					await stores.migration.finish({}, context);
					await readSaved(stores, thing, token);
				} finally {
					deliver.resolve();
					await Promise.allSettled([switching]);
				}
			} finally {
				deliver.resolve();
				await Promise.allSettled([put]);
			}
		} finally {
			await server.close();
		}
	});

	for (const pause of ["before source lookup", "after source lookup"] as const) {
		it(`saves an OAuth rotation when replacement pauses ${pause}`, async (t) => {
			const refreshing = Promise.withResolvers<void>();
			const refreshed = Promise.withResolvers<void>();
			const expired = { type: "oauth", access: "expired", refresh: "faux-refresh", expires: 1 } as const;
			let refreshes = 0;
			const provider: Provider = {
				...fauxProvider({ provider: "vault-migration-proof" }).provider,
				auth: {
					oauth: {
						name: "Test OAuth",
						login: async () => expired,
						refresh: async (credential) => {
							refreshes++;
							refreshing.resolve();
							await refreshed.promise;
							return {
								...credential,
								access: "refreshed",
								refresh: "faux-rotated",
								expires: Date.now() + 3_600_000,
							};
						},
						toAuth: async (credential) => ({ apiKey: credential.access }),
					},
				},
			};
			const server = await providersServer([{ flow: own.flow(provider.id), provider }]);
			try {
				const stores = await storesOf(server);
				const { values, migration } = stores;
				const providers = await server.host.get(ModelProviderStore, {}, context);
				const thing = await server.thing();
				await providers.create(
					{ provider: thing, providerType: own.providerType(provider.id), credential: expired },
					context,
				);
				const before = storedProvider(server.w, thing);
				assert.ok(typeof before?.token === "string");
				const { binding, row: source } = await rowOf(stores, thing, before.token);
				await prepareVault(server, migration);
				const refresh = providers.authorize({ provider: thing }, context);
				await Promise.race([refreshing.promise, refresh.then(() => assert.fail("provider did not refresh"))]);
				const encrypting = Promise.withResolvers<void>();
				const deliver = Promise.withResolvers<void>();
				const loadKey = FileVaults.prototype.loadKey;
				const gate = t.mock.method(
					FileVaults.prototype,
					"loadKey",
					async function (this: FileVaults, ...args: Parameters<typeof loadKey>) {
						gate.mock.restore();
						assert.equal(args[0], stores.vault);
						const key = pause === "after source lookup" ? await loadKey.apply(this, args) : undefined;
						encrypting.resolve();
						await deliver.promise;
						return key ?? loadKey.apply(this, args);
					},
				);
				try {
					refreshed.resolve();
					await Promise.race([
						encrypting.promise,
						refresh.then(() => assert.fail("refresh never took the source key")),
					]);
					const switched = await migration.switchVault({}, context);
					assertMoving(switched);
					await migration.finish({}, context);
					const moved = await values.read(binding, context);
					assert.ok(moved);
					assert.ok(moved.vault === switched.primaryVault?.vault && moved.nonce !== source.nonce);
					const sourcePath = fileVaultKeyPath(stores.dataDir, stores.vault);
					await rename(sourcePath, `${sourcePath}.retained`);
					deliver.resolve();
					const authorized = await refresh.catch(() => assert.fail("refresh could not save after cutover"));
					assert.equal(authorized.auth.apiKey, "refreshed");
					const after = await values.read(binding, context);
					assert.equal(after?.vault, moved.vault, "refresh wrote with the source key after cutover");
					assert.equal(storedProvider(server.w, thing)?.token, before.token);
					assert.equal((await providers.authorize({ provider: thing }, context)).auth.apiKey, "refreshed");
					assert.equal(refreshes, 1);
				} finally {
					deliver.resolve();
					await Promise.allSettled([refresh]);
				}
			} finally {
				await server.close();
			}
		});
	}

	it("re-reads the row if a read outlives migration and the source key goes offline", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const thing = await server.thing();
			const saved = await stores.secrets.put({ thing, value: VALUE }, context);
			await prepareVault(server, stores.migration);
			const reading = Promise.withResolvers<void>();
			const deliver = Promise.withResolvers<void>();
			const exact = FileVaults.prototype.loadKey;
			const gate = t.mock.method(
				FileVaults.prototype,
				"loadKey",
				async function (this: FileVaults, ...args: Parameters<typeof exact>) {
					gate.mock.restore();
					reading.resolve();
					await deliver.promise;
					return exact.apply(this, args);
				},
			);
			const read = readSaved(stores, thing, saved);
			try {
				await Promise.race([
					reading.promise,
					read.then(() => assert.fail("read did not reach the old key lookup")),
				]);
				await stores.migration.switchVault({}, context);
				await stores.migration.finish({}, context);
				const path = fileVaultKeyPath(stores.dataDir, stores.vault);
				await rename(path, `${path}.retained`);
				deliver.resolve();
				await read.catch(() => assert.fail("read remained on the retired source"));
			} finally {
				deliver.resolve();
				await Promise.allSettled([read]);
			}
		} finally {
			await server.close();
		}
	});

	it("discards ciphertext from an interrupted removal without the source key", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const { secrets, values, migration } = stores;
			const thing = await server.thing();
			const token = await secrets.put({ thing, value: VALUE }, context);
			const { binding } = await rowOf(stores, thing, token);
			await prepareVault(server, migration);
			await migration.switchVault({}, context);

			const interrupted = interruptAfterCommit(
				t,
				() => !server.w.rows("secrets").some((row) => row.token === token),
			);
			await assert.rejects(secrets.remove(binding, interrupted), /interrupted after commit/);
			assert.ok(await values.read(binding, context));
			const path = fileVaultKeyPath(stores.dataDir, stores.vault);
			await rename(path, `${path}.unavailable`);
			await migration.finish({}, context);
			assert.equal((await migration.status({}, context)).activeMigration, null);
			assert.equal(await values.read(binding, context), null);
			await assert.rejects(secrets.get(binding, context), { code: "pi.secrets.access-denied" });
		} finally {
			await server.close();
		}
	});

	it("does not resurrect ciphertext when the owner retires during a rewrite", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const { secrets, values, migration } = stores;
			const thing = await server.thing();
			const saved = await secrets.put({ thing, value: VALUE }, context);
			const { binding } = await rowOf(stores, thing, saved);
			await prepareVault(server, migration);
			const switched = await migration.switchVault({}, context);
			assertMoving(switched);
			assert.ok(switched.primaryVault);
			const reading = Promise.withResolvers<void>();
			const deliver = Promise.withResolvers<void>();
			const exact = FileVaults.prototype.loadKey;
			const gate = t.mock.method(
				FileVaults.prototype,
				"loadKey",
				async function (this: FileVaults, ...args: Parameters<typeof exact>) {
					gate.mock.restore();
					const key = await exact.apply(this, args);
					reading.resolve();
					await deliver.promise;
					return key;
				},
			);
			const finish = migration.finish({}, context);
			try {
				await Promise.race([reading.promise, finish.then(() => assert.fail("move did not read the source key"))]);
				// The rewrite holds a key copy, but retirement itself must work with neither custodian available.
				for (const vault of [stores.vault, switched.primaryVault.vault]) {
					const path = fileVaultKeyPath(stores.dataDir, vault);
					await rename(path, `${path}.unavailable`);
				}
				await server.things.remove({ workspace: server.pi, thing }, context);
				await eventually(
					() => values.read(binding, context),
					(row) => row === null,
				);
				const path = fileVaultKeyPath(stores.dataDir, switched.primaryVault.vault);
				await rename(`${path}.unavailable`, path);
				deliver.resolve();
				await finish;
				assert.equal((await migration.status({}, context)).activeMigration, null);
				assert.equal(await values.read(binding, context), null);
			} finally {
				deliver.resolve();
				await Promise.allSettled([finish]);
			}
		} finally {
			await server.close();
		}
	});

	it("does not overwrite a replacement that moved the value while the sweep was reading it", async (t) => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const thing = await server.thing();
			const token = await stores.secrets.put({ thing, value: VALUE }, context);
			await prepareVault(server, stores.migration);
			await stores.migration.switchVault({}, context);
			const reading = Promise.withResolvers<void>();
			const deliver = Promise.withResolvers<void>();
			const loadKey = FileVaults.prototype.loadKey;
			const gate = t.mock.method(
				FileVaults.prototype,
				"loadKey",
				async function (this: FileVaults, ...args: Parameters<typeof loadKey>) {
					gate.mock.restore();
					const key = await loadKey.apply(this, args);
					reading.resolve();
					await deliver.promise;
					return key;
				},
			);
			const finish = stores.migration.finish({}, context);
			try {
				await Promise.race([reading.promise, finish.then(() => assert.fail("move did not read the source"))]);
				const replacement = Uint8Array.of(2, 4, 6);
				await stores.secrets.replace({ thing, token, value: replacement }, context);
				const { row } = await rowOf(stores, thing, token);
				deliver.resolve();
				await finish;
				assert.deepEqual((await rowOf(stores, thing, token)).row, row, "the sweep overwrote the newer ciphertext");
				await withSecret(
					stores.secrets,
					{ thing, token },
					(value) => {
						assert.ok(timingSafeEqual(value, replacement), "the sweep restored an old credential");
					},
					context,
				);
			} finally {
				deliver.resolve();
				await Promise.allSettled([finish]);
			}
		} finally {
			await server.close();
		}
	});

	it("does not complete if a row claims destination custody but fails authentication", async () => {
		const server = await providersServer();
		try {
			const stores = await storesOf(server);
			const { secrets, migration, values } = stores;
			const thing = await server.thing();
			const saved = await secrets.put({ thing, value: VALUE }, context);
			const { row } = await rowOf(stores, thing, saved);
			await prepareVault(server, migration);
			const switched = await migration.switchVault({}, context);
			assertMoving(switched);
			assert.ok(switched.primaryVault);
			assert.equal(await values.replace({ row: { ...row, vault: switched.primaryVault.vault } }, context), true);
			await assert.rejects(
				migration.finish({}, context),
				{ code: "pi.secrets.item-unreadable" },
				"completion trusted a relabeled row",
			);
			assertMoving(await migration.status({}, context));
			await secrets.remove({ thing, token: saved }, context);
			await migration.finish({}, context);
			assert.equal((await migration.status({}, context)).activeMigration, null);
		} finally {
			await server.close();
		}
	});

	it("resumes forward after a partial rewrite and does not need or delete the source key at completion", async (t) => {
		let server = await providersServer();
		try {
			let stores = await storesOf(server);
			const thing = await server.thing();
			// More values than a single rewrite page: reopening must reach the remainder too.
			const saved: Awaited<ReturnType<Stores["secrets"]["put"]>>[] = [];
			for (let i = 0; i < 17; i++) saved.push(await stores.secrets.put({ thing, value: VALUE }, context));
			await prepareVault(server, stores.migration);
			const switched = await stores.migration.switchVault({}, context);
			assertMoving(switched);
			assert.ok(switched.primaryVault);
			const interrupted = withCancel(context);
			const exact = FileVaults.prototype.loadKey;
			let sourceReads = 0;
			const gate = t.mock.method(
				FileVaults.prototype,
				"loadKey",
				async function (this: FileVaults, ...args: Parameters<typeof exact>) {
					if (args[0] === stores.vault && ++sourceReads === 2)
						interrupted.cancel(new Error("interrupted rewrite"));
					return exact.apply(this, args);
				},
			);
			await assert.rejects(stores.migration.finish({}, interrupted.context));
			gate.mock.restore();
			const targetVault = switched.primaryVault.vault;
			const before = await Promise.all(
				saved.map(async (token) => (await rowOf(stores, thing, token)).row.vault === targetVault),
			);
			assert.equal(before.filter(Boolean).length, 1, "the interrupted rewrite did not leave mixed custody");
			await server.w.crash(context);
			server = await server.restart();
			stores = await storesOf(server);
			await assert.rejects(stores.migration.cancel({}, context), { code: "pi.secrets.vault-failed" });
			const newWrite = await stores.secrets.put({ thing, value: VALUE }, context);
			assert.ok((await rowOf(stores, thing, newWrite)).row.vault === targetVault);

			const keyPath = fileVaultKeyPath(stores.dataDir, stores.vault);
			await rename(keyPath, `${keyPath}.retained`);
			await assert.rejects(stores.migration.finish({}, context), { code: "pi.secrets.key-missing" });
			assertMoving(await stores.migration.status({}, context));
			await rename(`${keyPath}.retained`, keyPath);
			await stores.migration.finish({}, context);
			assert.equal((await stores.migration.status({}, context)).activeMigration, null);
			assert.ok((await stat(keyPath)).isFile(), "completion removed a key still required by old backups");
			await rename(keyPath, `${keyPath}.retained`);
			for (const token of [...saved, newWrite]) await readSaved(stores, thing, token);
			const preparedAgain = await prepareVault(server, stores.migration);
			assertPrepared(preparedAgain);
			assert.equal(preparedAgain.primaryVault?.vault, targetVault);
			const nextVault = preparedAgain.activeMigration.target.vault;
			assert.notEqual(nextVault, stores.vault);
			assert.notEqual(nextVault, targetVault);
			assert.ok((await stat(fileVaultKeyPath(stores.dataDir, nextVault))).isFile());
			await assert.rejects(stat(keyPath), { code: "ENOENT" }, "retired key was recreated");
			await stores.migration.switchVault({}, context);
			await stores.migration.finish({}, context);
			for (const token of [...saved, newWrite]) {
				assert.equal((await rowOf(stores, thing, token)).row.vault, nextVault);
				await readSaved(stores, thing, token);
			}
		} finally {
			await server.close();
		}
	});
});
