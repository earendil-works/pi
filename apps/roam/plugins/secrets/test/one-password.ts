// A test-only 1Password-style plugin; its external service is simulated entirely in memory.

import { createHash, randomBytes } from "node:crypto";
import { contribute, defineFacet, obj, plugin, type ThingId } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { VaultV1 } from "../contract.ts";
import { SECRET_KEY_BYTES, secretError, VaultBackends } from "../vault-backends.ts";

export const onePasswordPlugin = plugin("roam-test-one-password");

export const OnePasswordVault = onePasswordPlugin.thing("vault", {
	implements: VaultV1,
	version: 1,
	input: obj({}),
	ticks: {},
});

// The simulated external account outlives a plugin generation. A real plugin would implement these operations
// using an independently configured account, not another secret in Pi's primary vault.
export class TestOnePassword {
	readonly items = new Map<ThingId, Uint8Array>();
	available = true;
	readFailure: Error | undefined;
	provisions = 0;
	readonly delivered: Uint8Array[] = [];

	facet = defineFacet((host) => {
		thingServer(host, OnePasswordVault, { implement: () => ({}) });
		contribute(host, onePasswordPlugin.id("backend"), (self) => {
			self.contribute(VaultBackends, {
				kind: OnePasswordVault.name,
				provisionKey: async (vault) => {
					this.provisions++;
					if (!this.available) throw new Error("test account unavailable");
					let key = this.items.get(vault);
					if (key === undefined) {
						key = randomBytes(SECRET_KEY_BYTES);
						this.items.set(vault, key);
					}
					return createHash("sha256").update(key).digest("hex");
				},
				loadKey: async (vault) => {
					if (this.readFailure !== undefined) throw this.readFailure;
					if (!this.available) throw new Error("test account unavailable");
					const key = this.items.get(vault);
					if (key === undefined) throw secretError("key-missing");
					// Reading an item returns new bytes; Secrets verifies them against the registered fingerprint.
					const copy = Uint8Array.from(key);
					this.delivered.push(copy);
					return copy;
				},
			});
		});
	});
}
