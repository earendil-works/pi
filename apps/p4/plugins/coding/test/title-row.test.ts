// A session's grid in the window's top row the coding app shares (the layout's `titleRow`, `pane-splits.tsx`): one
// decision for the whole composition. Up, every top group's band fills the row over its group, from its top to its
// bottom, its tabs of their own height at its bottom, and every top group's content starts at the row's bottom, also a
// group narrower than its band's controls, which keep inside it.
// Down only where the row's free space over the composition (its span less the host's controls and the chrome's items)
// is under 200 px: every band in its group then, the composition still below the row. The decision reads geometry
// alone: tabs added to a group whose tabs no longer fit never move the bands down. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { address, areaWorld, makeDocument, noErrors, thingPane, writeCall } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { PAINTED } from "../../../test/page-tools.ts";
import { type Area, setTitlebarArea } from "../../../test/titlebar-area.ts";

/** A window as wide as a laptop's, the rail expanded beside the session. */
const VIEWPORT = { ...DESKTOP, width: 1440 } as const;

/** The least free space of the row over the composition for its tabs to go up (`pane-splits.tsx`). */
const LEAST_FREE = 200;

/** The layout's tree as the area stores it: a group, or a split of shares. */
type Node =
	| { kind: "group"; paneGroup: string; tabs: readonly string[]; active: string; pending: null }
	| { kind: "split"; direction: "row" | "column"; children: readonly Node[]; sizes: readonly number[] };

/** A group of `tabs` named by its `n`, its last tab active. */
function group(n: number, tabs: readonly string[]): Node {
	return {
		kind: "group",
		paneGroup: `g-${n.toString(16).padStart(16, "0")}`,
		tabs,
		active: tabs.at(-1)!,
		pending: null,
	};
}

/** The transcript's pane. */
const TRANSCRIPT = "transcript";

/** The coding world open at Deploy fix with `count` documents, a card in its conversation opening each. */
async function world(count: number): Promise<{ readonly w: CodingWorld; readonly things: readonly ThingId[] }> {
	const { w } = await areaWorld(VIEWPORT);
	const things: ThingId[] = [];
	for (let n = 0; n < count; n += 1) things.push(await makeDocument(w, `Notes ${n + 1}`));
	for (const thing of things) await writeCall(w, "thing_open", thing);
	await w.page.browser.wait(`document.querySelectorAll("[data-thing-open]").length === ${count}`);
	return { w, things };
}

/**
 * Shows Deploy fix's area as `tree` (holding views of `things`), the group `last` taking the next view opened, in the
 * titlebar area `area` (`undefined`: a browser's): the stored area written, the page opened anew. The area's record
 * exists once a view was opened: its first thing's, by its card.
 */
async function show(
	w: CodingWorld,
	things: readonly ThingId[],
	tree: Node,
	last: string,
	area: Area | undefined,
): Promise<void> {
	const { browser } = w.page;
	const deployFix = [w.pi, w.p3, w.deployFix];
	let key = await browser.evaluate<string | null>(
		`Object.keys(localStorage).find((k) => k.includes(":pi.coding.area:")) ?? null`,
	);
	if (key === null) {
		await browser.click(`[data-thing-open='${things[0]}']`);
		await browser.wait(`document.querySelector("[data-pane-tab='${thingPane(things[0]!)}']") !== null`);
		key = await browser.evaluate<string>(`Object.keys(localStorage).find((k) => k.includes(":pi.coding.area:"))`);
	}
	const views = Object.fromEntries(things.map((thing) => [thingPane(thing), { kind: "thing", thing, piece: [] }]));
	const record = { version: 1, lastUse: Date.now(), value: { tree, views, lastThing: last, unseen: [] } };
	await browser.evaluate(`localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(JSON.stringify(record))})`);
	await w.page.open(address(deployFix));
	await browser.wait(`document.querySelector("[data-coding-area] [data-title-row]") !== null`);
	await setTitlebarArea(browser, area);
	await browser.evaluate(PAINTED);
}

/** The row, the composition's decision and each top band with its group, as drawn. */
type Drawn = {
	readonly row: { readonly top: number; readonly bottom: number };
	/** A tab's own height: a large control's less an x-small padding (tab-bar.module.css's `--tab-height`). */
	readonly tabHeight: number;
	readonly place: string | null;
	readonly bands: readonly {
		readonly top: number;
		readonly bottom: number;
		readonly groupTop: number;
		/** Each of its tabs' top and bottom. */
		readonly tabs: readonly { readonly top: number; readonly bottom: number }[];
		readonly groupLeft: number;
		readonly groupRight: number;
		/** The rightmost right edge of the band's controls (the host's "+", "+n", ⋯), clipped where cut. */
		readonly controlsRight: number;
	}[];
};

/** Reads `Drawn` off the page. */
function drawn(w: CodingWorld): Promise<Drawn> {
	return w.page.browser.evaluate<Drawn>(`(() => {
		const bar = document.querySelector("[data-title-bar]").getBoundingClientRect();
		const root = document.querySelector("[data-coding-area] [data-title-row]");
		const bands = [...root.querySelectorAll("[data-pane-tabs][data-top-band]")].map((band) => {
			const box = band.getBoundingClientRect();
			const group = band.parentElement.getBoundingClientRect();
			const controls = [...band.children].filter((child) => !child.matches("[role='tablist'], :has([role='tablist'])"));
			const controlsRight = Math.max(...controls.map((child) => {
				const own = child.getBoundingClientRect();
				// A control cut at the band's padding is drawn to the band's content edge at most.
				return Math.min(own.right, box.right - parseFloat(getComputedStyle(band).paddingRight));
			}));
			const tabs = [...band.querySelectorAll("[data-pane-tab]")].map((tab) => { const own = tab.getBoundingClientRect(); return { top: own.top, bottom: own.bottom }; });
			return { top: box.top, bottom: box.bottom, tabs, groupTop: group.top, groupLeft: group.left, groupRight: group.right, controlsRight };
		});
		const probe = document.createElement("div");
		probe.style.blockSize = "calc(var(--semantic-dimension-size-large) - var(--semantic-dimension-space-padding-x-small))";
		document.body.append(probe);
		const tabHeight = probe.getBoundingClientRect().height;
		probe.remove();
		return { row: { top: bar.top, bottom: bar.bottom }, tabHeight, place: root.getAttribute("data-title-row"), bands };
	})()`);
}

/**
 * The row's free space over the composition now, in px: from the composition's left edge to the leftmost of the
 * chrome's items in the row, less the bar's gap kept around them (the free space `SharedRow` measures, where the
 * chrome's items are the only region over the composition).
 */
function freeOverComposition(w: CodingWorld): Promise<number> {
	return w.page.browser.evaluate<number>(`(() => {
		const bar = document.querySelector("[data-title-bar]");
		const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
		const lefts = [...bar.querySelectorAll("[data-title-bar-slot]")]
			.filter((slot) => slot.getClientRects().length > 0 && slot.getBoundingClientRect().width > 0)
			.map((slot) => slot.getBoundingClientRect().left);
		const composition = document.querySelector("[data-coding-area] [data-title-row]").getBoundingClientRect();
		return Math.min(composition.right, Math.min(...lefts) - gap) - composition.left;
	})()`);
}

/**
 * A titlebar area from the window's left edge that leaves the row `free` px over the composition: the host's own
 * controls taking the rest of the row on the right (as Radius' menu does), the chrome's items keeping to the area's end.
 */
async function areaLeaving(w: CodingWorld, free: number): Promise<Area> {
	// Measured with the area's end far from the window's: the bar keeps no padding there, as with every area below.
	const probe: Area = { x: 0, y: 0, width: VIEWPORT.width - 200, height: 52 };
	await setTitlebarArea(w.page.browser, probe);
	const now = await freeOverComposition(w);
	return { ...probe, width: probe.width - (now - free) };
}

/** Asserts every top band lies in the row and every top group's content starts at the row's bottom. */
function assertUp(seen: Drawn, what: string): void {
	assert.equal(seen.place, "up", what);
	assert.ok(seen.bands.length > 0, `${what}: top bands`);
	for (const band of seen.bands) {
		assert.equal(Math.round(band.top), Math.round(seen.row.top), `${what}: a band from the row's top`);
		assert.equal(Math.round(band.bottom), Math.round(seen.row.bottom), `${what}: to the row's bottom`);
		for (const tab of band.tabs) {
			assert.equal(Math.round(tab.bottom - tab.top), Math.round(seen.tabHeight), `${what}: a tab of its own height`);
			assert.equal(Math.round(tab.bottom), Math.round(seen.row.bottom), `${what}: a tab at the band's bottom`);
		}
		assert.equal(Math.round(band.groupTop), Math.round(seen.row.bottom), `${what}: its group below the row`);
	}
}

describe("the session's grid in the window's top row", { skip: BROWSER_SKIP }, () => {
	it("puts every top band in the row, every top group's content from its bottom, in a browser and an app's window", async () => {
		const { w, things } = await world(2);
		try {
			const tree: Node = {
				kind: "split",
				direction: "row",
				children: [
					group(1, [TRANSCRIPT]),
					{
						kind: "split",
						direction: "column",
						children: [group(2, [thingPane(things[0]!)]), group(3, [thingPane(things[1]!)])],
						sizes: [0.5, 0.5],
					},
				],
				sizes: [0.6, 0.4],
			};
			const areas: readonly (Area | undefined)[] = [
				undefined,
				{ x: 190, y: 0, width: VIEWPORT.width - 190, height: 52 },
				{ x: 0, y: 0, width: VIEWPORT.width - 146, height: 48 },
			];
			await show(w, things, tree, "g-0000000000000003", undefined);
			for (const area of areas) {
				await setTitlebarArea(w.page.browser, area);
				const seen = await drawn(w);
				assertUp(seen, JSON.stringify(area ?? "browser"));
				// The transcript's group and the right column's first: the lower group's band is its group's.
				assert.equal(seen.bands.length, 2, "two top bands");
			}
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("puts every top band in the row although a top group is narrower than its band's controls, those inside it", async () => {
		const { w, things } = await world(2);
		try {
			const tree: Node = {
				kind: "split",
				direction: "row",
				children: [group(1, [thingPane(things[0]!), thingPane(things[1]!)]), group(2, [TRANSCRIPT])],
				sizes: [0.07, 0.93],
			};
			await show(w, things, tree, "g-0000000000000001", undefined);
			const seen = await drawn(w);
			assertUp(seen, "a narrow group at the left");
			const narrow = seen.bands.reduce((a, b) => (a.groupRight - a.groupLeft < b.groupRight - b.groupLeft ? a : b));
			const controls = await w.page.browser.evaluate<number>(
				`Math.max(...[...document.querySelectorAll("[data-coding-area] [data-pane-tabs]")].map((band) => [...band.children].filter((child) => !child.querySelector("[role='tablist']")).reduce((sum, child) => sum + child.scrollWidth, 0)))`,
			);
			assert.ok(narrow.groupRight - narrow.groupLeft < controls, "the group narrower than its band's controls");
			assert.ok(narrow.controlsRight <= narrow.groupRight + 0.5, "its controls inside it");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps every band down only while the row's free space over the composition is under 200 px", async () => {
		const { w, things } = await world(2);
		try {
			const tree: Node = {
				kind: "split",
				direction: "row",
				children: [group(1, [TRANSCRIPT]), group(2, [thingPane(things[0]!), thingPane(things[1]!)])],
				sizes: [0.6, 0.4],
			};
			await show(w, things, tree, "g-0000000000000002", undefined);
			for (const [free, place] of [
				[LEAST_FREE - 10, "down"],
				[LEAST_FREE + 10, "up"],
				[LEAST_FREE - 10, "down"],
			] as const) {
				await setTitlebarArea(w.page.browser, await areaLeaving(w, free));
				const left = await freeOverComposition(w);
				assert.ok(Math.abs(left - free) < 1, `the row leaves ${free} px: ${left}`);
				const seen = await drawn(w);
				if (place === "up") {
					assertUp(seen, `${free} px free`);
					continue;
				}
				assert.equal(seen.place, "down", `${free} px free`);
				for (const band of seen.bands) {
					assert.equal(Math.round(band.top), Math.round(band.groupTop), `${free} px free: a band in its group`);
					assert.equal(Math.round(band.groupTop), Math.round(seen.row.bottom), `${free} px free: below the row`);
				}
			}
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("never moves the bands down for a tab added, however many no longer fit", async () => {
		const { w, things } = await world(7);
		try {
			const tree: Node = {
				kind: "split",
				direction: "row",
				children: [group(1, [TRANSCRIPT]), group(2, [thingPane(things[0]!), thingPane(things[1]!)])],
				sizes: [0.85, 0.15],
			};
			await show(w, things, tree, "g-0000000000000002", undefined);
			// The row leaving just over the least free space: the narrow group's band has room for its two tabs at most.
			await setTitlebarArea(w.page.browser, await areaLeaving(w, LEAST_FREE + 20));
			assertUp(await drawn(w), "before");
			const { browser } = w.page;
			await browser.evaluate(`(() => {
				window.titleRowPlaces = [];
				new MutationObserver((records) => {
					for (const record of records) window.titleRowPlaces.push(record.target.getAttribute("data-title-row"));
				}).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-title-row"] });
			})()`);
			for (const thing of things.slice(2)) {
				// Its card, once the transcript drew it (a press by the script: the card may lie out of the transcript's view).
				await browser.wait(`document.querySelector("[data-thing-open='${thing}']") !== null`);
				await browser.evaluate(`document.querySelector("[data-thing-open='${thing}']").click()`);
				await browser.wait(`document.querySelector("[data-pane-tab='${thingPane(thing)}']") !== null`);
				await browser.evaluate(PAINTED);
			}
			assert.equal(
				await browser.evaluate(
					`document.querySelectorAll("[data-pane-group='g-0000000000000002'] [data-pane-tab]").length`,
				),
				7,
				"every tab in the narrow group",
			);
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-pane-group='g-0000000000000002'] [data-cut]") !== null`,
				),
				true,
				"its tabs cut, scrolling",
			);
			assertUp(await drawn(w), "after");
			assert.deepEqual(
				[...new Set(await browser.evaluate<(string | null)[]>("window.titleRowPlaces"))].filter((p) => p !== "up"),
				[],
				"never down",
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
