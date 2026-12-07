// A session's tab in Super Admin scrolls its transcript (Mario: "i can't scroll in the session view in the super admin
// app"): the session's own view fills the tab's body, so the transcript's scroller is no taller than the tab and a
// conversation longer than it scrolls inside it, the composer kept in view under it, on a desktop and on a phone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type SessionId, SessionWorkspace, sessionOf } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";
import { loadAll } from "../../transcript/test/page-tools.ts";
import { adminPage, shows } from "./admin-page.ts";

/** A test plugin that writes an answer into a session. */
const ANSWER = fileURLToPath(new URL("../../../test/plugins/transcript-answer/", import.meta.url));

/** The transcript's scroller in the tab. */
const SCROLLER = `document.querySelector("[data-admin-tab-view] [data-transcript-scroller]")`;

describe("a session's tab in Super Admin", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`scrolls a transcript taller than the tab (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await adminPage("anna", { viewport, plugins: [ANSWER] }, async (page, world, writes) => {
				const workspace = await writes.store((store, ctx) =>
					store.makeWorkspace(
						{
							kind: SessionWorkspace.name,
							workspace: world.p3,
							name: "Long talk",
							input: {},
							by: { kind: "plugin", plugin: ids.plugin("test.maker") },
						},
						ctx,
					),
				);
				const session: SessionId = sessionOf(workspace);
				const text = (n: number) =>
					Array.from({ length: 8 }, (_, line) => `Answer ${n}, line ${line}.`).join("\n\n");
				for (let n = 0; n < 12; n++)
					await page.server.host.root(
						async (ctx) => (await ctx.get(TranscriptAnswer, { session })).answer({ text: text(n) }, ctx),
						context,
					);
				await page.open(`/-/w.${workspace}~v.p4.transcript.session?app=p4.admin.app`);
				await shows(page, "[data-admin-tab-view] [data-transcript-session] [data-composer]");
				await page.browser.wait(`${SCROLLER}?.textContent.includes("Answer 11, line 7.")`);
				// The scroller is the tab's height, not the conversation's: it scrolls, and the composer shows under it.
				const box = await page.browser.evaluate<{
					client: number;
					height: number;
					composer: number;
					inner: number;
				}>(
					`(() => {
						const s = ${SCROLLER};
						const composer = document.querySelector("[data-admin-tab-view] [data-composer]");
						return {
							client: s.clientHeight,
							height: s.scrollHeight,
							composer: composer.getBoundingClientRect().bottom,
							inner: window.innerHeight,
						};
					})()`,
				);
				assert.ok(box.height > box.client, `the scroller holds more than it shows: ${JSON.stringify(box)}`);
				assert.ok(box.composer <= box.inner, `the composer shows in the viewport: ${JSON.stringify(box)}`);
				// A reader's wheel turn leaves the end; the list scrolls up to the conversation's start.
				await loadAll(page.browser);
				await page.browser.evaluate(`${SCROLLER}.scrollTop = 0`);
				await page.browser.wait(`${SCROLLER}.textContent.includes("Answer 0, line 0.")`);
			});
		});
	}
});
