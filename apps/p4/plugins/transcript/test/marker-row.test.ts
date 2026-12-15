// An agent handoff in Chromium: the committed note is selectable and wraps inside the transcript at both widths.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { pathTo } from "../../../test/page-tools.ts";
import { SessionView } from "../contract.ts";

const NOTE = `Goal: fix the build.\n\nNext: check ${"segment".repeat(36)} and rerun it.`;
const MARKER = "[data-transcript-marker=handoff]";
const NOTEBODY = "[data-transcript-handoff-text]";

describe("the handoff marker on a page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`shows a selectable note without sideways scrolling on ${viewport.phone ? "a phone" : "a desktop"}`, async () => {
			const page = await openPage({ plugins: [TEST_MODEL_PROVIDER], viewport, as: owner }, context);
			try {
				const { browser, server } = page;
				const store = await thingsStore(server.host, context);
				const provider = await testModelProvider(
					server,
					{
						workspace: store.pi,
						by: page.as,
						// The faux provider selects by the number of answers in context, zero again after the handoff.
						script: ["Ready.", callAnswer("history_handoff", { text: NOTE })],
					},
					context,
				);
				const session = await store.makeWorkspace(
					{
						workspace: store.pi,
						kind: SessionWorkspace.name,
						name: "Build fix",
						input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
						by: { kind: "person", person: page.as.person },
					},
					context,
				);
				const send = async (text: string) => {
					await browser.type("[data-message]", text);
					await browser.click("[data-composer-send]");
				};
				await page.open(pathTo([store.pi, session], `?view=${SessionView}`));
				await send("Get ready to fix the build.");
				await browser.wait(
					`document.querySelector("[data-transcript-answer=final]")?.textContent.includes("Ready.")`,
				);
				await send("Hand off your work.");
				await browser.wait(`document.querySelector("${NOTEBODY}")?.checkVisibility({ visibilityProperty: true })`);
				assert.equal(await browser.text(MARKER), "Context handed off");
				assert.deepEqual(
					await browser.evaluate(`(() => {
						const note = document.querySelector("${NOTEBODY}");
						const scroller = document.querySelector("[data-transcript-scroller]");
						return {
							text: note.textContent,
							selectable: getComputedStyle(note).userSelect,
							overflow: Math.max(note.scrollWidth - note.clientWidth, scroller.scrollWidth - scroller.clientWidth),
						};
					})()`),
					{ text: NOTE, selectable: "text", overflow: 0 },
				);
				await browser.wait(
					`[...document.querySelectorAll("[data-transcript-activity]")].some((line) => line.textContent.includes("Context handoff"))`,
				);
				await browser.leave();
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
