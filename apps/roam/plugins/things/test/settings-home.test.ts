// "Edit where it lives ›" on a thing from above's Settings face (`thing-settings.tsx`, target §18 `Settings`) in a
// browser on the real store, at the desktop's width (the phone's in a component test): shown where the reader may see the thing at its
// place, it opens the thing's Settings face there in one push, and Back returns to the face it left (the probe page has
// no page decision: the open pushes the arrival address, which a page with the chrome replaces with the full one); a
// reader who may not see the thing's place (an Editor of Team only: Pi is inert to her) isn't offered it. In an app
// (the coding app keeps the face in its own piece): `plugins/coding/test/back-stack.test.ts`. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { at, historyMoves, press, recordHistory, THINGS_PROBE } from "../../../test/page-tools.ts";
import { inPi } from "./share-page.ts";

/** The link. */
const LINK = "[data-things-where-it-lives]";

// The desktop's runs; the phone's are in a component test (`settings-home.component.test.tsx`, ERNDL-1768).
for (const [form, viewport] of [["desktop", DESKTOP]] as const) {
	describe(`Edit where it lives (${form})`, { skip: BROWSER_SKIP }, () => {
		it("opens a thing from above's Settings face where it lives in one push; Back returns", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				// Groceries lives in Pi, where she is an Editor too: she may see it there.
				await inPi(w);
				const up = await w.thing("Groceries", { kind: DocumentKind.name, workspace: w.pi });
				await recordHistory(w.page);
				await w.probe("settings-thing", { t: up });
				const face = `/w/${w.team}?probe=settings-thing&w=${w.team}&t=${up}`;
				await w.shows("[data-things-thing-settings='above']:not([data-drawing])");
				await w.page.browser.settled(LINK);
				assert.equal(await w.page.browser.text(LINK), "Edit where it lives ›");
				const moves = (await historyMoves(w.page)).length;
				const index = (await w.page.browser.history()).index;
				await press(w, LINK);
				await at(w.page, `/at/w/${w.pi}/t/${up}/settings`);
				assert.deepEqual((await historyMoves(w.page)).slice(moves), ["pushState"], "one step");
				assert.equal((await w.page.browser.history()).index, index + 1);
				await w.page.browser.back();
				await at(w.page, face);
				assert.equal((await w.page.browser.history()).index, index, "Back returns");
				await w.shows(LINK);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it("isn't offered where the reader may not see the thing's place", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const up = await w.thing("Groceries", { kind: DocumentKind.name, workspace: w.pi });
				await w.probe("settings-thing", { t: up });
				await w.shows(`[data-things-hide="${up}"]`);
				// A change after the face drew reaches the page after the answer to its hold of the thing in Pi, sent as the
				// lines over the part showed: that answer is in once the new name shows.
				await w.rename(up, "Groceries 2");
				await w.page.browser.wait(
					`document.querySelector("[data-things-head] [data-things-name]")?.textContent === "Groceries 2"`,
				);
				assert.equal(await w.gone(LINK), true, "no link");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
