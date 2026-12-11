// The app's frame (`app-frame.tsx`, Astra's round-1 cases): the phone's drawer opens at the left edge; widening the
// viewport with it open closes it through its sheet, so no invisible sheet keeps a history entry; a swipe opening it
// takes the focus from the composer behind (a phone's caret handle would float over the drawer); the desktop's sidebar
// resizes by its border, its width kept in the browser. The app's own bar
// (`frame: "own"`): no chrome bar over the app at either width; on a desktop the rail's head holds the switcher and the
// chrome's statuses (the owner's Plugins chip while something changed, the connection only while not connected), on a
// phone the drawer's top the switcher and the main area's header the statuses; another app and `/me` keep the chrome's
// bar; in an app's window the frame leaves an empty strip as tall as the titlebar area, marked to drag, above the rail.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { setTitlebarArea, titlebarAreas } from "../../../test/titlebar-area.ts";
import { frames } from "../../../test/transcript-page.ts";

/** A page expression: whether `selector` matches an element that is drawn and visible. */
const shown = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

/** A page expression: whether nothing matches `selector`. */
const none = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) === null`;

/** The session's title row, and where the session works in it (`SessionLocation`). */
const HEADER = "[data-coding-session-header]";
const LOCATION = `${HEADER} [data-sessions-location]`;

/** A user plugin's web facet that builds. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

describe("the app's frame", { skip: BROWSER_SKIP }, () => {
	it("opens the drawer at the left edge (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.evaluate(
				"Promise.all(document.getAnimations().filter((a) => a.effect.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})))",
			);
			const box = await browser.box("[data-coding-drawer]");
			assert.ok(Math.abs(box.x) < 2, `the drawer at x ${box.x}`);
		} finally {
			await w.close();
		}
	});

	it("takes the focus from the main area's field when a swipe opens the drawer (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open("/?app=pi.coding.app");
			const field = "[data-coding-start-composer] [data-message]";
			await browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
			await browser.evaluate(`document.querySelector(${JSON.stringify(field)}).focus()`);
			await browser.wait(`document.activeElement === document.querySelector(${JSON.stringify(field)})`);
			// In headless Chromium the focus also leaves as the chrome takes it for the drawer's history entry, so this pins
			// the outcome a phone needs, not the frame's own blur (a phone's caret handle stayed: checked on the device).
			await browser.swipe(100, 600, 380, 600);
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.wait(`!document.querySelector("[data-coding-app] > main")?.contains(document.activeElement)`);
		} finally {
			await w.close();
		}
	});

	it("closes the drawer when the viewport widens, leaving its history entry (phone, then desktop)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			const base = (await browser.history()).index;
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			await browser.size(DESKTOP);
			await browser.wait(`document.querySelector("[data-coding-sidebar]") !== null`);
			await browser.wait(`history.state?.p4sheet === undefined`);
			await frames(browser);
			assert.equal((await browser.history()).index, base);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-drawer]") === null`), true);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("resizes the sidebar by its border, dragged or stepped, and keeps its width in this browser (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(shown("[data-coding-splitter]"));
			const sidebarWidth = `Math.round(document.querySelector("[data-coding-sidebar]").getBoundingClientRect().width)`;
			const before = await browser.evaluate<number>(sidebarWidth);
			const splitter = await browser.box("[data-coding-splitter]");
			await browser.drag("[data-coding-splitter]", splitter.x + 80, splitter.y + splitter.height / 2);
			await browser.wait(`Math.abs(${sidebarWidth} - ${before + 80}) <= 2`);
			await browser.evaluate(`document.querySelector("[data-coding-splitter]").focus()`);
			for (const type of ["rawKeyDown", "keyUp"])
				await browser.call("Input.dispatchKeyEvent", {
					type,
					key: "ArrowLeft",
					code: "ArrowLeft",
					windowsVirtualKeyCode: 37,
				});
			await browser.wait(`Math.abs(${sidebarWidth} - ${before + 64}) <= 2`);
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(shown("[data-coding-splitter]"));
			await browser.wait(`Math.abs(${sidebarWidth} - ${before + 64}) <= 2`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the app's own bar", { skip: BROWSER_SKIP }, () => {
	for (const colorScheme of ["light", "dark"] as const) {
		it(`draws the switcher and the chrome's statuses in the rail's head, with no chrome bar over the app (desktop, ${colorScheme})`, async () => {
			const w = await codingWorld(DESKTOP, colorScheme);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown("[data-coding-session-header]"));
				await browser.wait(shown("[data-coding-sidebar] [data-coding-rail-head] [data-switcher-pi]"));
				assert.equal(
					await browser.evaluate(shown("[data-coding-sidebar] [data-coding-rail-head] [data-switcher]")),
					true,
				);
				assert.equal(await browser.evaluate(none("[data-top-bar]")), true);
				// Connected: the head says nothing of the connection; the title row has none of the chrome's parts.
				await browser.wait(none("[data-coding-rail-head] [data-connection]"));
				assert.equal(
					await browser.evaluate(none("[data-coding-session-header] :is([data-connection], [data-plugins-chip])")),
					true,
				);
				// The rail's head and the session's title row start at the top of the main area, with no bar above them.
				const head = await browser.box("[data-coding-rail-head]");
				const title = await browser.box("[data-coding-session-header]");
				assert.ok(head.y < 32 && title.y < 32, `the head at ${head.y}, the title row at ${title.y}`);
				// One line: the title row is no taller than its buttons' row, where the session works beside its name.
				assert.ok(title.height <= 40, `the title row ${title.height} px tall`);
				await browser.wait(shown(LOCATION));
				const name = await browser.box(`${HEADER} h2`);
				const where = await browser.box(LOCATION);
				assert.ok(where.x >= name.x + name.width, "where the session works sits after its name");
				assert.ok(Math.abs(where.y + where.height / 2 - (name.y + name.height / 2)) <= 4, "on the name's line");
				assert.equal((await browser.box("[data-titlebar-strip]")).height, 0);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows the owner's Plugins chip in the rail's head while a plugin changed (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser, server } = w.page;
			await mkdir(server.userRoot, { recursive: true });
			await writeFile(join(server.userRoot, "probe.web.tsx"), WEB_OK);
			await server.apply(context);
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			await browser.wait(shown("[data-coding-rail-head] [data-switcher]"));
			assert.equal(await browser.evaluate(none("[data-plugins-chip]")), true);
			await writeFile(join(server.userRoot, "probe.web.tsx"), `${WEB_OK}// edited\n`);
			await browser.wait(shown("[data-coding-rail-head] [data-plugins-chip]"));
			assert.equal(await browser.evaluate(none("[data-coding-session-header] [data-plugins-chip]")), true);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const colorScheme of ["light", "dark"] as const) {
		it(`draws no chrome bar over the app on a phone: the switcher at the drawer's top (phone, ${colorScheme})`, async () => {
			const w = await codingWorld(PHONE, colorScheme);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown("[data-coding-session-header] [data-coding-rail-open]"));
				assert.equal(await browser.evaluate(none("[data-top-bar]")), true);
				// On a phone where the session works goes under its name.
				await browser.wait(shown(LOCATION));
				const name = await browser.box(`${HEADER} h2`);
				assert.ok(
					(await browser.box(LOCATION)).y >= name.y + name.height - 1,
					"where the session works under its name",
				);
				assert.equal(await browser.evaluate(none("[data-coding-sidebar]")), true);
				await browser.click("[data-coding-rail-open]");
				await browser.wait(shown("[data-coding-drawer] [data-coding-rail-head] [data-switcher]"));
				// The statuses are the main area's header's on a phone, never the drawer's.
				assert.equal(
					await browser.evaluate(none("[data-coding-drawer] [data-coding-rail-head] [data-connection]")),
					true,
				);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("keeps the chrome's bar over another app and over /me (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
			await browser.wait(shown("[data-coding-rail-head] [data-switcher]"));
			// The switcher in the rail's head picks another app: the chrome's bar comes back over it.
			await browser.click("[data-coding-rail-head] [data-switcher]");
			await browser.wait(shown('[data-switcher-popup] [data-switcher-app="pi.home.app"]'));
			await browser.click('[data-switcher-popup] [data-switcher-app="pi.home.app"]');
			await browser.wait(shown('[data-top-bar="desktop"] [data-switcher]'));
			assert.equal(await browser.evaluate(none("[data-coding-app]")), true);
			assert.equal(await browser.evaluate(none("[data-titlebar-strip]")), true);
			await w.page.open("/me");
			await browser.wait(shown('[data-top-bar="desktop"] [data-switcher]'));
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`leaves an empty strip as tall as an app window's titlebar area, marked to drag, above the app (${form})`, async () => {
			const w = await codingWorld(viewport);
			try {
				const { browser } = w.page;
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(shown("[data-coding-session-header]"));
				for (const area of titlebarAreas(viewport.width)) {
					await setTitlebarArea(browser, area);
					const strip = await browser.box("[data-titlebar-strip]");
					assert.deepEqual(
						[strip.y, strip.height],
						[0, area.y + area.height],
						`the strip is the titlebar area's height: ${JSON.stringify(area)}`,
					);
					assert.equal(
						await browser.evaluate<string>(
							`getComputedStyle(document.querySelector("[data-titlebar-strip]")).getPropertyValue("--app-region").trim()`,
						),
						"drag",
						"the strip is marked for dragging",
					);
					// The app's top row starts below the area: the window's controls cover none of it.
					const top = await browser.box(
						viewport.phone ? "[data-coding-session-header]" : "[data-coding-rail-head]",
					);
					assert.ok(top.y >= area.y + area.height, `the app's top row at ${top.y}: ${JSON.stringify(area)}`);
				}
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
