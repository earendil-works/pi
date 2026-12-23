// A component test's world on its real server: places, things and the reader's roles made before the page opens
// (`worldPage`), for what a page stand-in's `tree` was, and the waits for what a page draws. What each person may do is
// the server's own answer: a role in a place, never a list of ticks.

import type { AnyKind, KindName, PersonId, Rung, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids, Place, type TestThings } from "@earendil-works/pi-roam/v1/testing";
import {
	type CaseWorld,
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
	type Remote,
} from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";

/** What the case's rows are written by. */
export const BY = { kind: "plugin", plugin: ids.plugin("pi.testing") } as const;

/** The case's server to make a tree on: Pi, Team below it and the reader with their role there are made already. */
export type Tree = CaseWorld & {
	/** The things layer as server code: every other write and read (`setSwitch`, `createInvite`, `rolesAt`, …). */
	readonly things: Remote<TestThings>;
	/** Makes a thing of `Kind`, in Team unless said. */
	thing(Kind: AnyKind, name: string, workspace?: WorkspaceId, input?: object): Promise<ThingId>;
	/** Makes a place right below `parent` (Team unless said), or a workspace of `kind` there. */
	place(name: string, parent?: WorkspaceId, kind?: { readonly name: KindName }, input?: object): Promise<WorkspaceId>;
	/** Makes a person, with `role` in Team where given. */
	someone(name: string, role?: Rung): Promise<PersonId>;
	/** Gives the reader, or `person`, `role` in `workspace`, or on `thing` there; `none` shuts them out of it. */
	role(
		workspace: WorkspaceId,
		role: Rung | "none",
		to?: { readonly person?: PersonId; readonly thing?: ThingId },
	): Promise<void>;
};

/**
 * The case's page, opened once `tree` has made its rows; what `tree` answers comes back beside it, and its `address`, if
 * it answers one, is where the page opens. Nothing is drawn yet: `page.render(…)`, then `await page.loaded()`.
 */
export async function worldPage<T extends object>(
	options: Omit<ComponentPageOptions, "address">,
	tree: (at: Tree) => Promise<T>,
): Promise<T & { readonly page: ComponentPage }> {
	let made: T | undefined;
	const page = await componentPage({
		...options,
		address: async (world, things) => {
			made = await tree(treeOf(world, things));
			return (made as { readonly address?: string }).address ?? "/";
		},
	});
	return { ...made!, page };
}

function treeOf(world: CaseWorld, things: Remote<TestThings>): Tree {
	const { team, person: reader } = world;
	const role: Tree["role"] = async (workspace, role, { person = reader, thing } = {}) => {
		const at = thing === undefined ? { workspace } : { workspace, thing };
		await things.setRole({ ...at, party: { kind: "person", person }, role, source: BY, by: BY });
	};
	return {
		...world,
		things,
		role,
		thing: (Kind, name, workspace = team, input = {}) =>
			things.make({ kind: Kind.name, workspace, name, input, by: BY }),
		place: (name, workspace = team, kind = Place, input = {}) =>
			things.makeWorkspace({ kind: kind.name, workspace, name, input, by: BY }),
		someone: async (name, rung) => {
			const person = await things.createPerson({ name, madeBy: BY });
			if (rung !== undefined) await role(team, rung, { person });
			return person;
		},
	};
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

/** Whether every value `refs` hold weakly is gone once the page's garbage was collected, given a few rounds. */
export async function collected(page: ComponentPage, refs: readonly WeakRef<object>[]): Promise<boolean> {
	for (let round = 0; round < 5 && refs.some((ref) => ref.deref() !== undefined); round++) await page.collectGarbage();
	return refs.every((ref) => ref.deref() === undefined);
}

/** The person's Back; answers once it landed. */
export const back = () => landed(() => history.back());

/** The person's Forward; answers once it landed. */
export const forward = () => landed(() => history.forward());

async function landed(go: () => void): Promise<void> {
	const popped = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
	go();
	await popped;
}

/** Where the page is: its path and query. */
export const here = () => location.pathname + location.search;

/** The page's history entries, the first one first, each its path and query. */
export const entries = () =>
	navigation.entries().map(({ url }) => {
		const { pathname, search } = new URL(url!);
		return pathname + search;
	});
