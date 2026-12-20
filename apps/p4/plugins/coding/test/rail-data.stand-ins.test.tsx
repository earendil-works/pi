// The rail's data (`rail-data.tsx`, the rail's components holding what they draw) in the coding app on page stand-ins
// (`coding-stand-ins.tsx`): a level on the address's path opens when the path reaches it, then only the person's folds
// and expansions decide (an explicit expansion and an explicit fold survive a cold pick and a pick in another project,
// and the project the person was in stays expanded when they open a session outside it); the holds: one `Workspace`
// per present place row shown (expanding it adds none), none per session row or below a folded level; an open level
// holds one management listing, things on or off (its content), a session's only while it is expanded with
// things on (its listing alone); a row's Copy link copies its link at the Pi's public base (`usePublicHref`; offered only
// once that origin is known: `rail-states.test.tsx`). The rest in a browser on the real server: `rail-data.test.ts`
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, ManagedThingsList, Workspace } from "@earendil-works/p4/v1";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI } from "../../../test/coding-stand-ins.tsx";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Whether level `id`'s fold says it is expanded. */
const expandedOf = (id: string) => document.querySelector(`[data-coding-fold='${id}']`)?.getAttribute("aria-expanded");

/**
 * Lets what the last render scheduled run: React runs a render's effects (where the rail's components take their holds)
 * a task after it, and their own renders a task after that; two turns run them all.
 */
async function effectsRun(): Promise<void> {
	for (let turn = 0; turn < 2; turn++) await new Promise((settle) => setImmediate(settle));
}

/** The coding app at `path` on a desktop. */
function opened(path: Parameters<typeof at>[0]): Promise<PageStandIns> {
	return codingStandIns({ address: at(path), viewport: DESKTOP }, context);
}

describe("the rail's expansion", () => {
	it("keeps an explicitly expanded project expanded through a cold pick outside it (desktop)", async () => {
		page = await opened([PI]);
		await waitFor(() => assert.equal(expandedOf(P3), "false"));
		await page.user.click(await present(`[data-coding-fold='${P3}']`));
		await present(`[data-coding-row='${DEPLOY_FIX}']`);
		await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
		await present(`[data-coding-session='${LOOSE}']`);
		await effectsRun();
		assert.equal(expandedOf(P3), "true", "still expanded");
		assert.deepEqual(page.errors, []);
	});

	it("expands a level the first time the path reaches it (desktop)", async () => {
		page = await opened([PI]);
		await waitFor(() => assert.equal(expandedOf(P3), "false"));
		await page.user.click(await present(`[data-coding-row='${P3}']`));
		await present(`[data-coding-project='${P3}']`);
		await waitFor(() => assert.equal(expandedOf(P3), "true"));
		// The fold turns at once; the level's rows come with its children's answer, after it.
		await present(`[data-coding-row='${DEPLOY_FIX}']`);
		assert.deepEqual(page.errors, []);
	});

	it("keeps the project the person was in expanded when they open a session outside it (desktop)", async () => {
		page = await opened([PI, P3, DEPLOY_FIX]);
		await present(`[data-coding-row='${DEPLOY_FIX}']`);
		await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
		await present(`[data-coding-session='${LOOSE}']`);
		await effectsRun();
		assert.ok(document.querySelector(`[data-coding-row='${DEPLOY_FIX}']`) !== null, "p3 still expanded");
		assert.deepEqual(page.errors, []);
	});

	it("keeps an explicit fold of the path's project through a pick in another level (desktop)", async () => {
		page = await opened([PI, P3, DEPLOY_FIX]);
		await waitFor(() => assert.equal(expandedOf(P3), "true"));
		await page.user.click(await present(`[data-coding-fold='${P3}']`));
		await waitFor(() => assert.equal(expandedOf(P3), "false"));
		await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
		await present(`[data-coding-session='${LOOSE}']`);
		await effectsRun();
		assert.equal(expandedOf(P3), "false", "still folded");
		assert.deepEqual(page.errors, []);
	});
});

describe("the rail's holds", () => {
	it("holds an open level's things (its content shows things off too), a session's while it is open (desktop)", async () => {
		page = await codingStandIns(
			{
				address: at([PI]),
				viewport: DESKTOP,
				thingsInPi: [
					{
						thing: ids.thing("tools", CodingToolsKind),
						kind: CodingToolsKind.name,
						name: "Tools",
						ticks: ["read"],
					},
				],
			},
			context,
		);
		const holds = () => page!.frames.holds();
		const listings = () =>
			holds()
				.filter(({ contract }) => contract === ManagedThingsList.name)
				.map(({ params }) => JSON.parse(params).workspace);
		const holdsOf = (workspace: string) =>
			holds()
				.filter(({ params }) => JSON.parse(params).workspace === workspace)
				.map(({ contract }) => contract);
		await present(`[data-coding-row='${P3}']`);
		await effectsRun();
		assert.deepEqual(listings(), [PI], "content shown (the first value): the open root's listing");
		// All things (the switch is in the rail's foot): the same listing, the folded p3's none.
		await page.user.click(await present("[data-coding-rail-foot] [data-coding-things-switch]"));
		await present(`[data-coding-level='${PI}'] [data-coding-thing]`);
		await effectsRun();
		assert.deepEqual(listings(), [PI]);
		// p3 expanded: its listing; its session folds over its own things and holds nothing while folded.
		await page.user.click(await present(`[data-coding-fold='${P3}']`));
		await present(`[data-coding-row='${DEPLOY_FIX}']`);
		await effectsRun();
		assert.deepEqual(listings(), [PI, P3]);
		assert.deepEqual(holdsOf(DEPLOY_FIX), [], "nothing of a folded session's");
		// The session opened: its listing alone.
		await page.user.click(await present(`[data-coding-fold='${DEPLOY_FIX}']`));
		await effectsRun();
		assert.deepEqual(listings(), [PI, P3, DEPLOY_FIX]);
		assert.deepEqual(holdsOf(DEPLOY_FIX), [ManagedThingsList.name], "its listing alone");
		// No things: a session has no fold.
		await page.user.click(await present("[data-coding-rail-foot] [data-coding-things-switch]"));
		await effectsRun();
		assert.ok(document.querySelector(`[data-coding-fold='${DEPLOY_FIX}']`) === null, "a session has no fold");
		assert.deepEqual(page.errors, []);
	});

	it("holds one Workspace per present place row shown, none per session row or below a folded level (desktop)", async () => {
		page = await opened([PI]);
		const workspaces = (workspace: string) =>
			page!.frames
				.holds()
				.filter(({ contract, params }) => contract === Workspace.name && JSON.parse(params).workspace === workspace)
				.length;
		await present(`[data-coding-row='${P3}']`);
		await effectsRun();
		// p3's row holds its own (its "+" and the app it opens in); the session row and p3's folded rows nothing.
		assert.equal(workspaces(P3), 1);
		assert.equal(workspaces(LOOSE), 0);
		assert.equal(workspaces(DEPLOY_FIX), 0);
		// Expanded: p3's level reads its children through the hold its row has (no second hold), its sessions nothing.
		await page.user.click(await present(`[data-coding-fold='${P3}']`));
		await present(`[data-coding-row='${DEPLOY_FIX}']`);
		await effectsRun();
		assert.equal(workspaces(P3), 1);
		assert.equal(workspaces(DEPLOY_FIX), 0);
		assert.deepEqual(page.errors, []);
	});
});

describe("the rail's Copy link", () => {
	it("copies a row's link at the Pi's public base (desktop)", async () => {
		const origin = "https://pi.relay.test";
		page = await codingStandIns({ address: at([PI]), viewport: DESKTOP, publicBase: origin }, context);
		await page.user.click(await present(`[data-coding-item='${P3}'] [data-coding-more]`));
		await page.user.click(await present("[data-coding-action='pi.coding.copy-link']"));
		await waitFor(async () => {
			const copied = await navigator.clipboard.readText();
			assert.ok(copied.startsWith(`${origin}/`) && copied.includes(P3), copied);
		});
		assert.deepEqual(page.errors, []);
	});
});
