// An agent handoff in Chromium: the step and the marker appear, but not the note for the model.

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

const NOTE = "Next: check the build configuration.";
const MARKER = "[data-transcript-marker=handoff]";

describe("the handoff marker on a page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`marks the handoff without showing the note on ${viewport.phone ? "a phone" : "a desktop"}`, async () => {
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
						script: ["Ready.", callAnswer("handoff", { text: NOTE })],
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
				await browser.wait(
					`document.querySelector("${MARKER}")?.checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
				);
				assert.equal(await browser.text(MARKER), "Context handed off");
				assert.ok(!(await browser.text("[data-transcript-scroller]")).includes(NOTE));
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
