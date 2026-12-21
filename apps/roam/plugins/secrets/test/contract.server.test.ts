// The server-only Secrets contract: plaintext is lent to one callback and cleared after every outcome; which refusals
// say a value is not to be had here (`valueUnavailable`, `valueDamaged`), a vault failing now never among them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type Secrets, secretError, valueDamaged, valueUnavailable, withSecret } from "../contract.server.ts";

describe("withSecret", () => {
	it("clears the provided plaintext after the callback succeeds", async () => {
		const value = Uint8Array.from([1, 2, 3]);
		const secrets = {
			get: async () => value,
		} as unknown as Reference<typeof Secrets>;

		const result = await withSecret(
			secrets,
			{ thing: ids.thing("thing"), token: "token" },
			(given) => {
				assert.equal(given, value);
				return "used";
			},
			context,
		);

		assert.equal(result, "used");
		assert.ok(value.every((byte) => byte === 0));
	});

	it("clears the provided plaintext after the callback throws", async () => {
		const value = Uint8Array.from([1, 2, 3]);
		const secrets = {
			get: async () => value,
		} as unknown as Reference<typeof Secrets>;

		await assert.rejects(
			withSecret(
				secrets,
				{ thing: ids.thing("thing"), token: "token" },
				() => {
					throw new Error("use failed");
				},
				context,
			),
			/use failed/,
		);
		assert.ok(value.every((byte) => byte === 0));
	});
});

describe("valueUnavailable and valueDamaged", () => {
	it("say a value is not to be had here, never for a vault failing now or another error", () => {
		for (const code of ["item-missing", "item-unreadable", "key-missing", "access-denied"] as const) {
			assert.equal(valueUnavailable(secretError(code)), true, code);
		}
		assert.equal(valueUnavailable(secretError("vault-failed")), false, "a vault failing now passes on");
		assert.equal(valueUnavailable(new Error("pi.secrets.item-missing")), false, "not a refusal");
		assert.equal(valueDamaged(secretError("item-unreadable")), true);
		assert.equal(valueDamaged(secretError("key-missing")), false, "a key not here may come");
	});
});
