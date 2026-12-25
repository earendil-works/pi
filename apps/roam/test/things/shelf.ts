// The shelf plugin (`test/plugins/shelf`: thing kinds letting people in at different rungs, a mark, Selections over them)
// as a test host of the things layer alone loads it, and its facet as an edit or its removal leaves it: the page's rung
// raised, or none of its kinds registered.

import { defineFacet, type PiRoamPrincipal, type PluginFacet, type Rung, viewer } from "@earendil-works/pi-roam/v1";
import { serveMarks, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	Draft,
	Lent,
	Page,
	Policed,
	pageAt,
	SHELF_SELECTIONS,
	SHELF_THINGS,
	Starred,
	Tool,
} from "../plugins/shelf/contract.ts";
import { shelfPlugin } from "../plugins/shelf/plugin.ts";
import { TestArea, TestSession } from "./kinds.ts";

/** The names of its thing kinds, what the random writes make. */
export const SHELF_KINDS = SHELF_THINGS.map(({ name }) => name);

/** The areas and sessions below a workspace, by name: a Selection of no thing. */
export const PlacesBelow = shelfPlugin.selection("places-below", {
	kinds: [TestArea, TestSession],
	depth: "everything",
	sort: [{ by: "name", dir: "asc" }],
});

/** The areas and sessions below a workspace, grouped by where they are: a Selection of no thing, by place. */
export const PlacesByPlace = shelfPlugin.selection("places-by-place", {
	kinds: [TestArea, TestSession],
	depth: "everything",
	group: "where",
	sort: [{ by: "name", dir: "asc" }],
});

/** The plugin's name as the test host knows it: what a reload names. */
export const SHELF_PLUGIN = shelfPlugin.name;

/** The plugin served with a page read at `page` (Viewer), or, `kinds` false, with none of its thing kinds. */
export function shelfFacet({ page = viewer, kinds = true }: { readonly page?: Rung; readonly kinds?: boolean } = {}) {
	return defineFacet((host) => {
		serveMarks(host, [Starred]);
		serveSelections(host, [...SHELF_SELECTIONS, PlacesBelow, PlacesByPlace]);
		if (!kinds) return;
		thingServer(host, page === viewer ? Page : pageAt(page), { implement: () => ({}) });
		thingServer(host, Draft, { implement: () => ({}) });
		thingServer(host, Lent, { implement: () => ({}) });
		thingServer(host, Tool, { implement: () => ({}) });
		thingServer(host, Policed, { implement: () => ({}), policy: { restrict: {} } });
	});
}

/** The plugin as a host loads it. */
export const SHELF: PluginFacet<PiRoamPrincipal> = { name: SHELF_PLUGIN, facet: shelfFacet() };
