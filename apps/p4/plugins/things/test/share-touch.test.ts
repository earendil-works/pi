// Share's phone targets (ERNDL-1503 step 3, review round 1: Opus M2): every control a finger presses in Share and its
// sheets is 48 px each way on a phone (page.md). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { pageWorld } from "./page-world.ts";
import { holder, person, press } from "./share-page.ts";

/** Each of `selector`'s elements as `selector WxH`. */
const SIZES = (selector: string) =>
	`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => { const r = e.getBoundingClientRect(); return ${JSON.stringify(selector)} + " " + Math.round(r.width) + "x" + Math.round(r.height); })`;

describe("Share's phone targets (Opus M2)", { skip: BROWSER_SKIP }, () => {
	it("are 48 px each way: names, Why?, role menus, Add people, links' buttons, the sheets' segments and No group", async () => {
		const w = await pageWorld({ as: "admin", viewport: PHONE });
		try {
			await w.person("Kim");
			const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
			const { link } = await w.store((s, c) =>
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
			const measured: string[] = [];
			const measure = async (selector: string) =>
				measured.push(...(await w.page.browser.evaluate<string[]>(SIZES(selector))));
			for (const selector of [
				"[data-things-share-name]",
				"[data-things-why]",
				"[data-things-role-menu]",
				"[data-things-add-people]",
				"[data-things-link-person]",
				"[data-things-link-revoke]",
			])
				await measure(selector);
			await press(w, "[data-things-invite-open]");
			await w.page.browser.settled("[data-sheet-frame]");
			await press(w, `[data-things-pick="${partyKey({ kind: "group", group: crew })}"]`);
			await w.shows("[data-things-invite-group-chosen]");
			for (const selector of [
				"[data-things-invite-role]",
				"[data-things-invite-uses]",
				"[data-things-invite-group] button",
			])
				await measure(selector);
			const small = measured.filter((each) => {
				const [w, h] = each
					.slice(each.lastIndexOf(" ") + 1)
					.split("x")
					.map(Number);
				return w! < 48 || h! < 48;
			});
			assert.deepEqual(small, [], "every target 48 px each way");
		} finally {
			await w.close();
		}
	});
});
