// The coding tools' page side (`switches.tsx`) in a browser on the real store, at the phone's and the desktop's widths,
// light and dark. The Settings part: Pi's seeded coding tools opened at Team (they have no view: their Settings face
// shows the part) show one switch per tool, all on; the owner (Admin from above) can switch them, an Editor or a guest
// of Team sees them read only (Participant or Viewer on a thing from above); a switch flipped by an Editor of Pi
// switches the tool at once; shown read-only (`readOnly`, a level's screen showing a thing from above) even the owner
// can't switch. The make form (Override here at Team, of Pi's with bash off): it starts from Pi's switches,
// bash off, the rest on; write switched off too, Make: the thing made has both off; made from "+ New", bash switched
// off in its form. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { onEveryPage, type PageWorld, pageWorld, recordAttribute } from "../../things/test/page-world.ts";
import { CODING_TOOLS, type CodingTool, type CodingToolsId, CodingToolsKind } from "../contract.ts";
import { CodingToolsStore } from "../server.ts";

/** Pi's seeded coding tools in `w`'s store, once made. */
async function seeded(w: PageWorld): Promise<CodingToolsId> {
	const one = await w.page.server.host.get(OneThing, { kind: CodingToolsKind.name }, context);
	const thing = await until(one.thing, (id) => id !== "", within("the seeded coding tools", context));
	return ids.thing(thing, CodingToolsKind);
}

/** Coding tools `thing`'s switched-off tools as stored now. */
async function stored(w: PageWorld, thing: ThingId): Promise<readonly CodingTool[] | undefined> {
	const store = await w.page.server.host.get(CodingToolsStore, {}, context);
	return (await store.disabled.ofCodingTools.page({ codingTools: ids.thing(thing, CodingToolsKind) }, 1, context))
		.items[0];
}

/**
 * Waits until the switches show, then asserts every one but those in `off` is on, and each switchable or read only as
 * `editable` says (a part's first drawing has its mode: the reference it draws is held).
 */
async function switchesShown(w: PageWorld, editable: boolean, off: readonly CodingTool[] = []): Promise<void> {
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

describe("the coding tools' page side", { skip: BROWSER_SKIP }, () => {
	onEveryPage("coding-tools-settings", async (w, role) => {
		await w.probe("settings-thing", { t: await seeded(w) });
		// Pi's from above: the owner is Admin there; Team's Editor is at most Participant on it, its guest a Viewer.
		await switchesShown(w, role === "owner");
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`an Editor of Pi switches bash off at once (${look})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const tools = await seeded(w);
				await w.role(w.party, "editor", { workspace: w.pi });
				await recordAttribute(w.page, "aria-busy");
				await w.probe("settings-thing", { w: w.pi, t: tools });
				await switchesShown(w, true);
				await w.page.browser.click('[data-tools-switch="bash"]');
				// The flip went out (busy, however briefly) and was answered (busy no more): the write is committed.
				await w.page.browser.wait(
					`window.attributeValues?.["aria-busy"]?.includes("true") && document.querySelector('[data-tools-settings][aria-busy="true"]') === null`,
				);
				assert.deepEqual(await stored(w, tools), ["bash"], "bash switched off by its switch alone");
				// The switch shows the stored value.
				await w.shows('[data-tools-switch="bash"][data-unchecked]:not([data-disabled])');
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

		it(`"+ New" makes coding tools with what its form switched off (${look})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				await w.probe("add");
				await w.page.browser.click(`[data-things-make="${CodingToolsKind.name}"]`);
				await switchesShown(w, true);
				await w.page.browser.click('[data-tools-switch="bash"]');
				await w.shows('[data-tools-switch="bash"][data-unchecked]');
				await w.page.browser.click("[data-tools-make-next]");
				await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				const made = await w.page.browser.text("[data-added]");
				assert.deepEqual(await stored(w, ids.thing(made, CodingToolsKind)), ["bash"], "made with bash off");
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		it(`the make form starts from the switches of the coding tools it overrides, and hands its own on (${look})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const pi = await seeded(w);
				const store = await w.page.server.host.get(CodingToolsStore, {}, context);
				await store.set({ codingTools: pi, disabled: ["bash"] }, context);
				// Override here at Team: the sheet opened on the kind's make form, overriding Pi's.
				await w.probe("add-override", { kind: CodingToolsKind.name, t: pi });
				await switchesShown(w, true, ["bash"]);
				await w.page.browser.click('[data-tools-switch="write"]');
				await w.shows('[data-tools-switch="write"][data-unchecked]');
				await w.page.browser.click("[data-tools-make-next]");
				await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				const made = await w.page.browser.text("[data-added]");
				// The switches are written by its making, before the commit that made it.
				assert.deepEqual(
					await stored(w, ids.thing(made, CodingToolsKind)),
					["write", "bash"],
					"made with Pi's bash off and write off",
				);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
