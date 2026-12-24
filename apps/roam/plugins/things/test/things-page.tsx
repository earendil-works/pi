// The things components' tests in a real page: the things probe (`test/plugins/things-probe`) drawing one component as
// written, over a tree each case makes on its server, below Pi and Team.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, useRegistry, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import type { ReactNode } from "react";
import probeWeb from "../../../test/plugins/things-probe/web.tsx";
import { type Tree, worldPage } from "../../../test/world-page.tsx";

export { absent, BY, gone, present } from "../../../test/world-page.tsx";

/** What the probe draws: its name (`?probe=`), its workspace (Team by default), and its own parameters. */
export type Shown = {
	readonly probe: string;
	readonly w?: WorkspaceId;
	readonly params?: Readonly<Record<string, string>>;
	/** The text whose first frame is held back, with every frame after it, from the page's first draw (`page.frames`). */
	readonly gate?: string;
	/** Drawn beside the probe, in the same renders (`Makes`). */
	readonly beside?: ReactNode;
};

/**
 * A page of `options` with the probe's page drawn and loaded (only drawn where a `gate` holds frames back), showing what `tree` answers once it made the case's rows;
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
	const { gate, beside } = made.shown;
	if (gate !== undefined) page.frames.gate(gate);
	page.render(
		<>
			<ProbeRoot />
			{beside}
		</>,
	);
	if (gate === undefined) await page.loaded();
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

/**
 * The kinds `workspace` offers the reader to make, in `data-makes`, read as the add sheet reads them: once it says a kind
 * is gone, the sheet has drawn without it too.
 */
export function Makes({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, NOTHING_READ);
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	return <span data-makes={makes?.join(" ")} hidden />;
}

const NOTHING_READ = [] as const;

/** The page's root, as the page draws it. */
function ProbeRoot() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}
