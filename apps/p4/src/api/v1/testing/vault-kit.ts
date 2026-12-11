// The contract test kit of a vault kind's key custody (`VaultBackend`, the secrets plugin's `/v1/server/secrets`): what
// every implementation of `VaultV1` keeps, as cases a plugin's test runs against its own backend (the secrets plugin's
// against the built-in file vault). Fingerprints are SHA-256 of the key in lowercase hex; a provision never replaces a
// key; a load answers a fresh 32-byte buffer of exactly that key, never provisions, and reports an absent key as
// `pi.secrets.key-missing`; vaults' keys are apart.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, PluginError, type ThingId } from "@earendil-works/p4/v1";
import { SECRET_KEY_BYTES, type VaultBackend } from "@earendil-works/p4/v1/server/secrets";

/** A backend under test, with two vaults of its kind nothing provisioned yet. */
export type VaultUnderTest = {
	readonly backend: VaultBackend;
	readonly vaults: readonly [ThingId, ThingId];
};

/** Defines the cases of `VaultBackend`'s contract for the backend `setup` makes, fresh for each case, under `name`. */
export function vaultBackendCases(name: string, setup: (t: TestContext) => Promise<VaultUnderTest>): void {
	describe(`${name}: VaultBackend's contract`, () => {
		it("provisions a key and answers its SHA-256 fingerprint in lowercase hex", async (t) => {
			const { backend, vaults } = await setup(t);
			assert.match(await backend.provisionKey(vaults[0], context), /^[0-9a-f]{64}$/);
		});

		it("never replaces a provisioned key: a second provision answers the same fingerprint", async (t) => {
			const { backend, vaults } = await setup(t);
			const first = await backend.provisionKey(vaults[0], context);
			assert.equal(await backend.provisionKey(vaults[0], context), first);
		});

		it("loads exactly the key of the fingerprint, as a fresh buffer each time", async (t) => {
			const { backend, vaults } = await setup(t);
			const fingerprint = await backend.provisionKey(vaults[0], context);
			const key = await backend.loadKey(vaults[0], fingerprint, context);
			assert.equal(key.length, SECRET_KEY_BYTES);
			assert.equal(createHash("sha256").update(key).digest("hex"), fingerprint);
			// Secrets clears each key it was given: the next load is not that buffer.
			key.fill(0);
			const again = await backend.loadKey(vaults[0], fingerprint, context);
			assert.equal(createHash("sha256").update(again).digest("hex"), fingerprint);
		});

		it("reports a vault never provisioned as key-missing, and a load provisions nothing", async (t) => {
			const { backend, vaults } = await setup(t);
			const missing = "0".repeat(64);
			await keyMissing(backend.loadKey(vaults[1], missing, context));
			await keyMissing(backend.loadKey(vaults[1], missing, context));
		});

		it("reports another fingerprint than the vault's key as key-missing", async (t) => {
			const { backend, vaults } = await setup(t);
			await backend.provisionKey(vaults[0], context);
			await keyMissing(backend.loadKey(vaults[0], "f".repeat(64), context));
		});

		it("keeps vaults apart: each its own key, one's fingerprint loads nothing of the other", async (t) => {
			const { backend, vaults } = await setup(t);
			const first = await backend.provisionKey(vaults[0], context);
			const second = await backend.provisionKey(vaults[1], context);
			assert.notEqual(first, second);
			await keyMissing(backend.loadKey(vaults[1], first, context));
		});
	});
}

/** Asserts that `loading` rejects with the secrets plugin's `key-missing`. */
async function keyMissing(loading: Promise<Uint8Array>): Promise<void> {
	await assert.rejects(
		loading,
		(error: unknown) => error instanceof PluginError && error.code === "pi.secrets.key-missing",
	);
}
