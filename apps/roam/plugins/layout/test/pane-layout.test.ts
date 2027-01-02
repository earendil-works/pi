// The pane layout in a browser (`pane-layout.tsx`, `pane-splits.tsx`, `tab-bar.tsx`, `pane-chips.tsx`), nested: the
// test app's tabs host (`test/plugins/test-app/`) shows a tab whose view is itself a layout of two panes. A tab dragged
// to a group's edge splits that group, in its own layout only; a group of one pane shows its one tab, which drags it
// and takes a tab dropped on its band; a tab dragged out over the outer layout changes neither; a drag from outside a
// layout is taken where the host accepts outside drops; an overflowing tab bar's ⋯ menu lists every tab and
// shows one picked, the pick one push in its click; a plugin's band (`PaneTabBar` replaced) drags its tabs as the
// built-in's do. The band: only the band of the group holding the focused pane reads
// its tab in use at full strength (and frames it), and a press on the tab in use of another group focuses
// it (a push), a press in its body too, in place (a replace, or back to the entry below where that one shows it; one in
// the focused pane's moves nothing). A drag changes the arrangement only: dragging the focused tab or another one to a
// group's edge adds no history entry and keeps the focus (the address). A bar reads each pane a bounded number of
// times, however many tabs it has. Its form is the viewport's: only ever chips on a phone and splits on a desktop, from
// the first render (every form recorded), following the viewport across 48rem; a pane's body is the
// query container of the view in it (a view's `@container` rule follows its pane, in both forms). A tab's icon, its
// close menu and a middle press, and the band's ⋯ closing through the host: `pane-layout.component.test.tsx`
// (ERNDL-1768). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// The pane commands' keys: behind `mod+;` an arrow focuses the pane beside, the DOM's focus following; Select all
// (`mod+a`) selects the focused pane's region alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type Source,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import {
	at,
	attributeValues,
	type HistoryMove,
	historyMoves,
	recordAttribute,
	recordHistory,
} from "../../../test/page-tools.ts";
import { paging, type Tree } from "../../../test/test-app-page.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The storage name of `person`'s grid `key` (`<slot>:<part>`, the test app's page slot and part; the base's naming). */
function gridRecord(person: PersonId, key: string): string {
	return `pi.page-slot:${person}:${key}`;
}
/** A page as Anna, present in an app workspace A with two children C and D, the tabs host open on A with C's tab. */
async function nested(
	fn: (
		page: OpenedPage,
		made: { readonly pi: WorkspaceId; readonly A: WorkspaceId; readonly D: WorkspaceId },
	) => Promise<void>,
	plugins: readonly string[] = [],
) {
	const page = await openPage(
		{
			plugins: ["test/plugins/test-app", "test/plugins/test-frame", ...plugins],
			leaveOut: ["chrome"],
			as: { kind: "person", person: ids.person("anna"), name: "Anna" },
			viewport: DESKTOP,
		},
		context,
	);
	try {
		const made = await page.server.host.root(async (ctx) => {
			const store = await thingsStore(page.server.host, ctx);
			const pi = store.pi;
			const make = (kind: string, parent: WorkspaceId, name: string) =>
				store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, ctx);
			const A = await make("roam-test-app.app", pi, "App");
			const C = await make("roam-test-app.child", A, "C");
			const D = await make("roam-test-app.child", A, "D");
			await store.setRole(
				{ workspace: A, party: { kind: "person", person: ids.person("anna") }, role: "editor", source: BY, by: BY },
				ctx,
			);
			return { pi, A, C, D };
		}, context);
		await recordHistory(page);
		await page.open(`/w/${made.pi}/${made.A}/-/${made.C}~roam-test-app.items?view=roam-test-app.tabs`);
		await page.browser.wait(`document.querySelector("[data-items] [data-pane-tab='p2']") !== null`);
		await fn(page, made);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

/** How many groups the inner layout and the outer one have. */
async function groups(page: OpenedPage): Promise<readonly number[]> {
	return page.browser.evaluate(
		`[document.querySelectorAll("[data-items] [data-pane-group]").length, document.querySelectorAll("[data-tabs] > [data-pane-layout] [data-pane-group]").length - document.querySelectorAll("[data-items] [data-pane-group]").length]`,
	);
}

describe("nested pane layouts", { skip: BROWSER_SKIP }, () => {
	it("split a group by a tab dragged to its edge, in the tab's own layout only", async () => {
		await nested(async (page) => {
			const body = await page.browser.box("[data-items] [data-pane-body]");
			await page.browser.drag(
				"[data-items] [data-pane-tab='p2'] [role='tab']",
				body.x + body.width - 4,
				body.y + body.height / 2,
			);
			await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-group]").length === 2`);
			assert.deepEqual(await groups(page), [2, 1]);
		});
	});

	it("split a group by a tab of a plugin's band dragged to its edge, and join a tab dropped on that band", async () => {
		await nested(
			async (page) => {
				const body = await page.browser.box("[data-items] [data-pane-body]");
				await page.browser.drag(
					"[data-items] [data-pane-tab='p2']",
					body.x + body.width - 4,
					body.y + body.height / 2,
				);
				await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-group]").length === 2`);
				const band = await page.browser.box("[data-items] [data-test-my-band]:has([data-pane-tab='p1'])");
				await page.browser.drag(
					"[data-items] [data-pane-tab='p2']",
					band.x + band.width - 8,
					band.y + band.height / 2,
				);
				await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-group]").length === 1`);
				assert.equal(
					await page.browser.evaluate(
						`document.querySelectorAll("[data-items] [data-test-my-band] [data-pane-tab]").length`,
					),
					2,
					"two tabs in the plugin's one band",
				);
			},
			["test/plugins/layout-band-replaced"],
		);
	});

	it("give a group of one pane its one tab: it drags the pane, a tab dropped on its band joins the group", async () => {
		await nested(async (page) => {
			const body = await page.browser.box("[data-items] [data-pane-body]");
			await page.browser.drag(
				"[data-items] [data-pane-tab='p2'] [role='tab']",
				body.x + body.width - 4,
				body.y + body.height / 2,
			);
			await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-solo]").length === 2`);
			assert.equal(
				await page.browser.evaluate(`document.querySelectorAll("[data-items] [role='tab']").length`),
				2,
				"one tab in each group of one pane",
			);
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector("[data-items] [data-pane-solo='p2'] [data-pane-tab='p2']")?.textContent`,
				),
				"p2",
				"its title",
			);
			const bar = await page.browser.box("[data-items] [data-pane-solo='p1']");
			await page.browser.drag(
				"[data-items] [data-pane-solo='p2'] [data-pane-tab='p2'] [role='tab']",
				bar.x + bar.width - 8,
				bar.y + bar.height / 2,
			);
			await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-group]").length === 1`);
			assert.equal(
				await page.browser.evaluate(`document.querySelectorAll("[data-items] [role='tab']").length`),
				2,
				"two tabs in one group",
			);
		});
	});

	it("drop nothing of an inner layout onto the outer one", async () => {
		await nested(async (page) => {
			const bar = await page.browser.box("[data-tabs] > [data-pane-layout] [data-pane-tabs]");
			await page.browser.drag(
				"[data-items] [data-pane-tab='p1'] [role='tab']",
				bar.x + bar.width - 8,
				bar.y + bar.height / 2,
			);
			assert.deepEqual(await groups(page), [1, 1]);
		});
	});

	it("take a drag from outside where the host accepts it", async () => {
		await nested(async (page, { pi, A, D }) => {
			await page.browser.type("[data-tab-target]", D);
			const body = await page.browser.box("[data-tabs] > [data-pane-layout] [data-pane-body]");
			await page.browser.drag("[data-drag-source]", body.x + body.width / 2, body.y + body.height / 2);
			await page.browser.wait(`location.pathname === ${JSON.stringify(`/w/${pi}/${A}/-/${D}~roam-test-app.items`)}`);
		});
	});

	it("lists every tab in strip order under ⋯ and reveals a pick outside the visible area", async () => {
		await nested(async (page, { pi, A }) => {
			// A tab per target (they show "Not available": none of them exists).
			const keys = Array.from({ length: 12 }, (_, i) => `missing-workspace-${i}~roam-test-app.wide`);
			for (const key of keys) {
				await page.browser.evaluate(`document.querySelector("[data-tab-target]").value = ""`);
				await page.browser.type("[data-tab-target]", key);
				await page.browser.click("[data-tab-open]");
				await page.browser.wait(`location.pathname === ${JSON.stringify(`/w/${pi}/${A}/-/${key}`)}`);
			}
			await page.browser.click("[data-tabs] > [data-pane-layout] [data-pane-group-menu]");
			await page.browser.wait(`document.querySelector("[data-pane-pick]") !== null`);
			assert.deepEqual(
				await page.browser.evaluate(
					`[...document.querySelectorAll("[data-pane-pick]")].map(el => el.dataset.panePick)`,
				),
				await page.browser.evaluate(
					`[...document.querySelector("[data-tabs] [data-pane-tabs]").querySelectorAll("[data-pane-tab]")].map(el => el.dataset.paneTab)`,
				),
			);
			const hidden = await page.browser.evaluate<string>(
				`(() => {
					const list = document.querySelector("[data-tabs] [role=tablist]");
					const box = list.parentElement.getBoundingClientRect();
					return [...list.querySelectorAll("[data-pane-tab]:not([data-active])")].find(tab => {
						const rect = tab.getBoundingClientRect();
						return rect.left >= box.right || rect.right <= box.left;
					}).dataset.paneTab;
				})()`,
			);
			const before = (await historyMoves(page)).length;
			await page.browser.click(`[data-pane-pick="${hidden}"]`);
			await page.browser.wait(
				`location.pathname === ${JSON.stringify(`/w/${pi}/${A}/-/${hidden}~roam-test-app.wide`)}`,
			);
			await page.browser.wait(`(() => {
				const tab = document.querySelector('[data-pane-tab="${hidden}"][data-active]');
				if (!tab) return false;
				const box = tab.closest("[role=tablist]").parentElement.getBoundingClientRect();
				const rect = tab.getBoundingClientRect();
				return rect.left >= box.left - 1 && rect.right <= box.right + 1;
			})()`);
			assert.deepEqual((await historyMoves(page)).slice(before), ["pushState"]);
		});
	});
});

/** Splits the inner layout: p2 dragged to its group's right edge, a group of its own. */
async function splitOff(page: OpenedPage): Promise<void> {
	const body = await page.browser.box("[data-items] [data-pane-body]");
	await page.browser.drag(
		"[data-items] [data-pane-tab='p2'] [role='tab']",
		body.x + body.width - 4,
		body.y + body.height / 2,
	);
	await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-group]").length === 2`);
}

describe("a group's band", { skip: BROWSER_SKIP }, () => {
	it("reads the tab in use at full strength only in the group holding the focus, and a press on another group's focuses it", async () => {
		await nested(async (page) => {
			await splitOff(page);
			await page.browser.click("[data-items] [data-pane-tab='p2'] [role='tab']");
			await page.browser.wait(`document.querySelector("[data-items]").dataset.focused === "p2"`);
			// Focus changes at once, the colour of the two active tabs over a transition.
			await page.browser.wait(
				`[...document.querySelectorAll("[data-items] [data-pane-tab][data-active]")].every((tab) => tab.getAnimations().length === 0)`,
			);
			const look = `["p1", "p2"].map((pane) => { const tab = document.querySelector("[data-items] [data-pane-tab='" + pane + "']"); return [tab.closest("[data-pane-tabs]").hasAttribute("data-focused"), getComputedStyle(tab).color, getComputedStyle(tab.closest("[data-pane-group]")).boxShadow]; })`;
			const [p1, p2] = await page.browser.evaluate<readonly (readonly [boolean, string, string])[]>(look);
			assert.equal(p1![0], false, "p1's band: not the focus's");
			assert.equal(p2![0], true, "p2's band: the focus's");
			assert.notEqual(p1![1], p2![1], "the tab in use reads otherwise in the group without the focus");
			assert.deepEqual([p1![2], p2![2]], ["none", "none"], "no group is framed or marked");
			// WebKit at fractional zoom can report one extra pixel of scroll width for a tab that fits exactly.
			const mask = await page.browser.evaluate(`(() => {
				const scroller = document.querySelector("[data-items] [data-pane-solo='p1'] [role=tablist]").parentElement;
				Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: scroller.clientWidth + 1 });
				scroller.dispatchEvent(new Event("scroll"));
				delete scroller.scrollWidth;
				return getComputedStyle(scroller).maskImage;
			})()`);
			assert.equal(mask, "none", "the unfocused pane's only tab keeps its end divider");
			await page.browser.click("[data-items] [data-pane-tab='p1'] [role='tab']");
			await page.browser.wait(`document.querySelector("[data-items]").dataset.focused === "p1"`);
		});
	});

	it("focuses a pane by a press in its body in place, by its tab as a step; a press in the focused one moves nothing", async () => {
		await nested(async (page) => {
			await splitOff(page);
			const focused = (pane: string) =>
				page.browser.wait(`document.querySelector("[data-items]").dataset.focused === "${pane}"`);
			let seen = (await historyMoves(page)).length;
			const moved = async (calls: readonly HistoryMove[], flow: string) => {
				const moves = await historyMoves(page);
				assert.deepEqual(moves.slice(seen), calls, flow);
				seen = moves.length;
			};
			await page.browser.click("[data-items] [data-pane-body][data-pane='p2']");
			await focused("p2");
			await moved(["replaceState"], "a press in another pane's body: in place");
			await page.browser.click("[data-items] [data-pane-body][data-pane='p2']");
			await moved([], "a press in the focused pane: no move");
			await page.browser.click("[data-items] [data-pane-tab='p1'] [role='tab']");
			await focused("p1");
			await moved(["pushState"], "a press on another pane's tab: one step, its band's press no focus of its own");
			// In place, onto the entry below, which shows p2 already: the history owner goes back to it.
			await page.browser.click("[data-items] [data-pane-body][data-pane='p2']");
			await focused("p2");
			await moved(["replaceState", "traverseTo"], "a press onto the entry below's address");
		});
	});
});

/** Presses `key` (its DevTools description) with `modifiers` (Alt 1, Ctrl 2, Meta 4, Shift 8). */
async function press(
	page: OpenedPage,
	key: { readonly key: string; readonly code: string; readonly keyCode: number },
	modifiers = 0,
): Promise<void> {
	const event = { key: key.key, code: key.code, windowsVirtualKeyCode: key.keyCode, modifiers };
	await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
	await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}

/** `mod` as the page reads it: Meta on a Mac (where headless Chromium may say it runs), Ctrl elsewhere. */
async function modOf(page: OpenedPage): Promise<number> {
	return (await page.browser.evaluate<boolean>("/Mac|iPhone|iPad/.test(navigator.platform)")) ? 4 : 2;
}

const SEMICOLON = { key: ";", code: "Semicolon", keyCode: 186 };
const RIGHT = { key: "ArrowRight", code: "ArrowRight", keyCode: 39 };
const KEY_A = { key: "a", code: "KeyA", keyCode: 65 };

describe("the pane commands' keys", { skip: BROWSER_SKIP }, () => {
	it("focus the pane to the right behind mod+;, and Select all takes the focused pane's region alone", async () => {
		await nested(async (page) => {
			await splitOff(page);
			const mod = await modOf(page);
			// A press on p1's text focuses its body: the keys act on that pane.
			await page.browser.click("[data-items] [data-item='p1']");
			await page.browser.wait(`document.querySelector("[data-items]").dataset.focused === "p1"`);
			await page.browser.wait(`document.activeElement?.closest("[data-pane-body]")?.dataset.pane === "p1"`);
			await press(page, SEMICOLON, mod);
			await press(page, RIGHT);
			await page.browser.wait(`document.querySelector("[data-items]").dataset.focused === "p2"`);
			await page.browser.wait(`document.activeElement?.closest("[data-pane-body]")?.dataset.pane === "p2"`);
			await press(page, KEY_A, mod);
			await page.browser.wait(`getSelection().toString().trim() === "text of p2"`);
			assert.deepEqual(page.browser.errors, []);
		});
	});
});

describe("a drag and the history", { skip: BROWSER_SKIP }, () => {
	// Astra's round-1 probe.
	it("dragging the focused tab or another one to a group's edge adds no entry and keeps the focus", async () => {
		await paging("anna", async (page, { pi, A, C, person }) => {
			for (const pane of ["p1", "p2"]) {
				const path = `/w/${pi}/${A}/${C}/-/p1?view=roam-test-app.items`;
				// Each case from the one group the view starts with: the grid the last one stored goes.
				await page.browser.evaluate(
					`Object.keys(localStorage).filter((key) => key.startsWith(${JSON.stringify(gridRecord(person.anna, ""))})).forEach((key) => localStorage.removeItem(key))`,
				);
				await page.open(path);
				await page.browser.wait(`document.querySelector("[data-items] [data-pane-tab='${pane}']") !== null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelectorAll("[data-items] [data-pane-group]").length`),
					1,
				);
				const before = await page.browser.history();
				const body = await page.browser.box("[data-items] [data-pane-body]");
				await page.browser.drag(
					`[data-items] [data-pane-tab='${pane}'] [role='tab']`,
					body.x + body.width - 4,
					body.y + body.height / 2,
				);
				await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-group]").length === 2`);
				await at(page, path);
				assert.deepEqual(await page.browser.history(), before, pane);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-items]").dataset.focused`), "p1");
			}
		});
	});
});

describe("the layout's form by the viewport", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		const form = viewport.phone ? "chips" : "split";
		it(`is only ever ${form} on a ${viewport.phone ? "phone" : "desktop"}, from its first render`, async () => {
			await paging(
				"anna",
				async (page, { pi, A, C }) => {
					await recordAttribute(page, "data-form");
					await page.open(`/w/${pi}/${A}/${C}/-/p1?view=roam-test-app.items`);
					const shown = viewport.phone ? `[data-pane-chip="p1"]` : `[data-pane-tab="p1"]`;
					await page.browser.wait(`document.querySelector('[data-items] ${shown}') !== null`);
					assert.deepEqual(await attributeValues(page, "data-form"), [form], "every form the layout took");
				},
				{ viewport },
			);
		});
	}

	it("follows the viewport across 48rem: a desktop's splits turn to chips on a phone's width, and back", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(`/w/${pi}/${A}/${C}/-/p1?view=roam-test-app.items`);
			await page.browser.wait(`document.querySelector('[data-items] [data-form="split"]') !== null`);
			await page.browser.size(PHONE);
			await page.browser.wait(
				`document.querySelector('[data-items] [data-form="chips"] [data-pane-chip="p1"]') !== null`,
			);
			await page.browser.size(DESKTOP);
			await page.browser.wait(
				`document.querySelector('[data-items] [data-form="split"] [data-pane-tab="p1"]') !== null`,
			);
		});
	});
});

describe("a pane as the query container of its view", { skip: BROWSER_SKIP }, () => {
	// Opus, rw-1311v round 1: a view's `@container` rule resolved against the whole grid, not its pane.
	for (const viewport of [DESKTOP, PHONE])
		it(`a view's container query follows its pane's width, not the grid's (${viewport.phone ? "chips" : "splits"})`, async () => {
			await paging(
				"anna",
				async (page, { pi, A, C }) => {
					await page.open(`/w/${pi}/${A}/${C}/-/p1?view=roam-test-app.items`);
					await page.browser.wait(`document.querySelector("[data-items] [data-pane-body] [data-item]") !== null`);
					const seen = await page.browser.evaluate(`(() => {
						const sheet = new CSSStyleSheet();
						sheet.replaceSync("[data-items] [data-pane-body] { width: 200px; flex: none; }"
							+ " @container (width > 600px) { [data-items] [data-item] { --seen: wide; } }"
							+ " @container (width < 300px) { [data-items] [data-item] { --seen: pane; } }");
						document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
						return getComputedStyle(document.querySelector("[data-items] [data-item]")).getPropertyValue("--seen");
					})()`);
					assert.equal(seen, "pane", "the query follows the pane");
				},
				{ viewport },
			);
		});
});

/** What the page runs before its own scripts: every keyed read of a pane `cost-<i>` counted (`paneReads`). */
const COUNT_READS = `window.paneReads = 0; {
	const get = Map.prototype.get;
	Map.prototype.get = function (key) {
		const found = get.call(this, key);
		if (typeof key === "string" && key.startsWith("cost-") && found?.closable === true) window.paneReads += 1;
		return found;
	};
}`;

describe("a tab bar's cost", { skip: BROWSER_SKIP }, () => {
	// Astra, ERNDL-1271 polish round 1: each tab's close lists were built for every tab at every render (n² reads).
	it("reads each pane a bounded number of times, not once per other tab: its close lists are made at the click", async () => {
		await paging("anna", async (page, { pi, A, person }) => {
			await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: COUNT_READS });
			const reads = async (n: number): Promise<number> => {
				const keys = Array.from({ length: n }, (_, i) => `cost-${i}`);
				const grid = {
					tree: { kind: "group", paneGroup: "g1", tabs: keys, active: keys[0] },
					tabs: Object.fromEntries(keys.map((key) => [key, { piece: [], view: "roam-test-app.wide" }])),
				};
				// Stored before anything on the page reads it, then read by a new document (counted from its start).
				await page.open("/");
				await page.browser.evaluate(
					`localStorage.setItem(${JSON.stringify(gridRecord(person.anna, `roam-test-app.tabs:${A}`))}, ${JSON.stringify(JSON.stringify({ version: 1, lastUse: Date.now(), value: grid }))})`,
				);
				// No tab focused by the address: the host writes nothing before it read the stored grid.
				await page.open(`/w/${pi}/${A}?view=roam-test-app.tabs`);
				await page.browser.reload();
				await page.browser.wait(`document.querySelectorAll("[data-pane-tabs] [data-pane-tab]").length === ${n}`);
				return page.browser.evaluate<number>("window.paneReads");
			};
			const counted = await reads(64);
			// A few reads a tab for each of the bar's renders (142 here; a read per pair of tabs made 10,209):
			// bounded by a read a tab for each of up to 16 renders, which a load may add.
			assert.ok(counted > 0 && counted <= 16 * 64, `64 tabs: ${counted} reads`);
		});
	});
});

describe("a divider's drag and the stored grid", { skip: BROWSER_SKIP }, () => {
	it("keeps a resize following the pointer over a frame in a pane: the frame takes none of its moves", async () => {
		await paging("anna", async (page, { pi, A, person }) => {
			const grid = {
				kind: "split",
				direction: "row",
				sizes: [0.5, 0.5],
				children: [
					{ kind: "group", paneGroup: "g1", tabs: ["p1"], active: "p1" },
					{ kind: "group", paneGroup: "g2", tabs: ["p2"], active: "p2" },
				],
			};
			const record = gridRecord(person.anna, `roam-test-app.items:${A}`);
			await page.open("/");
			await page.browser.evaluate(
				`localStorage.setItem(${JSON.stringify(record)}, ${JSON.stringify(JSON.stringify({ version: 1, lastUse: Date.now(), value: grid }))})`,
			);
			await page.open(`/w/${pi}/${A}?view=roam-test-app.items`);
			const divider = "[data-items] [data-pane-divider='0']";
			await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-body]").length === 2`);
			// A frame filling the second pane, as a page's or a file's view draws one.
			await page.browser.evaluate(`void (() => {
				const frame = document.createElement("iframe");
				frame.srcdoc = "<body style='margin:0;background:#eee'></body>";
				frame.style.cssText = "display:block;width:100%;height:100%;border:0";
				document.querySelectorAll("[data-items] [data-pane-body]")[1].replaceChildren(frame);
			})()`);
			const share = `Number(document.querySelector("[data-items] [data-share]").dataset.share)`;
			const box = await page.browser.box(divider);
			// Far into the second pane: the pointer runs ahead of the divider, over the frame.
			await page.browser.drag(divider, box.x + box.width / 2 + 300, box.y + box.height / 2);
			const reached = await page.browser.evaluate<number>(share);
			assert.ok(reached > 0.6, `the divider followed the pointer over the frame (share ${reached})`);
		});
	});

	it("shows the sizes live and writes the host's stored grid once, as the drag ends (desktop)", async () => {
		await paging("anna", async (page, { pi, A, person }) => {
			const grid = {
				kind: "split",
				direction: "row",
				sizes: [0.5, 0.5],
				children: [
					{ kind: "group", paneGroup: "g1", tabs: ["p1"], active: "p1" },
					{ kind: "group", paneGroup: "g2", tabs: ["p2"], active: "p2" },
				],
			};
			const record = gridRecord(person.anna, `roam-test-app.items:${A}`);
			await page.open("/");
			await page.browser.evaluate(
				`localStorage.setItem(${JSON.stringify(record)}, ${JSON.stringify(JSON.stringify({ version: 1, lastUse: Date.now(), value: grid }))})`,
			);
			await page.open(`/w/${pi}/${A}?view=roam-test-app.items`);
			const divider = "[data-items] [data-pane-divider='0']";
			await page.browser.wait(`document.querySelector(${JSON.stringify(divider)}) !== null`);
			await page.browser.evaluate(`void (() => {
				window.gridWrites = 0;
				const set = Storage.prototype.setItem;
				Storage.prototype.setItem = function (name, value) {
					if (name === ${JSON.stringify(record)}) window.gridWrites++;
					return set.call(this, name, value);
				};
			})()`);
			const share = `document.querySelector("[data-items] [data-share]").dataset.share`;
			const box = await page.browser.box(divider);
			await page.browser.drag(divider, box.x + box.width / 2 + 150, box.y + box.height / 2, async () => {
				// Mid-drag: the sizes follow the pointer, nothing written yet.
				await page.browser.wait(`${share} !== "0.500"`);
				assert.equal(await page.browser.evaluate("window.gridWrites"), 0, "no write while it moves");
			});
			await page.browser.wait("window.gridWrites === 1");
			const stored = await page.browser.evaluate<{ value: { sizes: number[] } }>(
				`JSON.parse(localStorage.getItem(${JSON.stringify(record)}))`,
			);
			assert.notEqual(stored.value.sizes[0], 0.5, "the drag's sizes stored");
			assert.equal(await page.browser.evaluate("window.gridWrites"), 1, "one write for the drag");
		});
	});
});

/** A grid of two groups side by side, each with one of `tabs`. */
function sideBySide(tabs: readonly string[]) {
	return {
		kind: "split",
		direction: "row",
		sizes: [0.5, 0.5],
		children: tabs.map((tab, index) => ({ kind: "group", paneGroup: `g${index + 1}`, tabs: [tab], active: tab })),
	};
}

/**
 * The tabs host on A with C's and O's items side by side (each at p1, C's items split in p1 and p2), O focused by its
 * tab (with `throughC`, C's tab first, so the entry below O's shows C at p1); answers the address of a tab at a piece.
 */
async function besideO(
	page: OpenedPage,
	{ pi, A, C, O, person }: { pi: WorkspaceId; A: WorkspaceId; C: WorkspaceId; O: WorkspaceId; person: Tree["person"] },
	throughC = false,
): Promise<(tab: WorkspaceId, pane: string) => string> {
	const path = (tab: WorkspaceId, pane: string) =>
		`/w/${pi}/${A}/-/${tab}~roam-test-app.items/${pane}?view=roam-test-app.tabs`;
	await recordHistory(page);
	await page.open("/");
	const seed = (key: string, value: unknown) =>
		page.browser.evaluate(
			`localStorage.setItem(${JSON.stringify(gridRecord(person.anna, `roam-test-app.${key}`))}, ${JSON.stringify(JSON.stringify({ version: 1, lastUse: Date.now(), value }))})`,
		);
	await seed(`tabs:${A}`, {
		tree: sideBySide([C, O]),
		tabs: Object.fromEntries([C, O].map((tab) => [tab, { piece: ["p1"], view: "roam-test-app.items" }])),
	});
	await seed(`items:${C}`, sideBySide(["p1", "p2"]));
	await page.open(`/w/${pi}/${A}?view=roam-test-app.tabs`);
	await page.browser.settled(`[data-items="${O}"] [data-pane-body]`);
	if (throughC) {
		await page.browser.click(`[data-pane-tab="${C}"] [role='tab']`);
		await at(page, path(C, "p1"));
	}
	await page.browser.click(`[data-pane-tab="${O}"] [role='tab']`);
	await at(page, path(O, "p1"));
	await page.browser.settled(`[data-items="${C}"] [data-pane-body][data-pane="p2"]`);
	await page.browser.evaluate(TRACK_TRAVERSALS);
	return path;
}

describe("a layout nested in a pane not focused", { skip: BROWSER_SKIP }, () => {
	// Astra, ERNDL-1734 round 1: the outer pane took a nested drag's or resize's press as its own, a replace.
	it("takes a resize or a tab drag in the nested layout as that layout's: no focus, no history move", async () => {
		for (const gesture of ["resize", "tab drag"]) {
			await paging("anna", async (page, tree) => {
				const { C } = tree;
				await besideO(page, tree);
				const before = (await historyMoves(page)).length;
				if (gesture === "resize") {
					const divider = `[data-items="${C}"] [data-pane-divider]`;
					const box = await page.browser.box(divider);
					await page.browser.drag(divider, box.x + 75, box.y + box.height / 2);
					await page.browser.evaluate(TRAVERSALS_SETTLED);
					assert.ok((await page.browser.box(divider)).x > box.x, "resized");
				} else {
					const into = await page.browser.box(`[data-items="${C}"] [data-pane-body][data-pane="p1"]`);
					await page.browser.drag(
						`[data-items="${C}"] [data-pane-tab="p2"] [role='tab']`,
						into.x + into.width / 2,
						into.y + into.height / 2,
					);
					await page.browser.wait(
						`document.querySelectorAll('[data-items="${C}"] [data-pane-group]').length === 1`,
					);
					await page.browser.evaluate(TRAVERSALS_SETTLED);
				}
				assert.deepEqual((await historyMoves(page)).slice(before), [], `a ${gesture} moves no history`);
			});
		}
	});

	// Astra, ERNDL-1734 round 1: the outer host replaced to C's old piece first, folding onto the entry below, so the
	// entry before went Forward.
	it("focuses the outer pane once, from the inside out, at the inner pane pressed: the entry below stays", async () => {
		for (const throughC of [false, true]) {
			await paging("anna", async (page, tree) => {
				const { C } = tree;
				const path = await besideO(page, tree, throughC);
				const before = (await historyMoves(page)).length;
				const { index } = await page.browser.history();
				await page.browser.click(`[data-items="${C}"] [data-pane-body][data-pane="p2"]`);
				await page.browser.evaluate(TRAVERSALS_SETTLED);
				assert.deepEqual(
					[
						await page.browser.evaluate("location.pathname + location.search"),
						(await historyMoves(page)).slice(before),
					],
					[path(C, "p2"), ["replaceState"]],
					"one replace",
				);
				const history = await page.browser.history();
				assert.equal(history.index, index, "in place");
				if (throughC) {
					const below = new URL(history.urls[index - 1]!);
					assert.equal(below.pathname + below.search, path(C, "p1"), "C at p1 stays below, for Back");
				}
			});
		}
	});

	it("focuses the outer pane by a nested tab's press with the nested host's one step", async () => {
		await paging("anna", async (page, tree) => {
			const { C } = tree;
			const path = await besideO(page, tree);
			const before = (await historyMoves(page)).length;
			await page.browser.click(`[data-items="${C}"] [data-pane-tab="p2"] [role='tab']`);
			await at(page, path(C, "p2"));
			await page.browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual((await historyMoves(page)).slice(before), ["pushState"], "one push");
		});
	});
});

describe("a nested layout on a phone", { skip: BROWSER_SKIP }, () => {
	// Astra, ERNDL-1734 round 1 (it held): a swipe and a chip are tab focuses, a press on the pane shown none.
	it("steps for a swipe and a chip, each one push that Back undoes; a press in the pane shown moves nothing", async () => {
		await paging(
			"anna",
			async (page, { pi, A, C }) => {
				const path = (pane: string) => `/w/${pi}/${A}/-/${C}~roam-test-app.items/${pane}?view=roam-test-app.tabs`;
				await recordHistory(page);
				await page.open(path("p1"));
				const body = "[data-items] [data-pane-body]";
				await page.browser.settled(body);
				const before = (await historyMoves(page)).length;
				const { x, y, width, height } = await page.browser.box(body);
				await page.browser.click(body);
				await page.browser.swipe(x + width * 0.8, y + height / 2, x + width * 0.2, y + height / 2);
				await at(page, path("p2"));
				await page.browser.click('[data-items] [data-pane-chip="p1"] [role="tab"]');
				await at(page, path("p1"));
				assert.deepEqual((await historyMoves(page)).slice(before), ["pushState", "pushState"]);
				await page.browser.back();
				await at(page, path("p2"));
				await page.browser.back();
				await at(page, path("p1"));
			},
			{ viewport: PHONE },
		);
	});
});
