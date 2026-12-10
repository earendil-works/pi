// The subagents on the page (target §9 "Subagents"; ERNDL-1428), at both widths, in the session's own view and in the
// coding app's frame: the bar above the main conversation's composer (running ones' chips, +N, the count) and its list (a
// popover above it on a desktop, a sheet on a phone: Main pinned, running first, newest activity, a filter past eight)
// with Main and the subagent; a row opens the subagent's view (`~c/<conversation>`, one history step: Back returns to the
// main one) under its breadcrumb (‹, the session › the subagent); in the coding app that view is the session view bound
// to it (the same header items, Files at its folder, its own area kept across switches and reloads); its report in the
// main transcript a message under its sender line, its words as Markdown cut at about four lines, no word widening a
// phone's column; the main agent's message to it plain in its own transcript, as written; its composer names it; a spawn
// renders no row of the main transcript again; only the main conversation's answers mark the session read. What a
// subagent's row and view say in its states: `states.test.ts`.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until, Workspace } from "@earendil-works/p4/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/p4/v1/harness";
import { ReadAt } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	owner,
	PHONE,
	ROOT_CONVERSATION,
	SHOTS,
	testModelProvider,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { callAnswer } from "../../../src/api/v1/faux-model-provider/contract.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { within } from "../../../test/until.ts";
import { type CodingWorld, codingWorld } from "../../coding/test/world.ts";
import { AgentStore } from "../../sessions/store.ts";
import { beforeLoad, COUNT_RENDERS, frames } from "../../transcript/test/page-tools.ts";
import { ANSWER, archive, crowd, HOSTS, shown, subagent } from "./page-world.ts";

/** Waits until the signed-in person's stored read mark on Deploy fix is `value` (their row in p3's children). */
function readMarkIs(w: CodingWorld, value: number): Promise<void> {
	return w.page.server.host.root(
		async (ctx) => {
			const p3 = await ctx.get(Workspace, { workspace: w.p3 });
			await until(
				p3.children,
				(list) =>
					list?.rows.some(
						(row) =>
							row.workspace === w.deployFix &&
							row.presence.kind === "present" &&
							row.presence.marks[ReadAt.name] === value,
					) === true,
				within(`the read mark at ${value}`, ctx),
			);
		},
		context,
		{ principal: { kind: "person", person: w.page.as.person, name: w.page.as.name } },
	);
}

/** Appends an answer at `at` to `conversation` of `session` (the main one without). */
function answer(w: CodingWorld, session: SessionId, at: number, conversation?: ConversationKey): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		await (await ctx.get(TranscriptAnswer, { session })).answer(
			{ text: `An answer at ${at}.`, at, ...(conversation === undefined ? {} : { conversation }) },
			ctx,
		);
	}, context);
}

describe("subagents on the page", { skip: BROWSER_SKIP }, () => {
	for (const host of HOSTS)
		for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
			it(`lists them, opens one in place and back, shows their reports (${host.name}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const w = await codingWorld(viewport, viewport.phone ? "dark" : "light", "owner", [ANSWER]);
				try {
					const { browser } = w.page;
					await w.page.open(host.address(w, ""));
					await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
					const reviewer = await subagent(w, w.deployFix, "reviewer");
					// The bar: its pill, idle; no count.
					await browser.wait(shown(`${host.root} [data-subagents-chip="reviewer"]`));
					assert.equal(
						await browser.evaluate(
							`document.querySelector('[data-subagents-chip="reviewer"]').dataset.subagentsChipState`,
						),
						"idle",
					);
					assert.doesNotMatch(
						await browser.evaluate<string>(
							`document.querySelector("${host.root} [data-subagents-bar]").textContent`,
						),
						/subagent/,
						"no count",
					);
					// The report: a message under its sender line, its words as Markdown.
					await browser.wait(shown(`${host.root} [data-transcript-agent-output]`));
					assert.equal(
						await browser.evaluate(
							`document.querySelector("${host.root} [data-transcript-agent-output]").closest("[data-transcript-user]").querySelector("[data-transcript-sender]").textContent`,
						),
						"reviewer",
					);
					assert.ok(
						await browser.evaluate(
							`document.querySelector("${host.root} [data-transcript-agent-output] [data-transcript-markdown]").textContent.includes("The token refresh races.")`,
						),
					);
					await browser.screenshot(
						`${SHOTS}/subagents-report-${host.root === HOSTS[0]!.root ? "view" : "frame"}-${viewport.phone ? "phone" : "desktop"}.png`,
					);
					// Its pill opens its transcript in place, one step; no list button (the list is "+N"'s).
					assert.equal(await browser.evaluate(`document.querySelector("[data-subagents-hidden]")`), null);
					const before = (await browser.history()).index;
					const look = `${host.root === HOSTS[0]!.root ? "view" : "frame"}-${viewport.phone ? "phone" : "desktop"}`;
					await browser.click(`${host.root} [data-subagents-chip="reviewer"]`);
					await browser.wait(shown(`${host.root} [data-subagent-title="${reviewer}"]`));
					await browser.wait(`location.pathname.endsWith("/-/~c/${reviewer}")`);
					assert.equal(
						await browser.evaluate(`document.querySelector("[data-subagent-name]").textContent`),
						"reviewer",
					);
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("Found 3 issues in auth.ts.")`,
					);
					await browser.screenshot(`${SHOTS}/subagents-transcript-${look}.png`);
					assert.ok(
						await browser.evaluate(
							`document.querySelector("${host.root} [data-composer]").outerHTML.includes("Message reviewer…")`,
						),
						"its composer names it",
					);
					// The main agent's message to it: its instructions, as written (not agent output).
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("Review the diff in auth.ts")`,
					);
					assert.equal(
						await browser.evaluate(
							`document.querySelector("${host.root} [data-transcript-agent-output]") === null`,
						),
						true,
						"its instructions, as written",
					);
					assert.equal(
						await browser.evaluate(`document.querySelector("${host.root} [data-subagents-bar]") === null`),
						true,
					);
					assert.equal((await browser.history()).index, before + 1);
					// Back: the main conversation again.
					await browser.back();
					await browser.wait(`document.querySelector("${host.root} [data-subagent-title]") === null`);
					await browser.wait(shown(`${host.root} [data-subagents-bar]`));
					// ‹ in its header goes back the same way.
					await w.page.open(host.address(w, `/-/~c/${reviewer}`));
					await browser.wait(shown(`${host.root} [data-subagent-back]`));
					await browser.click(`${host.root} [data-subagent-back]`);
					await browser.wait(`document.querySelector("${host.root} [data-subagent-title]") === null`);
					await browser.wait(`!location.pathname.includes("~c")`);
					// The session's name in its breadcrumb goes back too: a step back to the main one it came from.
					const atMain = (await browser.history()).index;
					// Back on main the composer mounts (moving the bar up): click once it is there.
					await browser.wait(shown(`${host.root} [data-composer-state]`));
					await browser.click(`${host.root} [data-subagents-chip="reviewer"]`);
					await browser.wait(shown(`${host.root} [data-subagent-session]`));
					await browser.click(`${host.root} [data-subagent-session]`);
					await browser.wait(`document.querySelector("${host.root} [data-subagent-title]") === null`);
					await browser.wait(`!location.pathname.includes("~c")`);
					assert.equal((await browser.history()).index, atMain, "back to the entry it came from");
					// Opened by its address (no main entry before it): the name goes to the main one all the same.
					await w.page.open(host.address(w, `/-/~c/${reviewer}`));
					await browser.wait(shown(`${host.root} [data-subagent-session]`));
					await browser.click(`${host.root} [data-subagent-session]`);
					await browser.wait(`document.querySelector("${host.root} [data-subagent-title]") === null`);
					await browser.wait(`!location.pathname.includes("~c")`);
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`a subagent's view is the session view bound to it: the same header items, its own area and folder (the coding app's frame, ${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			const folder = await mkdtemp(join(tmpdir(), "p4-subagent-"));
			try {
				const { browser } = w.page;
				const host = HOSTS[1]!;
				const pressed = `document.querySelector('[data-coding-side-toggle="pi.files.pane"]')?.getAttribute("aria-pressed")`;
				// What the header offers, by its hooks: the same for main and a subagent.
				const offered = `[...document.querySelectorAll("[data-coding-session-header] [data-coding-header-item], [data-coding-session-header] [data-coding-side-toggle], [data-coding-session-header] [data-coding-settings-gear]")].map((e) => e.dataset.codingHeaderItem ?? e.dataset.codingSideToggle ?? "gear")`;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				const reviewer = await subagent(w, w.deployFix, "reviewer", folder);
				const main = await browser.evaluate<readonly string[]>(offered);
				assert.ok(main.includes("pi.files.pane"), `Files among them: ${JSON.stringify(main)}`);
				// Main's area: Files open beside (or over, on a phone) its transcript.
				await browser.click('[data-coding-side-toggle="pi.files.pane"]');
				await browser.wait(`location.pathname.endsWith("/-/~side/pi.files.pane")`);
				await browser.wait(`${pressed} === "true"`);
				// The subagent's view: one header, its breadcrumb, its location; the same items; its own area, Files shut.
				await w.page.open(host.address(w, `/-/~c/${reviewer}`));
				await browser.wait(shown(`${host.root} [data-subagent-title="${reviewer}"]`));
				assert.equal(
					await browser.evaluate(`document.querySelectorAll("${host.root} [data-coding-session-header]").length`),
					1,
					"one header",
				);
				assert.deepEqual(await browser.evaluate<readonly string[]>(offered), main, "the same header items");
				await browser.wait(`${pressed} === "false"`);
				// Files there opens at its folder, in its own area: one step.
				const before = (await browser.history()).index;
				await browser.click('[data-coding-side-toggle="pi.files.pane"]');
				await browser.wait(`location.pathname.endsWith("/-/~c/${reviewer}/~side/pi.files.pane")`);
				assert.equal((await browser.history()).index, before + 1, "one step");
				await browser.wait(shown(`[data-files-path=${JSON.stringify(folder)}]`));
				await browser.screenshot(`${SHOTS}/subagents-files-${viewport.phone ? "phone" : "desktop"}.png`);
				// Back: its transcript, its Files still open in its area.
				await browser.back();
				await browser.wait(`location.pathname.endsWith("/-/~c/${reviewer}")`);
				await browser.wait(`${pressed} === "true"`);
				// ‹ to main: main's area as it was, Files open there.
				await browser.click(`${host.root} [data-subagent-back]`);
				await browser.wait(`document.querySelector("${host.root} [data-subagent-title]") === null`);
				await browser.wait(`${pressed} === "true"`);
				// Main's Files closed; a reload of the subagent's view shows its own area again, Files open.
				await browser.click('[data-coding-side-toggle="pi.files.pane"]');
				await browser.wait(`${pressed} === "false"`);
				await w.page.open(host.address(w, `/-/~c/${reviewer}`));
				await browser.wait(shown(`${host.root} [data-subagent-title="${reviewer}"]`));
				await browser.wait(`${pressed} === "true"`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
				await rm(folder, { recursive: true, force: true });
			}
		});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		for (const scheme of ["light", "dark"] as const)
			it(`a pill's content starts at its padding: a working one's mark, an idle one's name (${viewport.phone ? "phone" : "desktop"}, ${scheme})`, async () => {
				const w = await codingWorld(viewport, scheme, "owner", [ANSWER]);
				try {
					const { browser } = w.page;
					const host = HOSTS[1]!;
					await w.page.open(host.address(w, ""));
					await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
					await crowd(w, w.deployFix, 3, 1);
					await browser.wait(`document.querySelectorAll("[data-subagents-chip]").length === 3`);
					await browser.wait(
						`document.querySelector('[data-subagents-chip-state="busy"] [data-session-mark="working"]') !== null`,
					);
					const insets = await browser.evaluate<{ state: string; inset: number; padding: number }[]>(
						`[...document.querySelectorAll("[data-subagents-chip]")].map((chip) => {
							const box = chip.getBoundingClientRect();
							const first = chip.firstElementChild.getBoundingClientRect();
							return { state: chip.dataset.subagentsChipState, inset: first.left - box.left, padding: Number.parseFloat(getComputedStyle(chip).paddingInlineStart) };
						})`,
					);
					for (const { state, inset, padding } of insets)
						assert.ok(
							Math.abs(inset - padding) <= 1,
							`${state}: content at the padding: ${JSON.stringify(insets)}`,
						);
					assert.equal(
						await browser.evaluate(
							`document.querySelectorAll('[data-subagents-chip-state="idle"] [data-session-mark]').length`,
						),
						0,
						"an idle pill has no mark, no empty slot",
					);
					await browser.screenshot(
						`${SHOTS}/subagents-pills-${viewport.phone ? "phone" : "desktop"}-${scheme}.png`,
					);
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`scales to 40 subagents: running chips on one line, the list ordered, filtered and scrolling above the composer (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const host = HOSTS[1]!;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				const made = await crowd(w, w.deployFix, 40, 12);
				// A pill per subagent, the working ones first.
				await browser.wait(`document.querySelectorAll("[data-subagents-chip]").length === 40`);
				await browser.wait(
					`[...document.querySelectorAll("[data-subagents-chip]")].slice(0, 12).every((c) => c.dataset.subagentsChipState === "busy")`,
				);
				// One line, in the composer's column: no taller than a chip's line, its start the composer's.
				const line = await browser.evaluate<{ bar: number; chip: number; left: number; field: number }>(`(() => {
					const bar = document.querySelector("[data-subagents-bar]").getBoundingClientRect();
					const chip = document.querySelector("[data-subagents-chip]").getBoundingClientRect();
					const field = document.querySelector("${host.root} [data-composer]").getBoundingClientRect();
					return { bar: bar.height, chip: chip.height, left: chip.left, field: field.left };
				})()`);
				assert.ok(line.bar <= line.chip + 8, `one line: ${JSON.stringify(line)}`);
				assert.ok(Math.abs(line.left - line.field) <= 24, `in the composer's column: ${JSON.stringify(line)}`);
				if (viewport.phone) {
					// The pills scroll sideways; no "+N".
					assert.ok(
						await browser.evaluate(
							`(() => { const c = document.querySelector("[data-subagents-chips]"); return c.scrollWidth > c.clientWidth; })()`,
						),
						"the chips scroll",
					);
					assert.equal(await browser.evaluate(`document.querySelector("[data-subagents-hidden]")`), null);
				} else {
					// The pills that fit, then "+N" for the rest: every subagent counted once.
					await browser.wait(`document.querySelector("[data-subagents-hidden]") !== null`);
					const { shown: visible, more } = await browser.evaluate<{ shown: number; more: number }>(`({
						shown: [...document.querySelectorAll("[data-subagents-chip]")].filter((c) => !c.hasAttribute("data-cut")).length,
						more: Number(document.querySelector("[data-subagents-hidden]").dataset.subagentsHidden),
					})`);
					assert.ok(visible > 0, "some pills shown");
					assert.equal(visible + more, 40, "the rest as +N");
				}
				await browser.screenshot(`${SHOTS}/subagents-crowd-bar-${viewport.phone ? "phone" : "desktop"}.png`);
				// A chip opens its subagent.
				const first = await browser.evaluate<string>(
					`document.querySelector("[data-subagents-chip]").dataset.subagentsChip`,
				);
				await browser.click(`[data-subagents-chip="${first}"]`);
				await browser.wait(`location.pathname.endsWith("/-/~c/${made[Number(first.slice(-2)) - 1]}")`);
				await browser.back();
				// No list on a phone: its pills scroll, and "+N" never shows.
				if (viewport.phone) {
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
					return;
				}
				// The list ("+N"): Main, the running ones newest first, then the rest.
				await browser.wait(shown("[data-subagents-hidden]"));
				await browser.click("[data-subagents-hidden]");
				await browser.wait(shown("[data-subagents-list] [data-subagents-filter]"));
				const order = await browser.evaluate<readonly string[]>(
					`[...document.querySelectorAll("[data-subagents-list] [data-subagents-rows] [data-subagents-row]")].map((r) => r.dataset.subagentsRow)`,
				);
				const name = (at: number) => `agent-${String(at).padStart(2, "0")}`;
				const running = Array.from({ length: 12 }, (_, at) => name(12 - at));
				const idle = Array.from({ length: 28 }, (_, at) => name(40 - at));
				assert.deepEqual(order, ["main", ...running, ...idle]);
				// Its rows scroll on their own, above the composer, never over it.
				const box = await browser.evaluate<{ scrolls: boolean; bottom: number; composer: number }>(`(() => {
					const rows = document.querySelector("[data-subagents-list] [data-subagents-rows]");
					const list = document.querySelector("[data-subagents-list]").getBoundingClientRect();
					const composer = document.querySelector("${host.root} [data-composer]").getBoundingClientRect();
					return { scrolls: rows.scrollHeight > rows.clientHeight, bottom: list.bottom, composer: composer.top };
				})()`);
				assert.ok(box.scrolls, "the rows scroll");
				assert.ok(box.bottom <= box.composer, `above the composer: ${JSON.stringify(box)}`);
				await browser.screenshot(`${SHOTS}/subagents-crowd-list-${viewport.phone ? "phone" : "desktop"}.png`);
				// The filter: by name.
				await browser.click("[data-subagents-list] [data-subagents-filter]");
				await browser.call("Input.insertText", { text: "agent-3" });
				await browser.wait(
					`[...document.querySelectorAll("[data-subagents-list] [data-subagents-rows] [data-subagents-row]")].map((r) => r.dataset.subagentsRow).join() === "main,agent-39,agent-38,agent-37,agent-36,agent-35,agent-34,agent-33,agent-32,agent-31,agent-30"`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

	for (const host of HOSTS)
		for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
			it(`a report's sender opens its subagent, archived too (${host.name}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
				try {
					const { browser } = w.page;
					await w.page.open(host.address(w, ""));
					await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
					const reviewer = await subagent(w, w.deployFix, "reviewer");
					const sender = `${host.root} [data-transcript-sender-open="${reviewer}"]`;
					await browser.wait(shown(sender));
					const before = (await browser.history()).index;
					await browser.click(sender);
					await browser.wait(`location.pathname.endsWith("/-/~c/${reviewer}")`);
					await browser.wait(shown(`${host.root} [data-subagent-title="${reviewer}"]`));
					assert.equal((await browser.history()).index, before + 1, "one step");
					await browser.back();
					await browser.wait(`document.querySelector("${host.root} [data-subagent-title]") === null`);
					// Archived: it opens all the same, its composer saying a send restores it.
					await archive(w, w.deployFix, reviewer);
					await browser.wait(`document.querySelector("${host.root} [data-subagents-bar]") === null`);
					// The transcript grew where the bar went: the sender line moves until it settles.
					await browser.settled(sender);
					await browser.click(sender);
					await browser.wait(shown(`${host.root} [data-subagent-title="${reviewer}"]`));
					await browser.wait(
						`document.querySelector("${host.root} [data-composer-state]")?.textContent.includes("Sending restores this subagent")`,
					);
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`a report is Markdown in its bubble, cut at about four lines; no long word widens the transcript (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const host = HOSTS[1]!;
				// No break opportunity in it but where `overflow-wrap` makes one.
				const long = `/home/badlogic/${"folder".repeat(12)}/${"name".repeat(15)}.ts`;
				// How far the transcript, or anything around it up to the page, scrolls sideways.
				const wide = `(() => { let most = 0; for (let e = document.querySelector("${host.root} [data-transcript-scroller]"); e !== null; e = e.parentElement) most = Math.max(most, e.scrollWidth - e.clientWidth); return most; })()`;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				// The main conversation alone: a person's message and an answer, each with a long word.
				await w.page.server.host.root(async (ctx) => {
					const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
					const anna: InputAuthor = { kind: "person", person: w.page.as.person, name: "Anna" };
					await writer.input({ text: `Look at ${long} please`, author: anna }, ctx);
					await writer.answer({ text: `- read \`${long}\`\n- ran \`bash\`, \`read\`, \`edit\`` }, ctx);
				}, context);
				await browser.wait(`document.querySelector("${host.root} [data-transcript-answer]") !== null`);
				await frames(browser, 5);
				assert.equal(await browser.evaluate<number>(wide), 0, "no sideways scroll without subagents");
				// A subagent's long report: Markdown, cut at about four lines with Show more.
				await w.page.server.host.root(async (ctx) => {
					const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
					const author: InputAuthor = {
						kind: "subagent",
						conversation: ROOT_CONVERSATION,
						name: "helper",
						outcome: "answered",
					};
					const lines = Array.from({ length: 12 }, (_, at) => `- **Step ${at + 1}:** checked \`${long}\``);
					await writer.input({ text: `**Working directory:** \`${long}\`\n\n${lines.join("\n")}`, author }, ctx);
				}, context);
				const output = `document.querySelector("${host.root} [data-transcript-agent-output]")`;
				await browser.wait(`${output}?.dataset.truncated !== undefined`);
				const cut = await browser.evaluate<{ height: number; line: number; bold: boolean; raw: boolean }>(`(() => {
					const text = ${output};
					return {
						height: text.getBoundingClientRect().height,
						line: Number.parseFloat(getComputedStyle(text).lineHeight),
						bold: text.querySelector("strong") !== null,
						raw: text.textContent.includes("**"),
					};
				})()`);
				assert.ok(cut.height <= cut.line * 4.5, `about four lines: ${JSON.stringify(cut)}`);
				assert.ok(cut.bold && !cut.raw, "Markdown, not its marks");
				await frames(browser, 5);
				assert.equal(await browser.evaluate<number>(wide), 0, "no sideways scroll with a report");
				await browser.screenshot(`${SHOTS}/subagents-report-cut-${viewport.phone ? "phone" : "desktop"}.png`);
				// Show more: the whole report, still no sideways scroll.
				await browser.click(`${host.root} [data-transcript-agent-output] + * button`);
				await browser.wait(`${output}.dataset.expanded !== undefined`);
				await frames(browser, 5);
				assert.equal(await browser.evaluate<number>(wide), 0, "no sideways scroll, shown whole");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

	for (const host of HOSTS)
		for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
			it(`a subagent's spawn renders no row of the main transcript again (${host.name}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
				try {
					const { browser } = w.page;
					// Each request answers the script's entry at its count of answers so far: the helper (none yet) answers its
					// task; main (two answers before) spawns it, then says so, then takes its report.
					const provider = await testModelProvider(
						w.page.server,
						{
							workspace: w.pi,
							by: await owner(w.page.server, context),
							script: [
								"The logs are clean.",
								"ok",
								callAnswer("subagent", { action: "spawn", name: "helper", task: "Check the logs" }),
								"Started helper.",
								"Noted.",
							],
						},
						context,
					);
					await w.page.server.host.root(async (ctx) => {
						const store = await ctx.get(AgentStore, {});
						const [row] = (await store.agents.ofSession.page({ session: w.deployFix }, 1, ctx)).items;
						const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
						await store.setModel({ agentThing: row!.agentThing, model }, ctx);
					}, context);
					await beforeLoad(browser, COUNT_RENDERS);
					await answer(w, w.deployFix, 1000);
					await answer(w, w.deployFix, 2000);
					await w.page.open(host.address(w, ""));
					await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("An answer at 2000.")`,
					);
					await frames(browser, 10);
					const before: readonly string[] = await browser.evaluate(
						`[...document.querySelectorAll("${host.root} [data-row-key]")].map((e) => e.dataset.rowKey)`,
					);
					await browser.evaluate("(window.rowRenders = {}, window.rowUpdates = {})");
					await browser.click(`${host.root} [data-message]`);
					await browser.call("Input.insertText", { text: "Spawn a helper" });
					await browser.click(`${host.root} [data-composer-send]`);
					await browser.wait(`document.querySelector('[data-subagents-chip="helper"]') !== null`);
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("Noted.")`,
					);
					await frames(browser, 10);
					// The bar came without moving the transcript off its end.
					assert.ok(
						await browser.evaluate(
							`(() => { const s = document.querySelector("${host.root} [data-transcript-scroller]"); return s.scrollHeight - s.clientHeight - s.scrollTop <= 4; })()`,
						),
						"still at the end",
					);
					const renders = await browser.evaluate<Record<string, number>>("window.rowRenders");
					const again = Object.keys(renders).filter((key) => before.includes(key));
					assert.deepEqual(again, [], `rows rendered again: ${JSON.stringify(renders)}`);
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

	for (const host of HOSTS)
		it(`a call's card opens the conversation it resolved, though a later subagent took its name: a spawn's, a send's (${host.name})`, async () => {
			const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				// Each request answers the script's entry at its count of answers so far: each helper (none yet) answers its
				// task, the first one a message too; main (two answers before) spawns helper, says so, takes its report, sends
				// it more, takes that report, then spawns another helper the same way.
				const provider = await testModelProvider(
					w.page.server,
					{
						workspace: w.pi,
						by: await owner(w.page.server, context),
						script: [
							"The logs are clean.",
							"Done more.",
							callAnswer("subagent", { action: "spawn", name: "helper", task: "Check the logs" }),
							"Started helper.",
							"Noted.",
							callAnswer("subagent", { action: "send", to: "helper", message: "Check the config too" }),
							"Sent.",
							"Noted more.",
							callAnswer("subagent", { action: "spawn", name: "helper", task: "Check the logs again" }),
							"Started another.",
							"Noted again.",
						],
					},
					context,
				);
				await w.page.server.host.root(async (ctx) => {
					const store = await ctx.get(AgentStore, {});
					const [row] = (await store.agents.ofSession.page({ session: w.deployFix }, 1, ctx)).items;
					const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
					await store.setModel({ agentThing: row!.agentThing, model }, ctx);
				}, context);
				/** The conversations named helper (archived ones too). */
				const helpers = () =>
					w.page.server.host.root(async (ctx) => {
						const store = await ctx.get(AgentStore, {});
						const [row] = (await store.agents.ofSession.page({ session: w.deployFix }, 1, ctx)).items;
						const rows = (await store.settings.ofAgentThing.page({ agentThing: row!.agentThing }, 50, ctx)).items;
						return rows.filter(({ name }) => name === "helper").map(({ conversation }) => conversation);
					}, context);
				await answer(w, w.deployFix, 1000);
				await answer(w, w.deployFix, 2000);
				await w.page.open(host.address(w, ""));
				const ask = async (text: string, said: string) => {
					await browser.click(`${host.root} [data-message]`);
					await browser.call("Input.insertText", { text });
					await browser.click(`${host.root} [data-composer-send]`);
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("${said}")`,
					);
				};
				await ask("Spawn a helper", "Noted.");
				await ask("Send the helper more", "Noted more.");
				const [first] = await helpers();
				await archive(w, w.deployFix, first!);
				await ask("Spawn another helper", "Noted again.");
				const second = (await helpers()).find((conversation) => conversation !== first)!;
				// The send's turn's activity and the second spawn's opened (a turn's activity row is keyed after the input that
				// began it): each call's card is a row of its own, with its words, naming helper.
				const card = (words: string) =>
					`[...document.querySelectorAll('${host.root} [data-subagent-card-open="helper"]')].find((e) => e.closest("[data-row-key]")?.textContent.includes("${words}"))`;
				const activity = (asked: string) =>
					`document.querySelector('${host.root} [data-row-key="act:' + [...document.querySelectorAll('${host.root} [data-row-key^="e:"]')].find((e) => e.textContent.includes("${asked}"))?.dataset.rowKey + '"] [data-transcript-activity]')`;
				for (const [asked, words] of [
					["Send the helper more", "Messaged helper"],
					["Spawn another helper", "Started subagent helper"],
				] as const) {
					await browser.wait(`${activity(asked)} !== null`);
					await browser.evaluate(`(${activity(asked)}.click(), true)`);
					await browser.wait(`${card(words)} !== undefined`);
				}
				const opened = async (words: string, conversation: string) => {
					await browser.evaluate(`(${card(words)}.click(), true)`);
					await browser.wait(`location.pathname.endsWith("~c/${conversation}")`);
				};
				await opened("Messaged helper", first!);
				await browser.back();
				await browser.wait(`${card("Started subagent helper")} !== undefined`);
				await opened("Started subagent helper", second);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

	for (const host of HOSTS)
		it(`only the main conversation's answers mark the session read, never a subagent's (${host.name})`, async () => {
			const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				await answer(w, w.deployFix, 1000);
				await readMarkIs(w, 1000);
				const reviewer = await subagent(w, w.deployFix, "reviewer");
				// The subagent's newer answer, shown in its transcript.
				await answer(w, w.deployFix, 5000, reviewer);
				await w.page.open(host.address(w, `/-/~c/${reviewer}`));
				await browser.wait(
					`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("An answer at 5000.")`,
				);
				// Back on the main conversation, its next answer is the mark: had the subagent's been written, the mark
				// (which only rises) would have stayed at 5000.
				await browser.back();
				await browser.wait(`document.querySelector("${host.root} [data-subagent-title]") === null`);
				await answer(w, w.deployFix, 2000);
				await readMarkIs(w, 2000);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
});
