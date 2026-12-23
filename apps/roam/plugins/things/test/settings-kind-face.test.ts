// A place's Settings face hosted (`workspace-settings.tsx`, target §20 "A place's Settings") in a browser, on the real
// store, for the owner: Inherit things switched off leaves out the rows from above (the World's rule), and on again
// brings them back. What a face shows by its kind and its host, Inherit things' place in it and the way up: in
// a component test (`settings-kind-face.component.test.tsx`, ERNDL-1768). Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { FACE } from "./share-page.ts";

/** The probe and the kinds of the chrome's fixtures: a card with two views, a tag with none. */
const _PLUGINS = [THINGS_PROBE, "test/plugins/chrome-kinds"];

describe("a place's Settings face hosted", { skip: BROWSER_SKIP }, () => {
	it("Inherit things off leaves out the rows from above; on, brings them back", async () => {
		const w = await pageWorld({ as: "owner", plugins: [THINGS_PROBE] });
		try {
			const piPlan = await w.thing("Pi plan", { kind: DocumentKind.name, workspace: w.pi });
			await w.probe("settings-hosted");
			const row = `[data-things-row="${piPlan}"]`;
			const toggle = "[data-things-shows-things]";
			await w.shows(`${FACE} [data-things-list] ${row} [data-things-from="${w.pi}"]`);
			await press(w, toggle);
			await w.page.browser.wait(`document.querySelector('${row}') === null`);
			assert.match(await w.page.browser.text("[data-things-inherit]"), /Off: nothing from Global/);
			await press(w, toggle);
			await w.shows(row);
			assert.equal(await w.page.browser.text("[data-things-inherit]"), "Inherit things");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
