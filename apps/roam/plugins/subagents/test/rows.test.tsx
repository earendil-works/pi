// The subagents' list rows and summary (`agent-list.tsx`, `subagents-bar.tsx`) on page stand-ins, with 20 subagents:
// one subagent starting renders its row alone, and the summary once, as a count changed; another step of its run
// renders the summary not; the main conversation's activity renders no subagent's row, nor the summary (the summary
// reads A's subagents list alone); the summary rests only once no subagent ran for a moment.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { AgentKind, type ConversationInfo, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { OpenConversationProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { type AgentLists, agentOf, agentsStandIn, withSubagents } from "../../../test/agent-stand-in.ts";
import { sessionModels } from "../../../test/coding-stand-ins.tsx";
import { AgentList } from "../agent-list.tsx";
import { SubagentsBarView } from "../subagents-bar.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("session");
const agent = agentOf(sessionOf(session));

const main = ROOT_CONVERSATION;
const first = ids.conversation("2");

/** The list as the summary opens it, its row's press opening nothing here. */
function Listed() {
	return <AgentList onOpen={NOWHERE} session={sessionOf(session)} />;
}

/** The summary in a host that opens subagents (nowhere here). */
function Bar() {
	return (
		<OpenConversationProvider value={NOWHERE}>
			<SubagentsBarView session={sessionOf(session)} />
		</OpenConversationProvider>
	);
}

/** An opener that opens nothing. */
const NOWHERE = () => {};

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
				<Bar />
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
		// Its row renders again (the step is no word of it any more): once that render came, nothing else rendered.
		const rows: (string | null)[] = [];
		await waitFor(() => {
			rows.push(...page.rendered("AgentRow"));
			assert.ok(rows.length > 0, "its row rendered");
		});
		assert.deepEqual([...new Set(rows)], [first], "its row alone");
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
		page.render(<Bar />);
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

	it("the main conversation's activity renders not the bar", async () => {
		page.render(
			<>
				<Listed />
				<Bar />
				<MainRun />
			</>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-subagents-summary]") !== null));
		const PARTS = ["SubagentsBarView", "SummaryChip", "AgentRow"];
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
			SummaryChip: 0,
			AgentRow: 0,
		});
		assert.deepEqual(page.errors, []);
	});
});
