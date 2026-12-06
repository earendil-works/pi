// The server-only Secrets contract: plaintext is lent to one callback and cleared after every outcome.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type Secrets, withSecret } from "../contract.server.ts";

describe("withSecret", () => {
	it("clears the provided plaintext after the callback succeeds", async () => {
		const value = Uint8Array.from([1, 2, 3]);
		const secrets = {
			get: async () => ({ value, revision: "revision" }),
		} as unknown as Reference<typeof Secrets>;

		const result = await withSecret(
			secrets,
			{ thing: ids.thing("thing"), token: "token" },
			(given, revision) => {
				assert.equal(given, value);
				assert.equal(revision, "revision");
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
			get: async () => ({ value, revision: "revision" }),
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
