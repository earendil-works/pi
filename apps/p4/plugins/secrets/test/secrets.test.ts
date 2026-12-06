// Public Secrets operations: make-time ownership, encrypted round trips, revision races and provisional cleanup.

import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	FileVaultKind,
	obj,
	type P4Principal,
	PluginError,
	type PluginFacet,
	plugin,
	type Reference,
	type ThingId,
	until,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	hashToken,
	OneThing,
	type ServerRuntime as Runtime,
	Secrets,
	ServerRuntime,
	ThingSecrets,
	thingServer,
	workspaceServer,
} from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { SecretRecordWrites } from "../../things/secret-records.ts";
import { Board, HOOKS } from "../../things/test/kinds.ts";
import { type World, world } from "../../things/test/world.ts";
import { MAX_SECRET_VALUE_BYTES } from "../contract.server.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { FileVaultCustodian } from "../file-vault.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";
import secretsServer from "../server.ts";

const testNames = plugin("test");

const SECRETS: PluginFacet<P4Principal> = { name: "@earendil-works/p4-secrets", facet: secretsServer };
const BY = { kind: "plugin", plugin: ids.plugin("test") } as const;
const FIRST = Uint8Array.from({ length: 113 }, (_, index) => (97 * index + 71) & 255);
const SECOND = Uint8Array.from({ length: 127 }, (_, index) => (59 * index + 19) & 255);

const ERROR_MESSAGES = {
	access_denied: { text: "Secret access denied", message: messages.message("accessDenied") },
	changed: { text: "Secret value changed", message: messages.message("changed") },
	key_missing: { text: "Secret vault key is missing", message: messages.message("keyMissing") },
	vault_failed: { text: "Secret vault failed", message: messages.message("vaultFailed") },
} as const;

function runtime(dataDir: string): PluginFacet<P4Principal> {
	return {
		name: "p4.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				compose: () => ({ dataDir, machine: { user: "ann", hostname: "test" } }) as unknown as Runtime,
			}),
		),
	};
}

function custodian(t: TestContext) {
	// The test custodian observes only vault and key identifiers. No payload or token crosses this boundary.
	const calls: (readonly [operation: "active" | "read", vault: string, keyReference?: string])[] = [];
	const issued: Uint8Array[] = [];
	const versions = new Map([
		["key-1", 1],
		["key-2", 2],
	]);
	let active = "key-1";
	let activeBytes = 32;
	let activeFailure: unknown;
	let paused: { readonly started: () => void; readonly wait: Promise<void> } | undefined;

	const key = (reference: string, length = 32) => {
		const fill = versions.get(reference);
		if (fill === undefined) throw new PluginError(secretsPlugin.id("key_missing"), "untrusted custodian diagnostic");
		const value = new Uint8Array(length).fill(fill);
		issued.push(value);
		return value;
	};
	const activeKey: FileVaultCustodian["activeKey"] = async (vault) => {
		calls.push(["active", vault]);
		const gate = paused;
		paused = undefined;
		if (gate !== undefined) {
			gate.started();
			await gate.wait;
		}
		if (activeFailure !== undefined) throw activeFailure;
		return { keyReference: active, value: key(active, activeBytes) };
	};
	const keyByReference: FileVaultCustodian["keyByReference"] = async (vault, keyReference) => {
		calls.push(["read", vault, keyReference]);
		return key(keyReference);
	};
	t.mock.method(FileVaultCustodian.prototype, "activeKey", activeKey);
	t.mock.method(FileVaultCustodian.prototype, "keyByReference", keyByReference);
	return {
		calls,
		issued,
		rotate: (keyReference: "key-1" | "key-2") => {
			active = keyReference;
		},
		forget: (keyReference: "key-1" | "key-2") => {
			versions.delete(keyReference);
		},
		shortActiveKey: () => {
			activeBytes = 31;
		},
		restoreActiveKey: () => {
			activeBytes = 32;
			activeFailure = undefined;
		},
		failActiveKey: (error: unknown) => {
			activeFailure = error;
		},
		pauseNextActive: () => {
			// Pausing key delivery creates real split-store races without replacing either Chord object with a mock.
			let started!: () => void;
			let release!: () => void;
			const began = new Promise<void>((resolve) => {
				started = resolve;
			});
			const wait = new Promise<void>((resolve) => {
				release = resolve;
			});
			paused = { started, wait };
			return { started: began, release };
		},
	};
}

async function setup(t: TestContext, more: readonly PluginFacet<P4Principal>[] = []) {
	const root = await mkdtemp(join(tmpdir(), "p4-secrets-operations-"));
	const dataDir = join(root, "data");
	await mkdir(dataDir, { mode: 0o700 });
	const plugins = [runtime(dataDir), SECRETS, ...more];
	const running = await world(context, plugins);
	const opened = [running];
	t.after(async () => {
		for (const instance of [...opened].reverse()) await instance.close(context);
		await rm(root, { recursive: true, force: true });
	});
	const probe = custodian(t);
	const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
	const vault = await until(one.thing, (thing) => thing !== "", within("the file vault", context));
	one.release();
	const things = await running.host.get(ThingsStore, {}, context);
	const secrets = await running.host.get(Secrets, {}, context);
	const thingSecrets = await running.host.get(ThingSecrets, {}, context);
	const values = await running.host.get(EncryptedValueStore, {}, context);
	const pi = (await things.workspaces.children.page({ parent: ids.workspace("") }, 1, context)).items[0]!.workspace;
	const parent = await things.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: pi, name: "Parent", input: {}, by: BY },
		context,
	);
	const workspace = await things.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name: "Workspace", input: {}, by: BY },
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
): Promise<string> {
	const result = await secrets.get({ thing, token }, context);
	try {
		assert.ok(timingSafeEqual(result.value, expected), "decrypted bytes changed");
		return result.revision;
	} finally {
		result.value.fill(0);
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
			.prepare(
				'SELECT COUNT(*) AS count FROM "@earendil-works/p4-secrets.encrypted-value-store:@earendil-works/p4-secrets.encrypted-values"',
			)
			.get() as { count: number };
		return row.count;
	} finally {
		database.close();
	}
}

function pendingSecretCount(running: World): number {
	return running.rows("pending-secrets").length;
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
	const kind = plugin(`p4-test-${name}`).thing(name, { version: 1, makers: "plugin", ticks: {} });
	const facet: PluginFacet<P4Principal> = {
		name: `p4-test-${name}`,
		facet: defineFacet((host) =>
			thingServer(host, kind, {
				implement: () => ({}),
				making: async ({ thing }, context) => {
					const secrets = await context.get(Secrets, {});
					const { token } = await secrets.put({ thing, value: FIRST }, context);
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

	it("stores a secret during making and keeps it after the Thing commits", async (t) => {
		const tokens = new Map<string, string>();
		const owner = secretMakingPlugin("secret-making-success", async (thing, token) => {
			tokens.set(thing, token);
		});
		const { things, secrets, thingSecrets, workspace, vault } = await setup(t, [owner.plugin]);
		const thing = await things.make(
			{ kind: owner.kind.name, workspace, name: "Secret owner", input: {}, by: BY },
			context,
		);
		const token = tokens.get(thing);
		assert.ok(token !== undefined);
		await readValue(secrets, thing, token, FIRST);
		const binding = (await thingSecrets.secrets.one.page({ tokenHash: hashToken(token), thing }, 1, context))
			.items[0];
		assert.ok(binding !== undefined);
		assert.equal(binding.vault, vault);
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
		const remove = SecretRecordWrites.prototype.remove;
		let removals = 0;
		t.mock.method(
			SecretRecordWrites.prototype,
			"remove",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof remove>) {
				if (args[2] === pendingThing) {
					removals++;
					assert.equal(
						encryptedValueCount(running),
						secretCount - removals,
						"retirement released a Things record before deleting its encrypted value",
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
			() => running.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
		assert.ok(pendingThing !== undefined);
		assert.equal(removals, secretCount);
		assert.deepEqual(events, ["put", "deleted", "cleanup"]);
		assert.equal((await thingSecrets.secrets.ofThing.page({ thing: pendingThing }, 1, context)).items.length, 0);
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
		const remove = SecretRecordWrites.prototype.remove;
		t.mock.method(
			SecretRecordWrites.prototype,
			"remove",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof remove>) {
				const result = await remove.apply(this, args);
				if (args[2] === (await entered.promise)) events.push("cleanup");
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
			() => running.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(events, ["put", "deleted", "cleanup"]);
		assert.equal((await thingSecrets.secrets.ofThing.page({ thing }, 1, context)).items.length, 0);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("rejects a workspace's pending making phase as a secret Thing", async (t) => {
		const kind = testNames.workspace("secret-making-workspace", {
			leaf: false,
			makers: "plugin",
			input: obj({}),
		});
		const plugin: PluginFacet<P4Principal> = {
			name: "p4-test-secret-making-workspace",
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
			/no secret Thing/,
		);
		await eventually(
			() => running.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
		assert.equal(encryptedValueCount(running), 0);
		assert.equal(running.rows("secrets").length, 0);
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
		const crashedRoot = await mkdtemp(join(tmpdir(), "p4-secrets-making-crash-"));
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
		const nextThingSecrets = await next.host.get(ThingSecrets, {}, context);
		await eventually(
			() => nextThingSecrets.secrets.ofThing.page({ thing }, 1, context),
			(page) => page.items.length === 0,
		);
		await eventually(
			() => next.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
		assert.ok(deleted.includes(thing));
		assert.equal(encryptedValueCount(next), 0);
	});

	it("startup clears a reservation abandoned before ciphertext", async (t) => {
		const { running, openAt, probe, secrets, thing } = await setup(t);
		const pause = probe.pauseNextActive();
		const putting = secrets.put({ thing, value: FIRST }, context);
		try {
			await pause.started;
			assert.equal(pendingSecretCount(running), 1);
			assert.equal(encryptedValueCount(running), 0);
			assert.equal(running.rows("secrets").length, 0);
			const crashed = await crashCopy(t, running, "p4-secrets-before-ciphertext-");
			pause.release();
			await putting;

			const next = await openAt(crashed);
			await next.host.get(Secrets, {}, context);
			assert.equal(pendingSecretCount(next), 0);
			assert.equal(encryptedValueCount(next), 0);
			assert.equal(next.rows("secrets").length, 0);
		} finally {
			pause.release();
			await Promise.allSettled([putting]);
		}
	});

	it("startup clears ciphertext abandoned before its Things commit", async (t) => {
		const { running, openAt, secrets, thing } = await setup(t);
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const commit = SecretRecordWrites.prototype.commit;
		const mocked = t.mock.method(
			SecretRecordWrites.prototype,
			"commit",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof commit>) {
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
			assert.equal(running.rows("secrets").length, 0);
			const crashed = await crashCopy(t, running, "p4-secrets-before-commit-");
			release.resolve();
			await putting;
			mocked.mock.restore();

			const next = await openAt(crashed);
			await next.host.get(Secrets, {}, context);
			assert.equal(pendingSecretCount(next), 0);
			assert.equal(encryptedValueCount(next), 0);
			assert.equal(next.rows("secrets").length, 0);
		} finally {
			release.resolve();
			await Promise.allSettled([putting]);
		}
	});

	it("startup sweeps an unreferenced encrypted row without pending metadata", async (t) => {
		const { running, openAt, secrets, thing } = await setup(t);
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const commit = SecretRecordWrites.prototype.commit;
		const mocked = t.mock.method(
			SecretRecordWrites.prototype,
			"commit",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof commit>) {
				entered.resolve();
				await release.promise;
				return commit.apply(this, args);
			},
		);
		const putting = secrets.put({ thing, value: FIRST }, context);
		try {
			await entered.promise;
			const crashed = await crashCopy(t, running, "p4-secrets-unreferenced-");
			const database = new DatabaseSync(crashed);
			try {
				database.exec(`
					DELETE FROM "@earendil-works/p4-things.store:@earendil-works/p4-things.pending-secrets";
					WITH RECURSIVE sequence(n) AS (
						SELECT 1
						UNION ALL SELECT n + 1 FROM sequence WHERE n < 51
					), source AS (
						SELECT * FROM "@earendil-works/p4-secrets.encrypted-value-store:@earendil-works/p4-secrets.encrypted-values" LIMIT 1
					)
					INSERT INTO "@earendil-works/p4-secrets.encrypted-value-store:@earendil-works/p4-secrets.encrypted-values"
						("$v", reference, tokenHash, thing, vault, keyReference, nonce, ciphertext, tag, revision)
					SELECT "$v", printf('orphan-%03d', n), tokenHash, thing, vault, keyReference, nonce, ciphertext, tag, revision
					FROM source CROSS JOIN sequence;
				`);
				const count = database
					.prepare(
						'SELECT COUNT(*) AS count FROM "@earendil-works/p4-secrets.encrypted-value-store:@earendil-works/p4-secrets.encrypted-values"',
					)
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
			assert.equal(next.rows("secrets").length, 0);
		} finally {
			release.resolve();
			await Promise.allSettled([putting]);
		}
	});

	it("startup preserves a fully committed encrypted row", async (t) => {
		const { running, openAt, secrets, thing } = await setup(t);
		const { token, revision } = await secrets.put({ thing, value: FIRST }, context);
		const crashed = await crashCopy(t, running, "p4-secrets-after-commit-");
		const next = await openAt(crashed);
		const recovered = await next.host.get(Secrets, {}, context);
		const current = await recovered.get({ thing, token }, context);
		assert.deepEqual([...current.value], [...FIRST]);
		assert.equal(current.revision, revision);
		assert.equal(pendingSecretCount(next), 0);
		assert.equal(encryptedValueCount(next), 1);
		assert.equal(next.rows("secrets").length, 1);
	});

	it("uses the fixed vault regardless of workspace Thing switches and defaults", async (t) => {
		const { things, secrets, thingSecrets, workspace, thing, vault } = await setup(t);
		await things.setDefaults({ workspace, showsThings: false }, context);
		await things.setSwitch({ workspace, item: { kind: "thing", thing: vault }, shown: false }, context);
		const { token } = await secrets.put({ thing, value: FIRST }, context);
		const binding = (await thingSecrets.secrets.one.page({ tokenHash: hashToken(token), thing }, 1, context))
			.items[0];
		assert.equal(binding?.vault, vault);
	});

	it("round trips bytes, revisions and removal without exposing another Thing's token", async (t) => {
		const { running, probe, things, secrets, thingSecrets, values, workspace, thing, vault } = await setup(t);
		const other = await things.make({ kind: Board.name, workspace, name: "Other", input: {}, by: BY }, context);
		const { token, revision: initialRevision } = await secrets.put({ thing, value: FIRST }, context);
		const tokenHash = hashToken(token);
		const binding = (await thingSecrets.secrets.one.page({ tokenHash, thing }, 1, context)).items[0]!;
		// Things retains lifecycle authority and routing metadata, never the plaintext or opaque token.
		assert.ok(binding.vault === vault, "recorded the wrong fixed vault");
		assert.equal(encryptedValueCount(running), 1);

		const beforeDenied = probe.calls.length;
		// Thing ownership is decided before custody, so another Thing cannot use the token as a key-lookup oracle.
		await refused(secrets.get({ thing: other, token }, context), "access_denied");
		await refused(secrets.replace({ thing: other, token, value: SECOND }, context), "access_denied");
		await secrets.remove({ thing: other, token }, context);
		assert.equal(probe.calls.length, beforeDenied);

		probe.rotate("key-2");
		// Rotation does not reinterpret existing ciphertext: reads request its retained version, while replacement uses
		// active.
		const revision = await readValue(secrets, thing, token, FIRST);
		assert.equal(revision, initialRevision, "put returned the wrong initial revision");
		const next = await secrets.replace({ thing, token, value: SECOND, expectedRevision: revision }, context);
		assert.ok(next !== revision, "replacement reused its revision");
		assert.ok((await readValue(secrets, thing, token, SECOND)) === next, "replacement returned the wrong revision");
		const beforeStale = probe.calls.length;
		// Known-stale and out-of-contract writes fail before custody, avoiding unnecessary key exposure and work.
		await refused(secrets.replace({ thing, token, value: FIRST, expectedRevision: revision }, context), "changed");
		assert.equal(probe.calls.length, beforeStale, "stale revision requested a key");

		const oversized = new Uint8Array(MAX_SECRET_VALUE_BYTES + 1);
		try {
			await assert.rejects(secrets.put({ thing, value: oversized }, context));
			await assert.rejects(secrets.replace({ thing, token, value: oversized }, context));
			assert.equal(probe.calls.length, beforeStale, "oversized value requested a key");
		} finally {
			oversized.fill(0);
		}

		const association = {
			reference: binding.reference,
			tokenHash: binding.tokenHash,
			thing: binding.thing,
			vault: binding.vault,
		};
		assert.ok(
			isDeepStrictEqual(probe.calls, [
				["active", vault],
				["read", vault, "key-1"],
				["active", vault],
				["read", vault, "key-2"],
			]),
			"custodian operations or key versions changed",
		);
		// Both SQLite surfaces are part of the persistence boundary: neither plaintext nor bearer authority may appear.
		for (const file of [running.path, `${running.path}-wal`]) {
			const bytes = await readFile(file);
			assert.equal(bytes.indexOf(FIRST), -1, "first plaintext appeared in the database");
			assert.equal(bytes.indexOf(SECOND), -1, "second plaintext appeared in the database");
			assert.equal(bytes.indexOf(Buffer.from(token)), -1, "opaque token appeared in the database");
		}

		// A missing encrypted row cannot strand lifecycle metadata, and removing the final secret does not retire its
		// vault.
		const stored = await values.read(association, context);
		assert.ok(stored !== null);
		await values.discard({ reference: stored.reference, revision: stored.revision }, context);
		const beforeRemove = probe.calls.length;
		await secrets.remove({ thing, token }, context);
		await secrets.remove({ thing, token }, context);
		assert.equal(probe.calls.length, beforeRemove, "removal requested a key");
		assert.equal(await values.read(association, context), null);
		assert.equal((await thingSecrets.secrets.one.page({ tokenHash, thing }, 1, context)).items.length, 0);
		assert.equal((await things.things.one.page({ thing: vault }, 1, context)).items.length, 1);
		assert.ok(probe.issued.every(cleared), "a key copy was retained");
	});

	it("rejects malformed persisted key references and revisions before custody", async (t) => {
		const { running, probe, secrets, thingSecrets, values, thing } = await setup(t);
		const { token } = await secrets.put({ thing, value: FIRST }, context);
		const binding = (await thingSecrets.secrets.one.page({ tokenHash: hashToken(token), thing }, 1, context))
			.items[0]!;
		const association = {
			reference: binding.reference,
			tokenHash: binding.tokenHash,
			thing: binding.thing,
			vault: binding.vault,
		};
		const stored = await values.read(association, context);
		assert.ok(stored !== null);
		const database = new DatabaseSync(running.path);
		try {
			for (const [field, original] of [
				["keyReference", stored.keyReference],
				["revision", stored.revision],
			] as const) {
				for (const invalid of ["", "x".repeat(201)]) {
					database
						.prepare(
							`UPDATE "@earendil-works/p4-secrets.encrypted-value-store:@earendil-works/p4-secrets.encrypted-values" SET "${field}" = ? WHERE reference = ?`,
						)
						.run(invalid, binding.reference);
					const before = probe.calls.length;
					await refused(secrets.get({ thing, token }, context), "access_denied");
					await refused(secrets.replace({ thing, token, value: SECOND }, context), "access_denied");
					assert.equal(probe.calls.length, before, "malformed persisted metadata requested a key");
				}
				database
					.prepare(
						`UPDATE "@earendil-works/p4-secrets.encrypted-value-store:@earendil-works/p4-secrets.encrypted-values" SET "${field}" = ? WHERE reference = ?`,
					)
					.run(original, binding.reference);
			}
		} finally {
			database.close();
		}
		await readValue(secrets, thing, token, FIRST);
	});

	for (const winner of ["conditional", "unconditional"] as const) {
		it(`keeps the ${winner} winner when an older conditional replacement finishes later`, async (t) => {
			const { probe, secrets, thing } = await setup(t);
			const { token } = await secrets.put({ thing, value: FIRST }, context);
			const revision = await readValue(secrets, thing, token, FIRST);
			const pause = probe.pauseNextActive();
			const stale = secrets.replace({ thing, token, value: FIRST, expectedRevision: revision }, context);
			try {
				await pause.started;
				const request =
					winner === "conditional"
						? { thing, token, value: SECOND, expectedRevision: revision }
						: { thing, token, value: SECOND };
				const winningRevision = await secrets.replace(request, context);
				pause.release();
				await refused(stale, "changed");
				assert.ok(
					(await readValue(secrets, thing, token, SECOND)) === winningRevision,
					"replacement returned the wrong winning revision",
				);
			} finally {
				pause.release();
				await Promise.allSettled([stale]);
			}
			assert.ok(probe.issued.every(cleared), "a key copy was retained");
		});
	}

	it("preserves the encrypted value when cancellation hides a committed Things row", async (t) => {
		const { running, probe, secrets, thingSecrets, thing } = await setup(t);
		const cancel = new AbortController();
		const aborted = new Error("caller cancelled delivery");
		const commit = SecretRecordWrites.prototype.commit;
		t.mock.method(
			SecretRecordWrites.prototype,
			"commit",
			function (this: SecretRecordWrites, ...args: Parameters<typeof commit>) {
				assert.equal(encryptedValueCount(running), 1, "Things commit started before the encrypted value committed");
				assert.equal(running.rows("secrets").length, 0, "a Things row existed before the final commit");
				args[0].check(() => cancel.abort(aborted));
				return commit.apply(this, args);
			},
		);
		let checked!: (bound: boolean) => void;
		const checkedBound = new Promise<boolean>((resolve) => {
			checked = resolve;
		});
		const isBound = SecretRecordWrites.prototype.isBound;
		t.mock.method(
			SecretRecordWrites.prototype,
			"isBound",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof isBound>) {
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
		assert.equal((await thingSecrets.secrets.ofThing.page({ thing }, 2, context)).items.length, 1);
		assert.equal(encryptedValueCount(running), 1);
		assert.ok(probe.issued.every(cleared), "a key copy was retained");
	});

	it("does not fall back when the recorded vault key is unavailable, but still removes locally", async (t) => {
		const { running, probe, secrets, thingSecrets, thing } = await setup(t);
		const { token } = await secrets.put({ thing, value: FIRST }, context);
		const tokenHash = hashToken(token);
		probe.forget("key-1");
		await refused(secrets.get({ thing, token }, context), "key_missing");
		await secrets.remove({ thing, token }, context);
		assert.equal((await thingSecrets.secrets.one.page({ tokenHash, thing }, 1, context)).items.length, 0);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("clears invalid key copies, sanitizes custodian diagnostics and commits no rows", async (t) => {
		const { running, probe, secrets, thingSecrets, thing } = await setup(t);
		probe.shortActiveKey();
		await refused(secrets.put({ thing, value: FIRST }, context), "vault_failed");
		assert.equal((await thingSecrets.secrets.ofThing.page({ thing }, 1, context)).items.length, 0);
		assert.equal(encryptedValueCount(running), 0);
		assert.ok(probe.issued.every(cleared), "an invalid key copy was retained");

		probe.restoreActiveKey();
		probe.failActiveKey(new Error("untrusted custodian diagnostic"));
		await refused(secrets.put({ thing, value: FIRST }, context), "vault_failed");
		assert.equal((await thingSecrets.secrets.ofThing.page({ thing }, 1, context)).items.length, 0);
		assert.equal(encryptedValueCount(running), 0);
	});

	it("lets owner retirement win over an in-flight secret reservation", async (t) => {
		const { running, probe, things, secrets, thingSecrets, workspace, thing } = await setup(t);
		HOOKS.length = 0;
		const pause = probe.pauseNextActive();
		const putting = secrets.put({ thing, value: FIRST }, context);
		try {
			await pause.started;
			assert.equal(pendingSecretCount(running), 1);
			assert.equal(encryptedValueCount(running), 0);

			await things.unlink({ workspace, thing }, context);
			await eventually(
				() => running.runs("@earendil-works/p4-things.retire"),
				(count) => count === 0,
			);
			assert.equal(HOOKS.filter((hook) => hook === `deleted ${thing}`).length, 1);
			assert.equal((await things.things.one.page({ thing }, 1, context)).items.length, 0);

			pause.release();
			await assert.rejects(putting);
			assert.equal(pendingSecretCount(running), 0);
			assert.equal(encryptedValueCount(running), 0);
			assert.equal((await thingSecrets.secrets.ofThing.page({ thing }, 1, context)).items.length, 0);
		} finally {
			pause.release();
			await Promise.allSettled([putting]);
		}
	});

	it("cleans every page of a deleted Thing without ciphertext or retained keys", async (t) => {
		const { running, probe, things, secrets, thingSecrets, values, workspace, thing, vault } = await setup(t);
		HOOKS.length = 0;
		const { token: missingToken } = await secrets.put({ thing, value: FIRST }, context);
		for (let i = 0; i < 50; i++) await secrets.put({ thing, value: SECOND }, context);
		const binding = (await thingSecrets.secrets.one.page({ tokenHash: hashToken(missingToken), thing }, 1, context))
			.items[0]!;
		const row = await values.read(
			{ reference: binding.reference, tokenHash: binding.tokenHash, thing, vault: binding.vault },
			context,
		);
		assert.ok(row !== null);
		await values.discard({ reference: row.reference, revision: row.revision }, context);
		probe.forget("key-1");
		const calls = probe.calls.length;

		await things.unlink({ workspace, thing }, context);
		await eventually(
			() => running.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);

		assert.ok(HOOKS.includes(`deleted ${thing}`), "the kind's deleted hook did not run");
		assert.equal((await thingSecrets.secrets.ofThing.page({ thing }, 1, context)).items.length, 0);
		assert.equal(encryptedValueCount(running), 0);
		assert.equal(probe.calls.length, calls, "Thing cleanup requested a vault key");
		assert.equal((await things.things.one.page({ thing: vault }, 1, context)).items.length, 1);
		assert.ok(probe.issued.every(cleared), "a key copy was retained");
	});

	it("retries the owner's retirement when secret retirement fails", async (t) => {
		t.mock.method(console, "error", () => {});
		const { running, things, secrets, thingSecrets, workspace, thing } = await setup(t);
		HOOKS.length = 0;
		await secrets.put({ thing, value: FIRST }, context);
		const remove = SecretRecordWrites.prototype.remove;
		let removals = 0;
		t.mock.method(
			SecretRecordWrites.prototype,
			"remove",
			async function (this: SecretRecordWrites, ...args: Parameters<typeof remove>) {
				removals++;
				if (removals === 1) throw new Error("retry secret retirement");
				return remove.apply(this, args);
			},
		);

		await things.unlink({ workspace, thing }, context);
		await eventually(
			() => running.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);

		assert.equal(HOOKS.filter((hook) => hook === `deleted ${thing}`).length, 2);
		assert.equal(removals, 2);
		assert.equal((await thingSecrets.secrets.ofThing.page({ thing }, 1, context)).items.length, 0);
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

		await things.unlink({ workspace, thing }, context);
		await eventually(
			async () => ({
				deleted: HOOKS.filter((hook) => hook === `deleted ${thing}`).length,
				rows: (await things.secrets.ofThing.page({ thing }, 1, context)).items.length,
			}),
			(state) => state.deleted === 1 && state.rows === 1,
		);
		await running.reload(SECRETS.name, context, secretsServer);
		await eventually(
			() => things.secrets.ofThing.page({ thing }, 1, context),
			(page) => page.items.length === 0,
		);

		assert.equal(HOOKS.filter((hook) => hook === `deleted ${thing}`).length, 1);
		assert.equal(encryptedValueCount(running), 0);
		assert.equal(probe.calls.length, calls, "resumed cleanup requested a vault key");
		assert.equal((await things.things.one.page({ thing: vault }, 1, context)).items.length, 1);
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

		await things.unlink({ workspace, thing }, context);
		await eventually(
			async () => ({
				deleted: HOOKS.includes(`deleted ${thing}`),
				rows: (await things.secrets.ofThing.page({ thing }, 1, context)).items.length,
				runs: running.runs("@earendil-works/p4-things.retire"),
			}),
			(state) => state.deleted && state.rows === 1 && state.runs > 0,
		);
		assert.equal(encryptedValueCount(running), 1);

		await running.stop(context);
		const next = await reopen();
		await eventually(
			() => next.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
		const nextThings = await next.host.get(ThingsStore, {}, context);
		const nextThingSecrets = await next.host.get(ThingSecrets, {}, context);
		assert.equal((await nextThingSecrets.secrets.ofThing.page({ thing }, 1, context)).items.length, 0);
		assert.equal(encryptedValueCount(next), 0);
		assert.equal(probe.calls.length, calls, "resumed cleanup requested a vault key");
		assert.equal((await nextThings.things.one.page({ thing: vault }, 1, context)).items.length, 1);
	});
});
