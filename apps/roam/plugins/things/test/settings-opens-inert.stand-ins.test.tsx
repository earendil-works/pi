// An app an inert row's Opens with names (`opens-with-choice.tsx`; target §18, §21) on page stand-ins, the chrome's page
// over the test app's apps (`test/plugins/test-app`), at a phone's width: it draws for a guest below the row, rooted
// there, while the row's own place is not available to her. In a browser (`settings-opens-inert.test.ts`): the
// desktop's run, on the World's standing of a guest (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { PI, PLACE } from "./things-stand-ins.tsx";

const a = ids.workspace("a");
const c = ids.workspace("c");

/** Pi > A (inert to the guest, opening with the test app's global app) > C (where she is present). */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	ticks: "inert",
	children: [
		{
			workspace: a,
			kind: PLACE,
			name: "A",
			ticks: "inert",
			opensWith: { kind: "app", app: ids.view("roam-test-app.global") },
			children: [{ workspace: c, kind: PLACE, name: "C", ticks: [] }],
		},
	],
};

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The page's root, as the page draws it: the chrome's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** The guest Kim's page at `address`, the chrome's root drawn. */
async function opened(address: string): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			as: { person: ids.person("kim"), name: "Kim" },
			tree: TREE,
			builtIns: ["chrome", "things", "preferences"],
			facets: [{ name: "test-app", facet: testApp }],
			address,
			viewport: PHONE,
		},
		context,
	);
	page.render(<Root />);
	return page;
}

describe("an app an inert row's Opens with names, on stand-ins", () => {
	it("draws for a guest below it, rooted there; the row's own place not available to her (phone)", async () => {
		await opened(`/w/${PI}/${a}/${c}`);
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLElement>("[data-app]")?.dataset.app,
				"roam-test-app.global",
				"its app",
			),
		);
		assert.equal(document.querySelector<HTMLElement>("[data-app]")?.dataset.root, a, "rooted at the inert row");
		await page!.close(context);
		page = undefined;
		await opened(`/w/${PI}/${a}`);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-things-not-available]") !== null, "A itself not available to her"),
		);
	});
});
