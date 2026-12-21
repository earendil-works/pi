// "Doesn't work?" (`doesnt-work.tsx`) in a browser at phone and desktop width, over the redirect probe's login flow
// (`test/plugins/redirect-probe`): under a sign-in waiting in the browser, it unfolds in place, no history step, and
// takes the address the browser ended on, which finishes the sign-in; the choice's other way, in the person's words
// ("Use a code on another device"), starts it again on the device code, which shows in place. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { BROWSER_SKIP, DESKTOP, type PageWorld, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { LOGIN_FLOW, PROBE_CODE } from "../../../test/plugins/redirect-probe/own.ts";
import { loginForm, PROBE, press } from "./form-page.ts";

/** Presses Sign in on the probe's browser method, then unfolds "Doesn't work?". */
async function unfold(w: PageWorld): Promise<void> {
	const b = w.page.browser;
	await loginForm(w, "oauth");
	// The tab the press opens is the provider tab's to test: none here.
	await b.evaluate(`window.open = () => null`);
	await press(w);
	await w.shows("[data-providers-doesnt-work]");
	await b.settled("[data-providers-doesnt-work]");
	await b.click("[data-providers-doesnt-work]");
	await w.shows("[data-providers-doesnt-work-ways]");
}

describe("Doesn't work?", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		it(`finishes the sign-in with the pasted address (${viewport.width}px)`, async () => {
			const w = await pageWorld({ plugins: [PROBE], viewport });
			const b = w.page.browser;
			try {
				await unfold(w);
				await b.settled("[data-providers-prompt]");
				await b.type("[data-providers-prompt]", "http://localhost:1/callback?code=pasted");
				await b.click("[data-providers-submit]");
				await w.shows("[data-providers-done]");
				assert.equal(await w.gone("[data-providers-doesnt-work-ways]"), true, "folded once taken");
				const done = String(await b.evaluate(`document.querySelector("[data-probe-done]").textContent`));
				const credential = await w.page.server.host.root(async (ctx) => {
					const signIns = await ctx.get(CredentialSignIns, { person: w.party.person });
					// The probe page shows the finished attempt's id.
					return (await signIns.adopt({ attempt: done as AttemptId, flow: LOGIN_FLOW }, ctx)).credential;
				}, context);
				assert.deepEqual(credential, { pasted: "http://localhost:1/callback?code=pasted" });
				assert.deepEqual(b.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it(`switches to the device code by the choice's other way`, async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		const b = w.page.browser;
		try {
			await unfold(w);
			await b.settled(`[data-providers-other="device"]`);
			assert.equal(await b.text(`[data-providers-other="device"]`), "Use a code on another device");
			await b.click(`[data-providers-other="device"]`);
			await w.shows("[data-providers-device-code]");
			assert.equal(await b.text("[data-providers-device-code]"), PROBE_CODE);
			assert.equal(await w.gone("[data-providers-open]"), true, "the browser's address is gone");
			assert.equal(await w.gone("[data-providers-option]"), true, "no choice shown");
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});

	it("unfolds in place on a phone, no history step", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: PHONE });
		const b = w.page.browser;
		try {
			await loginForm(w, "oauth");
			await b.evaluate(`window.open = () => null`);
			await press(w);
			await w.shows("[data-providers-doesnt-work]");
			await b.settled("[data-providers-doesnt-work]");
			const entries = await b.evaluate<number>("history.length");
			await b.click("[data-providers-doesnt-work]");
			await w.shows("[data-providers-doesnt-work-ways]");
			assert.equal(await b.evaluate<number>("history.length"), entries, "no history entry");
			assert.equal(await w.gone("[role='dialog']"), true, "no sheet");
			assert.equal(await w.gone("[data-providers-doesnt-work]"), true, "its button gave way to its ways");
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});
});
