// The generic Settings view (`settings-view.tsx`) in a browser, on the real store: a workspace's Settings face
// (`workspace-settings.tsx`, one screen) with its name renamed in place where it gives Rename (and the rename reaching
// `info`), Archive with Move in the parent (archived, it and what is below it are unreadable until restored: the page's
// hold denied, let in again at the restore); a thing's own face: one living here with Rename and Delete, no Opens with
// for a kind of one view (the confirm ending on the workspace's Settings), one from above with only its Hide switch and where it comes from, a
// bare row with its reader's actions only; one run per role. The face's rows and their sheets:
// `settings-rows.test.ts`; Opens with: `settings-opens-with.test.ts`; Delete, This Pi and what the face holds:
// `settings-manage.test.ts`; a fixed thing: `settings-fixed.test.ts`; what a kind's face and its host show, and the
// way up: `settings-kind-face.stand-ins.test.tsx` (files of their own, each within the mutation
// check's limit per file). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, ids, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { EVERY_ROLE, onPages, press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { FACE, inPi, renameIn } from "./share-page.ts";

describe("the Settings view", { skip: BROWSER_SKIP }, () => {
	it("a workspace: renamed in place; Archive with the parent's Move, unreadable until restored, below it too", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			await inPi(w);
			await w.probe("settings");
			await renameIn(w, `${FACE} [data-things-head] [data-things-rename-open]`, "[data-things-rename]", "Team B");
			await w.page.browser.wait(
				`document.querySelector("[data-things-head] [data-things-name]")?.textContent === "Team B"`,
			);
			// Archived, it is unreadable until restored: the page's hold of it is denied, its face goes; restored (from
			// the parent's archive), the same hold is let in again.
			await press(w, `[data-things-archive="archive"]`);
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(FACE)}) === null`);
			await w.store((store, ctx) => store.setArchived({ parent: w.pi, workspace: w.team, archived: false }, ctx));
			await w.shows(`${FACE} [data-things-head]`);
			// A workspace below: Archive there with Move in Team; Team archived, it is unreadable too.
			const inner = await w.workspace("Inner", w.team);
			await w.probe("settings", { w: inner });
			// Archive comes from the parent's (Team's) Move.
			await w.shows(`${FACE} [data-things-archive]`);
			await w.store((store, ctx) => store.setArchived({ parent: w.pi, workspace: w.team, archived: true }, ctx));
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(FACE)}) === null`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a thing living here: Rename, Delete (no Opens with for one view), the confirm ending on the workspace's Settings", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const plan = await w.thing("Plan", { kind: DocumentKind.name });
			await w.probe("settings-thing", { t: plan });
			// Pressed once the face shows (hidden while it draws, a press would miss).
			await w.shows("[data-things-thing-settings]:not([data-drawing]) [data-things-delete]");
			await w.shows("[data-things-head] [data-things-rename-open]");
			assert.ok(await w.gone("[data-things-opens-with]"), "a document has one view: nothing to choose");
			await press(w, `[data-things-delete]`);
			await press(w, "[data-things-confirm-delete] [data-things-confirm-go]");
			// The workspace's Settings face's arrival address (a probe page decides nothing: testing.md, `pageWorld`).
			await w.page.browser.wait(`location.pathname === "/at/w/${w.team}/settings"`);
			const gone = await w.store(async (store, ctx) =>
				(await store.thing(ids.thing(plan), ctx)) === undefined ? 0 : 1,
			);
			assert.equal(gone, 0, "deleted");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a thing from above has only its Hide switch; a bare row its Delete (no Share for a reader without it)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			// Groceries comes down from Pi, where the person is too: where it comes from is named.
			await inPi(w);
			const up = await w.thing("Groceries", { kind: DocumentKind.name, workspace: w.pi });
			await w.probe("settings-thing", { t: up });
			await w.shows(`[data-things-hide="${up}"]`);
			await w.shows("[data-things-from-line]");
			assert.match(await w.page.browser.text("[data-things-from-line]"), /From Global/);
			assert.ok(await w.gone("[data-things-rename-open]"));
			assert.ok(await w.gone("[data-things-delete]"));
			assert.ok(await w.gone("[data-things-opens-with]"));
			// Not let in (her own None row on it), but hers to move: its Settings face with Delete alone (an Editor has
			// no Share: no Share rows).
			const bare = await w.thing("Tools", { kind: DocumentKind.name });
			await w.role(w.party, "none", { thing: bare });
			await w.probe("settings-thing", { t: bare });
			await w.shows("[data-things-delete]");
			assert.ok(await w.gone("[data-things-share]"));
			assert.ok(await w.gone("[data-things-rename-open]"));
			assert.ok(await w.gone("[data-things-opens-with]"));
		} finally {
			await w.close();
		}
	});
});

describe("the Settings view on every page", { skip: BROWSER_SKIP }, () => {
	onPages("settings", EVERY_ROLE, async (w, role) => {
		await w.probe("settings");
		await w.shows(`${FACE} [data-things-head] [data-things-name]`);
		// Rename on Team is its own, from Editor up (the owner is Admin at Pi); a guest (a Viewer) sees the name only.
		if (role !== "guest") await w.shows(`${FACE} [data-things-head] [data-things-rename-open]`);
		else assert.ok(await w.gone("[data-things-rename-open]"));
		await w.shows(`${FACE} [data-things-share] [data-things-share-row]`);
	});
});
