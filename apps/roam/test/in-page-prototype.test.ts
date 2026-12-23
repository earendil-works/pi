// The stand-in tests converted to component tests in a page so far (`test/in-page-prototype/`), run in one page: the
// chrome's corner button, the panes' command scopes, the confirm popover, the rail's foot, the model picker. `FILES` runs
// others in their place. Skipped without `PI_ROAM_BROWSER_TESTS=1`.

import { join } from "node:path";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { runInPage } from "../src/api/v1/testing/in-page/run-in-page.ts";

const FILES = [
	"pane-scopes",
	"corner-button",
	"confirm-popover",
	"rail-foot",
	"model-picker",
	"counter/test/counter-view",
];

if (BROWSER_SKIP === false)
	await runInPage(
		process.env.FILES?.split(" ") ??
			FILES.map((name) => join(import.meta.dirname, "in-page-prototype", `${name}.tsx`)),
	);
