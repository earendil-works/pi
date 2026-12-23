// The session grid shares the title row only if each top group has a continuous free span wide enough for
// its controls and the row fits the scaled tab height. All bands move together. Adding tabs never moves them.
// Skipped without PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Me, type ThingId } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { address, areaWorld, makeDocument, noErrors, thingPane, writeCall } from "../../../test/coding-area.ts";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { PAINTED } from "../../../test/page-tools.ts";
import { type Area, setTitlebarArea } from "../../../test/titlebar-area.ts";

/** A window as wide as a laptop's, the rail expanded beside the session. */
const VIEWPORT = { ...DESKTOP, width: 1440 } as const;

/** Minimum continuous span per top group at the default text size (`.bandMinimum`). */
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
	try {
		const things: ThingId[] = [];
		for (let n = 0; n < count; n += 1) things.push(await makeDocument(w, `Notes ${n + 1}`));
		for (const thing of things) await writeCall(w, "thing_open", thing);
		await w.page.browser.wait(`document.querySelectorAll("[data-thing-open]").length === ${count}`);
		return { w, things };
	} catch (error) {
		await w.close();
		throw error;
	}
}

/**
 * Stores Deploy fix's area as `tree` (holding views of `things`), the group `last` taking the next view opened.
 * The area's record exists once a view was opened: its first thing's, by its card.
 */
async function store(w: CodingWorld, things: readonly ThingId[], tree: Node, last: string): Promise<string> {
	const { browser } = w.page;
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
	return key;
}

/** Opens the page anew with the stored tree, in the titlebar area `area` (`undefined`: a browser's). */
async function show(
	w: CodingWorld,
	things: readonly ThingId[],
	tree: Node,
	last: string,
	area: Area | undefined,
): Promise<void> {
	const { browser } = w.page;
	await store(w, things, tree, last);
	await w.page.open(address([w.pi, w.p3, w.deployFix]));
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
		/** The controls' actual right edge, without clamping it to the band's bounds. */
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
			const controls = [...band.querySelectorAll("[data-coding-add], [data-pane-group-menu]")];
			const controlsRight = Math.max(...controls.map(child => child.getBoundingClientRect().right));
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

/** Width left above the last top group after the shell's reservation, chrome's slots and their gap. */
function freeOverLastGroup(w: CodingWorld): Promise<number> {
	return w.page.browser.evaluate<number>(`(() => {
		const bar = document.querySelector("[data-title-bar]");
		const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
		const lefts = [...bar.querySelectorAll("[data-title-bar-slot]")]
			.filter(slot => slot.getBoundingClientRect().width > 0)
			.map(slot => slot.getBoundingClientRect().left);
		const bands = document.querySelectorAll("[data-coding-area] [data-pane-tabs][data-top-band]");
		const group = bands[bands.length - 1].parentElement.getBoundingClientRect();
		return Math.min(group.right, Math.min(...lefts) - gap) - group.left;
	})()`);
}

/** Leave `free` px above the last group by reserving the row's right end, as the Radius shell does. */
async function areaLeaving(w: CodingWorld, free: number): Promise<Area> {
	// Measured with the area's end far from the window's: the bar keeps no padding there, as with every area below.
	const probe: Area = { x: 0, y: 0, width: VIEWPORT.width - 200, height: 52 };
	await setTitlebarArea(w.page.browser, probe);
	const now = await freeOverLastGroup(w);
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

/** All top bands start in their groups, below the reserved row, without any left-over clearance. */
function assertDown(seen: Drawn, what: string): void {
	assert.equal(seen.place, "down", what);
	assert.ok(seen.bands.length > 0, `${what}: top bands`);
	for (const band of seen.bands) {
		assert.equal(band.top, band.groupTop, `${what}: a band in its group`);
		assert.equal(band.groupTop, seen.row.bottom, `${what}: below the row`);
		assert.ok(band.controlsRight <= band.groupRight + 0.5, `${what}: controls inside the group`);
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

	it("shows and keeps the stored tabs and split when Me answers after the frame mounts", async () => {
		const { w, things } = await world(2);
		try {
			const { browser } = w.page;
			const tabs = things.map(thingPane);
			const tree: Node = {
				kind: "split",
				direction: "row",
				children: [group(1, tabs), group(2, [TRANSCRIPT])],
				sizes: [0.4, 0.6],
			};
			const key = await store(w, things, tree, "g-0000000000000001");
			// Only Me waits: the frame's other holds must reach the server for the session to open.
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `const send = WebSocket.prototype.send;
					WebSocket.prototype.send = function (data) {
						if (new TextDecoder().decode(data).includes(${JSON.stringify(Me.name)})) {
							window.sendMe = () => send.call(this, data);
							return;
						}
						return send.call(this, data);
					};`,
			});
			await w.page.open(address([w.pi, w.p3, w.deployFix]));
			await browser.wait(
				`window.sendMe && document.querySelector("[data-coding-frame-loading], [data-coding-area]") !== null`,
			);
			await browser.evaluate("window.sendMe()");
			const saved = `JSON.parse(localStorage.getItem(${JSON.stringify(key)})).value`;
			await browser.wait(`${saved}.recent?.[0] === "${TRANSCRIPT}"`);
			assert.deepEqual(await browser.evaluate(`${saved}.tree`), tree, "the address updated focus, not the split");
			await browser.wait(`document.querySelectorAll("[data-pane-tab]").length === 3`);
			assert.deepEqual(
				await browser.evaluate(`[...document.querySelectorAll("[data-pane-tab]")].map(tab => tab.dataset.paneTab)`),
				[...tabs, TRANSCRIPT],
			);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("keeps the bands down and the + menu reachable by scrolling a group narrower than its controls", async () => {
		const { w, things } = await world(3);
		try {
			const tree: Node = {
				kind: "split",
				direction: "row",
				children: [group(1, [thingPane(things[0]!), thingPane(things[1]!)]), group(2, [TRANSCRIPT])],
				sizes: [0.1, 0.9],
			};
			const { browser } = w.page;
			await browser.size({ ...VIEWPORT, width: 900 });
			await show(w, things.slice(0, 2), tree, "g-0000000000000001", undefined);
			const add = "[data-coding-add='g-0000000000000001']";
			await browser.wait(`document.querySelector("${add}") !== null`);
			const seen = await drawn(w);
			assert.equal(seen.place, "down");
			const band = seen.bands[0]!;
			assert.equal(band.top, seen.row.bottom);
			assert.ok(band.groupRight - band.groupLeft < 64, "the split at its narrow end");
			// A scripted click scrolls even an overflow:hidden ancestor. Use a real wheel and hit test first.
			const button = await browser.box(add);
			const x = (band.groupLeft + band.groupRight) / 2;
			const y = button.y + button.height / 2;
			await browser.call("Input.dispatchMouseEvent", {
				type: "mouseWheel",
				x,
				y,
				deltaX: button.x + button.width / 2 - x,
				deltaY: 0,
			});
			await browser.wait(`(() => {
				const button = document.querySelector("${add}");
				const box = button.getBoundingClientRect();
				return box.left >= ${band.groupLeft} && box.right <= ${band.groupRight}
					&& button.contains(document.elementFromPoint(box.left + box.width / 2, ${y}));
			})()`);
			await browser.click(add);
			const unopened = `[data-coding-add-thing='${things[2]}']`;
			await browser.settled(unopened);
			assert.equal(await browser.evaluate(`document.querySelectorAll("[data-coding-add-thing]").length`), 1);
			await browser.click(unopened);
			await browser.wait(`document.querySelector("[data-coding-area='${thingPane(things[2]!)}']") !== null`);
			assert.equal(await browser.evaluate(`document.querySelectorAll("[data-pane-tab]").length`), 4);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("requires 200 px free above each top group, even when the rest of the row is empty", async () => {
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
				[0, "down"],
				[LEAST_FREE - 1, "down"],
				[LEAST_FREE + 1, "up"],
				[LEAST_FREE - 1, "down"],
			] as const) {
				await setTitlebarArea(w.page.browser, await areaLeaving(w, free));
				const left = await freeOverLastGroup(w);
				assert.ok(Math.abs(left - free) < 1, `the row leaves ${free} px: ${left}`);
				const seen = await drawn(w);
				assert.equal(seen.bands.length, 2);
				if (place === "up") assertUp(seen, `${free} px free`);
				else assertDown(seen, `${free} px free`);
			}
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("lowers the bands when the tabs outgrow a fixed shell row and raises them again on reset", async () => {
		const { w, things } = await world(1);
		try {
			const tree = group(1, [thingPane(things[0]!), TRANSCRIPT]);
			await show(w, things, tree, "g-0000000000000001", { x: 0, y: 0, width: VIEWPORT.width - 80, height: 48 });
			const { browser } = w.page;
			await browser.click("[data-coding-rail-collapse]");
			await browser.wait('document.querySelector("[data-title-bar-title]") !== null');
			for (const size of [125, 150, 200, 100]) {
				await browser.evaluate(`void (document.documentElement.style.fontSize = "${size}%")`);
				await browser.evaluate(PAINTED);
				const seen = await drawn(w);
				assert.equal(seen.row.bottom - seen.row.top, 48, "the host row stays fixed");
				assert.ok((await freeOverLastGroup(w)) > (LEAST_FREE * size) / 100, "width alone would allow it");
				if (size <= 125) assertUp(seen, `${size}%`);
				else {
					assertDown(seen, `${size}%`);
					assert.equal(
						await browser.evaluate(`(() => {
							const title = document.querySelector("[data-title-bar-title]").getBoundingClientRect();
							const y = ${seen.row.bottom} + 1;
							for (let x = title.left; x < title.right; x++)
								if (!document.elementFromPoint(x, y)?.closest("[data-pane-tabs]")) return false;
							return true;
						})()`),
						true,
						`${size}%: presses just below the title reach the band`,
					);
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
				sizes: [0.6, 0.4],
			};
			await show(w, things, tree, "g-0000000000000002", undefined);
			// The row leaving just over the least free space: the narrow group's band has room for its two tabs at most.
			await setTitlebarArea(w.page.browser, await areaLeaving(w, LEAST_FREE + 20));
			assertUp(await drawn(w), "before");
			const { browser } = w.page;
			await browser.evaluate(`(() => {
				window.titleRowPlaces = [];
				new MutationObserver((records) => {
					for (const record of records) {
						window.titleRowPlaces.push(record.oldValue, record.target.getAttribute("data-title-row"));
					}
				}).observe(document, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: ["data-title-row"] });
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
