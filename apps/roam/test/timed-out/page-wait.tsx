// A page stand-in case that stops in a Testing Library wait (`test/timed-out.test.ts` runs this file under a
// `node --import @earendil-works/pi-roam/v1/testing/page --test` of its own).

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";

// The timeout is what the test is about: the case begins its wait at once.
it("stops in a page wait", { timeout: 1_000 }, async () => {
	await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));
});

/** A helper of the file waiting for `selector`. */
const shows = (selector: string) => waitFor(() => assert.ok(document.querySelector(selector) !== null, selector));

it("stops in a helper's page wait", { timeout: 1_000 }, async () => {
	await shows("[data-never]");
});

it("stops in a wait after one that answered", { timeout: 1_000 }, async () => {
	await waitFor(() => assert.ok(document.body !== null, "the answered wait"));
	await waitFor(() => assert.ok(document.querySelector("[data-later]") !== null, "the later wait"));
});

it("stops in a wait after its page reported a rendered element", { timeout: 1_000 }, async (t) => {
	const page = await pageStandIns({}, BACKGROUND_CONTEXT);
	t.after(() => page.close(BACKGROUND_CONTEXT));
	page.render(<button type="button">New</button>);
	const button = await page.screen.findByText("New");
	// A `console.error` is no crash: the wait goes on.
	console.error("button failed:", button);
	await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));
});

it("runs after a case whose page reported a rendered element", () => {
	assert.ok(true);
});

it("stops in a wait on a page that reported nothing", { timeout: 1_000 }, async (t) => {
	const page = await pageStandIns({}, BACKGROUND_CONTEXT);
	t.after(() => page.close(BACKGROUND_CONTEXT));
	page.render(<button type="button">New</button>);
	await page.screen.findByText("New");
	await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));
});
