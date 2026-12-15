// Where something comes from (`from-label.tsx`; its words on page stand-ins: `from-label.stand-ins.test.tsx`) in a
// browser: one guest's page reading "from Global" for a row from Pi. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN` (ERNDL-1768).

import { describe } from "node:test";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { onPages } from "../../../test/page-tools.ts";

describe("FromLabel in a browser", { skip: BROWSER_SKIP }, () => {
	onPages("from-label", [{ as: "guest", look: { viewport: DESKTOP, colorScheme: "light" } }], async (w) => {
		await w.probe("from", { from: w.pi });
		await w.page.browser.wait(`document.querySelector("[data-things-from]")?.textContent === "from Global"`);
	});
});
