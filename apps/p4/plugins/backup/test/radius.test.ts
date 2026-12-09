// The Radius target type (`radius.ts`), with a stand-in access and a stand-in fetch: a choice does not open while this
// Pi is signed out of Radius (it may later: unreachable), nor while it is signed in to another organization (invalid);
// signed in to its organization it opens, its slots named with this Pi's device; a session deleted here is marked
// deleted in its description (`DELETED`), Radius keeping its slots; a choice from the page names no organization and is
// stored with the one signed in to; two choices are the same place when they name the same organization.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/p4/v1";
import type { RadiusAccessValue } from "@earendil-works/p4/v1/server";
import type { DeviceId } from "../contract.ts";
import { radiusTarget } from "../radius.ts";
import { DELETED } from "../targets.ts";

const DEVICE = "01234567-89ab-4def-8123-456789abcdef" as DeviceId;
const ORGANIZATION = "org_one";

/** The owner's Radius access to `organization`. */
function access(organization: string): RadiusAccessValue {
	return { gateway: "https://radius.example", organization, token: async () => "radius-token" };
}

/** The type with `now` as this Pi's access. */
const target = (now: RadiusAccessValue | undefined) =>
	radiusTarget(
		() => now,
		async () => DEVICE,
	);

describe("opening", () => {
	it("is unreachable while signed out of Radius, invalid while signed in to another organization", async () => {
		const settings = { organization: ORGANIZATION };
		assert.equal((await target(undefined).open(settings, context)).kind, "unreachable");
		assert.equal((await target(access("org_other")).open(settings, context)).kind, "invalid");
	});

	it("opens while signed in to its organization, its slots named with this Pi's device", async () => {
		const opened = await target(access(ORGANIZATION)).open({ organization: ORGANIZATION }, context);
		assert.ok(opened.kind === "open");
		assert.equal(opened.target.device, DEVICE);
	});
});

describe("a choice from the page", () => {
	it("names no organization: stored with the one this Pi is signed in to, kept as it is while signed out", async () => {
		assert.deepEqual(await target(access(ORGANIZATION)).complete({}, context), { organization: ORGANIZATION });
		assert.deepEqual(await target(undefined).complete({}, context), {});
		assert.deepEqual(await target(access("org_other")).complete({ organization: ORGANIZATION }, context), {
			organization: ORGANIZATION,
		});
	});

	it("opens without an organization in the one this Pi is signed in to", async () => {
		assert.equal((await target(access(ORGANIZATION)).open({}, context)).kind, "open");
	});
});

describe("a session deleted here", () => {
	it("is marked deleted in its description", async () => {
		const requests: Request[] = [];
		const realFetch = globalThis.fetch;
		globalThis.fetch = async (input, init) => {
			requests.push(new Request(input, init));
			return new Response(null, { status: 204 });
		};
		try {
			const opened = await target(access(ORGANIZATION)).open({ organization: ORGANIZATION }, context);
			assert.ok(opened.kind === "open");
			await opened.target.deleteSession("s1" as SessionId, context);
		} finally {
			globalThis.fetch = realFetch;
		}
		const [request] = requests;
		assert.equal(request?.method, "PUT");
		assert.equal(request?.url, `https://radius.example/v1/servers/${DEVICE}/sync/sessions/s1/meta`);
		assert.deepEqual(await request?.json(), DELETED);
	});
});

describe("the same place", () => {
	it("is the same organization", () => {
		const type = target(undefined);
		assert.equal(type.samePlace({ organization: "a" }, { organization: "a" }), true);
		assert.equal(type.samePlace({ organization: "a" }, { organization: "b" }), false);
	});
});
