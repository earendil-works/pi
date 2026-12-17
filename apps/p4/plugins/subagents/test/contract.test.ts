// The subagent tools kind's declaration as the things layer reads it (target §3, §18): version 2, its state (`enabled`,
// the switch) and method (`set`); its ticks: Read (for all, Viewer: `enabled`), Use (the agents', Viewer: Read, the
// `subagent` tool while on) and Edit (for all: Read and `set`, a person's at Editor, the agents' at Admin); made by
// people at Editor and agents at Admin (Override here), overriding, seeded in Pi, the switch left out on. What these
// settings do (who is let in, hiding, stacking, seeding) is the things layer's, tested there.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, ticksOf } from "@earendil-works/p4/v1";
import { SubagentToolsKind } from "../contract.ts";

describe("the subagent tools kind", () => {
	it("is version 2: the switch as state and set, beside the name every thing has", () => {
		assert.equal(SubagentToolsKind.contract.version, 2);
		assert.deepEqual(memberNames(SubagentToolsKind.contract), {
			state: ["name", "enabled"],
			methods: ["set"],
			events: [],
		});
	});

	it("declares Read (all), Use (agents) and Edit (all), with what each gives and its lowest rung per party", () => {
		const { info } = SubagentToolsKind;
		assert.deepEqual(
			ticksOf(SubagentToolsKind.contract)
				.map(({ name, gives }) => [
					name,
					info.for[name],
					[...gives].sort(),
					info.atLeast[name]?.people.rung,
					info.atLeast[name]?.agents.rung,
				])
				.sort(([a], [b]) => String(a).localeCompare(String(b))),
			[
				["edit", "all", ["read", "set"], "editor", "admin"],
				["read", "all", ["enabled"], "viewer", "viewer"],
				["use", "agents", ["read"], "viewer", "viewer"],
			],
		);
	});

	it("is made by people at Editor and agents at Admin (Override here), overrides, and is seeded in Pi", () => {
		const { info } = SubagentToolsKind;
		assert.deepEqual(
			[info.make, info.override, info.seed],
			[{ atLeast: { people: "editor", agents: "admin" }, for: "all" }, true, { name: "Subagents", input: {} }],
		);
	});
});
