// The subagent tools kind's declaration as the things layer reads it (target §3, §18): version 1, its state (`enabled`,
// the switch, and `disabled`, the switches off besides it) and methods (`set`, `switchTool`); its ticks: Read (for
// all, Viewer: `enabled`, `disabled`), Use (the agents', Viewer: Read, the `subagent` tool while on) and Edit (for all:
// Read, `set` and `switchTool`, a person's at Editor, the agents' at Admin); made by people at Editor and agents at
// Admin (Override here), overriding, seeded in Pi, the switches left out on. What these settings do (who is let in,
// hiding, stacking, seeding) is the things layer's, tested there.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, ticksOf } from "@earendil-works/pi-roam/v1";
import { SubagentToolsKind } from "../contract.ts";

describe("the subagent tools kind", () => {
	it("is version 1: the switches as state, set and switchTool, beside the name every thing has", () => {
		assert.equal(SubagentToolsKind.contract.version, 1);
		assert.deepEqual(memberNames(SubagentToolsKind.contract), {
			state: ["enabled", "disabled", "name"],
			methods: ["set", "switchTool"],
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
				["edit", "all", ["read", "set", "switchTool"], "editor", "admin"],
				["read", "all", ["disabled", "enabled"], "viewer", "viewer"],
				["use", "agents", ["read"], "viewer", "viewer"],
			],
		);
	});

	it("is made by people at Editor and agents at Admin (Override here), overrides, and is seeded in Pi", () => {
		const { info } = SubagentToolsKind;
		assert.deepEqual(
			[info.make, info.override, info.seed],
			[{ atLeast: { people: "editor", agents: "admin" }, for: "all" }, true, { name: "Subagent tools", input: {} }],
		);
	});
});
