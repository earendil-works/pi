// The subagents on the page (target §9 "Subagents"; ERNDL-1428) in Chromium (`subagents-page.ts`): in the coding
// app's frame the summary above the composer (one subagent at rest by its name alone), a report in the main
// transcript, a message under its sender line, its words as Markdown, and a subagent opening only in its tab beside
// the main transcript, one history step: from a row of the summary's list (the tab named by it, its transcript, the
// main agent's message to it as written, its composer naming it), a report's sender, archived too (its composer
// saying a send restores it), and a call's result, the conversation it resolved, though a later subagent took its
// name. The session's own view shows the report but opens no subagent: no summary, its sender not a button. In a
// browser (`page.test.ts`): the summary's padding and its list's groups, the popover's closes, 40 subagents
// scrolling, a report cut at about four lines, a spawn rendering no row again, the read marks (ERNDL-1768).

// roam-test: plugins test/plugins/transcript-answer test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { present } from "../../../test/world-page.tsx";
import { type SubagentAction, subagentTool } from "../names.ts";
import { HOSTS, opened } from "./subagents-page.ts";

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

describe("subagents on the page", () => {
	for (const host of HOSTS)
		it(`shows a report under its sender line; the summary only where a subagent opens (${host.name}, phone)`, async () => {
			const { page, subagent } = await opened(host, PHONE);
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
				await page.loaded();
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
			const host = HOSTS[1];
			const { page, subagent, archive } = await opened(host, viewport);
			const reviewer = await subagent("reviewer");
			const sender = `${host.root} [data-transcript-sender-open="${reviewer}"]`;
			const opened_ = () =>
				waitFor(() => assert.ok(location.href.includes(`/-/~side/pi.subagents.pane/${reviewer}`), "at its tab"));
			const moves = page.moves.length;
			const index = navigation.currentEntry!.index;
			await page.user.click(await present(sender));
			await opened_();
			assert.deepEqual(
				page.moves.slice(moves).map(({ kind }) => kind),
				["push"],
				"one step",
			);
			assert.equal(navigation.currentEntry!.index, index + 1, "one entry on");
			history.back();
			await waitFor(() => assert.ok(!location.href.includes("~side/"), "back on the transcript"));
			// Archived: it opens all the same, its composer saying a send restores it.
			await present(`${host.root} [data-subagents-summary]`);
			await archive(reviewer);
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
		const host = HOSTS[1];
		const { page, writes, subagent, archive } = await opened(host, DESKTOP);
		const first = await subagent("helper");
		/**
		 * A call of subagent tool `action`, its result keeping the conversation it resolved in its details, as the tool
		 * answers it (a call entry of its own: the transcript draws it with the tool's card as it draws a script's call).
		 */
		const call = (action: SubagentAction, args: Record<string, string>, conversation: ConversationKey) =>
			writes.call(
				{
					tool: subagentTool(action),
					what: "",
					args: JSON.stringify(args),
					result: "ok",
					details: JSON.stringify({ conversation }),
				},
				context,
			);
		await call("spawn", { name: "helper", task: "Check the logs" }, first);
		await call("send", { to: "helper", message: "Check the config too" }, first);
		await archive(first);
		const second = await subagent("helper");
		await call("spawn", { name: "helper", task: "Check the logs again" }, second);
		// Each spawn is a grouped subagent block of its own, opening the conversation the call resolved; the send names
		// helper in the run's line alone.
		const results = () => [...document.querySelectorAll<HTMLElement>(`${host.root} [data-subagent-run]`)];
		await waitFor(() => assert.equal(results().length, 2, "each spawn's block names helper"));
		assert.deepEqual(
			results().map((row) => row.textContent),
			[
				"helper finishedhelper started workinghelper finished",
				"helper finishedhelper started workinghelper finished",
			],
			"each saying what happened",
		);
		// Its agent lines open the subagent as the summary's list does: in a tab beside the main transcript (the frame's
		// area).
		for (const [at, conversation] of [first, second].entries()) {
			await waitFor(() => assert.equal(results().length, 2, "back on the main conversation's transcript"));
			const row = results()[at]!;
			await page.user.click(row.querySelector<HTMLElement>('[data-subagent-card-open="helper"]') ?? row);
			await waitFor(() =>
				assert.ok(
					location.href.includes(`~side/pi.subagents.pane/${conversation}`),
					`the call's tab, ${conversation}`,
				),
			);
			history.back();
			await waitFor(() => assert.ok(!location.href.includes("~side/"), "back on the transcript"));
		}
	});
});

describe("a script's subagent calls", () => {
	// A settled script keeps none of its calls' details: their chips find the subagent by its name.
	it("a script's spawn calls are one expandable group, each agent started then finished", async () => {
		const host = HOSTS[1];
		const { page, writes, deployFix } = await opened(host, DESKTOP);
		const probe = await page.host.get(TranscriptProbe, { session: deployFix }, context);
		await probe.script(
			{
				code: 'await Promise.all([tools.pi__subagents__tools__spawn({ name: "one", task: "t" }), tools.pi__subagents__tools__spawn({ name: "two", task: "t" })]);',
				calls: [
					{ name: subagentTool("spawn"), args: '{"name":"one","task":"t"}', status: "ok" },
					{ name: subagentTool("spawn"), args: '{"name":"two","task":"t"}', status: "ok" },
				],
			},
			context,
		);
		await writes.answer({ text: "Started one and two." }, context);
		const group = await present(`${host.root} [data-subagent-run]`);
		assert.equal(text(`${host.root} [data-subagent-run-summary]`), "one and two finished");
		assert.deepEqual(
			[...group.querySelectorAll("[data-subagent-run-agent]")].map((each) => each.textContent),
			["one started working", "two started working", "one finished", "two finished"],
		);
		await page.user.click(await present(`${host.root} [data-subagent-run-header]`));
		await waitFor(() =>
			assert.ok(document.querySelector(`${host.root} [data-subagent-run-list]`) === null, "collapsed"),
		);
	});

	it("a script's spawn chip opens the subagent that has its name, in a tab (the coding app's frame)", async () => {
		const host = HOSTS[1];
		const { page, writes, deployFix, subagent } = await opened(host, DESKTOP);
		const counter = await subagent("counter");
		const probe = await page.host.get(TranscriptProbe, { session: deployFix }, context);
		await probe.script(
			{
				code: 'await tools.pi__subagents__tools__spawn({ name: "counter", task: "Count" });',
				calls: [{ name: subagentTool("spawn"), args: '{"name":"counter","task":"Count"}', status: "ok" }],
			},
			context,
		);
		// A script's spawn is a row of its own right after the script's.
		await writes.answer({ text: "Started counter." }, context);
		const chip = await present(`${host.root} [data-subagent-card-open="counter"]`);
		await page.user.click(chip);
		await waitFor(() =>
			assert.ok(location.href.includes(`/-/~side/pi.subagents.pane/${counter}`), "its tab, found by its name"),
		);
	});
});

describe("a subagent's tab in the coding app's frame", () => {
	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`a row of the summary's list opens it in a tab beside the main transcript, named by it (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const host = HOSTS[1];
			const { page, subagent } = await opened(host, viewport);
			const reviewer = await subagent("reviewer");
			const moves = page.moves.length;
			await page.user.click(await present(`${host.root} [data-subagents-summary]`));
			await page.user.click(await present(`[data-subagents-list] [data-subagents-row="reviewer"] button`));
			// Its tab, at its address in the main conversation's area: one step, the main conversation not left.
			await waitFor(() =>
				assert.ok(location.href.includes(`/-/~side/pi.subagents.pane/${reviewer}`), "at its tab's address"),
			);
			assert.deepEqual(
				page.moves.slice(moves).map(({ kind }) => kind),
				["push"],
				"one step",
			);
			// Its transcript and its composer in the tab, the tab named by it.
			await waitFor(() =>
				assert.ok(
					text(`[data-subagents-pane="${reviewer}"] [data-transcript]`).includes("Found 3 issues in auth.ts."),
					"its transcript",
				),
			);
			const pane = `[data-subagents-pane="${reviewer}"]`;
			assert.ok(
				text(`${pane} [data-transcript]`).includes("Review the diff in auth.ts") &&
					document.querySelector(`${pane} [data-transcript-agent-output]`) === null,
				"its instructions, as written",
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
