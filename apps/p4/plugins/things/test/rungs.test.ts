// Rungs and plugin roles (`rungs.ts`, target §11): the rungs in order, a tick's `atLeast` in its normal form (the
// lowest rung, Admin's when it names none, and its plugin roles), an entry that is no rung refused, and the plugin
// role a plugin declares (`plugin().role`, its name `<plugin>.<short>`, kebab case).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, editor, participant, plugin, viewer } from "@earendil-works/p4/v1";
import { type AtLeast, type Reach, RUNGS, reaches, reachOf } from "../rungs.ts";

const forums = plugin("acme.forums");
const label = { namespace: "acme.forums", key: "roleModerator", params: [] };
const Moderator = forums.role("moderator", { label });
const Helper = forums.role("helper", { label });

describe("the rungs", () => {
	it("are Viewer < Participant < Editor < Admin, each reaching itself and those below", () => {
		assert.deepEqual(RUNGS, [viewer, participant, editor, admin]);
		const reached = RUNGS.map((rung) => RUNGS.filter((of) => reaches(rung, of)));
		assert.deepEqual(reached, [
			["viewer"],
			["viewer", "participant"],
			["viewer", "participant", "editor"],
			["viewer", "participant", "editor", "admin"],
		]);
	});
});

describe("a tick's reach (`reachOf`)", () => {
	const CASES: readonly { readonly atLeast: AtLeast | undefined; readonly reach: Reach }[] = [
		{ atLeast: undefined, reach: { rung: admin, roles: [] } },
		{ atLeast: viewer, reach: { rung: viewer, roles: [] } },
		{ atLeast: [editor, participant], reach: { rung: participant, roles: [] } },
		{ atLeast: [admin, Moderator], reach: { rung: admin, roles: ["acme.forums.moderator"] } },
		{ atLeast: [Moderator], reach: { rung: admin, roles: ["acme.forums.moderator"] } },
		{
			atLeast: [participant, Moderator, Helper],
			reach: { rung: participant, roles: ["acme.forums.moderator", "acme.forums.helper"] },
		},
		{ atLeast: [], reach: { rung: admin, roles: [] } },
	];
	for (const { atLeast, reach } of CASES) {
		it(`${JSON.stringify(atLeast)} is ${reach.rung} with ${reach.roles.length} roles`, () => {
			assert.deepEqual(reachOf(atLeast, "test.kind.ticks.t"), reach);
		});
	}

	it("refuses an entry that is no rung", () => {
		assert.throws(
			() => reachOf("owner" as AtLeast, "test.kind.ticks.t"),
			/test\.kind\.ticks\.t: atLeast names "owner", no rung/,
		);
		assert.throws(() => reachOf([viewer, "none"] as unknown as AtLeast, "w"), /atLeast names "none", no rung/);
	});
});

describe("a plugin role", () => {
	it("is named `<plugin>.<short>` with its label", () => {
		assert.deepEqual(Moderator, { kind: "plugin-role", name: "acme.forums.moderator", label });
	});

	it("refuses a short name that isn't kebab case", () => {
		assert.throws(() => forums.role("site_mod", { label }), /"site_mod" is no short name/);
	});
});
