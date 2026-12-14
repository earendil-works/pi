// A page stand-in case that stops in a Testing Library wait (`test/timed-out.test.ts` runs this file under a
// `node --import @earendil-works/p4/v1/testing/page --test` of its own).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/p4/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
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

it("stops in a wait after its page's first render threw", { timeout: 1_000 }, async (t) => {
	const page = await pageStandIns({}, BACKGROUND_CONTEXT);
	t.after(() => page.close(BACKGROUND_CONTEXT));
	page.render(<Thrower />);
	await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));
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
	console.error("button failed:", button);
	await waitFor(() => assert.ok(document.querySelector("[data-never]") !== null, "never drawn"));
});

it("runs after a case whose page reported a rendered element", () => {
	assert.ok(true);
});

describe("a page opened before each case", () => {
	let page: PageStandIns;
	beforeEach(async () => {
		page = await pageStandIns({}, BACKGROUND_CONTEXT);
	});
	afterEach(() => page.close(BACKGROUND_CONTEXT));

	it("stops in a wait after the render it asked threw", { timeout: 1_000 }, async () => {
		page.render(<Thrower />);
		await page.screen.findByText("never drawn");
	});
});

/** A component whose render throws. */
function Thrower(): never {
	throw new Error("the render threw");
}
