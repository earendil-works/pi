// The subagents on the page (target §9 "Subagents"; ERNDL-1428) on page stand-ins (`subagents-stand-ins.tsx`), in the
// session's own view and in the coding app's frame: the summary above the composer (one subagent at rest by its name
// alone) and a report in the main transcript, a message under its sender line, its words as Markdown; a row of the
// summary's list opens the subagent's view in place (`~c/<conversation>`, one history step) under its breadcrumb (in
// the session's own view; the coding app's frame has no header), its transcript, the main agent's message to it as
// written, its composer naming it, the summary staying, its list with Main first and the shown one's row selected;
// Back, Main in the list, and in the view ‹ and the session's name return to the main one; a report's sender and a
// call's result open their subagent in a tab beside the main transcript in the coding app's frame (else its view),
// archived too, its composer saying a send restores it; a call's result opens the conversation it resolved, though a
// later subagent took its name; a row of the summary's list opens a tab named by it, Open in full view its view. In a browser (`page.test.ts`): a desktop
// run each of the history across documents (a view opened by its address), the coding frame's Files at a subagent's
// folder and its area across a reload, the summary's padding and its list's groups, the popover's closes, 40 subagents
// scrolling, a report cut at about four lines, a
// spawn rendering no row again (the renders of a built-in's components, counted by the row they draw: Chord's plugin
// build minifies the names a stand-in counts by), the read marks (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { waitFor } from "@testing-library/dom";
import { addView } from "../../../test/coding-stand-ins.tsx";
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

/** Waits until nothing matches `selector`. */
function gone(selector: string): Promise<void> {
	return waitFor(() => assert.ok(document.querySelector(selector) === null, `${selector} gone`));
}

/** The text of what `selector` finds ("" for nothing). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

/** The world at `host`'s main conversation, at `viewport`, its composer drawn. */
async function opened(host: Host, viewport: Viewport): Promise<SubagentsWorld> {
	w = await subagentsStandIns({ address: host.address(""), viewport }, context);
	await present(`${host.root} [data-composer]`);
	return w;
}

/**
 * Waits for subagent `conversation` shown in `host`: under its breadcrumb where the host has a header, else at its
 * address (the coding app's frame).
 */
async function onSubagent(host: Host, conversation: ConversationKey): Promise<void> {
	if (host.header !== undefined) await present(`${host.header} [data-subagent-title="${conversation}"]`);
	else await waitFor(() => assert.ok(w!.page.history.url.includes(`/-/~c/${conversation}`), `at ~c/${conversation}`));
}

/** Waits for the main conversation shown in `host`: no breadcrumb where the host has a header, else its address. */
async function onMain(host: Host): Promise<void> {
	if (host.header !== undefined) await gone(`${host.header} [data-subagent-title]`);
	else await waitFor(() => assert.ok(!w!.page.history.url.includes("~c"), "at the main one's address"));
}

/** The page's own history steps since `from` (an index into `log.moves`): their kinds. */
const movesSince = (from: number) => w!.page.log.moves.slice(from).map(({ kind }) => kind);

/**
 * Opens `row` (a subagent's name, or "main") in full view from the list the summary in `host` opens: a subagent's Open
 * in full view where the host has an area (a row's press opens its tab there), else its row; Main by its row.
 */
async function openFull(page: SubagentsWorld["page"], host: Host, row: string): Promise<void> {
	await page.user.click(await present(`${host.root} [data-subagents-summary]`));
	const control =
		host.area && row !== "main"
			? `[data-subagents-list] [data-subagents-full="${row}"]`
			: `[data-subagents-list] [data-subagents-row="${row}"] button`;
	await page.user.click(await present(control));
}

describe("subagents on the page, on stand-ins", () => {
	// The desktop's runs, with a view opened by its address, stay in the browser.
	for (const host of HOSTS)
		it(`lists them, opens one in place and back, shows their reports (${host.name}, phone)`, async () => {
			const { page, subagent } = await opened(host, PHONE);
			const reviewer = await subagent("reviewer");
			// The summary: one subagent at rest by its name alone, its working mark still.
			await waitFor(() =>
				assert.equal(
					document.querySelector<HTMLElement>(`${host.root} [data-subagents-summary]`)?.dataset
						.subagentsSummaryState,
					"resting",
				),
			);
			assert.equal(text(`${host.root} [data-subagents-summary]`), "reviewer", "its name");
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
			// Its row in the summary's list opens its transcript in place, one step.
			const moves = page.log.moves.length;
			const index = page.history.index;
			await openFull(page, host, "reviewer");
			await onSubagent(host, reviewer);
			assert.ok(page.history.url.includes(`/-/~c/${reviewer}`), "at the subagent's address");
			assert.deepEqual(movesSince(moves), ["push"], "one step");
			assert.equal(page.history.index, index + 1, "one entry on");
			if (host.header !== undefined) assert.equal(text("[data-subagent-name]"), "reviewer", "its name");
			await waitFor(() =>
				assert.ok(text(`${host.root} [data-transcript]`).includes("Found 3 issues in auth.ts."), "its transcript"),
			);
			await waitFor(() =>
				assert.ok(
					document.querySelector(`${host.root} [data-composer]`)?.outerHTML.includes("Message reviewer…"),
					"its composer names it",
				),
			);
			// The main agent's message to it: its instructions, as written (not agent output).
			await waitFor(() =>
				assert.ok(
					text(`${host.root} [data-transcript]`).includes("Review the diff in auth.ts"),
					"the instructions",
				),
			);
			assert.ok(
				document.querySelector(`${host.root} [data-transcript-agent-output]`) === null,
				"its instructions, as written",
			);
			// "Main" before the summary, the way back; none over the main conversation.
			assert.equal(text(`${host.root} [data-subagents-main]`), "Main");
			// The summary stays; its list: Main first, the way back, and its row the current one.
			await page.user.click(await present(`${host.root} [data-subagents-summary]`));
			await present(`[data-subagents-list] [data-subagents-row="main"]`);
			assert.equal(
				document.querySelector("[data-subagents-list] [data-subagents-row]")?.getAttribute("data-subagents-row"),
				"main",
				"Main first",
			);
			assert.equal(
				document
					.querySelector('[data-subagents-list] [data-subagents-row="reviewer"] button')
					?.getAttribute("aria-current"),
				"true",
				"its row is the current one",
			);
			// Back: the list closes, then the main conversation again; no Main row over it.
			page.back();
			await onMain(host);
			await gone("[data-subagents-list]");
			assert.ok(document.querySelector(`${host.root} [data-subagents-main]`) === null, "no Main over main");
			// "Main" goes back as ‹ does: back to the entry it came from; so does Main in the list.
			await openFull(page, host, "reviewer");
			await onSubagent(host, reviewer);
			await page.user.click(await present(`${host.root} [data-subagents-main]`));
			await onMain(host);
			assert.equal(page.history.index, index, "Main: back to the entry it came from");
			await openFull(page, host, "reviewer");
			await onSubagent(host, reviewer);
			await openFull(page, host, "main");
			await onMain(host);
			assert.ok(!page.history.url.includes("~c"), "Main: the main one's address");
			assert.equal(page.history.index, index, "Main: back to the entry it came from");
			// ‹ in its header goes back the same way (the coding app's frame has none).
			if (host.header === undefined) return;
			await openFull(page, host, "reviewer");
			await page.user.click(await present(`${host.header} [data-subagent-back]`));
			await gone(`${host.header} [data-subagent-title]`);
			assert.ok(!page.history.url.includes("~c"), "the main one's address");
			assert.equal(page.history.index, index, "‹: back to the entry it came from");
			// The session's name in its breadcrumb goes back too: a step back to the main one it came from.
			await openFull(page, host, "reviewer");
			await page.user.click(await present(`${host.header} [data-subagent-session]`));
			await gone(`${host.header} [data-subagent-title]`);
			assert.ok(!page.history.url.includes("~c"), "the main one's address, again");
			assert.equal(page.history.index, index, "the name: back to the entry it came from");
		});

	for (const host of HOSTS)
		for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
			it(`a report's sender opens its subagent, archived too: its tab in the coding app's frame, else its view (${host.name}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const { page, subagent, agent } = await opened(host, viewport);
				const reviewer = await subagent("reviewer");
				const sender = `${host.root} [data-transcript-sender-open="${reviewer}"]`;
				// The coding app's frame has an area: the subagent's tab beside the main transcript; the session's own view
				// has none: its view in place.
				const tab = host.area;
				const opened_ = async () => {
					if (tab)
						await waitFor(() =>
							assert.ok(page.history.url.includes(`/-/~side/pi.subagents.pane/${reviewer}`), "at its tab"),
						);
					else await onSubagent(host, reviewer);
				};
				const moves = page.log.moves.length;
				const index = page.history.index;
				await page.user.click(await present(sender));
				await opened_();
				assert.deepEqual(movesSince(moves), ["push"], "one step");
				assert.equal(page.history.index, index + 1, "one entry on");
				page.back();
				if (tab) await waitFor(() => assert.ok(!page.history.url.includes("~side/"), "back on the transcript"));
				else await onMain(host);
				// Archived: it opens all the same, its composer saying a send restores it.
				agent.archive(reviewer);
				await waitFor(() =>
					assert.ok(document.querySelector(`${host.root} [data-subagents-summary]`) === null, "no summary"),
				);
				await page.user.click(await present(sender));
				await opened_();
				const composer = tab ? `[data-subagents-pane="${reviewer}"]` : host.root;
				await waitFor(() =>
					assert.ok(
						text(`${composer} [data-composer-state]`).includes("Sending restores this subagent"),
						"a send restores it",
					),
				);
			});

	// The session's own view stays in the browser, a run of the model making the calls.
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
		// Each call's result row says what it did to helper, its chip a button where the result kept the conversation it
		// resolved.
		const results = () =>
			[...document.querySelectorAll<HTMLElement>(`${host.root} [data-transcript-results]`)].filter(
				(row) => row.querySelector('[data-subagent-card="helper"]') !== null,
			);
		await waitFor(() => assert.equal(results().length, 3, "each call's result names helper"));
		assert.deepEqual(
			results().map((row) => row.textContent),
			["Started subagenthelper", "Messagedhelper", "Started subagenthelper"],
			"each with its verb",
		);
		// A chip opens its subagent as the summary's list does: in a tab beside the main transcript (the frame's area).
		for (const [at, conversation] of [first, first, second].entries()) {
			await waitFor(() => assert.equal(results().length, 3, "back on the main conversation's transcript"));
			const row = results()[at]!;
			await page.user.click(row.querySelector<HTMLElement>('[data-subagent-card-open="helper"]') ?? row);
			await waitFor(() =>
				assert.ok(
					page.history.url.includes(`~side/pi.subagents.pane/${conversation}`),
					`the call's tab, ${conversation}`,
				),
			);
			assert.ok(!page.history.url.includes("~c/"), "the main conversation's area");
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
			assert.ok(!page.history.url.includes("~c/"), "the main conversation's area");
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
			// Open in full view: the subagent's own view, one step.
			await openFull(page, host, "reviewer");
			await onSubagent(host, reviewer);
		});
});

// The desktop's run stays in the browser: Files at the subagent's folder (a machine's), its area across a reload.
describe("a subagent's view in the coding app's frame, on stand-ins", () => {
	it("is the session view bound to it: its own area (phone)", async () => {
		const host = HOSTS[1]!;
		w = await subagentsStandIns({ address: host.address(""), viewport: PHONE, builtIns: ["files"] }, context);
		const { page, subagent } = w;
		await present(`${host.root} [data-composer]`);
		const reviewer = await subagent("reviewer");
		const files = "pi.files.pane";
		/** Whether Files is open in the area shown (its tab in the strip). */
		const open = () => document.querySelector(`[data-coding-chip="side:${files}"]`) !== null;
		await present("[data-coding-add]");
		// Main's area: Files open over its transcript, from the strip's "+".
		await addView(page, files);
		await waitFor(() => assert.ok(page.history.url.includes("/-/~side/pi.files.pane"), "Files open in main's area"));
		await waitFor(() => assert.ok(open(), "open"));
		// The subagent's view (its report's sender, in the transcript under Files): its own area, Files shut.
		await openFull(page, host, "reviewer");
		await onSubagent(host, reviewer);
		await waitFor(() => assert.equal(open(), false, "its own area: Files shut"));
		// Files there opens in its own area: one step.
		const moves = page.log.moves.length;
		await addView(page, files);
		await waitFor(() =>
			assert.ok(page.history.url.includes(`/-/~c/${reviewer}/~side/pi.files.pane`), "Files in the subagent's area"),
		);
		assert.deepEqual(movesSince(moves), ["push", "traverse", "push"], "the + sheet closes, then one step");
		// Back: its transcript, its Files still open in its area; Main in the list: main's area as it was, Files open there.
		page.back();
		await waitFor(() => assert.ok(open(), "its transcript, its Files still open in its area"));
		assert.ok(page.history.url.endsWith(`/-/~c/${reviewer}?app=pi.coding.app`), "at the subagent's view");
		await openFull(page, host, "main");
		await onMain(host);
		await waitFor(() => assert.ok(open(), "main's area as it was"));
	});
});
