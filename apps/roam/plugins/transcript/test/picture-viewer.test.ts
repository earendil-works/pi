// The transcript's picture viewer (`picture-viewer.tsx`, `rows/images.tsx`, `picture-urls.ts`) on a page, at a
// phone's width and a desktop's, on a message of five pictures the probe writes (`test/plugins/transcript-probe`): a
// picture opens the viewer only once every picture of its message settled, so the viewer steps through all five, also
// those whose bytes came late; and the open viewer keeps its pictures' URLs while the list lets their row go, releasing
// them once it closes. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Reference, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type PageWorld,
	PHONE,
	pageWorld,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { gateFrames, releaseFrames } from "../../../test/page-tools.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { loadAll } from "../../../test/transcript-page.ts";

/** The probe plugin: its page shows a session's conversation. */
const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));

/** A picture of the message that opens the viewer, once pressable. */
const CELL = "[data-transcript-images] button";

/** Whether the viewer shows. */
const SHOWN = `document.querySelector("[data-transcript-viewer]")?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** The viewer's words: its count among them ("2 of 5"). */
const VIEWER_TEXT = `document.querySelector("[data-transcript-viewer]").textContent`;

/** A page world on the probe's page showing a session of its own, every URL the page releases kept in `window.revoked`. */
async function pictures(viewport: Viewport) {
	const w = await pageWorld({ plugins: [PROBE], viewport });
	const { page } = w;
	await w.recordFrames();
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `window.revoked = []; const revoke = URL.revokeObjectURL.bind(URL); URL.revokeObjectURL = (url) => { window.revoked.push(url); revoke(url); };`,
	});
	const session = sessionOf(
		await w.store((store, ctx) =>
			store.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: w.team,
					name: "Pictures",
					input: {},
					by: { kind: "plugin", plugin: ids.plugin("test.maker") },
				},
				ctx,
			),
		),
	);
	const writer = (write: (probe: Reference<typeof TranscriptProbe>) => Promise<unknown>) =>
		page.server.host.root(async (ctx) => write(await ctx.get(TranscriptProbe, { session })), context);
	const say = (text: string, images?: number) =>
		writer((probe) =>
			probe.say({ from: { kind: "person", person: page.as.person, name: page.as.name }, text, images }, context),
		);
	const open = async () => {
		await page.open(`/probe?session=${session}&composer=0`);
		await w.shows("[data-transcript-scroller]");
	};
	await open();
	return { w, say, writer, open };
}

/** Presses → in the viewer. */
async function next(w: PageWorld): Promise<void> {
	for (const type of ["rawKeyDown", "keyUp"] as const)
		await w.page.browser.call("Input.dispatchKeyEvent", {
			type,
			key: "ArrowRight",
			code: "ArrowRight",
			windowsVirtualKeyCode: 39,
		});
}

for (const viewport of [PHONE, DESKTOP]) {
	describe(`the picture viewer at ${viewport.phone ? 400 : 1300} px`, { skip: BROWSER_SKIP }, () => {
		// Astra must 2: a press snapshot only the pictures loaded then, so the late ones were never reachable.
		it("opens once every picture of the message settled, and steps through all of them, the late ones too", async () => {
			const { w, say } = await pictures(viewport);
			const { page } = w;
			try {
				// The second picture's bytes and every later ask held back.
				await gateFrames(page, '"part":2');
				await say("five", 5);
				await page.browser.wait(
					`window.gate.held.length > 0 && document.querySelectorAll('[data-transcript-image="loaded"]').length === 1`,
				);
				assert.equal(
					await page.browser.evaluate(`document.querySelectorAll(${JSON.stringify(CELL)}).length`),
					0,
					"nothing opens while a picture still loads",
				);
				await releaseFrames(page);
				await page.browser.wait(`document.querySelectorAll(${JSON.stringify(CELL)}).length === 4`);
				await page.browser.click(CELL);
				await page.browser.wait(SHOWN);
				await page.browser.wait(`${VIEWER_TEXT}.includes("1 of 5")`);
				for (const at of [2, 3, 4, 5]) {
					await next(w);
					await page.browser.wait(`${VIEWER_TEXT}.includes("${at} of 5")`);
				}
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra must 3: the list letting the opener's row go released the open viewer's URLs.
		it("keeps the open viewer's pictures while the list lets their row go, and releases them once it closes", async () => {
			const { w, say, writer, open } = await pictures(viewport);
			const { page } = w;
			try {
				// The message, then more rows after it than the list keeps drawn at its end (`KEEP_ROWS` in
				// `list/plain-list.tsx`), the page opened anew on them.
				await say("five", 5);
				await writer((probe) =>
					probe.seed(
						{ from: { kind: "person", person: page.as.person, name: page.as.name }, count: 2000 },
						context,
					),
				);
				await open();
				await loadAll(page.browser);
				await page.browser.evaluate(`document.querySelector(${JSON.stringify(CELL)}).scrollIntoView()`);
				await page.browser.wait(`document.querySelectorAll(${JSON.stringify(CELL)}).length === 4`);
				const src = await page.browser.evaluate<string>(`document.querySelector('${CELL} img').src`);
				await page.browser.click(CELL);
				await page.browser.wait(SHOWN);
				const released = () => page.browser.evaluate<boolean>(`window.revoked.includes(${JSON.stringify(src)})`);
				// The reader back at the end (the viewer covers the list: a wheel turn down and a scroll by script), at rest
				// there: the oldest rows leave, the message's among them.
				await page.browser.evaluate(`(() => {
					const scroller = document.querySelector("[data-transcript-scroller]");
					scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
					scroller.scrollTop = scroller.scrollHeight;
				})()`);
				await page.browser.wait(`document.querySelector(${JSON.stringify(CELL)}) === null`);
				assert.equal(await page.browser.evaluate(SHOWN), true, "the viewer still open");
				assert.equal(await released(), false, "its picture's URL kept");
				await page.browser.back();
				await page.browser.wait(`!(${SHOWN})`);
				await page.browser.wait(`window.revoked.includes(${JSON.stringify(src)})`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
