// A model provider's setup as a request reads it (`setup-index.ts`), pure: made once per setup object (a second request
// of the same setup reads the same index: no stored configuration re-read, no model list walked), a model's headers
// found by its id, its override's over its definition's (pi's order, names in any case), a model with none absent; a
// setup with no configuration the provider's defaults. A stored credential's route compared once per token; the index
// collected with its setup.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { collected } from "../../../test/until.ts";
import { NO_CONFIG, type ProviderId } from "../contract.ts";
import type { EffectiveSetup } from "../own.server.ts";
import { setupIndex, signedForHere } from "../setup-index.ts";
import { own } from "./own-ids.ts";

const PROVIDER = ids.thing("p") as ProviderId;

/** An app-made setup with a custom model `mine` and an override of `small`, both with headers. */
const APP: EffectiveSetup = {
	kind: "app",
	config: {
		provider: PROVIDER,
		connection: { baseUrl: "https://proxy.example" },
		headers: [],
		models: [{ id: "mine", headers: { "X-Model": "d" } }, { id: "plain" }],
		overrides: { mine: { headers: { "x-model": "o" } }, small: { headers: { "X-Small": "s" } } },
		revision: own.revision("r1"),
	},
	revision: own.revision("r1"),
	route: { baseUrl: "https://proxy.example", models: [] },
};

describe("a setup's index", () => {
	it("is made once per setup object", () => {
		const first = setupIndex(PROVIDER, APP);
		assert.ok(setupIndex(PROVIDER, APP) === first, "the same index for the same setup");
		assert.ok(setupIndex(PROVIDER, { ...APP }) !== first, "another setup object: another index");
		assert.equal(first.revision, "r1");
		assert.equal(first.route.baseUrl, "https://proxy.example");
	});

	it("finds a model's headers by id, its override's over its definition's", () => {
		const { modelHeaders } = setupIndex(PROVIDER, APP);
		assert.deepEqual(modelHeaders.get("mine"), { "x-model": "o" });
		assert.deepEqual(modelHeaders.get("small"), { "X-Small": "s" });
		assert.equal(modelHeaders.has("plain"), false, "a model with no headers is absent");
	});

	it("of no configuration is the provider's defaults", () => {
		const index = setupIndex(PROVIDER, { kind: "none" });
		assert.equal(index.revision, NO_CONFIG);
		assert.deepEqual(index.route, { models: [] });
		assert.equal(index.config.provider, PROVIDER);
		assert.equal(index.modelHeaders.size, 0);
	});
});

describe("a setup's index, kept", () => {
	it("compares a stored credential's route once per token", () => {
		const index = setupIndex(PROVIDER, APP);
		const elsewhere = { baseUrl: "https://other.example", models: [] };
		assert.equal(signedForHere(index, "t1", APP.kind === "app" ? APP.route : elsewhere), true);
		// The same token answers from the first comparison: a token's route is written with it.
		assert.equal(signedForHere(index, "t1", elsewhere), true);
		assert.equal(signedForHere(index, "t2", elsewhere), false);
	});

	it("is collected with its setup", async () => {
		let setup: EffectiveSetup | undefined = { ...APP };
		const index = new WeakRef(setupIndex(PROVIDER, setup));
		setup = undefined;
		assert.ok(await collected([index]), "the index goes with its setup");
	});
});
