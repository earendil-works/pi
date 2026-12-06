// Super Admin's numbers (ERNDL-1274; the issue's "Numbers"), in a real browser on p4's real server: (a) the tree at the
// proof's team of 50 (`support/team.ts`: Coding with 10 projects of 20 sessions each, 50 teammates in three projects)
// for the owner: the first paint of a session's node three levels deep from the page's open on its address (Pi,
// Coding, a project; the session's tab opens with it), and the page's JS heap per open node, measured with no tab
// open (Coding and a project opened from home by their toggles, against home with only Pi open, after collections);
// (b) a page of 10 tabs, one hosting a view with a nested grid of five panes (`plugins/admin-grid`): the JS heap the
// tabs hold, and a tab switch until the frame after the tab's own content has drawn (a Settings face's General loaded,
// the grid's panes), budget one frame (16 ms). Needs `CHROMIUM_BIN` (the page tests' Chromium). Run from apps/p4 with
// Node 26, through heavy.sh bench:
//   CHROMIUM_BIN=... node --conditions=source --disable-warning=ExperimentalWarning bench/admin.ts

import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PersonId, type Source } from "@earendil-works/p4/v1";
import { DESKTOP, ids, type OpenedPage, openPage } from "@earendil-works/p4/v1/testing";
import { adminGridKey } from "../plugins/admin/admin-grid.ts";
import { gridRecord } from "../plugins/layout/grid-store.ts";
import { ThingsStore } from "../plugins/things/contract.server.ts";
import { NO_PARENT } from "../plugins/things/tables.ts";
import { Plain } from "../plugins/things/workspace.ts";
import { benchResults } from "./support/result.ts";
import { plantTeam } from "./support/team.ts";

if (process.env.CHROMIUM_BIN === undefined)
	throw new Error("bench admin: needs CHROMIUM_BIN (the page tests' Chromium)");

const results = benchResults("admin");
const ROUNDS = results.runs(5, 2);
const BY: Source = { kind: "plugin", plugin: ids.plugin("bench") };
const GRID = fileURLToPath(new URL("./plugins/admin-grid/", import.meta.url));

/** The bench's tree, as its server made it. */
type Made = {
	readonly pi: string;
	readonly coding: string;
	readonly project: string;
	readonly session: string;
	readonly workspaces: readonly string[];
	readonly owner: PersonId;
};

let made: Made | undefined;
const page = await openPage(
	{
		plugins: [GRID],
		viewport: DESKTOP,
		as: (server, ctx) =>
			server.host.root(async (rctx) => {
				const store = await rctx.get(ThingsStore, {});
				const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, rctx)).items[0]!.workspace;
				const team = await plantTeam(store, pi, { sessionKind: Plain.name, by: BY }, rctx);
				const owner = await store.machineOwner({}, rctx);
				made = {
					pi,
					coding: team.coding,
					project: team.projects[0]!,
					session: team.sessions[0]!,
					workspaces: [...team.projects, team.coding],
					owner: owner.person,
				};
				return { kind: "person", person: owner.person, name: owner.name };
			}, ctx),
	},
	context,
);

try {
	// `as` made it: openPage signs the page in as whom `as` answered.
	const tree = made!;
	await treeNumbers(page, tree);
	await tabNumbers(page, tree);
} finally {
	await page.close(context);
}
await results.write();

/** (a): the tree three levels deep: the first paint on its address, and the heap per open node with no tab open. */
async function treeNumbers(page: OpenedPage, made: Made): Promise<void> {
	const paints: number[] = [];
	const perNode: number[] = [];
	const deep = `/w/${made.pi}/${made.coding}/${made.project}/${made.session}?app=@earendil-works/p4-admin.app`;
	for (let round = 0; round < ROUNDS; round++) {
		await clearStorage(page, made.owner);
		const started = performance.now();
		await page.open(deep);
		await page.browser.wait(`document.querySelector("[data-admin-node='${made.session}']") !== null`);
		paints.push(performance.now() - started);
		// The heap per node with no tab: from home, the same levels opened by their toggles.
		await clearStorage(page, made.owner);
		await page.open("/?app=@earendil-works/p4-admin.app");
		await page.browser.wait(`document.querySelector("[data-admin-content='${made.pi}']") !== null`);
		const home = await settledHeap(page);
		const homeNodes = await openNodes(page);
		for (const workspace of [made.coding, made.project]) {
			await page.browser.evaluate(`document.querySelector("[data-admin-toggle='${workspace}']").click()`);
			await page.browser.wait(`document.querySelector("[data-admin-content='${workspace}']") !== null`);
		}
		await page.browser.wait(`document.querySelector("[data-admin-node='${made.session}']") !== null`);
		const nodes = (await openNodes(page)) - homeNodes;
		perNode.push(((await settledHeap(page)) - home) / Math.max(1, nodes));
	}
	results.time("admin: the tree at team 50, three levels deep, first paint of the session's node", paints);
	results.perOperation("admin: the tree at team 50, JS heap per open node (no tab open)", perNode);
}

/** (b): ten tabs, one a five-pane grid: the heap they hold and a tab switch until it painted. */
async function tabNumbers(page: OpenedPage, made: Made): Promise<void> {
	const keys = made.workspaces.map((workspace) => `w.${workspace}`);
	const grid = {
		tree: { kind: "group", paneGroup: "g1", tabs: keys, active: keys[0] },
		tabs: Object.fromEntries(
			keys.map((key, at) => [
				key,
				at === 0
					? { settings: false, view: "p4-bench-admin-grid.panes", piece: [] }
					: { settings: true, piece: [] },
			]),
		),
	};
	const heaps: number[] = [];
	const switches: number[] = [];
	for (let round = 0; round < ROUNDS; round++) {
		await clearStorage(page, made.owner);
		await page.open("/?app=@earendil-works/p4-admin.app");
		await page.browser.wait(`document.querySelector("[data-admin-app]") !== null`);
		const before = await settledHeap(page);
		await page.browser.evaluate(
			`localStorage.setItem(${JSON.stringify(gridRecord(made.owner, adminGridKey(undefined)))}, ${JSON.stringify(
				JSON.stringify({ lastUse: 1, grid }),
			)})`,
		);
		await page.open(`/-/${keys[0]}~v.p4-bench-admin-grid.panes?app=@earendil-works/p4-admin.app`);
		await page.browser.wait(`document.querySelectorAll("[data-admin-grid-pane]").length > 0`);
		await page.browser.wait(`document.querySelectorAll("[data-pane-tab]").length >= ${keys.length}`);
		heaps.push((await settledHeap(page)) - before);
		// Each other tab in turn, then back to the grid's: the time from the click to the frame after it showed.
		for (const key of [...keys.slice(1), keys[0]!])
			switches.push(await switchTo(page, key, key === keys[0] ? GRID_DRAWN : SETTINGS_DRAWN));
	}
	results.memory("admin: ten tabs, one a five-pane grid, the JS heap they hold", heaps);
	results.time("admin: a tab switch until its view painted", switches, { budget: 16 });
}

/**
 * A click on tab `key`'s tab until the frame after its own content drew (`drawn`, a selector inside the focused
 * tabs): ms, measured in the page.
 */
function switchTo(page: OpenedPage, key: string, drawn: string): Promise<number> {
	return page.browser.evaluate<number>(`new Promise((done) => {
		const tab = document.querySelector('[data-pane-tab="${key}"] [role="tab"]');
		const started = performance.now();
		tab.click();
		const check = () => document.querySelector('[data-admin-tabs="${key}"] ${drawn}') !== null
			? requestAnimationFrame(() => done(performance.now() - started))
			: requestAnimationFrame(check);
		check();
	})`);
}

/** A Settings face drawn: its General section with the workspace's own hold in. */
const SETTINGS_DRAWN = `[data-things-general="held"]`;

/** The grid tab's view drawn: its panes. */
const GRID_DRAWN = "[data-admin-grid-pane]";

/** The page's JS heap in bytes after full collections. */
async function settledHeap(page: OpenedPage): Promise<number> {
	for (let i = 0; i < 3; i++) await page.browser.call("HeapProfiler.collectGarbage");
	const { usedSize } = (await page.browser.call("Runtime.getHeapUsage")) as { readonly usedSize: number };
	return usedSize;
}

/** How many workspace nodes the tree shows open now. */
function openNodes(page: OpenedPage): Promise<number> {
	return page.browser.evaluate<number>(`document.querySelectorAll("[data-admin-content]").length`);
}

/** Forgets `owner`'s stored grids (the sign-in stays), so each round starts as a first visit. */
async function clearStorage(page: OpenedPage, owner: PersonId): Promise<void> {
	await page.open("/?app=@earendil-works/p4-admin.app");
	await page.browser.evaluate(
		`Object.keys(localStorage)
			.filter((key) => key.startsWith(${JSON.stringify(gridRecord(owner, ""))}))
			.forEach((key) => localStorage.removeItem(key))`,
	);
}
