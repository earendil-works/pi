// The coding tools kind's declaration as the things layer reads it (target §3, §18): its state (`disabled`, the tool
// names switched off) and methods (`setDisabled`, `switchTool`); its ticks: Read (for all, Viewer: `disabled`), Use
// (the agents', Viewer: Read, having the tools at all) and Edit (for all: Read, `setDisabled` and `switchTool`, a
// person's at Editor, the agents' at Admin); made by people at Editor and agents at Admin (Override here), overriding,
// seeded in Pi with every tool on; and its switches named as Durable's coding tools. What these settings do (who is let in, hiding, stacking, seeding)
// is the things layer's, tested there.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, ticksOf } from "@earendil-works/p4/v1";
import { createCodingTools } from "@earendil-works/p4/v1/worker";
import { CODING_TOOLS, CodingToolsKind } from "../contract.ts";

describe("the coding tools kind", () => {
	it("declares the switched-off tools as state, setDisabled and switchTool, beside the name every thing has", () => {
		assert.deepEqual(memberNames(CodingToolsKind.contract), {
			state: ["disabled", "name"],
			methods: ["setDisabled", "switchTool"],
			events: [],
		});
	});

	it("declares Read (all), Use (agents) and Edit (all), with what each gives and its lowest rung per party", () => {
		const { info } = CodingToolsKind;
		assert.deepEqual(
			ticksOf(CodingToolsKind.contract)
				.map(({ name, gives }) => [
					name,
					info.for[name],
					[...gives].sort(),
					info.atLeast[name]?.people.rung,
					info.atLeast[name]?.agents.rung,
				])
				.sort(([a], [b]) => String(a).localeCompare(String(b))),
			[
				["edit", "all", ["read", "setDisabled", "switchTool"], "editor", "admin"],
				["read", "all", ["disabled"], "viewer", "viewer"],
				["use", "agents", ["read"], "viewer", "viewer"],
			],
		);
	});

	it("is made by people at Editor and agents at Admin (Override here), overrides, and is seeded in Pi all on", () => {
		const { info } = CodingToolsKind;
		assert.deepEqual(
			[info.make, info.override, info.seed],
			[
				{ atLeast: { people: "editor", agents: "admin" }, for: "all" },
				true,
				{ name: "Coding tools", input: { disabled: [] } },
			],
		);
	});

	it("names its switches as Durable's coding tools, in Durable's order", () => {
		assert.deepEqual(
			[...CODING_TOOLS],
			(createCodingTools().tools ?? []).map(({ name }) => name),
		);
	});
});
