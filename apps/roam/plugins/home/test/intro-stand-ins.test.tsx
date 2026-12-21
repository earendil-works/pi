// Whether home plays the Pi Roam intro (`home-app.tsx`'s `useIntro`), on page stand-ins: with a model provider reaching
// a new session at Pi, home skips the intro, and reads nothing it never uses (no read warning once it unmounts; the
// page fails the case on one).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, ordered } from "@earendil-works/pi-roam/v1";
import { ListedProvider, ModelProviderV2, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import type { AppProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { HomeAppView } from "../home-app.tsx";
import { animationsDoneAtOnce } from "./animations.ts";

const pi = ids.workspace("pi");

/** The models a new session's agents get at Pi: one provider, the list whole. */
const MODELS: StandIn = {
	serve: (host) => {
		const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), [
			{ provider: ids.thing("radius", ModelProviderV2), name: "Radius", at: 0 },
		]);
		listed.serve(host);
		host.serve(
			SessionModels,
			(_params, _principal, _admitted, self) => ({
				complete: constant(true),
				providers: constant([ids.thing("radius", ModelProviderV2)]),
				listed: listed.list(self, "listed").value,
				definition: async () => null,
				list: async () => [],
				typed: async () => [],
			}),
			{ admit: () => constant(allow({})) },
		);
	},
};

/** Home's props at home: no root, path or focus, its piece none. */
const AT_HOME: AppProps = {
	root: null,
	path: [],
	focus: null,
	route: { value: undefined, inner: [], go: () => {}, replace: () => {} },
};

describe("home's intro", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	// Live warning: with a provider in, home read `complete` and never used it.
	it("skips the intro once a provider reaches a new session, reading nothing it never uses", async (t) => {
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Pi" },
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				serve: [MODELS],
			},
			context,
		);
		animationsDoneAtOnce();
		// No canvas for the hero's tagline: jsdom also logs an error when asked for a context.
		t.mock.method(HTMLCanvasElement.prototype, "getContext", () => null);
		page.render(<HomeAppView {...AT_HOME} />);
		await waitFor(() => assert.ok(document.querySelector(`[data-home-view="skip"]`) !== null, "decided: no intro"), {
			timeout: 10_000,
		});
		assert.ok(document.querySelector("[data-home-intro]") === null, "no intro");
		const closing = page;
		page = undefined;
		// Its close unmounts home, then throws naming any warning (a member read and never used is told at the unmount).
		await closing.close(context);
		assert.deepEqual(closing.warnings, []);
		assert.deepEqual(closing.errors, []);
	});
});
