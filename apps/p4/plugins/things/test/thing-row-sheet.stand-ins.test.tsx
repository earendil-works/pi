// A thing row's sheet (its ⋯'s) on a place's Settings face (`thing-row-sheet.tsx`, target §18, §20) for an `override`
// kind's thing from above, on page stand-ins (`things-stand-ins.tsx`: the things probe) at the desktop's width, the
// prompt plugin's real page facet saying its kind's words: its note says what Disable here means (AGENTS.md files:
// none read here and below; things-decisions 235); Disable here hides it at Team, which the things layer answers by
// listing it under Disabled here (1); Enable there shows it at Team again; its own Settings face has Override here and
// the Hide switch. In a browser (`thing-row-sheet.test.ts`): the phone's run, the switch stored (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { AgentsFilesKind } from "@earendil-works/p4/v1/prompt";
import { ids } from "@earendil-works/p4/v1/testing";
import type { PageStandIns, StandInPlace, StandInThing } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const files = ids.thing("files", AgentsFilesKind);

/** Pi's AGENTS.md files, hidden at Team or not. */
const filesIn = (hidden: boolean): StandInThing => ({
	thing: files,
	kind: AgentsFilesKind.name,
	name: "AGENTS.md files",
	ticks: ["read"],
	hidden,
});

/** Pi with its AGENTS.md files > Team, where the reader may hide things and make AGENTS.md files. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	things: [filesIn(false)],
	children: [
		{
			workspace: TEAM,
			kind: PLACE,
			name: "Team",
			ticks: ["move", "rename", "hide"],
			makes: [AgentsFilesKind.name],
		},
	],
};

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The probe `probe` at Team with `params`, the prompt plugin's page facet loaded; Hide answered as the store does. */
async function opened(probe: string, params: Readonly<Record<string, string>>): Promise<PageStandIns> {
	page = await thingsProbe(probe, params, {
		tree: TREE,
		kinds: [AgentsFilesKind],
		// The registries the prompt plugin contributes to: the mentions', the composer's (and the transcript's, the
		// preferences').
		builtIns: ["prompt", "mentions", "transcript", "preferences"],
		answers: ({ method, args }) => {
			if (method !== "hideThing") return undefined;
			page!.behavior.setThings(PI, [filesIn(!(args as { readonly shown: boolean }).shown)]);
			return null;
		},
	});
	return page;
}

// Mario, 2026-12-08 (things-decisions 235): an override kind's thing from above can be hidden; its sheet says what that
// means in the kind's words.
describe("an override thing's row sheet from above, on stand-ins (desktop)", () => {
	it("says what hiding it means in its kind's words, hides it, and Show brings it back", async () => {
		await opened("settings", {});
		await page!.user.click(await present(`[data-things-row-more="${files}"]`));
		await present(`[data-things-thing-sheet="${files}"] [data-things-row-hide]`);
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-things-thing-sheet]")
					?.textContent?.includes(
						"If you disable this setting, agents here and below won’t read AGENTS.md files.",
					),
				"the kind's words",
			),
		);
		await page!.user.click(await present("[data-things-row-hide]"));
		await present('[data-things-hidden-here="1"]');
		await page!.user.click(await present("[data-things-hidden-open]"));
		await page!.user.click(await present(`[data-things-show="${files}"]`));
		await waitFor(() => assert.ok(document.querySelector("[data-things-hidden-here]") === null, "none disabled"));
		await present(`[data-things-row="${files}"]`);
		assert.deepEqual(
			page!.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{ method: "hideThing", params: { workspace: TEAM }, args: { thing: files, shown: false } },
				{ method: "hideThing", params: { workspace: TEAM }, args: { thing: files, shown: true } },
			],
			"hidden at Team, then shown",
		);
	});

	it("has Override here and the Hide switch on its own Settings face from Team", async () => {
		await opened("settings-thing", { t: files });
		await present("[data-things-override]");
		await present(`[data-things-hide="${files}"]`);
	});
});
