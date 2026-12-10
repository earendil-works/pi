// What a subagent's row and header say in its states (target §9 "Subagents"; ERNDL-1428): with every subagent
// archived there is no bar; its composer shows its model (no loading skeleton) and says a send restores it (at both
// widths); its view's Files opens at its folder; one its worker
// never reported says starting, with no time; the main agent's instructions stay plain (not agent output) in its transcript after
// main moved (at both widths).

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { codingWorld } from "../../coding/test/world.ts";
import { AgentStore } from "../../sessions/store.ts";
import { ANSWER, archive, crowd, HOSTS, shown, subagent } from "./page-world.ts";

describe("a subagent's states on the page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
		it(`with every subagent archived there is no bar; its composer says a send restores it (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await codingWorld(viewport, "light", "owner", [ANSWER]);
			try {
				const { browser } = w.page;
				const root = HOSTS[0]!.root;
				await w.page.open(HOSTS[0]!.address(w, ""));
				await browser.wait(`document.querySelector("${root} [data-composer]") !== null`);
				const reviewer = await subagent(w, w.deployFix, "reviewer");
				await browser.wait(shown(`${root} [data-subagents-bar]`));
				await archive(w, w.deployFix, reviewer);
				// Only archived ones left: no bar (the agents restore one when a person asks).
				await browser.wait(`document.querySelector("${root} [data-subagents-bar]") === null`);
				await w.page.open(HOSTS[0]!.address(w, `/-/~c/${reviewer}`));
				await browser.wait(shown(`${root} [data-subagent-title="${reviewer}"]`));
				await browser.wait(
					`document.querySelector("${root} [data-composer-state]")?.textContent.includes("Sending restores this subagent")`,
				);
				// Its model and thinking are shown, never the pickers' loading skeletons.
				await browser.wait(
					`document.querySelector("${root} [data-composer] [data-providers-picker]") !== null && document.querySelector("${root} [data-composer] [data-providers-picker='loading']") === null`,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	it("a subagent its worker never reported says starting, with no time (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		try {
			const { browser } = w.page;
			const host = HOSTS[1]!;
			await w.page.open(host.address(w, ""));
			await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
			await w.page.server.host.root(async (ctx) => {
				const conversation = await (await ctx.get(TranscriptAnswer, { session: w.deployFix })).branch({}, ctx);
				const store = await ctx.get(AgentStore, {});
				const [row] = (await store.agents.ofSession.page({ session: w.deployFix }, 1, ctx)).items;
				await store.addAgent({ agentThing: row!.agentThing, agent: { conversation, name: "fresh" } }, ctx);
			}, context);
			// Enough others that it is under "+N" (never reported, it sorts last), which opens the list.
			await crowd(w, w.deployFix, 30, 0);
			await browser.wait(shown(`${host.root} [data-subagents-hidden]`));
			await browser.click(`${host.root} [data-subagents-hidden]`);
			await browser.wait(shown(`[data-subagents-list] [data-subagents-row="fresh"]`));
			const words = await browser.evaluate(
				`document.querySelector('[data-subagents-list] [data-subagents-row="fresh"]').textContent`,
			);
			assert.match(String(words), /starting/, "starting, before its worker reported it");
			assert.doesNotMatch(String(words), /answered|\d+d/, "no answer, no time");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("an archived subagent's view opens Files at its folder, still known (desktop)", async () => {
		const w = await codingWorld(DESKTOP, "light", "owner", [ANSWER]);
		const folder = await mkdtemp(join(tmpdir(), "p4-subagent-"));
		try {
			const { browser } = w.page;
			const host = HOSTS[1]!;
			await w.page.open(host.address(w, ""));
			await browser.wait(`document.querySelector("${host.root} [data-composer]") !== null`);
			const reviewer = await subagent(w, w.deployFix, "filed", folder);
			await archive(w, w.deployFix, reviewer);
			await w.page.open(host.address(w, `/-/~c/${reviewer}`));
			await browser.wait(
				`document.querySelector("${host.root} [data-composer-state]")?.textContent.includes("Sending restores")`,
			);
			await browser.click('[data-coding-side-toggle="pi.files.pane"]');
			await browser.wait(shown(`[data-files-path=${JSON.stringify(folder)}]`));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
			await rm(folder, { recursive: true, force: true });
		}
	});

	for (const viewport of [DESKTOP, PHONE] as const satisfies readonly Viewport[])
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
					const store = await ctx.get(AgentStore, {});
					const [row] = (await store.agents.ofSession.page({ session: w.deployFix }, 1, ctx)).items;
					await store.setMain({ agentThing: row!.agentThing, conversation: branch }, ctx);
				}, context);
				await w.page.open(host.address(w, `/-/~c/${reviewer}`));
				await browser.wait(
					`document.querySelector("${host.root} [data-transcript]")?.textContent.includes("Review the diff in auth.ts")`,
				);
				assert.equal(
					await browser.evaluate(`document.querySelector("${host.root} [data-transcript-agent-output]") === null`),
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
