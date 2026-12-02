// The breadcrumb (`breadcrumb.tsx`) in a browser: the owner's chain of workspaces the reader is present in, from
// `Locate` (the hidden-names rule: a guest of one workspace sees only it, no name above), each crumb going to its
// workspace's own address; a person's or a thing's page ends with its name; none at home; a deep chain of long names
// truncates each crumb on its own, every one visible and clickable. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotesKind, type ThingListRow } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { at, child, chromePage, locate, sits } from "./chrome-page.ts";

/** The crumbs' names as the bar shows them. */
const CRUMBS = `[...document.querySelectorAll("[data-crumbs] [data-crumb], [data-crumbs] [data-crumb-end]")].map((e) => e.textContent).join(" / ")`;

describe("the breadcrumb", { skip: BROWSER_SKIP }, () => {
	it("is the owner's chain, each crumb going to its workspace's own address", async () => {
		await chromePage("anna", async (page, { A, C }) => {
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`${CRUMBS} === "App / Child"`);
			await page.browser.click(`[data-crumbs] [data-crumb="${A}"]`);
			await at(page, `/w/${A}?view=test-app.app`);
			await page.browser.wait(`${CRUMBS} === "App"`);
		});
	});

	it("never names a workspace above a guest", async () => {
		await chromePage("kim", async (page, { A, C }) => {
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`${CRUMBS} === "Child"`);
			assert.equal(await page.browser.evaluate(`document.body.textContent.includes("App ")`), false);
		});
	});

	it("ends with a person's or a thing's name, and is hidden at home", async () => {
		await chromePage("anna", async (page, { A }) => {
			const party = {
				key: "person:kim",
				label: "Kim",
				unnamed: false,
				sort: "kim",
				from: { kind: "here" },
				hidden: false,
			} as const;
			const path = [
				{ workspace: A, kind: "test-app.app", name: "App", sort: "app", archived: { kind: "no" } } as const,
			];
			await locate(
				page,
				A,
				{ person: "kim" },
				{
					kind: "ready",
					placement: "people",
					path: [...path],
					row: { party: { kind: "person", person: "kim" }, ...party },
				},
			);
			await page.open(`/w/${A}/p/kim`);
			await page.browser.wait(`${CRUMBS} === "App / Kim"`);
			const row: ThingListRow & { onlyHere: boolean } = {
				thing: "t1",
				kind: NotesKind.name,
				implements: "",
				name: "Plans",
				sort: "plans",
				view: null,
				from: { kind: "here" },
				hidden: false,
				available: true,
				letIn: true,
				fixed: false,
				onlyHere: false,
			};
			await locate(page, A, { thing: "t1" }, { kind: "ready", placement: "here", path: [...path], row });
			await page.open(`/w/${A}/t/t1`);
			await page.browser.wait(`${CRUMBS} === "App / Plans"`);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-home]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-crumbs]") === null`), true);
		});
	});

	// Astra, ERNDL-1271 round 2, must 2: the row clipped as a whole, the parent and the owner at 0 px.
	it("truncates each crumb of a deep chain of long names on its own, every crumb visible and clickable", async () => {
		await chromePage("anna", async (page, { A, N, M }) => {
			const long = (word: string) => word.repeat(Math.ceil(151 / word.length)).slice(0, 151);
			await locate(
				page,
				M,
				{},
				sits([
					child(A, long("App"), "test-app.app"),
					child(N, long("Nested"), "test-app.nested"),
					child(M, long("Inner"), "test-app.child"),
				]),
			);
			await page.open(`/w/${M}?view=test-app.wide`);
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
			await page.browser.wait(`location.pathname === "/w/${N}"`);
		});
	});
});
