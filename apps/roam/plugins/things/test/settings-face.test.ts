// A thing's Settings face for a reader who manages it but isn't let in on it (`settings-view.tsx`, target §18, §21;
// things-decisions 228: every row a reader sees opens), and Move for one they are let in on (`MoveDialog` moving a
// thing), in a browser on the real store, on a desktop: its name, where it lives, and exactly the reader's actions
// there: Delete for a Move holder of a thing living here, the Hide switch for a Hide holder of one from above, no Share
// without Share, never a kind's part or Rename; Share and Hide, never Delete, for a thing from above of an agents-only
// override kind (Opus S2; hiding one hides its kind from above here); never Move (a thing its reader isn't let in on is
// deleted, hidden or shared, never moved); no page says "no access" or "Not let in". The phone's runs, on the ticks
// the seed gives, are on page stand-ins (`settings-face.stand-ins.test.tsx`, ERNDL-1768). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, ids, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { marksNoAccess } from "./share-page.ts";

// The desktop's runs; the phone's are on page stand-ins (`settings-face.stand-ins.test.tsx`).
for (const [form, viewport] of [["desktop", DESKTOP]] as const) {
	describe(`a managed thing's Settings face (${form})`, { skip: BROWSER_SKIP }, () => {
		it("offers a Move holder exactly Delete on a thing living here", async () => {
			// An Editor of Team (Move, Hide, no Share) with her own None row on Plan: a bare row of hers.
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const plan = await w.thing("Plan", { kind: DocumentKind.name });
				await w.role(w.party, "none", { thing: plan });
				await w.probe("settings-thing", { t: plan });
				await w.shows("[data-things-delete]");
				assert.match(await w.page.browser.text("[data-things-head]"), /Plan/);
				for (const absent of [
					"[data-things-hide]",
					"[data-things-move-open]",
					"[data-things-rename-open]",
					"[data-things-opens-with]",
					"[data-things-share]",
				])
					assert.ok(await w.gone(absent), absent);
				assert.equal(await marksNoAccess(w), false);
				// Delete works: its confirm, then the thing is gone.
				await press(w, "[data-things-delete]");
				await press(w, "[data-things-confirm-go]");
				await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				const left = await w.store(async (store, ctx) => ((await store.placeOf(plan, ctx)) === undefined ? 0 : 1));
				assert.equal(left, 0, "deleted");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers a Share holder of an agents-only kit from above its Share, no Delete or Move", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				const kit = await w.thing("Kit", { workspace: w.pi, kind: ids.kind("roam-test-agent-kit.kit") });
				await w.probe("settings-thing", { t: kit });
				await w.shows("[data-things-share-actions] [data-things-add-people]");
				// From above: no Delete or Move (Hide is offered: one of an override kind hides its kind from above here).
				for (const absent of ["[data-things-delete]", "[data-things-move-open]"])
					assert.ok(await w.gone(absent), absent);
				assert.equal(await marksNoAccess(w), false);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers a Hide holder exactly the Hide switch on a thing from above", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const piPlan = await w.thing("Pi plan", { kind: DocumentKind.name, workspace: w.pi });
				await w.role(w.party, "none", { thing: piPlan });
				await w.probe("settings-thing", { t: piPlan });
				await w.shows(`[data-things-hide="${piPlan}"]`);
				await w.shows(`[data-things-from-line="hide"]`);
				for (const absent of ["[data-things-delete]", "[data-things-move-open]", "[data-things-share]"])
					assert.ok(await w.gone(absent), absent);
				// The switch works: hidden here, and shown again. Pressed once the face is drawn and still (its parts come as
				// they load, moving the rows). Each press waits for the state it makes: a wait for the state before it would
				// pass before the press lands.
				await w.shows("[data-things-thing-settings]:not([data-drawing])");
				const hideSwitch = `[data-things-hide="${piPlan}"]`;
				const checked = (value: "true" | "false") =>
					`document.querySelector(${JSON.stringify(hideSwitch)})?.getAttribute("aria-checked") === "${value}"`;
				await w.page.browser.wait(checked("false"));
				await w.page.browser.settled(hideSwitch);
				await w.page.browser.click(hideSwitch);
				await w.page.browser.wait(checked("true"));
				await w.page.browser.settled(`${hideSwitch}:not([disabled])`);
				await w.page.browser.click(hideSwitch);
				await w.page.browser.wait(checked("false"));
				assert.equal(await marksNoAccess(w), false);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});

	describe(`moving a thing from its Settings (${form})`, { skip: BROWSER_SKIP }, () => {
		it("moves a thing living here to a workspace below", async () => {
			// Admin of Team: moving a thing asks Share's check on it.
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport, as: "admin" });
			try {
				const plan = await w.thing("Plan", { kind: DocumentKind.name });
				const lab = await w.workspace("Lab", w.team);
				await w.probe("settings-thing", { t: plan });
				await w.page.browser.click("[data-things-move-open]");
				await w.page.browser.settled('[data-sheet-frame="modal"]');
				// Where it lives now is no destination; Lab below is.
				await w.shows(`[data-things-move-here="${w.team}"][disabled]`);
				// Lab, a workspace: gone into, its "Move to Lab" chosen.
				await w.page.browser.click(`[data-things-move-into="${lab}"]`);
				await w.page.browser.wait(`document.querySelector('[data-things-move-here="${lab}"]')?.disabled === false`);
				await w.page.browser.click(`[data-things-move-here="${lab}"]`);
				await w.page.browser.click("[data-things-move-confirm]");
				await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				const place = await w.store(async (store, ctx) => (await store.placeOf(plan, ctx))?.workspace);
				assert.equal(place, lab, "it lives in Lab");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
