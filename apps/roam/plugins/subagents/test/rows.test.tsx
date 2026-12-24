// The subagents' list rows and summary (`agent-list.tsx`, `subagents-bar.tsx`) in a page, with 20 subagents: one
// subagent starting renders its row alone, and the summary once, as a count changed; another step of its run renders
// the summary not; the main conversation's activity renders no subagent's row, nor the summary (the summary reads
// A's subagents list alone); the summary rests only once no subagent ran for a moment.

// roam-test: plugins test/plugins/transcript-answer

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { OpenConversationProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { AgentList } from "../agent-list.tsx";
import { SubagentsBarView } from "../subagents-bar.tsx";
import { agentsPage, numbered } from "./agents-page.ts";

/** An opener that opens nothing. */
const NOWHERE = () => {};

/** A report of the main conversation arriving is the positive sign the summary and rows have nothing to draw. */
const MAIN_READ = ["conversations"] as const;

function MainRun({ session }: { readonly session: SessionId }) {
	const hold = useSessionAgent(session, MAIN_READ);
	const run =
		hold.kind === "ready"
			? hold.held.data.conversations.rows.find((row) => row.conversation === ROOT_CONVERSATION)?.run.kind
			: undefined;
	return <span data-main-run={run} />;
}

/** Twenty subagents, all answered. Wait for the worker's reports before counting renders. */
async function opened() {
	const { page, session, agents, writer } = await agentsPage(numbered(20));
	page.render(
		<>
			<AgentList onOpen={NOWHERE} session={session} />
			<OpenConversationProvider value={NOWHERE}>
				<SubagentsBarView session={session} />
			</OpenConversationProvider>
			<MainRun session={session} />
		</>,
	);
	await waitFor(() =>
		assert.equal(document.querySelectorAll('[data-subagents-group="done"] [data-subagents-row]').length, 20),
	);
	await waitFor(() => assert.equal(summary()?.dataset.subagentsSummaryState, "resting"));
	await waitFor(() => assert.ok(document.querySelector('[data-main-run="idle"]') !== null));
	await page.loaded();
	return { page, writer, first: agents[0]! };
}

const summary = () => document.querySelector<HTMLElement>("[data-subagents-summary]");

describe("the subagents' rows and summary", () => {
	it("one subagent starting renders its row alone and the summary once; the main one starting neither", async () => {
		const { page, writer, first } = await opened();
		page.rendered("AgentRow");
		page.rendered("SummaryChip");
		await writer.run({ conversation: first, running: true }, context);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-subagents-state="busy"]').length, 1));
		assert.deepEqual(page.rendered("AgentRow"), [first], "its row alone");
		assert.equal(page.rendered("SummaryChip").length, 1, "the summary, its counts changed");
		// Its next step: its row again, the counts as they were.
		await writer.run({ conversation: first, running: true, turns: 2 }, context);
		// Its row renders again (the step is no word of it any more): once that render came, nothing else rendered.
		const rows: (string | null)[] = [];
		await waitFor(() => {
			rows.push(...page.rendered("AgentRow"));
			assert.ok(rows.length > 0, "its row rendered");
		});
		assert.deepEqual([...new Set(rows)], [first], "its row alone");
		assert.deepEqual(page.rendered("SummaryChip"), [], "no summary: no count changed");
		await writer.run({ conversation: ROOT_CONVERSATION, running: true }, context);
		await waitFor(() => assert.ok(document.querySelector('[data-main-run="busy"]') !== null));
		assert.deepEqual(page.rendered("AgentRow"), [], "no subagent's row");
		assert.deepEqual(page.rendered("SummaryChip"), [], "no summary");
	});

	it("the summary rests only once no subagent ran for a moment: a run steered on at once never flickers it", async (t) => {
		const { writer, first } = await opened();
		assert.equal(summary()!.textContent, "Subagents20", "at rest, how many there are");
		const run = (running: boolean) => writer.run({ conversation: first, running }, context);
		// Hold just the 1500 ms settling timer (`SETTLE_MS` in subagents-bar.tsx).
		// A steer before it fires must cancel it; the final stop gets a new one.
		const { setTimeout: start, clearTimeout: stop } = window;
		const timers = new Map<number, () => void>();
		t.mock.method(window, "setTimeout", (callback: () => void, ms?: number, ...args: unknown[]) => {
			if (ms !== 1500) return start(callback, ms, ...args);
			const timer = start(callback, 2 ** 31 - 1);
			timers.set(timer, callback);
			return timer;
		});
		t.mock.method(window, "clearTimeout", (timer?: number) => {
			if (timer !== undefined) timers.delete(timer);
			stop(timer);
		});
		await run(true);
		await waitFor(() => assert.equal(summary()?.dataset.subagentsSummaryState, "running"));
		assert.equal(summary()!.textContent, "Subagents1 running");
		const seen: string[] = [];
		const watcher = new MutationObserver(() => seen.push(summary()?.dataset.subagentsSummaryState ?? "gone"));
		watcher.observe(document.body, { attributes: true, subtree: true, childList: true });
		// Its run ends and its next starts at once (a report steered on): the summary never rests.
		await run(false);
		await waitFor(() => assert.equal(timers.size, 1, "holds the running state"));
		await run(true);
		await waitFor(() => assert.equal(timers.size, 0, "the steer cancelled the rest"));
		assert.ok(!seen.includes("resting"), `never resting: ${seen.join()}`);
		await run(false);
		await waitFor(() => assert.equal(timers.size, 1, "the final rest"));
		assert.equal(summary()?.dataset.subagentsSummaryState, "running", "held a moment");
		const [id, settle] = Array.from(timers)[0]!;
		clearTimeout(id);
		settle();
		await waitFor(() => assert.equal(summary()?.dataset.subagentsSummaryState, "resting"));
		watcher.disconnect();
	});

	it("the main conversation's activity renders not the bar", async () => {
		const { page, writer } = await opened();
		const PARTS = ["SubagentsBarView", "SummaryChip", "AgentRow"];
		for (const name of PARTS) page.rendered(name);
		await writer.run({ conversation: ROOT_CONVERSATION, running: true }, context);
		await waitFor(() => assert.ok(document.querySelector('[data-main-run="busy"]') !== null));
		assert.deepEqual(Object.fromEntries(PARTS.map((name) => [name, page.rendered(name).length])), {
			SubagentsBarView: 0,
			SummaryChip: 0,
			AgentRow: 0,
		});
	});
});
