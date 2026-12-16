// Which pages may use the owner's access to a forward (`forward-origin.ts`): a WebSocket only from the forward's own
// origin or a sibling `fwd--` forward of this Pi; a post from anywhere but another page of Radius's domain; GET and
// HEAD from anywhere.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ownerAdmitted } from "../forward-origin.ts";

const LABEL = "0123456789abcdef0123456789abcdef";

const OWN = `https://fwd--${LABEL}--web1.rdtun.com`;

const SIBLING = `https://fwd--${LABEL}--api2.rdtun.com`;

const STRANGER = "https://pub--fedcba9876543210fedcba9876543210--x1.rdtun.com";

const PUBLIC_SELF = `https://pub--${LABEL}--web1.rdtun.com`;

describe("the owner's channels by Origin", () => {
	it("admits a WebSocket from the forward itself or a sibling forward only", () => {
		assert.equal(ownerAdmitted("ws", "GET", [OWN], OWN), true);
		assert.equal(ownerAdmitted("ws", "GET", [SIBLING], OWN), true);
		assert.equal(ownerAdmitted("ws", "GET", [], OWN), true, "no Origin: no page");
		for (const origin of [STRANGER, PUBLIC_SELF, "https://example.com", "null"]) {
			assert.equal(ownerAdmitted("ws", "GET", [origin], OWN), false, origin);
		}
	});

	it("admits a post from anywhere but another page of Radius's domain", () => {
		assert.equal(ownerAdmitted("http", "POST", ["https://example.com"], OWN), true, "an OAuth form_post");
		assert.equal(ownerAdmitted("http", "POST", [SIBLING], OWN), true);
		assert.equal(ownerAdmitted("http", "POST", [STRANGER], OWN), false);
		assert.equal(ownerAdmitted("http", "POST", ["https://rdtun.com"], OWN), false);
		assert.equal(ownerAdmitted("http", "GET", [STRANGER], OWN), true, "a navigation");
		assert.equal(ownerAdmitted("http", "HEAD", [STRANGER], OWN), true);
	});
});
