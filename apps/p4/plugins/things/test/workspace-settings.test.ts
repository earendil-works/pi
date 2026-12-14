// A workspace's Settings face groups its rows (`workspace-settings.tsx`, target §20 "Workspace Settings") in a
// browser, at both widths: kinds implementing an interface with a heading are one group under it (the add sheet's
// rule), "Machines N" for This device and boxes of a test machine kind at Pi, folding open in place to all of them a
// step in (each with its kind; no sheet), a pick's ⋯ opening the thing's sheet; one group across places, with the origin
// only on each inherited item. The fold's rules on page stand-ins: `workspace-settings.test.tsx`. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, pageWorld, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { press } from "../../../test/page-tools.ts";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";

/** The widths the face is checked at: a phone and a desktop. */
const PHONE: Viewport = { width: 400, height: 860, phone: true };
const DESKTOP: Viewport = { width: 1300, height: 900, phone: false };

/** The machines' group row. */
const MACHINES = `[data-things-interface-group="${MachineV1.name}"]`;

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a workspace's Settings groups by interface (${form})`, { skip: BROWSER_SKIP }, () => {
		it("shows This device and two boxes as Machines 3, folding open to all three; one box below joins the group", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/box-machine"],
			});
			try {
				for (const name of ["Box A", "Box B"]) await w.thing(name, { kind: EditBox.name, workspace: w.pi });

				await w.probe("settings", { w: w.pi });
				await w.shows(`[data-things-list] ${MACHINES}`);
				assert.equal(
					await w.page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(MACHINES)}).innerText`),
					"Machines\n3",
					"one group for the interface: its heading as is, the count as the row's value",
				);
				assert.ok(await w.gone(`[data-things-kind-group="${EditBox.name}"]`), "no group of the kind of its own");
				await w.page.browser.screenshot(`${SHOTS}/settings-machines-${viewport.width}.png`);
				await press(w, MACHINES);
				await w.shows(`[data-things-list] [data-things-kind-item]`);
				assert.equal(
					await w.page.browser.evaluate<number>(`document.querySelectorAll("[data-things-kind-item]").length`),
					3,
					"the fold holds every machine",
				);
				assert.equal(
					await w.page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(MACHINES)}).innerText`),
					"Machines",
					"open, the group's row drops its count",
				);
				assert.ok(
					await w.page.browser.evaluate<boolean>(`document.querySelector("[data-sheet-close]") === null`),
					"in place: no sheet",
				);
				assert.ok(
					await w.page.browser.evaluate<boolean>(
						`(() => { const pad = (e) => parseFloat(getComputedStyle(e).paddingInlineStart); return pad(document.querySelector("[data-things-kind-item]")) > pad(document.querySelector(${JSON.stringify(MACHINES)})); })()`,
					),
					"its things a step in",
				);
				// Each row once: This device's kind is "This device", its name too, so no kind at its end.
				const items = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-kind-item]")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`,
				);
				assert.ok(
					items.includes("This device"),
					`a name that is its kind's title shows once: ${JSON.stringify(items)}`,
				);
				await w.page.browser.screenshot(`${SHOTS}/settings-machines-open-${viewport.width}.png`);
				// A shared origin still belongs on each thing, not the group.
				await w.thing("Aardvark", { kind: NotesKind.name });
				await w.probe("settings", { w: w.team });
				const group = `document.querySelector('${MACHINES}')`;
				await w.page.browser.wait(`${group}?.innerText === "Machines\\n3"`);
				const names = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-list] button:not([data-things-new-here]):not([data-things-row-more])")].map(row => row.innerText.split("\\n")[0].split(" (from ")[0])`,
				);
				assert.equal(names[0], "Aardvark", "sort by the notebook's name, not its kind");
				assert.deepEqual(
					names,
					[...names].sort((a, b) => a.localeCompare(b)),
				);
				await w.shows("[data-things-private]");
				await w.shows("[data-things-share-row]");
				assert.equal(
					await w.page.browser.evaluate(
						`getComputedStyle(document.querySelector('[data-things-share]')).borderBlockStartWidth`,
					),
					"0px",
					"Private already draws the divider",
				);
				await w.page.browser.screenshot(`${SHOTS}/settings-machines-team-${viewport.width}.png`);
				await press(w, MACHINES);
				await w.page.browser.settled(`[data-things-list] [data-things-kind-item]`);
				const inherited = `[data-things-kind-item] [data-things-from="${w.pi}"]`;
				assert.deepEqual(
					await w.page.browser.evaluate(`[...document.querySelectorAll('${inherited}')].map(e => e.textContent)`),
					Array(3).fill("(from Global)"),
				);
				const local = await w.thing("Team box", { kind: EditBox.name });
				await w.shows(`[data-things-kind-item="${local}"]`);
				assert.ok(await w.gone(`[data-things-kind-item="${local}"] [data-things-from]`));
				await w.page.browser.screenshot(`${SHOTS}/settings-machines-mixed-${viewport.width}.png`);
				await press(w, `[data-things-kind-item]:has([data-things-from="${w.pi}"]) ~ [data-things-row-more]`);
				await w.shows("[data-things-thing-sheet] [data-things-row-hide]");
				assert.match(await w.page.browser.text("[data-things-thing-sheet]"), /from Global/);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
