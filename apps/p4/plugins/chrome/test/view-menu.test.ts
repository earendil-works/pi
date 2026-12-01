// The View menu (`view-menu.tsx`) in a browser: the owner's choices as `useViewChoices` answers them, the shown one
// marked; choosing pushes the owner's address with that view (Settings: its Settings face), never `setView`, and Back
// returns; inside an app it is the opened workspace's, and in the tabs host the host workspace's whatever tab is
// focused; on a thing's page its kind's views, then its interface's, then Settings, and no workspace view; a person's
// or group's page their views without Settings; with fewer than two choices (a person of one view) and at home there
// is none. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotesKind } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { at, chromePage, locate } from "./chrome-page.ts";

/** The chrome's thing fixtures: a card kind of two views implementing a shape, whose interface view is its outline. */
const KINDS = "test/plugins/chrome-kinds";

/** The crumbs' workspaces, in order. */
const CRUMBS = `[...document.querySelectorAll("[data-crumbs] [data-crumb]")].map((e) => e.dataset.crumb).join(" ")`;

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

	// keeper-p3, piece B's docs pass: test 5b's desktop half (the tabs host's breadcrumb and menu, another tab focused).
	it("in the tabs host is the host workspace's, with the breadcrumb, whatever tab is focused", async () => {
		await chromePage("anna", async (page, { A, C, O }) => {
			await page.open(`/w/${A}/${C}~test-app.wide?view=test-app.tabs`);
			await page.browser.wait(`document.querySelector("[data-tabs]")?.dataset.focused === ${JSON.stringify(C)}`);
			await page.browser.wait(`${CRUMBS} === ${JSON.stringify(A)}`);
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(`${CHOICES}.includes("*view:test-app.tabs")`);
			const first = await page.browser.evaluate<string>(CHOICES);
			assert.ok(first.endsWith("view:test-app.app settings"), first);
			await page.browser.click(`[data-view-popup] [data-view-choice="view:test-app.tabs"]`);
			// Another tab focused: still the host's.
			await page.browser.evaluate(`document.querySelector("[data-tab-target]").value = ""`);
			await page.browser.type("[data-tab-target]", `${O}~test-app.wide`);
			await page.browser.click("[data-tab-open]");
			await page.browser.wait(`document.querySelector("[data-tabs]")?.dataset.focused === ${JSON.stringify(O)}`);
			assert.equal(await page.browser.evaluate(CRUMBS), A);
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(`${CHOICES} === ${JSON.stringify(first)}`);
		});
	});

	// keeper-p3, piece B's docs pass: test 6b with a kind of two views, an interface view, and a person's and a group's.
	it("on a thing's page lists its kind's two views, its interface's, then Settings; a person's or group's without Settings", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				await locate(
					page,
					A,
					{ thing: "c1" },
					{
						kind: "ready",
						placement: "here",
						path: [],
						row: {
							thing: "c1",
							kind: "chrome-kinds.card",
							implements: "chrome-kinds.shape",
							name: "Card",
							sort: "card",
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
				await page.open(`/w/${A}/t/c1`);
				await at(page, `/w/${A}/t/c1?view=chrome-kinds.front`);
				await page.browser.click("[data-view-menu]");
				await page.browser.wait(
					`${CHOICES} === "*view:chrome-kinds.front view:chrome-kinds.poster view:chrome-kinds.outline settings"`,
				);
				await page.browser.click(`[data-view-popup] [data-view-choice="view:chrome-kinds.outline"]`);
				await at(page, `/w/${A}/t/c1?view=chrome-kinds.outline`);
				for (const party of [
					{ kind: "person", person: "kim" },
					{ kind: "group", group: "g1" },
				] as const) {
					const key = party.kind === "person" ? `person:${party.person}` : `group:${party.group}`;
					const id = party.kind === "person" ? party.person : party.group;
					await locate(page, A, party.kind === "person" ? { person: id } : { group: id }, {
						kind: "ready",
						placement: "people",
						path: [],
						row: { party, key, label: id, sort: id, from: { kind: "here" }, hidden: false },
					});
					const own = party.kind === "person" ? "test-app.person" : "test-app.group";
					await page.open(`/w/${A}/${party.kind === "person" ? "p" : "g"}/${id}`);
					await at(page, `/w/${A}/${party.kind === "person" ? "p" : "g"}/${id}?view=${own}`);
					await page.browser.click("[data-view-menu]");
					await page.browser.wait(`${CHOICES} === "*view:${own} view:chrome-kinds.badge"`);
				}
			},
			{ plugins: [KINDS] },
		);
	});
});
