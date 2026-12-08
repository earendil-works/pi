// The app switcher (`workspace-switcher.tsx`, `switcher.ts`) in a browser: Home, then under "Apps" every registered app
// in plugin order, named by its title (at home the app home resolves to left out, the first app, else the install's
// default; on a workspace listed, opening the workspace with it), on the desktop's menu and the phone's places sheet; a
// pick keeps the path with `?pick=` (the coding app, a built-in app, opening at the current place with its rail rooted
// at Pi, in a world that has it), also where the place opens with another app (the explicit choice), the place's own
// app with `?app=`, and goes to home with `?pick=` at home; every entry a link, a Ctrl or middle click on it the
// browser's; "Pi settings" at the bottom, beside an owner's "Use as home for everyone", for a reader present at Pi (a
// pick opening Pi's Settings), none for a member present only below; the trigger names the app drawing the page by its
// title, else where the page is, "Apps" where it is denied; everything it reads is a page-wide hold: one hold of Pi for
// the page across navigations, none on opening; an owner makes home's app everyone's, a person who isn't one is offered
// nothing. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { at, chromePage, clickElsewhere, openPages, ownerPage, pathTo } from "./chrome-page.ts";

/** The open switcher's app entries, in order. */
const ENTRIES = `[...document.querySelectorAll("[data-switcher-popup] [data-switcher-app]")].map((e) => e.dataset.switcherApp).join(" ")`;

/** The groups of the switcher open in `scope`, `<key>=<title>:<entries' texts>`. */
const groupsIn = (scope: string) =>
	`[...document.querySelectorAll("${scope} [data-switcher-group]")].map((g) => g.dataset.switcherGroup + "=" + g.firstElementChild.textContent + ":" + [...g.querySelectorAll("[data-switcher-app]")].map((e) => e.textContent).join(",")).join(" | ")`;

/** The parts of the switcher open in `scope`, in order: `home`, a `group` per group, `pi`, `set-home`. */
const orderIn = (scope: string) =>
	`[...document.querySelectorAll("${scope} :is([data-switcher-home], [data-switcher-pi], [data-switcher-group], [data-switcher-set-home])")].map((e) => e.hasAttribute("data-switcher-home") ? "home" : e.hasAttribute("data-switcher-pi") ? "pi" : e.hasAttribute("data-switcher-set-home") ? "set-home" : "group").join(" ")`;

/** Where the switcher opens: the desktop's menu from its trigger, the phone's places sheet from where the page is. */
const LAYOUTS: readonly {
	readonly name: string;
	readonly viewport: Viewport;
	readonly open: string;
	readonly scope: string;
}[] = [
	{ name: "desktop", viewport: DESKTOP, open: "[data-switcher]", scope: "[data-switcher-popup]" },
	{ name: "phone", viewport: PHONE, open: "[data-place]", scope: "[data-places-sheet]" },
];

/**
 * A second plugin's app, listed after the test app's three: the test app's `p4-test-app.global` is home's (the first
 * app by plugin name), which the switcher leaves out of Apps at home (its entry would open Home's address).
 */
const LAUNCHER = { plugins: ["test/plugins/test-home"] };

/** Every app of the test world, in plugin order. */
const EVERY = "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher";

/** The trigger's text. */
const TRIGGER = `document.querySelector("[data-switcher]")?.textContent`;

/** Opens the switcher and waits until its entries are `expected`. */
async function entries(page: OpenedPage, expected: string): Promise<void> {
	await page.browser.click("[data-switcher]");
	await page.browser.wait(`${ENTRIES} === ${JSON.stringify(expected)}`);
}

describe("the app switcher", { skip: BROWSER_SKIP }, () => {
	for (const layout of LAYOUTS) {
		it(`lists Home, then every app in plugin order under Apps, named by its title (${layout.name})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C }, writes) => {
					// Named apart from the apps' titles: the trigger names the app drawing, not its place.
					await writes.rename(A, "Team");
					await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
					await page.browser.wait(`document.querySelector('[data-app="p4-test-app.app"]') !== null`);
					// The desktop's trigger (a phone has none).
					if (!layout.viewport.phone) await page.browser.wait(`${TRIGGER} === "App"`);
					await page.browser.click(layout.open);
					await page.browser.wait(`${groupsIn(layout.scope)} === "group:apps=Apps:Global,App,Nested,Launcher"`);
					assert.equal(await page.browser.evaluate(orderIn(layout.scope)), "home group");
				},
				{ ...LAUNCHER, viewport: layout.viewport },
			);
		});
	}

	// ERNDL-1493 (Opus, round 1, S3): Home and "Apps › Home" were the same screen.
	it("leaves home's app out of Apps at home: the first app, else the install's default", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open("/");
				await at(page, "/?app=p4-test-app.global");
				await entries(page, "p4-test-app.app p4-test-app.nested p4-test-home.launcher");
				await page.browser.escape();
				// The popup animates out: the next open must not meet it.
				await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
				await page.server.host.root(
					async (ctx) =>
						(await ctx.get(ThingsStore, {})).setDefaultApp({ app: ids.view("p4-test-home.launcher") }, ctx),
					context,
				);
				await entries(page, "p4-test-app.global p4-test-app.app p4-test-app.nested");
			},
			LAUNCHER,
		);
	});

	// Astra, ERNDL-1493 round 1 recheck: on a workspace, home's app opens that workspace with the app (Super Admin's
	// tree starting there), not Home's address, so it stays listed.
	it("lists home's app on a workspace, opening the workspace with it, while Home opens home", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const kept = pathTo([pi, A, C], "?pick=p4-test-app.global");
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(
					`document.querySelector('[data-app="p4-test-app.app"]')?.dataset.focus === "w.${C}"`,
				);
				await entries(page, EVERY);
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.global"]`);
				await at(page, kept);
				await page.browser.wait(
					`document.querySelector('[data-app="p4-test-app.global"]')?.dataset.focus === "w.${C}"`,
				);
				await page.browser.click("[data-switcher]");
				await page.browser.click("[data-switcher-home]");
				await at(page, "/?app=p4-test-app.global");
				await page.browser.wait(`document.querySelector('[data-app="p4-test-app.global"]')?.dataset.focus === ""`);
			},
			LAUNCHER,
		);
	});

	it("leaves a Ctrl+click or a middle click on an entry to the browser: another tab, this screen unmoved", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				const start = pathTo([pi, A, C], "?app=p4-test-app.app");
				await page.open(start);
				for (const how of ["new-tab", "middle"] as const) {
					const before = { pages: await openPages(page), urls: (await page.browser.history()).urls };
					await page.browser.click("[data-switcher]");
					await page.browser.settled("[data-switcher-popup]");
					await clickElsewhere(page, `[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`, how);
					await eventually(
						() => openPages(page),
						(pages) => pages === before.pages + 1,
					).catch(() => {
						throw new Error(`a ${how} click opened no other tab`);
					});
					assert.equal(await page.browser.evaluate("location.pathname + location.search"), start, how);
					assert.deepEqual((await page.browser.history()).urls, before.urls, how);
					await page.browser.escape();
					await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
				}
			},
			LAUNCHER,
		);
	});

	// Astra, round 2, should 2: the desktop's entries weren't links, so their addresses couldn't be copied.
	it("makes every entry a link to its destination, a pick going there on the page", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await entries(page, EVERY);
				const href = (selector: string) =>
					page.browser.evaluate(
						`document.querySelector('[data-switcher-popup] ${selector}')?.closest("a")?.getAttribute("href")`,
					);
				// A opens with the test app: its entry names it with `?app=`, every other app is picked.
				for (const app of EVERY.split(" ")) {
					const choice = app === "p4-test-app.app" ? "app" : "pick";
					assert.equal(await href(`[data-switcher-app="${app}"]`), pathTo([pi, A, C], `?${choice}=${app}`), app);
				}
				assert.equal(await href("[data-switcher-home]"), "/");
				const before = (await page.browser.history()).urls.length;
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?pick=p4-test-home.launcher"));
				assert.equal((await page.browser.history()).urls.length, before + 1, "one entry, no reload");
				await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
			},
			LAUNCHER,
		);
	});

	it("keeps the path for a pick, also where the place opens with another app, goes home; Pi held once, nothing on opening", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }) => {
				await recordFrames(page);
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(`${TRIGGER} === "App"`);
				const held = (await sentHolds(page)).length;
				await entries(page, EVERY);
				assert.equal((await sentHolds(page)).length, held, "opening the switcher holds nothing");
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?pick=p4-test-home.launcher"));
				await page.browser.wait(`${TRIGGER} === "Launcher"`);
				// The nested app at C, which A opens with the test app: the switcher's pick is the explicit choice.
				await page.browser.click("[data-switcher]");
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.nested"]`);
				await at(page, pathTo([pi, A, C], "?pick=p4-test-app.nested"));
				await page.browser.wait(`document.querySelector('[data-app="p4-test-app.nested"]')?.dataset.root === ""`);
				await page.browser.wait(`${TRIGGER} === "Nested"`);
				await page.browser.click("[data-switcher]");
				await page.browser.click("[data-switcher-home]");
				await at(page, "/?app=p4-test-app.global");
				// Pi held as `useWorkspace()` does (`""`), once for the page.
				const pis = (await sentHolds(page)).filter(
					({ contract, params }) => contract === "p4.things.workspace" && JSON.parse(params).workspace === "",
				);
				assert.equal(pis.length, 1);
			},
			LAUNCHER,
		);
	});

	it("gives a guest every app too, at home and on her place", async () => {
		await chromePage(
			"kim",
			async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C], "?app=p4-test-home.launcher"));
				await entries(page, EVERY);
				await page.open("/");
				await at(page, "/?app=p4-test-app.global");
				await entries(page, "p4-test-app.app p4-test-app.nested p4-test-home.launcher");
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-app.app"]`);
				await at(page, "/?pick=p4-test-app.app");
			},
			LAUNCHER,
		);
	});

	it("opens the coding app, a global app under Apps, at the current place, its rail rooted at Pi", async () => {
		// The coding app kept (Super Admin and Home left out): the owner on Pi with the launcher.
		const page = await openPage(
			{ plugins: ["test/plugins/test-home"], leaveOut: ["admin", "home"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			const pi = await page.server.host.root(
				async (ctx) =>
					(await (await ctx.get(ThingsStore, {})).workspaces.children.page({ parent: NO_PARENT }, 1, ctx))
						.items[0]!.workspace,
				context,
			);
			await page.open(pathTo([pi], "?app=p4-test-home.launcher"));
			await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
			await page.browser.click("[data-switcher]");
			const coding = `[data-switcher-popup] [data-switcher-group="group:apps"] [data-switcher-app="p4.coding.app"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(coding)}) !== null`);
			await page.browser.click(coding);
			await at(page, pathTo([pi], "?app=p4.coding.app"));
			await page.browser.wait(`document.querySelector("[data-coding-rail='${pi}']") !== null`);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	for (const layout of LAYOUTS) {
		// ERNDL-1507: "Pi", beside Home, read as a second home.
		it(`lists Pi settings at the bottom, beside Use as home for everyone, opening Pi's Settings (${layout.name})`, async () => {
			await ownerPage(
				["test/plugins/test-app", "test/plugins/test-home"],
				{ viewport: layout.viewport },
				async (page) => {
					await page.open("/?app=p4-test-home.launcher");
					await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
					await page.browser.click(layout.open);
					const pi = `${layout.scope} [data-switcher-pi]`;
					await page.browser.wait(`document.querySelector("${layout.scope} [data-switcher-set-home]") !== null`);
					await page.browser.wait(
						`document.querySelector('${layout.scope} [data-switcher-app="p4-test-home.launcher"]') !== null`,
					);
					assert.equal(await page.browser.evaluate(orderIn(layout.scope)), "home group pi set-home");
					await page.browser.settled(layout.scope);
					await page.browser.screenshot(`${SHOTS}/switcher-pi-settings-${layout.name}.png`);
					assert.equal(await page.browser.evaluate(`document.querySelector("${pi}").textContent`), "Pi settings");
					const href = await page.browser.evaluate<string>(`document.querySelector("${pi}").getAttribute("href")`);
					assert.match(href, /^\/w\/[^/?]+\/settings$/, "Pi's Settings face");
					await page.browser.click(pi);
					await page.browser.wait(`document.querySelector('[data-things-settings="workspace"]') !== null`);
					assert.equal(await page.browser.evaluate<string>("location.pathname + location.search"), href);
				},
			);
		});
	}

	it("lists no Pi for a member present only below it", async () => {
		await chromePage("anna", async (page, { pi, A, C }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await entries(page, "p4-test-app.global p4-test-app.app p4-test-app.nested");
			assert.equal(await page.browser.evaluate(orderIn("[data-switcher-popup]")), "home group");
		});
	});

	// Opus, ERNDL-1271 round 1, N5: the trigger said Home on a workspace's page until its place was known.
	it("says Apps, not Home, on a page whose place is denied", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await page.open(pathTo([pi, A], "/p/nobody"));
			await page.browser.wait(`${TRIGGER} === "Apps"`);
		});
	});

	for (const colorScheme of ["light", "dark"] as const) {
		it(`at home makes the global app shown everyone's, for an owner (desktop, ${colorScheme})`, async () => {
			await ownerPage(
				["test/plugins/test-app", "test/plugins/test-home"],
				{ viewport: DESKTOP, colorScheme },
				async (page) => {
					await page.open("/?app=p4-test-home.launcher");
					await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
					await page.browser.click("[data-switcher]");
					await page.browser.settled("[data-switcher-popup]");
					await page.browser.screenshot(`${SHOTS}/switcher-home-desktop-${colorScheme}.png`);
					await page.browser.click("[data-switcher-set-home]");
					await page.browser.wait(`document.querySelector("[data-switcher-set-home]") === null`);
					assert.equal(await defaultApp(page), "p4-test-home.launcher");
					// Everyone's `/` now draws it, and nothing more is offered while it is shown.
					await page.open("/");
					await at(page, "/?app=p4-test-home.launcher");
					await page.browser.click("[data-switcher]");
					await page.browser.wait(`document.querySelector("[data-switcher-popup]") !== null`);
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-switcher-set-home]") === null`),
						true,
					);
				},
			);
		});

		it(`at home offers a person who isn't an owner no "Use as home for everyone" (desktop, ${colorScheme})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					await page.open("/?app=p4-test-home.launcher");
					await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
					await page.browser.click("[data-switcher]");
					await page.browser.wait(`document.querySelector("[data-switcher-popup] [data-switcher-home]") !== null`);
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-switcher-set-home]") === null`),
						true,
					);
				},
				{ viewport: DESKTOP, colorScheme, plugins: ["test/plugins/test-home"] },
			);
		});
	}
});

/** The install's default app as the server's store has it (`null`: none). */
function defaultApp(page: OpenedPage): Promise<string | null> {
	return page.server.host.root(
		async (ctx) => (await (await ctx.get(ThingsStore, {})).home.one.page({}, 1, ctx)).items[0]?.app ?? null,
		context,
	);
}
