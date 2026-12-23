// The owner's Plugins chip (`plugins-chip.tsx`) in a browser, on Pi Roam's real `pi.control.plugins`: a
// loaded plugin of the user root edited shows "1 plugin changed" to the owner, an apply that builds it clears the chip,
// a failed build shows "1 plugin failed", its accessible name (a person who isn't an owner sees no chip and never holds
// `pi.control.plugins`: `plugins-chip.component.test.tsx`, ERNDL-1768); a person made an owner sees it live on their open page, and it goes
// live when the flag is taken; under a framing host's link base the chip's `href` is under it.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (live updates and the offline chip)

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	type PagePerson,
	PHONE,
	person,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { recordFrames, sentHolds } from "../../../test/page-tools.ts";
import { hrefIs } from "../../../test/plugins/framing-host/href-is.ts";
import { LINK_BASE } from "../../../test/plugins/framing-host/link-base.ts";
import { pluginFile } from "../../../test/support.ts";
import { setTitlebarArea, token } from "../../../test/titlebar-area.ts";
import { eventually } from "../../../test/until.ts";
import { statusNames } from "./chrome-page.ts";

/** A web facet that builds. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

const CHIP = `document.querySelector("[data-plugins-chip]")`;

/** A framing host's link base (`LINK_BASE`), as the host bridge gives one. */
const FRAMING_HOST = fileURLToPath(new URL("../../../test/plugins/framing-host/", import.meta.url));

/** The Plugins page, the chrome's Plugins app at home, where the chip links. */
const PLUGINS_TAB = "/?app=pi.chrome.plugins";

/** Whether the page's links sent a hold of `pi.control.plugins` (since `recordFrames`). */
const heldPlugins = async (page: OpenedPage) =>
	(await sentHolds(page)).some(({ contract }) => contract === "pi.control.plugins");

describe("the Plugins chip", { skip: BROWSER_SKIP }, () => {
	it("shows the owner what changed and what failed, and goes once applied", async () => {
		const page = await openPage(
			{
				plugins: [],
				as: owner,
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await recordFrames(page);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account]") !== null`);
			assert.equal(await page.browser.evaluate(`${CHIP} === null`), true);
			// The owner holds it from the page's start (the recording sees a hold when there is one).
			await eventually(
				() => heldPlugins(page),
				(held) => held,
			);
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(await pluginFile(page.server.userRoot, "probe", "web.tsx"), WEB_OK);
			// A new plugin is a change of the set, which the next apply loads: no plugin changed yet. The apply answers before
			// the page has it, which then draws everything anew, the chip too.
			await page.browser.evaluate('void (window.before = document.querySelector("[data-account]"))');
			await page.server.apply(context);
			await page.browser.wait(
				'document.querySelector("[data-account]") !== null && document.querySelector("[data-account]") !== window.before',
			);
			await writeFile(await pluginFile(page.server.userRoot, "probe", "web.tsx"), `${WEB_OK}// edited\n`);
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			const { browser } = page;
			assert.equal(await browser.evaluate(`getComputedStyle(${CHIP}).backgroundColor`), "rgba(0, 0, 0, 0)");
			await browser.size({ ...PHONE, width: 320 });
			await browser.wait(`${CHIP}?.textContent === "1"`);
			assert.ok((await statusNames(page)).includes("1 plugin changed"));
			for (const size of ["200%", ""]) {
				await browser.evaluate(`document.documentElement.style.fontSize = "${size}"`);
				const link = await browser.box("[data-plugins-link]");
				const icon = await browser.box("[data-plugins-link] svg");
				const account = await browser.box("[data-account] [data-person-initial]");
				assert.equal(link.width, 32);
				assert.equal(link.height, 32);
				assert.equal(icon.y + icon.height / 2, account.y + account.height / 2);
				assert.ok(link.x >= 0 && link.x + link.width <= account.x, JSON.stringify({ link, account }));
			}
			await browser.click("[data-plugins-link]");
			await browser.wait(`location.pathname + location.search === "${PLUGINS_TAB}"`);
			await browser.evaluate("history.back()");
			await browser.size(DESKTOP);
			await browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			await page.server.apply(context);
			await page.browser.wait(`${CHIP} === null`);
			await writeFile(await pluginFile(page.server.userRoot, "probe", "web.tsx"), "export const broken = ;\n");
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			await page.server.apply(context);
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin failed"`);
			assert.equal(await page.browser.evaluate(`${CHIP}.getAttribute("aria-live")`), "polite");
			// Astra, ERNDL-1271 round 1, should 8: a status names itself only by its label, not by its text.
			assert.ok((await statusNames(page)).includes("1 plugin failed"));
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("keeps the standalone phone's sidebar and account in reach with both statuses and enlarged text", async () => {
		const page = await openPage({ plugins: [], as: owner, viewport: PHONE }, context);
		const { server, browser } = page;
		try {
			await mkdir(server.userRoot, { recursive: true });
			await writeFile(await pluginFile(server.userRoot, "probe", "web.tsx"), "export const broken = ;\n");
			await server.apply(context);
			await page.open("/?app=pi.coding.app");
			await browser.wait(`${CHIP} && document.querySelector("[data-coding-rail-open]")`);
			await browser.evaluate(`document.documentElement.style.fontSize = "200%"`);
			for (const state of ["connected", "offline"]) {
				if (state === "offline") {
					await server.stop(context);
					await browser.wait(`document.querySelector("[data-connection]") !== null`);
				}
				for (const width of [280, 320]) {
					await browser.size({ ...PHONE, width });
					for (const dir of ["ltr", "rtl"]) {
						await browser.evaluate(`document.documentElement.dir = "${dir}"`);
						const selectors = ["[data-coding-rail-open]", "[data-plugins-link]", "[data-account]"];
						if (state === "offline") selectors.splice(2, 0, "[data-connection] svg");
						if (dir === "rtl") selectors.reverse();
						let left = 0;
						for (const selector of selectors) {
							const box = await browser.box(selector);
							const trace = JSON.stringify({ state, width, dir, selector, box, left });
							assert.ok(box.x >= left && box.x + box.width <= width, trace);
							if (selector === "[data-connection] svg") assert.equal(box.width, 20, trace);
							else if (selector === "[data-plugins-link]") assert.equal(box.width, 32, trace);
							else assert.ok(box.width >= 48, trace);
							left = box.x + box.width;
						}
					}
				}
			}
		} finally {
			await page.close(context);
		}
	});

	it("shows a person made an owner the chip live, and takes it away live with the flag", async () => {
		let kim: PagePerson | undefined;
		const page = await openPage(
			{
				plugins: [],
				as: async (server, ctx) => {
					const { pi } = await thingsStore(server.host, ctx);
					kim = await person(server, { name: "Kim", in: [pi], role: "viewer" }, ctx);
					return kim;
				},
				viewport: DESKTOP,
			},
			context,
		);
		try {
			// A plugin of the user root whose web facet fails to build: an owner's chip says 1 plugin failed.
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(await pluginFile(page.server.userRoot, "probe", "web.tsx"), "export const broken = ;\n");
			await page.server.apply(context);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account]") !== null`);
			assert.ok(await page.browser.evaluate(`${CHIP} === null`), "no chip while Kim is no owner");
			const things = await thingsStore(page.server.host, context);
			await things.setOwner({ person: kim!.person, owner: true }, context);
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin failed"`);
			await things.setOwner({ person: kim!.person, owner: false }, context);
			await page.browser.wait(`${CHIP} === null`);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("keeps both statuses and Account inside a narrow desktop host's area at double text size", async () => {
		const width = 768;
		const page = await openPage(
			{ plugins: [FRAMING_HOST, "test/plugins/bar-hold"], as: owner, viewport: { ...DESKTOP, width } },
			context,
		);
		const { server, browser } = page;
		try {
			await mkdir(server.userRoot, { recursive: true });
			const file = await pluginFile(server.userRoot, "probe", "web.tsx");
			await writeFile(file, WEB_OK);
			await server.apply(context);
			// An app with a Close link in its title bar beside the hold's (`test/plugins/bar-hold`).
			await page.open("/?app=roam-test-bar-hold.close");
			await browser.wait(`document.querySelector("[data-bar-hold]") && document.querySelector("[data-bar-close]")`);
			await writeFile(file, `${WEB_OK}// edited\n`);
			await browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			await browser.evaluate(`document.documentElement.style.fontSize = "200%"`);
			const accountMinimum = await token(browser, "--semantic-dimension-size-x-large");
			await server.stop(context);
			await browser.wait(`document.querySelector('[data-connection="waiting"]')`);
			// The host's mark, switcher and Home, then two longer machine names beside a 55px left inset.
			for (const x of [217.5, 355.75, 383]) {
				for (const dir of ["ltr", "rtl"]) {
					await browser.evaluate(`document.documentElement.dir = "${dir}"`);
					await setTitlebarArea(browser, { x, y: 0, width: width - x, height: 44 });
					const more = await browser.box("[data-title-bar-more]");
					const link = await browser.box("[data-plugins-link]");
					const cloud = await browser.box("[data-connection]");
					const account = await browser.box("[data-account]");
					const trace = JSON.stringify({ dir, x, more, link, cloud, account });
					const boxes = [more, link, cloud, account];
					if (dir === "rtl") boxes.reverse();
					let left = x;
					for (const box of boxes) {
						assert.ok(box.width > 0 && box.x >= left && box.x + box.width <= width, trace);
						left = box.x + box.width;
					}
					assert.ok(account.width >= accountMinimum, trace);
					assert.equal((await browser.box("[data-plugins-link] svg")).width, 20, trace);
					assert.equal((await browser.box("[data-connection] svg")).width, 20, trace);
					assert.ok((await browser.box("[data-plugins-chip] > span")).width > 0, trace);
					if (x === 217.5) {
						assert.equal(
							await browser.evaluate(`(() => {
							const label = document.querySelector("[data-connection] > span");
							return label.scrollWidth === label.clientWidth;
						})()`),
							true,
							trace,
						);
					}
				}
			}
		} finally {
			await page.close(context);
		}
	});

	it("links to the Plugins page under a framing host's link base", async () => {
		const page = await openPage({ plugins: [FRAMING_HOST], as: owner, viewport: DESKTOP }, context);
		try {
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(await pluginFile(page.server.userRoot, "probe", "web.tsx"), WEB_OK);
			await page.server.apply(context);
			await page.open("/");
			await writeFile(await pluginFile(page.server.userRoot, "probe", "web.tsx"), `${WEB_OK}// edited\n`);
			await hrefIs(
				() =>
					page.browser.evaluate<string | null>(
						`document.querySelector("[data-plugins-link]")?.getAttribute("href") ?? null`,
					),
				`${LINK_BASE}${PLUGINS_TAB}`,
				"the chip's href under the link base",
			);
			assert.deepEqual(page.browser.errors, []);
			// A narrow desktop: the label gives way before it reaches the account or the connection status.
			const { browser } = page;
			await browser.size({ ...DESKTOP, width: 768 });
			for (const [size, next] of [
				["200%", "[data-account]"],
				["125%", "[data-connection]"],
				["200%", "[data-connection]"],
			] as const) {
				await browser.evaluate(`document.documentElement.style.fontSize = "${size}"`);
				if (size === "125%") {
					await page.server.stop(context);
					await browser.wait(`document.querySelector("[data-connection]") !== null`);
				}
				const link = await browser.box("[data-plugins-link]");
				const icon = await browser.box("[data-plugins-link] svg");
				const status = await browser.box("[data-plugins-chip]");
				const adjacent = await browser.box(next);
				const end = await browser.box('[data-title-bar-slot="end"]');
				const account = await browser.box("[data-account]");
				const trace = JSON.stringify({ size, link, icon, status, adjacent, account, end });
				assert.ok(account.width > 0 && account.x + account.width <= end.x + end.width, trace);
				assert.ok(icon.width === 20 && icon.x >= link.x && icon.x + icon.width <= link.x + link.width, trace);
				assert.ok(status.x + status.width <= link.x + link.width && link.x + link.width <= adjacent.x, trace);
			}
		} finally {
			await page.close(context);
		}
	});
});
