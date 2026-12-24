// A thing row's sheet (its ⋯'s) on a place's Settings face (`thing-row-sheet.tsx`, target §18, §20) for an `override`
// kind's thing from above, in a page (`things-page.tsx`: the things probe) at the desktop's width, the
// prompt plugin's real page facet saying its kind's words: its note says what Disable here means (AGENTS.md files:
// none read here and below; things-decisions 235); Disable here hides it at Team, which the things layer answers by
// listing it under Disabled here (1); Enable there shows it at Team again; its own Settings face has Override here and
// the Hide switch. In a browser (`thing-row-sheet.test.ts`): the phone's run, the switch stored (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { waitFor } from "@testing-library/dom";
import { present, thingsPage } from "./things-page.tsx";

/** The probe `probe` at Team, its reader an Editor there, on Pi's AGENTS.md files. */
const opened = (probe: string) =>
	thingsPage(
		// The registries the prompt plugin contributes to: the mentions', the composer's (and the transcript's, the
		// preferences').
		{ builtIns: ["prompt", "mentions", "transcript", "preferences"] },
		async ({ pi, things }) => {
			// Each Pi is made with them.
			const { thing: files } = (await things.placesIn(pi)).find(({ kind }) => kind === AgentsFilesKind.name)!;
			return { probe, params: { t: files }, files };
		},
	);

// Mario, 2026-12-08 (things-decisions 235): an override kind's thing from above can be hidden; its sheet says what that
// means in the kind's words.
describe("an override thing's row sheet from above (desktop)", () => {
	it("says what hiding it means in its kind's words, hides it, and Show brings it back", async () => {
		const { page, files } = await opened("settings");
		await page.user.click(await present(`[data-things-row-more="${files}"]`));
		await present(`[data-things-thing-sheet="${files}"] [data-things-row-hide]`);
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-things-thing-sheet]")
					?.textContent?.includes("Disabled here: no AGENTS.md files are read here and below."),
				"the kind's words",
			),
		);
		await page.user.click(await present("[data-things-row-hide]"));
		await present('[data-things-hidden-here="1"]');
		await page.user.click(await present("[data-things-hidden-open]"));
		await page.user.click(await present(`[data-things-show="${files}"]`));
		await waitFor(() => assert.ok(document.querySelector("[data-things-hidden-here]") === null, "none disabled"));
		await present(`[data-things-row="${files}"]`);
		assert.deepEqual(
			page.calls.log.map(({ method, params, args }) => ({ method, params, args })),
			[
				{ method: "hideThing", params: { workspace: page.team }, args: [{ thing: files, shown: false }] },
				{ method: "hideThing", params: { workspace: page.team }, args: [{ thing: files, shown: true }] },
			],
			"hidden at Team, then shown",
		);
	});

	it("has Override here and the Hide switch on its own Settings face from Team", async () => {
		const { files } = await opened("settings-thing");
		await present("[data-things-override]");
		await present(`[data-things-hide="${files}"]`);
	});
});
