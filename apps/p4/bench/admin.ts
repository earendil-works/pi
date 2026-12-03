// Super Admin's numbers (ERNDL-1274; the issue's "Numbers"), in a real browser on p4's real server: (a) the tree at the
// proof's team of 50 (Coding with 10 projects of 20 sessions each, 50 teammates in three projects) opened three levels
// deep for the owner (Pi, Coding, a project, a session's tab named by the address): the first paint of that session's
// node from the page's open, and the page's JS heap per open node (after collections, against the same page at home
// with only Pi open); (b) a page of 10 tabs, one hosting a view with a nested grid of five panes
// (`plugins/admin-grid`): the JS heap the tabs hold, and a tab switch until the focused tab's view has painted, budget
// one frame (16 ms). Needs `CHROMIUM_BIN` (the page tests' Chromium). Run from apps/p4 with Node 26, through heavy.sh
// bench:
//   CHROMIUM_BIN=... node --conditions=source --disable-warning=ExperimentalWarning bench/admin.ts

import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/p4/v1";
import { DESKTOP, type OpenedPage, openPage } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../plugins/things/contract.server.ts";
import { benchResults } from "./support/result.ts";

if (process.env.CHROMIUM_BIN === undefined)
	throw new Error("bench admin: needs CHROMIUM_BIN (the page tests' Chromium)");

const results = benchResults("admin");
const ROUNDS = results.runs(5, 2);
const BY: Source = { kind: "plugin", plugin: "bench" };
const GRID = fileURLToPath(new URL("./plugins/admin-grid/", import.meta.url));

/** The bench's tree, as its server made it. */
type Team = {
	readonly pi: string;
	readonly coding: string;
	readonly project: string;
	readonly session: string;
	readonly workspaces: readonly string[];
	readonly owner: string;
};

let team: Team | undefined;
const page = await openPage(
	{
		plugins: [GRID],
		viewport: DESKTOP,
		as: (server, ctx) =>
			server.host.root(async (rctx) => {
				const store = await rctx.get(ThingsStore, {});
				const pi = (await store.workspaces.children.page({ parent: "" }, 1, rctx)).items[0]!.workspace;
				const make = (parent: string, name: string) =>
					store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, rctx);
				const coding = await make(pi, "Coding");
				const projects: string[] = [];
				const sessions: string[] = [];
				for (let i = 0; i < 10; i++) {
					const project = await make(coding, `project ${i}`);
					projects.push(project);
					for (let j = 0; j < 20; j++) sessions.push(await make(project, `session ${i}-${j}`));
				}
				for (let i = 0; i < 50; i++) {
					const person = await store.createPerson({ name: `Teammate ${i}`, madeBy: BY }, rctx);
					for (const project of projects.slice(0, 3))
						await store.putParty({ workspace: project, party: { kind: "person", person }, source: BY }, rctx);
				}
				const owner = await store.machineOwner({}, rctx);
				team = {
					pi,
					coding,
					project: projects[0]!,
					session: sessions[0]!,
					workspaces: [...projects, coding],
					owner: owner.person,
				};
				return { kind: "person", id: owner.person, name: owner.name };
			}, ctx),
	},
	context,
);

try {
	// `as` made it: openPage signs the page in as whom `as` answered.
	const made = team!;
	await treeNumbers(page, made);
	await tabNumbers(page, made);
} finally {
	await page.close(context);
}
await results.write();

/** (a): the tree three levels deep, first paint and heap per open node. */
async function treeNumbers(page: OpenedPage, made: Team): Promise<void> {
	const paints: number[] = [];
	const perNode: number[] = [];
	const deep = `/w/${made.pi}/${made.coding}/${made.project}/${made.session}?app=admin.app`;
	for (let round = 0; round < ROUNDS; round++) {
		await clearStorage(page);
		await page.open("/?app=admin.app");
		await page.browser.wait(`document.querySelector("[data-admin-content='${made.pi}']") !== null`);
		const home = await settledHeap(page);
		const homeNodes = await openNodes(page);
		const started = performance.now();
		await page.open(deep);
		await page.browser.wait(`document.querySelector("[data-admin-node='${made.session}']") !== null`);
		paints.push(performance.now() - started);
		await page.browser.wait(`document.querySelector("[data-admin-content='${made.project}']") !== null`);
		const nodes = (await openNodes(page)) - homeNodes;
		perNode.push(((await settledHeap(page)) - home) / Math.max(1, nodes));
	}
	results.time("admin: the tree at team 50, three levels deep, first paint of the session's node", paints);
	results.perOperation("admin: the tree at team 50, JS heap per open node", perNode);
}

/** (b): ten tabs, one a five-pane grid: the heap they hold and a tab switch until it painted. */
async function tabNumbers(page: OpenedPage, made: Team): Promise<void> {
	const keys = made.workspaces.map((workspace) => `w.${workspace}`);
	const grid = {
		tree: { kind: "group", id: "g1", tabs: keys, active: keys[0] },
		tabs: Object.fromEntries(
			keys.map((key, at) => [
				key,
				at === 0 ? { settings: false, view: "admin-grid.panes", piece: [] } : { settings: true, piece: [] },
			]),
		),
	};
	const heaps: number[] = [];
	const switches: number[] = [];
	for (let round = 0; round < ROUNDS; round++) {
		await clearStorage(page);
		await page.open("/?app=admin.app");
		await page.browser.wait(`document.querySelector("[data-admin-app]") !== null`);
		const before = await settledHeap(page);
		await page.browser.evaluate(
			`localStorage.setItem(${JSON.stringify(`p4.grid.${made.owner}.admin.home`)}, ${JSON.stringify(
				JSON.stringify({ lastUse: 1, grid }),
			)})`,
		);
		await page.open(`/-/${keys[0]}~v.admin-grid.panes?app=admin.app`);
		await page.browser.wait(`document.querySelectorAll("[data-admin-grid-pane]").length > 0`);
		await page.browser.wait(`document.querySelectorAll("[data-pane-tab]").length >= ${keys.length}`);
		heaps.push((await settledHeap(page)) - before);
		// Each other tab in turn, then back to the grid's: the time from the click to the frame after it showed.
		for (const key of [...keys.slice(1), keys[0]!]) switches.push(await switchTo(page, key));
	}
	results.memory("admin: ten tabs, one a five-pane grid, the JS heap they hold", heaps);
	results.time("admin: a tab switch until its view painted", switches, { budget: 16 });
}

/** A click on tab `key`'s tab until the frame after the tab shows focused: ms, measured in the page. */
function switchTo(page: OpenedPage, key: string): Promise<number> {
	return page.browser.evaluate<number>(`new Promise((done) => {
		const tab = document.querySelector('[data-pane-tab="${key}"] [role="tab"]');
		const started = performance.now();
		tab.click();
		const check = () => document.querySelector('[data-admin-tabs="${key}"]') !== null
			? requestAnimationFrame(() => done(performance.now() - started))
			: requestAnimationFrame(check);
		check();
	})`);
}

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

/** Forgets the stored grids (the sign-in stays), so each round starts as a first visit. */
async function clearStorage(page: OpenedPage): Promise<void> {
	await page.open("/?app=admin.app");
	await page.browser.evaluate(
		`Object.keys(localStorage).filter((key) => key.startsWith("p4.grid.")).forEach((key) => localStorage.removeItem(key))`,
	);
}
