// The agent tools (target §6, §18): every kind that gives the agents a set of tools implements the agent tools
// interface, so a place's Settings shows them all under its one heading, "Agent tools"; and each is seeded in Pi, so
// every session gets its tools until a place hides or overrides it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, ThingKindsView } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { BoardToolsKind } from "@earendil-works/pi-roam/v1/canvas";
import { ProjectToolsKind } from "@earendil-works/pi-roam/v1/coding";
import { ContextToolsKind } from "@earendil-works/pi-roam/v1/context";
import { PluginToolsKind } from "@earendil-works/pi-roam/v1/control";
import { DocsToolsKind } from "@earendil-works/pi-roam/v1/docs";
import { AgentTools, CodemodeKind, PlacesToolsKind } from "@earendil-works/pi-roam/v1/harness";
import { WidgetToolsKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentToolsKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { McpServerToolsKind } from "@earendil-works/pi-roam/v1/mcp";
import { ModelToolsKind } from "@earendil-works/pi-roam/v1/model-tools";
import { PortsKind } from "@earendil-works/pi-roam/v1/ports";
import { InstructionsToolsKind } from "@earendil-works/pi-roam/v1/prompt";
import { SessionToolsKind } from "@earendil-works/pi-roam/v1/sessions";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import { TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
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
	DocumentToolsKind,
	SessionToolsKind,
	ProjectToolsKind,
	InstructionsToolsKind,
	McpServerToolsKind,
	WidgetToolsKind,
	BoardToolsKind,
	TerminalToolsKind,
	ReviewToolsKind,
	PluginToolsKind,
	PortsKind,
	MessagesKind,
];

describe("the agent tools", () => {
	it("are these: every kind the built-in plugins register that implements the interface", async () => {
		const t = await testServer({ plugins: [] }, context);
		try {
			const { kinds } = await t.host.get(ThingKindsView, {}, context);
			const registered = Object.values(kinds.value).filter((kind) => kind.implements === AgentTools.name);
			assert.deepEqual(registered.map(({ name }) => name).sort(), KINDS.map(({ name }) => name).sort());
		} finally {
			await t.close(context);
		}
	});

	it("are every tools kind, each implementing the agent tools interface and overriding", () => {
		assert.deepEqual(
			KINDS.filter(({ info }) => info.interface?.name !== AgentTools.name || !info.override).map(({ name }) => name),
			[],
		);
	});

	it("are seeded in Pi", () => {
		assert.deepEqual(
			KINDS.filter(({ info }) => info.seed === undefined).map(({ name }) => name),
			[],
		);
	});
});
