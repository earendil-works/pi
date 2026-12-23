// The start screen's Where (`place-picker.tsx`) in a page (`test/coding-page.tsx`), at both
// widths: with no project the sentence is "Work …" with Where's trigger and no ×, the rail
// selecting nothing; the trigger opens the command menu on the place page: Global as "No project" (checked, its own name
// its hint), then the places below the root where the person may make a session (`RolePlaces`: the owner's Admin at
// Pi), by path and name, the sessions none, then New project…; the menu's words narrow the places; a pick closes the
// menu, names the place ("Work on p3"), selects its rail row and shows the ×, the page staying at the start screen's address; opened again the pick
// is checked; the × puts no project back; in Japanese the place comes before the words. New project… opens the add sheet's project form at the root once the menu
// closed. In a browser: `place-picker.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { menuClosed, menuRows, pickRow } from "../../../test/command-menu.ts";
import { absent, here, present } from "../../../test/world-page.tsx";
import { press } from "./app-page.ts";

/** The start screen's sentence as one text (the location's words are the sessions plugin's, not loaded here). */
function sentence(): string | undefined {
	return document.querySelector("[data-coding-start-places]")?.textContent;
}

/** The open menu's row titled `title`. */
function row(title: string): HTMLElement | null {
	return document.querySelector<HTMLElement>(`[data-command-menu] [data-command-row="${title}"]`);
}

/** The start page of Pi, or of p3 in it, at `viewport`, with `more` built-in plugins. */
function startPage(place: "pi" | "p3", viewport: Viewport, more: readonly string[] = []) {
	return codingPage({ viewport, builtIns: more }, ({ pi, p3 }) => ({
		address: at(place === "pi" ? [pi] : [pi, p3]),
	}));
}

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the start screen's Where (${form})`, () => {
		it(`lists where a session may be made on the menu's place page, found by words; a pick names it (${form})`, async () => {
			const { page, pi, p3 } = await startPage("pi", viewport);
			await waitFor(() => assert.match(sentence() ?? "", /^Work/, "Work …, no place named"));
			await page.loaded();
			assert.ok(absent("[data-coding-start-reset]"), "no × at the root");
			assert.ok(
				document.querySelector("[data-coding-item] [data-active]") === null,
				"no rail row selected at Global",
			);
			await press(page, `[data-coding-where="${pi}"]`);
			// Global first (nothing above it), then the project below it; the sessions are no place to make one in.
			await waitFor(() => assert.deepEqual(menuRows(), ["No project", "p3", "New project…"]));
			assert.match(row("No project")?.textContent ?? "", /Global/, "Global its hint");
			const mark = (title: string) => row(title)?.querySelector("svg")?.outerHTML;
			const checked = mark("No project");
			assert.ok(checked !== undefined, "Global has a mark");
			assert.notEqual(mark("p3"), checked, "Global checked, p3 with its kind's icon");
			// Into the menu's field (a phone's menu leaves it unfocused: its keyboard would rise).
			await page.user.type(await present("[data-command-menu] input"), "p3");
			await waitFor(() => assert.deepEqual(menuRows(), ["p3"], "p3 alone"));
			await pickRow(page, "p3");
			await waitFor(menuClosed);
			await waitFor(() =>
				assert.equal(document.querySelector(`[data-coding-where="${p3}"]`)?.textContent, "p3", "p3 named"),
			);
			assert.match(sentence() ?? "", /^Work onp3/, "Work on <place>");
			await present("[data-coding-start-reset]");
			await present(`[data-coding-item='${p3}'] [data-active]`);
			// Opened again: the whole page, the pick checked.
			await press(page, `[data-coding-where="${p3}"]`);
			await waitFor(() => assert.deepEqual(menuRows(), ["No project", "p3", "New project…"]));
			assert.equal(mark("p3"), checked, "p3 checked");
			assert.notEqual(mark("No project"), checked, "Global no more");
			await page.user.keyboard("{Escape}");
			await waitFor(menuClosed);
			// The ×: no project again, the rail's row let go.
			await press(page, "[data-coding-start-reset]");
			await present(`[data-coding-where="${pi}"]`);
			assert.ok(document.querySelector("[data-coding-start-reset]") === null, "the × gone");
			await waitFor(() =>
				assert.ok(document.querySelector("[data-coding-item] [data-active]") === null, "no rail row selected"),
			);
			assert.equal(here(), at([pi]), "the start screen's address");
		});

		it(`puts the sentence's words around Where as the reader's language orders them (${form})`, async () => {
			const { page } = await startPage("p3", viewport, ["translations"]);
			await waitFor(() => assert.match(sentence() ?? "", /^Work onp3/, "English: the words, then the place"));
			page.setLanguage("ja");
			await waitFor(() => assert.match(sentence() ?? "", /^p3で作業/, "Japanese: the place, then the words"));
		});

		it(`ends with New project…, the add sheet's project form at the root (${form})`, async () => {
			const { page, pi, p3 } = await startPage("p3", viewport);
			await press(page, `[data-coding-where="${p3}"]`);
			await pickRow(page, "New project…");
			await waitFor(menuClosed);
			await present(`[data-things-add-thing="${pi}"]`);
		});
	});
}
