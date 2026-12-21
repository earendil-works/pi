// An earlier page requested under the reader's old grant: the server denies the call, the transcript goes away,
// and on a fresh grant scrolling loads the same page without a Retry.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { gatedFrames, gateFrames, recordFrames, releaseFrames } from "../../../test/page-tools.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { agentThingOf } from "../../../test/sessions-server.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { loadAll, wheel } from "../../../test/transcript-page.ts";

const SCROLLER = `document.querySelector("[data-transcript-scroller]")`;
const NEWEST = `${SCROLLER}?.textContent.includes("Conversation line 128.")`;

it(
	"losing Read during an earlier page lets scrolling resume without Retry on regrant",
	{ skip: BROWSER_SKIP },
	async () => {
		const w = await codingWorld(DESKTOP, "light", "guest", ["test/plugins/transcript-answer"]);
		try {
			const { browser, server } = w.page;
			await server.host.root(async (ctx) => {
				const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
				for (let i = 1; i <= 128; i++)
					await writer.answer({ text: `Conversation line ${i}.`, at: 1_000_000 + i }, ctx);
			}, context);
			const thing = await agentThingOf(server.host, w.deployFix, context);
			const party = { kind: "person", person: w.page.as.person } as const;
			const grant = (role: "none" | "viewer") =>
				w.store((store, ctx) =>
					store.setRole({ workspace: w.deployFix, thing, party, role, source: BY, by: BY }, ctx),
				);
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(NEWEST);
			await gateFrames(w.page, "maxEntry");
			await wheel(browser, -50_000);
			await gatedFrames(w.page);
			await grant("none");
			await browser.wait(`${SCROLLER} === null`);
			await releaseFrames(w.page);
			await browser.wait('document.body.textContent.includes("Not available")');
			await grant("viewer");
			await browser.wait(NEWEST);
			assert.deepEqual(browser.errors, []);
			await loadAll(browser);
			assert.ok(await browser.evaluate(`${SCROLLER}.textContent.includes("Conversation line 1.")`));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await w.close();
		}
	},
);
