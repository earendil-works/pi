// The subagents' list rows and summary (`agent-list.tsx`, `subagents-bar.tsx`) on page stand-ins, with 20 subagents:
// one subagent starting renders its row alone, and the summary once, as a count changed; another step of its run
// renders the summary not; the main conversation's activity renders no subagent's row, nor the summary, nor a
// breadcrumb's crumb (the summary reads A's subagents list alone); the summary rests only once no subagent ran for a
// moment; showing another conversation selects its row in the list and renders the rows whose selection changed alone;
// a subagent's breadcrumb (`subagent-title.tsx`) renders not at another subagent's activity.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import { AgentKind, type ConversationInfo, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type AgentLists, agentOf, agentsStandIn, withSubagents } from "../../../test/agent-stand-in.ts";
import { sessionModels } from "../../../test/coding-stand-ins.tsx";
import { AgentList, type ListOpens } from "../agent-list.tsx";
import { SubagentTitleView } from "../subagent-title.tsx";
import { SubagentsBarView } from "../subagents-bar.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = agentOf(sessionOf(session));

const main = ROOT_CONVERSATION;
const first = ids.conversation("2");

/** The list's opens where the host has no area: a row's press opens in full view (nothing here). */
const IN_PLACE: ListOpens = { kind: "full", full: () => {} };

/** The list showing the main conversation, and a button that shows the first subagent's instead. */
function Switching() {
	const [shown, show] = useState(main);
	return (
		<>
			<button data-test-show="" onClick={() => show(first)} type="button" />
			<AgentList opens={IN_PLACE} session={sessionOf(session)} shown={shown} />
		</>
	);
}

/** The list as the summary opens it over the main conversation. */
function Listed() {
	return <AgentList opens={IN_PLACE} session={sessionOf(session)} shown={main} />;
}

/** What the main conversation's report tells the test came: its run, as A holds it. */
const MAIN_READ = ["conversations"] as const;

/** The main conversation's run as the page knows it, the sign its report came. */
function MainRun() {
	const hold = useSessionAgent(sessionOf(session), MAIN_READ);
	const run =
		hold.kind === "ready"
			? hold.held.data.conversations.rows.find((row) => row.conversation === main)?.run.kind
			: undefined;
	return <span data-main-run={run} />;
}

/** Whether the session's model names came, the rows' (a row renders again as they come, with its model's name). */
function ModelsReady() {
	return <span data-models-ready={useSessionModels(sessionOf(session), "own").kind === "ready" ? "" : undefined} />;
}

/** A running run's report at `at`, its step thinking. */
const busy = (at: number) => ({
	kind: "busy" as const,
	work: { startedAt: ids.epochMs(at), rounds: at, step: { kind: "thinking" as const } },
});

describe("the subagents' rows and summary", () => {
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

	it("one subagent starting renders its row alone and the summary once; the main one starting neither", async () => {
		page.render(
			<>
				<Listed />
				<SubagentsBarView conversation={main} session={sessionOf(session)} />
				<MainRun />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 20));
		await waitFor(() => assert.ok(document.querySelector("[data-subagents-summary]") !== null));
		page.rendered("AgentRow");
		page.rendered("SummaryChip");
		const started = ROWS.map((row) =>
			row.conversation === first ? { ...row, run: busy(1), lastActivityAt: ids.epochMs(100) } : row,
		);
		lists.report(started);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-subagents-state="busy"]').length, 1));
		assert.deepEqual(page.rendered("AgentRow"), [first], "its row alone");
		assert.equal(page.rendered("SummaryChip").length, 1, "the summary, its counts changed");
		// Its next step: its row again, the counts as they were.
		const stepped = started.map((row) =>
			row.conversation === first ? { ...row, run: busy(2), lastActivityAt: ids.epochMs(101) } : row,
		);
		lists.report(stepped);
		await waitFor(() =>
			assert.match(document.querySelector('[data-subagents-state="busy"]')?.textContent ?? "", /2 steps/),
		);
		assert.deepEqual(page.rendered("AgentRow"), [first], "its row alone");
		assert.deepEqual(page.rendered("SummaryChip"), [], "no summary: no count changed");
		lists.report(
			stepped.map((row) =>
				row.conversation === main
					? { ...row, run: { kind: "busy" as const }, lastActivityAt: ids.epochMs(102) }
					: row,
			),
		);
		await waitFor(() => assert.ok(document.querySelector('[data-main-run="busy"]') !== null));
		assert.deepEqual(page.rendered("AgentRow"), [], "no subagent's row");
		assert.deepEqual(page.rendered("SummaryChip"), [], "no summary");
		assert.deepEqual(page.errors, []);
	});

	it("the summary rests only once no subagent ran for a moment: a run steered on at once never flickers it", async () => {
		page.render(<SubagentsBarView conversation={main} session={sessionOf(session)} />);
		const summary = () => document.querySelector<HTMLElement>("[data-subagents-summary]");
		await waitFor(() => assert.equal(summary()?.dataset.subagentsSummaryState, "resting"));
		assert.equal(summary()!.textContent, "Subagents20", "at rest, how many there are");
		const run = (busy: boolean, at: number) =>
			lists.report(
				ROWS.map((row) =>
					row.conversation === first
						? {
								...row,
								run: busy
									? {
											kind: "busy" as const,
											work: { startedAt: ids.epochMs(at), rounds: 1, step: { kind: "thinking" as const } },
										}
									: { kind: "idle" as const },
								lastActivityAt: ids.epochMs(at),
							}
						: row,
				),
			);
		run(true, 100);
		await waitFor(() => assert.equal(summary()?.dataset.subagentsSummaryState, "running"));
		assert.equal(summary()!.textContent, "Subagents1 running");
		const seen: string[] = [];
		const watcher = new MutationObserver(() => seen.push(summary()?.dataset.subagentsSummaryState ?? "gone"));
		watcher.observe(document.body, { attributes: true, subtree: true, childList: true });
		// Its run ends and its next starts at once (a report steered on): the summary never rests.
		run(false, 101);
		await new Promise((settle) => setTimeout(settle, 300));
		run(true, 102);
		await new Promise((settle) => setTimeout(settle, 300));
		assert.ok(!seen.includes("resting"), `never resting: ${seen.join()}`);
		// Its run ends for good: the summary rests once the moment passed.
		run(false, 103);
		await new Promise((settle) => setTimeout(settle, 300));
		assert.equal(summary()?.dataset.subagentsSummaryState, "running", "held a moment");
		await waitFor(() => assert.equal(summary()?.dataset.subagentsSummaryState, "resting"), { timeout: 3000 });
		watcher.disconnect();
		assert.deepEqual(page.errors, []);
	});

	it("the main conversation's activity renders neither the bar nor a breadcrumb's crumb", async () => {
		page.render(
			<>
				<Listed />
				<SubagentsBarView conversation={main} session={sessionOf(session)} />
				<SubagentTitleView conversation={first} session={sessionOf(session)} />
				<MainRun />
			</>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-subagents-summary]") !== null));
		await waitFor(() => assert.equal(document.querySelector("[data-subagent-name]")?.textContent, "agent-1"));
		// A's first answer (its Archive) comes after the name: its render is not the activity's.
		await waitFor(() => assert.ok(document.querySelector("[data-subagent-title] [data-subagents-more]") !== null));
		const PARTS = ["SubagentsBarView", "Bar", "SummaryChip", "AgentRow", "SubagentTitleView", "Crumb"];
		for (const name of PARTS) page.rendered(name);
		lists.report(
			ROWS.map((row) =>
				row.conversation === main
					? { ...row, run: { kind: "busy" as const }, lastActivityAt: ids.epochMs(100) }
					: row,
			),
		);
		await waitFor(() => assert.ok(document.querySelector('[data-main-run="busy"]') !== null));
		assert.deepEqual(Object.fromEntries(PARTS.map((name) => [name, page.rendered(name).length])), {
			SubagentsBarView: 0,
			Bar: 0,
			SummaryChip: 0,
			AgentRow: 0,
			SubagentTitleView: 0,
			Crumb: 0,
		});
		assert.deepEqual(page.errors, []);
	});

	it("showing a subagent selects its row in the list, renders that row alone, and puts Main first", async () => {
		page.render(
			<>
				<Switching />
				<ModelsReady />
			</>,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 20));
		await waitFor(() => assert.ok(document.querySelector("[data-models-ready]") !== null));
		const selected = () =>
			[...document.querySelectorAll<HTMLElement>("[data-subagents-rows] [aria-current]")].map(
				(element) => element.closest<HTMLElement>("[data-subagents-row]")?.dataset.subagentsRow,
			);
		assert.deepEqual(selected(), [], "none while the main conversation shows");
		assert.ok(document.querySelector('[data-subagents-row="main"]') === null, "no Main row over main");
		page.rendered("AgentRow");
		await page.user.click(document.querySelector<HTMLElement>("[data-test-show]")!);
		await waitFor(() => assert.deepEqual(selected(), ["agent-1"], "its row alone"));
		assert.ok(document.querySelector('[data-subagents-row="main"]') !== null, "Main, the way back");
		assert.deepEqual(page.rendered("AgentRow"), [first], "the row whose selection changed alone");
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
		await waitFor(() => assert.equal(document.querySelectorAll("[data-subagents-row]").length, 20));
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
		assert.deepEqual(page.rendered("ArchiveMenu"), [], "nor its menu");
		assert.deepEqual(page.errors, []);
	});
});
