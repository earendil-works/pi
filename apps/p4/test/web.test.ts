// `/v1/web`'s components as tokens (`src/api/v1/web.ts`), in a browser on the base probe (`test/plugins/base-probe/`):
// a token renders as written, `<Placed label="placed" />`, the implementation a plugin contributed for it; a token no
// plugin implements renders nothing. `useEvents` (Chord's, through `/v1/web`) on a thing's reference, on the hooks
// probe (`plugins/things/test/hooks-world.ts`): the latest listener is called for each event while mounted, a new
// listener per render subscribes nothing again, an event re-renders nothing, unmounting stops it; an `undefined` member
// (Hear not given) does nothing, and the events come once the tick is given, live. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage } from "@earendil-works/p4/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../plugins/things/test/hooks-world.ts";

describe("component tokens", { skip: BROWSER_SKIP }, () => {
	it("render the implementation `Components` has, and nothing while none does", async () => {
		const page = await openPage(
			{
				plugins: ["test/plugins/base-probe"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/w/pi?probe=component");
			await page.browser.wait(`document.querySelector("[data-placed]")?.textContent === "placed"`);
			assert.equal(
				await page.browser.evaluate(`document.querySelector("[data-component-probe]").children.length`),
				1,
			);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});

describe("useEvents on a thing's reference", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	/** The events heard, as `who:render:n`. */
	const heard = () => w.value<string[]>(`hooksProbe.heard.map((e) => e.who + ":" + e.render + ":" + e.n)`);

	it("calls the latest listener per event while mounted, subscribes once, re-renders nothing, and stops at unmount", async () => {
		const bell = await w.bell({ ticks: ["hear", "pull"] });
		await w.probe("events", { w: w.team, t: bell });
		await w.shows(`[data-listener="a"][data-member="true"]`);
		await w.shows(`[data-listener="control"][data-member="true"]`);
		const before = await w.value<{ a: number; control: number }>("({ ...hooksProbe.renders })");
		await w.page.browser.click("[data-ring]");
		await w.page.browser.wait("hooksProbe.heard.length === 2");
		assert.deepEqual((await heard()).sort(), [`a:${before.a}:1`, `control:${before.control}:1`]);
		// One render more, its own: the event rendered nothing; the new listener subscribed nothing again.
		await w.page.browser.click(`[data-rerender="a"]`);
		await w.shows(`[data-listener="a"][data-renders="1"]`);
		assert.equal(await w.value("hooksProbe.renders.a"), before.a + 1, "the event rendered nothing");
		assert.deepEqual(await w.value("hooksProbe.ons"), { a: 1, control: 1 }, "one subscription each, across renders");
		await w.page.browser.click("[data-ring]");
		await w.page.browser.wait("hooksProbe.heard.length === 4");
		assert.ok((await heard()).includes(`a:${before.a + 1}:2`), "the latest listener heard it");
		await w.page.browser.click("[data-unmount-a]");
		await w.page.browser.wait(`document.querySelector('[data-listener="a"]') === null`);
		await w.page.browser.click("[data-ring]");
		// The control heard the third ring; the unmounted listener did not.
		await w.page.browser.wait(`hooksProbe.heard.some((e) => e.who === "control" && e.n === 3)`);
		assert.deepEqual(
			(await heard()).filter((e) => e.endsWith(":3")).map((e) => e.split(":")[0]),
			["control"],
			"the unmounted listener heard nothing",
		);
	});

	it("does nothing for an undefined member (Hear not given), and hears once the tick is given, live", async () => {
		const bell = await w.bell({ ticks: ["pull"] });
		await w.probe("events", { w: w.team, t: bell });
		await w.shows(`[data-listener="a"][data-member="false"]`);
		await w.page.browser.click("[data-ring]");
		await w.shows(`[data-ring][data-rung="1"]`);
		await w.tick(ids.thing(bell), "hear");
		await w.shows(`[data-listener="a"][data-member="true"]`);
		await w.shows(`[data-listener="control"][data-member="true"]`);
		await w.page.browser.click("[data-ring]");
		await w.shows(`[data-ring][data-rung="2"]`);
		await w.page.browser.wait("hooksProbe.heard.length === 2");
		// The first ring was answered before the grant: only the second was heard, by both; nothing failed.
		assert.deepEqual((await heard()).map((e) => e.split(":")[0]).sort(), ["a", "control"]);
		assert.deepEqual(await w.value("hooksProbe.ons"), { a: 1, control: 1 });
	});
});
