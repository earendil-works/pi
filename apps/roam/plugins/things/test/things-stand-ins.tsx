// The things components' page tests on page stand-ins (the browser's `pageWorld` with the things probe,
// `test/plugins/things-probe`): the probe's page at `/w/<w>?probe=<name>&w=<w>&…` drawing one component as written,
// beside the things plugin's real page facet (and the built-ins a case names), on a tree the case seeds: Pi > Team by
// default, the reader Anna with the ticks the case gives each place and thing.

import { BACKGROUND_CONTEXT, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, type PageStandInsOptions, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import type { ReactNode } from "react";
import probeWeb from "../../../test/plugins/things-probe/web.tsx";

export const PI = ids.workspace("pi");
export const TEAM = ids.workspace("team");

/** The reader: Anna. */
export const ANNA = ids.person("anna");

/** The places test plugin's place kind (Team's, as `pageWorld` makes it). */
export const PLACE = ids.kind("pi.test-places.place");

/** The page's root, as the page draws it: the probe's page. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/**
 * The probe's page drawing `probe` on workspace `w` (Team by default) with the probe's own `params`, at `viewport`, on
 * `options` (`tree` at least), drawn; the reader Anna unless `as` says otherwise.
 */
export async function thingsProbe(
	probe: string,
	params: Readonly<Record<string, string>>,
	options: Omit<PageStandInsOptions, "address" | "facets" | "viewport"> & {
		readonly w?: WorkspaceId;
		readonly viewport?: Viewport;
		readonly facets?: PageStandInsOptions["facets"];
		/** What the case draws beside the probe's page (a reader of what the component reads, to wait on its answer). */
		readonly beside?: ReactNode;
		/** The text whose first frame the gate holds back, with every frame after it, from the page's first render. */
		readonly gate?: string;
	},
): Promise<PageStandIns> {
	const { w = TEAM, viewport, facets = [], beside, gate, ...rest } = options;
	const query = new URLSearchParams({ probe, w, ...params });
	const page = await pageStandIns(
		{
			as: { person: ANNA, name: "Anna" },
			...rest,
			// The places test plugin's place as the server views it: a workspace kind holding places and things.
			workspaceKinds: [Place, ...(rest.workspaceKinds ?? [])],
			builtIns: ["things", ...(rest.builtIns ?? [])],
			facets: [{ name: "things-probe", facet: probeWeb }, ...facets],
			address: `/w/${w}?${query}`,
			...(viewport === undefined ? {} : { viewport }),
		},
		BACKGROUND_CONTEXT,
	);
	if (gate !== undefined) page.frames.gate(gate);
	page.render(
		<>
			<Root />
			{beside}
		</>,
	);
	return page;
}
