// The Plugins chip (`plugins-chip.tsx`) on page stand-ins (`chrome-stand-ins.tsx`'s frame, no app registered; the
// browser's `plugins-chip.test.ts`, ERNDL-1768): a person who isn't an owner is shown no chip and never holds
// `pi.control.plugins`, the page decided (the account shown) all the same.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PI, Root } from "./chrome-stand-ins.tsx";

let page: PageStandIns | undefined;
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

describe("the Plugins chip on stand-ins", () => {
	it("is not shown to a person who isn't an owner, who never holds pi.control.plugins", async () => {
		page = await pageStandIns(
			{
				as: { person: ids.person("kim"), name: "Kim" },
				tree: { workspace: PI, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["chrome", "things", "layout", "preferences"],
				address: "/",
			},
			context,
		);
		page.render(<Root />);
		await waitFor(() => assert.ok(document.querySelector("[data-account-menu]") !== null, "the account shown"));
		await waitFor(() => assert.ok(document.querySelector("[data-note='nothingToShow']") !== null, "home"));
		assert.ok(document.querySelector("[data-plugins-chip]") === null, "no chip");
		// Me is in (the account menu shows): the page decided, and asked for no pi.control.plugins.
		assert.deepEqual(
			page.frames.holds().filter(({ contract }) => contract === "pi.control.plugins"),
			[],
			"pi.control.plugins never held",
		);
	});
});
