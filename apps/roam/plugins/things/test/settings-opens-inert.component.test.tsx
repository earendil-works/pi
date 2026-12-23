// An app an inert row's Opens with names (`opens-with-choice.tsx`; target §18, §21) in a page, the chrome's page
// over the test app's apps (`test/plugins/test-app`), at a phone's width: it draws for a guest below the row, rooted
// there, while the row's own place is not available to her. The whole app's page (`settings-opens-inert.test.ts`): the
// desktop's run (ERNDL-1768).
// roam-test: plugins test/plugins/test-app

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { navigate, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { absent, present, worldPage } from "../../../test/world-page.tsx";

/** The page's root, as the page draws it: the chrome's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

describe("an app an inert row's Opens with names", () => {
	it("draws for a guest below it, rooted there; the row's own place not available to her (phone)", async () => {
		// Pi > Team (inert to the guest, opening with the test app's global app) > C, the one place she is in.
		const { page } = await worldPage(
			{
				as: "outsider",
				builtIns: ["chrome", "things", "preferences"],
				facets: [{ name: "test-app", facet: testApp }],
				viewport: PHONE,
			},
			async ({ pi, team, things, place, role }) => {
				await things.setOpensWith({
					workspace: team,
					opensWith: { kind: "app", app: ids.view("roam-test-app.global") },
				});
				const c = await place("C");
				await role(c, "viewer");
				return { address: `/w/${pi}/${team}/${c}` };
			},
		);
		page.render(<Root />);
		const app = await present("[data-app]");
		await waitFor(() => assert.equal(app.dataset.app, "roam-test-app.global", "its app"));
		assert.equal(app.dataset.root, page.team, "rooted at the inert row");
		assert.ok(absent("[data-things-not-available]"), "C is available to her");
		navigate(`/w/${page.pi}/${page.team}`);
		await present("[data-things-not-available]");
	});
});
