// Where something comes from (`from-label.tsx`; its words in a component test: `from-label.component.test.tsx`) in a
// browser: one guest's page reading "from Global" for a row from Pi. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN` (ERNDL-1768).

import { describe } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { DESKTOP_LIGHT, onPages } from "../../../test/page-tools.ts";

describe("FromLabel in a browser", { skip: BROWSER_SKIP }, () => {
	onPages("from-label", [{ as: "guest", look: DESKTOP_LIGHT }], async (w) => {
		await w.probe("from", { from: w.pi });
		await w.page.browser.wait(`document.querySelector("[data-things-from]")?.textContent === "from Global"`);
	});
});
