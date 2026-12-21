// The start screen's Where (`place-picker.tsx`) on page stand-ins (`coding-stand-ins.tsx`, with the commands plugin's
// real page facet), at both widths: with no project the sentence is "Work …" with Where's trigger and no ×, the rail
// selecting nothing; the trigger opens the command menu on the place page: Global as "No project" (checked, its own name
// its hint), then the places below the root where the person may make a session (`RolePlaces`: Anna's own Admin at
// Pi), by path and name, the sessions none, then New project…; the menu's words narrow the places; a pick closes the
// menu, names the place ("Work on p3"), selects its rail row and shows the ×, the page staying at the start screen's address; opened again the pick
// is checked; the × puts no project back; in Japanese the place comes before the words. New project… opens the add sheet's project form at the root once the menu
// closed. In a browser: `place-picker.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, P3, PI } from "../../../test/coding-stand-ins.tsx";
import { menuClosed, menuRows, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The start screen's sentence as one text (the location's words are the sessions plugin's, not loaded here). */
function sentence(): string | undefined {
	return document.querySelector("[data-coding-start-places]")?.textContent;
}

/** The open menu's row titled `title`. */
function row(title: string): HTMLElement | null {
	return document.querySelector<HTMLElement>(`[data-command-menu] [data-command-row="${title}"]`);
}

/** The start page at `address`, at `viewport`, with the command menu and `more` built-in plugins. */
function startPage(address: string, viewport: typeof DESKTOP, more: readonly string[] = []) {
	return codingStandIns({ address, viewport, builtIns: ["commands", ...more], serve: [piKeysStandIn()] }, context);
}

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the start screen's Where on stand-ins (${form})`, () => {
		it(`lists where a session may be made on the menu's place page, found by words; a pick names it (${form})`, async () => {
			page = await startPage(at([PI]), viewport);
			await waitFor(() => assert.match(sentence() ?? "", /^Work/, "Work …, no place named"));
			assert.ok(document.querySelector("[data-coding-start-reset]") === null, "no × at the root");
			assert.ok(
				document.querySelector("[data-coding-item] [data-active]") === null,
				"no rail row selected at Global",
			);
			await page.user.click(await present(`[data-coding-where="${PI}"]`));
			// Global first (nothing above it), then the project below it; the sessions are no place to make one in.
			await waitFor(() => assert.deepEqual(menuRows(), ["No project", "p3", "New project…"]));
			assert.match(row("No project")?.textContent ?? "", /Global/, "Global its hint");
			// Into the menu's field (a phone's menu leaves it unfocused: its keyboard would rise).
			await page.user.type(await present("[data-command-menu] input"), "p3");
			await waitFor(() => assert.deepEqual(menuRows(), ["p3"], "p3 alone"));
			await pickRow(page, "p3");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.equal(document.querySelector(`[data-coding-where="${P3}"]`)?.textContent, "p3", "p3 named"),
			);
			assert.match(sentence() ?? "", /^Work onp3/, "Work on <place>");
			await present("[data-coding-start-reset]");
			await present(`[data-coding-item='${P3}'] [data-active]`);
			// Opened again: the whole page, the pick checked.
			await page.user.click(await present(`[data-coding-where="${P3}"]`));
			await waitFor(() => assert.deepEqual(menuRows(), ["No project", "p3", "New project…"]));
			assert.ok(row("p3")?.querySelector("svg") !== null, "p3 marked");
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			// The ×: no project again, the rail's row let go.
			await page.user.click(await present("[data-coding-start-reset]"));
			await present(`[data-coding-where="${PI}"]`);
			assert.ok(document.querySelector("[data-coding-start-reset]") === null, "the × gone");
			await waitFor(() =>
				assert.ok(document.querySelector("[data-coding-item] [data-active]") === null, "no rail row selected"),
			);
			assert.equal(page.history.url, at([PI]), "the start screen's address");
			assert.deepEqual(page.errors, []);
		});

		it(`puts the sentence's words around Where as the reader's language orders them (${form})`, async () => {
			page = await startPage(at([PI, P3]), viewport, ["translations"]);
			await waitFor(() => assert.match(sentence() ?? "", /^Work onp3/, "English: the words, then the place"));
			page.behavior.setLanguage("ja");
			await waitFor(() => assert.match(sentence() ?? "", /^p3で作業/, "Japanese: the place, then the words"));
			assert.deepEqual(page.errors, []);
		});

		it(`ends with New project…, the add sheet's project form at the root (${form})`, async () => {
			page = await startPage(at([PI, P3]), viewport);
			await page.user.click(await present(`[data-coding-where="${P3}"]`));
			await pickRow(page, "New project…");
			await waitFor(menuClosed);
			await present(`[data-things-add-thing="${PI}"]`);
			assert.deepEqual(page.errors, []);
		});
	});
}
