// Who may (`share-and-ticks.tsx`, `who-may-page.ts`) in a browser on the real store, the table the World serves: each
// cell's look (✓, ✕, a greyed ✓, empty, locked), a click writing the cell's first `next` value through the real
// `Workspace.setTick` (the manual row lands in the store), a cell with nothing offered not clickable; by the viewport
// the table on a desktop and cards on a phone, also in the Share dialog, from the first render (every layout drawn
// recorded, both widths, light and dark), following the viewport across 48rem; the Make column reading All, Some or
// None and opening its grants (a sheet on a phone, one opened staying shown across a rotation where cards are chosen,
// one Back closing it); a party added through the picker gets a line. `toggle`'s value from a cell (`toggled`). Browser
// cases skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Party } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { toggled } from "../who-may.ts";
import { BY } from "./hooks-world.ts";
import { attributeValues, LOOKS, onEveryPage, type PageWorld, pageWorld, recordAttribute } from "./page-world.ts";

/**
 * Who may of Team itself, its cells written as the page writes them (the manual rows, `setTick`): Everyone here given
 * Link and Make for notes (Make: Some), Agents withheld Link (Make: None), so the page's person's Link comes from
 * Everyone here (inherited); Leo put into Team's child Sub (the picker offers him; no line of his own in Team).
 * Answers Leo's id.
 */
async function whoMay(w: PageWorld): Promise<string> {
	const cell = (party: Party, tick: string, gives: boolean) =>
		w.store((store, ctx) => store.setTick({ workspace: w.team, thing: w.team, party, tick, gives }, ctx));
	await cell({ kind: "everyone" }, "link", true);
	await cell({ kind: "everyone" }, "@make:@earendil-works/p4-notes.notes", true);
	await cell({ kind: "agents" }, "link", false);
	const sub = await w.store((store, ctx) =>
		store.makeWorkspace(
			{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: w.team, name: "Sub", input: {}, by: BY },
			ctx,
		),
	);
	return w.person("Leo", sub);
}

describe("toggle's value", () => {
	it("off withholds while another route gives, else clears; on gives, or clears a local ✕ another route covers", () => {
		assert.equal(toggled({ local: "given", others: true }, false), "withheld");
		assert.equal(toggled({ local: "given", others: false }, false), "none");
		assert.equal(toggled({ local: "withheld", others: true }, true), "none");
		assert.equal(toggled({ local: "withheld", others: false }, true), "given");
		assert.equal(toggled({ local: "none", others: false }, true), "given");
	});
});

describe("Who may on the page", { skip: BROWSER_SKIP }, () => {
	it("draws each look, writes a cell's next value through setTick, offers nothing where nothing is offered", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"] });
		try {
			await whoMay(w);
			// The owner put into Team gets a line: their Manage ticks there is locked.
			const owner = await w.store(async (store, ctx) => (await store.machineOwner({}, ctx)).person);
			await w.putIn({ kind: "person", person: owner }, w.team);
			await w.probe("settings");
			await w.shows(`[data-things-who-may="table"] [data-things-line="person/${owner}"]`);
			const look = (line: string, tick: string) =>
				w.page.browser.evaluate(
					`document.querySelector('[data-things-line="${line}"] [data-things-cell="${tick}"] [data-look]')?.dataset.look`,
				);
			assert.deepEqual(
				[
					await look("everyone", "link"),
					await look(`person/${w.page.as.person}`, "link"),
					await look("agents", "link"),
					await look("everyone", "manageTicks"),
					await look(`person/${owner}`, "manageTicks"),
				],
				["given", "inherited", "withheld", "empty", "locked"],
			);
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector('[data-things-line="person/${owner}"] [data-things-cell="manageTicks"] button').disabled`,
				),
				true,
				"locked: nothing offered",
			);
			// A management tick on the Agents row: only ✕ is offered (given goes to a person, a group or one session's
			// agent), its button writing that.
			const agentsManage = `[data-things-line="agents"] [data-things-cell="manageTicks"] button`;
			assert.deepEqual(
				await w.page.browser.evaluate(
					`[document.querySelector('${agentsManage}').dataset.thingsNext, document.querySelector('${agentsManage}').disabled]`,
				),
				["withheld", false],
			);
			// Everyone here's Manage ticks: the click gives it, the store has the manual row.
			await w.page.browser.click(`[data-things-line="everyone"] [data-things-cell="manageTicks"] button`);
			const written = await eventually(
				() => w.store(async (store, ctx) => (await store.ticks.here.page({ workspace: w.team }, 100, ctx)).items),
				(rows) =>
					rows.some(
						(row) => row.tick === "manageTicks" && row.party.kind === "everyone" && row.source.kind === "manual",
					),
			);
			assert.equal(written.find((row) => row.tick === "manageTicks" && row.party.kind === "everyone")?.gives, true);
			assert.ok(await w.gone("[data-things-error]"));
			// The Make column: Everyone here may make some, Agents none; its grants open in a popover.
			assert.equal(await w.page.browser.text(`[data-things-make="everyone"]`), "Some");
			assert.equal(await w.page.browser.text(`[data-things-make="agents"]`), "None");
			await w.page.browser.click(`[data-things-make="everyone"]`);
			await w.shows(
				`[data-things-make-grants="everyone"] [data-things-make-grant="@make:@earendil-works/p4-notes.notes"]`,
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("cards on a phone, one per party; the Make grants in a sheet; a picked party gets a line", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"], viewport: PHONE });
		try {
			const leo = await whoMay(w);
			await w.probe("settings");
			// On a phone only the first section is open.
			await w.page.browser.click(`[data-things-section-toggle="who-may"]`);
			await w.shows(`[data-things-who-may="cards"] [data-things-line="everyone"]`);
			await w.page.browser.click(`[data-things-make="everyone"]`);
			await w.shows(`[data-sheet-frame="drawer"] [data-things-make-grant="@make:*"]`);
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await w.page.browser.click("[data-things-add-party]");
			await w.page.browser.click(`[data-things-pick="person/${leo}"]`);
			await w.shows(`[data-things-line="person/${leo}"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("in the Share dialog, a party picked gets its line and the dialog stays (the picker's sheet alone closes)", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"] });
		try {
			const leo = await whoMay(w);
			await w.probe("manage-share", { t: w.team });
			// A click lands once the Share dialog has finished appearing (a click on its opening frame can miss).
			await w.page.browser.settled("[data-sheet-frame]");
			await w.page.browser.click("[data-things-add-party]");
			await w.page.browser.click(`[data-things-pick="person/${leo}"]`);
			await w.page.browser.wait(`document.querySelector("[data-things-add-party-sheet]") === null`);
			await w.shows(`[data-things-manage="share"] [data-things-line="person/${leo}"]`);
			assert.ok(await w.gone("[data-closed]"), "the Share dialog stays open");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the viewport decides, also in the Share dialog: the table on a desktop, following the page to cards on a phone's width", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"], viewport: DESKTOP });
		try {
			await whoMay(w);
			await w.probe("manage-share", { t: w.team });
			await w.shows(`[data-things-manage="share"] [data-things-who-may="table"] [data-things-line="everyone"]`);
			await w.page.browser.size(PHONE);
			await w.shows(`[data-sheet-frame="drawer"] [data-things-who-may="cards"] [data-things-line="everyone"]`);
		} finally {
			await w.close();
		}
	});
});

describe("Who may's layout by the viewport", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		const layout = viewport.phone ? "cards" : "table";
		it(`the Share dialog only ever draws ${layout}, from its first render (${look})`, async () => {
			const w = await pageWorld({ ticks: ["manageTicks"], viewport, colorScheme });
			try {
				await whoMay(w);
				await recordAttribute(w.page, "data-things-who-may");
				await w.probe("manage-share", { t: w.team });
				await w.shows(
					`[data-things-manage="share"] [data-things-who-may="${layout}"] [data-things-line="everyone"]`,
				);
				assert.deepEqual(await attributeValues(w.page, "data-things-who-may"), [layout], "every layout drawn");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.screenshot(join(SHOTS, `who-may-layout-${look.replace(", ", "-")}.png`));
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("Who may's Make grants across a rotation", { skip: BROWSER_SKIP }, () => {
	// Astra, rw-1311v round 1: cards a caller chose stay as the viewport widens, and their open sheet hid with its entry
	// still current, so Back was spent on a sheet nobody saw.
	it("with cards chosen, an open Make sheet stays shown as the viewport widens, and one Back closes it", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"], viewport: PHONE });
		try {
			await whoMay(w);
			await w.probe("who-may-cards", { t: w.team });
			await w.shows(`[data-things-who-may="cards"] [data-things-make="everyone"]`);
			const base = (await w.page.browser.history()).index;
			await w.page.browser.click(`[data-things-make="everyone"]`);
			await w.shows(`[data-sheet-frame="drawer"] [data-things-make-grant="@make:*"]`);
			await w.page.browser.size({ ...DESKTOP, width: 768 });
			await w.shows(`[data-sheet-frame="modal"] [data-things-make-grant="@make:*"]`);
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			assert.equal((await w.page.browser.history()).index, base, "one Back: the entry under the sheet");
			await w.page.browser.size({ ...PHONE, width: 767 });
			await w.page.browser.evaluate(FRAMES);
			assert.ok(await w.gone("[data-sheet-frame]"), "closed: not shown again");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

/** A page expression settled once two more animation frames have run. */
const FRAMES = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";

describe("Who may on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("who-may", async (w) => {
		await whoMay(w);
		await w.probe("manage-share", { t: w.team });
		await w.shows(`[data-things-manage="share"] [data-things-line="everyone"]`);
		// The cells' offers are the server's (`next`); the picker's Add is there for every reader of the table.
		await w.shows("[data-things-add-party]");
	});
});
