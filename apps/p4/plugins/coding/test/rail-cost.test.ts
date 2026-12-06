// The rail's cost (ERNDL-1277 test 8 and test 1's counted renders): opening the rail over a project of 20 sessions
// holds no agent thing and no transcript (so no worker starts: a session's worker starts only for a hold routed to
// it), and a session's report re-renders only its own row and level, the level re-sorting it to the top; the rail's
// data is held by the app's frame, so the phone's drawer reopened sends nothing and shows an expanded level at once; a
// report re-sorts no other expanded level.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	SessionWorkspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { recordFrames, sentFrames, sentHolds } from "../../things/test/page-world.ts";
import { beforeLoad, frames } from "../../transcript/test/page-tools.ts";
import { Project } from "../contract.ts";
import { BY, codingWorld } from "./world.ts";

/**
 * Counts the renders of each rail row (by its row's workspace) per commit in `window.railRenders` (React's DevTools
 * hook).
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
					if (id !== undefined && FUNCTIONS.has(node.tag) && !last.has(node) && (node.flags & PERFORMED) !== 0 && !counted.has(id)) {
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
			await w.page.open(w.at([w.pi, w.coding, w.p3]));
			await browser.wait(
				`document.querySelectorAll("[data-coding-sidebar] [data-coding-session-row]").length === 22`,
			);
			const held = (await sentHolds(w.page)).map(({ contract }) => contract);
			assert.equal(
				held.some(
					(contract) =>
						contract === "@earendil-works/p4-sessions.agent" ||
						contract === "@earendil-works/p4-sessions.agent-conversation",
				),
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
				`document.querySelector("[data-coding-level='${w.p3}'] [data-coding-session-row]")?.dataset.codingSessionRow === "${moved}"`,
			);
			const renders = await browser.evaluate<Record<string, number>>("window.railRenders");
			// Only the moved row and its own level row re-render.
			assert.deepEqual(Object.keys(renders).sort(), [moved, w.p3].sort());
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
					{ kind: Project.name, workspace: w.coding, name: "alpha", input: { folder: "/a" }, by: BY },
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
			await w.page.open(w.at([w.pi, w.coding, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer] [data-coding-fold='${alpha}']") !== null`);
			await browser.click(`[data-coding-drawer] [data-coding-fold='${alpha}']`);
			await browser.wait(
				`document.querySelector("[data-coding-drawer] [data-coding-session-row='${inAlpha}']") !== null`,
			);
			await browser.back();
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			await browser.evaluate("void (window.sentFrames = [])");
			await browser.click("[data-coding-rail-open]");
			await browser.wait(`document.querySelector("[data-coding-drawer]") !== null`);
			// At once: the first frame that draws the drawer has the expanded level's rows.
			assert.equal(
				await browser.evaluate(
					`document.querySelector("[data-coding-drawer] [data-coding-session-row='${inAlpha}']") !== null`,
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
	it("re-sorts no other expanded level than the report's own (desktop)", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const [alpha, other] = await w.store(async (store, ctx) => {
				const project = await store.makeWorkspace(
					{ kind: Project.name, workspace: w.coding, name: "Alpha", input: { folder: "/a" }, by: BY },
					ctx,
				);
				const make = (name: string) =>
					store.makeWorkspace({ kind: SessionWorkspace.name, workspace: project, name, input: {}, by: BY }, ctx);
				const first = await make("Other");
				await make("Another");
				return [project, first] as const;
			});
			await w.page.open(w.at([w.pi, w.coding, w.p3]));
			await browser.wait(`document.querySelector("[data-coding-fold='${alpha}']") !== null`);
			await browser.click(`[data-coding-fold='${alpha}']`);
			await browser.wait(`document.querySelector("[data-coding-row='${other}']") !== null`);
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
				`document.querySelector("[data-coding-session-row='${w.deployFix}'] [data-session-mark='failed']") !== null`,
			);
			await frames(browser);
			assert.equal(await browser.evaluate("window.alphaSorts"), 0);
		} finally {
			await w.close();
		}
	});
});
