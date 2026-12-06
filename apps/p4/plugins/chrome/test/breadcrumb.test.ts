// The breadcrumb (`breadcrumb.tsx`) in a browser: the address's path rows from Pi, each workspace the reader is present
// in a button to its address, an inert one (above the reader's presence) named but never a button; while an app draws,
// a crumb at or below the app's root keeps the app and one above it names no choice (the page host picks what draws),
// a global app kept by every crumb; a person's or a thing's page ends with its name; none at home; a deep chain of long
// names truncates each crumb on its own, every one visible and clickable. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { at, chromePage, pathTo } from "./chrome-page.ts";

/** The crumbs' names as the bar shows them, an inert one in parentheses. */
const CRUMBS = `[...document.querySelectorAll("[data-crumbs] [data-crumb], [data-crumbs] [data-crumb-inert], [data-crumbs] [data-crumb-end]")].map((e) => e.hasAttribute("data-crumb-inert") ? "(" + e.textContent + ")" : e.textContent).join(" / ")`;

describe("the breadcrumb", { skip: BROWSER_SKIP }, () => {
	it("is the address's path rows, a present crumb going to its workspace, keeping the app at or below its root", async () => {
		await chromePage("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Child"`);
			await page.browser.click(`[data-crumbs] [data-crumb="${A}"]`);
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App"`);
		});
	});

	it("names no choice above the app's root, and keeps a global app on every crumb", async () => {
		await chromePage("anna", async (page, { pi, A, N, M }) => {
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Nested / Inner"`);
			await page.browser.click(`[data-crumbs] [data-crumb="${N}"]`);
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Nested / Inner"`);
			// Above N, the nested app's root: no choice named, so A's own app draws there.
			await page.browser.click(`[data-crumbs] [data-crumb="${A}"]`);
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.global"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Nested / Inner"`);
			await page.browser.click(`[data-crumbs] [data-crumb="${A}"]`);
			await at(page, pathTo([pi, A], "?app=p4-test-app.global"));
		});
	});

	it("names a guest's inert ancestors as text, never a button", async () => {
		await chromePage("kim", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / (App) / Child"`);
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-crumbs] button[data-crumb-inert]") === null`),
				true,
			);
			assert.equal(
				await page.browser.evaluate(`document.querySelector('[data-crumbs] [data-crumb="${A}"]') === null`),
				true,
			);
		});
	});

	it("ends with a person's or a thing's name, and is hidden at home", async () => {
		await chromePage("anna", async (page, { pi, A }, writes) => {
			const pat = await writes.person("Pat");
			await page.open(pathTo([pi, A], `/p/${pat}?view=@earendil-works/p4-things.person`));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Pat"`);
			const plans = await writes.thing("Plans");
			await page.open(pathTo([pi, A], `/t/${plans}?view=@earendil-works/p4-notes.notes`));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Plans"`);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-crumbs]") === null`), true);
		});
	});

	// Astra, ERNDL-1271 round 2, must 2: the row clipped as a whole, the parent and the owner at 0 px.
	it("truncates each crumb of a deep chain of long names on its own, every crumb visible and clickable", async () => {
		await chromePage("anna", async (page, { pi, A, N, M }, writes) => {
			const long = (word: string) => word.repeat(Math.ceil(151 / word.length)).slice(0, 151);
			await writes.rename(A, long("App"));
			await writes.rename(N, long("Nested"));
			await writes.rename(M, long("Inner"));
			await page.open(pathTo([pi, A, N, M], "?view=p4-test-app.wide"));
			await page.browser.wait(`document.querySelectorAll("[data-crumbs] [data-crumb]").length === 3`);
			const crumbs = await page.browser.evaluate<{ width: number; hit: boolean; text: number }[]>(`(() => {
				const nav = document.querySelector("[data-crumbs]").getBoundingClientRect();
				return [...document.querySelectorAll("[data-crumbs] [data-crumb]")].map((crumb) => {
					const box = crumb.getBoundingClientRect();
					const left = Math.max(box.left, nav.left);
					const right = Math.min(box.right, nav.right);
					const hit = crumb.contains(document.elementFromPoint((left + right) / 2, box.top + box.height / 2));
					return { width: right - left, hit, text: crumb.textContent.length };
				});
			})()`);
			for (const crumb of crumbs) {
				assert.ok(crumb.width > 0 && crumb.hit, JSON.stringify(crumbs));
				assert.equal(crumb.text, 151, "each crumb's name whole");
			}
			assert.equal(await page.browser.evaluate("document.documentElement.scrollWidth === innerWidth"), true);
			await page.browser.click(`[data-crumbs] [data-crumb="${N}"]`);
			await page.browser.wait(`location.pathname === ${JSON.stringify(pathTo([pi, A, N]))}`);
		});
	});
});
