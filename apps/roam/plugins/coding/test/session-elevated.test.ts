// The agents' elevations on the coding app's screens (`session-elevated.tsx`, `rail-access.tsx`; target §11
// "Elevations"), at the phone's width (400 px) and a desktop's (1300 px), on the coding world (Pi > p3 > Deploy fix)
// read by its owner: Deploy fix's agents elevated at p3 (until taken back) and at Pi (until a time). The dock shows a
// bolt and 2 beside Share; its list (a popover on a desktop, a sheet on a phone) names each place, who gave it and
// until when; Take back on p3 takes that one back (the count follows), and the rail's bolt on Deploy fix follows too.
// In a component test: `session-elevated.component.test.tsx`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { epochNow, epochPlus, NO_TIME, sessionOf } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { codingWorld } from "../../../test/coding-world.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";

/** The looks: a phone's width and a desktop's. */
const LOOKS: readonly { readonly name: string; readonly viewport: Viewport; readonly phone: boolean }[] = [
	{ name: "400", viewport: PHONE, phone: true },
	{ name: "1300", viewport: DESKTOP, phone: false },
];

/** Once the composer shows in the session's dock. */
const COMPOSER = `document.querySelector("[data-coding-session] [data-main-foot] [data-composer]") !== null`;

for (const { name, viewport, phone } of LOOKS) {
	describe(`the agents' elevations at ${name} px`, { skip: BROWSER_SKIP }, () => {
		it("shows them in the dock and on the rail, and takes one back", async () => {
			const w = await codingWorld(viewport, "light", "owner");
			try {
				const { browser } = w.page;
				const agents = { kind: "agent", session: sessionOf(w.deployFix) } as const;
				await w.store(async (store, ctx) => {
					await store.elevate({ workspace: w.p3, party: agents, until: NO_TIME, by: BY }, ctx);
					const until = epochPlus(epochNow(), 3_600_000);
					await store.elevate({ workspace: w.pi, party: agents, until, by: BY }, ctx);
				});
				await browser.call("Emulation.setEmulatedMedia", {
					features: [{ name: "prefers-reduced-motion", value: "reduce" }],
				});
				await w.page.open(pathTo([w.pi, w.p3, w.deployFix]));
				await browser.wait(COMPOSER);
				await browser.wait(`document.querySelector("[data-coding-elevated]")?.dataset.codingElevated === "2"`);
				assert.equal(
					await browser.evaluate(`document.querySelector("[data-coding-elevated]").getAttribute("aria-label")`),
					"The agents are Admin at 2 places",
				);
				await browser.settled("[data-coding-session]");
				await browser.screenshot(join(SHOTS, `elevated-dock-${name}.png`));
				await browser.click("[data-coding-elevated]");
				await browser.wait(
					phone
						? `document.querySelector("[data-sheet-frame] [data-coding-elevated-list]") !== null`
						: `document.querySelector("[data-coding-elevated-popup] [data-coding-elevated-list]") !== null`,
				);
				const rows = await browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-coding-elevated-row]")].map((row) => row.textContent)`,
				);
				assert.equal(rows.length, 2);
				assert.match(rows.find((row) => row.startsWith("p3"))!, /until taken back/i, "p3 until taken back");
				assert.match(rows.find((row) => !row.startsWith("p3"))!, /until /i, "Pi until its end");
				await browser.settled(phone ? "[data-sheet-frame]" : "[data-coding-elevated-popup]");
				await browser.screenshot(join(SHOTS, `elevated-list-${name}.png`));
				await browser.click(`[data-coding-elevated-take-back="${w.p3}"]`);
				await browser.wait(`document.querySelectorAll("[data-coding-elevated-row]").length === 1`);
				if (phone) await browser.back();
				else
					for (const type of ["keyDown", "keyUp"])
						await browser.call("Input.dispatchKeyEvent", {
							type,
							key: "Escape",
							code: "Escape",
							windowsVirtualKeyCode: 27,
						});
				await browser.wait(`document.querySelector("[data-coding-elevated]")?.dataset.codingElevated === "1"`);
				// The rail: on a phone in its drawer.
				if (phone) {
					await browser.click("[data-coding-rail-open]");
					await browser.settled("[data-coding-drawer]");
				}
				// The mark stands beside the row's link, in its row (session-access.test.ts reads it so too).
				const mark = `document.querySelector('[data-coding-row="${w.deployFix}"]').parentElement.querySelector("[data-coding-access]")`;
				await browser.wait(`${mark}?.dataset.codingAccessElevated === "1"`);
				assert.equal(
					await browser.evaluate(`${mark}.getAttribute("aria-label")`),
					"The agents are Admin at 1 place · Private",
				);
				await browser.settled("[data-coding-row]");
				await browser.screenshot(join(SHOTS, `elevated-rail-${name}.png`));
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
