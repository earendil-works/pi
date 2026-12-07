// The coding tools' Settings part (`switches.tsx`) in a browser on the real store, at the phone's and the desktop's
// widths, light and dark: Pi's seeded coding tools opened at Team (they have no view: their Settings face shows the
// part) show one switch per tool, all on; the owner (Admin from above) switches them and saves, an Editor or a guest
// of Team sees them read only (Participant or Viewer on a thing from above); shown read-only (`readOnly`, a level's
// screen showing a thing from above) even the owner can't switch; a name switched off that no tool has any more
// doesn't show and stays switched off through a save. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { onEveryPage, type PageWorld, pageWorld } from "../../things/test/page-world.ts";
import { type CodingToolsId, CodingToolsKind } from "../contract.ts";
import { CodingToolsStore } from "../server.ts";

/** Pi's seeded coding tools in `w`'s store, once made. */
async function seeded(w: PageWorld): Promise<CodingToolsId> {
	const one = await w.page.server.host.get(OneThing, { kind: CodingToolsKind.name }, context);
	return ids.thing(
		await until(one.thing, (id) => id !== "", within("the seeded coding tools", context)),
		CodingToolsKind,
	);
}

/** Coding tools `thing`'s switched-off tools as stored now. */
async function stored(w: PageWorld, thing: CodingToolsId): Promise<readonly string[] | undefined> {
	const store = await w.page.server.host.get(CodingToolsStore, {}, context);
	return (await store.disabled.ofCodingTools.page({ codingTools: thing }, 1, context)).items[0];
}

/** Waits until the four switches show, each `[data-checked]` and `[data-disabled]` or not as `editable` says. */
async function switchesShown(w: PageWorld, editable: boolean): Promise<void> {
	for (const tool of ["read", "write", "edit", "bash"]) {
		await w.shows(
			`[data-tools-switch="${tool}"][data-checked]${editable ? ":not([data-disabled])" : "[data-disabled]"}`,
		);
	}
	assert.equal(await w.gone("[data-tools-switches-done]"), !editable);
}

describe("the coding tools' Settings part", { skip: BROWSER_SKIP }, () => {
	onEveryPage("coding-tools-settings", async (w, role) => {
		await w.probe("settings-thing", { t: await seeded(w) });
		// Pi's from above: the owner is Admin there; Team's Editor is at most Participant on it, its guest a Viewer.
		await switchesShown(w, role === "owner");
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`the owner switches bash off and saves; a name no tool has stays switched off (${look})`, async () => {
			const w = await pageWorld({ as: "owner", viewport });
			try {
				const tools = await seeded(w);
				const store = await w.page.server.host.get(CodingToolsStore, {}, context);
				await store.set({ codingTools: tools, disabled: ["gone"] }, context);
				await w.probe("settings-thing", { w: w.pi, t: tools });
				await switchesShown(w, true);
				assert.equal(await w.gone('[data-tools-switch="gone"]'), true);
				await w.page.browser.click('[data-tools-switch="bash"]');
				await w.shows('[data-tools-switch="bash"][data-unchecked]');
				await w.page.browser.click("[data-tools-switches-done]");
				assert.deepEqual(
					await eventually(
						() => stored(w, tools),
						(off) => off?.includes("bash") === true,
					),
					["bash", "gone"],
				);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`shown read-only, the owner sees the switches and can't switch them (${look})`, async () => {
			const w = await pageWorld({ as: "owner", viewport });
			try {
				await w.probe("settings-part-read-only", { w: w.pi, t: await seeded(w) });
				await switchesShown(w, false);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
