// The rail's data, held by the app's frame (`rail-data.tsx`): a level on the address's path opens when the path reaches
// it, then only the person's folds and expansions decide (an explicit expansion and an explicit fold survive a cold
// pick and a pick in another project); the rail stays drawn while the next address loads; the holds: a folded level
// holds no list, things off hold no things list, the tree hidden holds no level's children and no things list (the
// root's Workspace alone), an expanded level with things on holds one management listing, a session's only while it
// is expanded; opening the rail over a project of 20 sessions holds no agent thing and no transcript (no worker
// starts), and a session's report draws again only its own row's line, its level re-sorting it to the top; the phone's
// drawer reopened sends nothing and shows an expanded level at once; a report re-sorts no other expanded level, things
// shown or not; a folded level's children are no longer sent.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	ManagedThingsList,
	Plain,
	SessionWorkspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import {
	gatedFrames,
	gateFrames,
	recordFrames,
	releaseFrames,
	sentFrames,
	sentHolds,
} from "../../things/test/page-world.ts";
import { beforeLoad, frames } from "../../transcript/test/page-tools.ts";
import { Project } from "../contract.ts";
import { BY, codingWorld } from "./world.ts";

/** Whether level `id`'s fold says it is expanded. */
const expandedOf = (id: string) =>
	`document.querySelector("[data-coding-fold='${id}']")?.getAttribute("aria-expanded")`;

describe("the rail's expansion", { skip: BROWSER_SKIP }, () => {
	it("keeps an explicitly expanded project expanded through a cold pick outside it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			await browser.wait(`${expandedOf(w.p3)} === "false"`);
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await frames(browser);
			assert.equal(await browser.evaluate(expandedOf(w.p3)), "true");
		} finally {
			await w.close();
		}
	});

	it("expands a level the first time the path reaches it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi]));
			await browser.wait(`${expandedOf(w.p3)} === "false"`);
			await browser.click(`[data-coding-row='${w.p3}']`);
			await browser.wait(`document.querySelector("[data-coding-project='${w.p3}']") !== null`);
			await browser.wait(`${expandedOf(w.p3)} === "true"`);
			// The fold turns at once; the level's rows come with its children's answer, after it.
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
		} finally {
			await w.close();
		}
	});

	it("keeps the project the person was in expanded when they open a session outside it (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await frames(browser);
			assert.equal(
				await browser.evaluate(`document.querySelector("[data-coding-row='${w.deployFix}']") !== null`),
				true,
			);
		} finally {
			await w.close();
		}
	});

	it("keeps an explicit fold of the path's project through a pick in another level (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`${expandedOf(w.p3)} === "true"`);
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(`${expandedOf(w.p3)} === "false"`);
			await browser.click(`[data-coding-row='${w.loose}']`);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await frames(browser);
			assert.equal(await browser.evaluate(expandedOf(w.p3)), "false");
		} finally {
			await w.close();
		}
	});

	it("keeps the rail drawn while the next address loads (phone drawer pick)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-row='${w.loose}']") !== null`);
			// The page loads the next address's path; meanwhile the app (and its rail data) stays.
			await gateFrames(w.page, "p4.things.locate");
			await browser.click(`[data-coding-drawer] [data-coding-row='${w.loose}']`);
			await gatedFrames(w.page);
			assert.equal(await browser.evaluate(`document.querySelector("[data-coding-app]") !== null`), true);
			await releaseFrames(w.page);
			await browser.wait(`document.querySelector("[data-coding-session='${w.loose}']") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(
				`document.querySelector("[data-coding-drawer] [data-coding-row='${w.deployFix}']") !== null`,
			);
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

/**
 * Counts the renders of each rail row's line (by its row's workspace) per commit in `window.railRenders` (React's
 * DevTools hook).
 */
const COUNT_ROW_RENDERS = `(() => {
	window.railRenders = {};
	const PERFORMED = 1;
	const FUNCTIONS = new Set([0, 11, 14, 15]);
	let last = new WeakSet();
	const renderers = new Map();
	window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
		renderers, supportsFiber: true, isDisabled: false,
		inject(renderer) { const id = renderers.size + 1; renderers.set(id, renderer); return id; },
		checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
		onCommitFiberRoot(_id, root) {
			const seen = new WeakSet();
			const counted = new Set();
			const walk = (fiber) => {
				for (let node = fiber; node !== null; node = node.sibling) {
					seen.add(node);
					const row = node.memoizedProps !== null && typeof node.memoizedProps === "object" ? node.memoizedProps.row : undefined;
					const id = row !== undefined && row !== null && typeof row.workspace === "string" && row.presence !== undefined ? row.workspace : undefined;
					// The row's memoized line (its props carry the row's link): what draws it; its wrapper reads the model, which
					// every report renews, and draws nothing itself.
					if (id !== undefined && typeof node.memoizedProps.href === "string" && FUNCTIONS.has(node.tag) && !last.has(node) && (node.flags & PERFORMED) !== 0 && !counted.has(id)) {
						counted.add(id);
						window.railRenders[id] = (window.railRenders[id] ?? 0) + 1;
					}
					if (node.child !== null) walk(node.child);
				}
			};
			walk(root.current);
			last = seen;
		},
	};
})();`;

describe("the rail's cost", { skip: BROWSER_SKIP }, () => {
	it("holds no agent thing or transcript, and a report re-renders only its row (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const sessions = await w.store(async (store, ctx) => {
				const made: WorkspaceId[] = [];
				for (let i = 0; i < 20; i++)
					made.push(
						await store.makeWorkspace(
							{ kind: SessionWorkspace.name, workspace: w.p3, name: `S${i}`, input: {}, by: BY },
							ctx,
						),
					);
				return made;
			});
			await beforeLoad(browser, COUNT_ROW_RENDERS);
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi, w.p3]));
			await browser.wait(`document.querySelectorAll("[data-coding-sidebar] [data-coding-row]").length === 23`);
			const held = (await sentHolds(w.page)).map(({ contract }) => contract);
			assert.equal(
				held.some((contract) => contract === "p4.sessions.agent" || contract === "p4.sessions.agent-conversation"),
				false,
				held.join(", "),
			);
			await browser.evaluate("window.railRenders = {}");
			const moved = sessions[3]!;
			await w.page.server.host.root(async (ctx) => {
				await setRowFacts(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{
						row: moved,
						touchedAt: epochPlus(epochNow(), 60_000),
						attention: "working",
						summary: { run: "busy", busy: 1, answeredAt: 0 },
					},
					ctx,
				);
			}, context);
			await browser.wait(
				`document.querySelector("[data-coding-level='${w.p3}'] [data-coding-row]")?.dataset.codingRow === "${moved}"`,
			);
			const renders = await browser.evaluate<Record<string, number>>("window.railRenders");
			// Only the moved row's line draws again (its level re-sorts it; every other row keeps its line).
			assert.deepEqual(Object.keys(renders), [moved]);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("the rail's data, held by the app's frame", { skip: BROWSER_SKIP }, () => {
	it("sends nothing when the drawer reopens, with an expanded level's rows shown at once (phone)", async () => {
		const w = await codingWorld(PHONE);
		try {
			const { browser } = w.page;
			const alpha = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: Project.name, workspace: w.pi, name: "alpha", input: { folder: "/a" }, by: BY },
					ctx,
				),
			);
			const inAlpha = await w.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: alpha, name: "Alpha work", input: {}, by: BY },
					ctx,
				),
			);
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-fold='${alpha}']") !== null`);
			await browser.click(`[data-coding-drawer] [data-coding-fold='${alpha}']`);
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-row='${inAlpha}']") !== null`);
			await browser.back();
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			await browser.evaluate("void (window.sentFrames = [])");
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			// At once: the first frame that draws the drawer has the expanded level's rows.
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-coding-drawer] [data-coding-row='${inAlpha}']") !== null`,
				),
				true,
			);
			assert.deepEqual(await sentFrames(w.page), []);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("a report's cost in the rail", { skip: BROWSER_SKIP }, () => {
	// Astra, 4b round 1: with things shown, a report re-sorted every expanded level (each level and its listing made
	// one object anew).
	for (const things of [false, true])
		it(`re-sorts no other expanded level than the report's own, things ${things ? "on" : "off"} (desktop)`, async () => {
			const w = await codingWorld(DESKTOP);
			try {
				const { browser } = w.page;
				const [alpha, other] = await w.store(async (store, ctx) => {
					const project = await store.makeWorkspace(
						{ kind: Project.name, workspace: w.pi, name: "Alpha", input: { folder: "/a" }, by: BY },
						ctx,
					);
					const make = (name: string) =>
						store.makeWorkspace(
							{ kind: SessionWorkspace.name, workspace: project, name, input: {}, by: BY },
							ctx,
						);
					const first = await make("Other");
					await make("Another");
					return [project, first] as const;
				});
				await w.page.open(w.at([w.pi, w.p3]));
				await browser.wait(`document.querySelector("[data-coding-fold='${alpha}']") !== null`);
				await browser.click(`[data-coding-fold='${alpha}']`);
				await browser.wait(`document.querySelector("[data-coding-row='${other}']") !== null`);
				if (things) {
					await browser.click("[data-coding-show-things]");
					await browser.wait(
						`document.querySelector("[data-coding-level='${alpha}'] [data-coding-thing]") !== null`,
					);
				}
				await frames(browser);
				// Counts the sorts of a list holding Alpha's untouched session.
				await browser.evaluate(`void (() => {
				window.alphaSorts = 0;
				const sort = Array.prototype.sort;
				Array.prototype.sort = function (...args) {
					if (this.some((row) => row?.presence !== undefined && row.workspace === "${other}")) window.alphaSorts++;
					return sort.apply(this, args);
				};
			})()`);
				await w.page.server.host.root(async (ctx) => {
					const facts = {
						touchedAt: ids.epochMs(123),
						attention: "failed",
						summary: { run: "failed", busy: 0, answeredAt: 0 },
					} as const;
					await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, { row: w.deployFix, ...facts }, ctx);
				}, context);
				await browser.wait(
					`document.querySelector("[data-coding-row='${w.deployFix}'] [data-session-mark='failed']") !== null`,
				);
				await frames(browser);
				assert.equal(await browser.evaluate("window.alphaSorts"), 0);
			} finally {
				await w.close();
			}
		});
});

// Astra, 4b round 1: a folded level kept its children followed (a hold naming them follows them until released).
describe("a folded level's children", { skip: BROWSER_SKIP }, () => {
	it("are no longer sent once the level is folded (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await browser.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.received = []; (() => {
					const Real = window.WebSocket;
					window.WebSocket = class extends Real {
						constructor(...args) {
							super(...args);
							this.addEventListener("message", async (event) => {
								const data = event.data instanceof Blob ? await event.data.arrayBuffer() : event.data;
								window.received.push(new TextDecoder().decode(data));
							});
						}
					};
				})();`,
			});
			await w.page.open(w.at([w.pi]));
			const fold = `[data-coding-fold='${w.p3}']`;
			await browser.wait(`document.querySelector("${fold}") !== null`);
			await browser.click(fold);
			await browser.wait(
				`document.querySelector("[data-coding-places] [data-coding-row='${w.deployFix}']") !== null`,
			);
			await browser.click(fold);
			await browser.wait(
				`document.querySelector("[data-coding-places] [data-coding-row='${w.deployFix}']") === null`,
			);
			await frames(browser);
			await browser.evaluate("void (window.received = [])");
			await w.store((store, ctx) =>
				store.makeWorkspace({ kind: Plain.name, workspace: w.p3, name: "FOLDED_CHILD", input: {}, by: BY }, ctx),
			);
			// A change the rail does follow, made after: once it shows, the child's change has come if it was sent.
			await w.store((store, ctx) => store.renameWorkspace({ workspace: w.p3, name: "p3 renamed" }, ctx));
			await browser.wait(
				`document.querySelector("[data-coding-row='${w.p3}']")?.textContent.includes("p3 renamed")`,
			);
			await frames(browser);
			assert.equal(
				await browser.evaluate("window.received.filter((frame) => frame.includes('FOLDED_CHILD')).length"),
				0,
			);
		} finally {
			await w.close();
		}
	});
});

describe("the rail's holds", { skip: BROWSER_SKIP }, () => {
	it("holds a level's things only while it is expanded and things are on, a session's only while expanded; the tree hidden only the root (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const listings = async () =>
				(await sentHolds(w.page))
					.filter(({ contract }) => contract === ManagedThingsList.name)
					.map(({ params }) => params);
			const holdsOf = async (workspace: string) =>
				(await sentHolds(w.page))
					.filter(({ params }) => params.includes(workspace))
					.map(({ contract }) => contract);
			await recordFrames(w.page);
			await w.page.open(w.at([w.pi]));
			await browser.wait(`document.querySelector("[data-coding-row='${w.p3}']") !== null`);
			await frames(browser);
			assert.deepEqual(await listings(), []);
			// Things on: the root's listing, the folded p3's none.
			await browser.click("[data-coding-show-things]");
			await browser.wait(`document.querySelector("[data-coding-level='${w.pi}'] [data-coding-thing]") !== null`);
			await frames(browser);
			assert.equal((await listings()).length, 1);
			assert.ok((await listings())[0]!.includes(w.pi));
			// p3 expanded: its listing; its session folded: nothing of the session's.
			await browser.click(`[data-coding-fold='${w.p3}']`);
			await browser.wait(`document.querySelector("[data-coding-fold='${w.deployFix}']") !== null`);
			await frames(browser);
			assert.equal((await listings()).length, 2);
			assert.deepEqual(await holdsOf(w.deployFix), []);
			// The session expanded: its Workspace and its listing (its agent thing listed, fixed).
			await browser.click(`[data-coding-fold='${w.deployFix}']`);
			await browser.wait(
				`document.querySelector("[data-coding-level='${w.deployFix}'] [data-coding-fixed]") !== null`,
			);
			assert.equal((await listings()).length, 3);
			// The tree hidden, the page loaded afresh: the root's Workspace alone, no level's children, no listing.
			await browser.click("[data-coding-tree-switch]");
			await browser.wait(`document.querySelector("[data-coding-places]") === null`);
			await browser.evaluate("void (window.sentFrames = [])");
			await w.page.open(w.at([w.pi]));
			await browser.wait(`document.querySelector("[data-coding-tree-switch][aria-pressed='false']") !== null`);
			await frames(browser);
			assert.deepEqual(await listings(), []);
			assert.deepEqual(await holdsOf(w.p3), []);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
