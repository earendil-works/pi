// What the page draws over its main area (`src/things/modal-route-view.ts`, target §21 "Modal routes") on page
// stand-ins, with modal routes of the case's own: how its piece's changes become the page's history (`onPiece`) is one
// function while the modal route stays, whatever its piece (a hosted route's callbacks stay as they were), another for
// another modal route; a change of its piece asked as a step is made in place.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
} from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { navigate, type OnPiece } from "@earendil-works/pi-roam/v1/web";
import { modalRouteView, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { modalRoutePath } from "../../src/api/v1/web/route.ts";

const probe = plugin("x-modal-route-view");
const ONE = probe.modalRoute("one");
const TWO = probe.modalRoute("two");

const modalRoutes: PluginFacet<PiRoamPrincipal> = {
	name: "x-modal-route-view",
	facet: defineFacet((_host, self) => {
		modalRouteView(self, { id: ONE, component: () => null });
		modalRouteView(self, { id: TWO, component: () => null });
	}),
};

/** The page the cases start on. */
const PAGE = "/w/pi";

/** Each `onPiece` the reader drew with, by the modal route's piece as the address writes it. */
const seen = new Map<string, OnPiece>();

/** Reads what the page draws over its main area. */
function Reader() {
	const shown = useModalRouteView();
	if (shown.kind === "modal-route") seen.set(`${shown.modalRoute.id}/${shown.piece.join("/")}`, shown.onPiece);
	return null;
}

let page: PageStandIns | undefined;

afterEach(async () => {
	seen.clear();
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

/** Waits until the reader drew `key` (a modal route's id and its piece). */
const drew = (key: string) => waitFor(() => assert.ok(seen.has(key), `${key} drawn`));

// Review round 2 (lower priority): the callback was made anew at each piece, so a hosted route's changed with it.
describe("a modal route's onPiece", () => {
	it("is one function while the modal route stays, whatever its piece; another modal route's is another", async () => {
		page = await pageStandIns({ address: modalRoutePath(PAGE, ONE, ["a"]), facets: [modalRoutes] }, context);
		page.render(<Reader />);
		await drew(`${ONE}/a`);
		navigate(modalRoutePath(PAGE, ONE, ["b"]));
		await drew(`${ONE}/b`);
		assert.equal(seen.get(`${ONE}/a`), seen.get(`${ONE}/b`), "the same while the modal route stays");
		navigate(modalRoutePath(PAGE, TWO));
		await drew(`${TWO}/`);
		assert.notEqual(seen.get(`${TWO}/`), seen.get(`${ONE}/b`), "another for another modal route");
	});

	it("makes a change asked as a step in place", async () => {
		page = await pageStandIns({ address: PAGE, facets: [modalRoutes] }, context);
		page.render(<Reader />);
		navigate(modalRoutePath(PAGE, ONE, ["a"]));
		await drew(`${ONE}/a`);
		const before = page.log.moves.length;
		seen.get(`${ONE}/a`)!(["b"], "push");
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "replace", to: modalRoutePath(PAGE, ONE, ["b"]) }]);
	});
});
