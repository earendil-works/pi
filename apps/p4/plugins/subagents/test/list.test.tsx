// The subagents' list and breadcrumb (`agent-list.tsx`, `subagent-title.tsx`, `agents.ts`) on page stand-ins: a
// refused agent thing says so in the breadcrumb, never a blank name for good; Archive waits while one is under way; a
// name filter typed stays shown while it filters.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	allow,
	type Context,
	constant,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	ordered,
	sessionOf,
} from "@earendil-works/p4/v1";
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

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = ids.thing("agent", AgentKind);

const Conversations = ordered(ConversationInfo, { key: ["conversation"] });
const Settings = ordered(ConversationSetting, { key: ["conversation"] });

/** The main conversation (`1`) and `count` subagents, idle. */
const rowsOf = (count: number): ConversationInfo[] =>
	Array.from({ length: count + 1 }, (_, at) => ({
		conversation: ids.conversation(String(at + 1)),
		name: `agent-${at}`,
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(at + 1),
	}));

const ROWS = rowsOf(10);
const main = ROWS[0]!.conversation;
const first = ROWS[1]!.conversation;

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

const conversations = standInRows("conversations", Conversations, ROWS);
const settings = standInRows(
	"settings",
	Settings,
	ROWS.slice(1).map((row) => ({ conversation: row.conversation, name: row.name })),
);

/** Each archive call, held until the test settles it. */
const calls: { readonly settle: (answer: JsonValue | undefined) => void }[] = [];

/** The page: A with Read and Archive. */
function opened(): Promise<PageStandIns> {
	return pageStandIns(
		{
			builtIns: ["things"],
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
			answers: (_call, _context: Context) =>
				new Promise<JsonValue | undefined>((settle) => {
					calls.push({ settle });
				}),
		},
		context,
	);
}

/** The list as the bar opens it. */
function Listed() {
	const hold = useAgents(sessionOf(session));
	return hold.kind !== "ready" ? null : (
		<AgentList agents={hold.agents} onOpen={() => {}} session={sessionOf(session)} />
	);
}

const archiveItem = () => document.querySelector<HTMLElement>(`[data-subagents-more="agent-1"]`);

describe("the subagents' list and breadcrumb", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		for (const call of calls.splice(0)) call.settle(null);
		conversations.set(ROWS);
		await page?.close(context);
	});

	// Page audit round 2 (sessions-subagents-2 P4): a refused A left "‹ Session ›" with a blank name and no refusal.
	it("says the agent thing is refused in the breadcrumb", async () => {
		page = await opened();
		page.render(<SubagentTitleView conversation={first} session={sessionOf(session)} />);
		await waitFor(() => assert.equal(document.querySelector("[data-subagent-name]")?.textContent, "agent-1"));
		page.behavior.setTicks(agent, []);
		await waitFor(() => assert.equal(document.querySelector("[role=alert]")?.textContent, "Not available"));
		assert.deepEqual(page.errors, []);
	});

	// P6: Archive stayed live while a call was out.
	it("lets Archive wait while one is under way", async () => {
		page = await opened();
		page.render(<Listed />);
		await waitFor(() => assert.ok(archiveItem() !== null));
		await page.user.click(archiveItem()!);
		await page.user.click(await page.screen.findByText("Archive"));
		await waitFor(() => assert.equal(calls.length, 1));
		await page.user.click(archiveItem()!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-subagents-archive]")?.hasAttribute("data-disabled") === true),
		);
		assert.deepEqual(page.errors, []);
	});

	// Round 1's invisible filter: with a name typed and the list shrinking to the filter's threshold, the filter hid
	// while it still filtered.
	it("keeps a typed filter shown while it filters", async () => {
		page = await opened();
		page.render(<Listed />);
		const filter = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>(
				"[data-subagents-filter] input, input[data-subagents-filter]",
			);
			assert.ok(found !== null);
			return found;
		});
		await page.user.type(filter, "agent-1");
		conversations.set(rowsOf(3));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 2));
		assert.ok(document.querySelector("[data-subagents-filter]") !== null, "the filter still shows");
		assert.deepEqual(page.errors, []);
	});
});
