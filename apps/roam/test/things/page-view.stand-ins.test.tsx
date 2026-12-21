// The page host's corrections (`src/things/page-view.ts`) under a modal route, on page stand-ins through the things
// plugin's `PageView` and the test app's apps: each correction of the page writes its address in place and keeps the
// modal route the entry has, written last (home's app picked, a target's app picked from its path, an arrival address
// resolved, a choice on the Settings face replaced away). Run with `node --import @earendil-works/pi-roam/v1/testing/page`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import testApp from "../plugins/test-app/web.tsx";

const pi = ids.workspace("pi");
const app = ids.workspace("app");

/** The modal route's field, as an address carries it last. */
const MODAL_ROUTE = "modal=x-test.modal-route/a";

/** The page as a frame draws it. */
function Frame() {
	return <PageView current={true} page={usePageView()} />;
}

let page: PageStandIns | undefined;

afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** Anna's page at `address`: Pi above her, the test app's place `App` (opening with its app) hers. */
async function opened(address: string): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				ticks: "inert",
				children: [
					{
						workspace: app,
						kind: ids.kind("roam-test-app.app"),
						name: "App",
						opensWith: { kind: "app", app: ids.view("roam-test-app.app") },
						ticks: ["move", "rename", "hide", "share"],
					},
				],
			},
			builtIns: ["things", "layout"],
			facets: [{ name: "test-app", facet: testApp }],
			address,
		},
		context,
	);
	page.render(<Frame />);
	return page;
}

describe("the page host's corrections under a modal route", () => {
	for (const [name, address, corrected] of [
		["home's app picked", `/?${MODAL_ROUTE}`, `/?app=roam-test-app.global&${MODAL_ROUTE}`],
		[
			"a target's app picked from its path",
			`/w/${pi}/${app}?${MODAL_ROUTE}`,
			`/w/${pi}/${app}?app=roam-test-app.app&${MODAL_ROUTE}`,
		],
		[
			"an arrival address resolved",
			`/at/w/${app}?${MODAL_ROUTE}`,
			`/w/${pi}/${app}?app=roam-test-app.app&${MODAL_ROUTE}`,
		],
		[
			"a choice on the Settings face replaced away",
			`/w/${pi}/${app}/settings?app=roam-test-app.app&${MODAL_ROUTE}`,
			`/w/${pi}/${app}/settings?${MODAL_ROUTE}`,
		],
	] as const)
		it(`keeps the modal route: ${name}`, async () => {
			const page = await opened(address);
			await waitFor(() => assert.equal(page.history.url, corrected));
			assert.deepEqual(page.history.urls(), [corrected], "in place");
		});
});
