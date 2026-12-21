// The Vault settings contract serves committed inventory, guarded migrations and file-vault recovery.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	obj,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, refused } from "@earendil-works/pi-roam/v1/testing";
import { Secrets, withSecret } from "../contract.server.ts";
import { FileVaultKind, VaultRecovery, VaultV1 } from "../contract.ts";
import { MacKeychainKind } from "../keychain-kind.ts";
import { VaultBackends } from "../vault-backends.ts";
import { VaultSettings } from "../vault-settings.ts";
import { OnePasswordVault, onePasswordPlugin, TestOnePassword } from "./one-password.ts";
import { type SecretsServer, secretsServer } from "./secrets-world.ts";

let server: SecretsServer | undefined;
afterEach(async () => {
	await server?.close();
	server = undefined;
});

async function asOwner<T>(
	on: SecretsServer,
	run: (settings: Reference<typeof VaultSettings>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const principal = await machineOwner(on, context);
	return on.host.root(async (ctx) => run(await ctx.get(VaultSettings, {}), ctx), context, { principal });
}

const configPlugin = plugin("test-configured-vault");
const ConfiguredVault = configPlugin.thing("vault", {
	implements: VaultV1,
	version: 1,
	input: obj({ account: str({ min: 1 }) }),
	ticks: {},
});
const configuredFacet = defineFacet((host) => {
	thingServer(host, ConfiguredVault, { implement: () => ({}) });
	contribute(host, configPlugin.id("backend"), (self) => {
		self.contribute(VaultBackends, {
			kind: ConfiguredVault.name,
			provisionKey: async () => {
				throw new Error("this vault needs setup");
			},
			loadKey: async () => {
				throw new Error("this vault needs setup");
			},
		});
	});
});

describe("Vault settings", () => {
	it("does not seed a Keychain vault or offer it through ordinary Thing creation", () => {
		assert.equal(MacKeychainKind.info.seed, undefined);
		assert.equal(MacKeychainKind.info.make, undefined);
	});

	it("admits only owners and lists a thing once while it has saved secrets", async () => {
		server = await secretsServer();
		await refused(
			server.host.root(async (ctx) => ctx.get(VaultSettings, {}), context, {
				principal: { kind: "person", person: ids.person("outsider"), name: "Out" },
			}),
			"forbidden",
		);
		assert.deepEqual(await asOwner(server, (settings, ctx) => settings.inventory({}, ctx)), []);
		const thing = await server.thing();
		const secrets = await server.host.get(Secrets, {}, context);
		const first = await secrets.put({ thing, value: Uint8Array.of(1) }, context);
		const second = await secrets.put({ thing, value: Uint8Array.of(2) }, context);
		assert.deepEqual(await asOwner(server, (settings, ctx) => settings.inventory({}, ctx)), [thing]);
		await secrets.remove({ thing, token: first }, context);
		assert.deepEqual(await asOwner(server, (settings, ctx) => settings.inventory({}, ctx)), [thing]);
		await secrets.remove({ thing, token: second }, context);
		assert.deepEqual(await asOwner(server, (settings, ctx) => settings.inventory({}, ctx)), []);
	});

	it("rotates a file-vault key once, preserves its secrets and rejects the stale request", async () => {
		server = await secretsServer();
		const thing = await server.thing();
		const secrets = await server.host.get(Secrets, {}, context);
		const token = await secrets.put({ thing, value: Uint8Array.of(3) }, context);
		await asOwner(server, async (settings, ctx) => {
			const before = await until(settings.status, (status) => status?.at.kind === "idle", ctx);
			assert.ok(before);
			const recovery = await ctx.get(VaultRecovery, {});
			const oldKey = await recovery.recoveryKey({}, ctx);
			const request = { at: before.at, action: { kind: "start", destination: FileVaultKind.name } } as const;
			const result = await settings.change(request, ctx);
			assert.ok(result?.rotated);
			assert.ok(result.recoveryKey !== oldKey, "the completion uses the rotated key");
			assert.ok(result.recoveryKey === (await recovery.recoveryKey({}, ctx)), "the completion uses the active key");
			const after = await until(
				settings.status,
				(status) => status?.at.kind === "idle" && status.at.primary !== before.at.primary,
				ctx,
			);
			assert.ok(after?.at.kind === "idle");
			assert.notEqual(after.at.primary, before.at.primary);
			assert.equal(after.primaryKind, FileVaultKind.name);
			await assert.rejects(settings.change(request, ctx), { code: "pi.secrets.vault-changed" });
		});
		await withSecret(secrets, { thing, token }, (value) => assert.deepEqual([...value], [3]), context);
	});

	it("offers compatible registered vaults and resumes an interrupted change without exporting an external key", async () => {
		const account = new TestOnePassword();
		server = await secretsServer([
			{ name: onePasswordPlugin.name, facet: account.facet },
			{ name: configPlugin.name, facet: configuredFacet },
		]);
		const running = server;
		await asOwner(running, async (settings, ctx) => {
			const selectable = settings.backends.value.filter((option) => option.selectable).map((option) => option.kind);
			assert.deepEqual(
				new Set(selectable),
				new Set([
					FileVaultKind.name,
					OnePasswordVault.name,
					...(process.platform === "darwin" ? [MacKeychainKind.name] : []),
				]),
			);
			await running.w.reload(
				onePasswordPlugin.name,
				context,
				defineFacet(() => {}),
			);
			await until(settings.backends, (entries) => !entries.some(({ kind }) => kind === OnePasswordVault.name), ctx);
			await running.w.reload(onePasswordPlugin.name, context, account.facet);
			await until(settings.backends, (entries) => entries.some(({ kind }) => kind === OnePasswordVault.name), ctx);
			const before = await until(settings.status, (status) => status?.at.kind === "idle", ctx);
			assert.ok(before);
			await assert.rejects(
				settings.change({ at: before.at, action: { kind: "start", destination: ConfiguredVault.name } }, ctx),
				{ code: "pi.secrets.migration-failed" },
			);
			account.available = false;
			await assert.rejects(
				settings.change({ at: before.at, action: { kind: "start", destination: OnePasswordVault.name } }, ctx),
				{ code: "pi.secrets.migration-failed" },
			);
			const interrupted = await until(settings.status, (status) => status?.at.kind === "preparing", ctx);
			assert.ok(interrupted?.at.kind === "preparing");
			account.available = true;
			const result = await settings.change({ at: interrupted.at, action: { kind: "resume" } }, ctx);
			assert.deepEqual(result, { destination: OnePasswordVault.name, rotated: false, recoveryKey: null });
			await until(
				settings.status,
				(status) => status?.at.kind === "idle" && status.primaryKind === OnePasswordVault.name,
				ctx,
			);
		});
	});
});
