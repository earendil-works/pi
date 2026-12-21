// The model tools kind's declaration as the things layer reads it (target §3, §18): its state (`disabled`, the switches
// off) and method (`switchTool`, one switch: no whole-list setter); its ticks: Read (for all, Viewer: `disabled`), Use
// (the agents', Viewer: Read, having the tools at all) and Edit (for all: Read and `switchTool`, a person's at Editor,
// the agents' at Admin); made by people at Editor and agents at Admin (Override here), overriding, and seeded in Pi
// with both switches on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, ticksOf } from "@earendil-works/pi-roam/v1";
import { ModelToolsKind } from "../contract.ts";

describe("the model tools kind", () => {
	it("declares the switched-off tools as state and switchTool, beside the name every thing has", () => {
		assert.deepEqual(memberNames(ModelToolsKind.contract), {
			state: ["disabled", "name"],
			methods: ["switchTool"],
			events: [],
		});
	});

	it("declares Read (all), Use (agents) and Edit (all), with what each gives and its lowest rung per party", () => {
		const { info } = ModelToolsKind;
		assert.deepEqual(
			ticksOf(ModelToolsKind.contract)
				.map(({ name, gives }) => [
					name,
					info.for[name],
					[...gives].sort(),
					info.atLeast[name]?.people.rung,
					info.atLeast[name]?.agents.rung,
				])
				.sort(([a], [b]) => String(a).localeCompare(String(b))),
			[
				["edit", "all", ["read", "switchTool"], "editor", "admin"],
				["read", "all", ["disabled"], "viewer", "viewer"],
				["use", "agents", ["read"], "viewer", "viewer"],
			],
		);
	});

	it("is made by people at Editor and agents at Admin (Override here), overrides, and is seeded in Pi all on", () => {
		const { info } = ModelToolsKind;
		assert.deepEqual(
			[info.make, info.override, info.seed],
			[
				{ atLeast: { people: "editor", agents: "admin" }, for: "all" },
				true,
				{ name: "Model tools", input: { disabled: [] } },
			],
		);
	});
});
