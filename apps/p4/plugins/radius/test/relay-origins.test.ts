// The forwards' origins from the relay's upgrade answer (`relay-origins.ts`): a template is taken only when it holds
// `{forward}` once and makes an origin; none named leaves the addresses unknown.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NO_ORIGINS, originFor, originsOf } from "../relay-origins.ts";

const FORWARD = "https://fwd--abc--{forward}.rdtun.com";

const PUBLIC = "https://pub--abc--{forward}.rdtun.com";

describe("the relay's origins", () => {
	it("takes the templates the answer names, and fills in a forward's id", () => {
		const origins = originsOf({ "x-radius-forward-origin": FORWARD, "x-radius-public-forward-origin": PUBLIC });
		assert.deepEqual(origins, { forward: FORWARD, publicForward: PUBLIC });
		assert.equal(originFor(origins.forward, "web1"), "https://fwd--abc--web1.rdtun.com");
	});

	it("leaves the addresses unknown without templates, or with ones that make no origin", () => {
		assert.equal(originsOf({}), NO_ORIGINS);
		for (const bad of [
			"https://fwd--abc.rdtun.com",
			"https://{forward}.{forward}.rdtun.com",
			"https://fwd--{forward}.rdtun.com/path",
			"not a url {forward}",
		]) {
			assert.equal(originsOf({ "x-radius-forward-origin": bad }), NO_ORIGINS, bad);
		}
		assert.equal(originFor(null, "web1"), null);
	});
});
