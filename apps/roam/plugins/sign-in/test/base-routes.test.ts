// The sign-in plugin's share of the base's routes under both prefixes (`base-routes.ts`): `baseRoutes` serves each
// route under `/_pi-roam/` under the old prefix `/_p4/` too, the same route, and leaves every other one alone;
// `underOldPrefix` names a base address under the old prefix, `asRequested` under the prefix a request was asked at.
// (On the plugin's routes: `invite.test.ts`, `owner.test.ts`, `providers.test.ts`, `sign-out.test.ts`.)

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { HttpRoute } from "@earendil-works/pi-roam/v1/server";
import { asRequested, baseRoutes, underOldPrefix } from "../base-routes.ts";

describe("baseRoutes", () => {
	it("serves each route under /_pi-roam/ under /_p4/ too, the same route, and no other", () => {
		const route =
			(value: string): HttpRoute =>
			async () => ({ kind: "json", value });
		const page = route("page");
		const post = route("post");
		const other = route("other");
		const served = baseRoutes({
			"GET /_pi-roam/invite/:token": page,
			"POST /_pi-roam/sign-in/*": post,
			"GET /x/acme.polls/_pi-roam/": other,
		});
		assert.deepEqual(Object.keys(served).sort(), [
			"GET /_p4/invite/:token",
			"GET /_pi-roam/invite/:token",
			"GET /x/acme.polls/_pi-roam/",
			"POST /_p4/sign-in/*",
			"POST /_pi-roam/sign-in/*",
		]);
		assert.equal(served["GET /_p4/invite/:token"], page);
		assert.equal(served["POST /_p4/sign-in/*"], post);
	});
});

describe("a base address under the old prefix", () => {
	it("is named there by underOldPrefix", () => {
		assert.equal(underOldPrefix("/_pi-roam/sign-in/owner/"), "/_p4/sign-in/owner/");
	});

	it("is named there by asRequested for a request there, else as it is", () => {
		assert.equal(asRequested("/_pi-roam/invite/", "/_p4/invite/inv.s3cret"), "/_p4/invite/");
		assert.equal(asRequested("/_pi-roam/invite/", "/_pi-roam/invite/inv.s3cret"), "/_pi-roam/invite/");
		assert.equal(asRequested("/_pi-roam/invite/", "/w/_p4/invite/"), "/_pi-roam/invite/");
	});
});
