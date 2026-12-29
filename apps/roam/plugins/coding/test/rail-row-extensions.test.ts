// The coding rail's row extensions (`CodingRailRowExtensions`) in the app on a real server, with a test plugin
// contributing rows around the active session row (`test/plugins/coding-rail-around`): a plugin's row renders
// immediately before the active row in its level list at the same depth, and its nested rows render below the row one
// indent deeper; both use `RailRowView` (link, status mark, time, row menu) and only the active row gets them, moving
// when the selection moves; built-in rows keep their look, height and indent; no row overflows the rail; links and
// menu buttons are reachable and operable by keyboard at desktop and phone widths. Full page (browser, real server) so
// it proves the rows in the real app at both widths; the plugin fixture's rows open a session and have their menus.
// Run: PI_ROAM_BROWSER_TESTS=1 npm test -- plugins/coding/test/rail-row-extensions.test.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { homeFolder } from "../../../test/home-folder.ts";
import { BY } from "../../../test/things/kind-server.ts";

const AROUND = "test/plugins/coding-rail-around";
const row = (workspace: string) => `[data-coding-row='${workspace}']`;
const item = (workspace: string) => `[data-coding-item='${workspace}']`;
const extension = (where: "before" | "after", workspace: string) =>
	`[data-test-rail-around='${where}'][data-test-rail-around-row='${workspace}']`;
const shown = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

type Around = {
	readonly pi: WorkspaceId;
	readonly p3: WorkspaceId;
	readonly deployFix: SessionId;
	readonly loose: SessionId;
	readonly kinPlace: WorkspaceId;
	readonly kinParent: SessionId;
	readonly kinChildOne: SessionId;
	readonly kinChildTwo: SessionId;
	readonly plain: SessionId;
};

/** Opens the world: Pi › p3 (Deploy fix, Plain) and Pi › Kin place (folded, with the related sessions). */
async function aroundWorld(viewport: Viewport) {
	const w = await codingWorld(viewport, "light", "owner", [AROUND], ["ssh"]);
	try {
		const folder = await homeFolder(w.page.server, "kin");
		const made = await w.store(async (store, ctx) => {
			const kinPlace = await store.makeWorkspace(
				{ kind: Project.name, workspace: w.pi, name: "Kin place", input: { folder }, by: BY },
				ctx,
			);
			const makeSession = async (name: string, workspace: WorkspaceId) =>
				sessionOf(
					await store.makeWorkspace({ kind: SessionWorkspace.name, workspace, name, input: {}, by: BY }, ctx),
				);
			return {
				kinPlace,
				kinParent: await makeSession("Kin parent", kinPlace),
				kinChildOne: await makeSession("Kin child one", kinPlace),
				kinChildTwo: await makeSession("Kin child two", kinPlace),
				plain: await makeSession("Plain", w.p3),
			};
		});
		const { browser } = w.page;
		const world = { ...w, ...made };
		await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
		const scope = viewport.phone ? "[data-coding-drawer]" : "[data-coding-sidebar]";
		if (viewport.phone) {
			await browser.wait(shown("[data-coding-rail-open]"));
			await browser.click("[data-coding-rail-open]");
		}
		await browser.wait(shown(`${scope} [data-coding-rail]`));
		await browser.wait(shown(`${scope} [data-coding-level='${w.p3}'] ${item(w.deployFix)}`));
		await browser.wait(shown(`${scope} ${extension("before", made.kinParent)}`));
		await browser.wait(shown(`${scope} ${extension("after", made.kinChildTwo)}`));
		return { ...world, browser, scope };
	} catch (error) {
		await w.close();
		throw error;
	}
}

/** Opens the phone's rail again when its drawer closed on a navigation. */
async function reopenRail(browser: Awaited<ReturnType<typeof aroundWorld>>["browser"], viewport: Viewport) {
	if (!viewport.phone) return;
	if (await browser.evaluate<boolean>(`document.querySelector("[data-coding-drawer]") !== null`)) return;
	await browser.wait(shown("[data-coding-rail-open]"));
	await browser.click("[data-coding-rail-open]");
	await browser.wait(shown("[data-coding-drawer] [data-coding-rail]"));
}

/** The measurements and DOM relations of the active row's extension rows. */
type Layout = {
	readonly beforeSibling: boolean;
	readonly beforeImmediate: boolean;
	readonly afterInside: boolean;
	readonly afterOneList: boolean;
	readonly afterContainer: boolean;
	readonly activeIndent: number;
	readonly beforeIndent: number;
	readonly afterIndent: number;
	readonly activeHeight: number;
	readonly beforeHeight: number;
	readonly plainIndent: number;
	readonly plainHeight: number;
	readonly activeFont: string;
	readonly plainFont: string;
	readonly activeFirstLine: boolean;
	readonly extensionCount: number;
	readonly plainExtensions: number;
	readonly looseExtensions: number;
	readonly kinFolded: boolean;
	readonly rows: readonly {
		readonly where: string;
		readonly name: string;
		readonly link: boolean;
		readonly menu: boolean;
		readonly time: boolean;
	}[];
	readonly scrollOverflow: number;
	readonly stickingOut: number;
};

async function layoutOf(
	browser: Awaited<ReturnType<typeof aroundWorld>>["browser"],
	scope: string,
	world: Around,
): Promise<Layout> {
	const level = `[data-coding-level='${world.p3}']`;
	const query = {
		scope,
		activeItem: `${level} ${item(world.deployFix)}`,
		before: extension("before", world.kinParent),
		childOne: extension("after", world.kinChildOne),
		childTwo: extension("after", world.kinChildTwo),
		plainItem: `${level} ${item(world.plain)}`,
		looseItem: `[data-coding-level='${world.pi}'] ${item(world.loose)}`,
		activeRow: row(world.deployFix),
		beforeRow: row(world.kinParent),
		childRow: row(world.kinChildOne),
		childTwoRow: row(world.kinChildTwo),
		plainRow: row(world.plain),
		kinPlaceItem: item(world.kinPlace),
		kinParentRow: row(world.kinParent),
	};
	return browser.evaluate<Layout>(`(() => {
		const q = ${JSON.stringify(query)};
		const scope = document.querySelector(q.scope);
		const $ = (selector, root = scope) => root.querySelector(selector);
		const activeItem = $(q.activeItem);
		const before = $(q.before);
		const childOne = $(q.childOne);
		const childTwo = $(q.childTwo);
		const plainItem = $(q.plainItem);
		const looseItem = $(q.looseItem);
		const activeLink = $(q.activeRow, activeItem);
		const beforeLink = $(q.beforeRow, before);
		const childLink = $(q.childRow, childOne);
		const plainLink = $(q.plainRow, plainItem);
		const lineOf = (link) => link.parentElement;
		const pad = (link) => parseFloat(getComputedStyle(lineOf(link)).paddingInlineStart);
		const scroll = $( "[data-coding-rail-scroll]", scope) ?? scope;
		const bounds = scroll.getBoundingClientRect();
		const stickingOut = [...scroll.querySelectorAll("[data-coding-row]")].filter((link) => {
			const box = link.getBoundingClientRect();
			return box.left < bounds.left - 1 || box.right > bounds.right + 1;
		}).length;
		const rows = [
			["before", q.before, q.beforeRow],
			["after", q.childOne, q.childRow],
			["after", q.childTwo, q.childTwoRow],
		].map(([where, selector, rowSelector]) => {
			const item = $(selector);
			const link = $(rowSelector, item);
			return {
				where,
				name: link?.querySelector("[data-coding-row-name]")?.textContent ?? "",
				link: link !== null && link.tagName === "A",
				menu: item?.querySelector("[aria-label^='Actions for ']") !== null && item?.querySelector("[aria-label^='Actions for ']") !== undefined,
				time: item?.querySelector("[data-coding-session-time]") !== null && item?.querySelector("[data-coding-session-time]") !== undefined,
			};
		});
		return {
			beforeSibling: before.parentElement === activeItem.parentElement,
			beforeImmediate: activeItem.previousElementSibling === before,
			afterInside: activeItem.contains(childOne) && activeItem.contains(childTwo),
			afterOneList: childOne.parentElement === childTwo.parentElement,
			afterContainer: $( "[data-coding-row-after]", activeItem)?.contains(childOne) ?? false,
			activeIndent: pad(activeLink),
			beforeIndent: pad(beforeLink),
			afterIndent: pad(childLink),
			activeHeight: lineOf(activeLink).getBoundingClientRect().height,
			beforeHeight: lineOf(beforeLink).getBoundingClientRect().height,
			plainIndent: pad(plainLink),
			plainHeight: lineOf(plainLink).getBoundingClientRect().height,
			activeFont: getComputedStyle(lineOf(activeLink)).font,
			plainFont: getComputedStyle(lineOf(plainLink)).font,
			activeFirstLine: activeItem.firstElementChild?.contains(activeLink) ?? false,
			extensionCount: document.querySelectorAll("[data-test-rail-around]").length,
			plainExtensions: plainItem.querySelectorAll("[data-test-rail-around]").length,
			looseExtensions: looseItem === null ? 0 : looseItem.querySelectorAll("[data-test-rail-around]").length,
			kinFolded: $(q.kinPlaceItem + " " + q.kinParentRow) === null,
			rows,
			scrollOverflow: scroll.scrollWidth - scroll.clientWidth,
			stickingOut,
		};
	})()`);
}

describe("the rail's row extensions", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";

		it(`draws a plugin's row before and nested rows after the active row, keeping built-in rows (${form})`, async () => {
			const w = await aroundWorld(viewport);
			try {
				const { browser, scope } = w;
				const layout = await layoutOf(browser, scope, w);
				assert.equal(layout.beforeSibling, true, "the plugin's row is in the active row's level list");
				assert.equal(layout.beforeImmediate, true, "immediately before the active row");
				assert.equal(layout.afterInside, true, "the nested rows sit inside the active row's item");
				assert.equal(layout.afterOneList, true, "the nested rows share one list");
				assert.equal(layout.afterContainer, true, "in the row's after block");
				assert.equal(layout.beforeIndent, layout.activeIndent, "the before row shares the active row's depth");
				assert.equal(layout.afterIndent, layout.activeIndent + 28, "the after rows nest one 28 px step deeper");
				assert.equal(layout.beforeHeight, layout.activeHeight, "a plugin row has a built-in row's height");

				assert.deepEqual(
					layout.rows.map(({ where, name, link, menu, time }) => ({ where, name, link, menu, time })),
					[
						{ where: "before", name: "Kin parent", link: true, menu: true, time: true },
						{ where: "after", name: "Kin child one", link: true, menu: true, time: true },
						{ where: "after", name: "Kin child two", link: true, menu: true, time: true },
					],
					"all plugin rows are RailRowView rows with their menu and time",
				);

				assert.equal(layout.activeFirstLine, true, "the active row still starts with its line");
				assert.equal(layout.plainIndent, layout.activeIndent, "the built-in sibling keeps its indent");
				assert.equal(layout.plainHeight, layout.activeHeight, "the built-in sibling keeps its height");
				assert.equal(layout.plainFont, layout.activeFont, "the built-in sibling keeps its type");
				assert.equal(layout.plainExtensions, 0, "an inactive row gets no plugin rows");
				assert.equal(layout.looseExtensions, 0, "nor does an inactive session elsewhere");
				assert.equal(layout.extensionCount, 3, "only the active row's rows");
				assert.equal(layout.kinFolded, true, "Kin place stays folded");
				assert.ok(layout.scrollOverflow <= 1, `the rail does not scroll sideways: ${layout.scrollOverflow}px`);
				assert.equal(layout.stickingOut, 0, "no row sticks out of the rail");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`keeps the plugin's rows accessible and moves them with the selected row (${form})`, async () => {
			const w = await aroundWorld(viewport);
			try {
				const { browser, scope } = w;
				const menuButton = `${scope} ${extension("before", w.kinParent)} [aria-label='Actions for Kin parent']`;
				assert.equal(
					await browser.evaluate<number>(
						`document.querySelectorAll(${JSON.stringify(`${scope} ${extension("before", w.kinParent)} [data-coding-row]`)}).length`,
					),
					1,
					"one link in the plugin's before row",
				);
				assert.equal(
					await browser.evaluate<number>(
						`document.querySelector(${JSON.stringify(`${scope} ${extension("before", w.kinParent)} [data-coding-row]`)})?.tabIndex`,
					),
					0,
					"the plugin row's link is focusable",
				);
				assert.equal(
					await browser.evaluate<string | null>(
						`document.querySelector(${JSON.stringify(`${scope} ${extension("before", w.kinParent)} [data-coding-row]`)})?.getAttribute("aria-current")`,
					),
					null,
					"the related row is not the selected row",
				);
				// Open its row menu by keyboard.
				await browser.evaluate(`document.querySelector(${JSON.stringify(menuButton)}).focus()`);
				await browser.enter();
				await browser.wait(shown("[data-coding-action='pi.coding.rename']"));
				if (viewport.phone) await browser.back();
				else await browser.escape();
				await browser.wait(`document.querySelector("[data-coding-action]") === null`);
				await reopenRail(browser, viewport);

				// Selecting another session moves the plugin's rows with the active row.
				await browser.click(`${scope} [data-coding-level='${w.pi}'] ${item(w.loose)} ${row(w.loose)}`);
				await browser.wait(`location.pathname + location.search === ${JSON.stringify(w.at([w.pi, w.loose]))}`);
				await reopenRail(browser, viewport);
				await browser.wait(shown(`${scope} ${extension("before", w.kinParent)}`));
				const moved = await browser.evaluate<{
					readonly beforeImmediate: boolean;
					readonly afterInside: boolean;
					readonly oldExtensions: number;
				}>(`(() => {
					const scope = document.querySelector(${JSON.stringify(scope)});
					const loose = scope.querySelector(${JSON.stringify(`[data-coding-level='${w.pi}'] ${item(w.loose)}`)});
					const before = scope.querySelector(${JSON.stringify(extension("before", w.kinParent))});
					const child = scope.querySelector(${JSON.stringify(extension("after", w.kinChildOne))});
					const old = scope.querySelector(${JSON.stringify(`[data-coding-level='${w.p3}'] ${item(w.deployFix)}`)});
					return {
						beforeImmediate: loose?.previousElementSibling === before,
						afterInside: loose?.contains(child) ?? false,
						oldExtensions: old?.querySelectorAll("[data-test-rail-around]").length ?? 0,
					};
				})()`);
				assert.equal(moved.beforeImmediate, true, "the before row moved above the newly active row");
				assert.equal(moved.afterInside, true, "the nested rows moved below it too");
				assert.equal(moved.oldExtensions, 0, "the old active row lost its plugin rows");

				// The active row's nested link navigates to the related session.
				const childLink = `${scope} ${extension("after", w.kinChildOne)} ${row(w.kinChildOne)}`;
				await browser.evaluate(`document.querySelector(${JSON.stringify(childLink)}).focus()`);
				await browser.enter();
				await browser.wait(
					`location.pathname + location.search === ${JSON.stringify(w.at([w.pi, w.kinPlace, w.kinChildOne]))}`,
				);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
