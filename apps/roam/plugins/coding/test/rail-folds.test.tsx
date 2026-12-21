// The rail's folds (`rail-folds.ts`) in the coding app on page stand-ins (`coding-stand-ins.tsx`), across a page load
// (a new page on the old one's storage): a level the person opened or folded comes back as they left it, a level only
// the address's path opened does not; the root's Archive and a group of things come back open.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, LOOSE, P3, PI } from "../../../test/coding-stand-ins.tsx";
import { storageNow } from "../../../test/slot-pages.tsx";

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

/** Whether the fold `selector` finds says it is expanded. */
const expanded = (selector: string) => document.querySelector(selector)?.getAttribute("aria-expanded");

/** Level `id`'s fold. */
const levelFold = (id: string) => `[data-coding-fold='${id}']`;

/** Anna's records of the rail's slot `slot`, as the base names them (`codingStandIns` opens the page as her). */
const recordsOf = (slot: string) =>
	Object.keys(storageNow()).filter((key) => key.startsWith(`pi.page-slot:${ids.person("anna")}:pi.coding.${slot}:`));

/** Two coding tools things in Pi: one group of things in the rail with things on. */
const TWO_TOOLS = [
	{ thing: ids.thing("tools", CodingToolsKind), kind: CodingToolsKind.name, name: "Tools", ticks: ["read"] },
	{ thing: ids.thing("tools-2", CodingToolsKind), kind: CodingToolsKind.name, name: "More tools", ticks: ["read"] },
] as const;

/** The coding app at `path` on a desktop, on `storage` (a page loaded again: the last one's). */
function opened(path: Parameters<typeof at>[0], storage: Readonly<Record<string, string>> = {}): Promise<PageStandIns> {
	return codingStandIns({ address: at(path), viewport: DESKTOP, storage, thingsInPi: TWO_TOOLS }, context);
}

/** The page loaded again at `path`: a new page on what the one open now left in storage. */
async function loadedAgain(path: Parameters<typeof at>[0]): Promise<PageStandIns> {
	const kept = storageNow();
	await page!.close(context);
	page = undefined;
	return opened(path, kept);
}

describe("the rail's levels across a page load", () => {
	it("opens a level the person opened, not one the path opened (desktop)", async () => {
		page = await opened([PI, P3, DEPLOY_FIX]);
		await waitFor(() => assert.equal(expanded(levelFold(P3)), "true"));
		await page.user.click(await present(`[data-coding-row='${LOOSE}']`));
		await present(`[data-coding-session='${LOOSE}']`);
		assert.deepEqual(recordsOf("rail-level"), [], "a level the path opened is not stored");
		page = await loadedAgain([PI, LOOSE]);
		await present(`[data-coding-session='${LOOSE}']`);
		await waitFor(() => assert.equal(expanded(levelFold(P3)), "false"));
		await page.user.click(await present(levelFold(P3)));
		await waitFor(() => assert.equal(recordsOf("rail-level").length, 1));
		page = await loadedAgain([PI, LOOSE]);
		await waitFor(() => assert.equal(expanded(levelFold(P3)), "true"));
		await present(`[data-coding-row='${DEPLOY_FIX}']`);
		assert.deepEqual(page.errors, []);
	});

	it("keeps a level the person folded folded, also where the path reaches it (desktop)", async () => {
		page = await opened([PI, P3, DEPLOY_FIX]);
		await waitFor(() => assert.equal(expanded(levelFold(P3)), "true"));
		await page.user.click(await present(levelFold(P3)));
		await waitFor(() => assert.equal(recordsOf("rail-level").length, 1));
		page = await loadedAgain([PI, P3, DEPLOY_FIX]);
		await present(`[data-coding-session='${DEPLOY_FIX}']`);
		await waitFor(() => assert.equal(expanded(levelFold(P3)), "false"));
		assert.ok(document.querySelector(`[data-coding-row='${DEPLOY_FIX}']`) === null, "p3's rows folded away");
		assert.deepEqual(page.errors, []);
	});
});

describe("the rail's other folds across a page load", () => {
	it("opens the root's Archive and a group of things the person opened (desktop)", async () => {
		page = await opened([PI]);
		await page.user.click(await present("[data-coding-rail-foot] [data-coding-things-switch]"));
		const group = "[data-coding-things-group]";
		await page.user.click(await present(group));
		await waitFor(() => assert.equal(expanded(group), "true"));
		await page.user.click(await present("[data-coding-archive-fold]"));
		await present("[data-coding-archive='open']");
		await waitFor(() => assert.equal(recordsOf("rail-fold").length, 2));
		page = await loadedAgain([PI]);
		await present("[data-coding-archive='open']");
		await waitFor(() => assert.equal(expanded(group), "true"));
		assert.deepEqual(page.errors, []);
	});
});
