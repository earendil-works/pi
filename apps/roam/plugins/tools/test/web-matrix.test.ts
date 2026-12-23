// The coding tools' Settings part on a page (testing.md, "UI tests"): Pi's seeded coding tools opened at Team (no view:
// their Settings face shows the part), one switch per tool, all on, read only for the owner (Admin from above): a thing
// from above is read only here, Override here changes it here. One run, the owner's on a phone, on the real server;
// every page person's is `web.component.test.tsx`'s (ERNDL-1768). Its own file, apart from `web.test.ts`'s cases, so the mutation
// check runs those within its limit per file. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { seeded, switchesShown } from "./tools-page.ts";

describe("the coding tools' Settings part on a page", { skip: BROWSER_SKIP }, () => {
	it("coding-tools-settings as the owner (phone)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport: PHONE });
		try {
			await w.probe("settings-thing", { t: await seeded(w) });
			// Pi's from above: read only at Team, whoever reads it (the owner switches them on Pi's own face).
			await switchesShown(w, false);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
