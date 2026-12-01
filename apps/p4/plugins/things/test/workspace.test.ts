// A workspace family member's declaration (`workspace.ts`, target §8; decision 164): its default ticks are the family
// version's stored workspace ticks or Make ticks (`makeTick`, `MAKE_ANY`), for everyone and the agents; the agents'
// never name a management tick (Manage people, Manage ticks), and no default names the internal tick `make`; both
// refused by the types and, for callers the types don't reach, at the declaration.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { obj } from "@earendil-works/p4/v1";
import { MAKE_ANY, makeTick } from "../makes.ts";
import { WorkspaceKind } from "../workspace.ts";
import { Board, TestSession } from "./kinds.ts";

const data = { version: 1, leaf: false, makers: "people", input: obj({}) } as const;

describe("a workspace family member's default ticks", () => {
	it("take workspace ticks and Make ticks, for everyone and the agents", () => {
		const Team = WorkspaceKind.familyMember("test.team", {
			...data,
			defaultTicks: {
				everyone: ["link", "managePeople", MAKE_ANY],
				agents: ["link", "hide", "rename", makeTick(Board), makeTick(WorkspaceKind, TestSession)],
			},
		});
		assert.equal(Team.name, "test.team");
	});

	it("refuse a management tick for the agents and the internal tick `make` anywhere (types and declaration)", () => {
		assert.throws(
			// @ts-expect-error Manage people goes to named parties only
			() => WorkspaceKind.familyMember("test.a", { ...data, defaultTicks: { agents: ["managePeople"] } }),
			/test\.a\.defaultTicks\.agents: "managePeople" goes to named parties only/,
		);
		assert.throws(
			// @ts-expect-error Manage ticks goes to named parties only
			() => WorkspaceKind.familyMember("test.b", { ...data, defaultTicks: { agents: ["link", "manageTicks"] } }),
			/"manageTicks" goes to named parties only/,
		);
		assert.throws(
			// @ts-expect-error the internal tick is granted by the admission, never written
			() => WorkspaceKind.familyMember("test.c", { ...data, defaultTicks: { everyone: ["make"] } }),
			/"make" is no tick for everyone/,
		);
		assert.throws(
			// @ts-expect-error the internal tick is granted by the admission, never written
			() => WorkspaceKind.familyMember("test.d", { ...data, defaultTicks: { agents: ["make"] } }),
			/"make" is no tick for agents/,
		);
	});
});
