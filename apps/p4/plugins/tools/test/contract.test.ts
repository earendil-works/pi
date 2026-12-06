// The coding tools kind's declaration as the things layer reads it (target §3, §18): no member of its own (no state,
// methods or events: only the `name` every thing has); four ticks for the agents only, each giving no member (flag
// ticks, decision 97); all four the agents' by default, nothing for everyone or guests; made by people at Editor and
// agents at Admin (Override here), overriding, and no thing the plugin makes by itself. What these settings do (who is let
// in, hiding, stacking) is the things layer's, tested there.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, ticksOf } from "@earendil-works/p4/v1";
import { CodingToolsKind } from "../contract.ts";

/** The four ticks, sorted. */
const ALL = ["bash", "edit", "read", "write"];

describe("the coding tools kind", () => {
	it("declares no member of its own, only the name every thing has", () => {
		assert.deepEqual(memberNames(CodingToolsKind.contract), { state: ["name"], methods: [], events: [] });
	});

	it("declares four agents-only ticks giving no member, all four the agents' by default", () => {
		const { info } = CodingToolsKind;
		assert.deepEqual(
			ticksOf(CodingToolsKind.contract).map(({ name, gives }) => [name, gives.length]),
			ALL.map((tick) => [tick, 0]),
		);
		assert.deepEqual(
			ALL.map((tick) => info.for[tick]),
			ALL.map(() => "agents"),
		);
		assert.deepEqual(info.defaultTicks, { agents: ["read", "write", "edit", "bash"] });
	});

	it("is made by people at Editor and agents at Admin (Override here), overrides, and no thing is made by itself", () => {
		const { info } = CodingToolsKind;
		assert.deepEqual(
			[info.makers, info.make, info.override, info.seed],
			["plugin", { atLeast: { people: "editor", agents: "admin" }, for: "all" }, true, undefined],
		);
	});
});
