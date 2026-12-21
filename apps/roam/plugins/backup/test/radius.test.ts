// The Radius target type (`radius.ts`), with a stand-in access and a stand-in fetch: a choice does not open while this
// Pi is signed out of Radius (it may later: unreachable), nor while it is signed in to another organization (invalid);
// signed in to its organization it opens, its slots named with this Pi's device; a session deleted here is deleted at
// Radius; a choice from the page names no organization and is stored with the one signed in to, only when the next open
// would take it (else refused, the target in force kept); two choices are the same place when they name the same
// organization.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet, type SessionId } from "@earendil-works/pi-roam/v1";
import type { RadiusAccessValue } from "@earendil-works/pi-roam/v1/server/radius";
import type { DeviceId } from "../own.ts";
import { radiusTarget } from "../radius.ts";
import { BackupTargets, openChoice } from "../targets.ts";
import { setTarget, targetOf, withBackup } from "./backup-world.ts";

const DEVICE = "01234567-89ab-4def-8123-456789abcdef" as DeviceId;
const ORGANIZATION = "org_one";

/** The owner's Radius access to `organization`. */
function access(organization: string): RadiusAccessValue {
	return {
		gateway: "https://radius.example",
		principal: "principal-1",
		organization,
		token: async () => "radius-token",
	};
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
	it("names no organization: its open answers the one this Pi is signed in to, to be stored; signed out, none", async () => {
		const open = await target(access(ORGANIZATION)).open({}, context);
		assert.deepEqual(open.kind === "open" ? open.settings : open.kind, { organization: ORGANIZATION });
		assert.equal((await target(undefined).open({}, context)).kind, "unreachable");
		assert.equal((await target(access("org_other")).open({ organization: ORGANIZATION }, context)).kind, "invalid");
	});

	it("is stored only as the next open takes it: settings it couldn't reopen with are refused, the target kept", async () => {
		// Astra A, round 2: a 201-character organization was stored, and the saved target refused at its next open.
		const long = target(access(`org_${"a".repeat(197)}`));
		const first = {
			name: "pi.a-test",
			facet: defineFacet((host) => contribute(host, "early-radius", (self) => self.contribute(BackupTargets, long))),
		};
		await withBackup(
			async (world) => {
				const types = (await world.t.host.registry(BackupTargets, context)).value;
				assert.equal(types.get("radius")?.value, long, "this test's Radius target wins its name");
				await setTarget(world, { type: "folder", settings: { machine: world.machine, path: world.folder } });
				const inForce = await targetOf(world);
				assert.ok(inForce !== null);
				await assert.rejects(
					setTarget(world, { type: "radius", settings: {} }),
					/can't open with/,
					"settings it can't reopen with refused",
				);
				assert.deepEqual(await targetOf(world), inForce, "nothing stored over the target in force");
			},
			[first],
		);
		// One it can reopen with is stored and reopens.
		const fits = target(access(ORGANIZATION));
		const second = {
			name: "pi.a-test",
			facet: defineFacet((host) => contribute(host, "early-radius", (self) => self.contribute(BackupTargets, fits))),
		};
		await withBackup(
			async (world) => {
				await setTarget(world, { type: "radius", settings: {} });
				const saved = await targetOf(world);
				assert.ok(saved !== null);
				const types = (await world.t.host.registry(BackupTargets, context)).value;
				const reopened = await openChoice(types, saved, context);
				assert.equal(reopened.kind, "open", "the stored choice reopens");
				if (reopened.kind === "open") await reopened.target.close(context);
			},
			[second],
		);
	});

	it("opens without an organization in the one this Pi is signed in to", async () => {
		assert.equal((await target(access(ORGANIZATION)).open({}, context)).kind, "open");
	});
});

describe("a session deleted here", () => {
	it("is deleted at Radius", async () => {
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
		assert.equal(request?.method, "DELETE");
		assert.equal(request?.url, `https://radius.example/v1/servers/${DEVICE}/sync/sessions/s1`);
	});
});

describe("the same place", () => {
	it("is the same organization", () => {
		const type = target(undefined);
		assert.equal(type.samePlace({ organization: "a" }, { organization: "a" }), true);
		assert.equal(type.samePlace({ organization: "a" }, { organization: "b" }), false);
	});
});
