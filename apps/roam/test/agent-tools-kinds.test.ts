// The agent tools (target §6, §18): every kind that gives the agents a set of tools implements the agent tools
// interface, so a place's Settings shows them all under its one heading, "Agent tools"; and each but the model tools
// (Pi ships no image or classifier models: a place makes its own) is seeded in Pi, so every session gets its tools
// until a place hides or overrides it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ContextToolsKind } from "@earendil-works/pi-roam/v1/context";
import { PluginToolsKind } from "@earendil-works/pi-roam/v1/control";
import { DocsToolsKind } from "@earendil-works/pi-roam/v1/docs";
import { AgentToolsV1, CodemodeKind, PlacesToolsKind } from "@earendil-works/pi-roam/v1/harness";
import { ModelToolsKind } from "@earendil-works/pi-roam/v1/model-tools";
import { PortsKind } from "@earendil-works/pi-roam/v1/ports";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import { TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { ReviewToolsKind } from "@earendil-works/pi-roam/v1/vcs";

/** Every kind giving the agents a set of tools. */
const KINDS = [
	CodingToolsKind,
	ModelToolsKind,
	SubagentToolsKind,
	CodemodeKind,
	ContextToolsKind,
	PlacesToolsKind,
	DocsToolsKind,
	TerminalToolsKind,
	ReviewToolsKind,
	PluginToolsKind,
	PortsKind,
];

describe("the agent tools", () => {
	it("are every tools kind, each implementing the agent tools interface and overriding", () => {
		assert.deepEqual(
			KINDS.filter(({ info }) => info.interface?.name !== AgentToolsV1.name || !info.override).map(
				({ name }) => name,
			),
			[],
		);
	});

	it("are seeded in Pi, but the model tools", () => {
		assert.deepEqual(
			KINDS.filter(({ info }) => info.seed === undefined).map(({ name }) => name),
			[ModelToolsKind.name],
		);
	});
});
