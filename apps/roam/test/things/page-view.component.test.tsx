// The page host's corrections (`src/things/page-view.ts`) under a modal route, in a page through the things
// plugin's `PageView` and the test app's apps: each correction of the page writes its address in place and keeps the
// modal route the entry has, written last (home's app picked, a target's app picked from its path, an arrival address
// resolved, a choice on the Settings face replaced away).
// roam-test: plugins test/plugins/test-app

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { TestApp } from "../plugins/test-app/contract.ts";
import testApp from "../plugins/test-app/web.tsx";
import { entries, here, worldPage } from "../world-page.tsx";

/** The modal route's field, as an address carries it last. */
const MODAL_ROUTE = "modal=x-test.modal-route/a";

/** The page as a frame draws it. */
function Frame() {
	return <PageView current={true} page={usePageView()} />;
}

/** The page of an Admin of the test app's place `App` in Pi (opening with its app), at the address `at` makes. */
async function opened(at: (pi: WorkspaceId, app: WorkspaceId) => string) {
	const { page, pi, app } = await worldPage(
		{ as: "outsider", builtIns: ["things", "layout"], facets: [{ name: "test-app", facet: testApp }] },
		async ({ pi, place, role }) => {
			const app = await place("App", pi, TestApp);
			await role(app, "admin");
			return { pi, app, address: at(pi, app) };
		},
	);
	page.render(<Frame />);
	return { pi, app };
}

describe("the page host's corrections under a modal route", () => {
	for (const [name, address, corrected] of [
		["home's app picked", () => `/?${MODAL_ROUTE}`, () => `/?app=roam-test-app.global&${MODAL_ROUTE}`],
		[
			"a target's app picked from its path",
			(pi: string, app: string) => `/w/${pi}/${app}?${MODAL_ROUTE}`,
			(pi: string, app: string) => `/w/${pi}/${app}?app=roam-test-app.app&${MODAL_ROUTE}`,
		],
		[
			"an arrival address resolved",
			(_pi: string, app: string) => `/at/w/${app}?${MODAL_ROUTE}`,
			(pi: string, app: string) => `/w/${pi}/${app}?app=roam-test-app.app&${MODAL_ROUTE}`,
		],
		[
			"a choice on the Settings face replaced away",
			(pi: string, app: string) => `/w/${pi}/${app}/settings?app=roam-test-app.app&${MODAL_ROUTE}`,
			(pi: string, app: string) => `/w/${pi}/${app}/settings?${MODAL_ROUTE}`,
		],
	] as const)
		it(`keeps the modal route: ${name}`, async () => {
			const { pi, app } = await opened(address);
			await waitFor(() => assert.equal(here(), corrected(pi, app)));
			assert.deepEqual(entries(), [corrected(pi, app)], "in place");
		});
});
