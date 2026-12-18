// The subagents on the page (target §9 "Subagents"; ERNDL-1428) on page stand-ins (`subagents-stand-ins.tsx`): in the
// coding app's frame the summary above the composer (one subagent at rest by its name alone), a report in the main
// transcript, a message under its sender line, its words as Markdown, and a subagent opening only in its tab beside the
// main transcript, one history step: from a row of the summary's list (the tab named by it, its transcript, the main
// agent's message to it as written, its composer naming it), a report's sender, archived too (its composer saying a send
// restores it), and a call's result, the conversation it resolved, though a later subagent took its name. The session's
// own view shows the report but opens no subagent: no summary, its sender not a button. In a browser (`page.test.ts`):
// the summary's padding and its list's groups, the popover's closes, 40 subagents scrolling, a report cut at about four
// lines, a spawn rendering no row again, the read marks (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { waitFor } from "@testing-library/dom";
import { SUBAGENT_TOOL } from "../names.ts";
import { HOSTS, type Host, type SubagentsWorld, subagentsStandIns } from "./subagents-stand-ins.tsx";

let w: SubagentsWorld | undefined;

afterEach(async () => {
	const opened = w;
	w = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.page.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

/** The world at `host`'s main conversation, at `viewport`, its composer drawn. */
async function opened(host: Host, viewport: Viewport): Promise<SubagentsWorld> {
	w = await subagentsStandIns({ address: host.address(""), viewport }, context);
	await present(`${host.root} [data-composer]`);
	return w;
}

/** The page's own history steps since `from` (an index into `log.moves`): their kinds. */
const movesSince = (from: number) => w!.page.log.moves.slice(from).map(({ kind }) => kind);

describe("subagents on the page, on stand-ins", () => {
	for (const host of HOSTS)
		it(`shows a report under its sender line; the summary only where a subagent opens (${host.name}, phone)`, async () => {
			const { subagent } = await opened(host, PHONE);
			const reviewer = await subagent("reviewer");
			// The report: a message under its sender line, its words as Markdown.
			const output = await present(`${host.root} [data-transcript-agent-output]`);
			assert.equal(
				output.closest("[data-transcript-user]")?.querySelector("[data-transcript-sender]")?.textContent,
				"reviewer",
				"under its sender line",
			);
			assert.ok(
				text(`${host.root} [data-transcript-agent-output] [data-transcript-markdown]`).includes(
					"The token refresh races.",
				),
				"its words as Markdown",
			);
			if (!host.area) {
				// The session's own view opens no subagent: no summary, the sender a name, no button.
				assert.ok(document.querySelector(`${host.root} [data-subagents-bar]`) === null, "no summary");
				assert.ok(
					document.querySelector(`${host.root} [data-transcript-sender-open="${reviewer}"]`) === null,
					"no opening sender",
				);
				return;
			}
			// The summary: one subagent at rest by its name alone, its working mark still.
			await waitFor(() =>
				assert.equal(
					document.querySelector<HTMLElement>(`${host.root} [data-subagents-summary]`)?.dataset
						.subagentsSummaryState,
					"resting",
				),
			);
			assert.equal(text(`${host.root} [data-subagents-summary]`), "reviewer", "its name");
		});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`a report's sender opens its subagent's tab, archived too (the coding app's frame, ${viewport.phone ? "phone" : "desktop"})`, async () => {
			const host = HOSTS[1]!;
			const { page, subagent, agent } = await opened(host, viewport);
			const reviewer = await subagent("reviewer");
			const sender = `${host.root} [data-transcript-sender-open="${reviewer}"]`;
			const opened_ = () =>
				waitFor(() => assert.ok(page.history.url.includes(`/-/~side/pi.subagents.pane/${reviewer}`), "at its tab"));
			const moves = page.log.moves.length;
			const index = page.history.index;
			await page.user.click(await present(sender));
			await opened_();
			assert.deepEqual(movesSince(moves), ["push"], "one step");
			assert.equal(page.history.index, index + 1, "one entry on");
			page.back();
			await waitFor(() => assert.ok(!page.history.url.includes("~side/"), "back on the transcript"));
			// Archived: it opens all the same, its composer saying a send restores it.
			agent.archive(reviewer);
			await waitFor(() =>
				assert.ok(document.querySelector(`${host.root} [data-subagents-summary]`) === null, "no summary"),
			);
			await page.user.click(await present(sender));
			await opened_();
			const composer = `[data-subagents-pane="${reviewer}"]`;
			await waitFor(() =>
				assert.ok(
					text(`${composer} [data-composer-state]`).includes("Sending restores this subagent"),
					"a send restores it",
				),
			);
		});

	it("a call's result opens the conversation it resolved in a tab, though a later subagent took its name: a spawn's, a send's (the coding app's frame)", async () => {
		const host = HOSTS[1]!;
		const { page, conversations, subagent, agent } = await opened(host, DESKTOP);
		const first = await subagent("helper");
		/** A call of the subagent tool, its result keeping the conversation it resolved, as the tool writes it. */
		const call = (
			args: { action: "spawn"; name: string; task: string } | { action: "send"; to: string; message: string },
			conversation: ConversationKey,
		) =>
			conversations.writes.call(
				{
					tool: SUBAGENT_TOOL,
					what: "",
					args: JSON.stringify(args),
					result: "ok",
					details: JSON.stringify({ conversation }),
				},
				context,
			);
		await call({ action: "spawn", name: "helper", task: "Check the logs" }, first);
		await call({ action: "send", to: "helper", message: "Check the config too" }, first);
		agent.archive(first);
		const second = await subagent("helper");
		await call({ action: "spawn", name: "helper", task: "Check the logs again" }, second);
		// Each spawn's result row says what it made, its chip a button where the result kept the conversation it resolved;
		// the send names helper in the run's line alone.
		const results = () =>
			[...document.querySelectorAll<HTMLElement>(`${host.root} [data-transcript-results]`)].filter(
				(row) => row.querySelector('[data-subagent-card="helper"]') !== null,
			);
		await waitFor(() => assert.equal(results().length, 2, "each spawn's result names helper"));
		assert.deepEqual(
			results().map((row) => row.textContent),
			["Started subagenthelper", "Started subagenthelper"],
			"each with its verb",
		);
		// A chip opens its subagent as the summary's list does: in a tab beside the main transcript (the frame's area).
		for (const [at, conversation] of [first, second].entries()) {
			await waitFor(() => assert.equal(results().length, 2, "back on the main conversation's transcript"));
			const row = results()[at]!;
			await page.user.click(row.querySelector<HTMLElement>('[data-subagent-card-open="helper"]') ?? row);
			await waitFor(() =>
				assert.ok(
					page.history.url.includes(`~side/pi.subagents.pane/${conversation}`),
					`the call's tab, ${conversation}`,
				),
			);
			page.back();
			await waitFor(() => assert.ok(!page.history.url.includes("~side/"), "back on the transcript"));
		}
	});
});

describe("a script's subagent calls, on stand-ins", () => {
	// A settled script keeps none of its calls' details: their chips find the subagent by its name.
	it("a script's spawn chip opens the subagent that has its name, in a tab (the coding app's frame)", async () => {
		const host = HOSTS[1]!;
		const { page, conversations, subagent } = await opened(host, DESKTOP);
		const counter = await subagent("counter");
		await conversations.probe.script(
			{
				code: 'await tools.subagent({ action: "spawn", name: "counter", task: "Count" });',
				calls: [{ name: SUBAGENT_TOOL, args: '{"action":"spawn","name":"counter","task":"Count"}', status: "ok" }],
			},
			context,
		);
		// A script's calls' results show once its turn answered, at the script's place.
		await conversations.writes.answer({ text: "Started counter." }, context);
		const chip = await present(`${host.root} [data-transcript-results] [data-subagent-card-open="counter"]`);
		await page.user.click(chip);
		await waitFor(() =>
			assert.ok(page.history.url.includes(`/-/~side/pi.subagents.pane/${counter}`), "its tab, found by its name"),
		);
	});
});

describe("a subagent's tab in the coding app's frame, on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`a row of the summary's list opens it in a tab beside the main transcript, named by it (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const host = HOSTS[1]!;
			w = await subagentsStandIns({ address: host.address(""), viewport }, context);
			const { page, subagent } = w;
			await present(`${host.root} [data-composer]`);
			const reviewer = await subagent("reviewer");
			const moves = page.log.moves.length;
			await page.user.click(await present(`${host.root} [data-subagents-summary]`));
			await page.user.click(await present(`[data-subagents-list] [data-subagents-row="reviewer"] button`));
			// Its tab, at its address in the main conversation's area: one step, the main conversation not left.
			await waitFor(() =>
				assert.ok(page.history.url.includes(`/-/~side/pi.subagents.pane/${reviewer}`), "at its tab's address"),
			);
			assert.deepEqual(movesSince(moves), ["push"], "one step");
			// Its transcript and its composer in the tab, the tab named by it.
			await waitFor(() =>
				assert.ok(
					text(`[data-subagents-pane="${reviewer}"] [data-transcript]`).includes("Found 3 issues in auth.ts."),
					"its transcript",
				),
			);
			await waitFor(() =>
				assert.ok(
					document
						.querySelector(`[data-subagents-pane="${reviewer}"] [data-composer]`)
						?.outerHTML.includes("Message reviewer…"),
					"its composer names it",
				),
			);
			await waitFor(() =>
				assert.ok(
					[...document.querySelectorAll("[data-pane-tab], [data-coding-chip]")].some(
						(tab) => tab.textContent?.includes("reviewer") === true,
					),
					"its tab named by it",
				),
			);
		});
});
