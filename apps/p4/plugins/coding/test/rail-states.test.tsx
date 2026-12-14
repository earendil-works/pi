// The rail's views (`rail-view.tsx`, `rail-sections.tsx`, `rail-row-view.tsx`, `rail-menu.tsx`) over its fixtures on
// page stand-ins, with the things' and the coding plugin's real page facets (the row token, the rows' sheets), no Pi
// behind them. Page audit round 2: an open level refused says "Not available" and one failed its words, never nothing
// (D8); a fixed thing's row has its lock (D12, target §20); a plugin action answering after its menu was dismissed
// closes no menu opened since (D11).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import type { RailAction } from "../contract.web.ts";
import { RAIL, type RailFixture, railFixtures } from "../fixtures/rail.ts";
import { messages } from "../messages.ts";
import { type RailInputs, railMenusOf, railModelOf } from "../rail-model.ts";
import { PlacesSection } from "../rail-sections.tsx";
import { RailViewImpl } from "../rail-view.tsx";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The rail over `fixture`'s state, the coding plugin's Places section in its place, its inputs changed by `over`. */
async function rail(fixture: RailFixture, over: Partial<RailInputs> = {}): Promise<PageStandIns> {
	const inputs: RailInputs = {
		...fixture.inputs,
		sections: [{ id: "pi.coding.places", order: 50, section: PlacesSection }],
		...over,
	};
	const model = railModelOf({ ...inputs, menus: railMenusOf(inputs) });
	const opened = await pageStandIns({ builtIns: ["things", "coding"], viewport: DESKTOP }, context);
	opened.render(<RailViewImpl model={model} />);
	return opened;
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
