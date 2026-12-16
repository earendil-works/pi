// The subagents' list and breadcrumb (`agent-list.tsx`, `subagent-title.tsx`, `agents.ts`) on page stand-ins: a
// refused agent thing says so in the breadcrumb, never a blank name for good; a row's Archive and Archive all wait
// while one is under way; Archive all archives every done one; the groups (failed first, its reason); in a subagent's
// view Main first and the shown one's row selected; a name filter typed stays shown while it filters.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context, type JsonValue, sessionOf } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { type AgentLists, agentOf, agentsStandIn, withSubagents } from "../../../test/agent-stand-in.ts";
import { sessionModels } from "../../../test/coding-stand-ins.tsx";
import { AgentList, type ListOpens } from "../agent-list.tsx";
import { SubagentTitleView } from "../subagent-title.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = agentOf(sessionOf(session));

const first = ids.conversation("2");

/** Session's agent thing, with 10 subagents (`2` to `11`), fresh for each page. */
let lists: AgentLists;

/** Each archive call, held until the test settles it. */
const calls: { readonly settle: (answer: JsonValue | undefined) => void }[] = [];

/** The page: A with Read and Archive. */
function opened(): Promise<PageStandIns> {
	const agents = agentsStandIn([sessionOf(session)]);
	lists = agents.lists(sessionOf(session));
	withSubagents(lists, 10);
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
			serve: [...agents.standIns, sessionModels()],
			answers: (_call, _context: Context) =>
				new Promise<JsonValue | undefined>((settle) => {
					calls.push({ settle });
				}),
		},
		context,
	);
}

/** The list as the summary opens it, `shown` the conversation shown (the main one by default). */
function Listed({ shown = ROOT_CONVERSATION }: { readonly shown?: ConversationKey }) {
	return <AgentList opens={IN_PLACE} session={sessionOf(session)} shown={shown} />;
}

/** The list's opens where the host has no area: a row's press opens in full view (nothing here). */
const IN_PLACE: ListOpens = { kind: "full", full: () => {} };

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

const archiveButton = () => document.querySelector<HTMLButtonElement>(`[data-subagents-archive="agent-1"]`);

describe("the subagents' list and breadcrumb", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		for (const call of calls.splice(0)) call.settle(null);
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
		await waitFor(() => assert.ok(archiveButton() !== null));
		await page.user.click(archiveButton()!);
		await waitFor(() => assert.equal(calls.length, 1));
		// Waiting, they keep the focus (`aria-disabled`, not `disabled`): a pressed one never drops it.
		await waitFor(() => assert.equal(archiveButton()!.getAttribute("aria-disabled"), "true", "its own waits"));
		assert.equal(
			document.querySelector("[data-subagents-archive-done]")?.getAttribute("aria-disabled"),
			"true",
			"Archive all too",
		);
		await page.user.click(archiveButton()!);
		assert.equal(calls.length, 1, "no second call");
		assert.deepEqual(page.errors, []);
	});

	it("archives every done one with Archive all; a failed one first, under its heading, with its reason", async () => {
		page = await opened();
		const rows = withSubagents(lists, 4);
		for (let at = 6; at <= 11; at++) lists.archive(ids.conversation(String(at)));
		lists.report(
			rows.map((row) =>
				row.name === "agent-1"
					? { ...row, run: { kind: "failed" as const, reason: "Rate limited" } }
					: row.name === "agent-2"
						? { ...row, run: { kind: "busy" as const } }
						: row,
			),
		);
		page.render(<Listed />);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>("[data-subagents-group]")].map(
					(group) =>
						`${group.dataset.subagentsGroup}:${[...group.querySelectorAll<HTMLElement>("[data-subagents-row]")].map((row) => row.dataset.subagentsRow).join()}`,
				),
				["failed:agent-1", "running:agent-2", "done:agent-4,agent-3"],
			),
		);
		assert.ok(text('[data-subagents-row="agent-1"]').includes("Rate limited"), "its reason");
		assert.ok(document.querySelector('[data-subagents-row="main"]') === null, "no Main in the main view");
		await page.user.click(document.querySelector<HTMLElement>("[data-subagents-archive-done]")!);
		await waitFor(() => assert.equal(calls.length, 1));
		calls.shift()!.settle(null);
		await waitFor(() => assert.equal(calls.length, 1));
		calls.shift()!.settle(null);
		assert.deepEqual(
			page.log.calls.filter(({ method }) => method === "archiveAgent").map(({ args }) => args),
			[
				{ conversation: rows[4]!.conversation, archived: true },
				{ conversation: rows[3]!.conversation, archived: true },
			],
		);
		assert.deepEqual(page.errors, []);
	});

	it("in a subagent's view puts Main first, the way back, and selects the shown one's row", async () => {
		page = await opened();
		page.render(<Listed shown={first} />);
		await waitFor(() => assert.ok(document.querySelector('[data-subagents-row="main"]') !== null));
		assert.equal(
			document.querySelector<HTMLElement>("[data-subagents-rows] [data-subagents-row]")?.dataset.subagentsRow,
			"main",
			"Main first",
		);
		assert.equal(
			document.querySelector('[data-subagents-row="agent-1"] button')?.getAttribute("aria-current"),
			"true",
			"the shown one selected",
		);
		assert.equal(document.querySelectorAll("[data-subagents-rows] [aria-current]").length, 1, "it alone");
		assert.deepEqual(page.errors, []);
	});

	it("offers Open in full view beside a row where a row's press opens a tab; Main opens in full view", async () => {
		page = await opened();
		const pressed: string[] = [];
		page.render(
			<AgentList
				opens={{
					kind: "tab",
					tab: (conversation) => pressed.push(`tab:${conversation}`),
					full: (conversation) => pressed.push(`full:${conversation}`),
				}}
				session={sessionOf(session)}
				shown={first}
			/>,
		);
		await page.user.click(await page.screen.findByRole("button", { name: "Open agent-2 in full view" }));
		await page.user.click(document.querySelector<HTMLElement>('[data-subagents-row="agent-2"] button')!);
		await page.user.click(document.querySelector<HTMLElement>('[data-subagents-row="main"] button')!);
		assert.deepEqual(pressed, [
			`full:${ids.conversation("3")}`,
			`tab:${ids.conversation("3")}`,
			`full:${ROOT_CONVERSATION}`,
		]);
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
		for (let at = 5; at <= 11; at++) lists.archive(ids.conversation(String(at)));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 1));
		assert.ok(document.querySelector("[data-subagents-filter]") !== null, "the filter still shows");
		assert.deepEqual(page.errors, []);
	});
});
