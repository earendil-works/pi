// The secrets server facet: VaultV1's owner and the built-in file vault's make-time provisioning and custody; the file
// vault, the kind's one thing, is fixed in Pi (target §3's `one`).

import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	PluginError,
	type PluginFacet,
	until,
} from "@earendil-works/p4/v1";
import { OneThing, type ServerRuntime as Runtime, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { refused } from "../../../test/things/kind-server.ts";
import { Board } from "../../../test/things/kinds.ts";
import { type World, world } from "../../../test/things/world.ts";
import { eventually, within } from "../../../test/until.ts";
import { Secrets } from "../contract.server.ts";
import { FileVaultKind } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { FileVaults, fileVaultKeyPath } from "../file-vault.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";
import secretsServer from "../server.ts";
import { SECRET_KEY_BYTES } from "../vault-backends.ts";

const SECRETS: PluginFacet<P4Principal> = { name: "pi.secrets", facet: secretsServer };
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

function runtime(dataDir: () => string): PluginFacet<P4Principal> {
	return {
		name: "pi.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				compose: () =>
					({
						get dataDir() {
							return dataDir();
						},
						machine: { user: "ann", hostname: "test" },
					}) as unknown as Runtime,
			}),
		),
	};
}

async function testWorld(t: TestContext, dataDir: () => string): Promise<World> {
	const running = await world(context, [runtime(dataDir), SECRETS]);
	t.after(() => running.close(context));
	return running;
}

describe("the secrets server facet", () => {
	it("seeds the fixed file vault and makes its key available to the file custodian", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "p4-secrets-server-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const dataDir = join(root, "data");
		await mkdir(dataDir, { mode: 0o700 });
		const running = await testWorld(t, () => dataDir);

		// The production facet serves its private encrypted-value store before public Secrets operations begin using it.
		const values = await running.host.get(EncryptedValueStore, {}, context);

		// Secrets maintains the built-in file vault as its one canonical thing.
		const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
		// The vault becomes visible only after its make-time key provisioning has succeeded.
		const vault = await until(one.thing, (thing) => thing !== "", within("the file vault", context));
		one.release();

		// Every committed file vault has an owner-only key file outside the Pi data directory.
		const keyFile = await lstat(fileVaultKeyPath(dataDir, vault));
		assert.ok(keyFile.isFile());
		assert.equal(keyFile.mode & 0o7777, 0o600);

		const custodian = new FileVaults(() => dataDir);
		// The committed vault's custodian supplies the required encryption-key size in caller-owned memory.
		const { primaryVault: active } = await values.vaultSelection({}, context);
		assert.ok(active !== null, "the committed vault has no registered fingerprint");
		assert.equal(active.vault, vault);
		const key = await custodian.loadKey(active.vault, active.fingerprint, context);
		try {
			assert.equal(key.length, SECRET_KEY_BYTES);
		} finally {
			key.fill(0);
		}
	});

	it("reuses published vault selection when a crash interrupts the vault Thing make", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "p4-secrets-selection-make-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const dataDir = join(root, "data");
		await mkdir(dataDir, { mode: 0o700 });
		const path = join(root, "original.sqlite");
		const crashed = join(root, "crashed.sqlite");
		const base = runtime(() => dataDir);
		// Initialize the Things store before observing the next host's vault selection publication.
		const initial = await world(context, [base], { at: path });
		await initial.host.get(ThingsStore, {}, context);
		await initial.close(context);

		const published = Promise.withResolvers<void>();
		const exec = DatabaseSync.prototype.exec;
		const gate = t.mock.method(DatabaseSync.prototype, "exec", function (this: DatabaseSync, sql: string) {
			exec.call(this, sql);
			if (sql !== "COMMIT") return;
			using database = new DatabaseSync(path, { readOnly: true });
			const selection = database
				.prepare(
					"SELECT 1 FROM chord_documents WHERE owner = 'pi.secrets.encrypted-value-store' AND kind = 'pi.secrets.vault-custody'",
				)
				.get();
			if (selection === undefined) return;
			gate.mock.restore();
			assert.equal(
				database.prepare('SELECT 1 FROM "pi.things.store:pi.things.things" WHERE kind = ?').get(FileVaultKind.name),
				undefined,
			);
			database.exec(`VACUUM INTO '${crashed.replaceAll("'", "''")}'`);
			published.resolve();
		});
		const running = await world(context, [base, SECRETS], { at: path });
		t.after(() => running.close(context));
		const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
		await published.promise;
		const original = await until(one.thing, (thing) => thing !== "", within("the original vault Thing", context));
		const { primaryVault: active } = await (await running.host.get(EncryptedValueStore, {}, context)).vaultSelection(
			{},
			context,
		);
		assert.ok(active !== null);
		assert.equal(active.vault, original);
		await running.close(context);

		const next = await world(context, [base, SECRETS], { at: crashed });
		try {
			const one = await next.host.get(OneThing, { kind: FileVaultKind.name }, context);
			const seeded = await until(one.thing, (thing) => thing !== "", within("the reseeded vault Thing", context));
			assert.notEqual(seeded, original, "the snapshot already contained the original vault Thing");
			const values = await next.host.get(EncryptedValueStore, {}, context);
			assert.deepEqual((await values.vaultSelection({}, context)).primaryVault, active);
			const things = await next.host.get(ThingsStore, {}, context);
			const thing = await things.make(
				{ kind: Board.name, workspace: await things.pi({}, context), name: "Owner", input: {}, by: BY },
				context,
			);
			const secrets = await next.host.get(Secrets, {}, context);
			const token = await secrets.put({ thing, value: Uint8Array.of(1) }, context);
			assert.equal((await values.read({ thing, token }, context))?.vault, original);
			const opened = await secrets.get({ thing, token }, context);
			try {
				assert.ok(opened.length === 1 && opened[0] === 1, "the recovered value changed");
			} finally {
				opened.fill(0);
			}
			await assert.rejects(lstat(fileVaultKeyPath(dataDir, seeded)), { code: "ENOENT" });
		} finally {
			await next.close(context);
		}
	});

	it("keeps the file vault fixed in Pi: it can't be removed, so it and its key stay", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "p4-secrets-server-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const dataDir = join(root, "data");
		await mkdir(dataDir, { mode: 0o700 });
		const running = await testWorld(t, () => dataDir);
		const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const vault = await until(one.thing, (thing) => thing !== "", within("the file vault", context));
		const things = await running.host.get(ThingsStore, {}, context);
		const pi = (await things.workspaces.children.page({ parent: ids.workspace("") }, 1, context)).items[0]!.workspace;
		// A kind's one thing is a fixed thing of Pi: nothing removes or deletes it, server code included.
		await refused(things.remove({ workspace: pi, thing: vault }, context), "invalid", "fixedStays");
		assert.equal(one.thing.value, vault);
		one.release();
		assert.deepEqual(
			running
				.rows("things")
				.filter((row) => row.kind === FileVaultKind.name)
				.map((row) => [row.thing, row.fixed]),
			[[vault, 1]],
		);
		assert.ok((await lstat(fileVaultKeyPath(dataDir, vault))).isFile());
	});

	it("does not commit the vault thing and refuses put when key provisioning fails", async (t) => {
		t.mock.method(console, "error", () => {});
		const root = await mkdtemp(join(tmpdir(), "p4-secrets-server-failure-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		let attempts = 0;
		const unavailable = join(root, "missing-parent", "data");
		// Key custody is a prerequisite for the vault thing: provisioning failure must fail the make.
		const running = await testWorld(t, () => {
			attempts++;
			return unavailable;
		});

		await eventually(
			() => attempts,
			(count) => count > 0,
		);
		// Make refusal is atomic: no canonical identity and no Things row exist without a provisioned key.
		const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
		assert.equal(one.thing.value, "");
		one.release();
		assert.equal(running.rows("things").filter((row) => row.kind === FileVaultKind.name).length, 0);

		const things = await running.host.get(ThingsStore, {}, context);
		const pi = (await things.workspaces.children.page({ parent: ids.workspace("") }, 1, context)).items[0]!.workspace;
		const thing = await things.make({ kind: Board.name, workspace: pi, name: "Thing", input: {}, by: BY }, context);
		const secrets = await running.host.get(Secrets, {}, context);
		await assert.rejects(secrets.put({ thing, value: Uint8Array.of(1) }, context), (error: unknown) => {
			assert.ok(error instanceof PluginError);
			assert.equal(error.code, secretsPlugin.id("vault-failed"));
			assert.deepEqual(error.details, { message: messages.message("vaultFailed") });
			assert.ok(!JSON.stringify({ message: error.message, details: error.details }).includes(unavailable));
			return true;
		});
	});
});
