// The breadcrumb (`breadcrumb.tsx`) in a browser: the address's path rows from Pi, each workspace the reader is present
// in a button to its address, an inert one (above the reader's presence) named but never a button; while an app draws,
// a crumb names the app the move goes to (`appOfMove`: an app picked from the switcher stays, `?pick=` kept; an app
// named by `?app=` hands over to the app the crumb's place picks through Opens with, else stays), one push, Back
// returning, while the switcher's pick keeps the app it names whatever the place opens with; a person's or a thing's
// page ends with its name; none at home; a deep chain of long names truncates each crumb on its own, every one visible
// and clickable. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { at, chromePage, historyMoves, pathTo, personOf, recordHistory } from "./chrome-page.ts";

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

	// ERNDL-1550 (Mario's rule): an app a place opens with hands over to the app the next place opens with; an app picked
	// from the switcher stays until another is picked.
	it("hands an app a place opens with over to the crumb's place's app, keeps a picked one, one push each, Back returning", async () => {
		await chromePage("anna", async (page, tree, writes) => {
			const { pi, A, N, M } = tree;
			// Beside A a plain workspace Anna is in, with a child: nothing on their path opens with an app.
			const plain = await writes.workspace("Plain", pi);
			await writes.role(personOf(tree, "anna"), "editor", { workspace: plain });
			const child = await writes.workspace("Plain child", plain);
			await recordHistory(page);
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Nested / Inner"`);
			const moves = (await historyMoves(page)).length;
			// N is the nested app's root (its Opens with): it stays.
			await page.browser.click(`[data-crumbs] [data-crumb="${N}"]`);
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			// A opens with the test app: the nested app (N's Opens with) hands over to it.
			await page.browser.click(`[data-crumbs] [data-crumb="${A}"]`);
			await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector('[data-app="p4-test-app.app"]') !== null`);
			assert.deepEqual((await historyMoves(page)).slice(moves), ["pushState", "pushState"]);
			await page.browser.back();
			await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
			// The global app picked on M stays, picked, though A opens with the test app.
			await page.open(pathTo([pi, A, N, M], "?pick=p4-test-app.global"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Nested / Inner"`);
			await page.browser.click(`[data-crumbs] [data-crumb="${A}"]`);
			await at(page, pathTo([pi, A], "?pick=p4-test-app.global"));
			// Where nothing on the path opens with an app, the crumb keeps an app named by `?app=`.
			await page.open(pathTo([pi, plain, child], "?app=p4-test-app.global"));
			await page.browser.wait(`${CRUMBS} === "(Pi) / Plain / Plain child"`);
			await page.browser.click(`[data-crumbs] [data-crumb="${plain}"]`);
			await at(page, pathTo([pi, plain], "?app=p4-test-app.global"));
		});
	});

	it("leaves the switcher's pick at a place opening with another app as it is", async () => {
		await chromePage("anna", async (page, { pi, A, N, M }) => {
			await page.open(pathTo([pi, A, N, M], "?app=p4-test-app.nested"));
			await page.browser.wait(`document.querySelector('[data-app="p4-test-app.nested"]') !== null`);
			await page.browser.click("[data-switcher]");
			await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.app"]`);
			await at(page, pathTo([pi, A, N, M], "?pick=p4-test-app.app"));
			// The test app at M, N's Opens with (the nested app) between A's and M: no run naming it reaches M.
			await page.browser.wait(`document.querySelector('[data-app="p4-test-app.app"]')?.dataset.root === ""`);
			// A crumb never ends the pick, N's Opens with between or not.
			await page.browser.click(`[data-crumbs] [data-crumb="${N}"]`);
			await at(page, pathTo([pi, A, N], "?pick=p4-test-app.app"));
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
			await page.open(pathTo([pi, A], `/p/${pat}?view=p4.things.person`));
			await page.browser.wait(`${CRUMBS} === "(Pi) / App / Pat"`);
			const plans = await writes.thing("Plans");
			await page.open(pathTo([pi, A], `/t/${plans}?view=p4.notes.notes`));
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
