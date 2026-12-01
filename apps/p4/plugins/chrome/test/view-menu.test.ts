// The View menu (`view-menu.tsx`) in a browser: the owner's choices as `useViewChoices` answers them, the shown one
// marked; choosing pushes the owner's address with that view (Settings: its Settings face), never `setView`, and Back
// returns; inside an app it is the opened workspace's; on a thing's page its kind's views then Settings; with fewer
// than two choices (a person of one view) and at home there is none. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotesKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { at, chromePage, locate } from "./chrome-page.ts";

/** The open menu's choices, the shown one starred. */
const CHOICES = `[...document.querySelectorAll("[data-view-popup] [data-view-choice]")].map((e) => (e.querySelector("svg") ? "*" : "") + e.dataset.viewChoice).join(" ")`;

describe("the View menu", { skip: BROWSER_SKIP }, () => {
	it("lists the opened workspace's choices inside an app, the shown one marked; a choice pushes, Back returns", async () => {
		await chromePage("anna", async (page, { A, C }) => {
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(`${CHOICES}.includes("*view:test-app.app")`);
			const choices = await page.browser.evaluate<string>(CHOICES);
			assert.ok(choices.startsWith("view:test-app.wide"), choices);
			assert.ok(choices.endsWith("view:test-app.child *view:test-app.app settings"), choices);
			await page.browser.click(`[data-view-popup] [data-view-choice="view:test-app.wide"]`);
			await at(page, `/w/${C}?view=test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
			await page.browser.back();
			await at(page, `/w/${A}/${C}?view=test-app.app`);
			await page.browser.click("[data-view-menu]");
			await page.browser.click(`[data-view-popup] [data-view-choice="settings"]`);
			await at(page, `/w/${C}/settings`);
		});
	});

	it("on a thing's page lists its kind's view, then Settings; none for a person of one view, none at home", async () => {
		await chromePage("anna", async (page, { A }) => {
			await locate(
				page,
				A,
				{ thing: "t1" },
				{
					kind: "ready",
					placement: "here",
					path: [],
					row: {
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
					},
				},
			);
			await page.open(`/w/${A}/t/t1`);
			await at(page, `/w/${A}/t/t1?view=notes.notes`);
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(`${CHOICES} === "*view:notes.notes settings"`);
			await locate(
				page,
				A,
				{ person: "kim" },
				{
					kind: "ready",
					placement: "people",
					path: [],
					row: {
						party: { kind: "person", person: "kim" },
						key: "person:kim",
						label: "Kim",
						sort: "kim",
						from: { kind: "here" },
						hidden: false,
					},
				},
			);
			await page.open(`/w/${A}/p/kim`);
			await at(page, `/w/${A}/p/kim?view=test-app.person`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-menu]") === null`), true);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-home]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-menu]") === null`), true);
		});
	});
});
