// The chrome's page tests' world (`plugins/chrome/test/*.test.ts`): the test app's tree and people (the things
// plugin's `test-app-page.ts`: the app A, its child C, a child it doesn't show O, a nested app N with a child M; Anna
// in A, Kim only in C, Lea only in O) on a page whose root is the chrome, with the things fixtures behind the lists:
// a person's roots and where each workspace sits (`Locate`) as the people rules would answer them.

import { type ChildRow, BACKGROUND_CONTEXT as context, type LocateAnswer } from "@earendil-works/p4/v1";
import type { OpenedPage, Viewport } from "@earendil-works/p4/v1/testing";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import {
	at,
	historyMoves,
	locate,
	paging,
	recordHistory,
	type Tree,
	type Who,
} from "../../things/test/test-app-page.ts";

export { at, historyMoves, locate, recordHistory, type Tree, type Who };

/** A page signed in as `who`, its root the chrome, the fixtures answering as below; closed however `fn` ends. */
export function chromePage(
	who: Who,
	fn: (page: OpenedPage, tree: Tree) => Promise<void>,
	options: {
		readonly viewport?: Viewport;
		readonly plugins?: readonly string[];
		readonly name?: string;
		readonly colorScheme?: "light" | "dark";
	} = {},
): Promise<void> {
	return paging(
		who,
		async (page, tree) => {
			await answer(page, who, tree);
			await fn(page, tree);
		},
		{ ...options, chrome: true, fixtures: true },
	);
}

/** What the chrome says when signing out failed, and when the server refused to end the sign-in. */
export const SIGN_OUT_FAILED = "Signing out didn't work. Check the connection and try again.";
export const SIGN_OUT_REFUSED = "This sign-in can't be ended here: another sign-in provider made it.";

/** The chrome's failure line's text, `null` while there is none. */
export const ERROR_TEXT = `(document.querySelector("[data-chrome-error]")?.textContent ?? null)`;

/**
 * Stands in for the page's sign-out request (its own `fetch` for that one path): the server answering `status`, or
 * the request failing on its way (`"network"`); `sent` counts the requests, `restoreSignOut` sends them again.
 */
export function failSignOut(page: OpenedPage, how: number | "network"): Promise<void> {
	return page.browser.evaluate(`(() => {
		window.realFetch ??= window.fetch;
		window.sent = 0;
		window.fetch = (input, init) => {
			if (!String(input).endsWith("/_p4/sign-out")) return window.realFetch(input, init);
			window.sent += 1;
			return ${how === "network" ? `Promise.reject(new TypeError("network lost"))` : `Promise.resolve(new Response(null, { status: ${how} }))`};
		};
	})()`);
}

/** The page's own `fetch` again, after `failSignOut`. */
export function restoreSignOut(page: OpenedPage): Promise<void> {
	return page.browser.evaluate(`window.fetch = window.realFetch`);
}

/** The accessible names of the page's status elements, as Chromium's accessibility tree has them. */
export async function statusNames(page: OpenedPage): Promise<readonly (string | undefined)[]> {
	const tree = (await page.browser.call("Accessibility.getFullAXTree")) as {
		readonly nodes: readonly {
			readonly role?: { readonly value: string };
			readonly name?: { readonly value: string };
		}[];
	};
	return tree.nodes.filter((node) => node.role?.value === "status").map((node) => node.name?.value);
}

/** A child row of `workspace` named `name` of kind `kind`. */
export function child(workspace: string, name: string, kind = "things.plain"): ChildRow {
	return { workspace, kind, name, sort: name.toLowerCase(), archived: { kind: "no" } };
}

/** Where a workspace sits for a reader: its chain (the reader's highest present workspace first) and its own row. */
export function sits(path: readonly ChildRow[]): LocateAnswer {
	return { kind: "ready", placement: "workspace", path: [...path], row: path.at(-1)! };
}

/**
 * What the fixtures answer `who` on the tree: Anna's root is the app A, Kim's the child C, Lea's the other O; each
 * workspace's chain from there.
 */
async function answer(page: OpenedPage, who: Who, tree: Tree): Promise<void> {
	const A = child(tree.A, "App", "test-app.app");
	const C = child(tree.C, "Child", "test-app.child");
	const O = child(tree.O, "Other", "test-app.other");
	const N = child(tree.N, "Nested", "test-app.nested");
	const M = child(tree.M, "Inner", "test-app.child");
	const chains: Record<Who, readonly (readonly ChildRow[])[]> = {
		anna: [[A], [A, C], [A, O], [A, N], [A, N, M]],
		kim: [[C]],
		lea: [[O]],
	};
	const chain = chains[who];
	for (const path of chain) await locate(page, path.at(-1)!.workspace, {}, sits(path), who);
	await roots(page, who, [chain[0]!.at(0)!]);
}

/** Sets `who`'s topmost workspaces (the roots list, not archived). */
export function roots(page: OpenedPage, who: Who, rows: readonly ChildRow[]): Promise<void> {
	return page.server.host.root(async (ctx) => {
		await (await ctx.get(Fixtures, {})).rows(
			{ list: "things.roots-list", params: { archived: false }, caller: `person:${who}`, rows: [...rows] },
			ctx,
		);
		await (await ctx.get(Fixtures, {})).admit(
			{ list: "things.roots-list", params: { archived: false }, caller: `person:${who}`, admitted: true },
			ctx,
		);
	}, context);
}
