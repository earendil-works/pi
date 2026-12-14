// A page test's world (`pageWorld`): a test server with the plugins under test and the places test plugin (the chrome
// and the home app left out: a plugin of the test brings the page's root, a probe of its own), a workspace Team (a
// `Place`) right below Pi, the page's person (the owner, a person with the role in Team a case names, or a guest of
// Team by an invite), the holds the page sends (counted from its link frames), and the data a case writes through the
// things layer as server code (things, people, groups, switches, roles), which the things layer's World serves to the
// page's lists and `Locate` as it serves them in a Pi.

import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type GroupId,
	type KindName,
	type Party,
	type PersonId,
	type Role,
	type Rung,
	type ThingId,
	type ThingOrWorkspaceId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { asThing, asWorkspace, type Item } from "../../../things/contract.ts";
import { DESKTOP, type Viewport } from "./browser.ts";
import { recordFrames, type SentHold, sentHolds } from "./frames.ts";
import { owner } from "./identities.ts";
import { BY } from "./kind-server.ts";
import { type OpenedPage, openPage } from "./open-page.ts";
import { Place } from "./places/contract.ts";
import { TEST_PLACES } from "./test-places.ts";
import { type TestThings, thingsStore } from "./things-store.ts";

/**
 * Who a page world's page is signed in as: the owner, a person with that role in Team, or a guest of Team (by a Viewer
 * invite).
 */
export type PageWorldAs = "owner" | "guest" | Rung;

/**
 * The writes a page test makes as server code, each through the real things store, which the World serves to the
 * page's lists and `Locate` as it serves them in a Pi; a write that names no workspace writes in the default one.
 */
export type StoreWrites = {
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: TestThings, ctx: Context) => Promise<T>): Promise<T>;
	/** Makes a thing of `kind` named `name` in `workspace`, by the server (no maker's row). */
	thing(name: string, options: { readonly kind: KindName; readonly workspace?: WorkspaceId }): Promise<ThingId>;
	/** Makes a person named `name`, an Editor in `workspace`; answers their id. */
	person(name: string, workspace?: WorkspaceId): Promise<PersonId>;
	/** Makes a group named `name` that owners manage, an Editor in `workspace`; answers its id. */
	group(name: string, workspace?: WorkspaceId): Promise<GroupId>;
	/** Makes a workspace of `kind` (a place by default) named `name` right below `parent`; answers its id. */
	workspace(name: string, parent: WorkspaceId, kind?: KindName): Promise<WorkspaceId>;
	/**
	 * Sets `party`'s row in `workspace`, or on `thing` there, to `role` (`none` included); `undefined` removes the row.
	 */
	role(
		party: Party,
		role: Role | undefined,
		where?: { readonly workspace?: WorkspaceId; readonly thing?: ThingId },
	): Promise<void>;
	/** Hides `item` in `workspace`: its switch there turned off. */
	hide(item: Item, workspace?: WorkspaceId): Promise<void>;
	/** Renames `target`, a thing or a workspace. */
	rename(target: ThingOrWorkspaceId, name: string): Promise<void>;
};

/** The writes on `page`'s server: `workspace` where a write names none. */
export function storeWrites(page: OpenedPage, defaults: { readonly workspace: WorkspaceId }): StoreWrites {
	let things: Promise<TestThings> | undefined;
	const store: StoreWrites["store"] = async (write) => {
		things ??= thingsStore(page.server.host, context);
		return write(await things, context);
	};
	const here = defaults.workspace;
	return {
		store,
		thing: (name, { kind, workspace = here }) =>
			store((s, ctx) => s.make({ kind, name, workspace, input: {}, by: BY }, ctx)),
		person: (name, workspace = here) =>
			store(async (s, ctx) => {
				const person = await s.createPerson({ name, madeBy: BY }, ctx);
				await s.setRole({ workspace, party: { kind: "person", person }, role: "editor", source: BY, by: BY }, ctx);
				return person;
			}),
		group: (name, workspace = here) =>
			store(async (s, ctx) => {
				const group = await s.makeGroup({ name, managedBy: { kind: "people" } }, ctx);
				await s.setRole({ workspace, party: { kind: "group", group }, role: "editor", source: BY, by: BY }, ctx);
				return group;
			}),
		workspace: (name, parent, kind = Place.name) =>
			store((s, ctx) => s.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, ctx)),
		role: async (party, role, { workspace = here, thing } = {}) => {
			const on = thing === undefined ? {} : { thing };
			await store((s, ctx) =>
				role === undefined
					? s.unsetRole({ workspace, party, ...on }, ctx)
					: s.setRole({ workspace, party, role, source: BY, by: BY, ...on }, ctx),
			);
		},
		hide: async (item, workspace = here) => {
			await store((s, ctx) => s.setSwitch({ workspace, item, shown: false }, ctx));
		},
		rename: async (target, name) => {
			await store(async (s, ctx) => {
				// An id names a thing or a workspace, never both: the workspace's line decides.
				const line = await s.workspace(asWorkspace(target), ctx);
				return line === undefined
					? s.rename({ thing: asThing(target), name }, ctx)
					: s.renameWorkspace({ workspace: line.workspace, name }, ctx);
			});
		},
	};
}

/** A page test's world (`pageWorld`): its writes write in Team. */
export type PageWorld = StoreWrites & {
	readonly page: OpenedPage;
	/** Team, the workspace the person is in. */
	readonly team: WorkspaceId;
	/** Pi, the root. */
	readonly pi: WorkspaceId;
	/** The page's person as a party. */
	readonly party: { readonly kind: "person"; readonly person: PersonId };
	/** Waits until `selector` matches. */
	shows(selector: string): Promise<void>;
	/** Whether `selector` matches nothing. */
	gone(selector: string): Promise<boolean>;
	/**
	 * Records every frame the page's links send from the next document on (`holds` reads them): call before the probe.
	 */
	recordFrames(): Promise<void>;
	/** The holds the page sent since `recordFrames`, in order. */
	holds(): Promise<readonly SentHold[]>;
	/**
	 * Opens Team's address (or workspace `w`'s) with `probe` and its params in its query: `/w/<w>?probe=<probe>&w=<w>&…`.
	 * The test's probe plugin is the page's root (the chrome and home are left out); it reads `probe` (which component
	 * to draw), `w` (the workspace) and its own params from the query.
	 */
	probe(probe: string, params?: Readonly<Record<string, string>>): Promise<void>;
	/** Closes the page's browser and its server. */
	close(): Promise<void>;
};

/**
 * A page test's world with `plugins` under test (one of them the page's root, a probe: see `PageWorld.probe`), whose
 * page is signed in `as` (an Editor of Team by default): the owner (Admin at Pi), a person `name` (Anna by default)
 * with that role in Team, or a guest of Team (redeeming a Viewer invite); at `viewport` (desktop by default) and
 * `colorScheme`.
 */
export async function pageWorld(options: {
	/** The plugins under test, as `testServer` takes them: one of them the page's root (a probe). */
	readonly plugins: readonly string[];
	readonly name?: string;
	readonly as?: PageWorldAs;
	readonly viewport?: Viewport;
	readonly colorScheme?: "light" | "dark";
	/** Why this test lets the page warn (`openPage`'s `allowWarnings`): without it, a warning is an error. */
	readonly allowWarnings?: string;
}): Promise<PageWorld> {
	/** What the sign-in made: set once `openPage` signed the person in, before it answers. */
	let made: { readonly team: WorkspaceId; readonly pi: WorkspaceId; readonly person: PersonId } | undefined;
	const page = await openPage(
		{
			plugins: [...options.plugins, TEST_PLACES],
			leaveOut: ["chrome", "home"],
			viewport: options.viewport ?? DESKTOP,
			colorScheme: options.colorScheme,
			allowWarnings: options.allowWarnings,
			as: async (server, ctx) => {
				const store = await thingsStore(server.host, ctx);
				const { pi } = store;
				const team = await store.makeWorkspace(
					{ kind: Place.name, workspace: pi, name: "Team", input: {}, by: BY },
					ctx,
				);
				const name = options.name ?? "Anna";
				const person = await personAs(server, store, options.as ?? "editor", team, name, ctx);
				made = { team, pi, person };
				return { kind: "person", person, name } as const;
			},
		},
		context,
	);
	// `openPage` answers once its `as` ran.
	const { team, pi, person } = made!;
	return {
		...storeWrites(page, { workspace: team }),
		page,
		team,
		pi,
		party: { kind: "person", person },
		recordFrames: () => recordFrames(page),
		holds: () => sentHolds(page),
		shows: (selector) => page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`),
		gone: (selector) => page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)}) === null`),
		probe: (probe, params = {}) =>
			page.open(
				`/w/${params.w ?? team}?${new URLSearchParams({ probe, w: params.w ?? team, ...params }).toString()}`,
			),
		close: () => page.close(context),
	};
}

/** The page's person `as`: the machine's owner, a person with that role in `team`, or a guest of `team`. */
async function personAs(
	server: Parameters<typeof owner>[0],
	store: TestThings,
	as: PageWorldAs,
	team: WorkspaceId,
	name: string,
	ctx: Context,
): Promise<PersonId> {
	switch (as) {
		case "owner":
			return (await owner(server, ctx)).person;
		case "guest": {
			const by = (await owner(server, ctx)).person;
			const { link } = await store.createInvite(
				{ workspace: team, role: "viewer", by: { kind: "person", person: by } },
				ctx,
			);
			const redeemed = await store.redeemInvite({ link, name }, ctx);
			if (redeemed.kind !== "made") throw new Error(`a guest invite redeemed as ${redeemed.kind}`);
			return redeemed.person;
		}
		default: {
			const party = { kind: "person", person: await store.createPerson({ name, madeBy: BY }, ctx) } as const;
			await store.setRole({ workspace: team, party, role: as, source: BY, by: BY }, ctx);
			return party.person;
		}
	}
}
