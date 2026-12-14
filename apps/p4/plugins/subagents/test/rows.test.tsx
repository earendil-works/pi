// The subagents' list rows and bar pills (`agent-list.tsx`, `subagents-bar.tsx`) on page stand-ins, with 20
// subagents: one subagent starting renders its row and its pill alone; the main conversation starting renders the main
// row alone, no subagent's row or pill (the subagents keep their array and objects: `useAgents`); a subagent's
// breadcrumb (`subagent-title.tsx`) renders not at another subagent's activity.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered, sessionOf } from "@earendil-works/p4/v1";
import { ListedProvider, SessionModels } from "@earendil-works/p4/v1/providers";
import { AgentKind, ConversationInfo, ConversationSetting, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { AgentList } from "../agent-list.tsx";
import { useAgents } from "../agents.ts";
import { SubagentTitleView } from "../subagent-title.tsx";
import { SubagentsBarView } from "../subagents-bar.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);

/** A's conversations and choices, by key. */
const Conversations = ordered(ConversationInfo, { key: ["conversation"] });
const Settings = ordered(ConversationSetting, { key: ["conversation"] });

/** The main conversation (`1`) and 20 subagents (`2` to `21`), idle. */
const ROWS: readonly ConversationInfo[] = Array.from({ length: 21 }, (_, at) => ({
	conversation: ids.conversation(String(at + 1)),
	name: `agent-${at}`,
	model: null,
	location: null,
	run: { kind: "idle" },
	lastActivityAt: ids.epochMs(at + 1),
}));

const main = ROWS[0]!.conversation;
const first = ROWS[1]!.conversation;

/** The session's model list: complete, none (the rows name no model). */
const MODELS: StandIn = {
	serve: (host) => {
		const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
		listed.serve(host);
		host.serve(
			SessionModels,
			(_params, _principal, _admitted, self) => ({
				providers: constant([]),
				listed: listed.list(self, "listed").value,
				complete: constant(true),
				definition: async () => null,
				list: async () => [],
			}),
			{ admit: () => constant(allow({})) },
		);
	},
};

const NO_OPEN = () => {};

/** The list as the bar opens it. */
function Listed() {
	const hold = useAgents(sessionOf(session));
	return hold.kind !== "ready" ? null : (
		<AgentList agents={hold.agents} onOpen={NO_OPEN} session={sessionOf(session)} />
	);
}

describe("the subagents' rows and pills", () => {
	let page: PageStandIns;
	const conversations = standInRows("conversations", Conversations, ROWS);
	const settings = standInRows(
		"settings",
		Settings,
		ROWS.slice(1).map((row) => ({ conversation: row.conversation, name: row.name })),
	);

	beforeEach(async () => {
		conversations.set(ROWS);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [
						{
							workspace: session,
							kind: SessionWorkspace.name,
							name: "Session",
							things: [{ thing: agent, kind: AgentKind.name, name: "Agents", ticks: ["read", "archive"] }],
						},
					],
				},
				serve: [
					conversations,
					settings,
					MODELS,
					standIn(AgentKind, ({ self, answer }) => ({
						conversations: conversations.list(self, "conversations").value,
						archivedConversations: conversations.list(self, "archivedConversations").value,
						settings: settings.list(self, "settings").value,
						model: constant(null),
						location: constant(null),
						main: constant(main),
						setModel: (args, ctx) => answer("setModel", args, ctx),
						moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
						setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
						setMain: (args, ctx) => answer("setMain", args, ctx),
						addAgent: (args, ctx) => answer("addAgent", args, ctx),
						setTools: (args, ctx) => answer("setTools", args, ctx),
						archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
					})),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("one subagent starting renders its row and pill alone; the main one starting no subagent's", async () => {
		page.render(
			<>
				<Listed />
				<SubagentsBarView session={sessionOf(session)} />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 21));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-chip]").length, 20));
		page.rendered("AgentRow");
		page.rendered("SubagentChip");
		page.rendered("ArchiveMenu");
		const started = ROWS.map((row) =>
			row.conversation === first
				? { ...row, run: { kind: "busy" as const }, lastActivityAt: ids.epochMs(100) }
				: row,
		);
		conversations.set(started);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-subagents-state="busy"]').length, 1));
		assert.deepEqual(page.rendered("AgentRow"), [first], "its row alone");
		assert.deepEqual(page.rendered("SubagentChip"), [first], "its pill alone");
		assert.equal(page.rendered("ArchiveMenu").length, 1, "its menu alone");
		conversations.set(
			started.map((row) =>
				row.conversation === main
					? { ...row, run: { kind: "busy" as const }, lastActivityAt: ids.epochMs(101) }
					: row,
			),
		);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-subagents-state="busy"]').length, 2));
		assert.deepEqual(page.rendered("AgentRow"), [null], "the main row alone");
		assert.deepEqual(page.rendered("SubagentChip"), [], "no pill");
		assert.deepEqual(page.rendered("ArchiveMenu"), [], "no subagent's menu");
		assert.deepEqual(page.errors, []);
	});

	it("a subagent's breadcrumb renders not at another subagent's activity", async () => {
		page.render(
			<>
				<SubagentTitleView conversation={first} session={sessionOf(session)} />
				<Listed />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelector("[data-subagent-name]")?.textContent, "agent-1"));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 21));
		page.rendered("Crumb");
		page.rendered("ArchiveMenu");
		const fifth = ROWS[5]!.conversation;
		conversations.set(
			ROWS.map((row) =>
				row.conversation === fifth
					? { ...row, run: { kind: "busy" as const }, lastActivityAt: ids.epochMs(100) }
					: row,
			),
		);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-subagents-state="busy"]').length, 1));
		assert.deepEqual(page.rendered("Crumb"), [], "the breadcrumb renders not");
		assert.equal(page.rendered("ArchiveMenu").length, 1, "the busy subagent's row's menu alone");
		assert.deepEqual(page.errors, []);
	});
});
