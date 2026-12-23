// A plugin source the device policy requires, in its plugin's view (`source-section.tsx`) in a page of its own on a real
// server that started under that policy (`plugins-root-policy-source.ts`): it says so, and
// offers no Remove; no automatic check runs there, so none ran until one is asked for.
// roam-test: server plugins/chrome/test/plugins-root-policy-source.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { present } from "../../../test/world-page.tsx";
import { pluginNamed, pluginsApp, viewAt } from "./plugins-app.tsx";

describe("the Plugins page's plugin sources", () => {
	it("says the device policy requires its sources, and offers no Remove for them", async () => {
		const page = await pluginsApp({ address: viewAt(pluginNamed("acme.given")) });
		assert.match((await present("[data-chrome-source-label]")).textContent ?? "", /Required by device policy/);
		await page.loaded();
		assert.ok(document.querySelector('[data-chrome-source-act="remove"]') === null, "the device policy's");
	});

	it("says no check for updates ran yet, until one did by hand", async () => {
		const page = await pluginsApp();
		const said = async () => (await present("[data-chrome-plugins-check]")).textContent ?? "";
		await present("[data-chrome-plugins-automatic][data-disabled]");
		await page.loaded();
		assert.match(await said(), /Not checked yet/);
		await page.user.click(await present("[data-chrome-plugins-check] button"));
		await waitFor(async () => assert.match(await said(), /Checked .*\d/));
	});
});
