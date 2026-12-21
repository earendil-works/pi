// The coding tools' page side (`switches.tsx`) in a browser on the real store: limit picks at both widths, the
// switches and makes on a phone. The switches' rules, the read-only part and the desktop's makes are
// `web.stand-ins.test.tsx`'s (ERNDL-1768). The Settings part: a switch flipped by an Editor of Pi switches the tool at once in
// the store, and only its tool (another person's flip of another switch meanwhile stays). The make form (Override here
// at Team, of Pi's with bash off): it starts from Pi's switches, bash off, the rest on; write switched off too, Make:
// the thing made has both off, also when the place went quiet while the sheet was open (the form keeps what it read);
// made from the add sheet's list, starting from Pi's (bash off), write switched off in its form. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { AgentToolsV1 } from "@earendil-works/pi-roam/v1/harness";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import {
	gatedFrames,
	gateFrames,
	recordAttribute,
	recordFrames,
	releaseFrames,
	THINGS_PROBE,
} from "../../../test/page-tools.ts";
import { CodingToolsKind } from "../contract.ts";
import { CodingToolsStore } from "../server.ts";
import { seeded, stored, switchesShown } from "./tools-page.ts";

describe("the coding tools' page side", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`picks output limits in place and keeps a custom value until changed (${look})`, async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const tools = await seeded(w);
				const store = await w.page.server.host.get(CodingToolsStore, {}, context);
				await store.configure({ codingTools: tools, change: { maxLines: 3500 } }, context);
				await w.role(w.party, "editor", { workspace: w.pi });
				await w.probe("settings-thing", { w: w.pi, t: tools });
				const { browser } = w.page;
				const lines = '[data-tools-limit="lines"] [role="combobox"]';
				const size = '[data-tools-limit="bytes"] [role="combobox"]';
				await browser.click(lines);
				await browser.settled('[data-pick-option="3500"][aria-selected="true"]');
				if (viewport.phone) {
					assert.equal(await browser.evaluate('document.querySelector("[data-pick-sheet]") === null'), true);
					const last = await browser.box('[data-pick-option="10000"]');
					assert.ok(last.y + last.height <= viewport.height, "the last preset fits on the phone");
				} else {
					const trigger = await browser.box(lines);
					const list = await browser.box('[data-open] [role="listbox"]');
					assert.ok(
						list.width < viewport.width / 2 && list.x <= trigger.x + trigger.width,
						"a compact anchored list",
					);
				}
				await browser.escape();
				await browser.wait(`document.activeElement?.matches('${lines}[aria-expanded="false"]')`);
				assert.equal(await browser.text(lines), "3,500 lines");
				await browser.click(lines);
				await browser.click('[data-pick-option="5000"]');
				await browser.wait(
					`document.querySelector('${lines}').textContent === "5,000 lines" && document.activeElement?.matches('${lines}')`,
				);
				await browser.click(size);
				await browser.click('[data-pick-option="102400"]');
				await browser.wait(`document.querySelector('${size}').textContent === "100 KB"`);
				await browser.reload();
				await switchesShown(w, true);
				assert.equal(await browser.text(lines), "5,000 lines");
				assert.equal(await browser.text(size), "100 KB");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});

		// One run each, the phone's, of the switch and the concurrent flip on the real store: their rules and the
		// read-only part are `web.stand-ins.test.tsx`'s (ERNDL-1768).
		if (viewport.phone)
			it(`an Editor of Pi switches bash off at once (${look})`, async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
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

		if (viewport.phone)
			it(`a flip keeps another person's flip of another switch made meanwhile (${look})`, async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
				try {
					const tools = await seeded(w);
					await w.role(w.party, "editor", { workspace: w.pi });
					await recordFrames(w.page);
					await w.probe("settings-thing", { w: w.pi, t: tools });
					await switchesShown(w, true);
					// The page's flip of bash is out, held back; meanwhile another person switches write off.
					await gateFrames(w.page, "");
					try {
						await w.page.browser.click('[data-tools-switch="bash"]');
						await gatedFrames(w.page);
						const store = await w.page.server.host.get(CodingToolsStore, {}, context);
						await store.switchTool({ codingTools: tools, tool: "write", on: false }, context);
					} finally {
						await releaseFrames(w.page);
					}
					// Bash shows off once the page's flip committed, after the other person's.
					await w.shows('[data-tools-switch="bash"][data-unchecked]');
					assert.deepEqual(await stored(w, tools), ["write", "bash"], "both flips kept");
					await w.shows('[data-tools-switch="write"][data-unchecked]');
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});

		if (viewport.phone)
			it(`the add sheet starts coding tools from Pi's (bash off) and makes them with what its form switched off (${look})`, async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
				try {
					const store = await w.page.server.host.get(CodingToolsStore, {}, context);
					await store.set({ codingTools: await seeded(w), disabled: ["bash"] }, context);
					// The sheet's list, no Override here start: the offer carries Pi's, the one in effect above.
					await w.probe("add");
					await w.page.browser.click(`[data-things-interface="${AgentToolsV1.name}"]`);
					await w.page.browser.click(`[data-things-make="${CodingToolsKind.name}"]`);
					await switchesShown(w, true, ["bash"]);
					await w.page.browser.click('[data-tools-switch="write"]');
					await w.shows('[data-tools-switch="write"][data-unchecked]');
					await w.page.browser.click("[data-things-make-go]");
					await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
					const made = await w.page.browser.text("[data-added]");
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

		if (viewport.phone)
			it(`the make form starts from the switches of the coding tools it overrides, and hands its own on (${look})`, async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
				try {
					const pi = await seeded(w);
					const store = await w.page.server.host.get(CodingToolsStore, {}, context);
					await store.set({ codingTools: pi, disabled: ["bash"] }, context);
					// Override here at Team: the sheet opened on the kind's make form, overriding Pi's.
					await w.probe("add-override", { kind: CodingToolsKind.name, t: pi });
					await switchesShown(w, true, ["bash"]);
					await w.page.browser.click('[data-tools-switch="write"]');
					await w.shows('[data-tools-switch="write"][data-unchecked]');
					await w.page.browser.click("[data-things-make-go]");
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

		if (viewport.phone)
			// Astra, prefill review: the place going quiet while the sheet is open took the form away.
			it(`the make form keeps what it read once its source can't be read any more (${look})`, async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], viewport });
				try {
					const pi = await seeded(w);
					const store = await w.page.server.host.get(CodingToolsStore, {}, context);
					await store.set({ codingTools: pi, disabled: ["bash"] }, context);
					await w.probe("add-override", { kind: CodingToolsKind.name, t: pi });
					await switchesShown(w, true, ["bash"]);
					await w.page.browser.click('[data-tools-switch="write"]');
					await w.shows('[data-tools-switch="write"][data-unchecked]');
					// Team goes quiet: Pi's coding tools are hidden there, so the person reads them no more.
					await w.store((s, ctx) => s.setDefaults({ workspace: w.team, showsThings: false }, ctx));
					// The page's hold of Pi's coding tools is denied now.
					await w.page.browser.wait(
						`document.querySelector('[data-tools-override-source="unavailable"]') !== null`,
					);
					assert.equal(
						await w.page.browser.evaluate(`document.querySelector("[data-tools-switches]") !== null`),
						true,
						"the form kept once its source stopped answering",
					);
					await w.page.browser.click("[data-things-make-go]");
					await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
					const made = await w.page.browser.text("[data-added]");
					assert.deepEqual(
						await stored(w, ids.thing(made, CodingToolsKind)),
						["write", "bash"],
						"made with the switches shown",
					);
					assert.deepEqual(w.page.browser.errors, []);
					assert.deepEqual(w.page.server.errors, []);
				} finally {
					await w.close();
				}
			});
	}
});
