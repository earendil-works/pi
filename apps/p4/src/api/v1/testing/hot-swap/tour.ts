// The hot-swap probe's tour (`probe.ts`): what a person can reach on the page, in the one document the run keeps
// (in-page moves only: the router follows `history.pushState` as it follows the page's own links, and the switcher is
// clicked; never a navigation, which would start every generation over). Every app the switcher lists; for each
// target, every view its Opens with offers and its Settings face (as the probe's map app reads them, `plugin/web.tsx`);
// in the session, an agent turn, a draft, and every side entry its "+" menu adds (open from then on).

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { OpenedPage } from "../open-page.ts";
import type { HotSwapMap } from "./plugin/web.tsx";

/** One place the tour visits: its path (`/w/<pi>/…[/t/<thing> | /p/<person>]`), without query. */
export type HotSwapTarget = { readonly path: string };

/** The world a tour walks: Pi, the project and the session it made, and the targets beside them. */
export type TourWorld = {
	readonly page: OpenedPage;
	/** Pi's id, the project's and the session's, from Pi down. */
	readonly session: readonly [WorkspaceId, WorkspaceId, WorkspaceId];
	readonly targets: readonly HotSwapTarget[];
};

/** What a tour visited, for the report: each step's address. */
export type Toured = string[];

/** The map app, unlisted (`plugin/web.tsx`). */
const MAP_APP = "p4-test-hot-swap.map";

/**
 * Walks the tour once; `turn` numbers its agent turn (the faux model's answer `answerText(turn)`). `step` runs after
 * every move with what was reached (the probe checks the document there).
 */
export async function tour(world: TourWorld, turn: number, step: (where: string) => Promise<void>): Promise<Toured> {
	const { page } = world;
	const toured: Toured = [];
	const at = async (where: string) => {
		toured.push(where);
		await idle(page);
		await step(where);
	};
	const sessionPath = `/w/${world.session.join("/")}`;
	// The session in the coding app: an agent turn, then its side entries one by one.
	const composer = "[data-coding-session] [data-message]";
	await move(page, `${sessionPath}?app=pi.coding.app`);
	await page.browser.wait(present(composer));
	await page.browser.type(composer, `turn ${turn}`);
	await page.browser.click("[data-coding-session] [data-composer-send]");
	await page.browser.wait(`document.body.textContent.includes(${JSON.stringify(answerText(turn))})`);
	await at("session in the coding app, a turn answered");
	for (const part of await sideEntries(page, sessionPath)) {
		if (await offered(page, part)) await page.browser.click(addItem(part));
		await at(`session side entry ${part}`);
	}
	// The start screen, a draft typed.
	const start = "[data-coding-start-composer] [data-message]";
	await move(page, `/-/~new/${world.session[0]}?app=pi.coding.app`);
	await page.browser.wait(present(start));
	await page.browser.type(start, "a draft");
	await at("start screen, a draft");
	// Every app the switcher lists, picked there.
	for (const app of await switcherApps(page, `/w/${world.session[0]}`)) {
		await page.browser.click("[data-switcher]");
		await page.browser.click(`[data-switcher-popup] [data-switcher-app=${JSON.stringify(app)}]`);
		await page.browser.wait(`new URLSearchParams(location.search).get("app") === ${JSON.stringify(app)}`);
		await at(`app ${app}`);
	}
	// Each target's views and Settings.
	const targets = [
		...[1, 2, 3].map((depth) => ({ path: `/w/${world.session.slice(0, depth).join("/")}` })),
		...world.targets,
	];
	for (const target of targets) {
		const map = await mapOf(page, target.path);
		for (const view of map.views) {
			await move(page, `${target.path}?view=${encodeURIComponent(view)}`);
			await at(`${target.path} view ${view}`);
		}
		if (map.settings) {
			await move(page, [target.path, "settings"].join("/"));
			await at(`${target.path} Settings`);
		}
	}
	// Back to the session in the coding app, where an idle lane waits: its header, transcript and composer mounted.
	await move(page, `${sessionPath}?app=pi.coding.app`);
	await page.browser.wait(present(composer));
	await at("session in the coding app");
	return toured;
}

/** The faux model's answer to turn `turn` (its script holds one per tour). */
export function answerText(turn: number): string {
	return `Hot swap answer ${turn}.`;
}

/** What the map app draws at `path` (`plugin/web.tsx`). */
async function mapOf(page: OpenedPage, path: string): Promise<HotSwapMap> {
	await move(page, `${path}?app=${MAP_APP}`);
	await page.browser.wait(present("[data-hot-swap-map]"));
	return JSON.parse(
		await page.browser.evaluate<string>(`document.querySelector("[data-hot-swap-map]").textContent`),
	) as HotSwapMap;
}

/** The side entries a session's "+" menu adds, as the map app lists them at the session. */
async function sideEntries(page: OpenedPage, sessionPath: string): Promise<readonly string[]> {
	const { sideEntries } = await mapOf(page, sessionPath);
	await move(page, `${sessionPath}?app=pi.coding.app`);
	await page.browser.wait(present("[data-coding-session] [data-message]"));
	return sideEntries;
}

/**
 * Whether the session's "+" offers `part`, its menu left open when it does (closed again when not). An entry with one
 * tab is offered only while it isn't open (an earlier tour opened it: the area keeps it), and with nothing to offer
 * there is no "+".
 */
async function offered(page: OpenedPage, part: string): Promise<boolean> {
	await page.browser.wait(present("[data-coding-area] [data-pane-tabs]"));
	if (!(await page.browser.evaluate<boolean>(`document.querySelector("[data-coding-add]") !== null`))) return false;
	await page.browser.click("[data-coding-add]");
	await page.browser.wait(present("[data-coding-add-menu]"));
	if (await page.browser.evaluate<boolean>(`document.querySelector(${JSON.stringify(addItem(part))}) !== null`)) {
		return true;
	}
	await page.browser.escape();
	await page.browser.wait(`document.querySelector("[data-coding-add-menu]") === null`);
	return false;
}

/** The "+" menu's item adding `part`. */
function addItem(part: string): string {
	return `[data-coding-add-menu] [data-coding-add-item=${JSON.stringify(part)}]`;
}

/** The apps the switcher lists at `path`, read from its open popup, closed again. */
async function switcherApps(page: OpenedPage, path: string): Promise<readonly string[]> {
	await move(page, `${path}?app=pi.coding.app`);
	await page.browser.click("[data-switcher]");
	await page.browser.wait(present("[data-switcher-popup] [data-switcher-app]"));
	const apps = await page.browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-switcher-popup] [data-switcher-app]")].map((each) => each.getAttribute("data-switcher-app"))`,
	);
	await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
	await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape" });
	await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
	return apps;
}

/** Moves the document to `address` as the page's own links do: a new history entry the router follows, no load. */
export async function move(page: OpenedPage, address: string): Promise<void> {
	await page.browser.evaluate(
		`void history.pushState({ p4entry: crypto.randomUUID() }, "", ${JSON.stringify(address)})`,
	);
}

/** Waits until the page is idle: two frames drawn, then an idle period (React's commits and effects ran). */
export async function idle(page: OpenedPage): Promise<void> {
	await page.browser.evaluate(
		"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(() => done()))))",
	);
}

/** A page expression: whether `selector` matches. */
function present(selector: string): string {
	return `document.querySelector(${JSON.stringify(selector)}) !== null`;
}
