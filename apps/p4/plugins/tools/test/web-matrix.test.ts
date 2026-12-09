// The coding tools' Settings part on every page (testing.md, "UI tests"): Pi's seeded coding tools opened at Team (no
// view: their Settings face shows the part), one switch per tool, all on; the owner (Admin from above) can switch them,
// an Editor or a guest of Team sees them read only (Participant or Viewer on a thing from above); each at the phone's
// and the desktop's widths, light and dark. Its own file, apart from `web.test.ts`'s cases, so the mutation check runs
// those within its limit per file. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import { describe } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { onEveryPage } from "../../things/test/page-world.ts";
import { seeded, switchesShown } from "./tools-page.ts";

describe("the coding tools' Settings part on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("coding-tools-settings", async (w, role) => {
		await w.probe("settings-thing", { t: await seeded(w) });
		// Pi's from above: the owner is Admin there; Team's Editor is at most Participant on it, its guest a Viewer.
		await switchesShown(w, role === "owner");
	});
});
