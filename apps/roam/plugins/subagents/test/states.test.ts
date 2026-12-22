// What a subagent's row and tab say in its states (target §9 "Subagents"; ERNDL-1428) in a browser: with every
// subagent archived there is no summary, and its tab's composer shows its model (no loading skeleton) and says a send
// restores it; one its worker never reported is among the running ones of the summary's list, with no time; the main
// agent's instructions stay plain (not agent output) in its tab after main moved. On page stand-ins (`states.stand-ins.test.tsx`, ERNDL-1768): the phone's run of main
// moved, and both runs of every subagent archived but its model (the providers' model lists aren't served there).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { ANSWER, archive, crowd, HOSTS, shown, subagent } from "./page-world.ts";

describe("a subagent's states on the page", { skip: BROWSER_SKIP }, () => {
	// One run, for its model shown: the rest of both runs is on page stand-ins.
	for (const viewport of [DESKTOP] as const)
		it(`with every subagent archived there is no summary; its tab's composer says a send restores it (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const root = HOSTS[1]!.root;
				await w.page.open(HOSTS[1]!.address(w, ""));
				await browser.wait(`document.querySelector("${root} [data-composer]") !== null`);
				const reviewer = await subagent(w, w.deployFix, "reviewer");
				await browser.wait(shown(`${root} [data-subagents-bar]`));
				await archive(w, w.deployFix, reviewer);
				// Only archived ones left: no summary.
				await browser.wait(`document.querySelector("${root} [data-subagents-bar]") === null`);
				await w.page.open(HOSTS[1]!.address(w, `/-/~side/pi.subagents.pane/${reviewer}`));
				const pane = `[data-subagents-pane="${reviewer}"]`;
				const inPane = (selector: string) => `document.querySelector(${JSON.stringify(`${pane} ${selector}`)})`;
				await browser.wait(
					`${inPane("[data-composer-state]")}?.textContent.includes("This subagent is archived. Sending a message restores it.")`,
				);
				// Its model and thinking are shown, never the pickers' loading skeletons.
				await browser.wait(
					`${inPane("[data-composer] [data-providers-picker]")} !== null && ${inPane("[data-composer] [data-providers-picker='loading']")} === null`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	it("a subagent its worker never reported is running, with no time (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser } = w.page;
			const host = HOSTS[1]!;
			await w.page.open(host.address(w, ""));
			await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
			await w.page.server.host.root(async (ctx) => {
				const conversation = await (await ctx.get(TranscriptAnswer, { session: w.deployFix })).branch({}, ctx);
				await asAgents(
					w.page.server.host,
					w.deployFix,
					(agent, actx) => agent.addAgent!({ conversation, name: "fresh" }, actx),
					ctx,
				);
			}, context);
			// Among others answered, it is running before its worker reported it.
			await crowd(w, w.deployFix, 3, 0);
			await browser.wait(shown(`${host.root} [data-subagents-summary]`));
			await browser.click(`${host.root} [data-subagents-summary]`);
			await browser.wait(shown(`[data-subagents-list] [data-subagents-row="fresh"]`));
			const words = await browser.evaluate(
				`document.querySelector('[data-subagents-list] [data-subagents-row="fresh"]').textContent`,
			);
			assert.doesNotMatch(String(words), /\d/, "no time");
			assert.equal(
				await browser.evaluate(
					`document.querySelector('[data-subagents-list] [data-subagents-row="fresh"]').closest("[data-subagents-group]").dataset.subagentsGroup`,
				),
				"running",
			);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	// The phone's run is on page stand-ins.
	for (const viewport of [DESKTOP] as const)
		it(`the main agent's instructions stay as written once main moved (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const host = HOSTS[1]!;
				await w.page.open(host.address(w, ""));
				await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
				const reviewer = await subagent(w, w.deployFix, "reviewer");
				await w.page.server.host.root(async (ctx) => {
					const branch = await (await ctx.get(TranscriptAnswer, { session: w.deployFix })).branch({}, ctx);
					await asAgents(
						w.page.server.host,
						w.deployFix,
						(agent, actx) => agent.setMain!({ conversation: branch }, actx),
						ctx,
					);
				}, context);
				await w.page.open(host.address(w, `/-/~side/pi.subagents.pane/${reviewer}`));
				const pane = `[data-subagents-pane="${reviewer}"]`;
				await browser.wait(
					`document.querySelector('${pane} [data-transcript]')?.textContent.includes("Review the diff in auth.ts")`,
				);
				assert.equal(
					await browser.evaluate(`document.querySelector('${pane} [data-transcript-agent-output]') === null`),
					true,
					"written by the main agent of then: as written",
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
});
