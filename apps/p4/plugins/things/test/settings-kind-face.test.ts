// What a Settings face shows by its kind and its host (`thing-settings.tsx`, `workspace-settings.tsx`,
// `settings-up.tsx`; target §18 `Settings`, §20 "A place's Settings") in a browser, on the real store, for the owner:
// a notebook (a view of its own) shows Share, Move and Delete but no Opens with (one view); a card (two views) offers
// Opens with; a tag (no view) shows no Share; a host offering only Opens with and Inherit things (the coding app's
// `manage`) leaves out a thing's Move and Delete with their heading, and a place's Move, Archive and Delete; Inherit
// things follows the list; the way up: a thing's face to its place's Settings, a place's to its
// parent's ("Global Settings"), none at Pi. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, ids, pageWorld } from "@earendil-works/p4/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { FACE } from "./share-page.ts";

/** The probe and the kinds of the chrome's fixtures: a card with two views, a tag with none. */
const PLUGINS = [THINGS_PROBE, "test/plugins/chrome-kinds"];

describe("a Settings face by its kind and its host", { skip: BROWSER_SKIP }, () => {
	it("shows Share where the kind has a view, Opens with with two, Move and Delete unless the host leaves them out", async () => {
		const w = await pageWorld({ as: "owner", plugins: PLUGINS });
		try {
			const plan = await w.thing("Plan", { kind: NotesKind.name });
			const card = await w.thing("Card", { kind: ids.kind("p4-test-chrome-kinds.card") });
			const tag = await w.thing("Tag", { kind: ids.kind("p4-test-chrome-kinds.tag") });
			await w.probe("settings-thing", { t: plan });
			await w.shows("[data-things-thing-settings]:not([data-drawing]) [data-things-delete]");
			for (const present of ["[data-things-share]", "[data-things-move-open]"])
				assert.equal(await w.gone(present), false, present);
			assert.ok(await w.gone("[data-things-opens-with]"), "one view: nothing to choose");
			await w.probe("settings-thing", { t: card });
			await w.shows("[data-things-manage] [data-things-opens-with]");
			await w.probe("settings-thing", { t: tag });
			await w.shows("[data-things-thing-settings]:not([data-drawing]) [data-things-delete]");
			assert.ok(await w.gone("[data-things-share]"), "no view: configuration, shared through its place");
			// Hosted by an app with its own Move and Delete: no Manage at all for a notebook (one view).
			await w.probe("settings-thing-hosted", { t: plan });
			await w.shows("[data-things-thing-settings]:not([data-drawing]) [data-things-share]");
			for (const absent of ["[data-things-manage]", "[data-things-move-open]", "[data-things-delete]"])
				assert.ok(await w.gone(absent), absent);
			assert.doesNotMatch(await w.page.browser.text(FACE), /Manage/, "no heading over nothing");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a place's face hosted: Inherit things after New here, no Move, Archive or Delete", async () => {
		const w = await pageWorld({ as: "owner", plugins: [THINGS_PROBE] });
		try {
			const notes = await w.thing("Pi notes", { kind: NotesKind.name, workspace: w.pi });
			await w.probe("settings-hosted");
			const row = `[data-things-row="${notes}"]`;
			const toggle = "[data-things-shows-things]";
			await w.shows(`${FACE} [data-things-list] ${row} [data-things-from="${w.pi}"]`);
			await w.shows(`${FACE} [data-things-inherit] ${toggle}`);
			assert.match(await w.page.browser.text(FACE), /Things[\s\S]*Pi notes[\s\S]*New here\s*Inherit things/);
			assert.equal(await w.page.browser.text("[data-things-inherit]"), "Inherit things");
			await press(w, toggle);
			await w.page.browser.wait(`document.querySelector('${row}') === null`);
			assert.match(await w.page.browser.text("[data-things-inherit]"), /Off: nothing from Global/);
			await press(w, toggle);
			await w.shows(row);
			assert.equal(await w.page.browser.text("[data-things-inherit]"), "Inherit things");
			await w.shows(`${FACE} [data-things-manage] [data-things-opens-with]`);
			for (const absent of ["[data-things-move-open]", "[data-things-archive]", "[data-things-delete-place]"])
				assert.ok(await w.gone(absent), absent);
			// Every Manage row for a host that names none.
			await w.probe("settings");
			await w.shows(`${FACE} [data-things-delete-place]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("goes up: a thing's face to its place's Settings, a place's to its parent's, none at Pi", async () => {
		const w = await pageWorld({ as: "owner", plugins: [THINGS_PROBE] });
		try {
			const plan = await w.thing("Plan", { kind: NotesKind.name });
			await w.probe("settings-thing", { t: plan });
			const up = `[data-things-settings-up="${w.team}"]`;
			await w.shows(up);
			assert.equal(await w.page.browser.text(up), "Team Settings");
			await press(w, up);
			// A link to Team's Settings by its arrival address (the probe page draws no page host to resolve it).
			await w.page.browser.wait(`location.pathname === "/at/w/${w.team}/settings"`);
			await w.probe("settings");
			const top = `[data-things-settings-up="${w.pi}"]`;
			await w.shows(top);
			assert.equal(await w.page.browser.text(top), "Global Settings", "the root is Global");
			await w.probe("settings", { w: w.pi });
			await w.shows(`${FACE} [data-things-top-fixed]`);
			assert.ok(await w.gone("[data-things-settings-up]"), "nothing above Pi");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
