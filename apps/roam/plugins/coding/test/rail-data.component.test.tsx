// The rail's data (`rail-data.tsx`, the rail's components holding what they draw) in the coding app on its server
// (`codingPage`): a level on the address's path opens when the path reaches it, then only the person's folds and
// expansions decide (an explicit expansion and an explicit fold survive a cold pick and a pick in another project, and the
// project the person was in stays expanded when they open a session outside it); the holds: one `Workspace` per present
// place row shown (expanding it adds none), none per session row or below a folded level; an open level holds one
// management listing, things on or off (its content), a session's only while it is expanded with things on (its listing
// alone). The rest, in the whole page: `rail-data.test.ts` (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ManagedThingsList, Workspace } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { at, type CodingTree, codingPage } from "../../../test/coding-page.tsx";
import { present } from "../../../test/world-page.tsx";

/** Whether level `id`'s fold says it is expanded. */
const expandedOf = (id: string) => document.querySelector(`[data-coding-fold='${id}']`)?.getAttribute("aria-expanded");

/** The coding app at the path `path` answers. */
const opened = (path: (tree: CodingTree) => Parameters<typeof at>[0]) =>
	codingPage({}, (tree) => ({ address: at(path(tree)) }));

describe("the rail's expansion", () => {
	it("keeps an explicitly expanded project expanded through a cold pick outside it", async () => {
		const { page, p3, deployFix, loose } = await opened(({ pi }) => [pi]);
		await waitFor(() => assert.equal(expandedOf(p3), "false"));
		await page.user.click(await present(`[data-coding-fold='${p3}']`));
		await present(`[data-coding-row='${deployFix}']`);
		await page.user.click(await present(`[data-coding-row='${loose}']`));
		await present(`[data-coding-session='${loose}']`);
		await page.loaded();
		assert.equal(expandedOf(p3), "true", "still expanded");
	});

	it("expands a level the first time the path reaches it", async () => {
		const { page, p3, deployFix } = await opened(({ pi }) => [pi]);
		await waitFor(() => assert.equal(expandedOf(p3), "false"));
		await page.user.click(await present(`[data-coding-row='${p3}']`));
		await present(`[data-coding-project='${p3}']`);
		await waitFor(() => assert.equal(expandedOf(p3), "true"));
		// The fold turns at once; the level's rows come with its children's answer, after it.
		await present(`[data-coding-row='${deployFix}']`);
	});

	it("keeps the project the person was in expanded when they open a session outside it", async () => {
		const { page, deployFix, loose } = await opened(({ pi, p3, deployFix }) => [pi, p3, deployFix]);
		await present(`[data-coding-row='${deployFix}']`);
		await page.user.click(await present(`[data-coding-row='${loose}']`));
		await present(`[data-coding-session='${loose}']`);
		await page.loaded();
		assert.ok(document.querySelector(`[data-coding-row='${deployFix}']`) !== null, "p3 still expanded");
	});

	it("keeps an explicit fold of the path's project through a pick in another level", async () => {
		const { page, p3, loose } = await opened(({ pi, p3, deployFix }) => [pi, p3, deployFix]);
		await waitFor(() => assert.equal(expandedOf(p3), "true"));
		await page.user.click(await present(`[data-coding-fold='${p3}']`));
		await waitFor(() => assert.equal(expandedOf(p3), "false"));
		await page.user.click(await present(`[data-coding-row='${loose}']`));
		await present(`[data-coding-session='${loose}']`);
		await page.loaded();
		assert.equal(expandedOf(p3), "false", "still folded");
	});
});

describe("the rail's holds", () => {
	it("holds an open level's things (its content shows things off too), a session's while it is open", async () => {
		const { page, pi, p3, deployFix } = await opened(({ pi }) => [pi]);
		const holds = () => page.frames.holds();
		const listings = () =>
			holds()
				.filter(({ contract }) => contract === ManagedThingsList.name)
				.map(({ params }) => JSON.parse(params).workspace);
		const holdsOf = (workspace: string) =>
			holds()
				.filter(({ params }) => JSON.parse(params).workspace === workspace)
				.map(({ contract }) => contract);
		await present(`[data-coding-row='${p3}']`);
		await page.loaded();
		assert.deepEqual(listings(), [pi], "content shown (the first value): the open root's listing");
		// All things (the switch is in the rail's foot): the same listing, the folded p3's none.
		await page.user.click(await present("[data-coding-rail-foot] [data-coding-things-switch]"));
		await present(`[data-coding-level='${pi}'] [data-coding-thing]`);
		await page.loaded();
		assert.deepEqual(listings(), [pi]);
		// p3 expanded: its listing; its session folds over its own things and holds nothing while folded.
		await page.user.click(await present(`[data-coding-fold='${p3}']`));
		await present(`[data-coding-row='${deployFix}']`);
		await page.loaded();
		assert.deepEqual(listings(), [pi, p3]);
		assert.deepEqual(holdsOf(deployFix), [], "nothing of a folded session's");
		// The session opened: its listing alone.
		await page.user.click(await present(`[data-coding-fold='${deployFix}']`));
		await page.loaded();
		assert.deepEqual(listings(), [pi, p3, deployFix]);
		assert.deepEqual(holdsOf(deployFix), [ManagedThingsList.name], "its listing alone");
		// No things: a session has no fold.
		await page.user.click(await present("[data-coding-rail-foot] [data-coding-things-switch]"));
		await page.loaded();
		assert.ok(document.querySelector(`[data-coding-fold='${deployFix}']`) === null, "a session has no fold");
	});

	it("holds one Workspace per present place row shown, none per session row or below a folded level", async () => {
		const { page, p3, deployFix, loose } = await opened(({ pi }) => [pi]);
		const workspaces = (workspace: string) =>
			page.frames
				.holds()
				.filter(({ contract, params }) => contract === Workspace.name && JSON.parse(params).workspace === workspace)
				.length;
		await present(`[data-coding-row='${p3}']`);
		await page.loaded();
		// p3's row holds its own (its "+" and the app it opens in); the session row and p3's folded rows nothing.
		assert.equal(workspaces(p3), 1);
		assert.equal(workspaces(loose), 0);
		assert.equal(workspaces(deployFix), 0);
		// Expanded: p3's level reads its children through the hold its row has (no second hold), its sessions nothing.
		await page.user.click(await present(`[data-coding-fold='${p3}']`));
		await present(`[data-coding-row='${deployFix}']`);
		await page.loaded();
		assert.equal(workspaces(p3), 1);
		assert.equal(workspaces(deployFix), 0);
	});
});
