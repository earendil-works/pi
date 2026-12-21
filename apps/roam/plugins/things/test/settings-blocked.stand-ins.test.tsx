// A thing device policy holds back (target §4, "Device policy") on page stand-ins (`things-stand-ins.tsx`: the things
// probe; the fixed probe's badge kind as a kind with a page), at both widths: a manager isn't let in on it, so its
// Settings face is the bare one, its line saying why (not allowed by device policy, being checked, not applied here),
// and its row on Pi's face offers Delete. The phone sheet repeats the reason beside the action.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ManagedRow } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { BadgeKind } from "../../../test/plugins/fixed-probe/contract.ts";
import fixedProbe from "../../../test/plugins/fixed-probe/web.tsx";
import { FACE } from "./share-page.ts";
import { PI, thingsProbe } from "./things-stand-ins.tsx";

const blocked = ids.thing("blocked", BadgeKind);

let page: PageStandIns | undefined;

afterEach(() => closed());

/** Closes the case's page once it reported no error. */
async function closed(): Promise<void> {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/**
 * The probe's `probe` page at Pi with `params`: Pi with an Editor's ticks (Rename, Move, Hide) and a badge device policy
 * holds back by `block` (the reader not let in on it).
 */
async function probe(
	name: string,
	params: Readonly<Record<string, string>>,
	block: NonNullable<ManagedRow["blocked"]>,
	viewport: typeof PHONE,
): Promise<PageStandIns> {
	await closed();
	page = await thingsProbe(name, params, {
		w: PI,
		tree: {
			workspace: PI,
			kind: ids.kind("pi.things.pi"),
			name: "Root",
			ticks: ["rename", "move", "hide"],
			things: [{ thing: blocked, kind: BadgeKind.name, name: "Docs", blocked: block }],
		},
		kinds: [BadgeKind],
		facets: [{ name: "fixed-probe", facet: fixedProbe }],
		answers: () => null,
		viewport,
	});
	return page;
}

/** The blocked line: its reason and words. */
const line = () => {
	const found = document.querySelector("[data-things-blocked-line]");
	return found === null
		? undefined
		: { reason: found.getAttribute("data-things-blocked-line"), text: found.textContent };
};

describe("a blocked thing on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`says on its Settings face why device policy holds it back (${form})`, async () => {
			await probe("settings-thing", { t: blocked }, { reason: "notAllowed", by: "admin" }, viewport);
			await waitFor(() => assert.deepEqual(line(), { reason: "notAllowed", text: "Not allowed by device policy" }));
			await probe("settings-thing", { t: blocked }, { reason: "checking" }, viewport);
			await waitFor(() => assert.deepEqual(line(), { reason: "checking", text: "Being checked" }));
			await probe("settings-thing", { t: blocked }, { reason: "locked", by: "admin" }, viewport);
			await waitFor(() =>
				assert.deepEqual(line(), { reason: "locked", text: "Not applied here: set by device policy" }),
			);
		});

		it(`offers Delete on the row and explains the organization's policy (${form})`, async () => {
			const block = { reason: "notAllowed", by: "organization" } as const;
			await probe("settings", {}, block, viewport);
			// Its kind's one thing: its row stands alone on Pi's face, no group to unfold.
			const actions = viewport.phone
				? `[data-things-thing-sheet="${blocked}"]`
				: `[data-things-row-menu="${blocked}"]`;
			await page!.user.click(await present(`${FACE} [data-things-row-more="${blocked}"]`));
			await present(`${actions} [data-things-row-delete="${blocked}"]`);
			if (!viewport.phone) {
				assert.equal(document.querySelector(actions)?.textContent, "Delete", "only the action in the menu");
				await probe("settings-thing", { t: blocked }, block, viewport);
			}
			const note = await present(viewport.phone ? actions : '[data-things-manage-note="blocked"]');
			assert.match(note.textContent ?? "", /Not allowed by your organization's policy/);
		});
	}
});
