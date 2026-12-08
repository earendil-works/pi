// The coding tools' page tests' helpers: Pi's seeded coding tools and a thing's stored switches read on a page world's
// server, and what the switches on the page show.

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import type { PageWorld } from "../../things/test/page-world.ts";
import { CODING_TOOLS, type CodingTool, type CodingToolsId, CodingToolsKind } from "../contract.ts";
import { CodingToolsStore } from "../server.ts";

/** Pi's seeded coding tools in `w`'s store, once made. */
export async function seeded(w: PageWorld): Promise<CodingToolsId> {
	const one = await w.page.server.host.get(OneThing, { kind: CodingToolsKind.name }, context);
	const thing = await until(one.thing, (id) => id !== "", within("the seeded coding tools", context));
	return ids.thing(thing, CodingToolsKind);
}

/** Coding tools `thing`'s switched-off tools as stored now. */
export async function stored(w: PageWorld, thing: ThingId): Promise<readonly CodingTool[] | undefined> {
	const store = await w.page.server.host.get(CodingToolsStore, {}, context);
	return (await store.disabled.ofCodingTools.page({ codingTools: ids.thing(thing, CodingToolsKind) }, 1, context))
		.items[0];
}

/**
 * Waits until the switches show, then asserts every one but those in `off` is on, and each switchable or read only as
 * `editable` says (a part's first drawing has its mode: the reference it draws is held).
 */
export async function switchesShown(w: PageWorld, editable: boolean, off: readonly CodingTool[] = []): Promise<void> {
	await w.page.browser.wait(`document.querySelectorAll("[data-tools-switch]").length === ${CODING_TOOLS.length}`);
	const shown = await w.page.browser.evaluate(
		`[...document.querySelectorAll("[data-tools-switch]")].map((s) => [s.getAttribute("data-tools-switch"), s.hasAttribute("data-checked"), s.hasAttribute("data-disabled")])`,
	);
	assert.deepEqual(
		shown,
		CODING_TOOLS.map((tool) => [tool, !off.includes(tool), !editable]),
		`${editable ? "switchable" : "read only"}, off: ${off.join(", ") || "none"}`,
	);
}
