// The person's own page (`me-page.tsx`) in a browser: their name and their sign-ins only, this browser marked with
// Sign out, another ended with End (its row goes live). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { SignIns } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { chromePage } from "./chrome-page.ts";

/** The listed sign-ins' labels. */
const LABELS = `[...document.querySelectorAll("[data-sign-in]")].map((row) => row.querySelector("td").textContent).join(" | ")`;

describe("the person's own page", { skip: BROWSER_SKIP }, () => {
	it("lists their sign-ins, this browser marked, and ends another", async () => {
		await chromePage("anna", async (page) => {
			const phone = await page.server.host.root(async (ctx) => {
				const signIns = await ctx.get(SignIns, {});
				const issue = (person: { id: string; name: string }, label: string) =>
					signIns.issue({ person, provider: "test", subject: person.id, label, kind: "device" }, ctx);
				await issue({ id: "kim", name: "kim" }, "kim's laptop");
				return issue({ id: "anna", name: "anna" }, "anna's phone");
			}, context);
			await page.open("/me");
			await page.browser.wait(`document.querySelector("[data-me] h1")?.textContent === "anna"`);
			await page.browser.wait(`${LABELS} === "browser testThis browser | anna's phoneDevice"`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-sign-in-out]") !== null`), true);
			await page.browser.click(`[data-sign-in-end="${phone.id}"]`);
			await page.browser.wait(`${LABELS} === "browser testThis browser"`);
		});
	});
});
