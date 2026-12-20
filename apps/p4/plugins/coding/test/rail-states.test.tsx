// The rail's views (`rail-view.tsx`, `rail-sections.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`) over its fixtures on
// page stand-ins, with the things' real page facet (the rows' sheets) and the row token drawn by the test's own row
// view, no Pi behind them: Search keeps focus while the root loads or fails; an open level refused says
// "Not available" and one failed its words, never nothing; an open
// place with nothing to show says so where its rows would start (with things on once its things are in and none),
// one with rows and the root never; a place's content (things with a view) first, things on or off; a fixed thing's menu starts with saying so (target §20); a plugin action answering
// after its menu was dismissed closes no menu opened since; a menu Back closed lets go of the levels it held; the start
// opener changing with a move in the app renders no row. A row's menu over the model it is given (not the app frame's)
// runs its item, at both widths; Copy link is offered only once the frame has the Pi's public base (`RailActs`'
// `copyLink`), in the menu open meanwhile too.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { ManagedRow } from "@earendil-works/p4/v1";
import { BACKGROUND_CONTEXT as context, defineFacet, Translations } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf, navigate, type WholeHold } from "@earendil-works/p4/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";
import { piKeysStandIn } from "../../../test/command-menu-rows.ts";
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

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The fixtures name apps through the coding catalog, even when the frame itself isn't mounted. */
function railPage(viewport: Viewport): Promise<PageStandIns> {
	return pageStandIns(
		{
			builtIns: ["things", "preferences", "commands"],
			serve: [piKeysStandIn()],
			components: ROW_VIEW,
			facets: [{ name: "coding-texts", facet: TEXTS }],
			viewport,
		},
		context,
	);
}

/** The rail over `fixture`'s state, the coding plugin's Places section in its place, its inputs changed by `over`. */
async function rail(
	fixture: RailFixture,
	over: Partial<RailInputs> = {},
	viewport: Viewport = DESKTOP,
): Promise<PageStandIns> {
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
		page = await railPage(DESKTOP);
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
		assert.deepEqual(page.errors, []);
	});

	it("says Not available under a level refused, and a failed level's words", async () => {
		page = await rail(railFixtures.denied());
		await waitFor(() => assert.ok(below(RAIL.webshop).includes("Not available"), below(RAIL.webshop)));
		await page.close(context);
		page = await rail(railFixtures.levelFailed());
		await waitFor(() =>
			assert.ok(below(RAIL.webshop).includes("The server couldn't read webshop."), below(RAIL.webshop)),
		);
	});

	it("says Nothing here yet in an open place with nothing to show, where its rows would start", async () => {
		page = await rail(railFixtures.emptyPlace());
		const note = "[data-coding-empty-note]";
		await waitFor(() => assert.ok(document.querySelector(`[data-coding-row="${RAIL.fixDeploy}"]`) !== null));
		await waitFor(() => assert.ok(document.querySelector(note) !== null, "the empty place's note"));
		assert.ok(
			document.querySelector(`[data-coding-level="${RAIL.project}"] ${note}`) === null,
			"no note where there are rows",
		);
		assert.equal(document.querySelectorAll(note).length, 1, "one note: none at the root");
		// In webshop's level, where its rows would be (one level in, under its name).
		assert.equal(
			document.querySelector(note)?.closest("[data-coding-level]")?.getAttribute("data-coding-level"),
			RAIL.webshop,
			"the note in the empty place's level",
		);
		assert.equal(document.querySelector(note)?.textContent, "Nothing here yet.");
	});

	it("shows a place's content first with content or all things shown, once; its other things only with all; none with none", async () => {
		const items = () =>
			[...document.querySelectorAll(`[data-coding-level="${RAIL.project}"] [data-coding-item]`)].map((item) =>
				item.getAttribute("data-coding-item"),
			);
		page = await rail(railFixtures.content());
		await waitFor(() => assert.equal(items()[0], RAIL.plan, "its content first, content shown"));
		assert.ok(!items().includes(RAIL.defaults) && !items().includes(RAIL.tools), "no other thing, content shown");
		await page.close(context);
		page = await rail(railFixtures.content(), { switches: { things: "all" } });
		await waitFor(() => assert.ok(items().includes(RAIL.defaults), "the others, all shown"));
		assert.equal(items()[0], RAIL.plan, "its content first, all shown");
		assert.equal(items().filter((item) => item === RAIL.plan).length, 1, "drawn once");
		await page.close(context);
		page = await rail(railFixtures.content(), { switches: { things: "none" } });
		await waitFor(() => assert.ok(items().length > 0, "the rows"));
		assert.ok(!items().includes(RAIL.plan), "no content with none shown");
		assert.deepEqual(page.errors, []);
	});

	it("with things on, says Nothing here yet only once the place's things are in and none", async () => {
		const fixture = railFixtures.emptyPlace();
		const on = { switches: { things: "all" } } as const;
		const note = () => document.querySelector("[data-coding-empty-note]");
		// Webshop's listing on its way (the fixture's): loading is no answer.
		page = await rail(fixture, on);
		await waitFor(() => assert.ok(below(RAIL.webshop).includes("Loading"), below(RAIL.webshop)));
		assert.ok(note() === null, "loading isn't empty");
		await page.close(context);
		// In, and none.
		const { source } = fixture.inputs;
		const none: LevelSource = {
			...source,
			useThings: (workspace) => {
				const listed = source.useThings(workspace);
				return workspace === RAIL.webshop ? NO_THINGS : listed;
			},
		};
		page = await rail(fixture, { ...on, source: none });
		await waitFor(() => assert.ok(note() !== null, "no things either: the note"));
	});

	it("starts a fixed thing's menu with saying so, and no other thing's", async () => {
		page = await rail(railFixtures.things());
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
		fireEvent.keyDown(menu()!, { key: "Escape" });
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
		page = await rail(railFixtures.tree(), { actions: [slow] });
		const more = () => document.querySelector(`[data-coding-item="${RAIL.project}"] [data-coding-more]`);
		const menu = () => document.querySelector("[data-coding-menu]");
		await waitFor(() => assert.ok(more() !== null));
		await page.user.click(more()!);
		await waitFor(() => assert.ok(document.querySelector('[data-coding-action="acme.slow"]') !== null));
		await page.user.click(document.querySelector('[data-coding-action="acme.slow"]')!);
		// Dismissed while the call is out, then opened again.
		fireEvent.keyDown(menu()!, { key: "Escape" });
		await waitFor(() => assert.ok(menu() === null, "the first menu closed"));
		await page.user.click(more()!);
		await waitFor(() => assert.ok(menu() !== null, "the menu opened again"));
		answer.resolve();
		await answer.promise;
		// The late answer's continuations are microtasks, React's render a task: two macrotask turns run them all.
		for (let turn = 0; turn < 2; turn++) await new Promise((settle) => setImmediate(settle));
		assert.equal(more()?.getAttribute("aria-expanded"), "true", "the late answer closed the menu opened since");
	});
});

describe("the rail's Copy link", () => {
	// Astra, review 2: a link copied before `PublicBase` answered named the page's own address.
	it("offers Copy link only once the public base is known, in the menu open meanwhile", async () => {
		const fixture = railFixtures.tree();
		// The frame's acts while `usePublicHref` answers nothing, and once it answered.
		const pending = modelOf(fixture, { act: { ...fixture.inputs.act, copyLink: undefined } });
		const known = modelOf(fixture);
		let answer: () => void = () => {};
		function Answering() {
			const [model, setModel] = useState(pending);
			answer = () => setModel(known);
			return <RailViewImpl model={model} />;
		}
		page = await railPage(DESKTOP);
		page.render(<Answering />);
		const more = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-coding-item="${RAIL.project}"] [data-coding-more]`);
			assert.ok(found !== null, "the project's ⋯");
			return found;
		});
		await page.user.click(more);
		const copy = "[data-coding-action='pi.coding.copy-link']";
		await waitFor(() => assert.ok(document.querySelector("[data-coding-action='pi.coding.settings']") !== null));
		assert.ok(document.querySelector(copy) === null, "no Copy link before the public base is known");
		answer();
		const offered = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(copy);
			assert.ok(found !== null, "Copy link in the menu open meanwhile");
			return found;
		});
		await page.user.click(offered);
		await waitFor(() =>
			assert.deepEqual(fixture.calls, [
				{ act: "copyLink", arg: fixtureHref({ kind: "workspace", workspace: RAIL.project }) },
			]),
		);
		assert.deepEqual(page.errors, []);
	});
});

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	// Opus and Astra, 4b round 1: the menu read the app frame's model, so a view over a fixture threw on its ⋯.
	it(`opens a row's menu over the model it is given and runs an item (${form})`, async () => {
		const fixture = railFixtures.tree();
		page = await rail(fixture, {}, viewport);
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
		await page.user.click(document.querySelector<HTMLElement>("[data-coding-action='pi.coding.copy-link']")!);
		// The menu read the levels of the model it was given (the fixture's source), the call through its act.
		await waitFor(() =>
			assert.deepEqual(fixture.calls, [
				{ act: "copyLink", arg: fixtureHref({ kind: "workspace", workspace: RAIL.project }) },
			]),
		);
		assert.deepEqual(page.errors, []);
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
		page = await rail(fixture, { source: spied });
		// A step to go Back from.
		navigate("/?second=1");
		const more = () => document.querySelector(`[data-coding-item="${RAIL.fixDeploy}"] [data-coding-more]`);
		await waitFor(() => assert.ok(more() !== null));
		await page.user.click(more()!);
		await waitFor(() => assert.ok(document.querySelector("[data-coding-menu]") !== null));
		// Only an open menu asks for a session's own level (its row holds none).
		assert.ok(asked.includes(RAIL.fixDeploy), "the open menu holds the session's level");
		const since = asked.length;
		page.back();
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
		page = await railPage(DESKTOP);
		page.render(moved());
		await waitFor(() => assert.ok(document.querySelector(`[data-coding-row="${RAIL.project}"]`) !== null));
		assert.ok(page.rendered("RowLine").length > 0, "the rows drew");
		page.rendered("RailViewImpl");
		page.render(moved());
		await waitFor(() => assert.ok(page!.rendered("RailViewImpl").length > 0, "the rail drew again"));
		assert.deepEqual(page.rendered("RowLine"), [], "no row");
		assert.deepEqual(page.errors, []);
	});
});
