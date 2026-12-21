// A fixed thing's Settings (target §8 "Things a workspace is made with") on page stand-ins (`things-stand-ins.tsx`: the
// things probe; the fixed things' fixtures, `test/plugins/fixed-probe`), at both widths: its face with Rename and no
// Move or Delete though linked only there, the line saying why right under its head (no Manage heading) worded by its
// workspace kind (or the things layer's); its row's sheet on the workspace's face saying the same, with no Move or
// Delete. In a browser (`settings-fixed.test.ts`): one run of the line never showing the generic words first, and the
// rows nobody is let in on (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KindName, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { BadgeKind, Bare, Crew } from "../../../test/plugins/fixed-probe/contract.ts";
import fixedProbe from "../../../test/plugins/fixed-probe/web.tsx";
import { FACE } from "./share-page.ts";
import { PI, thingsProbe } from "./things-stand-ins.tsx";

const crew = ids.workspace("crew");
const bare = ids.workspace("bare");
const crewBadge = ids.thing("crew-badge", BadgeKind);
const bareBadge = ids.thing("bare-badge", BadgeKind);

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

/** A workspace of `kind` in Pi, an Editor's ticks there (Rename, Move, Hide), with its fixed badge, used. */
function made(workspace: WorkspaceId, kind: KindName, name: string, badge: typeof crewBadge) {
	return {
		workspace,
		kind,
		name,
		ticks: ["rename", "move", "hide"] as const,
		things: [{ thing: badge, kind: BadgeKind.name, name: "Badge", ticks: ["use"], fixed: true }],
	};
}

/** The probe's `probe` page at `w` with `params`, on Pi > Crew and Bare; the case's page before it closed first. */
async function probe(
	name: string,
	w: WorkspaceId,
	params: Readonly<Record<string, string>>,
	viewport: typeof PHONE,
): Promise<PageStandIns> {
	await closed();
	page = await thingsProbe(name, params, {
		w,
		tree: {
			workspace: PI,
			kind: ids.kind("pi.things.pi"),
			name: "Root",
			children: [made(crew, Crew.name, "Crew", crewBadge), made(bare, Bare.name, "Bare", bareBadge)],
		},
		kinds: [BadgeKind],
		workspaceKinds: [Crew, Bare],
		facets: [{ name: "fixed-probe", facet: fixedProbe }],
		answers: () => null,
		viewport,
	});
	return page;
}

/** The fixed line's words. */
const line = () => document.querySelector("[data-things-fixed-line]")?.textContent ?? "";

describe("a fixed thing's Settings on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`has Rename and no Move or Delete, its line worded by its workspace kind, its row's sheet saying it (${form})`, async () => {
			await probe("settings-thing", crew, { t: crewBadge }, viewport);
			await present("[data-things-head] [data-things-rename-open]");
			await waitFor(() =>
				assert.equal(line(), "Part of this crew: it can't be removed or moved.", "worded by the crew"),
			);
			for (const absent of ["[data-things-delete]", "[data-things-move-open]", "[data-things-manage]"])
				assert.ok(document.querySelector(absent) === null, `no ${absent}`);
			// The line right under the head, no Manage heading over it.
			assert.ok(
				document.querySelector("[data-things-head]")?.nextElementSibling?.hasAttribute("data-things-fixed-line"),
				"the 🔒 line right under the head",
			);
			assert.doesNotMatch(
				document.querySelector("[data-things-thing-settings]")?.textContent ?? "",
				/Manage/,
				"no Manage heading",
			);
			// Its row's sheet (its ⋯'s) on the workspace's face: no Move or Delete, the same line saying why.
			await probe("settings", crew, {}, viewport);
			const sheet = `[data-things-thing-sheet="${crewBadge}"]`;
			await page!.user.click(await present(`${FACE} [data-things-row-more="${crewBadge}"]`));
			await present(`${sheet} [data-things-row-rename="${crewBadge}"]`);
			for (const absent of ["[data-things-row-move]", "[data-things-row-delete]"])
				assert.ok(document.querySelector(`${sheet} ${absent}`) === null, `the sheet holds no ${absent}`);
			assert.match(
				document.querySelector(sheet)?.textContent ?? "",
				/Part of this crew: it can't be removed or moved\./,
				"the sheet's line, worded by the crew",
			);
			// A workspace kind that words no line: the things layer's.
			await probe("settings-thing", bare, { t: bareBadge }, viewport);
			await waitFor(() =>
				assert.equal(line(), "Part of this workspace: it can't be removed or moved.", "the things layer's words"),
			);
		});
	}
});
