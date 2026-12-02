// The test app's page tests' world (`page-view.test.ts`, `page-hosting.test.ts`): a test server with the test app
// (`test/plugins/test-app/`), and the things fixtures where a case needs `Locate`; a tree below Pi of the app A, its
// child C, a child it doesn't show O, a nested app N with a child M, and Secret beside A that nobody is in; Anna is in
// A, Kim only in C, Lea only in O. The page is signed in as one of them; a test sets what `Locate` answers it
// (`locate`).

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type LocateAnswer, type Source } from "@earendil-works/p4/v1";
import { DESKTOP, type OpenedPage, openPage, type Viewport } from "@earendil-works/p4/v1/testing";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import { ThingsStore } from "../contract.server.ts";

/** Who writes the tree. */
export const BY: Source = { kind: "plugin", plugin: "test" };

/** The test app's workspaces (see the file's head). */
export type Tree = {
	readonly pi: string;
	readonly A: string;
	readonly C: string;
	readonly O: string;
	readonly N: string;
	readonly M: string;
	readonly secret: string;
};

/** Who a page is signed in as. */
export type Who = "anna" | "kim" | "lea";

/**
 * A page signed in as `who` on the tree, with the things fixtures when `fixtures` is set and the test plugins
 * `plugins` besides; closed however `fn` ends, after checking the page reported no errors.
 */
export async function paging(
	who: Who,
	fn: (page: OpenedPage, tree: Tree) => Promise<void>,
	options: {
		readonly viewport?: Viewport;
		readonly fixtures?: boolean;
		readonly plugins?: readonly string[];
		/** The chrome as the page's root, in place of the test frame (the chrome's own tests). */
		readonly chrome?: boolean;
		/** The person's name as the page shows it; `who` by default. */
		readonly name?: string;
		/** The system's colour scheme the page sees; the browser's default (light) without it. */
		readonly colorScheme?: "light" | "dark";
	} = {},
): Promise<void> {
	const plugins = [
		"test/plugins/test-app",
		...(options.chrome === true ? [] : ["test/plugins/test-frame"]),
		...(options.fixtures === true ? ["test/plugins/things-fixtures"] : []),
		...(options.plugins ?? []),
	];
	const viewport = options.viewport ?? DESKTOP;
	const page = await openPage(
		{
			plugins,
			leaveOut: options.chrome === true ? [] : ["chrome"],
			as: { kind: "person", id: who, name: options.name ?? who },
			viewport,
			colorScheme: options.colorScheme,
		},
		context,
	);
	try {
		const tree = await page.server.host.root(async (ctx) => {
			const store = await ctx.get(ThingsStore, {});
			const pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
			const make = (kind: string, parent: string, name: string) =>
				store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, ctx);
			const A = await make("test-app.app", pi, "App");
			const C = await make("test-app.child", A, "Child");
			const O = await make("test-app.other", A, "Other");
			const N = await make("test-app.nested", A, "Nested");
			const M = await make("test-app.child", N, "Inner");
			const secret = await make("things.plain", pi, "Secret");
			const put = (workspace: string, person: Who) =>
				store.putParty({ workspace, party: { kind: "person", person }, source: BY }, ctx);
			await put(A, "anna");
			await put(C, "kim");
			await put(O, "lea");
			return { pi, A, C, O, N, M, secret };
		}, context);
		await fn(page, tree);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

/** A history move the page made: which call, and whether a popup (a menu, a sheet) was shown or hit-testable then. */
export type HistoryMove = {
	readonly call: "pushState" | "replaceState" | "go" | "traverseTo";
	readonly popup: boolean;
};

/** What a popup is on the page: a sheet's frame, a menu (Elanor's and the chrome's, by their roles and markers). */
const POPUPS = `[data-sheet-frame], [role="menu"], [data-places-sheet], [data-view-sheet]`;

/** What the page runs before its own scripts: each history call (the Navigation API's traversals too), with whether a
 * popup was shown then. */
const RECORD_HISTORY = `window.historyMoves = []; (() => {
	const shown = () => [...document.querySelectorAll(${JSON.stringify(POPUPS)})].some((e) => {
		const box = e.getBoundingClientRect();
		if (box.width === 0 || box.height === 0) return false;
		const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
		return e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || (hit !== null && e.contains(hit));
	});
	const record = (target, call) => {
		const real = target[call].bind(target);
		target[call] = (...args) => { window.historyMoves.push({ call, popup: shown() }); return real(...args); };
	};
	for (const call of ["pushState", "replaceState", "go"]) record(history, call);
	record(navigation, "traverseTo");
})();`;

/**
 * Records every history move from the page's next document on (`historyMoves` reads them): a browser's back
 * transition shows an entry as it was last painted, so no move may leave one with a popup on it.
 */
export async function recordHistory(page: OpenedPage): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: RECORD_HISTORY });
}

/** The history moves the page made since `recordHistory`'s document, in order. */
export function historyMoves(page: OpenedPage): Promise<readonly HistoryMove[]> {
	return page.browser.evaluate("window.historyMoves ?? []");
}

/** Waits until the page's address is `path`. */
export async function at(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
}

/** Sets what `Locate` answers `who` for `target` seen from `workspace` (the things fixtures). */
export function locate(
	page: OpenedPage,
	workspace: string,
	target: { readonly thing?: string; readonly person?: string; readonly group?: string },
	answer: LocateAnswer,
	who: Who = "anna",
): Promise<void> {
	const params = { workspace, thing: "", person: "", group: "", under: "", ...target };
	return page.server.host.root(async (ctx) => {
		await (await ctx.get(Fixtures, {})).locate(
			{ list: "things.locate", params, caller: `person:${who}`, answer },
			ctx,
		);
	}, context);
}
