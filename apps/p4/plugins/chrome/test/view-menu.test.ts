// The View menu (`view-menu.tsx`) in a browser: the address's target's choices as `useViewChoices` answers them, the
// shown one marked (none while an app draws); choosing pushes the target's address with that view (`?view=`: no app;
// Settings: its Settings face), never `setWorkspaceView`, and Back returns; in the tabs host the host workspace's
// whatever tab is focused; on a thing's page its kind's views, then its interface's, then Settings; a person's or
// group's page their views without Settings; with fewer than two choices (a person of one view) there is none, and
// home has none; on a phone the View sheet's "This workspace" lists the same choices. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { at, chromePage, pathTo, press } from "./chrome-page.ts";

/** The chrome's thing fixtures: a card kind of two views implementing a shape, whose interface view is its outline. */
const KINDS = "test/plugins/chrome-kinds";

/** The crumbs' present workspaces, in order. */
const CRUMBS = `[...document.querySelectorAll("[data-crumbs] [data-crumb]")].map((e) => e.dataset.crumb).join(" ")`;

/** The open menu's choices, the shown one starred. */
const CHOICES = `[...document.querySelectorAll("[data-view-popup] [data-view-choice]")].map((e) => (e.querySelector("svg") ? "*" : "") + e.dataset.viewChoice).join(" ")`;

describe("the View menu", { skip: BROWSER_SKIP }, () => {
	it("lists the target's choices while an app draws, none marked; a choice writes `?view=`, Back returns", async () => {
		await chromePage("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-view-menu]")?.textContent === "View"`);
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(
				`${CHOICES}.startsWith("view:p4-test-app.child view:p4-test-app.kids view:p4-test-app.wide")`,
			);
			const choices = await page.browser.evaluate<string>(CHOICES);
			assert.ok(choices.endsWith(" settings") && !choices.includes("*"), choices);
			await page.browser.click(`[data-view-popup] [data-view-choice="view:p4-test-app.wide"]`);
			await at(page, pathTo([pi, A, C], "?view=p4-test-app.wide"));
			await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(`${CHOICES}.includes("*view:p4-test-app.wide")`);
			// The menu open for good before Escape (seen: an Escape during its opening left it open): settled, and its
			// popup holding the focus, which it takes a moment after it is drawn.
			await page.browser.settled("[data-view-popup]");
			await page.browser.wait(
				`document.querySelector("[data-view-popup]")?.contains(document.activeElement) === true`,
			);
			await page.browser.escape();
			// The closed menu's popup animates out: until it is gone, the next open's queries and clicks can meet it
			// (seen: a click aimed at its Settings landed on the page under it, closing the new menu).
			await page.browser.wait(`document.querySelector("[data-view-popup]") === null`);
			await page.browser.back();
			await at(page, pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.click("[data-view-menu]");
			// The whole list, settled: a choice drawn later moves Settings, the last one, under the click.
			await page.browser.wait(`${CHOICES} === ${JSON.stringify(choices)}`);
			await page.browser.settled("[data-view-popup]");
			await page.browser.click(`[data-view-popup] [data-view-choice="settings"]`);
			await at(page, pathTo([pi, A, C], "/settings"));
		});
	});

	it("on a thing's page lists its kind's view, then Settings; none for a person of one view, and none at home", async () => {
		await chromePage("anna", async (page, { pi, A }, writes) => {
			const plans = await writes.thing("Plans");
			await page.open(pathTo([pi, A], `/t/${plans}?view=p4.notes.notes`));
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(`${CHOICES} === "*view:p4.notes.notes settings"`);
			const pat = await writes.person("Pat");
			await page.open(pathTo([pi, A], `/p/${pat}?view=p4.things.person`));
			await page.browser.wait(`document.querySelector("[data-things-person]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-menu]") === null`), true);
			await page.open("/");
			await at(page, "/?app=p4-test-app.global");
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-menu]") === null`), true);
		});
	});

	// keeper-p3, piece B's docs pass: test 5b's desktop half (the tabs host's breadcrumb and menu, another tab focused).
	it("in the tabs host is the host workspace's, with the breadcrumb, whatever tab is focused", async () => {
		await chromePage("anna", async (page, { pi, A, C, O }) => {
			await page.open(pathTo([pi, A], `/-/${C}~p4-test-app.wide?view=p4-test-app.tabs`));
			await page.browser.wait(`document.querySelector("[data-tabs]")?.dataset.focused === ${JSON.stringify(C)}`);
			await page.browser.wait(`${CRUMBS} === ${JSON.stringify(A)}`);
			await page.browser.click("[data-view-menu]");
			await page.browser.wait(`${CHOICES}.includes("*view:p4-test-app.tabs")`);
			const first = await page.browser.evaluate<string>(CHOICES);
			assert.ok(first.endsWith(" settings"), first);
			await page.browser.click(`[data-view-popup] [data-view-choice="view:p4-test-app.tabs"]`);
			// Another tab focused: still the host's.
			await page.browser.evaluate(`document.querySelector("[data-tab-target]").value = ""`);
			await page.browser.type("[data-tab-target]", `${O}~p4-test-app.wide`);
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
			async (page, { pi, A }, writes) => {
				const card = await writes.thing("Card", { kind: ids.kind("p4-test-chrome-kinds.card") });
				await page.open(pathTo([pi, A], `/t/${card}?view=gone.view`));
				await at(page, pathTo([pi, A], `/t/${card}?view=p4-test-chrome-kinds.front`));
				await page.browser.click("[data-view-menu]");
				await page.browser.wait(
					`${CHOICES} === "*view:p4-test-chrome-kinds.front view:p4-test-chrome-kinds.poster view:p4-test-chrome-kinds.outline settings"`,
				);
				await page.browser.click(`[data-view-popup] [data-view-choice="view:p4-test-chrome-kinds.outline"]`);
				await at(page, pathTo([pi, A], `/t/${card}?view=p4-test-chrome-kinds.outline`));
				const targets = [
					{ path: "p", id: await writes.person("Pat"), own: "p4.things.person" },
					{ path: "g", id: await writes.group("Ops"), own: "p4.things.group" },
				];
				// By plugin (Chord's names, folders: the test plugin `chrome-kinds` before `things`): its badge first.
				for (const { path, id, own } of targets) {
					await page.open(pathTo([pi, A], `/${path}/${id}?view=gone.view`));
					await at(page, pathTo([pi, A], `/${path}/${id}?view=p4-test-chrome-kinds.badge`));
					await page.browser.click("[data-view-menu]");
					await page.browser.wait(`${CHOICES} === "*view:p4-test-chrome-kinds.badge view:${own}"`);
				}
			},
			{ plugins: [KINDS] },
		);
	});

	for (const colorScheme of ["light", "dark"] as const) {
		it(`on a phone lists the same choices in the View sheet's "This workspace" (${colorScheme})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C }) => {
					await page.open(pathTo([pi, A, C], "?view=p4-test-app.child"));
					await page.browser.wait(
						`document.querySelector("[data-child-own]") !== null && document.querySelector("[data-connection]") === null`,
					);
					await press(page, "[data-view-button]");
					await page.browser.wait(`document.querySelector("[data-view-sheet-workspace]") !== null`);
					const listed = await page.browser.evaluate<string>(
						`[...document.querySelectorAll("[data-view-sheet-workspace] [data-view-choice]")].map((e) => e.dataset.viewChoice).join(" ")`,
					);
					assert.ok(
						listed.startsWith("view:p4-test-app.child view:p4-test-app.kids") && listed.endsWith(" settings"),
						listed,
					);
					assert.ok((await page.browser.text("[data-view-sheet-workspace]")).startsWith("This workspace"));
					await page.browser.settled("[data-view-sheet]");
					await page.browser.screenshot(`${SHOTS}/view-sheet-phone-${colorScheme}.png`);
					await page.browser.click(`[data-view-sheet-workspace] [data-view-choice="view:p4-test-app.wide"]`);
					await at(page, pathTo([pi, A, C], "?view=p4-test-app.wide"));
				},
				{ viewport: PHONE, colorScheme },
			);
		});
	}
});
