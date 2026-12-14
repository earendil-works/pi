// The rail's views (`rail-view.tsx`, `rail-sections.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`) over its fixtures on
// page stand-ins, with the things' real page facet (the rows' sheets) and the row token drawn by the test's own row
// view, no Pi behind them. Page audit round 2: an open level refused says "Not available" and one failed its words, never nothing
// (D8); a fixed thing's row has its lock (D12, target §20); a plugin action answering after its menu was dismissed
// closes no menu opened since (D11); a menu Back closed lets go of the levels it held (round 1, contexts C10); the
// start opener changing with a move in the app renders no row (round 1, contexts P6). A row's menu over the model it is
// given runs its item, at both widths (Opus and Astra, 4b round 1: the menu read the app frame's model; moved from
// `rail-view.test.ts`, ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { BACKGROUND_CONTEXT as context, defineFacet, Translations } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf, navigate } from "@earendil-works/p4/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { act, useMemo, useState } from "react";
import { type RailAction, RailRowView } from "../contract.web.ts";
import { fixtureHref, RAIL, type RailFixture, railFixtures } from "../fixtures/rail.ts";
import { messages } from "../messages.ts";
import { type LevelSource, type RailInputs, railMenusOf, railModelOf } from "../rail-model.ts";
import { RailRowViewImpl } from "../rail-row-view.tsx";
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

/** The rail over `fixture`'s state, the coding plugin's Places section in its place, its inputs changed by `over`. */
async function rail(
	fixture: RailFixture,
	over: Partial<RailInputs> = {},
	viewport: Viewport = DESKTOP,
): Promise<PageStandIns> {
	const model = modelOf(fixture, over);
	const opened = await pageStandIns(
		{ builtIns: ["things"], components: ROW_VIEW, facets: [{ name: "coding-texts", facet: TEXTS }], viewport },
		context,
	);
	opened.render(<RailViewImpl model={model} />);
	return opened;
}

/** The model of `fixture`'s state, the coding plugin's Places section in its place, its inputs changed by `over`. */
function modelOf(fixture: RailFixture, over: Partial<RailInputs> = {}) {
	const inputs: RailInputs = {
		...fixture.inputs,
		sections: [{ id: "pi.coding.places", order: 50, section: PlacesSection }],
		...over,
	};
	return railModelOf({ ...inputs, menus: railMenusOf(inputs) });
}

/** The text of the nested level under `workspace`'s row. */
const below = (workspace: string) => document.querySelector(`[data-coding-item="${workspace}"]`)?.textContent ?? "";

describe("the rail's levels", () => {
	it("says Not available under a level refused, and a failed level's words", async () => {
		page = await rail(railFixtures.denied());
		await waitFor(() => assert.ok(below(RAIL.webshop).includes("Not available"), below(RAIL.webshop)));
		await page.close(context);
		page = await rail(railFixtures.levelFailed());
		await waitFor(() =>
			assert.ok(below(RAIL.webshop).includes("The server couldn't read webshop."), below(RAIL.webshop)),
		);
	});

	it("draws a fixed thing's lock, named, and none on a thing that isn't fixed", async () => {
		page = await rail(railFixtures.things());
		await waitFor(() => assert.ok(document.querySelector(`[data-coding-item="${RAIL.defaults}"]`) !== null));
		const lock = document.querySelector(`[data-coding-item="${RAIL.defaults}"] [data-coding-fixed]`);
		assert.equal(lock?.getAttribute("aria-label") ?? null, "Fixed: it comes with this place");
		assert.ok(document.querySelector(`[data-coding-item="${RAIL.plan}"] [data-coding-fixed]`) === null);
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
		let move: () => void = () => {};
		function Moving() {
			const [moves, setMoves] = useState(0);
			move = () => setMoves((now) => now + 1);
			// A new opener per move, as the app's frame makes one per route.
			const open = useMemo(() => (_place: WorkspaceId) => void moves, [moves]);
			return (
				<StartOpener.Provider value={open}>
					<RailViewImpl model={model} />
				</StartOpener.Provider>
			);
		}
		page = await pageStandIns({ builtIns: ["things"], components: ROW_VIEW, viewport: DESKTOP }, context);
		page.render(<Moving />);
		await waitFor(() => assert.ok(document.querySelector(`[data-coding-row="${RAIL.project}"]`) !== null));
		page.rendered("RowLine");
		act(() => move());
		await waitFor(() => assert.ok(page!.rendered("RailViewImpl").length > 0, "the rail drew again"));
		assert.deepEqual(page.rendered("RowLine"), [], "no row");
	});
});
