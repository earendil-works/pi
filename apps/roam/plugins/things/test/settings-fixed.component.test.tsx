// A fixed thing's Settings (target §8 "Things a workspace is made with") in a page (`things-page.tsx`: the
// things probe; the fixed things' fixtures, `test/plugins/fixed-probe`), at both widths: its face with Rename and no
// Move or Delete though linked only there, the line saying why right under its head (no Manage heading) worded by its
// workspace kind (or the things layer's); its row's sheet on the workspace's face saying the same, with no Move or
// Delete. In a browser (`settings-fixed.test.ts`): one run of the line never showing the generic words first, and the
// rows nobody is let in on (ERNDL-1768).
// roam-test: plugins test/plugins/fixed-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { Bare, Crew } from "../../../test/plugins/fixed-probe/contract.ts";
import fixedProbe from "../../../test/plugins/fixed-probe/web.tsx";
import { FACE } from "./share-selectors.ts";
import { present, thingsPage } from "./things-page.tsx";

/** The fixed line's words. */
const line = () => document.querySelector("[data-things-fixed-line]")?.textContent ?? "";

describe("a fixed thing's Settings", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`has Rename and no Move or Delete, its line worded by its workspace kind, its row's sheet saying it (${form})`, async () => {
			const { page, go, crew, bare } = await thingsPage(
				{ viewport, facets: [{ name: "fixed-probe", facet: fixedProbe }] },
				async ({ pi, things, place, role }) => {
					/** A workspace of `kind` in Pi, the reader an Editor there (Rename, Move, Hide); and its fixed badge. */
					const made = async (kind: typeof Crew | typeof Bare, name: string) => {
						const w = await place(name, pi, kind);
						await role(w, "editor");
						const [badge] = await things.placesIn(w);
						return { w, badge: badge!.thing };
					};
					const crew = await made(Crew, "Crew");
					return {
						probe: "settings-thing",
						w: crew.w,
						params: { t: crew.badge },
						crew,
						bare: await made(Bare, "Bare"),
					};
				},
			);
			await present("[data-things-head] [data-things-rename-open]");
			await waitFor(() =>
				assert.equal(line(), "Part of this crew: it can't be removed or moved.", "worded by the crew"),
			);
			for (const absent of ["[data-things-delete]", "[data-things-move-open]", "[data-things-manage]"])
				assert.ok(document.querySelector(absent) === null, `no ${absent}`);
			// The line right under the head, no Manage heading over it.
			assert.ok(
				document.querySelector("[data-things-head]")?.nextElementSibling?.hasAttribute("data-things-fixed-line"),
				"the 🔒 line right under the head",
			);
			assert.doesNotMatch(
				document.querySelector("[data-things-thing-settings]")?.textContent ?? "",
				/Manage/,
				"no Manage heading",
			);
			// Its row's sheet (its ⋯'s) on the workspace's face: no Move or Delete, the same line saying why.
			await go({ probe: "settings", w: crew.w });
			const sheet = `[data-things-thing-sheet="${crew.badge}"]`;
			await page.user.click(await present(`${FACE} [data-things-row-more="${crew.badge}"]`));
			await present(`${sheet} [data-things-row-rename="${crew.badge}"]`);
			for (const absent of ["[data-things-row-move]", "[data-things-row-delete]"])
				assert.ok(document.querySelector(`${sheet} ${absent}`) === null, `the sheet holds no ${absent}`);
			assert.match(
				document.querySelector(sheet)?.textContent ?? "",
				/Part of this crew: it can't be removed or moved\./,
				"the sheet's line, worded by the crew",
			);
			// A workspace kind that words no line: the things layer's.
			await go({ probe: "settings-thing", w: bare.w, params: { t: bare.badge } });
			await waitFor(() =>
				assert.equal(line(), "Part of this workspace: it can't be removed or moved.", "the things layer's words"),
			);
		});
	}
});
