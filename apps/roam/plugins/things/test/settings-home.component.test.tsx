// "Edit where it lives ›" on a thing from above's Settings face (`thing-settings.tsx`, target §18 `Settings`) in a page (`things-page.tsx`: the things probe), at a phone's width: shown where the reader may see the thing at
// its place (present there), it opens the thing's Settings face there in one push, and Back returns to the face it left;
// a reader to whom the thing's place is inert isn't offered it, also after a change of the thing reached the face. In a
// browser (`settings-home.test.ts`): the desktop's runs, on the standing the World gives an Editor (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { present, thingsPage } from "./things-page.tsx";

/** The link. */
const LINK = "[data-things-where-it-lives]";

/** Where the page is. */
const here = () => location.pathname + location.search;

/** The face of Pi's Groceries at Team, for an Editor of Team, who is in Pi too (`"present"`) or not (`"inert"`). */
const opened = (atPi: "present" | "inert") =>
	thingsPage({ viewport: PHONE }, async ({ pi, thing, role }) => {
		const groceries = await thing(DocumentKind, "Groceries", pi);
		if (atPi === "present") await role(pi, "editor");
		return { probe: "settings-thing", params: { t: groceries }, groceries };
	});

describe("Edit where it lives (phone)", () => {
	it("opens a thing from above's Settings face where it lives in one push; Back returns", async () => {
		// An Editor in Pi too: she may see Groceries there.
		const { page, groceries } = await opened("present");
		const face = here();
		await present("[data-things-thing-settings='above']:not([data-drawing])");
		const link = await present(LINK);
		assert.equal(link.textContent, "Edit where it lives ›", "its words");
		const moves = page.moves.length;
		const index = navigation.currentEntry!.index;
		await page.user.click(link);
		const there = `/at/w/${page.pi}/t/${groceries}/settings`;
		await waitFor(() => assert.equal(here(), there, "its face where it lives"));
		assert.deepEqual(page.moves.slice(moves), [{ kind: "push", to: there }], "one step");
		assert.equal(navigation.currentEntry!.index, index + 1, "one entry on");
		history.back();
		await waitFor(() => assert.equal(here(), face, "Back returns"));
		assert.equal(navigation.currentEntry!.index, index, "to the entry it left");
		await present(LINK);
	});

	it("isn't offered where the reader may not see the thing's place", async () => {
		// An Editor of Team only: Pi is inert to her.
		const { page, groceries } = await opened("inert");
		await present(`[data-things-hide="${groceries}"]`);
		await page.things.rename({ thing: groceries, name: "Groceries 2" });
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-things-head] [data-things-name]")?.textContent,
				"Groceries 2",
				"the change reached the face",
			),
		);
		assert.ok(document.querySelector(LINK) === null, "no link");
	});
});
