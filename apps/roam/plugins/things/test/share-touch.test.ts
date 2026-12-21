// Share's phone targets (ERNDL-1503 step 3, review round 1: Opus M2): every row a finger presses in Share and its
// sheets is a phone's row, 48 px high and the sheet's width at least 48: the parties' rows, Private's row, the open
// links; a party's sheet (Open, Role, removal); a link's sheet (the people who came, Revoke); the invite sheet's rows
// and its group's choices. The Role dropdown uses Elanor's own targets.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { closeParty, holder, openParty, person } from "./share-page.ts";

/** The row of each of `selector`'s elements (its list item's first child: what a press lands on) as `selector WxH`. */
const SIZES = (selector: string) =>
	`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => { const r = (e.closest("li")?.firstElementChild ?? e).getBoundingClientRect(); return ${JSON.stringify(selector)} + " " + Math.round(r.width) + "x" + Math.round(r.height); })`;

/** A phone's touch target, each way (`--semantic-dimension-size-x-large`). */
const TARGET = 48;

describe("Share's phone targets (Opus M2)", { skip: BROWSER_SKIP }, () => {
	it("keep 48 px rows in Share and its sheets, and 32 px targets in the Role dropdown", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport: PHONE });
		try {
			const kim = partyKey(person(await w.person("Kim")));
			const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
			const { link, invite } = await w.store((s, c) =>
				s.createInvite(
					{
						workspace: w.team,
						role: "viewer",
						uses: "unlimited",
						by: person(w.page.as.person),
					},
					c,
				),
			);
			await w.store((s, c) => s.redeemInvite({ link, name: "Ben" }, c));
			await w.probe("share");
			await holder(w);
			await w.shows(`[data-things-link="${invite}"]`);
			const measured: string[] = [];
			const measure = async (...selectors: string[]) => {
				for (const selector of selectors) {
					const sizes = await w.page.browser.evaluate<string[]>(SIZES(selector));
					assert.notDeepEqual(sizes, [], `${selector} drawn`);
					measured.push(...sizes);
				}
			};
			await measure("[data-things-share-row]", "[data-things-private]", "[data-things-link]");
			// A party's sheet and its Role's choices (the current one picked again).
			await openParty(w, kim);
			await measure(
				`[data-things-party-open="${kim}"]`,
				`[data-things-party-role="${kim}"]`,
				`[data-things-party-remove="${kim}"]`,
			);
			const trigger = `[data-things-party-role="${kim}"] [role="combobox"]`;
			await press(w, trigger);
			const chosen = '[data-open] [data-pick-option][aria-selected="true"]';
			const { browser } = w.page;
			await browser.settled(chosen);
			// The popup scales in. The option can already receive a press before it reaches its layout height.
			await browser.wait(
				`(() => { const option = document.querySelector('${chosen}'); return option && option.getBoundingClientRect().height === option.offsetHeight; })()`,
			);
			assert.ok(await w.gone("[data-pick-sheet]"));
			for (const target of [trigger, chosen]) {
				const { width, height } = await browser.box(target);
				assert.ok(width >= 32 && height >= 32, `${target} at least 32 px each way`);
			}
			await press(w, chosen);
			await browser.wait(`document.activeElement?.matches('${trigger}[aria-expanded="false"]')`);
			await closeParty(w, kim);
			// A link's sheet.
			const sheet = `[data-things-link-sheet="${invite}"]`;
			await press(w, `[data-things-link="${invite}"]`);
			await w.page.browser.settled(sheet);
			// The link's uses can arrive after the sheet itself settles.
			await w.shows(`${sheet} [data-things-link-person]`);
			await measure(
				`${sheet} [data-things-link-show]`,
				`${sheet} [data-things-link-person]`,
				`${sheet} [data-things-link-revoke]`,
			);
			await w.page.browser.escape();
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(sheet)}) === null`);
			// The invite sheet, its Options unfolded, and its group's choices.
			await press(w, "[data-things-invite-open]");
			await w.page.browser.settled("[data-things-invite]");
			await measure("[data-things-invite-options]");
			await press(w, '[data-things-invite-options="folded"]');
			await measure(
				"[data-things-invite-note]",
				"[data-things-invite-role]",
				"[data-things-invite-uses]",
				"[data-things-invite-valid]",
				"[data-things-invite-group]",
			);
			await press(w, "[data-things-invite-group]");
			await w.page.browser.settled(`[data-things-pick-sheet="group"]`);
			await measure(`[data-things-pick-sheet="group"] [data-things-pick]`);
			await press(w, `[data-things-pick-sheet="group"] [data-things-pick="${crew}"]`);
			await w.page.browser.wait(`document.querySelector('[data-things-invite-group="${crew}"]') !== null`);
			const small = measured.filter((each) => {
				const [width, height] = each
					.slice(each.lastIndexOf(" ") + 1)
					.split("x")
					.map(Number);
				return width! < TARGET || height! < TARGET;
			});
			assert.deepEqual(small, [], `every target ${TARGET} px each way`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
