// The subagents' list and breadcrumb (`agent-list.tsx`, `subagent-title.tsx`, `agents.ts`) on page stand-ins: a
// refused agent thing says so in the breadcrumb, never a blank name for good; Archive waits while one is under way; a
// name filter typed stays shown while it filters.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context, type JsonValue, sessionOf } from "@earendil-works/p4/v1";
import { AgentKind, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { type AgentLists, agentOf, agentsStandIn, withSubagents } from "../../../test/agent-stand-in.ts";
import { sessionModels } from "../../../test/coding-stand-ins.tsx";
import { AgentList } from "../agent-list.tsx";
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

/** The list as the bar opens it. */
function Listed() {
	return <AgentList onOpen={() => {}} session={sessionOf(session)} />;
}

const archiveItem = () => document.querySelector<HTMLElement>(`[data-subagents-more="agent-1"]`);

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
		for (let at = 5; at <= 11; at++) lists.archive(ids.conversation(String(at)));
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 2));
		assert.ok(document.querySelector("[data-subagents-filter]") !== null, "the filter still shows");
		assert.deepEqual(page.errors, []);
	});
});
