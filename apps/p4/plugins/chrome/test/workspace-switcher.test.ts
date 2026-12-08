// The app switcher (`workspace-switcher.tsx`, `switcher.ts`, `app-reach.tsx`) in a browser: Home, then every app the
// reader can reach, grouped, those on the current path first: the anchored app at its root on the path, the global
// apps, the anchored roots reached elsewhere (below the reader's places where present, every place at once, one below a
// level the reader holds inert too); an app reaching one place is one entry under Apps, named by the app, opening that
// place, one reaching two or more a group under its title, its roots by their workspaces' names, a place added or
// removed live moving the app between them (on the desktop's menu and the phone's places sheet), keyboard focus kept on
// the entry that moved; a guest gets an inert root on her own path, also at home, where choosing it opens her own
// workspace inside the app; a pick keeps the path with `?app=` (the coding app, a built-in global app, opening at the
// current place with its rail rooted at Pi, in a world that has it), an off-path root opens at its address; of two
// roots of one app on the path the nearer keeps the path, the outer opens at its own address (left out where inert);
// every entry a link, a new-tab (Cmd on macOS, Ctrl elsewhere) or middle click on it the browser's; "Pi settings" at
// the bottom, beside an owner's "Use as home for everyone", for a reader present at Pi (a pick opening Pi's Settings),
// none for a member present only below; the trigger names the app drawing the page (by its root's name), else where the
// page is, "Apps" where it is denied; the levels are the frame's hold: one hold of Pi for the page across navigations,
// none more on opening; an owner makes home's app everyone's, a person who isn't one is offered nothing. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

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
import { at, chromePage, clickElsewhere, openPages, ownerPage, pathTo, personOf } from "./chrome-page.ts";

/** The open switcher's app entries, `<app>@<root>` (a global app with no root). */
const ENTRIES = `[...document.querySelectorAll("[data-switcher-popup] [data-switcher-app]")].map((e) => e.dataset.switcherApp + "@" + (e.dataset.switcherRoot ?? "")).join(" ")`;

/** The groups of the switcher open in `scope`, `<key>=<title>:<entries' texts>`. */
const groupsIn = (scope: string) =>
	`[...document.querySelectorAll("${scope} [data-switcher-group]")].map((g) => g.dataset.switcherGroup + "=" + g.firstElementChild.textContent + ":" + [...g.querySelectorAll("[data-switcher-app]")].map((e) => e.textContent).join(",")).join(" | ")`;

/** The open switcher's groups. */
const GROUPS = groupsIn("[data-switcher-popup]");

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
 * A second global app, listed under Apps everywhere: the test app's `p4-test-app.global` is home's (the first global
 * app by plugin name), which the switcher leaves out of Apps at home (its entry would open Home's address).
 */
const LAUNCHER = { plugins: ["test/plugins/test-home"] };

/** The trigger's text. */
const TRIGGER = `document.querySelector("[data-switcher]")?.textContent`;

/** Opens the switcher and waits until its entries are `expected`. */
async function entries(page: OpenedPage, expected: string): Promise<void> {
	await page.browser.click("[data-switcher]");
	await page.browser.wait(`${ENTRIES} === ${JSON.stringify(expected)}`);
}

describe("the app switcher", { skip: BROWSER_SKIP }, () => {
	it("lists the app at its root on the path first, the global apps, the roots reached below, each app's under its title", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C, N }) => {
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(`${TRIGGER} === "App"`);
				await entries(
					page,
					`p4-test-app.app@${A} p4-test-app.global@ p4-test-home.launcher@ p4-test-app.nested@${N}`,
				);
				// Each app reaching one place under Apps (ERNDL-1507), by title; the path's first.
				assert.equal(await page.browser.evaluate(GROUPS), "group:apps=Apps:App,Global,Launcher,Nested");
			},
			LAUNCHER,
		);
	});

	// ERNDL-1493 (Opus, round 1, S3): Home and "Apps › Home" were the same screen.
	it("leaves home's global app out of Apps at home: the first global app, else the install's default", async () => {
		await chromePage(
			"anna",
			async (page, { A, N }) => {
				await page.open("/");
				await at(page, "/?app=p4-test-app.global");
				await entries(page, `p4-test-home.launcher@ p4-test-app.app@${A} p4-test-app.nested@${N}`);
				await page.browser.escape();
				// The popup animates out: the next open must not meet it.
				await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
				await page.server.host.root(
					async (ctx) =>
						(await ctx.get(ThingsStore, {})).setDefaultApp({ app: ids.view("p4-test-home.launcher") }, ctx),
					context,
				);
				await entries(page, `p4-test-app.global@ p4-test-app.app@${A} p4-test-app.nested@${N}`);
			},
			LAUNCHER,
		);
	});

	// Astra, ERNDL-1493 round 1 recheck: on a workspace, home's app opens that workspace with the app (Super Admin's
	// tree starting there), not Home's address, so it stays listed.
	it("lists home's app on a workspace, opening the workspace with it, while Home opens home", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C, N }) => {
				await page.server.host.root(
					async (ctx) =>
						(await ctx.get(ThingsStore, {})).setDefaultApp({ app: ids.view("p4-test-app.global") }, ctx),
					context,
				);
				const kept = pathTo([pi, A, C], "?app=p4-test-app.global");
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(
					`document.querySelector('[data-app="p4-test-app.app"]')?.dataset.focus === "w.${C}"`,
				);
				await entries(
					page,
					`p4-test-app.app@${A} p4-test-app.global@ p4-test-home.launcher@ p4-test-app.nested@${N}`,
				);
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

	// Astra, round 1, should 9: the outer of two roots of one app on the path opens the outer one.
	it("opens the outer of two roots of one app at its own address, rooted there; the nearer keeps the path", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, N }, writes) => {
				const inner = await writes.workspace("Inner app", A, ids.kind("p4-test-app.app"));
				await page.open(pathTo([pi, A, inner], "?app=p4-test-app.app"));
				await page.browser.wait(`document.querySelector("[data-app]")?.dataset.root === ${JSON.stringify(inner)}`);
				await entries(
					page,
					`p4-test-app.app@${A} p4-test-app.app@${inner} p4-test-app.global@ p4-test-home.launcher@ p4-test-app.nested@${N}`,
				);
				// Each root by its workspace's name, under the app's title.
				assert.ok(
					(await page.browser.evaluate<string>(GROUPS)).startsWith("group:p4-test-app.app=App:App,Inner app |"),
				);
				await page.browser.click(`[data-switcher-popup] [data-switcher-root="${A}"]`);
				await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
				await page.browser.wait(`document.querySelector("[data-app]")?.dataset.root === ${JSON.stringify(A)}`);
			},
			LAUNCHER,
		);
	});

	it("lists an inert outer root of one app on the path only where it opens rooted at it, not at its prefix", async () => {
		await chromePage(
			"kim",
			async (page, { pi, A, C }, writes) => {
				// Kim is present in C, so in Inner app below it; A, the outer root, is inert for her: its own address is
				// Not available, and C's path (her reader root's, with no other root of its kind below A) opens it rooted
				// at A.
				const inner = await writes.workspace("Inner app", C, ids.kind("p4-test-app.app"));
				await page.open(pathTo([pi, A, C, inner], "?app=p4-test-app.app"));
				await entries(
					page,
					`p4-test-app.app@${inner} p4-test-app.app@${A} p4-test-app.global@ p4-test-home.launcher@`,
				);
				await page.browser.click(`[data-switcher-popup] [data-switcher-root="${A}"]`);
				await at(page, pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(`document.querySelector("[data-app]")?.dataset.root === ${JSON.stringify(A)}`);
			},
			LAUNCHER,
		);
	});

	// Astra, round 2, should 1: the inert outer root vanished inside the inner app though another reader root reached
	// it.
	it("keeps an inert outer root another reader root reaches listed inside the inner app", async () => {
		await chromePage(
			"kim",
			async (page, tree, writes) => {
				const { pi, A, C } = tree;
				const inner = await writes.workspace("Inner app", A, ids.kind("p4-test-app.app"));
				const alpha = await writes.workspace("Alpha", inner);
				await writes.role(personOf(tree, "kim"), "editor", { workspace: alpha });
				await page.open("/");
				await at(page, "/?app=p4-test-app.global");
				// Each pick waits for the whole list: an entry that comes later moves the ones below it under the click.
				await entries(page, `p4-test-home.launcher@ p4-test-app.app@${A} p4-test-app.app@${inner}`);
				await page.browser.settled("[data-switcher-popup]");
				await page.browser.click(`[data-switcher-popup] [data-switcher-root="${A}"]`);
				await at(page, pathTo([pi, A, C], "?app=p4-test-app.app"));
				await entries(
					page,
					`p4-test-app.app@${A} p4-test-app.app@${inner} p4-test-app.global@ p4-test-home.launcher@`,
				);
				await page.browser.settled("[data-switcher-popup]");
				await page.browser.click(`[data-switcher-popup] [data-switcher-root="${inner}"]`);
				await at(page, pathTo([pi, A, inner, alpha], "?app=p4-test-app.app"));
				await page.browser.wait(`document.querySelector("[data-app]")?.dataset.root === ${JSON.stringify(inner)}`);
				await entries(
					page,
					`p4-test-app.app@${inner} p4-test-app.app@${A} p4-test-app.global@ p4-test-home.launcher@`,
				);
				await page.browser.click(`[data-switcher-popup] [data-switcher-root="${A}"]`);
				await at(page, pathTo([pi, A, C], "?app=p4-test-app.app"));
			},
			LAUNCHER,
		);
	});

	// Astra, round 3: a Ctrl+click on an entry moved this tab instead of opening another. Real input through a Base UI
	// link item, with the platform's new-tab modifier (Cmd on macOS, Ctrl elsewhere).
	it("leaves a new-tab click or a middle click on an entry to the browser: another tab, this screen unmoved", async () => {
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
			async (page, { pi, A, C, N }) => {
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await entries(
					page,
					`p4-test-app.app@${A} p4-test-app.global@ p4-test-home.launcher@ p4-test-app.nested@${N}`,
				);
				const href = (selector: string) =>
					page.browser.evaluate(
						`document.querySelector('[data-switcher-popup] ${selector}')?.closest("a")?.getAttribute("href")`,
					);
				assert.equal(
					await href(`[data-switcher-app="p4-test-home.launcher"]`),
					pathTo([pi, A, C], "?app=p4-test-home.launcher"),
				);
				assert.equal(await href(`[data-switcher-root="${N}"]`), pathTo([pi, A, N], "?app=p4-test-app.nested"));
				assert.equal(await href("[data-switcher-home]"), "/");
				const before = (await page.browser.history()).urls.length;
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?app=p4-test-home.launcher"));
				assert.equal((await page.browser.history()).urls.length, before + 1, "one entry, no reload");
				await page.browser.wait(`document.querySelector("[data-switcher-popup]") === null`);
			},
			LAUNCHER,
		);
	});

	it("keeps the path for a pick, opens an off-path root at its address, goes home; one hold of Pi for the page", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C, N }) => {
				await recordFrames(page);
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await entries(
					page,
					`p4-test-app.app@${A} p4-test-app.global@ p4-test-home.launcher@ p4-test-app.nested@${N}`,
				);
				await page.browser.click(`[data-switcher-popup] [data-switcher-app="p4-test-home.launcher"]`);
				await at(page, pathTo([pi, A, C], "?app=p4-test-home.launcher"));
				await page.browser.wait(`${TRIGGER} === "Launcher"`);
				await page.browser.click("[data-switcher]");
				await page.browser.click(`[data-switcher-popup] [data-switcher-root="${N}"]`);
				await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
				await page.browser.wait(`${TRIGGER} === "Nested"`);
				await page.browser.click("[data-switcher]");
				await page.browser.click("[data-switcher-home]");
				await at(page, "/?app=p4-test-app.global");
				// Pi held as `useWorkspace()` does (`""`), once for the page.
				const held = (await sentHolds(page)).filter(
					({ contract, params }) => contract === "p4.things.workspace" && JSON.parse(params).workspace === "",
				);
				assert.equal(held.length, 1);
			},
			LAUNCHER,
		);
	});

	it("gives a guest the inert root on her own path, at home too, opening her own workspace inside the app", async () => {
		await chromePage(
			"kim",
			async (page, { pi, A, C }) => {
				await page.open(pathTo([pi, A, C], "?app=p4-test-home.launcher"));
				await entries(page, `p4-test-app.app@${A} p4-test-app.global@ p4-test-home.launcher@`);
				await page.open("/");
				await at(page, "/?app=p4-test-app.global");
				await entries(page, `p4-test-home.launcher@ p4-test-app.app@${A}`);
				await page.browser.click(`[data-switcher-popup] [data-switcher-root="${A}"]`);
				await at(page, pathTo([pi, A, C], "?app=p4-test-app.app"));
			},
			LAUNCHER,
		);
	});

	it("reaches an inert root elsewhere only where the app would draw rooted at it", async () => {
		await chromePage("kim", async (page, tree, writes) => {
			const { pi, A } = tree;
			// Kim's second root, Alpha (sorted before her C), lies below Outer, a second root of the app's kind below A:
			// from Alpha's path A would open rooted at Outer, so A is reached from C's path, opening C.
			const outer = await writes.workspace("Outer", A, ids.kind("p4-test-app.app"));
			const alpha = await writes.workspace("Alpha", outer);
			await writes.role(personOf(tree, "kim"), "editor", { workspace: alpha });
			await page.open("/");
			await at(page, "/?app=p4-test-app.global");
			await page.browser.click("[data-switcher]");
			await page.browser.click(`[data-switcher-popup] [data-switcher-root="${A}"]`);
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.root === ${JSON.stringify(A)}`);
			await page.browser.click("[data-switcher]");
			await page.browser.click(`[data-switcher-popup] [data-switcher-root="${outer}"]`);
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.root === ${JSON.stringify(outer)}`);
			assert.equal(await page.browser.evaluate("location.pathname"), pathTo([pi, A, outer, alpha]));
		});
	});

	it("reaches every place at once, one below a level the reader holds inert too, its levels held by the frame", async () => {
		await chromePage("anna", async (page, tree, writes) => {
			// Anna's A and 59 workspaces of the app's root kind she is put into right below Pi, where she isn't.
			for (let i = 1; i < 60; i++) {
				const workspace = await writes.workspace(
					`W${String(i).padStart(2, "0")}`,
					tree.pi,
					ids.kind("p4-test-app.app"),
				);
				await writes.role({ kind: "person", person: tree.person.anna }, "editor", { workspace });
			}
			// Deep below a new workspace she isn't in: Outer (inert for her) is no place; Inner, below it, is.
			const outer = await writes.workspace("Outer", tree.pi);
			const inner = await writes.workspace("Inner", outer, ids.kind("p4-test-app.app"));
			await writes.role({ kind: "person", person: tree.person.anna }, "editor", { workspace: inner });
			await recordFrames(page);
			await page.open("/");
			// The frame's hold walks the inert level for the page's life, so opening the menu fetches nothing.
			const outerHolds = async () =>
				(await sentHolds(page)).filter(
					({ contract, params }) => contract === "p4.things.workspace" && JSON.parse(params).workspace === outer,
				).length;
			await eventually(outerHolds, (n) => n === 1);
			await page.browser.click("[data-switcher]");
			const roots = `document.querySelectorAll('[data-switcher-popup] [data-switcher-app="p4-test-app.app"]').length`;
			await page.browser.wait(`${roots} === 61`);
			const listed = await page.browser.evaluate<string[]>(
				`[...document.querySelectorAll("[data-switcher-root]")].map((e) => e.getAttribute("data-switcher-root"))`,
			);
			assert.ok(listed.includes(inner) && !listed.includes(outer));
			assert.equal(await outerHolds(), 1);
		});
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

		it(`lists an app reaching one place as one entry under Apps, named by the app, opening that place (${layout.name})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, N }, writes) => {
					// Named apart from their apps' titles, so an entry's text says which it is.
					await writes.rename(A, "Team");
					await writes.rename(N, "Nested place");
					await page.open("/");
					await at(page, "/?app=p4-test-app.global");
					await page.browser.click(layout.open);
					await page.browser.wait(`${groupsIn(layout.scope)} === "group:apps=Apps:Launcher,App,Nested"`);
					const nested = `${layout.scope} [data-switcher-root="${N}"]`;
					assert.equal(
						await page.browser.evaluate(`document.querySelector('${nested}').closest("a").getAttribute("href")`),
						pathTo([pi, A, N], "?app=p4-test-app.nested"),
					);
					await page.browser.click(nested);
					await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
					await page.browser.wait(`document.querySelector("[data-app]")?.dataset.root === ${JSON.stringify(N)}`);
				},
				{ ...LAUNCHER, viewport: layout.viewport },
			);
		});

		it(`moves an app to a group of its own, one entry per place, as a second place is added live, and back as it goes (${layout.name})`, async () => {
			await chromePage(
				"anna",
				async (page, tree, writes) => {
					const { pi, A, N } = tree;
					await writes.rename(N, "Nested place");
					await page.open("/");
					await at(page, "/?app=p4-test-app.global");
					await page.browser.click(layout.open);
					const groups = groupsIn(layout.scope);
					await page.browser.wait(`${groups} === "group:apps=Apps:Launcher,App,Nested"`);
					// Anna is given a role in a second root of the nested app, right below Pi, while the switcher is open.
					const second = await writes.workspace("Second place", pi, ids.kind("p4-test-app.nested"));
					await writes.role(personOf(tree, "anna"), "editor", { workspace: second });
					await page.browser.wait(
						`${groups} === "group:apps=Apps:Launcher,App | group:p4-test-app.nested=Nested:Nested place,Second place"`,
					);
					const href = (root: string) =>
						page.browser.evaluate(
							`document.querySelector('${layout.scope} [data-switcher-root="${root}"]').closest("a").getAttribute("href")`,
						);
					assert.equal(await href(N), pathTo([pi, A, N], "?app=p4-test-app.nested"));
					assert.equal(await href(second), pathTo([pi, second], "?app=p4-test-app.nested"));
					await writes.role(personOf(tree, "anna"), undefined, { workspace: second });
					await page.browser.wait(`${groups} === "group:apps=Apps:Launcher,App,Nested"`);
				},
				{ ...LAUNCHER, viewport: layout.viewport },
			);
		});
	}

	// Astra, ERNDL-1507 after-landing review: focus stayed at the entry's index as App moved into a group of its own, so
	// Enter opened Nested.
	it("keeps keyboard focus on an entry an app's second place regroups, Enter opening it (desktop)", async () => {
		await chromePage(
			"anna",
			async (page, tree, writes) => {
				const { pi, A, N } = tree;
				await page.open("/");
				await at(page, "/?app=p4-test-app.global");
				await page.browser.click("[data-switcher]");
				await page.browser.wait(
					`document.querySelector('[data-switcher-group="group:apps"] [data-switcher-root="${N}"]') !== null`,
				);
				// Keys go to the popup once it is in place: one pressed while it opens is lost.
				await page.browser.settled("[data-switcher-popup]");
				// The keyboard to App, the entry above Nested (the last).
				for (const [key, code] of [
					["End", 35],
					["ArrowUp", 38],
				] as const)
					for (const type of ["keyDown", "keyUp"])
						await page.browser.call("Input.dispatchKeyEvent", {
							type,
							key,
							code: key,
							windowsVirtualKeyCode: code,
						});
				const focused = `document.activeElement?.getAttribute("data-switcher-root")`;
				await page.browser.wait(`${focused} === ${JSON.stringify(A)}`);
				const second = await writes.workspace("Second place", pi, ids.kind("p4-test-app.app"));
				await writes.role(personOf(tree, "anna"), "editor", { workspace: second });
				await page.browser.wait(
					`document.querySelector('[data-switcher-group="group:p4-test-app.app"] [data-switcher-root="${A}"]') !== null`,
				);
				assert.equal(await page.browser.evaluate(focused), A, "focus kept on App");
				await page.browser.enter();
				await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
			},
			{ ...LAUNCHER, viewport: DESKTOP },
		);
	});

	it("lists no Pi for a member present only below it", async () => {
		await chromePage("anna", async (page, { pi, A, C, N }) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await entries(page, `p4-test-app.app@${A} p4-test-app.global@ p4-test-app.nested@${N}`);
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
