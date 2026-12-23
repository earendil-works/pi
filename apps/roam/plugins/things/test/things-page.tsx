// The things components' tests in a real page: the things probe (`test/plugins/things-probe`) drawing one component as
// written, over a tree each case makes on its server, below Pi and Team.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import probeWeb from "../../../test/plugins/things-probe/web.tsx";
import { type Tree, worldPage } from "../../../test/world-page.tsx";

export { absent, BY, gone, present } from "../../../test/world-page.tsx";

/** What the probe draws: its name (`?probe=`), its workspace (Team by default), and its own parameters. */
export type Shown = {
	readonly probe: string;
	readonly w?: WorkspaceId;
	readonly params?: Readonly<Record<string, string>>;
};

/**
 * A page of `options` with the probe's page drawn and loaded, showing what `tree` answers once it made the case's rows;
 * what else `tree` answers comes back beside the page. `go` shows something else on the same page.
 */
export async function thingsPage<T extends Shown>(
	options: Omit<ComponentPageOptions, "address">,
	tree: (at: Tree) => Promise<T>,
): Promise<T & { readonly page: ComponentPage; go(shown: Shown): Promise<void> }> {
	const { page, ...made } = await worldPage(
		{
			...options,
			builtIns: ["things", ...(options.builtIns ?? [])],
			facets: [{ name: "things-probe", facet: probeWeb }, ...(options.facets ?? [])],
		},
		async (at) => {
			const shown = await tree(at);
			return { shown, address: addressOf(shown, at.team) };
		},
	);
	page.render(<ProbeRoot />);
	await page.loaded();
	return {
		...made.shown,
		page,
		go: async (shown) => {
			navigate(addressOf(shown, page.team));
			await page.loaded();
		},
	};
}

/** The probe's address, as `pageWorld`'s `probe` makes it. */
function addressOf({ probe, w, params }: Shown, team: WorkspaceId): string {
	return `/w/${w ?? team}?${new URLSearchParams({ probe, w: w ?? team, ...params })}`;
}

/** The page's root, as the page draws it. */
function ProbeRoot() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}
