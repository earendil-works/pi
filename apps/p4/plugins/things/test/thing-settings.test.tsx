// A thing's Settings face (`thing-settings.tsx`) on page stand-ins: the face is hidden while its parts load and shows
// whole, at the latest `DRAW_WAIT_MS` after it shows. A face whose row is located only after its other reads answered
// (the thing comes into the place later) still shows: its wait starts with the face (page audit, things.md React 2:
// it stayed hidden for good, its wait never started). The people list (Share's) is not served here, so Share never
// draws and the face shows at its deadline.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { Settings } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";

const pi = ids.workspace("pi");
const plan = ids.thing("plan");
const PLAIN = ids.kind("p4-test.plain");
const TARGET = { kind: "thing", workspace: pi, thing: plan } as const;

/** The thing's face as drawn: absent, hidden while drawing, or shown. */
function face(): "absent" | "drawing" | "shown" {
	const element = document.querySelector("[data-things-thing-settings]");
	if (element === null) return "absent";
	return element.hasAttribute("data-drawing") ? "drawing" : "shown";
}

describe("a thing's Settings face", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, builtIns: ["things"] },
			context,
		);
	});

	afterEach(() => page.close(context));

	it("shows once its row is located after the rest answered", async () => {
		page.render(<Settings target={TARGET} />);
		// Not in the place yet: nothing to locate, no face.
		await waitFor(() => assert.equal(face(), "absent"));
		page.behavior.setThings(pi, [{ thing: plan, kind: PLAIN, name: "Plan", ticks: ["read"] }]);
		await waitFor(() => assert.equal(face(), "shown"));
		assert.deepEqual(page.errors, []);
	});
});
