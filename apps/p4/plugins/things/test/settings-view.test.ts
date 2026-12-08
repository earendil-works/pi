// The generic Settings view (`settings-view.tsx`) in a browser, on the real store: a workspace's General with Rename
// where its parent gives it (and the rename reaching `info`), Archive with Move in the parent (archived, it and what is
// below it are unreadable until restored: the page's hold denied, let in again at the restore); a thing living here
// with Rename, Opens with and Delete (the confirm ends on the workspace's Settings), one from above with only its Hide
// switch and where it comes from, a bare row with its reader's actions only; sections collapsible, by the viewport: all
// open on a desktop, only General on a phone, from the first render (every section ever opened recorded), a closed one
// holding nothing (counted from the frames the page sends: no list held, and one object per section shown), following
// the viewport across 48rem; General's Opens with listing views and the listed apps, its Default reading the app the page host
// would pick ("As above: Nested" under a nearer place opening with it), read-only without Rename; an app an inert row's
// Opens with names drawing for a guest below it, at both widths; every role at both widths, light and dark; a fixed
// thing (made in its workspace's own commit) with Rename and no Remove or Delete though linked only there, the line
// under its name worded by its workspace kind (or the things layer's), the lock on its row, at both widths, light and
// dark. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import { attributeValues, LOOKS, onEveryPage, type PageWorld, pageWorld, recordAttribute } from "./page-world.ts";
import { paging } from "./test-app-page.ts";

const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** The components probe the page tests load (`pageWorld`'s default). */
const THINGS_PROBE = ["test/plugins/things-probe"];

/** Gives the page's person Editor in Pi too (Team's parent). */
const inPi = (w: PageWorld) => w.role(w.party, "editor", { workspace: w.pi });

describe("the Settings view", { skip: BROWSER_SKIP }, () => {
	it("a workspace: Rename on itself; Archive with the parent's Move, unreadable until restored, below it too", async () => {
		const w = await pageWorld();
		try {
			await inPi(w);
			await w.probe("settings");
			await w.shows("[data-things-rename-input]");
			await w.page.browser.type("[data-things-rename-input]", " B");
			await w.page.browser.click("[data-things-rename]");
			await w.page.browser.wait(`document.querySelector("[data-things-rename-input]").value === "Team B"`);
			// Archived, it is unreadable until restored: the page's hold of it is denied, its sections go; restored (from
			// the parent's archive), the same hold is let in again.
			await w.page.browser.click(`[data-things-archive="archive"]`);
			await w.page.browser.wait(`document.querySelector("[data-things-general]") === null`);
			await w.store((store, ctx) => store.setArchived({ parent: w.pi, workspace: w.team, archived: false }, ctx));
			await w.shows(`[data-things-general="held"]`);
			// A workspace below: Archive there with Move in Team; Team archived, it is unreadable too.
			const inner = await w.store((store, ctx) =>
				store.makeWorkspace(
					{
						kind: ids.kind("p4.things.plain"),
						workspace: w.team,
						name: "Inner",
						input: {},
						by: BY,
					},
					ctx,
				),
			);
			await w.probe("settings", { w: inner });
			// Archive comes from the parent's (Team's) Move.
			await w.shows(`[data-things-general="held"]`);
			await w.shows("[data-things-archive]");
			await w.store((store, ctx) => store.setArchived({ parent: w.pi, workspace: w.team, archived: true }, ctx));
			await w.page.browser.wait(`document.querySelector("[data-things-general]") === null`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a workspace's Opens with offers its kind's views, those offered on its kind and the all-workspace views; a choice sets it on itself", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(`/w/${pi}/${A}/${C}/settings`);
			await page.browser.click("[data-things-opens-with]");
			for (const view of ["p4-test-app.child", "p4-test-app.kids", "p4-test-app.wide"])
				await page.browser.wait(`document.querySelector('[data-things-opens-with-item="view ${view}"]') !== null`);
			await page.browser.click(`[data-things-opens-with-item="view p4-test-app.child"]`);
			const chosen = async () =>
				page.server.host.root(
					async (ctx) =>
						(await (await ctx.get(ThingsStore, {})).workspaces.one.page({ workspace: ids.workspace(C) }, 1, ctx))
							.items[0]?.opensWith,
					context,
				);
			// Its own setOpensWith wrote the view (an Editor of A is one of C).
			await eventually(chosen, (opensWith) => opensWith?.kind === "view" && opensWith.view === "p4-test-app.child");
		});
	});

	it("a workspace's Opens with offers the apps too; one chosen holds below: Default reads As above there", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(`/w/${pi}/${A}/settings`);
			await page.browser.click("[data-things-opens-with]");
			await page.browser.wait(
				`document.querySelector('[data-things-opens-with-item="app p4-test-app.global"]') !== null`,
			);
			// An app not listed (ERNDL-1550) isn't offered.
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector('[data-things-opens-with-item="app p4-test-app.unlisted"]') === null`,
				),
				true,
			);
			await page.browser.click(`[data-things-opens-with-item="app p4-test-app.global"]`);
			const opensWith = () =>
				page.server.host.root(
					async (ctx) =>
						(await (await ctx.get(ThingsStore, {})).workspaces.one.page({ workspace: ids.workspace(A) }, 1, ctx))
							.items[0]?.opensWith,
					context,
				);
			await eventually(opensWith, (value) => value?.kind === "app" && value.app === "p4-test-app.global");
			// Below A, C's Default is A's app.
			await page.open(`/w/${pi}/${A}/${C}/settings`);
			await page.browser.wait(
				`document.querySelector("[data-things-opens-with]")?.textContent.includes("As above: Global") === true`,
			);
		});
	});

	it("Default reads the app the page host would pick: a nearer Opens with beats an app named higher up", async () => {
		await paging("anna", async (page, { pi, A, N, M }, writes) => {
			await writes.store((store, ctx) =>
				store.setOpensWith({ workspace: A, opensWith: { kind: "app", app: ids.view("p4-test-app.global") } }, ctx),
			);
			await page.open(`/w/${pi}/${A}/${N}/${M}/settings`);
			await page.browser.wait(
				`document.querySelector("[data-things-opens-with]")?.textContent.includes("As above: Nested") === true`,
			);
		});
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`an app named in an inert row's Opens with draws for a guest below it, rooted there (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await paging(
				"kim",
				async (page, { pi, A, C }, writes) => {
					await writes.store((store, ctx) =>
						store.setOpensWith(
							{ workspace: A, opensWith: { kind: "app", app: ids.view("p4-test-app.global") } },
							ctx,
						),
					);
					await page.open(`/w/${pi}/${A}/${C}`);
					await page.browser.wait(`document.querySelector("[data-app]")?.dataset.app === "p4-test-app.global"`);
					assert.equal(await page.browser.evaluate(`document.querySelector("[data-app]").dataset.root`), A);
					// Kim is inert at A: A itself is not available to her.
					await page.open(`/w/${pi}/${A}`);
					await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
				},
				{ viewport },
			);
		});
	}

	it("without the workspace's Rename (a Participant) its name is text and Opens with is disabled", async () => {
		const w = await pageWorld({ as: "participant" });
		try {
			await w.probe("settings");
			await w.shows("[data-things-general] [data-things-name]");
			assert.ok(await w.gone("[data-things-rename-input]"));
			await w.shows("[data-things-opens-with]");
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector("[data-things-opens-with]").hasAttribute("data-disabled")`,
				),
				true,
			);
		} finally {
			await w.close();
		}
	});

	it("a thing living here: Rename, Opens with, Delete, the confirm ending on the workspace's Settings", async () => {
		const w = await pageWorld();
		try {
			const plan = await w.thing("Plan");
			await w.probe("settings-thing", { t: plan });
			await w.shows(`[data-things-delete]`);
			await w.shows("[data-things-opens-with]");
			await w.page.browser.click(`[data-things-delete]`);
			await w.page.browser.click("[data-things-confirm-yes]");
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/settings"`);
			const gone = await w.store(
				async (store, ctx) => (await store.things.one.page({ thing: ids.thing(plan) }, 1, ctx)).items.length,
			);
			assert.equal(gone, 0, "deleted");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a thing from above has only its Hide switch; a bare row its Delete (no Share for a reader without it)", async () => {
		const w = await pageWorld();
		try {
			// Groceries comes down from Pi, where the person is too: where it comes from is named.
			await inPi(w);
			const up = await w.thing("Groceries", { workspace: w.pi });
			await w.probe("settings-thing", { t: up });
			await w.shows(`[data-things-hide="${up}"]`);
			await w.shows(`[data-things-from="above"]`);
			assert.ok(await w.gone("[data-things-rename-input]"));
			assert.ok(await w.gone("[data-things-delete]"));
			assert.ok(await w.gone("[data-things-opens-with]"));
			// Not let in (her own None row on it), but hers to move: its Settings face with Delete alone (an Editor has
			// no Share: no Share section).
			const bare = await w.thing("Tools");
			await w.role(w.party, "none", { thing: bare });
			await w.probe("settings-thing", { t: bare });
			await w.shows("[data-things-delete]");
			assert.ok(await w.gone(`[data-things-section="share"]`));
			assert.ok(await w.gone("[data-things-rename-input]"));
			assert.ok(await w.gone("[data-things-opens-with]"));
		} finally {
			await w.close();
		}
	});

	it("sections: all open on a desktop; on a phone the first, a closed one holding nothing until opened", async () => {
		const w = await pageWorld({ viewport: PHONE });
		try {
			const plan = await w.thing("Plan");
			await w.probe("settings");
			await w.shows(`[data-things-section="general"] [data-things-general]`);
			assert.ok(await w.gone("[data-things-what-is-here]"), "closed: nothing held");
			await w.page.browser.click(`[data-things-section-toggle="what"]`);
			await w.shows(`[data-things-row="${plan}"]`);
		} finally {
			await w.close();
		}
	});
});

describe("what the Settings view holds (counted from the frames the page sends)", { skip: BROWSER_SKIP }, () => {
	it("one object per section shown, each held once however many components read it", async () => {
		const w = await pageWorld();
		try {
			await w.recordFrames();
			await w.probe("settings");
			await w.shows(`[data-things-section="share"] [data-things-share-ready]`);
			await w.shows("[data-things-what-is-here]");
			const holds = (await w.holds()).filter(({ contract }) => contract.startsWith("p4.things."));
			const named = holds.map(({ contract, params }) => `${contract} ${params}`);
			assert.equal(new Set(named).size, named.length, `no object held twice: ${named.join(" | ")}`);
			const contracts = holds.map(({ contract }) => contract).sort();
			assert.deepEqual(contracts, [
				// What is here's parts tell override and one-per-place kinds from the rest by the kinds view.
				"p4.things.kinds",
				// General's Opens with reads the path's rows ("As above"); Applies here's things' parts wait for their
				// disclosures.
				"p4.things.locate",
				// What is here's one listing: Here, Applies here and From above are its parts.
				"p4.things.managed-things-list",
				// Share's people (a reader without Share holds nothing else of it).
				"p4.things.share-list",
				// The workspace itself, and its parent (General's archive is its parent's method).
				"p4.things.workspace",
				"p4.things.workspace",
			]);
		} finally {
			await w.close();
		}
	});

	it("a collapsed section holds no list until it is opened (a phone's: only General opens at first)", async () => {
		const w = await pageWorld({ viewport: PHONE });
		try {
			await w.recordFrames();
			await w.probe("settings");
			await w.shows("[data-things-general]");
			const lists = async () => (await w.holds()).filter(({ contract }) => contract.endsWith("-list"));
			assert.deepEqual(await lists(), [], "closed sections: no list held");
			await w.page.browser.click(`[data-things-section-toggle="what"]`);
			await w.shows("[data-things-what-is-here]");
			// The section's lists are held by its components' effects, a moment after they render.
			const opened = await eventually(
				async () => (await lists()).map(({ contract }) => contract),
				(contracts) => contracts.length === 1,
			);
			assert.deepEqual(opened, ["p4.things.managed-things-list"]);
		} finally {
			await w.close();
		}
	});
});

describe("a fixed thing's Settings", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`has Rename and no Delete, its line worded by its workspace kind, a lock on its row (${look})`, async () => {
			const w = await pageWorld({ plugins: [...THINGS_PROBE, "test/plugins/fixed-probe"], viewport, colorScheme });
			try {
				/** A workspace of `kind` in Pi, the page's person an Editor in it (Rename, Move, Hide); and its badge. */
				const made = (kind: KindName, name: string) =>
					w.store(async (store, ctx) => {
						const workspace = await store.makeWorkspace({ kind, workspace: w.pi, name, input: {}, by: BY }, ctx);
						await store.setRole({ workspace, party: w.party, role: "editor", source: BY, by: BY }, ctx);
						const [place] = (await store.places.here.page({ workspace }, 1, ctx)).items;
						return { workspace, badge: place!.thing };
					});
				/** Waits until the fixed line reads `text` (it shows once its workspace kind is known). */
				const lineReads = (text: string) =>
					w.page.browser.wait(
						`document.querySelector("[data-things-fixed-line]")?.textContent === ${JSON.stringify(text)}`,
					);
				const crew = await made(ids.kind("p4-test-fixed-probe.crew"), "Crew");
				// Every value the line's marker takes, from the document's start: the line shows only once its workspace
				// kind is known, never first with the generic words.
				await recordAttribute(w.page, "data-things-fixed-line");
				await w.probe("settings-thing", { w: crew.workspace, t: crew.badge });
				await w.shows("[data-things-rename-input]");
				await lineReads("Part of this crew: it can't be removed or moved.");
				assert.deepEqual(await attributeValues(w.page, "data-things-fixed-line"), ["p4-test-fixed-probe.crew"]);
				assert.ok(await w.gone("[data-things-delete]"));
				await w.page.browser.screenshot(join(SHOTS, `settings-fixed-${look.replace(", ", "-")}.png`));
				// Its row in What is here carries the lock, named.
				await w.probe("what", { w: crew.workspace });
				await w.shows(`[data-things-fixed="${crew.badge}"][aria-label="Part of its workspace"]`);
				// A workspace kind that words no line: the things layer's.
				const bare = await made(ids.kind("p4-test-fixed-probe.bare"), "Bare");
				await w.probe("settings-thing", { w: bare.workspace, t: bare.badge });
				await lineReads("Part of this workspace: it can't be removed or moved.");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("the Settings view's sections by the viewport", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		const opened = viewport.phone ? ["general"] : ["general", "what", "share"];
		it(`opens ${viewport.phone ? "only General, holding no list" : "every section"}, from its first render (${look})`, async () => {
			const w = await pageWorld({ viewport, colorScheme });
			try {
				await recordAttribute(w.page, "data-things-section-fields");
				await w.recordFrames();
				await w.probe("settings");
				await w.shows(`[data-things-section-fields="general"] [data-things-general]`);
				const sections = [...(await attributeValues(w.page, "data-things-section-fields"))].sort();
				assert.deepEqual(sections, [...opened].sort(), "every section opened, however briefly");
				if (viewport.phone) {
					const lists = (await w.holds()).filter(({ contract }) => contract.endsWith("-list"));
					assert.deepEqual(lists, [], "a phone's closed sections: no list held");
				}
				await w.page.browser.screenshot(join(SHOTS, `settings-sections-${look.replace(", ", "-")}.png`));
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("follows the viewport across 48rem: a desktop's sections not chosen close on a phone's width, and open again", async () => {
		const w = await pageWorld();
		try {
			await w.probe("settings");
			await w.shows(`[data-things-section-fields="what"] [data-things-what-is-here]`);
			await w.page.browser.size(PHONE);
			await w.page.browser.wait(`document.querySelector('[data-things-section-fields="what"]') === null`);
			await w.shows(`[data-things-section-fields="general"]`);
			await w.page.browser.size(DESKTOP);
			await w.shows(`[data-things-section-fields="what"] [data-things-what-is-here]`);
		} finally {
			await w.close();
		}
	});
});

describe("the Settings view on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("settings", async (w, role) => {
		await w.probe("settings");
		await w.shows(`[data-things-section="general"] [data-things-general]`);
		// Rename on Team is its own, from Editor up (the owner is Admin at Pi); a guest (a Viewer) sees the name only.
		if (role !== "guest") await w.shows("[data-things-rename-input]");
		else {
			await w.shows(`[data-things-general="held"] [data-things-name]`);
			assert.ok(await w.gone("[data-things-rename-input]"));
		}
		assert.ok(!(await w.gone(`[data-things-section="share"]`)));
	});
});
