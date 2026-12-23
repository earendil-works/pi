// The owner's Plugins page (`plugins-page.tsx`) in a page of its own on a real server whose device policy leaves the
// owner's plugin folders out (`plugins-root-own-folder-off.ts`): it says so, with the file that says it.
// roam-test: server plugins/chrome/test/plugins-root-own-folder-off.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { present } from "../../../test/world-page.tsx";
import { pluginsApp } from "./plugins-app.tsx";

describe("the owner's Plugins page", () => {
	it("says the owner's folders aren't loaded, and the device policy's file that says so", async () => {
		const page = await pluginsApp();
		assert.match(
			(await present("[data-chrome-plugins-own-folder]")).textContent ?? "",
			/^Your plugin folders \(pi-roam paths: plugins\) aren't loaded: set by device policy \(.*\/pi\.json\)$/,
		);
		await page.loaded();
	});
});
