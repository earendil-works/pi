// The stand-in tests converted to component tests in a page so far (`test/in-page-prototype/` and, beside the code they test, `*.in-page.tsx`), run in one page: the
// chrome's corner button, the panes' command scopes, the confirm popover, the rail's foot, the model picker. `FILES` runs
// others in their place. Skipped without `PI_ROAM_BROWSER_TESTS=1`.

import { join } from "node:path";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { runInPage } from "../src/api/v1/testing/in-page/run-in-page.ts";

const FILES = [
	"test/in-page-prototype/pane-scopes.tsx",
	"test/in-page-prototype/corner-button.tsx",
	"plugins/things/test/confirm-popover.in-page.tsx",
	"plugins/coding/test/rail-foot.in-page.tsx",
	"plugins/providers/test/model-picker.in-page.tsx",
	"test/in-page-prototype/counter/test/counter-view.tsx",
];

if (BROWSER_SKIP === false)
	await runInPage(process.env.FILES?.split(" ") ?? FILES.map((name) => join(import.meta.dirname, "..", name)));
