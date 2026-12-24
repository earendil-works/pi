// A workspace's Settings face's rows and their sheets (`workspace-settings.tsx`, `thing-row-sheet.tsx`; target §20, the
// one rule for every row) in a browser, on the real store, at both widths: a thing's row opens its Settings face, its
// ⋯ its sheet; a thing living here whose sheet renames it in place, offers Move…, opens it and deletes it behind its
// question; a thing from above with its origin whose sheet (no Settings row: the row goes there) opens it and hides it
// here, where it stays, and Hidden here showing it again; only the nearest override showing (the desktop's run). In a component
// test (ERNDL-1768): the override's phone run (`settings-rows.component.test.tsx`), and a kind's things past one as
// one row folding open in place, a pick its Settings face (`workspace-settings.component.test.tsx`). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { gatedFrames, gateFrames, PAINTED, press, releaseFrames, THINGS_PROBE } from "../../../test/page-tools.ts";
import { FACE, inPi, renameIn } from "./share-page.ts";

describe("a workspace's Settings face's rows", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`a thing here: its row opens its Settings face; its ⋯'s sheet renames it in place, offers Move…, opens it, deletes it after asking (${form})`, async () => {
			// Admin of Team: Move… asks Share's check on the thing.
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport, as: "admin" });
			try {
				const plan = await w.thing("Plan", { kind: DocumentKind.name });
				await w.recordFrames();
				const sheet = `[data-things-thing-sheet="${plan}"]`;
				const row = `${FACE} [data-things-list] [data-things-row="${plan}"]`;
				const more = `${row} ~ [data-things-row-more="${plan}"]`;
				await w.probe("settings");
				await press(w, row);
				await w.page.browser.wait(`location.pathname.endsWith(${JSON.stringify(`/t/${plan}/settings`)})`);
				await w.probe("settings");
				await press(w, more);
				await w.page.browser.settled(sheet);
				await w.shows(`${sheet} [data-things-row-move="${plan}"]`);
				assert.ok(await w.gone(`${sheet} [data-things-row-hide]`), "a thing here is not hidden here");
				// Enter saves. Hold its answer until the disabled field has blurred: blur must not try to save again.
				await gateFrames(w.page, "Plan B");
				await renameIn(w, `${sheet} [data-things-row-rename="${plan}"]`, "[data-things-row-rename]", "Plan B");
				await gatedFrames(w.page);
				await w.page.browser.evaluate(PAINTED);
				assert.deepEqual(w.page.browser.errors, []);
				await releaseFrames(w.page);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(row)})?.textContent === "Plan B"`);
				// Open shows the thing.
				await press(w, `${sheet} [data-things-row-view="${plan}"]`);
				await w.page.browser.wait(`location.pathname.endsWith(${JSON.stringify(`/${plan}`)})`);
				await w.probe("settings");
				await press(w, more);
				await w.page.browser.settled(sheet);
				await press(w, `${sheet} [data-things-row-delete="${plan}"]`);
				await w.page.browser.settled(`[data-things-confirm-delete="${plan}"]`);
				await press(w, `[data-things-confirm-delete="${plan}"] [data-things-confirm-go]`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(sheet)}) === null`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(row)}) === null`);
				const left = await w.store(async (store, ctx) => ((await store.placeOf(plan, ctx)) === undefined ? 0 : 1));
				assert.equal(left, 0, "deleted");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`a thing from above: its ⋯'s sheet hides it here, where it stays; Hidden here shows it again (${form})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				await inPi(w);
				const up = await w.thing("Groceries", { kind: DocumentKind.name, workspace: w.pi });
				const sheet = `[data-things-thing-sheet="${up}"]`;
				const row = `${FACE} [data-things-list] [data-things-row="${up}"]`;
				await w.probe("settings");
				await w.page.browser.wait(`document.querySelector('${row}')?.textContent === "Groceries (from Global)"`);
				await press(w, `${row} ~ [data-things-row-more="${up}"]`);
				await w.page.browser.settled(sheet);
				await w.shows(`${sheet} [data-things-row-view="${up}"]`);
				for (const absent of [
					"[data-things-row-open]",
					"[data-things-row-rename]",
					"[data-things-row-move]",
					"[data-things-row-delete]",
				])
					assert.ok(await w.gone(`${sheet} ${absent}`), absent);
				await press(w, `${sheet} [data-things-row-hide="${up}"]`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(sheet)}) === null`);
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(row)}) === null`);
				// It stays where it lives.
				const at = await w.store(async (store, ctx) => (await store.placeOf(up, ctx))?.workspace);
				assert.equal(at, w.pi);
				await press(w, `[data-things-hidden-here="1"] [data-things-hidden-open]`);
				await w.page.browser.settled("[data-things-hidden-sheet]");
				await press(w, `[data-things-hidden-sheet] [data-things-show="${up}"]`);
				await w.page.browser.wait(`document.querySelector("[data-things-hidden-sheet]") === null`);
				await w.shows(row);
				assert.ok(await w.gone("[data-things-hidden-here]"), "nothing hidden here any more");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// The desktop's run; the phone's is a component test (`settings-rows.component.test.tsx`).
		it(
			`only the nearest override shows, with its source until overridden locally (${form})`,
			{ skip: viewport.phone === true },
			async () => {
				const w = await pageWorld({ as: "owner", plugins: [THINGS_PROBE], viewport });
				try {
					const kind = ids.kind("pi.prompt.agents-files");
					const child = await w.workspace("Project", w.team);
					const team = await w.thing("Team files", { kind });
					await w.probe("settings", { w: child });
					const inherited = `[data-things-row="${team}"]`;
					await w.page.browser.wait(
						`document.querySelector('${inherited}')?.textContent === "Team files (from Team)"`,
					);
					const local = await w.thing("Local files", { kind, workspace: child });
					const row = `[data-things-row="${local}"]`;
					await w.shows(row);
					assert.equal(await w.page.browser.text(row), "Local files");
					assert.ok(await w.gone(inherited));
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			},
		);
	}
});
