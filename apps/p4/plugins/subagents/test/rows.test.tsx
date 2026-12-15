// The subagents' list rows and bar pills (`agent-list.tsx`, `subagents-bar.tsx`) on page stand-ins, with 20
// subagents: one subagent starting renders its row and its pill alone; the main conversation starting renders the main
// row alone, no subagent's row or pill (the bar reads A's subagents list alone), nor the bar itself; showing another
// conversation selects its pill and renders the two pills whose selection changed alone; a subagent's breadcrumb (`subagent-title.tsx`, its own `ConversationChoice`) renders not at another subagent's activity, nor
// its reader at the main conversation's (it holds A with no member read).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import { AgentKind, type ConversationInfo, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type AgentLists, agentOf, agentsStandIn, withSubagents } from "../../../test/agent-stand-in.ts";
import { sessionModels } from "../../../test/coding-stand-ins.tsx";
import { AgentList } from "../agent-list.tsx";
import { SubagentTitleView } from "../subagent-title.tsx";
import { SubagentsBarView } from "../subagents-bar.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = agentOf(sessionOf(session));

const main = ROOT_CONVERSATION;
const first = ids.conversation("2");

const NO_OPEN = () => {};

/** The bar showing the main conversation, and a button that shows the first subagent's instead. */
function Switching() {
	const [shown, show] = useState(main);
	return (
		<>
			<button data-test-show="" onClick={() => show(first)} type="button" />
			<SubagentsBarView conversation={shown} session={sessionOf(session)} />
		</>
	);
}

/** The list as the bar opens it. */
function Listed() {
	return <AgentList onOpen={NO_OPEN} session={sessionOf(session)} />;
}

describe("the subagents' rows and pills", () => {
	let page: PageStandIns;
	let lists: AgentLists;
	/** The main conversation (`1`) and 20 subagents (`2` to `21`), idle. */
	let ROWS: readonly ConversationInfo[];

	beforeEach(async () => {
		const agents = agentsStandIn([sessionOf(session)]);
		lists = agents.lists(sessionOf(session));
		ROWS = withSubagents(lists, 20);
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
				serve: [...agents.standIns, sessionModels()],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it("one subagent starting renders its row and pill alone; the main one starting no subagent's", async () => {
		page.render(
			<>
				<Listed />
				<SubagentsBarView conversation={main} session={sessionOf(session)} />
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
		lists.report(started);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-subagents-state="busy"]').length, 1));
		assert.deepEqual(page.rendered("AgentRow"), [first], "its row alone");
		assert.deepEqual(page.rendered("SubagentChip"), [first], "its pill alone");
		assert.equal(page.rendered("ArchiveMenu").length, 1, "its menu alone");
		lists.report(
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

	it("the main conversation's activity renders neither the bar nor a breadcrumb's crumb", async () => {
		page.render(
			<>
				<Listed />
				<SubagentsBarView conversation={main} session={sessionOf(session)} />
				<SubagentTitleView conversation={first} session={sessionOf(session)} />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-chip]").length, 20));
		await waitFor(() => assert.equal(document.querySelector("[data-subagent-name]")?.textContent, "agent-1"));
		// A's first answer (its Archive) comes after the name: its render is not the activity's.
		await waitFor(() => assert.ok(document.querySelector("[data-subagent-title] [data-subagents-more]") !== null));
		const PARTS = ["SubagentsBarView", "Bar", "SubagentChip", "SubagentTitleView", "Crumb"];
		for (const name of PARTS) page.rendered(name);
		lists.report(
			ROWS.map((row) =>
				row.conversation === main
					? { ...row, run: { kind: "busy" as const }, lastActivityAt: ids.epochMs(100) }
					: row,
			),
		);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-subagents-state="busy"]').length, 1));
		assert.deepEqual(Object.fromEntries(PARTS.map((name) => [name, page.rendered(name).length])), {
			SubagentsBarView: 0,
			Bar: 0,
			SubagentChip: 0,
			SubagentTitleView: 0,
			Crumb: 0,
		});
		assert.deepEqual(page.errors, []);
	});

	it("showing a subagent selects its pill and renders that pill alone", async () => {
		page.render(<Switching />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-chip]").length, 20));
		const selected = () =>
			[...document.querySelectorAll<HTMLElement>("[data-subagents-bar] [data-selected]")].map(
				(element) => element.dataset.subagentsChip ?? "main",
			);
		await waitFor(() => assert.deepEqual(selected(), ["main"], "Main while the main conversation shows"));
		assert.equal(document.querySelector("[data-subagents-main]")?.getAttribute("aria-current"), "true");
		page.rendered("SubagentChip");
		await page.user.click(document.querySelector<HTMLElement>("[data-test-show]")!);
		await waitFor(() => assert.deepEqual(selected(), ["agent-1"], "its pill alone"));
		assert.equal(document.querySelector("[data-subagents-main]")?.getAttribute("aria-current"), null);
		assert.deepEqual(page.rendered("SubagentChip"), [first], "the pill whose selection changed alone");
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
		lists.report(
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
