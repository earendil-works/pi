// The sign-in form (`sign-in-form.tsx`) in a browser at phone and desktop width, over the redirect probe's flow
// (`test/plugins/redirect-probe`): it offers only the methods its `methods` lists (every method without), and starts
// the person's sign-in over the page's link, so the flow's redirect catcher sends the browser back to the origin Chord
// admitted that link from, the page's own; the browser's return there finishes the form. The person's attempt by a
// method the form doesn't offer is not handed on: the form's own start replaces it. Nothing starts before the press. A
// choice with a default is answered with it, never shown; one without is asked. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import type { Attempt, AttemptId } from "@earendil-works/p4/v1/auth";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { BROWSER_SKIP, DESKTOP, type PageWorld, PHONE, pageWorld, within } from "@earendil-works/p4/v1/testing";
import { PROBE_FLOW } from "../../../test/plugins/redirect-probe/own.ts";
import { OAUTH_CALLBACK_PATH } from "../contract.server.ts";
import { loginForm, PROBE, press } from "./form-page.ts";

/** The page's person's finished sign-in of the probe's `method`, started as server code (as another tab would). */
function startElsewhere(w: PageWorld, method: string): Promise<AttemptId> {
	return w.page.server.host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: w.party.person });
		const attempt = await signIns.start({ flow: PROBE_FLOW, method }, ctx);
		const done = (a: Attempt | null) => a?.attempt === attempt && a.status === "done";
		await until(signIns.attempt, done, within(`the ${method} attempt`, ctx));
		return attempt;
	}, context);
}

/** The page's person's current attempt. */
function current(w: PageWorld): Promise<Attempt | null> {
	return w.page.server.host.root(
		async (ctx) => (await ctx.get(CredentialSignIns, { person: w.party.person })).attempt.value,
		context,
	);
}

describe("the sign-in form", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		it(`offers only the methods it is given, and starts over its link so the browser returns to the page's origin (${viewport.width}px)`, async () => {
			const w = await pageWorld({ plugins: [PROBE], viewport });
			const b = w.page.browser;
			try {
				await w.probe("form", { methods: "loopback,exact" });
				await press(w);
				await w.shows("[data-providers-open]");
				const shown = `[...document.querySelectorAll("[data-providers-method-item]")].map((row) => row.dataset.providersMethodItem)`;
				assert.deepEqual(await b.evaluate(shown), ["loopback", "exact"]);
				const origin = await b.evaluate("location.origin");
				const open = new URL(String(await b.evaluate(`document.querySelector("[data-providers-open]").href`)));
				const redirect = new URL(open.searchParams.get("redirect_uri") ?? "");
				assert.equal(redirect.href, `${origin}${OAUTH_CALLBACK_PATH}`);
				const back = await fetch(`${redirect.href}?state=${open.searchParams.get("state")}&code=from-browser`);
				assert.equal(back.status, 200);
				await w.shows("[data-providers-done]");
				await b.wait(`document.querySelector("[data-probe-done]").textContent !== ""`);
				assert.deepEqual(b.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("hands on no finished attempt by a method it doesn't offer, and replaces it", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		const b = w.page.browser;
		try {
			// Another tab's sign-in by a method this form doesn't offer, finished at once (no catcher for `exact`).
			const elsewhere = await startElsewhere(w, "exact");
			await w.probe("form", { methods: "loopback" });
			await press(w);
			await w.shows("[data-providers-open]");
			assert.equal(await b.evaluate(`document.querySelector("[data-probe-done]").textContent`), "");
			const now = await current(w);
			assert.equal(now?.method, "loopback");
			assert.notEqual(now?.attempt, elsewhere);
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});

	it("starts nothing before the press, then answers a choice's default without showing it", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		const b = w.page.browser;
		try {
			await loginForm(w, "oauth");
			assert.equal(await current(w), null, "nothing started on the form's view");
			await press(w);
			await w.shows("[data-providers-open]");
			assert.equal(await b.evaluate(`document.querySelector("[data-providers-option]")`), null, "no choice shown");
			assert.equal(await b.evaluate(`document.querySelector("[data-providers-prompt]")`), null, "no paste field");
			await w.shows("[data-providers-doesnt-work]");
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});

	it("asks a choice without a default", async () => {
		const w = await pageWorld({ plugins: [PROBE], viewport: DESKTOP });
		const b = w.page.browser;
		try {
			await loginForm(w, "plain");
			await press(w);
			await w.shows(`[data-providers-option="two"]`);
			await b.settled(`[data-providers-option="two"]`);
			await b.click(`[data-providers-option="two"]`);
			await w.shows("[data-providers-done]");
			assert.deepEqual(b.errors, []);
		} finally {
			await w.close();
		}
	});
});
