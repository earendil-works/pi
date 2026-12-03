// The secrets server facet: VaultV1's owner and the built-in file vault's make-time provisioning and backend; the file
// vault, the kind's one thing, is fixed in Pi (target §3's `one`).

import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	until,
} from "@earendil-works/p4/v1";
import { OneThing, type ServerRuntime as Runtime, ServerRuntime } from "@earendil-works/p4/v1/server";
import { eventually, within } from "../../../test/until.ts";
import { SecretVaultKinds, ThingsStore } from "../../things/contract.server.ts";
import { refused } from "../../things/test/kind-server.ts";
import { type World, world } from "../../things/test/world.ts";
import { FileVaultKind } from "../contract.ts";
import { EncryptedValueStore } from "../encrypted-value-store.ts";
import { fileVaultKeyPath } from "../file-vault.ts";
import secretsServer from "../server.ts";
import { SECRET_KEY_BYTES, type VaultBackend, VaultBackends } from "../vault-backends.ts";

const SECRETS: PluginFacet<P4Principal> = { name: "@earendil-works/p4-secrets", facet: secretsServer };

function runtime(dataDir: () => string): PluginFacet<P4Principal> {
	return {
		name: "p4.server",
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

async function testWorld(
	t: TestContext,
	dataDir: () => string,
	more: readonly PluginFacet<P4Principal>[] = [],
): Promise<World> {
	const running = await world(context, [runtime(dataDir), SECRETS, ...more]);
	t.after(() => running.close(context));
	return running;
}

describe("the secrets server facet", () => {
	it("seeds the file vault and keeps eligibility fixed when another backend is registered", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "p4-secrets-server-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const dataDir = join(root, "data");
		await mkdir(dataDir, { mode: 0o700 });
		const unrelatedBackend: VaultBackend = {
			kind: "test.unrelated-vault",
			activeKey: async () => {
				throw new Error("unreachable test backend");
			},
			keyByReference: async () => {
				throw new Error("unreachable test backend");
			},
		};
		const unrelated: PluginFacet<P4Principal> = {
			name: "p4-test-unrelated-vault-backend",
			facet: defineFacet((_host, self) => self.contribute(VaultBackends, [unrelatedBackend])),
		};
		const running = await testWorld(t, () => dataDir, [unrelated]);

		// The production facet serves its private encrypted-value store before public Secrets operations begin using it.
		await running.host.get(EncryptedValueStore, {}, context);

		// Secrets maintains the built-in file vault as its one canonical thing.
		const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
		// The vault becomes visible only after its make-time key provisioning has succeeded.
		const vault = await until(one.thing, (thing) => thing !== "", within("the file vault", context));
		one.release();

		// Every committed file vault has an owner-only key file outside the Pi data directory.
		const keyFile = await lstat(fileVaultKeyPath(dataDir, vault));
		assert.ok(keyFile.isFile());
		assert.equal(keyFile.mode & 0o7777, 0o600);

		// Backend registration does not extend vault eligibility: only Pi's built-in file vault is eligible.
		const backends = await running.host.registry(VaultBackends, context);
		assert.ok(backends.value.has(unrelatedBackend.kind));
		const backend = backends.value.get(FileVaultKind.name)?.value;
		assert.ok(backend);
		const vaultKinds = await running.host.registry(SecretVaultKinds, context);
		assert.deepEqual([...(vaultKinds.value?.() ?? [])], [FileVaultKind.name]);
		// The committed vault's backend supplies the required encryption-key size in caller-owned memory.
		const key = await backend.activeKey(vault, context);
		try {
			assert.equal(key.value.length, SECRET_KEY_BYTES);
		} finally {
			key.value.fill(0);
		}
	});

	it("keeps the file vault fixed in Pi: its last link can't be removed, so it and its key stay", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "p4-secrets-server-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		const dataDir = join(root, "data");
		await mkdir(dataDir, { mode: 0o700 });
		const running = await testWorld(t, () => dataDir);
		const one = await running.host.get(OneThing, { kind: FileVaultKind.name }, context);
		const vault = await until(one.thing, (thing) => thing !== "", within("the file vault", context));
		const things = await running.host.get(ThingsStore, {}, context);
		const pi = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		// A kind's one thing is a fixed thing of Pi: nothing removes or deletes it, server code included.
		for (const expect of [undefined, "remove", "delete"] as const) {
			const asked = { workspace: pi, thing: vault, ...(expect === undefined ? {} : { expect }) };
			await refused(things.unlink(asked, context), "invalid", "fixedStays");
		}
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

	it("does not commit the vault thing when key provisioning fails", async (t) => {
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
	});
});
