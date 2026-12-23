// The team plugin's group in the coding rail (`coding.tsx`, `TEAMS_SECTION`) in a page of a real browser, over a level
// source the test answers: the root's level refused says so (the host's words, else the base's `NotAvailable`), and failed
// says its words, never an empty group that looks like no teams. Run with
// `node --import @earendil-works/pi-roam/v1/testing/register --test ./test/teams-section.test.tsx`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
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

/** Draws the group over a root level answering `level`. */
async function teams(level: LevelAnswer<HeldLevel>): Promise<void> {
	const page = await componentPage();
	page.render(
		<div data-teams="">
			<TEAMS_SECTION.component model={railAnswering(level)} root={pi} />
		</div>,
	);
}

it("says the root's level is not available when it is refused: the base's Not available", async () => {
	await teams({ kind: "unavailable", why: undefined });
	await waitFor(() => assert.ok(document.querySelector("[data-teams] [data-things-not-available]") !== null));
});

it("says a refused root level in the host's words where it gave some", async () => {
	await teams({ kind: "unavailable", why: "Pi is gone." });
	await waitFor(() => assert.notEqual(drawn(), ""));
	assert.equal(drawn(), "Pi is gone.", "the host's words");
	assert.ok(document.querySelector("[data-teams] [data-things-not-available]") === null);
});

it("says a failed root level's words", async () => {
	await teams({ kind: "failed", error: "The server couldn't read Pi." });
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-teams] [data-error-line]")?.textContent,
			"The server couldn't read Pi.",
		),
	);
});
