// The start screen's send handed over to the session it made (`start-composer.tsx`, the transcript's
// `handed-sends.tsx`) in a page (`test/coding-page.tsx`), the session made and its message taken by the real server
// (a test's model answering): the session opens as soon as it is made, the message shown in its transcript while
// its submit is out, and gone once it was answered; a refused first message comes back into the session's composer with
// why; a message the session's composer sends meanwhile goes once the first one's submit answered. Files handed over with it: `start-attach.test.ts`
// (a browser), `plugins/files/test/attach.test.tsx`.

// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { modelProvider } from "../../../test/component-world.node.ts";
import { here, present } from "../../../test/world-page.tsx";

/** The start screen's field and its Send. */
const FIELD = "[data-coding-start-composer] [data-message]";
const SEND = "[data-coding-start-composer] [data-composer-send]";

/** The made session's frame, its composer's field and its Send. */
const FRAME = "[data-coding-session]";
const SESSION_FIELD = `${FRAME} [data-composer] [data-message]`;
const SESSION_SEND = `${FRAME} [data-composer] [data-composer-send]`;

/** The coding app's start screen at p3, a model reaching every session. */
async function opened(): Promise<ComponentPage> {
	const { page } = await codingPage({ viewport: DESKTOP, conversations: true }, async ({ pi, p3, person }) => {
		await modelProvider(pi, person, "Faux");
		return { address: at([pi, p3]) };
	});
	return page;
}

/** The submits the page made, their said words. */
const submits = (page: ComponentPage) =>
	page.calls.log.filter((call) => call.method === "submit").map((call) => JSON.stringify(call.args));

/** Writes `text` into the field `selector` finds and sends it with the Send `send` finds. */
async function sendFrom(page: ComponentPage, selector: string, send: string, text: string): Promise<void> {
	const field = await present(selector);
	await page.user.type(field, text);
	await waitFor(() => assert.ok(field.textContent?.includes(text), "the message typed"));
	await page.user.click(await present(`${send}:not([disabled])`));
}

describe("the start screen's send handed over to its session", () => {
	it("opens the session at once, the message in its transcript while its submit is out, gone once answered", async () => {
		const page = await opened();
		await present(FIELD);
		await page.loaded();
		const submit = page.calls.hold(AgentConversation, "submit");
		await sendFrom(page, FIELD, SEND, "Tidy the build");
		const handed = await present(FRAME);
		assert.ok(here().includes(handed.dataset.codingSession!), "its address");
		await waitFor(() => assert.match(handed.textContent ?? "", /Tidy the build/, "the message shown in the session"));
		assert.match(handed.textContent ?? "", /Sending…/, "said to be on its way");
		await submit.made;
		assert.equal(submits(page).length, 1, "submitted");
		assert.match(submits(page)[0]!, /Tidy the build/);
		submit.release();
		await waitFor(() => assert.ok(!(document.querySelector(FRAME)?.textContent ?? "").includes("Sending…"), "gone"));
	});

	it("puts a refused first message back into the session's composer, with why", async () => {
		const page = await opened();
		await present(FIELD);
		await page.loaded();
		page.calls.refuse(AgentConversation, "submit", invalid("args", "The model is busy."));
		await sendFrom(page, FIELD, SEND, "Tidy the build");
		const field = await present(SESSION_FIELD);
		await waitFor(() => assert.match(field.textContent ?? "", /Tidy the build/, "back in the session's composer"));
		const notice = await present(`${FRAME} [data-composer] [data-notice="negative"]`);
		assert.match(notice.textContent ?? "", /The model is busy/);
	});

	it("sends a message of the session's composer after the first one", async () => {
		const page = await opened();
		await present(FIELD);
		await page.loaded();
		const first = page.calls.hold(AgentConversation, "submit");
		await sendFrom(page, FIELD, SEND, "Tidy the build");
		await first.made;
		await sendFrom(page, SESSION_FIELD, SESSION_SEND, "And the tests");
		// The second waits until the first one's submit answered: they never race for the worker.
		await waitFor(() => assert.ok(!document.querySelector(SESSION_FIELD)?.textContent?.includes("And the tests")));
		await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
		assert.equal(submits(page).length, 1, "the second waits");
		first.release();
		await waitFor(() => assert.equal(submits(page).length, 2, "the second submitted"));
		assert.match(submits(page)[0]!, /Tidy the build/);
		assert.match(submits(page)[1]!, /And the tests/);
	});
});
