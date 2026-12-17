// A configuration's route compared (`provider-config.ts`, `sameRoute`): a model naming its route's own address or API
// is no destination of its own on either side, so a sign-in stored for an unchanged configuration before that rule
// (its route listing the model with the connection's API) still matches it; a different address, or a model's API of
// its own, doesn't.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Route } from "../own.server.ts";
import { routeOf, sameRoute } from "../provider-config.ts";
import { own } from "./own-ids.ts";

const API = "openai-completions";
const ENTRY = { baseUrl: "http://127.0.0.1:11434/v1", api: API, models: [{ id: "qwen", api: API }] };

/** The route a sign-in stored for `ENTRY` before a model's redundant API was left out: the model listed with it. */
const STORED: Route = { baseUrl: ENTRY.baseUrl, api: API, models: [{ model: own.model("qwen"), api: API }] };

describe("a route compared", () => {
	// A reviewer's reproduction: an unchanged, signed-in endpoint asked to sign in again.
	it("matches a stored route that lists a model with its route's own API", () => {
		assert.equal(sameRoute(STORED, routeOf(ENTRY)), true);
		assert.equal(sameRoute(routeOf(ENTRY), STORED), true);
	});

	it("tells a different address or a model's API of its own apart", () => {
		assert.equal(sameRoute(STORED, routeOf({ ...ENTRY, baseUrl: "http://localhost:9000/v1" })), false);
		const other = { ...ENTRY, models: [{ id: "qwen", api: "anthropic-messages" }] };
		assert.equal(sameRoute(STORED, routeOf(other)), false);
	});
});
