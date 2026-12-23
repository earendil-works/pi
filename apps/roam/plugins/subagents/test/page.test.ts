// The subagents on the page (target §9 "Subagents"; ERNDL-1428) in a browser, in the coding app's frame: the summary
// above the composer, starting where its field starts (the counts, one subagent by its name, the working mark) and its
// list (a popover above it at every width, capped at about nine rows: by group, running first, newest activity, a
// filter past eight), a row of it opening its subagent's tab beside the main transcript (one history step: Back returns
// to the transcript); its report in the main transcript a message under its sender line, its words as Markdown cut at
// about four lines, no word widening a phone's column; the main agent's message to it plain in its tab, as written; its
// composer names it; a spawn renders no row of the main transcript again; a call's result opens the conversation it
// resolved; only the main conversation's answers mark the session read. In a component test (`page.component.test.tsx`,
// ERNDL-1768): the phone's runs, a report's sender opening its subagent, the session's own view opening none. What a
// subagent's row and tab say in its states: `states.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until, Workspace } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	owner,
	PHONE,
	ROOT_CONVERSATION,
	SHOTS,
	testModelProvider,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { beforeLoad, COUNT_RENDERS, frames } from "../../../test/transcript-page.ts";
import { type SubagentAction, subagentTool } from "../names.ts";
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

/** The model's answer running a script that calls subagent tool `action` with `args` (they are called from scripts). */
function scripted(action: SubagentAction, args: Record<string, string | boolean>) {
	return callAnswer("codemode", { code: `return await tools.${subagentTool(action)}(${JSON.stringify(args)});` });
}

describe("subagents on the page", { skip: BROWSER_SKIP }, () => {
	// The phone's runs are in the component test (`page.component.test.tsx`), as is a report's sender opening its subagent.
	it("lists them, opens one in its tab and back, shows their reports (the coding app's frame, desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser } = w.page;
			const host = HOSTS[1]!;
			await w.page.open(host.address(w, ""));
			await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
			const reviewer = await subagent(w, w.deployFix, "reviewer");
			// The summary: one subagent at rest (once its start settled) by its name alone.
			await browser.wait(
				`document.querySelector("${host.root} [data-subagents-summary]")?.dataset.subagentsSummaryState === "resting"`,
			);
			assert.equal(
				await browser.evaluate<string>(
					`document.querySelector("${host.root} [data-subagents-summary]").textContent`,
				),
				"reviewer",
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
			await browser.screenshot(`${SHOTS}/subagents-report-frame-desktop.png`);
			// The summary opens the list, no step; its row opens the subagent's tab, one step.
			const before = (await browser.history()).index;
			await browser.click(`${host.root} [data-subagents-summary]`);
			await browser.wait(shown('[data-subagents-list] [data-subagents-row="reviewer"]'));
			await browser.click('[data-subagents-list] [data-subagents-row="reviewer"] button');
			await browser.wait(`location.pathname.endsWith("/-/~side/pi.subagents.pane/${reviewer}")`);
			const pane = `[data-subagents-pane="${reviewer}"]`;
			await browser.wait(
				`document.querySelector('${pane} [data-transcript]')?.textContent.includes("Found 3 issues in auth.ts.")`,
			);
			await browser.screenshot(`${SHOTS}/subagents-tab-frame-desktop.png`);
			assert.ok(
				await browser.evaluate(
					`document.querySelector('${pane} [data-composer]').outerHTML.includes("Message reviewer…")`,
				),
				"its composer names it",
			);
			// The main agent's message to it: its instructions, as written (not agent output).
			await browser.wait(
				`document.querySelector('${pane} [data-transcript]')?.textContent.includes("Review the diff in auth.ts")`,
			);
			assert.equal(
				await browser.evaluate(`document.querySelector('${pane} [data-transcript-agent-output]') === null`),
				true,
				"its instructions, as written",
			);
			assert.equal((await browser.history()).index, before + 1);
			// Back: the transcript again.
			await browser.back();
			await browser.wait(`!location.pathname.includes("~side")`);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		for (const scheme of ["light", "dark"] as const)
			it(`the summary counts them, its mark first at its padding; its list groups them (${viewport.phone ? "phone" : "desktop"}, ${scheme})`, async () => {
				const w = await codingWorld(viewport, scheme, "owner", [ANSWER]);
				try {
					const { browser } = w.page;
					const host = HOSTS[1]!;
					await w.page.open(host.address(w, ""));
					await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
					await crowd(w, w.deployFix, 3, 1);
					const summary = `${host.root} [data-subagents-summary]`;
					// Starting agents count as running until their worker reports them: wait for the count, not just the mark.
					await browser.wait(
						`document.querySelector("${summary}")?.getAttribute("aria-label") === "Subagents: 1 running"`,
					);
					assert.equal(
						await browser.evaluate(`document.querySelector("${summary}").dataset.subagentsSummaryState`),
						"running",
					);
					assert.ok(
						await browser.evaluate(`document.querySelector("${summary} [data-working]") !== null`),
						"its mark says one works",
					);
					const inset = await browser.evaluate<{ inset: number; padding: number }>(`(() => {
						const chip = document.querySelector("${summary}");
						const first = chip.firstElementChild.getBoundingClientRect();
						return { inset: first.left - chip.getBoundingClientRect().left, padding: Number.parseFloat(getComputedStyle(chip).paddingInlineStart) };
					})()`);
					assert.ok(
						Math.abs(inset.inset - inset.padding) <= 1,
						`its mark at the padding: ${JSON.stringify(inset)}`,
					);
					await browser.screenshot(
						`${SHOTS}/subagents-summary-${viewport.phone ? "phone" : "desktop"}-${scheme}.png`,
					);
					// Its list: running, then done, each under its heading; over the conversation at every width (as the model
					// picker's), which keeps its place.
					const composerTop = `document.querySelector("${host.root} [data-composer]").getBoundingClientRect().top`;
					const before = await browser.evaluate<number>(composerTop);
					await browser.click(summary);
					await browser.wait(shown("[data-subagents-list] [data-subagents-row]"));
					const groups = await browser.evaluate<readonly string[]>(
						`[...document.querySelectorAll("[data-subagents-list] [data-subagents-group]")].map((g) => g.dataset.subagentsGroup + ":" + g.querySelectorAll("[data-subagents-row]").length)`,
					);
					assert.deepEqual(groups, ["running:1", "done:2"]);
					assert.equal(await browser.evaluate<number>(composerTop), before, "nothing moved");
					assert.ok(await browser.evaluate(`document.querySelector("${summary}") !== null`), "the chip stays");
					await browser.screenshot(
						`${SHOTS}/subagents-list-${viewport.phone ? "phone" : "desktop"}-${scheme}.png`,
					);
					// A row hovered: its actions (Open in full view in the coding app's frame, Archive) in its time's place.
					if (!viewport.phone) {
						const row = await browser.box('[data-subagents-list] [data-subagents-row="agent-02"]');
						await browser.call("Input.dispatchMouseEvent", {
							type: "mouseMoved",
							x: row.x + row.width / 2,
							y: row.y + row.height / 2,
						});
						await browser.screenshot(`${SHOTS}/subagents-list-hover-${scheme}.png`);
					}
					assert.deepEqual(browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

	// The desktop's popover (`usePopup`, as the model picker's): no step of its own; Escape and a press outside close it,
	// the focus back on the summary.
	it("the popover is no step; Escape and a press outside close it, the focus back on the summary (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser } = w.page;
			const host = HOSTS[1]!;
			await w.page.open(host.address(w, ""));
			await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
			await crowd(w, w.deployFix, 2, 1);
			const summary = `${host.root} [data-subagents-summary]`;
			await browser.wait(shown(summary));
			const before = (await browser.history()).index;
			const focused = `document.activeElement === document.querySelector("${summary}")`;
			for (const close of ["Escape", "outside"] as const) {
				await browser.click(summary);
				await browser.wait(shown("[data-subagents-list]"));
				assert.equal((await browser.history()).index, before, `no step (${close})`);
				if (close === "Escape")
					await browser.call("Input.dispatchKeyEvent", {
						type: "keyDown",
						key: "Escape",
						code: "Escape",
						windowsVirtualKeyCode: 27,
					});
				else await browser.click(`${host.root} [data-transcript]`);
				await browser.wait(`document.querySelector("[data-subagents-list]") === null`);
				if (close === "Escape") await browser.wait(focused);
			}
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`scales to 40 subagents: one summary line, the list ordered, filtered and scrolling above the composer (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const host = HOSTS[1]!;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				const made = await crowd(w, w.deployFix, 40, 12);
				const summary = `${host.root} [data-subagents-summary]`;
				await browser.wait(
					`document.querySelector("${summary}")?.getAttribute("aria-label") === "Subagents: 12 running"`,
				);
				// One line, in the composer's column: no taller than a chip, its start the composer's.
				const line = await browser.evaluate<{ bar: number; chip: number; left: number; field: number }>(`(() => {
					const bar = document.querySelector("[data-subagents-bar]").getBoundingClientRect();
					const chip = document.querySelector("${summary}").getBoundingClientRect();
					const field = document.querySelector("${host.root} [data-composer]").getBoundingClientRect();
					return { bar: bar.height, chip: chip.height, left: chip.left, field: field.left };
				})()`);
				assert.ok(line.bar <= line.chip + 1, `one line: ${JSON.stringify(line)}`);
				assert.ok(Math.abs(line.left - line.field) <= 24, `in the composer's column: ${JSON.stringify(line)}`);
				await browser.screenshot(`${SHOTS}/subagents-crowd-bar-${viewport.phone ? "phone" : "desktop"}.png`);
				// The list: the running ones newest first, then the rest, past eight under a filter.
				await browser.click(summary);
				await browser.wait(shown("[data-subagents-list] [data-subagents-filter]"));
				const order = await browser.evaluate<readonly string[]>(
					`[...document.querySelectorAll("[data-subagents-list] [data-subagents-rows] [data-subagents-row]")].map((r) => r.dataset.subagentsRow)`,
				);
				const name = (at: number) => `agent-${String(at).padStart(2, "0")}`;
				const running = Array.from({ length: 12 }, (_, at) => name(12 - at));
				const idle = Array.from({ length: 28 }, (_, at) => name(40 - at));
				assert.deepEqual(order, [...running, ...idle]);
				// Its rows scroll; the popover above the composer, never over it, at most about nine rows high (a finger's
				// height each, 3rem).
				const box = await browser.evaluate<{ scrolls: boolean; bottom: number; composer: number }>(`(() => {
					const rows = document.querySelector("[data-subagents-list] [data-subagents-rows]");
					const list = document.querySelector("[data-subagents-list]").getBoundingClientRect();
					const composer = document.querySelector("${host.root} [data-composer]").getBoundingClientRect();
					// The rows' own scroller on a desktop, the sheet's on a phone.
					let scroller = rows;
					while (scroller !== null && !(scroller.scrollHeight > scroller.clientHeight && getComputedStyle(scroller).overflowY !== "visible")) scroller = scroller.parentElement;
					return { scrolls: scroller !== null, bottom: list.bottom, composer: composer.top };
				})()`);
				assert.ok(box.scrolls, "the rows scroll");
				assert.ok(box.bottom <= box.composer, `above the composer: ${JSON.stringify(box)}`);
				const height = await browser.evaluate<number>(
					`document.querySelector("[data-subagents-list]").getBoundingClientRect().height`,
				);
				assert.ok(height <= 9 * 48 + 1, `capped: ${height}`);
				await browser.screenshot(`${SHOTS}/subagents-crowd-list-${viewport.phone ? "phone" : "desktop"}.png`);
				// The filter: by name.
				await browser.click("[data-subagents-list] [data-subagents-filter]");
				await browser.call("Input.insertText", { text: "agent-3" });
				await browser.wait(
					`[...document.querySelectorAll("[data-subagents-list] [data-subagents-rows] [data-subagents-row]")].map((r) => r.dataset.subagentsRow).join() === "agent-39,agent-38,agent-37,agent-36,agent-35,agent-34,agent-33,agent-32,agent-31,agent-30"`,
				);
				// A row of the filtered list takes the press once the popover, shorter now, has settled at its new place: in the
				// coding app's frame it opens its subagent's tab beside the main transcript.
				await browser.settled("[data-subagents-list]");
				await browser.click('[data-subagents-list] [data-subagents-row="agent-39"] button');
				await browser.wait(`location.pathname.endsWith("/-/~side/pi.subagents.pane/${made[38]}")`);
				await browser.wait(shown(`${host.root} [data-subagents-pane="${made[38]}"]`));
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

	// One run per host: the renders are the same at both widths (the bar's line differs, not the rows).
	for (const host of [HOSTS[1]!])
		for (const viewport of [DESKTOP] as const)
			it(`a subagent's spawn renders no row of the main transcript again (${host.name}, ${viewport.phone ? "phone" : "desktop"})`, async () => {
				const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
				try {
					const { browser } = w.page;
					// Each request answers the script's entry at its count of answers so far: the helper (none yet) answers its
					// task; main (two answers before) spawns it, then says "Noted.". The helper's report reaches main within that
					// turn (the script's result and the report in one request) or after it (a turn of its own, "Noted." again):
					// either way the transcript ends on "Noted." after the report.
					const provider = await testModelProvider(
						w.page.server,
						{
							workspace: w.pi,
							by: await owner(w.page.server, context),
							script: [
								"The logs are clean.",
								"ok",
								scripted("spawn", { name: "helper", task: "Check the logs" }),
								"Noted.",
								"Noted.",
							],
						},
						context,
					);
					const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
					await asAgents(
						w.page.server.host,
						w.deployFix,
						(agent, ctx) => agent.setModel!({ model }, ctx),
						context,
					);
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
					await browser.wait(`document.querySelector("${host.root} [data-subagents-summary]") !== null`);
					await browser.wait(
						`document.querySelector("${host.root} [data-transcript-agent-output]") !== null && [...document.querySelectorAll("${host.root} [data-row-key]")].at(-1)?.textContent.includes("Noted.")`,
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

	// A run of the model making the calls; the component run (`page.component.test.tsx`) seeds them.
	for (const host of [HOSTS[1]!])
		it(`a spawn's card opens the conversation it resolved, though a later subagent took its name (${host.name})`, async () => {
			const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				// Each request answers the script's entry at its count of answers so far: each helper (none yet) answers its
				// task, the first one a message too; main (two answers before) spawns helper and says so, sends it more and
				// says so, then spawns another helper the same way. Each script waits for the helper's answer (`wait`), so
				// no report comes as a message: a report would reach main within its turn or after it, as it races, and
				// shift the answers' count.
				const provider = await testModelProvider(
					w.page.server,
					{
						workspace: w.pi,
						by: await owner(w.page.server, context),
						script: [
							"The logs are clean.",
							"Done more.",
							scripted("spawn", { name: "helper", task: "Check the logs", wait: true }),
							"Started helper.",
							scripted("send", { to: "helper", message: "Check the config too", wait: true }),
							"Sent.",
							scripted("spawn", { name: "helper", task: "Check the logs again", wait: true }),
							"Started another.",
						],
					},
					context,
				);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				await asAgents(w.page.server.host, w.deployFix, (agent, ctx) => agent.setModel!({ model }, ctx), context);
				/** The conversations named helper (archived ones too). */
				const helpers = () =>
					asAgents(
						w.page.server.host,
						w.deployFix,
						async (agent, ctx) =>
							(await until(agent.settings, () => true, ctx)).rows
								.filter(({ name }) => name === "helper")
								.map(({ conversation }) => conversation),
						context,
					);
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
				await ask("Spawn a helper", "Started helper.");
				await ask("Send the helper more", "Sent.");
				const [first] = await helpers();
				await archive(w, w.deployFix, first!);
				await ask("Spawn another helper", "Started another.");
				const second = (await helpers()).find((conversation) => conversation !== first)!;
				// Each spawn is a row of its own, its card the subagent it resolved (the send names helper in the run's line
				// alone): the first card after the input that began its turn.
				const card = (asked: string) =>
					`(() => { const input = [...document.querySelectorAll('${host.root} [data-row-key^="e:"]')].find((e) => e.textContent.includes("${asked}")); return input === undefined ? undefined : [...document.querySelectorAll('${host.root} [data-subagent-card-open="helper"]')].find((e) => input.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING); })()`;
				for (const asked of ["Spawn a helper", "Spawn another helper"])
					await browser.wait(`${card(asked)} !== undefined`);
				await browser.screenshot(`${SHOTS}/subagents-call-results.png`);
				const opened = async (asked: string, conversation: string) => {
					await browser.evaluate(`(${card(asked)}.click(), true)`);
					await browser.wait(`location.pathname.endsWith("~side/pi.subagents.pane/${conversation}")`);
				};
				await opened("Spawn a helper", first!);
				await browser.back();
				await browser.wait(`${card("Spawn another helper")} !== undefined`);
				await opened("Spawn another helper", second);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

	for (const host of [HOSTS[1]!])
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
				await w.page.open(host.address(w, `/-/~side/pi.subagents.pane/${reviewer}`));
				await browser.wait(
					`document.querySelector('[data-subagents-pane="${reviewer}"] [data-transcript]')?.textContent.includes("An answer at 5000.")`,
				);
				// Back on the main conversation, its next answer is the mark: had the subagent's been written, the mark
				// (which only rises) would have stayed at 5000.
				await browser.back();
				await browser.wait(`!location.pathname.includes("~side")`);
				await answer(w, w.deployFix, 2000);
				await readMarkIs(w, 2000);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
});
