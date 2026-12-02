// Who may (`share-and-ticks.tsx`, `who-may-page.ts`) in a browser over the things fixtures: each cell's look (✓, ✕, a
// greyed ✓, empty, locked), a click writing the cell's first `next` value through the real `Workspace.setTick` (the
// manual row lands in the store), a cell with nothing offered not clickable; by the viewport the table on a desktop and
// cards on a phone, also in the Share dialog, from the first render (every layout drawn recorded, both widths, light
// and dark), following the viewport across 48rem; the Make column reading All, Some or None and opening its grants (a
// sheet on a phone, one opened staying shown across a rotation where cards are chosen, one Back closing it); a party
// added through the picker gets a line. `toggle`'s value from a cell (`toggled`). Browser
// cases skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { Cell, Column, Line } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { toggled } from "../who-may-page.ts";
import { attributeValues, LOOKS, onEveryPage, type PageWorld, pageWorld, recordAttribute } from "./page-world.ts";

const cell = (look: Cell["look"], next: Cell["next"], fields: Partial<Cell> = {}): Cell => ({
	local: look === "given" ? "given" : look === "withheld" ? "withheld" : "none",
	effective: look === "given" || look === "inherited" || look === "locked",
	others: look === "inherited",
	look,
	next,
	canTurn: { on: next.includes("given"), off: next.includes("withheld") || next.includes("none") },
	...fields,
});

const TICKS: Column[] = [
	{ kind: "tick", name: "link", label: { namespace: "things", key: "tickLink", params: [] }, for: "all" },
	{
		kind: "tick",
		name: "manageTicks",
		label: { namespace: "things", key: "tickManageTicks", params: [] },
		for: "all",
	},
	{ kind: "make", name: "@make:*", of: "" },
	{ kind: "make", name: "@make:notes.notes", of: "notes.notes" },
];

/** Who may of Team itself: Everyone here (Link given, Make some), Agents (Link greyed, none to make), the owner. */
async function whoMay(w: PageWorld): Promise<void> {
	const params = { workspace: w.team, thing: w.team, persons: true, groups: true, agents: true };
	const lines: Line[] = [
		{
			party: { kind: "everyone" },
			key: "everyone",
			rank: 0,
			label: "Everyone here",
			unnamed: false,
			sort: "everyone here",
			cells: {
				link: cell("given", ["withheld"]),
				manageTicks: cell("empty", ["given"]),
				"@make:*": cell("empty", ["given"]),
				"@make:notes.notes": cell("given", ["withheld"]),
			},
		},
		{
			party: { kind: "agents" },
			key: "agents",
			rank: 1,
			label: "Agents",
			unnamed: false,
			sort: "agents",
			cells: { link: cell("inherited", ["given", "withheld"]), "@make:*": cell("empty", []) },
		},
		{
			party: w.party,
			key: `person/${w.page.as.id}`,
			rank: 2,
			label: "Anna",
			unnamed: false,
			sort: "anna",
			cells: { link: cell("withheld", ["none"]), manageTicks: cell("locked", []) },
		},
	];
	await w.fixtures(async (f, ctx) => f.ticks({ list: "things.who-may", params, caller: w.caller, ticks: TICKS }, ctx));
	await w.list("things.who-may", params, lines);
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
			await w.probe("settings");
			await w.shows(`[data-things-who-may="table"] [data-things-line="agents"]`);
			const look = (line: string, tick: string) =>
				w.page.browser.evaluate(
					`document.querySelector('[data-things-line="${line}"] [data-things-cell="${tick}"] [data-look]')?.dataset.look`,
				);
			assert.deepEqual(
				[
					await look("everyone", "link"),
					await look("agents", "link"),
					await look(`person/${w.page.as.id}`, "link"),
					await look(`person/${w.page.as.id}`, "manageTicks"),
					await look("everyone", "manageTicks"),
				],
				["given", "inherited", "withheld", "locked", "empty"],
			);
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector('[data-things-line="person/${w.page.as.id}"] [data-things-cell="manageTicks"] button').disabled`,
				),
				true,
				"locked: nothing offered",
			);
			// Everyone here's Manage ticks: the click gives it, the store has the manual row.
			await w.page.browser.click(`[data-things-line="everyone"] [data-things-cell="manageTicks"] button`);
			const answer = await w.store(async (store, ctx) => {
				for (;;) {
					const rows = await store.ticks.here.page({ workspace: w.team }, 100, ctx);
					const found = rows.items.find(
						(row) => row.tick === "manageTicks" && row.party.kind === "everyone" && row.source.kind === "manual",
					);
					if (found !== undefined) return found;
					await new Promise((resolve) => setTimeout(resolve, 20));
				}
			});
			assert.equal(answer.gives, true);
			assert.ok(await w.gone("[data-things-error]"));
			// The Make column: Everyone here may make some, Agents none; its grants open in a popover.
			assert.equal(await w.page.browser.text(`[data-things-make="everyone"]`), "Some");
			assert.equal(await w.page.browser.text(`[data-things-make="agents"]`), "None");
			await w.page.browser.click(`[data-things-make="everyone"]`);
			await w.shows(`[data-things-make-grants="everyone"] [data-things-make-grant="@make:notes.notes"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("cards on a phone, one per party; the Make grants in a sheet; a picked party gets a line", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"], viewport: PHONE });
		try {
			await whoMay(w);
			await w.list("things.picker-list", { workspace: w.team, query: "", purpose: "party" }, [
				{ party: { kind: "person", person: "leo" }, key: "person/leo", label: "Leo", sort: "leo" },
			]);
			await w.probe("settings");
			// On a phone only the first section is open.
			await w.page.browser.click(`[data-things-section-toggle="who-may"]`);
			await w.shows(`[data-things-who-may="cards"] [data-things-line="everyone"]`);
			await w.page.browser.click(`[data-things-make="everyone"]`);
			await w.shows(`[data-sheet-frame="drawer"] [data-things-make-grant="@make:*"]`);
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await w.page.browser.click("[data-things-add-party]");
			await w.page.browser.click(`[data-things-pick="person/leo"]`);
			await w.shows(`[data-things-line="person/leo"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("in the Share dialog, a party picked gets its line and the dialog stays (the picker's sheet alone closes)", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"] });
		try {
			await whoMay(w);
			await w.list("things.picker-list", { workspace: w.team, query: "", purpose: "party" }, [
				{ party: { kind: "person", person: "leo" }, key: "person/leo", label: "Leo", sort: "leo" },
			]);
			await w.probe("manage-share", { t: w.team });
			// A click lands once the Share dialog has finished appearing (a click on its opening frame can miss).
			await w.page.browser.settled("[data-sheet-frame]");
			await w.page.browser.click("[data-things-add-party]");
			await w.page.browser.click(`[data-things-pick="person/leo"]`);
			await w.page.browser.wait(`document.querySelector("[data-things-add-party-sheet]") === null`);
			await w.shows(`[data-things-manage="share"] [data-things-line="person/leo"]`);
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
