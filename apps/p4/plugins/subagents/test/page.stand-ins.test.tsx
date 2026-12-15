// The subagents on the page (target §9 "Subagents"; ERNDL-1428) on page stand-ins (`subagents-stand-ins.tsx`), in the
// session's own view and in the coding app's frame: the bar above the main conversation's composer (a pill, no count)
// and a report in the main transcript, a message under its sender line, its words as Markdown; a pill opens the
// subagent's view in place (`~c/<conversation>`, one history step) under its breadcrumb, its transcript, the main
// agent's message to it as written, its composer naming it, no bar; Back, ‹ and the session's name return to the main
// one; a report's sender opens its subagent, archived too, its composer saying a send restores it; a call's result
// opens the conversation it resolved, though a later subagent took its name. In a browser (`page.test.ts`): a desktop
// run each of the history across documents (a view opened by its address), the coding frame's Files at a subagent's
// folder and its area across a reload, the pills' padding, 40 subagents scrolling, a report cut at about four lines, a
// spawn rendering no row again (the renders of a built-in's components, counted by the row they draw: Chord's plugin
// build minifies the names a stand-in counts by), the read marks (ERNDL-1768).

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

/** The page's own history steps since `from` (an index into `log.moves`): their kinds. */
const movesSince = (from: number) => w!.page.log.moves.slice(from).map(({ kind }) => kind);

describe("subagents on the page, on stand-ins", () => {
	// The desktop's runs, with a view opened by its address, stay in the browser.
	for (const host of HOSTS)
		it(`lists them, opens one in place and back, shows their reports (${host.name}, phone)`, async () => {
			const { page, subagent } = await opened(host, PHONE);
			const reviewer = await subagent("reviewer");
			// The bar: its pill, idle; no count, no list button (the list is "+N"'s).
			const pill = await present(`${host.root} [data-subagents-chip="reviewer"]`);
			assert.equal(pill.dataset.subagentsChipState, "idle", "idle");
			assert.doesNotMatch(text(`${host.root} [data-subagents-bar]`), /subagent/, "no count");
			assert.ok(document.querySelector("[data-subagents-hidden]") === null, "no list button");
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
			// Its pill opens its transcript in place, one step.
			const moves = page.log.moves.length;
			const index = page.history.index;
			await page.user.click(pill);
			await present(`${host.header} [data-subagent-title="${reviewer}"]`);
			assert.ok(page.history.url.includes(`/-/~c/${reviewer}`), "at the subagent's address");
			assert.deepEqual(movesSince(moves), ["push"], "one step");
			assert.equal(page.history.index, index + 1, "one entry on");
			assert.equal(text("[data-subagent-name]"), "reviewer", "its name");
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
			// The bar stays: its pill selected (Elanor's chip selection, and the current one to a screen reader), Main not.
			await waitFor(() =>
				assert.equal(
					document.querySelector(`${host.root} [data-subagents-chip="reviewer"]`)?.getAttribute("aria-current"),
					"true",
					"its pill is the current one",
				),
			);
			assert.ok(document.querySelector(`${host.root} [data-subagents-chip="reviewer"][data-selected]`) !== null);
			assert.ok(document.querySelector(`${host.root} [data-subagents-main][data-selected]`) === null, "Main not");
			// Back: the main conversation again, Main selected.
			page.back();
			await gone(`${host.header} [data-subagent-title]`);
			await present(`${host.root} [data-subagents-main][data-selected]`);
			assert.ok(document.querySelector(`${host.root} [data-subagents-chip][data-selected]`) === null, "no pill");
			// Main in the bar goes back as ‹ does: back to the entry it came from.
			await page.user.click(await present(`${host.root} [data-subagents-chip="reviewer"]`));
			await present(`${host.header} [data-subagent-title="${reviewer}"]`);
			await page.user.click(await present(`${host.root} [data-subagents-main]`));
			await gone(`${host.header} [data-subagent-title]`);
			assert.ok(!page.history.url.includes("~c"), "Main: the main one's address");
			assert.equal(page.history.index, index, "Main: back to the entry it came from");
			// ‹ in its header goes back the same way.
			await page.user.click(await present(`${host.root} [data-subagents-chip="reviewer"]`));
			await page.user.click(await present(`${host.header} [data-subagent-back]`));
			await gone(`${host.header} [data-subagent-title]`);
			assert.ok(!page.history.url.includes("~c"), "the main one's address");
			assert.equal(page.history.index, index, "‹: back to the entry it came from");
			// The session's name in its breadcrumb goes back too: a step back to the main one it came from.
			await page.user.click(await present(`${host.root} [data-subagents-chip="reviewer"]`));
			await page.user.click(await present(`${host.header} [data-subagent-session]`));
			await gone(`${host.header} [data-subagent-title]`);
			assert.ok(!page.history.url.includes("~c"), "the main one's address, again");
			assert.equal(page.history.index, index, "the name: back to the entry it came from");
		});

	for (const host of HOSTS)
		for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
			it(`a report's sender opens its subagent, archived too (${host.name}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const { page, subagent, agent } = await opened(host, viewport);
				const reviewer = await subagent("reviewer");
				const sender = `${host.root} [data-transcript-sender-open="${reviewer}"]`;
				const moves = page.log.moves.length;
				const index = page.history.index;
				await page.user.click(await present(sender));
				await present(`${host.header} [data-subagent-title="${reviewer}"]`);
				assert.ok(page.history.url.includes(`/-/~c/${reviewer}`), "at the subagent's address");
				assert.deepEqual(movesSince(moves), ["push"], "one step");
				assert.equal(page.history.index, index + 1, "one entry on");
				page.back();
				await gone(`${host.header} [data-subagent-title]`);
				// Archived: it opens all the same, its composer saying a send restores it.
				agent.archive(reviewer);
				await gone(`${host.root} [data-subagents-bar]`);
				await page.user.click(await present(sender));
				await present(`${host.header} [data-subagent-title="${reviewer}"]`);
				await waitFor(() =>
					assert.ok(
						text(`${host.root} [data-composer-state]`).includes("Sending restores this subagent"),
						"a send restores it",
					),
				);
			});

	// The session's own view stays in the browser, a run of the model making the calls.
	it("a call's result opens the conversation it resolved, though a later subagent took its name: a spawn's, a send's (the coding app's frame)", async () => {
		const host = HOSTS[1]!;
		const { page, conversations, subagent, agent } = await opened(host, DESKTOP);
		const first = await subagent("helper");
		/** A call of the subagent tool, its result keeping the conversation it resolved, as the tool writes it. */
		const call = (args: Record<string, unknown>, conversation: ConversationKey) =>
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
		for (const [at, conversation] of [first, first, second].entries()) {
			await waitFor(() => assert.equal(results().length, 3, "back on the main conversation"));
			const row = results()[at]!;
			await page.user.click(row.querySelector<HTMLElement>('[data-subagent-card-open="helper"]') ?? row);
			await waitFor(() =>
				assert.ok(page.history.url.includes(`~c/${conversation}`), `the call's ~c/${conversation}`),
			);
			page.back();
			await gone(`${host.header} [data-subagent-title]`);
		}
	});
});

// The desktop's run stays in the browser: Files at the subagent's folder (a machine's), its area across a reload.
describe("a subagent's view in the coding app's frame, on stand-ins", () => {
	it("is the session view bound to it: the same header items, its own area (phone)", async () => {
		const host = HOSTS[1]!;
		w = await subagentsStandIns({ address: host.address(""), viewport: PHONE, builtIns: ["files"] }, context);
		const { page, subagent } = w;
		await present(`${host.root} [data-composer]`);
		const reviewer = await subagent("reviewer");
		const toggle = '[data-coding-side-toggle="pi.files.pane"]';
		const pressed = () => document.querySelector(toggle)?.getAttribute("aria-pressed");
		/** What the header offers, by its hooks: the same for main and a subagent. */
		const offered = () =>
			[
				...document.querySelectorAll<HTMLElement>(
					":is([data-coding-session-header], [data-title-bar]) :is([data-coding-header-item], [data-coding-side-toggle], [data-coding-settings-gear])",
				),
			].map((e) => e.dataset.codingHeaderItem ?? e.dataset.codingSideToggle ?? "gear");
		await present(toggle);
		const main = offered();
		assert.ok(main.includes("pi.files.pane"), `Files among them: ${JSON.stringify(main)}`);
		// Main's area: Files open over its transcript.
		await page.user.click(await present(toggle));
		await waitFor(() => assert.ok(page.history.url.includes("/-/~side/pi.files.pane"), "Files open in main's area"));
		await waitFor(() => assert.equal(pressed(), "true", "pressed"));
		// The subagent's view (its report's sender, in the transcript under Files): one header, its breadcrumb; the same
		// items; its own area, Files shut.
		await page.user.click(await present(`${host.root} [data-transcript-sender-open="${reviewer}"]`));
		await present(`${host.header} [data-subagent-title="${reviewer}"]`);
		assert.equal(document.querySelectorAll(`${host.header} [data-coding-session-header]`).length, 1, "one header");
		assert.deepEqual(offered(), main, "the same header items");
		assert.equal(pressed(), "false", "its own area: Files shut");
		// Files there opens in its own area: one step.
		const moves = page.log.moves.length;
		await page.user.click(await present(toggle));
		await waitFor(() =>
			assert.ok(page.history.url.includes(`/-/~c/${reviewer}/~side/pi.files.pane`), "Files in the subagent's area"),
		);
		assert.deepEqual(movesSince(moves), ["push"], "one step");
		// Back: its transcript, its Files still open in its area; ‹ to main: main's area as it was, Files open there.
		page.back();
		await waitFor(() => assert.equal(pressed(), "true", "its transcript, its Files still open in its area"));
		assert.ok(page.history.url.endsWith(`/-/~c/${reviewer}?app=pi.coding.app`), "at the subagent's view");
		await page.user.click(await present(`${host.header} [data-subagent-back]`));
		await gone(`${host.header} [data-subagent-title]`);
		await waitFor(() => assert.equal(pressed(), "true", "main's area as it was"));
	});
});
