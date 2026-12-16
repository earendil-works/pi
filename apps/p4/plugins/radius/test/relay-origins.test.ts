// The addresses in the relay's upgrade answer (`relay-origins.ts`): a forward's origin template is taken only when it
// holds `{forward}` once and makes an origin; none named leaves the addresses unknown. The Pi's own origin and join URL
// are taken together, only when the origin is exactly one and the join URL an http(s) URL with no query or fragment.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addressesOf, NO_ORIGINS, originFor, originsOf } from "../relay-origins.ts";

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

describe("the Pi's addresses at Radius", () => {
	const ORIGIN = "https://0123abcd.rdtun.com";

	it("takes the origin and the join URL, the join URL without its trailing slash", () => {
		const join = "https://radius.earendil.com/j/h4ndl3";
		assert.deepEqual(addressesOf({ "x-radius-origin": ORIGIN, "x-radius-join-url": join }), {
			origin: ORIGIN,
			joinUrl: join,
		});
		assert.deepEqual(addressesOf({ "x-radius-origin": ORIGIN, "x-radius-join-url": `${join}/` }), {
			origin: ORIGIN,
			joinUrl: join,
		});
	});

	it("takes neither without both, or with one that is no origin or a join URL with a query or fragment", () => {
		const join = "https://radius.earendil.com/j/h4ndl3";
		assert.equal(addressesOf({ "x-radius-origin": ORIGIN }), null);
		assert.equal(addressesOf({ "x-radius-join-url": join }), null);
		for (const [origin, joinUrl] of [
			[`${ORIGIN}/`, join],
			[`${ORIGIN}/w`, join],
			["ftp://0123abcd.rdtun.com", join],
			[ORIGIN, `${join}?a=1`],
			[ORIGIN, `${join}#`],
			[ORIGIN, "javascript:alert(1)"],
			[ORIGIN, "not a url"],
		] as const) {
			assert.equal(
				addressesOf({ "x-radius-origin": origin, "x-radius-join-url": joinUrl }),
				null,
				`${origin} ${joinUrl}`,
			);
		}
	});
});
