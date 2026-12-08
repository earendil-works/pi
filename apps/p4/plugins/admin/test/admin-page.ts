// Super Admin's page tests' world: a test server with the built-in plugins (the chrome the page's root, Super Admin a
// global app beside the home app) and a tree below Pi of Family and Coding, p3 below Coding and Deploy fix below p3, a
// notebook "Recipes" in Pi and "Plan" in p3; the persons Anna (the machine's owner), Leo (a member put into Family and
// Coding) and Kim (a guest of Deploy fix only, by a guest invite), made in the things store before the page signs in as
// one of them. What a case adds it writes through the real store (`StoreWrites`), which the World serves to the page's
// lists.

import assert from "node:assert/strict";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	NotesKind,
	type P4Principal,
	type PersonId,
	type Source,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { DESKTOP, ids, type OpenedPage, openPage, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { starterOpensWith } from "../../coding/test/starter-coding.ts";
import { gridRecord } from "../../layout/grid-store.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { type StoreWrites, storeWrites } from "../../things/test/page-world.ts";
import { adminGridKey } from "../admin-grid.ts";

/** The browser-storage name of `person`'s Super Admin grid opened on `workspace` (at home when `undefined`). */
export function adminRecord(person: PersonId, workspace?: WorkspaceId): string {
	return gridRecord(person, adminGridKey(workspace));
}

/** Who writes the tree. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** Who a page is signed in as: the owner Anna, the member Leo, or Kim, a guest of Deploy fix. */
export type Who = "anna" | "leo" | "kim";

/** The world's workspaces, things and persons (see the file's head). */
export type World = {
	readonly pi: WorkspaceId;
	readonly family: WorkspaceId;
	readonly coding: WorkspaceId;
	readonly p3: WorkspaceId;
	readonly deploy: WorkspaceId;
	readonly recipes: ThingId;
	readonly plan: ThingId;
	readonly person: Readonly<Record<Who, PersonId>>;
};

/** How a page is drawn, and the test plugins it loads besides the built-ins. */
export type Look = {
	readonly viewport?: Viewport;
	readonly colorScheme?: "light" | "dark";
	readonly plugins?: readonly string[];
};

/**
 * A page signed in as `who` on the world; `fn` gets the store's writes (in Pi, giving Anna by default). Closed however
 * `fn` ends, after checking that the page logged and the server reported no error; `shot` names a screenshot.
 */
export async function adminPage(
	who: Who,
	look: Look,
	fn: (page: OpenedPage, world: World, writes: StoreWrites) => Promise<void>,
	shot?: string,
): Promise<void> {
	let world: World | undefined;
	const page = await openPage(
		{
			plugins: [...(look.plugins ?? [])],
			as: async (server, ctx) => {
				world = await server.host.root((rctx) => plant(rctx), ctx);
				return { kind: "person", person: world.person[who], name: who };
			},
			viewport: look.viewport ?? DESKTOP,
			colorScheme: look.colorScheme,
		},
		context,
	);
	try {
		// `as` made it: openPage signs the page in as whom `as` answered.
		const made = world!;
		await fn(page, made, storeWrites(page, { workspace: made.pi }));
		if (shot !== undefined) await page.browser.screenshot(join(SHOTS, `admin-${shot}.png`));
		assert.deepEqual(page.browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

/** Makes the world (see the file's head). */
async function plant(ctx: Ctx<P4Principal>): Promise<World> {
	const store = await ctx.get(ThingsStore, {});
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
	const make = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: ids.kind("p4.things.plain"), workspace: parent, name, input: {}, by: BY }, ctx);
	const family = await make(pi, "Family");
	const coding = await make(pi, "Coding");
	const p3 = await make(coding, "p3");
	const deploy = await make(p3, "Deploy fix");
	const thing = (workspace: WorkspaceId, name: string) =>
		store.make({ kind: NotesKind.name, workspace, name, input: {}, by: BY }, ctx);
	const recipes = await thing(pi, "Recipes");
	const plan = await thing(p3, "Plan");
	const owner = await store.machineOwner({}, ctx);
	// Named as the header says: the machine's user would name them after whoever runs the tests.
	await store.renamePerson({ person: owner.person, name: "Anna" }, ctx);
	const leo = await store.createPerson({ name: "leo", madeBy: BY }, ctx);
	for (const workspace of [family, coding])
		await store.setRole(
			{ workspace, party: { kind: "person", person: leo }, role: "editor", source: BY, by: BY },
			ctx,
		);
	const { link } = await store.createInvite(
		{ workspace: deploy, role: "viewer", by: { kind: "person", person: owner.person } },
		ctx,
	);
	const redeemed = await store.redeemInvite({ link, name: "kim" }, ctx);
	if (redeemed.kind !== "made") throw new Error(`a guest invite redeemed as ${redeemed.kind}`);
	return {
		pi,
		family,
		coding,
		p3,
		deploy,
		recipes,
		plan,
		person: { anna: owner.person, leo, kim: redeemed.person },
	};
}

/** Waits until `selector` matches. */
export function shows(page: OpenedPage, selector: string): Promise<void> {
	return page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
}

/** Whether `selector` matches nothing now. */
export function gone(page: OpenedPage, selector: string): Promise<boolean> {
	return page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)}) === null`);
}

/**
 * Clicks the element `selector` matches once it shows and is enabled (a click event on the element itself): a click
 * on a disabled button does nothing, and a button waiting for its data (the move's Move until the destination's report
 * is read) is disabled until then.
 */
export async function press(page: OpenedPage, selector: string): Promise<void> {
	const at = `document.querySelector(${JSON.stringify(selector)})`;
	await page.browser.wait(`${at} !== null && ${at}.disabled !== true`);
	await page.browser.evaluate(`${at}.click()`);
}

/** The page's address now: its path and query. */
export function address(page: OpenedPage): Promise<string> {
	return page.browser.evaluate("location.pathname + location.search");
}

/** Waits until the page's address is `path`. */
export async function at(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
}

/**
 * Pi opening with nothing, as its owner may set it in Pi's Settings, once the coding plugin's starter pass set it to
 * the coding app: then no app draws a plain workspace, and a move from Super Admin stays in it.
 */
export async function piOpensWithNothing(page: OpenedPage, pi: WorkspaceId): Promise<void> {
	await page.server.host.root(async (ctx) => {
		const store = await ctx.get(ThingsStore, {});
		await starterOpensWith(store, pi, ctx);
		await store.setOpensWith({ workspace: pi, opensWith: null }, ctx);
	}, context);
}

/** Resolves once the page has painted its next frame. */
export const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";
