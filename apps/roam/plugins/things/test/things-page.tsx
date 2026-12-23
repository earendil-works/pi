// The things components' tests in a real page: the things probe (`test/plugins/things-probe`) drawing one component as
// written, over a tree each case makes on its server, below Pi and Team.

import type { AnyKind, KindName, Rung, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { TestThings } from "@earendil-works/pi-roam/v1/testing";
import { ids, Place, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type CaseWorld,
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
	type Remote,
} from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import probeWeb from "../../../test/plugins/things-probe/web.tsx";

/** What the case's rows are written by. */
export const BY = { kind: "plugin", plugin: ids.plugin("pi.testing") } as const;

/** The case's server to make a tree on: things and places in Team unless said, the reader's roles beside its own there. */
export type Tree = CaseWorld & {
	readonly things: Remote<TestThings>;
	thing(Kind: AnyKind, name: string, workspace?: WorkspaceId, input?: object): Promise<ThingId>;
	place(name: string, parent?: WorkspaceId, kind?: { readonly name: KindName }): Promise<WorkspaceId>;
	/** Gives the reader `role` in `workspace`. */
	role(workspace: WorkspaceId, role: Rung): Promise<void>;
};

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
	options: ComponentPageOptions & { readonly viewport?: Viewport },
	tree: (at: Tree) => Promise<T>,
): Promise<T & { readonly page: ComponentPage; go(shown: Shown): Promise<void> }> {
	let made: T | undefined;
	let team!: WorkspaceId;
	const page = await componentPage({
		...options,
		builtIns: ["things", ...(options.builtIns ?? [])],
		facets: [{ name: "things-probe", facet: probeWeb }, ...(options.facets ?? [])],
		address: async (world, things) => {
			({ team } = world);
			made = await tree(treeOf(world, things));
			return addressOf(made, team);
		},
	});
	page.render(<ProbeRoot />);
	await page.loaded();
	return {
		...made!,
		page,
		go: async (shown) => {
			navigate(addressOf(shown, team));
			await page.loaded();
		},
	};
}

function treeOf(world: CaseWorld, things: Remote<TestThings>): Tree {
	const { team, person } = world;
	return {
		...world,
		things,
		thing: (Kind, name, workspace = team, input = {}) =>
			things.make({ kind: Kind.name, workspace, name, input, by: BY }),
		place: (name, workspace = team, kind = Place) =>
			things.makeWorkspace({ kind: kind.name, workspace, name, input: {}, by: BY }),
		role: async (workspace, role) => {
			await things.setRole({ workspace, party: { kind: "person", person }, role, source: BY, by: BY });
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

/** The element `selector` finds, once there. */
export function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		if (found === null) throw new Error(`nothing is ${selector}`);
		return found;
	});
}

/** Whether `selector` finds nothing now: say so only of a page that has all it asked for (`page.loaded()`). */
export const absent = (selector: string) => document.querySelector(selector) === null;

/** Waits until `selector` finds nothing. */
export async function gone(selector: string): Promise<void> {
	await waitFor(() => {
		if (!absent(selector)) throw new Error(`something is still ${selector}`);
	});
}
