// Every state a sign-in shows, in a browser at both widths (`sign-in-form.tsx`), over the flows probe's scripted flow
// in place of GitHub Copilot's (`test/plugins/flows-probe`, a `CredentialFlows` entry), each method started by its
// press: a browser login's address with its pasted code under "Doesn't work?", a wrong code ending the attempt with the
// flow's own words and Try again, the right one done; a device code (step 1, its address step 2) with its progress,
// waiting; an API key's masked question. Nothing scrolls sideways at 360 px. A failure of the flow's own words
// (`failures: "own"`) stays as it wrote it, also where pi-ai's table has the same words.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type PageWorld, pageWorld } from "@earendil-works/p4/v1/testing";

const KIND = "pi.providers.github-copilot";

/** Whether the make step or the page scrolls sideways. */
const SIDEWAYS =
	"document.querySelector('[data-things-make-step]').scrollWidth > document.querySelector('[data-things-make-step]').clientWidth || document.documentElement.scrollWidth > innerWidth";

/** The flows probe's make step, its method `method` picked and started by its press. */
async function pickMethod(w: PageWorld, method: string): Promise<void> {
	const b = w.page.browser;
	await w.probe("add");
	// The dialog still opening, or growing as its list comes, moves the field: typed into once the list shows and the
	// field is still.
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
	await b.settled("[data-providers-start]");
	await b.click("[data-providers-start]");
}

/** Pastes `code` as the flow's pasted code, under "Doesn't work?". */
async function paste(w: PageWorld, code: string): Promise<void> {
	const b = w.page.browser;
	await w.shows("[data-providers-doesnt-work]");
	await b.settled("[data-providers-doesnt-work]");
	await b.click("[data-providers-doesnt-work]");
	await w.shows("[data-providers-doesnt-work-ways] [data-providers-prompt]");
	await b.settled("[data-providers-doesnt-work-ways] [data-providers-prompt]");
	await b.type("[data-providers-doesnt-work-ways] [data-providers-prompt]", code);
	await b.click("[data-providers-doesnt-work-ways] [data-providers-submit]");
}

describe("a sign-in's states", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [{ width: 360, height: 800, phone: true }, DESKTOP]) {
		it(`shows each step of a sign-in, a failure in the flow's words (${viewport.width}px)`, async () => {
			const w = await pageWorld({ viewport, plugins: ["test/plugins/things-probe", "test/plugins/flows-probe"] });
			const b = w.page.browser;
			const pick = (method: string) => pickMethod(w, method);
			try {
				await pick("browser");
				await w.shows("[data-providers-open]");
				assert.equal(await b.evaluate(SIDEWAYS), false, "the browser login's address fits");
				await paste(w, "bad");
				await w.shows("[data-providers-retry]");
				assert.equal(await b.text("[data-things-make-step] [data-error-line]"), "That code was wrong.");
				assert.equal(await b.evaluate(`document.querySelector("[data-providers-detail]")`), null);
				await b.click("[data-providers-retry]");
				await w.shows("[data-providers-open]");
				await paste(w, "good");
				await b.settled("[data-things-make-go]:enabled");
				assert.equal(await b.text("[data-added]"), "");
				await b.click("[data-things-make-go]");
				// The probe finishes with an empty credential: Auth accepts it but Providers must refuse it.
				await w.shows("[data-things-make-step] [data-error-line]");
				assert.equal(await b.text("[data-added]"), "");
				await w.shows("[data-providers-start]");
				await pick("device");
				await w.shows("[data-providers-device-code]");
				assert.equal(await b.text("[data-providers-device-code]"), "7F3A-K9QD");
				// Numbered as they came: the code step 1, the address it is entered at step 2.
				assert.match(
					await b.evaluate<string>(
						`document.querySelector("[data-providers-device-code]").closest("li").textContent`,
					),
					/^1/,
				);
				assert.match(await b.text("[data-providers-verify]"), /^2/);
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

describe("a flow's own failure", { skip: BROWSER_SKIP }, () => {
	it("keeps the flow's words even where pi-ai's table has the same ones, and Try again asks again (Astra)", async () => {
		const w = await pageWorld({
			viewport: DESKTOP,
			plugins: ["test/plugins/things-probe", "test/plugins/flows-probe"],
		});
		const b = w.page.browser;
		try {
			await pickMethod(w, "browser");
			// The probe's own "Login cancelled" (`failures: "own"`), pi-ai's "Login cancelled" word for word.
			await paste(w, "cancel");
			await w.shows(`[data-providers-retry="choose"]`);
			assert.equal(await b.text("[data-things-make-step] [data-error-line]"), "Login cancelled");
			assert.equal(await b.evaluate(`document.querySelector("[data-providers-other-way]")`), null);
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});
});
