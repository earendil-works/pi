// Every state a sign-in shows, in a browser at both widths (`sign-in-form.tsx`), over the flows probe's scripted flow
// in place of GitHub Copilot's (`test/plugins/flows-probe`, a `CredentialFlows` entry): a browser login's address and
// its question, a wrong code ending the attempt with a failure the form doesn't know (said as a failed sign-in, the flow's
// own words kept below as its detail) and Try again, the right one done; a device
// code with its progress, waiting; an API key's masked question. Nothing scrolls sideways at 360 px.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, pageWorld } from "@earendil-works/p4/v1/testing";

const KIND = "pi.providers.github-copilot";

/** Whether the make step or the page scrolls sideways. */
const SIDEWAYS =
	"document.querySelector('[data-things-make-step]').scrollWidth > document.querySelector('[data-things-make-step]').clientWidth || document.documentElement.scrollWidth > innerWidth";

describe("a sign-in's states", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [{ width: 360, height: 800, phone: true }, DESKTOP]) {
		it(`shows each step of a sign-in, an unknown failure with the flow's words as its detail (${viewport.width}px)`, async () => {
			const w = await pageWorld({ viewport, plugins: ["test/plugins/things-probe", "test/plugins/flows-probe"] });
			const b = w.page.browser;
			const pick = async (method: string) => {
				await w.probe("add");
				// The dialog still opening, or growing as its list comes, moves the field: typed into once the list shows and
				// the field is still.
				await w.shows("[data-things-make-choices]");
				await b.settled("[data-things-add-query]");
				await b.type("[data-things-add-query]", "copilot");
				// The list narrowed to the one kind before its row is pressed (rows move as it narrows).
				await b.wait(
					`[...document.querySelectorAll("[data-things-make]")].map((row) => row.dataset.thingsMake).join() === "${KIND}"`,
				);
				await b.settled(`[data-things-make="${KIND}"]`);
				await b.click(`[data-things-make="${KIND}"]`);
				await w.shows(`[data-providers-method-item="${method}"]`);
				await b.click(`[data-providers-method-item="${method}"]`);
			};
			try {
				await pick("browser");
				await w.shows("[data-providers-prompt]");
				assert.equal(await b.evaluate(SIDEWAYS), false, "the browser login's question fits");
				await b.type("[data-providers-prompt]", "bad");
				await b.click("[data-providers-submit]");
				await w.shows("[data-providers-retry]");
				assert.equal(await b.text("[data-things-make-step] [data-error-line]"), "The sign-in failed.");
				assert.equal(await b.text("[data-things-make-step] [data-providers-detail]"), "That code was wrong.");
				await b.click("[data-providers-retry]");
				await w.shows("[data-providers-prompt]");
				await b.type("[data-providers-prompt]", "good");
				await b.click("[data-providers-submit]");
				await w.shows("[data-providers-done]");
				await pick("device");
				await w.shows("[data-providers-device-code]");
				assert.equal(await b.text("[data-providers-device-code]"), "7F3A-K9QD");
				assert.match(await b.text("[data-things-make-step]"), /Waiting for you to confirm on GitHub/);
				assert.equal(await b.evaluate(SIDEWAYS), false, "the device code fits");
				await pick("key");
				await w.shows(`[data-providers-prompt="secret"]`);
				await b.type("[data-providers-prompt]", "sk-test-1234567890");
				assert.equal(await b.evaluate(`document.querySelector("[data-providers-prompt]").type`), "password");
				assert.deepEqual(b.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
