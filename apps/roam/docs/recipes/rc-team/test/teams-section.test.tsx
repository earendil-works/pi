// The team plugin's group in the coding rail (`coding.tsx`, `TEAMS_SECTION`) on page stand-ins, over a level source the
// test answers: the root's level refused says so (the host's words, else the base's `NotAvailable`), and failed says
// its words, never an empty group that looks like no teams. Run with `node --import @earendil-works/pi-roam/v1/testing/page
// --test ./test/teams-section.test.tsx` (the `.tsx`: page stand-ins' tests).
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import type { HeldLevel, LevelAnswer, LevelSource, RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { TEAMS_SECTION } from "../coding.tsx";

const pi = ids.workspace("pi");

/**
 * A rail whose root level answers `level`. Casts: a refused or failed level draws no row, so the section reads only the
 * source's `useLevel` and the root's path, and a whole rail model would be built for nothing.
 */
function railAnswering(level: LevelAnswer<HeldLevel>): RailModel {
	const source = { useLevel: () => level } as Partial<LevelSource> as LevelSource;
	return { rootPath: [pi], source } as Partial<RailModel> as RailModel;
}

/** The group's text as drawn. */
const drawn = () => document.querySelector("[data-teams]")?.textContent ?? "";

let page: PageStandIns;
beforeEach(async () => {
	page = await pageStandIns({ builtIns: ["things", "transcript", "mentions", "preferences"] }, context);
});
afterEach(() => page.close(context));

/** Draws the group over a root level answering `level`. */
function teams(level: LevelAnswer<HeldLevel>): void {
	page.render(
		<div data-teams="">
			<TEAMS_SECTION.component model={railAnswering(level)} root={pi} />
		</div>,
	);
}

it("says the root's level is not available when it is refused: the base's Not available", async () => {
	teams({ kind: "unavailable", why: undefined });
	await waitFor(() => assert.ok(document.querySelector("[data-teams] [data-things-not-available]") !== null));
	assert.deepEqual(page.errors, []);
});

it("says a refused root level in the host's words where it gave some", async () => {
	teams({ kind: "unavailable", why: "Pi is gone." });
	await waitFor(() => assert.notEqual(drawn(), ""));
	assert.equal(drawn(), "Pi is gone.", "the host's words");
	assert.ok(document.querySelector("[data-teams] [data-things-not-available]") === null);
	assert.deepEqual(page.errors, []);
});

it("says a failed root level's words", async () => {
	teams({ kind: "failed", error: "The server couldn't read Pi." });
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-teams] [data-error-line]")?.textContent,
			"The server couldn't read Pi.",
		),
	);
	assert.deepEqual(page.errors, []);
});
