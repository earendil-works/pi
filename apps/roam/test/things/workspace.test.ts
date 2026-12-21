// The `Workspace` contract (`workspace.ts`, target §8, §11): its ticks and what each gives (Request the raise call;
// Move the removals, moves and archives; Rename the names and what it opens with; Hide the switches; Share the people
// calls), its internal ticks (`present`, `make`) granted by the admission; and a workspace kind's declaration: a leaf
// or not, its own agents (`agent`), its make, its default for things from above.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { obj, plugin, ticksOf, Workspace } from "@earendil-works/pi-roam/v1";
import { isInternalTick } from "../../src/things/workspace.ts";
import { TestSession } from "./kinds.ts";

const testNames = plugin("test");

describe("the Workspace contract", () => {
	it("gives each tick its methods", () => {
		const gives = Object.fromEntries(ticksOf(Workspace).map(({ name, gives }) => [name, [...gives].sort()]));
		assert.deepEqual(gives, {
			present: ["activity", "makes"],
			request: ["raise"],
			make: ["makeThing", "makeWorkspace"],
			move: ["archiveWorkspace", "moveThing", "moveWorkspace", "removeThing", "removeWorkspace"],
			rename: ["renameThing", "setName", "setOpensWith", "setView"],
			hide: ["hideThing", "setShowsThings"],
			share: [
				"invite",
				"inviteLink",
				"makeGroup",
				"removeGroup",
				"revokeInvite",
				"roles",
				"setPrivate",
				"setRole",
				"setRoleExtra",
				"takeBack",
				"unsetRole",
			],
		});
	});

	it("keeps `present` and `make` internal: the admission's, never a rung's", () => {
		assert.deepEqual(
			ticksOf(Workspace)
				.map(({ name }) => name)
				.filter(isInternalTick),
			["make", "present"],
		);
		assert.equal(isInternalTick("share"), false);
	});
});

describe("a workspace kind's declaration", () => {
	it("carries a leaf, its own agents, its make and its default for things from above", () => {
		const Team = testNames.workspace("team", {
			leaf: false,
			make: { atLeast: "editor", for: "people" },
			showsThings: false,
			input: obj({}),
		});
		assert.equal(Team.name, "test.team");
		assert.deepEqual(
			[Team.info.leaf, Team.info.agent === true, Team.info.showsThings, Team.info.make],
			[false, false, false, { atLeast: { people: "editor", agents: "editor" }, for: "people" }],
		);
		assert.deepEqual([TestSession.info.leaf, TestSession.info.agent], [true, true]);
	});
});
