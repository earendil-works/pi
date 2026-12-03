// The rail's cost (ERNDL-1277 test 8 and test 1's counted renders): opening the rail over a project of 20 sessions
// holds no agent thing and no transcript (so no worker starts: a session's worker starts only for a hold routed to
// it), and a session's report re-renders only its own row, the level re-sorting it to the top.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SessionWorkspace } from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { beforeLoad } from "../../transcript/test/page-tools.ts";
import { BY, codingWorld } from "./world.ts";

/** Counts the renders of each rail row (by its row's id) per commit in `window.railRenders` (React's DevTools hook). */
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
					const id = row !== undefined && row !== null && typeof row.id === "string" && row.presence !== undefined ? row.id : undefined;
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
				const made: string[] = [];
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
				held.some((contract) => contract === "sessions.agent" || contract === "transcript.feed"),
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
						touchedAt: Date.now() + 60_000,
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
			assert.deepEqual(Object.keys(renders), [moved]);
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
