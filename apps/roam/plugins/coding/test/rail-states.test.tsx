// The rail's views (`rail-view.tsx`, `rail-sections.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`) over its fixtures in
// a page, with the things' real page facet (the rows' sheets) and the row token drawn by the test's own row
// view, none of what they show asked of the server: Search keeps focus while the root loads or fails; an open level refused says
// "Not available" and one failed its words, never nothing; an open
// place with nothing to show says so where its rows would start (with things on once its things are in and none),
// one with rows and the root never; a place's content (things with a view) first, things on or off; a fixed thing's menu starts with saying so (target §20); a plugin action answering
// after its menu was dismissed closes no menu opened since; a menu Back closed lets go of the levels it held; the start
// opener changing with a move in the app renders no row. A row's menu over the model it is given (not the app frame's)
// runs its item, at both widths.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ManagedRow } from "@earendil-works/pi-roam/v1";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, navigate, type WholeHold } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { absent, back, present } from "../../../test/world-page.tsx";
import { type CodingRailSection, type RailAction, RailRowView } from "../contract.web.ts";
import { fixtureHref, RAIL, type RailFixture, railFixtures } from "../fixtures/rail.ts";
import { messages } from "../messages.ts";
import { type LevelSource, type RailInputs, railMenusOf, railModelOf } from "../rail-model.ts";
import { RailRowViewImpl } from "../rail-row-view.tsx";
import { SearchSection } from "../rail-search.tsx";
import { PlacesSection } from "../rail-sections.tsx";
import { RailViewImpl } from "../rail-view.tsx";
import { StartOpener } from "../start.tsx";

/** The coding plugin's texts, as its web facet contributes them. */
const TEXTS = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
});

/** The row token drawn by this test's own row view (the test's module graph: its contexts are the test's). */
const ROW_VIEW = [componentOf(RailRowView, RailRowViewImpl)];

/** The fixtures name apps through the coding catalog, even when the frame itself isn't mounted. */
function railPage(viewport: Viewport): Promise<ComponentPage> {
	return componentPage({
		builtIns: ["things", "preferences", "commands"],
		components: ROW_VIEW,
		facets: [{ name: "coding-texts", facet: TEXTS }],
		viewport,
	});
}

/** The rail over `fixture`'s state, the coding plugin's Places section in its place, its inputs changed by `over`. */
async function rail(
	fixture: RailFixture,
	over: Partial<RailInputs> = {},
	viewport: Viewport = DESKTOP,
): Promise<ComponentPage> {
	const model = modelOf(fixture, over);
	const opened = await railPage(viewport);
	opened.render(<RailViewImpl model={model} />);
	return opened;
}

/** The model of `fixture`'s state, the coding plugin's Places section in its place, its inputs changed by `over`. */
function modelOf(fixture: RailFixture, over: Partial<RailInputs> = {}) {
	const inputs: RailInputs = {
		...fixture.inputs,
		sections: [{ slot: "body", part: "pi.coding.places", order: 50, component: PlacesSection }],
		...over,
	};
	return railModelOf({ ...inputs, menus: railMenusOf(inputs) });
}

/** A level's listing in, with nothing in it. */
const NO_THINGS: WholeHold<ManagedRow> = { kind: "ready", rows: [] };

/** The text of the nested level under `workspace`'s row. */
const below = (workspace: string) => document.querySelector(`[data-coding-item="${workspace}"]`)?.textContent ?? "";

describe("the rail's levels", () => {
	it("keeps the focused Search as the root loads or fails", async () => {
		const page = await railPage(DESKTOP);
		const sections: CodingRailSection[] = [
			{ slot: "header", part: "pi.coding.search", order: 2, component: SearchSection },
			{ slot: "body", part: "pi.coding.places", order: 50, component: PlacesSection },
		];
		const fixture = railFixtures.freshPi();
		const view = (source: LevelSource) => <RailViewImpl model={modelOf(fixture, { sections, source })} />;
		page.render(view(railFixtures.loading().inputs.source));
		const search = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-command-menu-button]");
			assert.ok(found !== null, "Search is drawn");
			return found;
		});
		search.focus();
		page.render(view(fixture.inputs.source));
		await waitFor(() => assert.ok(document.querySelector(`[data-coding-row="${RAIL.loose}"]`) !== null));
		assert.ok(document.querySelector("[data-command-menu-button]") === search, "the same Search button");
		assert.ok(document.activeElement === search, "Search keeps focus");
		page.render(view({ ...fixture.inputs.source, useLevel: () => ({ kind: "failed", error: "Root failed" }) }));
		await page.screen.findByText("Root failed");
		assert.ok(document.activeElement === search, "a failure notice leaves Search focused");
	});

	it("says Not available under a level refused", async () => {
		await rail(railFixtures.denied());
		await waitFor(() => assert.ok(below(RAIL.webshop).includes("Not available"), below(RAIL.webshop)));
	});

	it("says a failed level's words under it", async () => {
		await rail(railFixtures.levelFailed());
		await waitFor(() =>
			assert.ok(below(RAIL.webshop).includes("The server couldn't read webshop."), below(RAIL.webshop)),
		);
	});

	const NOTE = "[data-coding-empty-note]";

	it("says Nothing here yet in an open place with nothing to show, where its rows would start", async () => {
		const page = await rail(railFixtures.emptyPlace());
		await present(`[data-coding-row="${RAIL.fixDeploy}"]`);
		const note = await present(NOTE);
		await page.loaded();
		assert.ok(absent(`[data-coding-level="${RAIL.project}"] ${NOTE}`), "no note where there are rows");
		assert.equal(document.querySelectorAll(NOTE).length, 1, "one note: none at the root");
		// In webshop's level, where its rows would be (one level in, under its name).
		assert.equal(
			note.closest("[data-coding-level]")?.getAttribute("data-coding-level"),
			RAIL.webshop,
			"the note in the empty place's level",
		);
		assert.equal(note.textContent, "Nothing here yet.");
	});

	const items = () =>
		[...document.querySelectorAll(`[data-coding-level="${RAIL.project}"] [data-coding-item]`)].map((item) =>
			item.getAttribute("data-coding-item"),
		);

	it("shows a place's content first with content shown, and no other thing", async () => {
		const page = await rail(railFixtures.content());
		await waitFor(() => assert.equal(items()[0], RAIL.plan, "its content first, content shown"));
		await page.loaded();
		assert.ok(!items().includes(RAIL.defaults) && !items().includes(RAIL.tools), "no other thing, content shown");
	});

	it("shows a place's content first with all things shown, once, the others too", async () => {
		await rail(railFixtures.content(), { switches: { things: "all" } });
		await waitFor(() => assert.ok(items().includes(RAIL.defaults), "the others, all shown"));
		assert.equal(items()[0], RAIL.plan, "its content first, all shown");
		assert.equal(items().filter((item) => item === RAIL.plan).length, 1, "drawn once");
	});

	it("shows none of a place's content with none shown", async () => {
		const page = await rail(railFixtures.content(), { switches: { things: "none" } });
		await waitFor(() => assert.ok(items().length > 0, "the rows"));
		await page.loaded();
		assert.ok(!items().includes(RAIL.plan), "no content with none shown");
	});

	const ON = { switches: { things: "all" } } as const;

	it("with things on, says Loading, not Nothing here yet, while the place's things aren't in", async () => {
		// Webshop's listing on its way (the fixture's): loading is no answer.
		const page = await rail(railFixtures.emptyPlace(), ON);
		await waitFor(() => assert.ok(below(RAIL.webshop).includes("Loading"), below(RAIL.webshop)));
		await page.loaded();
		assert.ok(absent(NOTE), "loading isn't empty");
	});

	it("with things on, says Nothing here yet once the place's things are in and none", async () => {
		const fixture = railFixtures.emptyPlace();
		const { source } = fixture.inputs;
		const none: LevelSource = {
			...source,
			useThings: (workspace) => {
				const listed = source.useThings(workspace);
				return workspace === RAIL.webshop ? NO_THINGS : listed;
			},
		};
		await rail(fixture, { ...ON, source: none });
		await present(NOTE);
	});

	it("starts a fixed thing's menu with saying so, and no other thing's", async () => {
		const page = await rail(railFixtures.things());
		const more = (thing: string) => document.querySelector(`[data-coding-item="${thing}"] [data-coding-more]`);
		const menu = () => document.querySelector("[data-coding-menu]");
		await waitFor(() => assert.ok(more(RAIL.defaults) !== null));
		await page.user.click(more(RAIL.defaults)!);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-coding-menu] [data-coding-note]")?.textContent,
				"Fixed: it comes with this place",
			),
		);
		// The note labels the group of items it explains, as Elanor's group labels do.
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-coding-menu] [data-coding-note]")
					?.parentElement?.querySelector("[data-coding-action]") != null,
				"the note heads its items' group",
			),
		);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(menu() === null, "the menu closed"));
		await page.user.click(more(RAIL.plan)!);
		await waitFor(() => assert.ok(document.querySelector("[data-coding-menu] [data-coding-action]") !== null));
		assert.ok(document.querySelector("[data-coding-menu] [data-coding-note]") === null, "no note on Plan's");
	});
});

describe("the rail's menu", () => {
	it("a call answering after its menu was dismissed leaves the menu opened since open", async () => {
		const answer = Promise.withResolvers<void>();
		const slow: RailAction = {
			id: "acme.slow",
			title: messages.message("open"),
			order: 55,
			run: () => answer.promise,
		};
		const page = await rail(railFixtures.tree(), { actions: [slow] });
		const more = () => document.querySelector(`[data-coding-item="${RAIL.project}"] [data-coding-more]`);
		const menu = () => document.querySelector("[data-coding-menu]");
		await waitFor(() => assert.ok(more() !== null));
		await page.user.click(more()!);
		await waitFor(() => assert.ok(document.querySelector('[data-coding-action="acme.slow"]') !== null));
		await page.user.click(document.querySelector('[data-coding-action="acme.slow"]')!);
		// Dismissed while the call is out, then opened again.
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(menu() === null, "the first menu closed"));
		await page.user.click(more()!);
		await waitFor(() => assert.ok(menu() !== null, "the menu opened again"));
		answer.resolve();
		await answer.promise;
		await page.loaded();
		assert.equal(more()?.getAttribute("aria-expanded"), "true", "the late answer closed the menu opened since");
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	// Opus and Astra, 4b round 1: the menu read the app frame's model, so a view over a fixture threw on its ⋯.
	it(`opens a row's menu over the model it is given and runs an item (${form})`, async () => {
		const fixture = railFixtures.tree();
		const page = await rail(fixture, {}, viewport);
		const more = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-coding-item="${RAIL.project}"] [data-coding-more]`);
			assert.ok(found !== null, "the project's ⋯");
			return found;
		});
		await page.user.click(more);
		// Settings is a link to the place's Settings face (copied, opened elsewhere as any link).
		const settings = "[data-coding-action='pi.coding.settings']";
		await waitFor(() =>
			assert.equal(
				document.querySelector(settings)?.getAttribute("href"),
				fixtureHref({ kind: "workspace", workspace: RAIL.project }, { kind: "settings" }),
			),
		);
		await page.user.click(document.querySelector<HTMLElement>("[data-coding-action='pi.coding.archive']")!);
		// Archive runs through the parent level the fixture supplied.
		await waitFor(() =>
			assert.deepEqual(fixture.calls, [{ act: "archive", arg: { workspace: RAIL.project, archived: true } }]),
		);
	});
}

describe("the rail's menu and Back", () => {
	it("lets go of the levels an open menu held once Back closed it", async () => {
		const fixture = railFixtures.tree();
		// Every workspace the rows' facts were asked for, in order (`undefined`: nothing held).
		const asked: (string | undefined)[] = [];
		const { source } = fixture.inputs;
		const spied: LevelSource = {
			...source,
			useFacts: (workspace) => {
				asked.push(workspace);
				return source.useFacts(workspace);
			},
		};
		const page = await rail(fixture, { source: spied });
		// A step to go Back from.
		navigate("/?second=1");
		const more = () => document.querySelector(`[data-coding-item="${RAIL.fixDeploy}"] [data-coding-more]`);
		await waitFor(() => assert.ok(more() !== null));
		await page.user.click(more()!);
		await waitFor(() => assert.ok(document.querySelector("[data-coding-menu]") !== null));
		// Only an open menu asks for a session's own level (its row holds none).
		assert.ok(asked.includes(RAIL.fixDeploy), "the open menu holds the session's level");
		const since = asked.length;
		await back();
		await waitFor(() => assert.ok(document.querySelector("[data-coding-menu]") === null, "Back closed the menu"));
		// The row draws again once it learns its menu closed: its facts asked anew.
		await waitFor(() => assert.ok(asked.length > since, "the row learns its menu closed"));
		assert.ok(!asked.slice(since).includes(RAIL.fixDeploy), "the closed menu holds nothing");
	});
});

describe("the rail's rows and the start opener", () => {
	it("renders no row when the start opener changes (each move in the app makes a new one)", async () => {
		const model = modelOf(railFixtures.tree());
		// A new opener per move, as the app's frame makes one per route.
		const moved = () => (
			<StartOpener.Provider value={() => {}}>
				<RailViewImpl model={model} />
			</StartOpener.Provider>
		);
		const page = await railPage(DESKTOP);
		page.render(moved());
		await waitFor(() => assert.ok(document.querySelector(`[data-coding-row="${RAIL.project}"]`) !== null));
		assert.ok(page.rendered("RowLine").length > 0, "the rows drew");
		page.rendered("RailViewImpl");
		page.render(moved());
		await waitFor(() => assert.ok(page.rendered("RailViewImpl").length > 0, "the rail drew again"));
		assert.deepEqual(page.rendered("RowLine"), [], "no row");
	});
});
