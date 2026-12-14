// A page stand-in case that stops in a Testing Library wait (`test/timed-out.test.ts` runs this file under a
// `node --import @earendil-works/p4/v1/testing/page --test` of its own).

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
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

/** A component whose render throws. */
function Thrower(): never {
	throw new Error("the render threw");
}
