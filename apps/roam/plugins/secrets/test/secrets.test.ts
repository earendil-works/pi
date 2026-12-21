// Public Secrets operations: make-time ownership, encrypted round trips, replacement races and provisional cleanup;
// sealed values kept outside the table (`seal`, `unseal`).

import assert from "node:assert/strict";
import crypto, { timingSafeEqual } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	obj,
	type PiRoamPrincipal,
	PluginError,
	type PluginFacet,
	plugin,
	type Reference,
	type ThingId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
	OneThing,
	type ServerRuntime as Runtime,
	ServerRuntime,
	ThingRecords,
	Things,
	thingServer,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, standInConfig, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { RecordWrites } from "../../../test/things/faults.ts";
import { Board, HOOKS, TestArea } from "../../../test/things/kinds.ts";
import { type World, type WorldOptions, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { MAX_SECRET_VALUE_BYTES, Secrets } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { FileVaults, fileVaultKeyPath, provisionFileVaultKey } from "../file-vault.ts";
import { messages } from "../messages.ts";
import { SECRETS_OWNER } from "../own.server.ts";
import { secretsPlugin } from "../plugin.ts";
import secretsServer from "../server.ts";
import { VaultMigration } from "../vault-migration.ts";

const testNames = plugin("test");

const SECRETS: PluginFacet<PiRoamPrincipal> = { name: "pi.secrets", facet: secretsServer };
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const FIRST = Uint8Array.from({ length: 113 }, (_, index) => (97 * index + 71) & 255);
const SECOND = Uint8Array.from({ length: 127 }, (_, index) => (59 * index + 19) & 255);

const ERROR_MESSAGES = {
	"access-denied": { text: "Secret access denied", message: messages.message("accessDenied") },
	"item-missing": { text: "Secret value is missing", message: messages.message("itemMissing") },
	"item-unreadable": { text: "Secret value is unreadable", message: messages.message("itemUnreadable") },
	"key-missing": { text: "Secret vault key is missing", message: messages.message("keyMissing") },
	"vault-failed": { text: "Secret vault failed", message: messages.message("vaultFailed") },
} as const;

function runtime(dataDir: string): PluginFacet<PiRoamPrincipal> {
	return {
		name: "pi.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				compose: () =>
					({ dataDir, machine: { user: "ann", hostname: "test" }, config: standInConfig() }) as unknown as Runtime,
			}),
		),
	};
}

function custodian(t: TestContext) {
	const calls: ThingId[] = [];
	const issued: Uint8Array[] = [];
	let short = false;
	let failure: unknown;
	let paused: { readonly started: () => void; readonly wait: Promise<void> } | undefined;

	const loadKey = FileVaults.prototype.loadKey;
	t.mock.method(
		FileVaults.prototype,
		"loadKey",
		async function (this: FileVaults, ...args: Parameters<typeof loadKey>) {
			calls.push(args[0]);
			const gate = paused;
			paused = undefined;
			if (gate !== undefined) {
				gate.started();
				await gate.wait;
			}
			if (failure !== undefined) throw failure;
			const key = await loadKey.apply(this, args);
			issued.push(key);
			if (!short) return key;
			const truncated = key.slice(0, 31);
			key.fill(0);
			issued.push(truncated);
			return truncated;
		},
	);
	return {
		calls,
		issued,
		shortKey: () => {
			short = true;
		},
		restoreKey: () => {
			short = false;
			failure = undefined;
		},
		failKey: (error: unknown) => {
			failure = error;
		},
		pauseNextKey: () => {
			// Pausing real key delivery creates split-store races without replacing either Chord object.
			const began = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			paused = { started: began.resolve, wait: release.promise };
			return { started: began.promise, release: release.resolve };
		},
	};
}

async function setup(
	t: TestContext,
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
	options: Pick<WorldOptions, "reloadDrainTimeout"> = {},
) {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-secrets-operations-"));
	const dataDir = join(root, "data");
	await mkdir(dataDir, { mode: 0o700 });
	const plugins = [runtime(dataDir), SECRETS, ...more];
	const running = await world(context, plugins, options);
	const opened = [running];
	t.after(async () => {
		for (const instance of [...opened].reverse()) await instance.close(context);
		await rm(root, { recursive: true, force: true });
	});
	const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
	const vault = await until(one.thing, (thing) => thing !== "", within("the file vault", context));
	one.release();
	const probe = custodian(t);
	const things = await thingsStore(running.host, context);
	const secrets = await running.host.get(Secrets, {}, context);
	const thingSecrets = await running.host.get(ThingRecords, {}, context);
	const values = await running.host.get(EncryptedValueStore, {}, context);
	const pi = things.pi;
	const parent = await things.makeWorkspace(
		{ kind: TestArea.name, workspace: pi, name: "Parent", input: {}, by: BY },
		context,
	);
	const workspace = await things.makeWorkspace(
		{ kind: TestArea.name, workspace: parent, name: "Workspace", input: {}, by: BY },
		context,
	);
	const thing = await things.make({ kind: Board.name, workspace, name: "Thing", input: {}, by: BY }, context);
	const openAt = async (at: string) => {
		const next = await world(context, plugins, { at });
		opened.push(next);
		return next;
	};
	return {
		running,
		dataDir,
		reopen: () => openAt(running.path),
		openAt,
		probe,
		things,
		secrets,
		thingSecrets,
		values,
		pi,
		parent,
		workspace,
		thing,
		vault,
	};
}

async function refused(promise: Promise<unknown>, code: keyof typeof ERROR_MESSAGES): Promise<void> {
	await assert.rejects(promise, (error: unknown) => {
		assert.ok(error instanceof PluginError);
		assert.equal(error.code, secretsPlugin.id(code));
		assert.equal(error.message, ERROR_MESSAGES[code].text);
		assert.deepEqual(error.details, { message: ERROR_MESSAGES[code].message });
		return true;
	});
}

async function readValue(
	secrets: Awaited<ReturnType<typeof setup>>["secrets"],
	thing: ThingId,
	token: string,
	expected: Uint8Array,
): Promise<void> {
	const value = await secrets.get({ thing, token }, context);
	try {
		assert.ok(timingSafeEqual(value, expected), "decrypted bytes changed");
	} finally {
		value.fill(0);
	}
}

function cleared(value: Uint8Array): boolean {
	return value.every((byte) => byte === 0);
}

function encryptedValueCount(running: World): number {
	// Cross-store cleanup is checked by count so ciphertext and its identifiers never enter assertion output.
	const database = new DatabaseSync(running.path, { readOnly: true });
	try {
		const row = database
			.prepare('SELECT COUNT(*) AS count FROM "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values"')
			.get() as { count: number };
		return row.count;
	} finally {
		database.close();
	}
}

function pendingSecretCount(running: World): number {
	return running.rows("records").filter((row) => row.committed === 0).length;
}

function committedSecretCount(running: World): number {
	return running.rows("records").filter((row) => row.committed === 1).length;
}

async function crashCopy(t: TestContext, running: World, name: string): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), name));
	t.after(() => rm(root, { recursive: true, force: true }));
	const path = join(root, "store.sqlite");
	const database = new DatabaseSync(running.path, { readOnly: true });
	try {
		database.exec(`VACUUM INTO '${path.replaceAll("'", "''")}'`);
	} finally {
		database.close();
	}
	return path;
}

function secretMakingPlugin(
	name: string,
	afterPut: (thing: ThingId, token: string, secrets: Reference<typeof Secrets>) => Promise<void>,
	deleted: ((thing: ThingId) => Promise<void>) | undefined = undefined,
) {
	const kind = plugin(`roam-test-${name}`).thing(name, { version: 1, ticks: {} });
	const facet: PluginFacet<PiRoamPrincipal> = {
		name: `roam-test-${name}`,
		facet: defineFacet((host) =>
			thingServer(host, kind, {
				implement: () => ({}),
				making: async ({ thing }, context) => {
					const secrets = await context.get(Secrets, {});
					const token = await secrets.put({ thing, value: FIRST }, context);
					await afterPut(thing, token, secrets);
				},
				deleted,
			}),
		),
	};
	return { kind, plugin: facet };
}

describe("Secrets operations", () => {
	it("accepts no workspace selector", async (t) => {
		const { running, probe, secrets, workspace, thing } = await setup(t);
		await assert.rejects(
			secrets.put({ thing, workspace, value: FIRST } as Parameters<typeof secrets.put>[0], context),
			/workspace: unknown field/,
		);
		assert.equal(probe.calls.length, 0);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("replaces a value while a restore holds the things layer still, as a Radius token refresh during a restore does", async (t) => {
		// Q6 r1: a restore from Radius refreshes its token, which replaces the secret's value; the things layer takes no
		// record write meanwhile, and this needs none (the binding is read, the value is the plugin's own).
		const { running, secrets, thing } = await setup(t);
		const token = await secrets.put({ thing, value: FIRST }, context);
		const things = await running.host.get(Things, {}, context);
		const { restore } = await things.beginRestore({ kind: Board.name }, context);
		try {
			await secrets.replace({ thing, token, value: SECOND }, context);
			await readValue(secrets, thing, token, SECOND);
			await assert.rejects(secrets.put({ thing, value: FIRST }, context), "a new secret is a record write: refused");
		} finally {
			await things.endRestore({ restore }, context);
			things.release();
		}
	});

	it("keepOnly removes every secret of a thing but the kept one, past a page of them; none kept, every one", async (t) => {
		const { secrets, thingSecrets, thing } = await setup(t);
		const tokens: string[] = [];
		for (let index = 0; index < 52; index++) tokens.push(await secrets.put({ thing, value: FIRST }, context));
		const kept = tokens[30]!;
		const held = async () => {
			const page = await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 100, context);
			return page.items.map(({ token }) => token);
		};
		await secrets.keepOnly({ thing, tokens: [kept] }, context);
		assert.deepEqual(await held(), [kept]);
		await readValue(secrets, thing, kept, FIRST);
		await secrets.keepOnly({ thing }, context);
		assert.deepEqual(await held(), []);
	});

	it("keepOnly keeps every one of `tokens`", async (t) => {
		const { secrets, thingSecrets, thing } = await setup(t);
		const [a, b, c, d] = [
			await secrets.put({ thing, value: FIRST }, context),
			await secrets.put({ thing, value: FIRST }, context),
			await secrets.put({ thing, value: FIRST }, context),
			await secrets.put({ thing, value: FIRST }, context),
		];
		await secrets.keepOnly({ thing, tokens: [a, b, c] }, context);
		const page = await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 100, context);
		assert.deepEqual(new Set(page.items.map(({ token }) => token)), new Set([a, b, c]));
		assert.ok(d !== undefined);
		await secrets.keepOnly({ thing, tokens: [c] }, context);
		const left = await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 100, context);
		assert.deepEqual(
			left.items.map(({ token }) => token),
			[c],
		);
	});

	it("stores a secret during making and keeps it after the Thing commits", async (t) => {
		const tokens = new Map<string, string>();
		const owner = secretMakingPlugin("secret-making-success", async (thing, token) => {
			tokens.set(thing, token);
		});
		const { things, secrets, thingSecrets, workspace } = await setup(t, [owner.plugin]);
		const thing = await things.make(
			{ kind: owner.kind.name, workspace, name: "Secret owner", input: {}, by: BY },
			context,
		);
		const token = tokens.get(thing);
		assert.ok(token !== undefined);
		await readValue(secrets, thing, token, FIRST);
		const binding = (await thingSecrets.records.one.page({ owner: SECRETS_OWNER, token, thing }, 1, context))
			.items[0];
		assert.deepEqual(binding, { owner: SECRETS_OWNER, thing, token });
	});

	it("runs the kind's deleted hook before cleaning every secret from a throwing make", async (t) => {
		const events: string[] = [];
		const secretCount = 51;
		let pendingThing: ThingId | undefined;
		const owner = secretMakingPlugin(
			"secret-making-throws",
			async (thing, _token, secrets) => {
				pendingThing = thing;
				for (let index = 1; index < secretCount; index++) await secrets.put({ thing, value: SECOND }, context);
				events.push("put");
				throw new Error("test making failed");
			},
			async () => void events.push("deleted"),
		);
		const { running, things, thingSecrets, workspace } = await setup(t, [owner.plugin]);
		const remove = RecordWrites.prototype.remove;
		let removals = 0;
		t.mock.method(
			RecordWrites.prototype,
			"remove",
			async function (this: RecordWrites, ...args: Parameters<typeof remove>) {
				if (args[1].thing === pendingThing) {
					removals++;
					assert.equal(
						encryptedValueCount(running),
						secretCount - removals + 1,
						"retirement deleted an encrypted value before releasing its Things record",
					);
					if (removals === 1) events.push("cleanup");
				}
				return remove.apply(this, args);
			},
		);

		await assert.rejects(
			things.make({ kind: owner.kind.name, workspace, name: "Secret owner", input: {}, by: BY }, context),
			/test making failed/,
		);
		await eventually(
			() => running.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.ok(pendingThing !== undefined);
		assert.equal(removals, secretCount);
		assert.deepEqual(events, ["put", "deleted", "cleanup"]);
		assert.equal(
			(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing: pendingThing }, 1, context)).items
				.length,
			0,
		);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("cleans a making secret when the Thing's commit is refused", async (t) => {
		const events: string[] = [];
		const entered = Promise.withResolvers<ThingId>();
		const release = Promise.withResolvers<void>();
		const owner = secretMakingPlugin(
			"secret-making-refused",
			async (thing) => {
				events.push("put");
				entered.resolve(thing);
				await release.promise;
			},
			async () => void events.push("deleted"),
		);
		const { running, things, thingSecrets, parent, workspace } = await setup(t, [owner.plugin]);
		const remove = RecordWrites.prototype.remove;
		t.mock.method(
			RecordWrites.prototype,
			"remove",
			async function (this: RecordWrites, ...args: Parameters<typeof remove>) {
				const result = await remove.apply(this, args);
				if (args[1].thing === (await entered.promise)) events.push("cleanup");
				return result;
			},
		);
		const making = things.make(
			{ kind: owner.kind.name, workspace, name: "Secret owner", input: {}, by: BY },
			context,
		);
		const thing = await entered.promise;
		try {
			await things.setArchived({ parent, workspace: workspace, archived: true }, context);
			release.resolve();
			await assert.rejects(making);
		} finally {
			release.resolve();
			await Promise.allSettled([making]);
		}
		await eventually(
			() => running.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(events, ["put", "deleted", "cleanup"]);
		assert.equal(
			(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length,
			0,
		);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("rejects a workspace's pending making phase as a secret Thing", async (t) => {
		const kind = testNames.workspace("secret-making-workspace", {
			leaf: false,
			input: obj({}),
		});
		const plugin: PluginFacet<PiRoamPrincipal> = {
			name: "roam-test-secret-making-workspace",
			facet: defineFacet((host) =>
				workspaceServer(host, kind, {
					making: async ({ thing }, context) => {
						const secrets = await context.get(Secrets, {});
						// A workspace's id where a thing's belongs: what this case pins is its refusal.
						await secrets.put({ thing: ids.thing(thing), value: FIRST }, context);
					},
				}),
			),
		};
		const { running, probe, things, workspace } = await setup(t, [plugin]);
		await assert.rejects(
			things.makeWorkspace({ kind: kind.name, workspace, name: "Not an owner", input: {}, by: BY }, context),
			/no thing to bind a record to/,
		);
		await eventually(
			() => running.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.equal(encryptedValueCount(running), 0);
		assert.equal(running.rows("records").length, 0);
		assert.equal(probe.calls.length, 0, "a workspace owner requested a vault key");
	});

	it("cleans a making secret after a crash abandons its pending Thing", async (t) => {
		const entered = Promise.withResolvers<ThingId>();
		const release = Promise.withResolvers<void>();
		const deleted: ThingId[] = [];
		const owner = secretMakingPlugin(
			"secret-making-crash",
			async (thing) => {
				entered.resolve(thing);
				await release.promise;
			},
			async (thing) => void deleted.push(thing),
		);
		const { running, openAt, things, workspace } = await setup(t, [owner.plugin]);
		const making = things.make(
			{ kind: owner.kind.name, workspace, name: "Secret owner", input: {}, by: BY },
			context,
		);
		const thing = await entered.promise;
		const crashedRoot = await mkdtemp(join(tmpdir(), "pi-roam-secrets-making-crash-"));
		t.after(() => rm(crashedRoot, { recursive: true, force: true }));
		const crashed = join(crashedRoot, "store.sqlite");
		const database = new DatabaseSync(running.path, { readOnly: true });
		try {
			database.exec(`VACUUM INTO '${crashed.replaceAll("'", "''")}'`);
		} finally {
			database.close();
		}
		release.resolve();
		await making;

		const next = await openAt(crashed);
		const nextThingSecrets = await next.host.get(ThingRecords, {}, context);
		await eventually(
			() => nextThingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context),
			(page) => page.items.length === 0,
		);
		await eventually(
			() => next.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.ok(deleted.includes(thing));
		assert.equal(encryptedValueCount(next), 0);
	});

	it("retries a token collision without disturbing a pending or committed secret", async (t) => {
		const { running, probe, secrets, thing } = await setup(t);
		const randomBytes = crypto.randomBytes;
		const repeated = Buffer.alloc(32, 19);
		let repeat = true;
		const mocked = t.mock.method(crypto, "randomBytes", (size: number) => {
			if (size === repeated.length && repeat) {
				repeat = false;
				return Buffer.from(repeated);
			}
			return randomBytes(size);
		});
		syncBuiltinESMExports();
		t.after(() => {
			mocked.mock.restore();
			syncBuiltinESMExports();
			repeated.fill(0);
		});

		const pause = probe.pauseNextKey();
		const first = secrets.put({ thing, value: FIRST }, context);
		try {
			await pause.started;
			const cancelled = new AbortController();
			const reason = new Error("collision reply cancelled");
			const reserve = RecordWrites.prototype.reserve;
			const gate = t.mock.method(
				RecordWrites.prototype,
				"reserve",
				async function (this: RecordWrites, ...args: Parameters<typeof reserve>) {
					const result = await reserve.apply(this, args);
					if (result.kind === "collision") {
						gate.mock.restore();
						cancelled.abort(reason);
					}
					return result;
				},
			);
			repeat = true;
			await assert.rejects(
				secrets.put({ thing, value: SECOND }, withAbortSignal(cancelled.signal, context)),
				(error: unknown) => error === reason,
			);
			repeat = true;
			const second = await secrets.put({ thing, value: SECOND }, context);
			assert.equal(pendingSecretCount(running), 1, "a collision cancelled the first reservation");
			pause.release();
			const original = await first;
			assert.ok(original === repeated.toString("base64url"), "the first put did not use the repeated token");
			assert.ok(original !== second);
			await readValue(secrets, thing, original, FIRST);
			await readValue(secrets, thing, second, SECOND);

			repeat = true;
			const third = await secrets.put({ thing, value: SECOND }, context);
			assert.ok(third !== original && third !== second);
			await readValue(secrets, thing, original, FIRST);
			await readValue(secrets, thing, third, SECOND);
			assert.equal(encryptedValueCount(running), 3);
		} finally {
			pause.release();
			await Promise.allSettled([first]);
		}
	});

	// Hand Chord a short reload drain bound: the gate keeps the call stuck until the reload cuts it off.
	for (const stage of ["reserve", "commit"] as const) {
		it(`recovers a put paused in ${stage} when Secrets reloads`, async (t) => {
			const { running, secrets, thing } = await setup(t, [], { reloadDrainTimeout: 5 });
			const saved = await secrets.put({ thing, value: FIRST }, context);
			const entered = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const { reserve, commit } = RecordWrites.prototype;
			const gate = t.mock.method(
				RecordWrites.prototype,
				stage,
				async function (this: RecordWrites, ...args: Parameters<typeof reserve>) {
					gate.mock.restore();
					const result = await (stage === "reserve" ? reserve.apply(this, args) : commit.apply(this, args));
					entered.resolve();
					await release.promise;
					return result;
				},
			);
			const putting = secrets.put({ thing, value: SECOND }, context);
			try {
				await Promise.race([entered.promise, putting.then(() => assert.fail("put finished before the pause"))]);
				const refused = assert.rejects(putting);
				const reloading = running.reload(SECRETS.name, context);
				void reloading.catch(() => {});
				await refused;
				// Release the transaction line only after the old call has ended.
				release.resolve();
				await reloading;
				const next = await running.host.get(Secrets, {}, context, { readyTimeout: 30_000 });
				await readValue(next, thing, saved, FIRST);
				assert.equal(pendingSecretCount(running), 0);
				assert.equal(encryptedValueCount(running), 1);
				assert.equal(running.rows("records").length, 1);
				const fresh = await next.put({ thing, value: SECOND }, context);
				await readValue(next, thing, fresh, SECOND);
				assert.equal(encryptedValueCount(running), 2);
			} finally {
				release.resolve();
				await Promise.allSettled([putting]);
			}
		});
	}

	// Keep Chord's real 5 s reload drain bound for a put still waiting on its key.
	it("recovers on reload while the previous Secrets attempt still awaits a key (slow)", async (t) => {
		const { running, probe, secrets, thing } = await setup(t);
		const saved = await secrets.put({ thing, value: FIRST }, context);
		const pause = probe.pauseNextKey();
		const putting = secrets.put({ thing, value: SECOND }, context);
		try {
			await pause.started;
			assert.equal(pendingSecretCount(running), 1);
			const refused = assert.rejects(putting);
			await running.reload(SECRETS.name, context);
			await refused;
			const next = await running.host.get(Secrets, {}, context, { readyTimeout: 30_000 });
			await readValue(next, thing, saved, FIRST);
			assert.equal(pendingSecretCount(running), 0, "reload left a pending secret");
			assert.equal(encryptedValueCount(running), 1);
			const fresh = await next.put({ thing, value: SECOND }, context);
			const copies = probe.issued.length;
			pause.release();
			await eventually(() => probe.issued.length > copies && probe.issued.every(cleared), Boolean);
			await readValue(next, thing, saved, FIRST);
			await readValue(next, thing, fresh, SECOND);
			assert.equal(pendingSecretCount(running), 0);
			assert.equal(encryptedValueCount(running), 2);
			assert.equal(running.rows("records").length, 2);
		} finally {
			pause.release();
			await Promise.allSettled([putting]);
		}
	});

	for (const stage of ["reserve", "insert"] as const) {
		it(`recovers a lost ${stage} response after its SQLite commit`, async (t) => {
			const { running, secrets, thing } = await setup(t);
			const saved = await secrets.put({ thing, value: FIRST }, context);
			const cancelled = new AbortController();
			const reason = new Error("delivery cancelled after commit");
			const exec = DatabaseSync.prototype.exec;
			const gate = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
				exec.call(this, sql);
				if (
					sql === "COMMIT" &&
					pendingSecretCount(running) === 1 &&
					encryptedValueCount(running) === (stage === "reserve" ? 1 : 2)
				) {
					gate.mock.restore();
					cancelled.abort(reason);
				}
			});
			await assert.rejects(
				secrets.put({ thing, value: SECOND }, withAbortSignal(cancelled.signal, context)),
				(error: unknown) => error === reason,
			);
			await running.reload(SECRETS.name, context);
			const next = await running.host.get(Secrets, {}, context);
			await readValue(next, thing, saved, FIRST);
			assert.equal(pendingSecretCount(running), 0);
			assert.equal(encryptedValueCount(running), 1);
			assert.equal(running.rows("records").length, 1);
			const fresh = await next.put({ thing, value: SECOND }, context);
			await readValue(next, thing, fresh, SECOND);
		});
	}

	it("startup clears a reservation abandoned before ciphertext", async (t) => {
		const { running, openAt, probe, secrets, thing } = await setup(t);
		const pause = probe.pauseNextKey();
		const putting = secrets.put({ thing, value: FIRST }, context);
		try {
			await pause.started;
			assert.equal(pendingSecretCount(running), 1);
			assert.equal(encryptedValueCount(running), 0);
			assert.equal(committedSecretCount(running), 0);
			const crashed = await crashCopy(t, running, "pi-roam-secrets-before-ciphertext-");
			pause.release();
			await putting;

			const next = await openAt(crashed);
			await next.host.get(Secrets, {}, context);
			assert.equal(pendingSecretCount(next), 0);
			assert.equal(encryptedValueCount(next), 0);
			assert.equal(next.rows("records").length, 0);
		} finally {
			pause.release();
			await Promise.allSettled([putting]);
		}
	});

	it("startup clears ciphertext abandoned before its Things commit", async (t) => {
		const { running, openAt, secrets, thing } = await setup(t);
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const commit = RecordWrites.prototype.commit;
		const mocked = t.mock.method(
			RecordWrites.prototype,
			"commit",
			async function (this: RecordWrites, ...args: Parameters<typeof commit>) {
				entered.resolve();
				await release.promise;
				return commit.apply(this, args);
			},
		);
		const putting = secrets.put({ thing, value: FIRST }, context);
		try {
			await entered.promise;
			assert.equal(pendingSecretCount(running), 1);
			assert.equal(encryptedValueCount(running), 1);
			assert.equal(committedSecretCount(running), 0);
			const crashed = await crashCopy(t, running, "pi-roam-secrets-before-commit-");
			release.resolve();
			await putting;
			mocked.mock.restore();

			const next = await openAt(crashed);
			await next.host.get(Secrets, {}, context);
			assert.equal(pendingSecretCount(next), 0);
			assert.equal(encryptedValueCount(next), 0);
			assert.equal(next.rows("records").length, 0);
		} finally {
			release.resolve();
			await Promise.allSettled([putting]);
		}
	});

	it("startup sweeps an unreferenced encrypted row without pending metadata", async (t) => {
		const { running, openAt, secrets, thing } = await setup(t);
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const commit = RecordWrites.prototype.commit;
		const mocked = t.mock.method(
			RecordWrites.prototype,
			"commit",
			async function (this: RecordWrites, ...args: Parameters<typeof commit>) {
				entered.resolve();
				await release.promise;
				return commit.apply(this, args);
			},
		);
		const putting = secrets.put({ thing, value: FIRST }, context);
		try {
			await entered.promise;
			const crashed = await crashCopy(t, running, "pi-roam-secrets-unreferenced-");
			const database = new DatabaseSync(crashed);
			try {
				database.exec(`
					DELETE FROM "pi.things.store:pi.things.records" WHERE committed = 0;
					WITH RECURSIVE sequence(n) AS (
						SELECT 1
						UNION ALL SELECT n + 1 FROM sequence WHERE n < 51
					), source AS (
						SELECT * FROM "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" LIMIT 1
					)
					INSERT INTO "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values"
						("$v", token, thing, vault, nonce, ciphertext, tag)
					SELECT "$v", printf('orphan-%03d', n), thing, vault, nonce, ciphertext, tag
					FROM source CROSS JOIN sequence;
				`);
				const count = database
					.prepare('SELECT COUNT(*) AS count FROM "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values"')
					.get() as { count: number };
				assert.equal(count.count, 52);
			} finally {
				database.close();
			}
			release.resolve();
			await putting;
			mocked.mock.restore();

			const next = await openAt(crashed);
			await next.host.get(Secrets, {}, context);
			assert.equal(encryptedValueCount(next), 0);
			assert.equal(next.rows("records").length, 0);
		} finally {
			release.resolve();
			await Promise.allSettled([putting]);
		}
	});

	it("recovers an interrupted removal after its Things commit", async (t) => {
		const { running, reopen, probe, secrets, thing } = await setup(t);
		const saved = await secrets.put({ thing, value: FIRST }, context);
		const token = await secrets.put({ thing, value: SECOND }, context);
		const cancelled = new AbortController();
		const reason = new Error("removal interrupted after commit");
		const exec = DatabaseSync.prototype.exec;
		const gate = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
			exec.call(this, sql);
			if (sql === "COMMIT" && committedSecretCount(running) === 1) {
				gate.mock.restore();
				cancelled.abort(reason);
			}
		});
		const calls = probe.calls.length;
		await assert.rejects(
			secrets.remove({ thing, token }, withAbortSignal(cancelled.signal, context)),
			(error: unknown) => error === reason,
		);
		assert.equal(committedSecretCount(running), 1);
		assert.equal(encryptedValueCount(running), 2, "ciphertext was deleted before ownership");
		await refused(secrets.get({ thing, token }, context), "access-denied");
		await refused(secrets.replace({ thing, token, value: FIRST }, context), "access-denied");

		await running.stop(context);
		const next = await reopen();
		const recovered = await next.host.get(Secrets, {}, context);
		assert.equal(committedSecretCount(next), 1);
		assert.equal(encryptedValueCount(next), 1);
		assert.equal(probe.calls.length, calls, "removal or recovery requested a vault key");
		await refused(recovered.get({ thing, token }, context), "access-denied");
		await recovered.remove({ thing, token }, context);
		await readValue(recovered, thing, saved, FIRST);
	});

	it("startup preserves a fully committed encrypted row", async (t) => {
		const { running, openAt, secrets, thing } = await setup(t);
		const token = await secrets.put({ thing, value: FIRST }, context);
		const crashed = await crashCopy(t, running, "pi-roam-secrets-after-commit-");
		const next = await openAt(crashed);
		const recovered = await next.host.get(Secrets, {}, context);
		await readValue(recovered, thing, token, FIRST);
		assert.equal(pendingSecretCount(next), 0);
		assert.equal(encryptedValueCount(next), 1);
		assert.equal(next.rows("records").length, 1);
	});

	it("uses the fixed vault regardless of workspace Thing switches and defaults", async (t) => {
		const { things, secrets, values, workspace, thing, vault } = await setup(t);
		await things.setDefaults({ workspace, showsThings: false }, context);
		await things.setSwitch({ workspace, item: { kind: "thing", thing: vault }, shown: false }, context);
		const token = await secrets.put({ thing, value: FIRST }, context);
		assert.equal((await values.read({ thing, token }, context))?.vault, vault);
	});

	it("round trips bytes, replacement and removal scoped to the owning Thing", async (t) => {
		const { running, probe, things, secrets, thingSecrets, values, workspace, thing, vault } = await setup(t);
		const other = await things.make({ kind: Board.name, workspace, name: "Other", input: {}, by: BY }, context);
		const token = await secrets.put({ thing, value: FIRST }, context);
		const binding = (await thingSecrets.records.one.page({ owner: SECRETS_OWNER, token, thing }, 1, context))
			.items[0]!;
		assert.deepEqual(binding, { owner: SECRETS_OWNER, thing, token });
		assert.equal((await values.read({ thing, token }, context))?.vault, vault);
		assert.equal(encryptedValueCount(running), 1);

		const beforeDenied = probe.calls.length;
		// Thing ownership is decided before custody, so another Thing cannot use the token as a key-lookup oracle.
		await refused(secrets.get({ thing: other, token }, context), "access-denied");
		await refused(secrets.replace({ thing: other, token, value: SECOND }, context), "access-denied");
		await secrets.remove({ thing: other, token }, context);
		assert.equal(probe.calls.length, beforeDenied);

		await readValue(secrets, thing, token, FIRST);
		await secrets.replace({ thing, token, value: SECOND }, context);
		await readValue(secrets, thing, token, SECOND);
		const beforeOversized = probe.calls.length;

		const oversized = new Uint8Array(MAX_SECRET_VALUE_BYTES + 1);
		try {
			await assert.rejects(secrets.put({ thing, value: oversized }, context));
			await assert.rejects(secrets.replace({ thing, token, value: oversized }, context));
			assert.equal(probe.calls.length, beforeOversized, "oversized value requested a key");
		} finally {
			oversized.fill(0);
		}

		assert.ok(
			probe.calls.every((called) => called === vault),
			"requested another vault",
		);
		// Both SQLite surfaces are part of the persistence boundary: no plaintext may appear.
		for (const file of [running.path, `${running.path}-wal`]) {
			const bytes = await readFile(file);
			assert.equal(bytes.indexOf(FIRST), -1, "first plaintext appeared in the database");
			assert.equal(bytes.indexOf(SECOND), -1, "second plaintext appeared in the database");
		}

		// A missing encrypted row cannot strand lifecycle metadata, and removing the final secret does not retire its
		// vault.
		const stored = await values.read({ thing, token }, context);
		assert.ok(stored !== null);
		await values.discard({ thing, token }, context);
		const beforeRemove = probe.calls.length;
		await secrets.remove({ thing, token }, context);
		await secrets.remove({ thing, token }, context);
		assert.equal(probe.calls.length, beforeRemove, "removal requested a key");
		assert.equal(await values.read({ thing, token }, context), null);
		assert.equal(
			(await thingSecrets.records.one.page({ owner: SECRETS_OWNER, token, thing }, 1, context)).items.length,
			0,
		);
		assert.equal((await things.thing(vault, context)) === undefined ? 0 : 1, 1);
		assert.ok(probe.issued.every(cleared), "a key copy was retained");
	});

	it("seals with the primary vault's key and opens only with that exact key, untampered", async (t) => {
		const { running, secrets, vault } = await setup(t);
		const sealed = await secrets.seal({ value: FIRST }, context);
		assert.equal(sealed.vault, vault);
		const opened = await secrets.unseal({ sealed }, context);
		try {
			assert.ok(timingSafeEqual(opened, FIRST), "unsealed value changed");
		} finally {
			opened.fill(0);
		}
		const flipped = (encoded: string) => {
			const bytes = Buffer.from(encoded, "base64");
			bytes[0] = bytes[0]! ^ 1;
			return bytes.toString("base64");
		};
		await refused(
			secrets.unseal({ sealed: { ...sealed, ciphertext: flipped(sealed.ciphertext) } }, context),
			"item-unreadable",
		);
		await refused(secrets.unseal({ sealed: { ...sealed, tag: flipped(sealed.tag) } }, context), "item-unreadable");
		await refused(secrets.unseal({ sealed: { ...sealed, fingerprint: "a".repeat(64) } }, context), "key-missing");
		await refused(secrets.unseal({ sealed: { ...sealed, vault: ids.thing("other-vault") } }, context), "key-missing");
		// Sealing writes nothing to the table.
		assert.equal(encryptedValueCount(running), 0);
	});

	it("refuses missing or malformed vault selection metadata without consulting the key file", async (t) => {
		const { running, openAt, probe, secrets, values, thing, vault } = await setup(t);
		const token = await secrets.put({ thing, value: FIRST }, context);
		const { primaryVault } = await values.vaultSelection({}, context);
		assert.ok(primaryVault);
		const target = { vault: ids.thing("destination"), fingerprint: null };
		for (const [selection, code] of [
			[{ primaryVault: null, activeMigration: null }, "key-missing"],
			[{ primaryVault: { vault, fingerprint: "" }, activeMigration: null }, "access-denied"],
			[{ primaryVault: { vault, fingerprint: "x".repeat(64) }, activeMigration: null }, "access-denied"],
			[{ primaryVault: null, activeMigration: { target } }, "access-denied"],
			[{ primaryVault, activeMigration: { source: target } }, "access-denied"],
			[{ primaryVault, activeMigration: { target, source: primaryVault } }, "access-denied"],
			[{ primaryVault, activeMigration: { target: { vault, fingerprint: null } } }, "access-denied"],
		] as const) {
			const copied = await crashCopy(t, running, "pi-roam-secrets-selection-");
			{
				using database = new DatabaseSync(copied);
				const changed = database
					.prepare(
						`UPDATE chord_revisions SET content = ? WHERE document_id IN (
						SELECT id FROM chord_documents WHERE owner = 'pi.secrets.encrypted-value-store'
						AND kind = 'pi.secrets.vault-custody' AND retired_at IS NULL
					)`,
					)
					.run(JSON.stringify(selection));
				assert.equal(changed.changes, 1);
			}
			const next = await openAt(copied);
			const recovered = await next.host.get(Secrets, {}, context);
			const before = probe.calls.length;
			await refused(recovered.get({ thing, token }, context), code);
			await refused(recovered.replace({ thing, token, value: SECOND }, context), code);
			await refused(recovered.put({ thing, value: SECOND }, context), code);
			if (code === "access-denied") {
				const migration = await next.host.get(VaultMigration, {}, context);
				const { person } = await machineOwner(next, context);
				await refused(
					migration.prepare({ kind: FileVaultKind.name, person, name: "Secondary key vault", input: {} }, context),
					code,
				);
			}
			assert.equal(encryptedValueCount(next), 1);
			assert.equal(pendingSecretCount(next), 0);
			await recovered.remove({ thing, token }, context);
			assert.equal(encryptedValueCount(next), 0);
			assert.equal(probe.calls.length, before, "unregistered key was consulted");
		}
		await readValue(secrets, thing, token, FIRST);
	});

	it("refuses a row naming another vault even on replacement", async (t) => {
		const { running, dataDir, probe, secrets, thing, vault } = await setup(t);
		const token = await secrets.put({ thing, value: FIRST }, context);
		// Provisioning alone does not make another file key eligible for custody.
		const abandoned = ids.thing("abandoned-vault");
		await provisionFileVaultKey(dataDir, abandoned);
		using database = new DatabaseSync(running.path);
		const move = database.prepare(
			'UPDATE "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" SET vault = ? WHERE token = ?',
		);
		move.run(abandoned, token);
		const before = probe.calls.length;
		await refused(secrets.replace({ thing, token, value: SECOND }, context), "access-denied");
		await refused(secrets.get({ thing, token }, context), "access-denied");
		assert.equal(probe.calls.length, before, "another vault was consulted");
		move.run(vault, token);
		await readValue(secrets, thing, token, FIRST);
	});

	it("refuses a substituted file key for creation and replacement, including after restart", async (t) => {
		const { running, dataDir, reopen, secrets, thing, vault } = await setup(t);
		const path = fileVaultKeyPath(dataDir, vault);
		const substituteVault = ids.thing("substitute");
		await provisionFileVaultKey(dataDir, substituteVault);
		const substitute = fileVaultKeyPath(dataDir, substituteVault);
		await rename(path, `${path}.original`);
		await rename(substitute, path);
		// Even a vault without any encrypted rows must remember its original key.
		await refused(secrets.put({ thing, value: FIRST }, context), "key-missing");
		assert.equal(encryptedValueCount(running), 0);
		assert.equal(pendingSecretCount(running), 0);
		await rename(path, substitute);
		await rename(`${path}.original`, path);
		const token = await secrets.put({ thing, value: FIRST }, context);

		await rename(path, `${path}.original`);
		await rename(substitute, path);
		await running.stop(context);
		const next = await reopen();
		const recovered = await next.host.get(Secrets, {}, context);
		await refused(recovered.get({ thing, token }, context), "key-missing");
		await refused(recovered.replace({ thing, token, value: SECOND }, context), "key-missing");
		await refused(recovered.put({ thing, value: SECOND }, context), "key-missing");
		assert.equal(encryptedValueCount(next), 1);
		assert.equal(pendingSecretCount(next), 0);
		await rename(path, substitute);
		await rename(`${path}.original`, path);
		await readValue(recovered, thing, token, FIRST);
		await recovered.replace({ thing, token, value: SECOND }, context);
		await readValue(recovered, thing, token, SECOND);
	});

	it("uses the last committed replacement when two replacements overlap", async (t) => {
		const { probe, secrets, thing } = await setup(t);
		const token = await secrets.put({ thing, value: FIRST }, context);
		const pause = probe.pauseNextKey();
		const replacing = secrets.replace({ thing, token, value: FIRST }, context);
		try {
			await pause.started;
			await secrets.replace({ thing, token, value: SECOND }, context);
			await readValue(secrets, thing, token, SECOND);
			pause.release();
			await replacing;
			await readValue(secrets, thing, token, FIRST);
		} finally {
			pause.release();
			await Promise.allSettled([replacing]);
		}
		assert.ok(probe.issued.every(cleared), "a key copy was retained");
	});

	it("does not resurrect a removed secret when replacement finishes later", async (t) => {
		const { running, probe, secrets, thing } = await setup(t);
		const token = await secrets.put({ thing, value: FIRST }, context);
		const pause = probe.pauseNextKey();
		const replacing = secrets.replace({ thing, token, value: SECOND }, context);
		try {
			await pause.started;
			await secrets.remove({ thing, token }, context);
			pause.release();
			await refused(replacing, "item-missing");
			await refused(secrets.get({ thing, token }, context), "access-denied");
			assert.equal(encryptedValueCount(running), 0);
		} finally {
			pause.release();
			await Promise.allSettled([replacing]);
		}
	});

	it("preserves the encrypted value when cancellation hides a committed Things row", async (t) => {
		const { running, probe, secrets, thingSecrets, thing } = await setup(t);
		const cancel = new AbortController();
		const aborted = new Error("caller cancelled delivery");
		const commit = RecordWrites.prototype.commit;
		t.mock.method(
			RecordWrites.prototype,
			"commit",
			function (this: RecordWrites, ...args: Parameters<typeof commit>) {
				assert.equal(encryptedValueCount(running), 1, "Things commit started before the encrypted value committed");
				assert.equal(committedSecretCount(running), 0, "a committed Things row existed before the final commit");
				args[0].check(() => cancel.abort(aborted));
				return commit.apply(this, args);
			},
		);
		let checked!: (bound: boolean) => void;
		const checkedBound = new Promise<boolean>((resolve) => {
			checked = resolve;
		});
		const isBound = RecordWrites.prototype.isBound;
		t.mock.method(
			RecordWrites.prototype,
			"isBound",
			async function (this: RecordWrites, ...args: Parameters<typeof isBound>) {
				const bound = await isBound.apply(this, args);
				checked(bound);
				return bound;
			},
		);
		await assert.rejects(
			secrets.put({ thing, value: FIRST }, withAbortSignal(cancel.signal, context)),
			(error: unknown) => error === aborted,
		);
		assert.equal(await checkedBound, true);
		assert.equal(
			(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 2, context)).items.length,
			1,
		);
		assert.equal(encryptedValueCount(running), 1);
		assert.ok(probe.issued.every(cleared), "a key copy was retained");
	});

	it("does not fall back when the recorded vault key is unavailable, but still removes locally", async (t) => {
		const { running, dataDir, secrets, thingSecrets, thing, vault } = await setup(t);
		const token = await secrets.put({ thing, value: FIRST }, context);
		const path = fileVaultKeyPath(dataDir, vault);
		await rename(path, `${path}.unavailable`);
		await refused(secrets.get({ thing, token }, context), "key-missing");
		await secrets.remove({ thing, token }, context);
		assert.equal(
			(await thingSecrets.records.one.page({ owner: SECRETS_OWNER, token, thing }, 1, context)).items.length,
			0,
		);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("clears invalid key copies, sanitizes custodian diagnostics and commits no rows", async (t) => {
		const { running, probe, secrets, thingSecrets, thing } = await setup(t);
		probe.shortKey();
		await refused(secrets.put({ thing, value: FIRST }, context), "vault-failed");
		assert.equal(
			(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length,
			0,
		);
		assert.equal(encryptedValueCount(running), 0);
		assert.ok(probe.issued.every(cleared), "an invalid key copy was retained");

		probe.restoreKey();
		probe.failKey(new Error("untrusted custodian diagnostic"));
		await refused(secrets.put({ thing, value: FIRST }, context), "vault-failed");
		assert.equal(
			(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length,
			0,
		);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("lets owner retirement win over an in-flight secret reservation", async (t) => {
		const { running, probe, things, secrets, thingSecrets, workspace, thing } = await setup(t);
		HOOKS.length = 0;
		const pause = probe.pauseNextKey();
		const putting = secrets.put({ thing, value: FIRST }, context);
		try {
			await pause.started;
			assert.equal(pendingSecretCount(running), 1);
			assert.equal(encryptedValueCount(running), 0);

			await things.remove({ workspace, thing }, context);
			await eventually(
				() => running.runs("pi.things.retire"),
				(count) => count === 0,
			);
			assert.equal(HOOKS.filter((hook) => hook === `deleted ${thing}`).length, 1);
			assert.equal((await things.thing(thing, context)) === undefined ? 0 : 1, 0);

			pause.release();
			await assert.rejects(putting);
			assert.equal(pendingSecretCount(running), 0);
			assert.equal(encryptedValueCount(running), 0);
			assert.equal(
				(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length,
				0,
			);
		} finally {
			pause.release();
			await Promise.allSettled([putting]);
		}
	});

	it("cleans every page of a deleted Thing without ciphertext or retained keys", async (t) => {
		const { running, dataDir, probe, things, secrets, thingSecrets, values, workspace, thing, vault } =
			await setup(t);
		HOOKS.length = 0;
		const missingToken = await secrets.put({ thing, value: FIRST }, context);
		for (let i = 0; i < 50; i++) await secrets.put({ thing, value: SECOND }, context);
		const binding = { thing, token: missingToken };
		assert.ok((await values.read(binding, context)) !== null);
		await values.discard(binding, context);
		const path = fileVaultKeyPath(dataDir, vault);
		await rename(path, `${path}.unavailable`);
		const calls = probe.calls.length;

		await things.remove({ workspace, thing }, context);
		await eventually(
			() => running.runs("pi.things.retire"),
			(count) => count === 0,
		);

		assert.ok(HOOKS.includes(`deleted ${thing}`), "the kind's deleted hook did not run");
		assert.equal(
			(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length,
			0,
		);
		assert.equal(encryptedValueCount(running), 0);
		assert.equal(probe.calls.length, calls, "Thing cleanup requested a vault key");
		assert.equal((await things.thing(vault, context)) === undefined ? 0 : 1, 1);
		assert.ok(probe.issued.every(cleared), "a key copy was retained");
	});

	// The things store's job retries after its real 1 s first delay.
	it("retries the owner's retirement when secret retirement fails (slow)", async (t) => {
		t.mock.method(console, "error", () => {});
		const { running, things, secrets, thingSecrets, workspace, thing } = await setup(t);
		HOOKS.length = 0;
		await secrets.put({ thing, value: FIRST }, context);
		const remove = RecordWrites.prototype.remove;
		let removals = 0;
		t.mock.method(
			RecordWrites.prototype,
			"remove",
			async function (this: RecordWrites, ...args: Parameters<typeof remove>) {
				removals++;
				if (removals === 1) throw new Error("retry secret retirement");
				return remove.apply(this, args);
			},
		);

		await things.remove({ workspace, thing }, context);
		await eventually(
			() => running.runs("pi.things.retire"),
			(count) => count === 0,
		);

		assert.equal(HOOKS.filter((hook) => hook === `deleted ${thing}`).length, 2);
		assert.equal(removals, 2);
		assert.equal(
			(await thingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length,
			0,
		);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("waits for Secrets without rerunning the deleted hook and resumes when Secrets returns", async (t) => {
		t.mock.method(console, "error", () => {});
		const { running, probe, things, secrets, workspace, thing, vault } = await setup(t);
		HOOKS.length = 0;
		await secrets.put({ thing, value: FIRST }, context);
		const calls = probe.calls.length;
		await running.reload(
			SECRETS.name,
			context,
			defineFacet(() => {}),
		);

		await things.remove({ workspace, thing }, context);
		await eventually(
			async () => ({
				deleted: HOOKS.filter((hook) => hook === `deleted ${thing}`).length,
				rows: (
					await (
						await running.host.get(ThingRecords, {}, context)
					).records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)
				).items.length,
			}),
			(state) => state.deleted === 1 && state.rows === 1,
		);
		await running.reload(SECRETS.name, context, secretsServer);
		await eventually(
			() => running.runs("pi.things.retire"),
			(count) => count === 0,
		);

		assert.equal(
			(
				await (
					await running.host.get(ThingRecords, {}, context)
				).records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)
			).items.length,
			0,
		);
		assert.equal(HOOKS.filter((hook) => hook === `deleted ${thing}`).length, 1);
		assert.equal(encryptedValueCount(running), 0);
		assert.equal(probe.calls.length, calls, "resumed cleanup requested a vault key");
		assert.equal((await things.thing(vault, context)) === undefined ? 0 : 1, 1);
	});

	it("leaves retirement pending without Secrets and resumes cleanup after restart", async (t) => {
		const { running, reopen, probe, things, secrets, workspace, thing, vault } = await setup(t);
		HOOKS.length = 0;
		await secrets.put({ thing, value: FIRST }, context);
		const calls = probe.calls.length;
		await running.reload(
			SECRETS.name,
			context,
			defineFacet(() => {}),
		);

		await things.remove({ workspace, thing }, context);
		await eventually(
			async () => ({
				deleted: HOOKS.includes(`deleted ${thing}`),
				rows: (
					await (
						await running.host.get(ThingRecords, {}, context)
					).records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)
				).items.length,
				runs: running.runs("pi.things.retire"),
			}),
			(state) => state.deleted && state.rows === 1 && state.runs > 0,
		);
		assert.equal(encryptedValueCount(running), 1);

		await running.stop(context);
		const next = await reopen();
		await eventually(
			() => next.runs("pi.things.retire"),
			(count) => count === 0,
		);
		const nextThings = await thingsStore(next.host, context);
		const nextThingSecrets = await next.host.get(ThingRecords, {}, context);
		assert.equal(
			(await nextThingSecrets.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 1, context)).items.length,
			0,
		);
		assert.equal(encryptedValueCount(next), 0);
		assert.equal(probe.calls.length, calls, "resumed cleanup requested a vault key");
		assert.equal((await nextThings.thing(vault, context)) === undefined ? 0 : 1, 1);
	});
});
