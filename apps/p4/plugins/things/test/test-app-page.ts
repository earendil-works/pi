// The test app's page tests' world (`page-view.test.ts`, `page-hosting.test.ts`, the chrome's `chrome-page.ts`): a test
// server with the test app (`test/plugins/test-app/`), a tree below Pi of A (opening with the app `p4-test-app.app`,
// its kind's `making`), its children C (with a view of its own) and O (none), N below A (opening with the nested app)
// with a child M, and Secret beside A that nobody is in; the persons Anna (in A), Kim (only in C) and Lea (only in O),
// made in the things store before the page signs in as one of them. Pi opens with nothing (its owner's choice): where
// the coding plugin is kept, its starter pass set Pi's Opens with to the coding app, and the tree is set back, so the
// test apps decide what draws. What a case adds (things, people, ticks, a rename) it writes through the real store
// (`StoreWrites`), which the World serves to the page's lists and `Locate` as in a Pi.

import assert from "node:assert/strict";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type P4Principal,
	type PersonId,
	type Source,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing, ThingKinds } from "@earendil-works/p4/v1/server";
import { DESKTOP, ids, type OpenedPage, openPage, type Viewport } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { Place } from "../../../test/plugins/places/contract.ts";
import { WITHOUT_APPS } from "../../../test/support.ts";
import { eventually, within } from "../../../test/until.ts";
import { type StoreWrites, storeWrites } from "./page-world.ts";

/** Who writes the tree. */
export const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The test app's workspaces (see the file's head). */
export type Tree = {
	readonly pi: WorkspaceId;
	readonly A: WorkspaceId;
	readonly C: WorkspaceId;
	readonly O: WorkspaceId;
	readonly N: WorkspaceId;
	readonly M: WorkspaceId;
	readonly secret: WorkspaceId;
	/** The persons' ids. */
	readonly person: Readonly<Record<Who, PersonId>>;
};

/** Who a page is signed in as. */
export type Who = "anna" | "kim" | "lea";

/**
 * A page signed in as `who` on the tree, with the test plugins `plugins` besides; `fn` gets the store's writes, in A
 * and giving Anna by default. Closed however `fn` ends, after checking the page reported no errors.
 */
export async function paging(
	who: Who,
	fn: (page: OpenedPage, tree: Tree, writes: StoreWrites) => Promise<void>,
	options: {
		readonly viewport?: Viewport;
		readonly plugins?: readonly string[];
		/** The chrome as the page's root, in place of the test frame (the chrome's own tests). */
		readonly chrome?: boolean;
		/** The person's name as the page shows it; `who` by default. */
		readonly name?: string;
		/** The system's colour scheme the page sees; the browser's default (light) without it. */
		readonly colorScheme?: "light" | "dark";
		/** Built-in plugins left out besides the world's own (`WITHOUT_APPS`: home's global apps the test app's). */
		readonly leaveOut?: readonly string[];
	} = {},
): Promise<void> {
	const plugins = [
		"test/plugins/test-app",
		// Secret is a place.
		"test/plugins/places",
		...(options.chrome === true ? [] : ["test/plugins/test-frame"]),
		...(options.plugins ?? []),
	];
	const viewport = options.viewport ?? DESKTOP;
	const name = options.name ?? who;
	let tree: Tree | undefined;
	// The built-in apps left out under the chrome: home's global apps are the test app's (`p4-test-app.global`, then
	// `test-home`), and no install default is offered.
	const leaveOut = [
		...new Set([...(options.chrome === true ? WITHOUT_APPS : ["chrome", "home"]), ...(options.leaveOut ?? [])]),
	];
	const coding = !leaveOut.includes("coding");
	const page = await openPage(
		{
			plugins,
			leaveOut,
			as: async (server, ctx) => {
				tree = await server.host.root(async (rctx) => {
					const made = await plantTree(name, who, rctx);
					if (coding) await piOpensWithNothing(made.pi, rctx);
					return made;
				}, ctx);
				return { kind: "person", person: tree.person[who], name };
			},
			viewport,
			colorScheme: options.colorScheme,
		},
		context,
	);
	try {
		// `as` made it: openPage signs the page in as whom `as` answered.
		const made = tree!;
		await seeded(page);
		await fn(page, made, storeWrites(page, { workspace: made.A }));
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

/**
 * Waits until every registered kind's seeded thing is made in Pi (a seed is made a moment after its kind registers):
 * a row that came later would move what a case presses.
 */
async function seeded(page: OpenedPage): Promise<void> {
	const kinds = (await page.server.host.registry(ThingKinds, context)).value;
	for (const [kind, { value }] of kinds) {
		if (value.seed === undefined) continue;
		const ref = await page.server.host.get(OneThing, { kind }, context);
		try {
			await until(ref.thing, (thing) => thing !== "", within(`${kind}'s seeded thing`, context));
		} finally {
			ref.release();
		}
	}
}

/** A history call the page made. */
export type HistoryMove = "pushState" | "replaceState" | "go" | "traverseTo";

/** What the page runs before its own scripts: each history call (the Navigation API's traversals too), in order. */
const RECORD_HISTORY = `window.historyMoves = []; (() => {
	const record = (target, call) => {
		const real = target[call].bind(target);
		target[call] = (...args) => { window.historyMoves.push(call); return real(...args); };
	};
	for (const call of ["pushState", "replaceState", "go"]) record(history, call);
	record(navigation, "traverseTo");
})();`;

/** Records every history call from the page's next document on (`historyMoves` reads them). */
export async function recordHistory(page: OpenedPage): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: RECORD_HISTORY });
}

/** The history moves the page made since `recordHistory`'s document, in order. */
export function historyMoves(page: OpenedPage): Promise<readonly HistoryMove[]> {
	return page.browser.evaluate("window.historyMoves ?? []");
}

/** Whom `who` is as a party. */
export function personOf(tree: Tree, who: Who) {
	return { kind: "person", person: tree.person[who] } as const;
}

/**
 * Pi opening with nothing, once the coding plugin's starter pass (at its own start) set it to the coding app: so the
 * test apps decide what draws (see the file's head).
 */
async function piOpensWithNothing(pi: WorkspaceId, ctx: Ctx<P4Principal>): Promise<void> {
	const store = await ctx.get(ThingsStore, {});
	await eventually(
		async () => (await store.workspaces.one.page({ workspace: pi }, 1, ctx)).items[0]?.opensWith,
		(opensWith) => opensWith?.kind === "app",
	);
	await store.setOpensWith({ workspace: pi, opensWith: null }, ctx);
}

/** Makes the tree and its persons (the page's person named `name`, the others by their `Who`). */
async function plantTree(name: string, who: Who, ctx: Ctx<P4Principal>): Promise<Tree> {
	const store = await ctx.get(ThingsStore, {});
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
	const make = (kind: KindName, parent: WorkspaceId, title: string) =>
		store.makeWorkspace({ kind, workspace: parent, name: title, input: {}, by: BY }, ctx);
	const A = await make(ids.kind("p4-test-app.app"), pi, "App");
	const C = await make(ids.kind("p4-test-app.child"), A, "Child");
	const O = await make(ids.kind("p4-test-app.other"), A, "Other");
	const N = await make(ids.kind("p4-test-app.nested"), A, "Nested");
	const M = await make(ids.kind("p4-test-app.child"), N, "Inner");
	const secret = await make(Place.name, pi, "Secret");
	const person = async (each: Who, workspace: WorkspaceId) => {
		const id = await store.createPerson({ name: each === who ? name : each, madeBy: BY }, ctx);
		await store.setRole(
			{ workspace, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
			ctx,
		);
		return id;
	};
	const anna = await person("anna", A);
	const kim = await person("kim", C);
	const lea = await person("lea", O);
	return { pi, A, C, O, N, M, secret, person: { anna, kim, lea } };
}

/**
 * A target's address at the workspace path `idList` (every id from Pi down), with `rest` after it (`/t/x`, `?app=a`).
 */
export function pathTo(idList: readonly string[], rest = ""): string {
	return `/w/${idList.join("/")}${rest}`;
}

/** Waits until the page's address is `path`. */
export async function at(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
}
