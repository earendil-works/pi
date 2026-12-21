// Where something comes from (`from-label.tsx`) on page stand-ins (`things-stand-ins.tsx`: the things probe): "set
// here" for none, "from <name>" for a workspace above on the reader's own path (its hold's name, Pi's as Global), and
// "inherited" for an id the reader may not hold (no name reaches the page). In a browser (`from-label.test.ts`): the
// label on every page (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const elsewhere = ids.workspace("elsewhere");

/** Pi > Team, where the reader is, and Elsewhere, a private place she is nowhere in. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	children: [
		{ workspace: TEAM, kind: PLACE, name: "Team" },
		{ workspace: elsewhere, kind: PLACE, name: "Elsewhere", private: true, ticks: "none" },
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

describe("FromLabel on stand-ins", () => {
	for (const [params, marker, text] of [
		[{}, "here", "set here"],
		[{ from: TEAM }, "above", "from Team"],
		[{ from: PI }, "above", "from Global"],
		[{ from: elsewhere }, "above", "inherited"],
	] as const)
		it(`says ${text}${"from" in params ? ` for ${params.from}` : ""}`, async () => {
			page = await thingsProbe("from", params, { tree: TREE });
			await waitFor(() => assert.equal(document.querySelector(`[data-things-from="${marker}"]`)?.textContent, text));
		});
});
