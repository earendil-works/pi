// Whether home plays the Pi Roam intro (`home-app.tsx`'s `useIntro`), in a page: with a model provider reaching a new
// session at Pi, home skips the intro, and reads nothing it never uses (no read warning once it unmounts; the page fails
// the case on one).
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { AppProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { modelProvider } from "../../../test/component-world.node.ts";
import { HomeAppView } from "../home-app.tsx";

/** Home's props at home: no root, path or focus, its piece none. */
const AT_HOME: AppProps = {
	root: null,
	path: [],
	focus: null,
	route: { value: undefined, inner: [], go: () => {}, replace: () => {} },
};

describe("home's intro", () => {
	// Live warning: with a provider in, home read `complete` and never used it.
	it("skips the intro once a provider reaches a new session, reading nothing it never uses", async () => {
		const page = await componentPage({ as: "owner" });
		await modelProvider(page.pi, page.person, "Radius");
		// The list known whole before home reads it, as another part of the page holding it leaves it: its first answer has
		// the provider, so home decides without asking whether the list is complete.
		const models = await page.host.get(SessionModels, { workspace: page.pi, agents: "new" }, context);
		await until(models.complete, (complete) => complete === true, context);
		page.render(<HomeAppView {...AT_HOME} />);
		await waitFor(() => assert.ok(document.querySelector(`[data-home-view="skip"]`) !== null, "decided: no intro"));
		assert.ok(document.querySelector("[data-home-intro]") === null, "no intro");
		await page.loaded();
		// Its unmount tells of a member read and never used, before the page closes.
		page.render(null);
		await waitFor(() => assert.ok(document.querySelector("[data-home-view]") === null));
		assert.deepEqual(page.errors, []);
	});
});
