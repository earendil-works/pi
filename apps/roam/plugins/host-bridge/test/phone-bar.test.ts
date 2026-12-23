// The cross-origin shell's shared phone bar: navigation within the frame, both drawers at large text sizes,
// the fold in the room the host gives it, and both statuses while offline. Each case opens a fresh document;
// questions are withdrawn after each case. The disconnect stops its own Pi, so the others can run in any order.

import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { after, before, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Question,
	Request,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, owner, type PagePerson, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { meOver, pathTo } from "../../../test/page-tools.ts";
import { pluginFile } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import type { Values } from "../spec/schemas.ts";
import { SETTLED } from "./app-page.ts";
import { ShellPage } from "./shell-page.ts";
import { BUILDS, testPi } from "./test-pi.ts";

// The 48px phone bar below an 8px safe area, then the 44px desktop bar with all host controls on the left.
const PHONE: Values = {
	insets: { top: 56, right: 0, bottom: 20, left: 0 },
	titlebarArea: { x: 164, y: 8, width: 108, height: 48 },
	regions: [
		{ id: "pi-phone-switcher", x: 48, y: 18, width: 108, height: 28 },
		{ id: "radius-link", x: 280, y: 16, width: 32, height: 32 },
	],
};

const DESKTOP: Values = {
	insets: { top: 44, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 240, y: 0, width: 528, height: 44 },
	regions: [
		{ id: "radius-home", x: 8, y: 6, width: 32, height: 32 },
		{ id: "pi-switcher", x: 48, y: 8, width: 152, height: 28 },
		{ id: "home", x: 200, y: 6, width: 32, height: 32 },
	],
};

const MENU = "[data-phone-menu]";
const DRAWER = "[data-phone-navigation]";
const RAIL = "[data-coding-rail-open]";
const INBOX = "[data-coding-inbox-entry]";
const LEFT = "[data-coding-drawer-kept]";
/** An app with a Close link in its title bar and no rail (`test/plugins/bar-hold`). */
const CLOSE_APP = "/?app=roam-test-bar-hold.close";
const element = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
const center = (box: { top: number; height: number }) => box.top + box.height / 2;

// At 280px a 55px notch can leave only 33px between the host's switcher and logo.
function phoneArea(width: number): Values {
	const tight = width < 100;
	const x = width === 33 ? 195 : (tight ? 234 : 274) - width;
	const switcher = tight ? 95 : 46;
	return {
		...PHONE,
		insets: { ...PHONE.insets, left: tight ? 55 : 0 },
		titlebarArea: { ...PHONE.titlebarArea, x, width },
		regions: [
			{ id: "pi-phone-switcher", x: switcher, y: 18, width: x - switcher - 8, height: 28 },
			{ id: "radius-link", x: tight ? 242 : 282, y: 16, width: 32, height: 32 },
		],
	};
}

/** A real server of its own and the cross-origin shell around a page signed in to it. */
async function phoneBar() {
	const pi = await testPi(context, [], ["test/plugins/bar-hold"]);
	let shell: ShellPage;
	async function close() {
		try {
			await shell?.close();
		} finally {
			await pi.close(context);
		}
	}

	let workspace: WorkspaceId;
	let principal: PagePerson;
	try {
		// Size the frame before loading the page. A resize at the first hello races its initial render.
		shell = await ShellPage.start(pi, context, 320);
		workspace = (await thingsStore(pi.server.host, context)).pi;
		principal = await owner(pi.server, context);
	} catch (error) {
		await close();
		throw error;
	}
	const start = pathTo([workspace], "?app=pi.coding.app");

	// Keep the expression and the frame's address in the runner's wait report, not just "false did not pass".
	const wait = (expression: string) =>
		eventually(async () => {
			const result = await shell.inFrame<string>(
				`Boolean(${expression}) ? "" : location.pathname + location.search`,
			);
			assert.ok(result === "", `waiting for ${expression} at ${result}`);
		});
	// Browser.click can't query a cross-origin document. The borderless frame starts at (0, 0).
	async function click(selector: string) {
		await wait(`${element(selector)}?.offsetWidth`);
		const box = await rect(selector);
		const x = box.left + box.width / 2;
		const y = center(box);
		await wait(`${element(selector)}.contains(document.elementFromPoint(${x}, ${y}))`);
		for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
			await pi.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
		}
	}
	const back = () => shell.inFrame("history.back()");
	const at = (path: string) => wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
	const rect = (selector: string) =>
		shell.inFrame<{ left: number; right: number; top: number; bottom: number; width: number; height: number }>(
			`${element(selector)}.getBoundingClientRect().toJSON()`,
		);

	// The popup can mount a frame before its opening animation starts.
	async function settled(drawer: string) {
		await wait(element(drawer));
		await shell.inFrame(SETTLED);
		await wait(`!${element(drawer)}.getAnimations().length`);
	}

	async function open(path: string, area = PHONE) {
		await shell.openShell(path);
		await pi.browser.evaluate(`__hello(location.origin + "/pi/org/server", ${JSON.stringify(area)})`);
		await shell.posted('m.kind === "ready"');
	}

	async function values(layout: Values) {
		await pi.browser.evaluate(
			`__post({ kind: "values", version: 1, sequence: __next(), values: { ...${JSON.stringify(layout)}, linkBase: location.origin + "/pi/org/server" } })`,
		);
		await wait(
			`document.documentElement.style.getPropertyValue("--titlebar-area-x") === "${layout.titlebarArea.x}px"`,
		);
	}

	async function ask(t: TestContext) {
		const { server } = pi;
		const { request } = await server.host.root(
			async (ctx) =>
				raiseAsServer(
					await ctx.get(Things, {}),
					Question,
					{
						workspace,
						by: { kind: "person", person: principal.person },
						to: [principal.person],
						why: "Check the shared menu",
						input: { question: "Proceed?" },
					},
					ctx,
				),
			context,
		);
		t.after(() =>
			server.host.root(
				async (ctx) => {
					const question = withTicks(await ctx.get(Request, { request }), "ask");
					assert.ok(question);
					await question.withdraw({}, ctx);
				},
				context,
				{ principal },
			),
		);
	}

	async function change() {
		await appendFile(await pluginFile(pi.server.userRoot, "framer", "server.ts"), "\n// Changed\n");
	}

	async function pending(path: string) {
		await until(pi.server.plugins, ({ dirty }) => dirty.includes("framer"), within("framer marked changed", context));
		await open(path);
		await wait(`${element(MENU)} && ${element('[data-plugins-chip="changed"]')} && ${element("[data-bar-hold]")}`);
	}

	return {
		pi,
		shell,
		workspace,
		start,
		close,
		wait,
		click,
		back,
		at,
		rect,
		settled,
		open,
		values,
		ask,
		change,
		pending,
	};
}

describe("the shared phone bar", { skip: BROWSER_SKIP }, () => {
	let bar: Awaited<ReturnType<typeof phoneBar>>;
	before(async () => {
		bar = await phoneBar();
	}, BUILDS);
	after(() => bar?.close());

	it("moves Inbox only with a replacement, follows its count live and navigates from the sheet's entry", async (t) => {
		const { pi, shell, workspace, start, wait, click, back, at, rect, settled, open, values, ask } = bar;
		const { inFrame } = shell;
		await open(start, { ...PHONE, regions: [] });
		await wait(element(`${LEFT} ${INBOX}`));
		assert.equal(await inFrame(`${element(MENU)} === null`), true, "old host");
		await values(PHONE);
		await wait(`${element(MENU)} && ${element(RAIL)} && !${element(`${LEFT} ${INBOX}`)}`);
		assert.equal(await inFrame(`${element(RAIL)}.getBoundingClientRect().left`), 8);
		await click(RAIL);
		await wait(element("[data-coding-drawer]"));
		assert.equal(await inFrame(`${element(LEFT)}.getBoundingClientRect().top`), PHONE.insets.top);
		await back();
		await wait(`!${element("[data-coding-drawer]")}`);
		await click(MENU);
		await wait(element(`${DRAWER} ${INBOX}`));
		assert.equal(await inFrame(`${element(`${MENU} [data-notice]`)} === null`), true);
		await ask(t);
		await wait(element(`${DRAWER} [data-coding-inbox-badge="1"]`));
		assert.ok(await inFrame(`${element(MENU)}.getAttribute("aria-label").includes("Inbox, 1 request waiting")`));
		assert.equal(await inFrame(`${element(DRAWER)}.getBoundingClientRect().top`), PHONE.insets.top);
		assert.equal(await inFrame(`${element(DRAWER)}.getAttribute("aria-label")`), "Menu");
		const home = await rect(`${DRAWER} [data-switcher-home]`);
		assert.ok(home.top < PHONE.insets.top + 32, "Home starts without a header row");
		for (const size of ["200%", ""]) {
			await inFrame(`document.documentElement.style.fontSize = "${size}"`);
			const dot = await rect(`${MENU} [data-notice]`);
			const icon = await rect(`${MENU} svg`);
			const menu = await rect(MENU);
			const rail = await rect(RAIL);
			assert.equal((await rect("[data-title-bar]")).bottom, PHONE.insets.top);
			for (const button of [menu, rail]) {
				assert.ok(
					button.width === 32 && button.height === 32 && Math.abs(center(button) - 32) <= 1,
					JSON.stringify({ size, button }),
				);
			}
			assert.ok(
				dot.width === 6 && dot.height === 6 && dot.left >= icon.right && center(dot) === center(icon) - 7,
				JSON.stringify({ size, dot, icon }),
			);
		}
		await settled(DRAWER);
		await click(`${DRAWER} ${INBOX}`);
		await at(pathTo([workspace], "/-/~inbox?app=pi.coding.app"));
		await back();
		await at(start);
		await wait(`!${element(DRAWER)}`);
		await click(MENU);
		await settled(DRAWER);
		await click(`${DRAWER} [data-account]`);
		await at(meOver(start, "profile"));
		await back();
		await at(start);
		assert.deepEqual(pi.browser.errors, []);
	});

	it("dismisses on widening, restores focus on Back and Escape and links Home", async () => {
		const { pi, shell, start, wait, click, back, at, settled, open, values } = bar;
		const { inFrame } = shell;
		const { browser } = pi;
		await open(start);
		await wait(`${element(MENU)} && ${element(RAIL)}`);
		await values({ ...PHONE, regions: [] });
		await wait(`${element(`${LEFT} ${INBOX}`)} && !${element(MENU)}`);
		await values(PHONE);
		await wait(element(MENU));
		await click(MENU);
		await wait(element(DRAWER));
		await browser.evaluate(`frame.style.width = "900px"`);
		await wait(`${element(`[data-coding-sidebar] ${INBOX}`)} && !${element(MENU)}`);
		await browser.evaluate(`frame.style.width = "320px"`);
		await wait(element(MENU));
		assert.equal(await inFrame(`${element(DRAWER)} === null`), true, "widening dismissed the drawer");
		for (const dismiss of [back, () => browser.escape()]) {
			await click(MENU);
			await settled(DRAWER);
			await dismiss();
			await wait(`!${element(DRAWER)} && document.activeElement === ${element(MENU)}`);
		}
		await click(MENU);
		await settled(DRAWER);
		await click(`${DRAWER} [data-switcher-home]`);
		await at("/?app=pi.home.app");
		assert.deepEqual(browser.errors, []);
	});

	it("keeps New, Search, More and a two-digit Inbox count visible at double text size", async (t) => {
		const { pi, shell, start, wait, click, back, rect, settled, open, values, ask } = bar;
		const { inFrame } = shell;
		for (let i = 0; i < 12; i++) await ask(t);
		await open(start);
		await wait(`${element(MENU)} && ${element(RAIL)}`);
		await inFrame('document.documentElement.style.fontSize = "200%"');
		const left = phoneArea(33);
		const right = {
			insets: { ...PHONE.insets, right: 55 },
			titlebarArea: { ...left.titlebarArea, x: left.titlebarArea.x - 55 },
			regions: left.regions.map((region) => ({ ...region, x: region.x - 55 })),
		};
		for (const [width, area] of [
			[320, PHONE],
			[280, left],
			[280, right],
		] as const) {
			await pi.browser.evaluate(`frame.style.width = "${width}px"`);
			await values(area);
			await wait(`innerWidth === ${width}`);
			for (const dir of ["ltr", "rtl"]) {
				await inFrame(`document.documentElement.dir = "${dir}"`);
				await click(MENU);
				const badge = `${DRAWER} [data-coding-inbox-badge="12"]`;
				await wait(`${element(badge)}?.textContent === "12"`);
				await settled(DRAWER);
				const labels = await inFrame<string[]>(`[...${element(DRAWER)}.querySelectorAll("a > span")]
					.filter(label => label.clientWidth && label.scrollWidth === label.clientWidth)
					.map(label => label.textContent).filter(Boolean)`);
				assert.deepEqual(labels, ["Home", "Profile"], JSON.stringify({ dir, width, insets: area.insets }));
				// A count can fit in the viewport but be clipped by an intermediate wrapper.
				const visible = await inFrame<number>(`new Promise(resolve => {
					const observer = new IntersectionObserver(([entry]) => {
						observer.disconnect();
						resolve(entry.intersectionRatio);
					});
					observer.observe(${element(badge)});
				})`);
				const count = await rect(badge);
				assert.ok(
					visible === 1 &&
						count.width > 0 &&
						count.left >= area.insets.left &&
						count.right <= width - area.insets.right,
					JSON.stringify({ dir, width, count, visible }),
				);
				await back();
				await wait(`!${element(DRAWER)}`);
				await click(RAIL);
				await wait(element("[data-coding-drawer] [data-coding-new-more]"));
				await settled(LEFT);
				for (const selector of ["[data-coding-new]", "[data-command-menu-button]", "[data-coding-new-more]"]) {
					const button = element(`${LEFT} ${selector}`);
					const hittable = await inFrame<boolean>(`(() => {
						const button = ${button}, icon = button.querySelector("svg");
						const r = icon.getBoundingClientRect();
						const clip = ${element(`${LEFT} [data-coding-rail-scroll]`)}.getBoundingClientRect();
						return r.width > 0 && r.height > 0 && r.left >= Math.max(${area.insets.left}, clip.left) && r.right <= clip.right &&
							r.top >= clip.top && r.bottom <= clip.bottom && button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
					})()`);
					assert.ok(hittable, `${dir} ${width}px: ${selector} glyph visible and hittable`);
				}
				await back();
				await wait(`!${element("[data-coding-drawer]")}`);
			}
		}
		assert.deepEqual(pi.browser.errors, []);
	});

	describe("with a pending plugin change and a page hold", () => {
		before(() => bar.change());

		it("keeps the rail and menu pinned while the statuses and page items move between rows", async (t) => {
			const { pi, shell, start, wait, rect, values, ask, pending } = bar;
			const { browser } = pi;
			const { inFrame } = shell;
			await ask(t);
			await pending(start);
			await wait(`${element(RAIL)} && ${element(`${MENU} [data-notice]`)}`);
			// Aa (a page hold) and a pending change beside the menu, then a notch leaving room for only the menu.
			for (const dir of ["ltr", "rtl"]) {
				await inFrame(`document.documentElement.dir = "${dir}"`);
				for (const [width, size] of [
					[124, ""],
					[67, ""],
					[33, "200%"],
					[156, "200%"],
					[156, ""],
				] as const) {
					const tight = width < 100;
					await browser.evaluate(`frame.style.width = "${tight ? 280 : 320}px"`);
					await inFrame(`document.documentElement.style.fontSize = "${size}"`);
					const area = phoneArea(width);
					const { x } = area.titlebarArea;
					await values(area);
					await wait(`${element(MENU)}.getBoundingClientRect().right === ${x + width}`);
					await inFrame(SETTLED);
					const chip = await rect("[data-plugins-link]");
					const menu = await rect(MENU);
					const item = await rect("[data-bar-hold]");
					const pluginIcon = await rect("[data-plugins-link] svg");
					const count = await rect("[data-plugins-count]");
					const dot = await rect(`${MENU} [data-notice]`);
					const glyph = await rect(`${MENU} svg`);
					const trace = JSON.stringify({ dir, size, chip, menu, item, pluginIcon, count, dot, glyph });
					assert.ok(menu.width === 32 && menu.right === x + width && Math.abs(center(menu) - 32) <= 1, trace);
					assert.ok(chip.width === 32 && chip.height === 32 && item.width > 0 && item.right <= chip.left, trace);
					assert.ok(
						count.left >= pluginIcon.right &&
							count.right <= chip.right &&
							center(count) === center(pluginIcon) - 7,
						trace,
					);
					assert.equal((await rect(RAIL)).right, area.regions[0].x - 8);
					assert.equal(center(await rect(`${RAIL} svg`)), center(glyph), trace);
					// A compact link's extended target must not take taps from the page below the second row.
					if (width === 33) {
						const bar = await rect("[data-title-bar]");
						const middle = item.left + item.width / 2;
						await inFrame(`${element("[data-bar-hold]")}.focus()`);
						const halo = await inFrame<number>(
							`parseFloat(getComputedStyle(document.activeElement).outlineWidth)`,
						);
						assert.ok(
							await inFrame(
								`!${element("[data-title-bar]")}.contains(document.elementFromPoint(${middle}, ${bar.bottom + 2}))`,
							),
							"a click below Aa belongs to the page",
						);
						assert.ok(halo > 0 && item.bottom + halo <= bar.bottom, JSON.stringify({ dir, item, bar, halo }));
					}
					if (tight)
						assert.ok(
							item.left >= 55 &&
								item.top >= PHONE.insets.top &&
								chip.top >= PHONE.insets.top &&
								chip.right <= 280,
							trace,
						);
					else {
						assert.ok(
							item.left >= x &&
								chip.right <= menu.left &&
								item.top >= PHONE.titlebarArea.y &&
								item.bottom <= PHONE.insets.top,
							trace,
						);
						assert.equal((await rect("[data-title-bar]")).bottom, PHONE.insets.top, trace);
						assert.equal(center(pluginIcon), center(glyph), trace);
						assert.equal(center(count), center(dot), trace);
					}
				}
			}
			// With the right inset, the span widens with the viewport without another host message.
			// The same menu keeps focus while the statuses and page items return from the second row.
			await browser.evaluate('frame.style.width = "280px"');
			await values({
				...PHONE,
				titlebarArea: { ...PHONE.titlebarArea, width: 68 },
				titlebarAreaInsetRight: 48,
				regions: PHONE.regions.map((region) => (region.id === "radius-link" ? { ...region, x: 240 } : region)),
			});
			await wait(`${element("[data-plugins-link]")}.getBoundingClientRect().top >= ${PHONE.insets.top}`);
			await inFrame(`${element(MENU)}.focus()`);
			await browser.evaluate('frame.style.width = "390px"');
			await wait(`${element("[data-plugins-link]")}.getBoundingClientRect().bottom <= ${PHONE.insets.top}`);
			assert.equal((await rect(MENU)).right, 342);
			assert.ok(await inFrame(`document.activeElement === ${element(MENU)}`));
			assert.ok(await inFrame(`${element(MENU)}.contains(document.elementFromPoint(326, 32))`));
			assert.deepEqual(browser.errors, []);
		});

		it("uses the empty rail slot for an app's More without stealing taps from the page", async () => {
			const { pi, shell, wait, click, back, rect, pending, values } = bar;
			const { browser } = pi;
			const { inFrame } = shell;
			await pending(CLOSE_APP);
			const more = "[data-title-bar-more]:not([hidden])";
			await wait(`${element(MENU)} && ${element(more)} && ${element("[data-plugins-chip]")}`);
			for (const dir of ["ltr", "rtl"]) {
				await inFrame(`document.documentElement.dir = "${dir}"`);
				const button = await rect(more);
				const chip = await rect("[data-plugins-link]");
				const menu = await rect(MENU);
				assert.equal(button.left, 8);
				assert.equal(button.width, 32);
				assert.ok(
					chip.width === 32 && chip.left >= 164 && chip.right <= menu.left && menu.right <= 272,
					JSON.stringify({ dir, button, chip, menu }),
				);
			}
			await click(more);
			await wait(element("[data-title-bar-panel] [data-bar-close]"));
			await back();
			await wait(`!${element("[data-title-bar-panel]")}`);

			// Close grows to 64px at double text size. Even a link's extended touch area must leave the page below it alone.
			await inFrame(`document.documentElement.dir = "ltr"; document.documentElement.style.fontSize = "200%"`);
			// With the extra Aa control, Close folds at 390px. A wider phone shows both in the row.
			for (const width of [390, 480, 768, 1024]) {
				const area: Values =
					width < 768
						? {
								insets: { ...PHONE.insets, top: 48 },
								titlebarArea: { x: 118, y: 0, width: width - 118 - 46, height: 48 },
								regions: [
									{ id: "pi-phone-switcher", x: 46, y: 10, width: 64, height: 28 },
									{ id: "radius-link", x: width - 38, y: 8, width: 32, height: 32 },
								],
							}
						: { ...DESKTOP, titlebarArea: { ...DESKTOP.titlebarArea, width: width - DESKTOP.titlebarArea.x } };
				await browser.evaluate(`frame.style.width = "${width}px"`);
				await values(area);
				await wait(
					`innerWidth === ${width} && getComputedStyle(document.documentElement).getPropertyValue("--titlebar-area-width").trim() === "${area.titlebarArea.width}px"`,
				);
				await inFrame(SETTLED);
				const controls = await inFrame<{ close: boolean; more: boolean; escaped: string[] }>(`(() => {
					const bar = document.querySelector("[data-title-bar]");
					const { top, bottom } = bar.getBoundingClientRect();
					const controls = [...bar.querySelectorAll("a, button")].filter(button => button.offsetWidth);
					return {
						close: controls.some(button => button.matches("[data-bar-close]")),
						more: controls.some(button => button.matches("[data-title-bar-more]")),
						escaped: controls.filter(button => {
							const r = button.getBoundingClientRect();
							const x = r.left + r.width / 2;
							return r.top < top || r.bottom > bottom || button.contains(document.elementFromPoint(x, bottom + 2));
						}).map(button => button.ariaLabel || button.textContent),
					};
				})()`);
				assert.ok(
					width === 390 || width === 768 ? controls.more : controls.close,
					JSON.stringify({ width, controls }),
				);
				assert.deepEqual(controls.escaped, [], `${width}px`);
			}
			assert.deepEqual(browser.errors, []);
		});

		it("keeps both statuses clear of the host and account when the page disconnects", async (t) => {
			const separate = await phoneBar();
			t.after(separate.close);
			await separate.change();
			const { pi, shell, wait, rect, pending, values } = separate;
			const { server, browser } = pi;
			const { inFrame } = shell;
			await pending(CLOSE_APP);
			await wait(element("[data-bar-close]"));
			await inFrame('document.documentElement.dir = "rtl"');
			assert.deepEqual(browser.errors, []);
			await server.stop(context);
			await wait(`${element("[data-connection]")} && ${element("[data-plugins-chip]")}`);
			for (const dir of ["rtl", "ltr"]) {
				await inFrame(`document.documentElement.dir = "${dir}"`);
				for (const size of ["", "200%"]) {
					await inFrame(`document.documentElement.style.fontSize = "${size}"`);
					await inFrame(SETTLED);
					const connection = await rect("[data-connection] svg");
					const link = await rect("[data-plugins-link]");
					const menu = await rect(MENU);
					const trace = JSON.stringify({ dir, size, connection, link, menu });
					assert.equal((await rect("[data-title-bar]")).bottom, PHONE.insets.top, trace);
					assert.ok(
						link.left >= 164 && link.right + 4 === connection.left && connection.right + 4 === menu.left,
						trace,
					);
					assert.equal(connection.width, 20, trace);
					assert.equal(connection.height, 20, trace);
					assert.equal(center(connection), center(await rect("[data-plugins-link] svg")), trace);
					assert.equal(center(connection), center(await rect(`${MENU} svg`)), trace);
				}
			}

			// With the connection status still showing, resize to the narrowest desktop. The host now owns Home.
			await inFrame(`document.documentElement.dir = "ltr"`);
			await browser.evaluate(`frame.style.width = "768px"`);
			await values(DESKTOP);
			await wait(
				`${element("[data-account]")} && !${element(MENU)} && ${element("[data-title-bar]")}.clientHeight <= 44`,
			);
			for (const size of ["", "200%"]) {
				await inFrame(`document.documentElement.style.fontSize = "${size}"`);
				await inFrame(SETTLED);
				assert.equal((await rect("[data-title-bar]")).height, DESKTOP.titlebarArea.height);
				const status = await rect("[data-plugins-link]");
				const offline = await rect("[data-connection]");
				const account = await rect("[data-account]");
				const boxes = JSON.stringify({ size, status, offline, account });
				for (const control of [status, offline, account]) {
					assert.ok(control.top >= 0 && control.bottom <= DESKTOP.insets.top && control.width > 0, boxes);
				}
				assert.ok(
					status.left >= DESKTOP.titlebarArea.x &&
						status.right <= offline.left &&
						offline.right <= account.left &&
						account.right <= 768,
					boxes,
				);
			}
		});
	});
});
