// The coding app (`coding-app.tsx`) drawing the address on page stand-ins, with the chrome's, the things' and the
// coding plugin's real page facets: a subagent's conversation (`~c/<conversation>`) named on a focus that is no session
// (a project) falls back to the main area in place, so the project's own view moves again (page audit round 2, coding
// D5: it drew the hosted view with an empty piece whose every move was refused). At home with Pi refused, the app says
// "Not available" (D2: it drew nothing).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids, targetPath } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/p4/v1/testing/page";
import { homePath, PageView, usePageView } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { CodingApp, Project } from "../contract.ts";

const pi = ids.workspace("pi");
const p3 = ids.workspace("p3");
const APP = { kind: "app", app: CodingApp } as const;

/** Pi > p3, a project the reader is present in. */
const TREE: StandInPlace = {
	workspace: pi,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [{ workspace: p3, kind: Project.name, name: "p3" }],
};

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The page drawing the address, as the page root does. */
function Page() {
	return <PageView page={usePageView()} />;
}

describe("the coding app's address", () => {
	it("replaces a conversation named on a focus that is no session with the main area, in place", async () => {
		const project = targetPath([pi, p3], { kind: "workspace", workspace: p3 }, APP);
		const stray = targetPath([pi, p3], { kind: "workspace", workspace: p3 }, APP, ["~c", "7"]);
		page = await pageStandIns(
			{
				tree: TREE,
				builtIns: ["chrome", "coding", "preferences", "things"],
				address: stray,
				viewport: DESKTOP,
				allowWarnings: "the project's own view and the rail hold what this case doesn't look at",
			},
			context,
		);
		page.render(<Page />);
		await waitFor(() => assert.equal(page!.history.url, project));
		assert.deepEqual(
			page.log.moves.filter((move) => move.kind !== "replace" || move.to !== stray).map((move) => move.kind),
			["replace"],
			"one replace, no step",
		);
	});

	it("says Not available at home when Pi is refused, never a blank screen", async () => {
		page = await pageStandIns(
			{
				tree: { ...TREE, ticks: "none" },
				builtIns: ["chrome", "coding", "preferences", "things"],
				address: homePath([], APP),
				viewport: DESKTOP,
				allowWarnings: "the chrome holds what this case doesn't look at",
			},
			context,
		);
		page.render(<Page />);
		await waitFor(() =>
			assert.ok(page!.screen.queryByText("Not available") !== null, "the app says the place is not available"),
		);
	});
});
