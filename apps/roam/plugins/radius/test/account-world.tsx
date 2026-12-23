// The Radius thing's Settings parts' page on the real server, for its component tests: the Pi signed in to the stand-in
// Radius of the file's server (`radius-fixture.ts`, `relay-fixture.ts`) or not, its Radius thing under a lock of the
// device policy or not, read by the Pi's owner or by an Admin of Pi who is none; the part as its host holds it, and the
// calls the page made of the thing.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { type Tree, worldPage } from "../../../test/world-page.tsx";
import { RadiusAccountSettings } from "../account-settings.tsx";
import { type AccountSwitch, RadiusAccount, type RadiusAccountId } from "../contract.ts";

/** The Radius thing, in Pi. */
export type AccountAt = { readonly workspace: WorkspaceId; readonly thing: RadiusAccountId };

/** How a case's page stands. */
export type AccountOptions = Pick<ComponentPageOptions, "viewport" | "expectErrors"> & {
	/** The Pi's owner, or an Admin of Pi who is none (`reader: "none"`: whose role `before` gives). */
	readonly owner: boolean;
	readonly reader?: "none";
	/** Signs the Pi in (none: signed out); then what the case has to be so before the page opens. */
	readonly signIn?: () => Promise<void>;
	/** The account's switches a device policy locks, each to the value given. */
	readonly locked?: { readonly [name in AccountSwitch]?: boolean };
	readonly before?: (at: AccountAt, tree: Tree) => Promise<void>;
};

/** The page over the Radius thing, nothing drawn yet. */
export async function accountPage({ owner, reader, signIn, locked, before, ...options }: AccountOptions) {
	const { page, at } = await worldPage(
		{
			as: owner ? "owner" : "outsider",
			builtIns: ["things", "preferences", "environments", "auth", "radius"],
			...options,
		},
		async (tree) => {
			if (!owner && reader === undefined) await tree.role(tree.pi, "admin");
			const row = (await tree.things.placesIn(tree.pi)).find(({ kind }) => kind === RadiusAccount.name);
			// The seeded thing of the kind.
			const at: AccountAt = { workspace: tree.pi, thing: row!.thing as RadiusAccountId };
			if (locked !== undefined)
				await devicePolicy("pi.json", { kinds: { [RadiusAccount.name]: { value: locked, lock: true } } });
			await signIn?.();
			await before?.(at, tree);
			return { at };
		},
	);
	return { page, at };
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The Radius thing's Settings part in Pi, held as its host holds it, editable unless `readOnly`. */
export function AccountPart({ workspace, thing, readOnly = false }: AccountAt & { readonly readOnly?: boolean }) {
	const hold = useThing(RadiusAccount, workspace, thing, []);
	return hold.kind === "ready" ? (
		<RadiusAccountSettings
			held={hold.held}
			readOnly={readOnly}
			kept={null}
			route={NO_ROUTE}
			thing={thing}
			workspace={workspace}
		/>
	) : null;
}

/** Calls the Radius thing's `method` as the owner's other page does. */
export const ownerElsewhere = (at: AccountAt, method: string, args: object) =>
	ownerCalls(RadiusAccount.name, at, method, args);

/** The page's calls of the Radius thing, in order: each its method and arguments. */
export const callsOf = (page: ComponentPage) =>
	page.calls.log.flatMap(({ contract, method, args }) =>
		contract === RadiusAccount.contract.name ? [{ method, args: args[0] }] : [],
	);

/** Whether the switch `selector` finds is drawn read only. */
export function readOnly(selector: string): boolean {
	return document.querySelector(selector)?.hasAttribute("data-disabled") === true;
}
