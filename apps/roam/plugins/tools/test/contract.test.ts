// The coding tools kind's declaration as the things layer reads it (target §3, §18): its state (`disabled`, the tool
// names switched off; `maxLines` and `maxBytes`, the most output read and bash return) and methods (`switchTool`, one
// switch: no whole-list setter; `configure`, the values given); its ticks: Read (for all, Viewer: the state), Use (the
// agents', Viewer: Read, having the tools at all) and Edit (for all: Read, `switchTool` and `configure`, a person's at
// Editor, the agents' at Admin); made by people at Editor and agents at Admin (Override here), overriding, seeded in Pi
// with every tool on; one of the agent tools (`AgentToolsV1`), which leaves version 1's contract as it was; and its
// tools named as Durable's coding tools, its switches those and `manage` last (manage is not a tool). What these settings do (who is let in, hiding, stacking, seeding) is the
// things layer's, tested there.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, arr, bool, editor, memberNames, method, obj, ticksOf, viewer } from "@earendil-works/pi-roam/v1";
import { AgentToolsV1 } from "@earendil-works/pi-roam/v1/harness";
import { createCodingTools } from "@earendil-works/pi-roam/v1/worker";
import { CODING_SWITCHES, CODING_TOOLS, CodingTool, CodingToolsKind, CodingToolsKindV1 } from "../contract.ts";
import { messages } from "../messages.ts";
import { toolsPlugin } from "../plugin.ts";

describe("the coding tools kind", () => {
	it("declares the switched-off tools and the output limits as state, switchTool and configure, beside the name", () => {
		const names = memberNames(CodingToolsKind.contract);
		assert.deepEqual(
			{ state: [...names.state].sort(), methods: [...names.methods].sort(), events: names.events },
			{ state: ["disabled", "maxBytes", "maxLines", "name"], methods: ["configure", "switchTool"], events: [] },
		);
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
				["edit", "all", ["configure", "read", "switchTool"], "editor", "admin"],
				["read", "all", ["disabled", "maxBytes", "maxLines"], "viewer", "viewer"],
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

	it("is one of the agent tools, and implementing them leaves version 1's contract as it was", () => {
		assert.equal(CodingToolsKind.info.interface?.name, AgentToolsV1.name);
		// Version 1 as it was declared before it implemented the agent tools: stored kind forms keep its fingerprint.
		const before = toolsPlugin.thing("coding", {
			version: 1,
			make: { atLeast: { people: editor, agents: admin } },
			override: true,
			state: { disabled: arr(CodingTool) },
			methods: { switchTool: method(obj({ tool: CodingTool, on: bool() }), arr(CodingTool)) },
			ticks: {
				read: { label: messages.message("tickRead"), gives: ["disabled"], atLeast: viewer },
				use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
				edit: {
					label: messages.message("tickEdit"),
					gives: ["read", "switchTool"],
					atLeast: { people: editor, agents: admin },
				},
			},
			input: obj({ disabled: arr(CodingTool) }),
			seed: { name: "Coding tools", input: { disabled: [] } },
		});
		assert.equal(CodingToolsKindV1.contract.fingerprint, before.contract.fingerprint);
	});

	it("names its tools as Durable's coding tools, in Durable's order, and its switches those and manage last", () => {
		assert.deepEqual(
			[...CODING_TOOLS],
			(createCodingTools().tools ?? []).map(({ name }) => name),
		);
		assert.deepEqual([...CODING_SWITCHES], [...CODING_TOOLS, "manage"]);
	});
});
