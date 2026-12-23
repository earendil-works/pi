// A plugin's view in the owner's Plugins app (`plugin-view.tsx`) over more plugins than the page's object gives at first
// (`plugins-root-many.ts`), in a page of its own on the real server: a plugin past the rows loaded is found by loading
// more, a window at a time, the next asked once the call out answered; one gone while its view shows says so, also after
// an ask for more failed.
// roam-test: server plugins/chrome/test/plugins-root-many.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { navigate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { gone, present } from "../../../test/world-page.tsx";
import { callsOf, LIST, pluginNamed, pluginsApp, viewAt } from "./plugins-app.tsx";
import { applied, rootFiles } from "./plugins-case.node.ts";

/** The last plugin's view: two windows past the first. */
const LAST = viewAt(pluginNamed("acme.last"));

describe("the owner's Plugins page", () => {
	// Astra, final review of ERNDL-1838: the third window was never asked while the second's call still answered.
	it("finds a plugin two windows past the rows loaded, the next asked once the call out answered", async () => {
		const page = await pluginsApp({ address: LAST });
		await present('[data-chrome-plugin-view="zz-last"]');
		assert.equal(callsOf(page, "more").length, 2);
	});

	// Astra, recheck of ERNDL-1838's final review: a failed ask's Retry stood after the list ended, the row removed.
	it("says a plugin gone, not a failed ask, once the list ends after the ask failed", async () => {
		const page = await pluginsApp({ address: LIST });
		await present("[data-chrome-plugins-more]");
		await page.loaded();
		page.calls.refuse(ControlPlugins, "more", new Error("unavailable"));
		navigate(LAST);
		await present("[data-chrome-plugin-retry]");
		// The rows past the first window go: the list loaded so far is all of it now.
		await rootFiles(
			Object.fromEntries([
				...Array.from({ length: 400 }, (_, n) => [`zy-${String(n).padStart(3, "0")}`, null]),
				["zz-last", null],
			]),
		);
		await applied();
		await present("[data-chrome-plugin-gone]");
		await gone("[data-chrome-plugin-retry]");
		assert.equal(callsOf(page, "more").length, 1);
	});

	it("finds a plugin past the rows loaded so far, and says one gone isn't here any more", async () => {
		await pluginsApp({ address: LAST });
		await present('[data-chrome-plugin-view="zz-last"]');
		await rootFiles({ "zz-last": null });
		await applied();
		await present("[data-chrome-plugin-gone]");
		await waitFor(() =>
			assert.equal(document.querySelector("[data-chrome-plugin-gone] a")?.getAttribute("href"), LIST),
		);
	});
});
