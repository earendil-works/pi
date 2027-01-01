// What a thing row's ⋯ holds on a place's Settings face, and in which order (`thing-row-sheet.tsx`, `row-actions.ts`,
// `row-plugin-items.ts`; target §20), in a page (`things-page.tsx`: the things probe), with real presses: Open; Rename,
// Move…, Override here, Disable here; Share…, Settings, the plugins' items; Delete at the end, the one in the danger
// colour. In the anchored menu (Global's face on a desktop), the row's sheet (a desktop's other faces) and a phone's
// drawer. Share… opens the thing's own Share (`ManageDialog`), Settings its Settings face, both with the drawer gone;
// Share's Close and the browser's Back come back to the place's Settings. Who has Share…: whoever may share the thing
// there, for a thing from above too; not for a kind shared through its place. The plugins' items are the coding app's
// rail's (`CodingRailActions`, and the kind's own in `CodingRailRows`), given the row as the rail describes a thing; one
// whose `appliesTo` throws is left out, the menu stays.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, plugin, Translations } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CodingRailActions, CodingRailRows, type RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { FACE } from "./share-selectors.ts";
import { absent, present, thingsPage } from "./things-page.tsx";

/**
 * The documents' page part, their view (Open) and their Settings face's Share, with the plugins whose registries it
 * contributes to.
 */
const DOCUMENTS = ["markdown-documents", "mentions", "transcript", "preferences"];

/** With the coding app, whose rail's items these are, and the layout whose tabs' menus it adds to. */
const RAIL = [...DOCUMENTS, "coding", "layout"];

/** The open menu or sheet of a row's actions. */
const ACTIONS = "[data-things-row-menu], [data-things-thing-sheet]";

/** Each form the ⋯ takes, by the viewport and the place whose Settings it is in. */
const FORMS: readonly { readonly form: string; readonly viewport: Viewport; readonly where: "pi" | "team" }[] = [
	{ form: "the desktop's anchored menu", viewport: DESKTOP, where: "pi" },
	{ form: "the desktop's sheet", viewport: DESKTOP, where: "team" },
	{ form: "a phone's drawer", viewport: PHONE, where: "team" },
];

/** Opens the row of `thing`'s ⋯ and answers what it holds, in order. */
async function offered(page: ComponentPage, thing: string): Promise<string[]> {
	await page.user.click(await present(`${FACE} [data-things-row-more="${thing}"]`));
	const actions = await present(`[data-things-row-menu="${thing}"][data-open], [data-things-thing-sheet="${thing}"]`);
	await page.loaded();
	const items = actions.querySelectorAll("[role='menuitem'], [data-things-row-action], li button");
	return [...new Set([...items].map(({ textContent }) => textContent ?? ""))];
}

/** Share's sheet, once it shows whom it lists: its title. */
async function shareShown(page: ComponentPage): Promise<string | null | undefined> {
	const share = await present('[data-sheet-frame] [data-things-manage="share"]');
	await present('[data-things-manage="share"] [data-things-share-row]');
	await page.loaded();
	return share.closest("[data-sheet-frame]")?.querySelector("h2")?.textContent;
}

/** The place's Settings alone: no Share, no row sheet, no menu over them. */
async function settingsAlone() {
	await waitFor(() => {
		assert.ok(absent('[data-things-manage="share"]'), "Share closed");
		assert.ok(absent(ACTIONS), "no sheet or menu left");
		assert.ok(absent("[data-sheet-frame]"), "no sheet frame left");
	});
	await present(FACE);
}

/** A document "Plan" at the place of `where`, its Settings face shown to the owner. */
const plan = (viewport: Viewport, where: "pi" | "team") =>
	thingsPage({ as: "owner", viewport, builtIns: DOCUMENTS }, async ({ pi, team, thing }) => {
		const at = where === "pi" ? pi : team;
		return { probe: "settings", w: at, plan: await thing(DocumentKind, "Plan", at) };
	});

const OWN = ["Open", "Rename", "Move…", "Share…", "Settings", "Delete…"];

describe("a thing row's ⋯", () => {
	for (const { form, viewport, where } of FORMS) {
		it(`opens the thing's own Share; Close and Back return to the place's Settings (${form})`, async () => {
			const { page, plan: thing } = await plan(viewport, where);
			const address = location.href;
			assert.deepEqual(await offered(page, thing), OWN);
			await page.user.click(await present(`[data-things-row-share="${thing}"]`));
			assert.equal(await shareShown(page), "Share Plan");
			await waitFor(() => assert.ok(absent(ACTIONS), "the menu or the row's sheet is gone under it"));
			await page.user.click(await present("[data-sheet-close]"));
			await settingsAlone();
			assert.equal(location.href, address);

			await offered(page, thing);
			await page.user.click(await present(`[data-things-row-share="${thing}"]`));
			await shareShown(page);
			history.back();
			await settingsAlone();
			assert.equal(location.href, address);
			assert.deepEqual(await offered(page, thing), OWN, "the next press opens the menu again, not Share");
		});

		it(`opens the thing's Settings, and Back returns to the place's (${form})`, async () => {
			const { page, plan: thing } = await plan(viewport, where);
			const address = location.href;
			await offered(page, thing);
			await page.user.click(await present(`[data-things-row-settings="${thing}"]`));
			await waitFor(() => assert.ok(location.pathname.endsWith(`/t/${thing}/settings`), location.pathname));
			assert.ok(absent(ACTIONS), "no sheet or menu left");
			history.back();
			await waitFor(() => assert.equal(location.href, address));
			await settingsAlone();
		});
	}

	it("keeps Disable here among what changes a thing from above, and shares it where its reader may", async () => {
		const { page, up } = await thingsPage({ as: "owner", builtIns: DOCUMENTS }, async ({ pi, thing }) => ({
			probe: "settings",
			up: await thing(DocumentKind, "Groceries", pi),
		}));
		assert.deepEqual(await offered(page, up), ["Open", "Disable here", "Share…", "Settings"]);
		await page.user.click(await present("[data-things-row-share]"));
		assert.equal(await shareShown(page), "Share Groceries");
	});

	it("has no Share… for an Editor, who may not share the things", async () => {
		const { page, here, up } = await thingsPage({ builtIns: DOCUMENTS }, async ({ pi, thing }) => ({
			probe: "settings",
			here: await thing(DocumentKind, "Plan"),
			up: await thing(DocumentKind, "Groceries", pi),
		}));
		// Two documents are one row, folded open first.
		await page.user.click(await present(`${FACE} [data-things-kind-group="${DocumentKind.name}"]`));
		assert.deepEqual(await offered(page, here), ["Open", "Rename", "Settings", "Delete…"]);
		history.back();
		await settingsAlone();
		assert.deepEqual(await offered(page, up), ["Open", "Disable here", "Settings"]);
	});

	it("has no Share… on a kind shared through its place, as its own Settings face has none", async () => {
		const { page, files } = await thingsPage(
			{ as: "owner", builtIns: ["prompt", "mentions", "transcript", "preferences"] },
			async ({ thing }) => ({ probe: "settings", files: await thing(AgentsFilesKind, "Team files") }),
		);
		assert.deepEqual(await offered(page, files), ["Rename", "Move…", "Settings", "Delete…"]);
	});

	it("closes Share once the right to share goes, and has Share… no more", async () => {
		const { page, thing } = await thingsPage(
			{ as: "admin", viewport: PHONE, builtIns: DOCUMENTS },
			async ({ thing }) => ({ probe: "settings", thing: await thing(DocumentKind, "Plan") }),
		);
		await offered(page, thing);
		await page.user.click(await present(`[data-things-row-share="${thing}"]`));
		await shareShown(page);
		await page.setRole("editor");
		await settingsAlone();
		assert.deepEqual(await offered(page, thing), ["Open", "Rename", "Settings", "Delete…"]);
	});
});

describe("the plugins' items in a thing row's ⋯", () => {
	const own = plugin("test.row-items");
	const messages = own.messages({
		en: { places: "On places", install: "Install as app", first: "First", second: "Second", third: "Third" },
	});

	it("are the kind's own too, by order with the others, and one that throws when asked is left out", async () => {
		const item = (short: "first" | "second" | "third", order: number) => ({
			id: own.id(short),
			title: messages.message(short),
			order,
			run: async () => {},
		});
		const broken = () => {
			throw new Error("asked about a thing");
		};
		const rows = defineFacet((_host, self) => {
			self.contribute(Translations, messages.translations);
			self.contribute(CodingRailRows, [{ kind: DocumentKind.name, actions: [item("second", 75)] }]);
			self.contribute(CodingRailActions, [
				item("third", 75),
				item("first", 70),
				{ ...item("first", 71), id: own.id("broken"), appliesTo: broken },
			]);
		});
		const { page, thing } = await thingsPage(
			{
				as: "owner",
				builtIns: RAIL,
				facets: [{ name: own.name, facet: rows }],
				expectErrors: "an item's appliesTo throws",
			},
			async ({ thing }) => ({ probe: "settings", thing: await thing(DocumentKind, "Plan") }),
		);
		assert.deepEqual(await offered(page, thing), [...OWN.slice(0, -1), "First", "Second", "Third", "Delete…"]);
		assert.equal(page.errors.length, 1, "told once");
	});

	for (const { form, viewport, where } of FORMS) {
		it(`stand after Settings, get the row as the rail describes it, and close the menu once done (${form})`, async () => {
			const runs: RailRow[] = [];
			let go: ((refusal?: string) => void) | undefined;
			const rows = defineFacet((_host, self) => {
				self.contribute(Translations, messages.translations);
				self.contribute(CodingRailActions, [
					{
						id: own.id("places"),
						title: messages.message("places"),
						order: 1,
						appliesTo: (row) => row.kind === "workspace",
						run: async () => {},
					},
					{
						id: own.id("install"),
						title: messages.message("install"),
						order: 75,
						appliesTo: (row) => row.kind === "thing" && row.thingKind === DocumentKind.name,
						run: (row) =>
							new Promise((done, refuse) => {
								runs.push(row);
								go = (refusal) => (refusal === undefined ? done() : refuse(new Error(refusal)));
							}),
					},
				]);
			});
			const { page, w, at, thing } = await thingsPage(
				{
					as: "owner",
					viewport,
					builtIns: RAIL,
					facets: [{ name: own.name, facet: rows }],
				},
				async ({ pi, team, thing }) => {
					const at = where === "pi" ? [pi] : [pi, team];
					return { probe: "settings", w: at.at(-1)!, at, thing: await thing(DocumentKind, "Plan", at.at(-1)!) };
				},
			);
			const items = await offered(page, thing);
			assert.deepEqual(items, [...OWN.slice(0, -1), "Install as app", "Delete…"]);
			const item = '[data-things-row-action="test.row-items.install"]';
			await page.user.click(await present(item));
			await waitFor(() => assert.equal(runs.length, 1));
			assert.deepEqual(runs[0], {
				kind: "thing",
				workspace: w,
				thing,
				thingKind: DocumentKind.name,
				name: "Plan",
				from: null,
				letIn: true,
				shares: true,
				places: true,
				fixed: false,
				kept: false,
				hidden: false,
				path: at,
			});
			go!("Not on this computer.");
			await page.screen.findByText("Not on this computer.");
			await page.loaded();
			await page.user.click(await present(item));
			await waitFor(() => assert.equal(runs.length, 2));
			assert.ok(!absent(ACTIONS), "open while the call is out");
			go!();
			await settingsAlone();
		});
	}
});
