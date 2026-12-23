// The page with no root (`src/web/no-root.tsx`) in a browser, at the desktop's and the phone's widths: once its
// plugins loaded and none fills `PageRoot` (the chrome left out, a stand-in for it failing to build, another throwing
// at its setup), the page shows Elanor's empty state with the command line's repair, naming no plugin and never saying
// to turn one off, instead of a blank page. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (loading a page after applying broken plugins)

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { messages } from "../src/web/messages.ts";
import { pluginFile } from "./support.ts";

/** What the notice shows: its Elanor parts, its words, and whether it fits the window's width. */
const SHOWN = `(() => {
	const view = document.querySelector(".pi-roam-no-root");
	return {
		elanor: [...view.querySelectorAll("[class]")].some((part) => /empty-state/.test(part.className)),
		title: view.querySelector("h1")?.textContent,
		descriptions: [...view.querySelectorAll("p")].map((line) => line.textContent),
		fits: document.documentElement.scrollWidth === innerWidth,
	};
})()`;

describe("the page with no root", { skip: BROWSER_SKIP }, () => {
	for (const [at, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`shows the repair at the command line, without the chrome, ${at}`, async () => {
			const page = await openPage({ plugins: [], leaveOut: ["chrome"], as: owner, viewport }, context);
			try {
				await page.open("/");
				await page.browser.wait(`document.querySelector(".pi-roam-no-root h1") !== null`);
				assert.deepEqual(await page.browser.evaluate(SHOWN), {
					elanor: true,
					title: messages("noRoot"),
					descriptions: [messages("noRootRepair")],
					fits: true,
				});
				assert.deepEqual(page.browser.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}

	it("shows it when what would fill the root fails to build or throws at its setup", async () => {
		const page = await openPage({ plugins: [], leaveOut: ["chrome"], as: owner, viewport: DESKTOP }, context);
		try {
			// Neither contributes its root: one's build fails (an import of nothing), the other throws before it would.
			await writeFile(
				await pluginFile(page.server.userRoot, "unbuilt-root", "web.ts"),
				'import "./nowhere.ts";\nexport default {};\n',
			);
			await writeFile(
				await pluginFile(page.server.userRoot, "thrown-root", "web.ts"),
				'throw new Error("thrown-root: broken in the page");\nexport default {};\n',
			);
			await page.server.apply(context);
			await page.open("/");
			await page.browser.wait(`document.querySelector(".pi-roam-no-root h1") !== null`);
			const text = await page.browser.evaluate<string>(`document.querySelector(".pi-roam-no-root").textContent`);
			for (const named of ["unbuilt-root", "thrown-root", "chrome", "turn off"])
				assert.ok(!text.includes(named), named);
		} finally {
			await page.close(context);
		}
	});
});
