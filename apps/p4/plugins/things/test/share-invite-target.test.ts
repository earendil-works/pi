// A thing's Invite in Share (`invite-dialog.tsx`; ERNDL-1503 step 3), in a browser at a phone's width: a thing shared
// without being let in on is its own Invite's target, by name, as the World lists it. On page stand-ins
// (`share-invite-target.stand-ins.test.tsx`): the desktop's run of that, the preview held for that thing alone (none
// while the targets load), and a chosen target that leaves the list never the whole place in its stead. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { press } from "../../../test/page-tools.ts";
import { holder } from "./share-page.ts";

/** The invite sheet's To choices (`PickSheet`). */
const TARGETS = `[data-things-pick-sheet="target"]`;

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a thing's Invite in Share (${form})`, { skip: BROWSER_SKIP }, () => {
		// Astra, step 3 round 2 (item 29): a thing shared without being let in on is its own Invite's target, named.
		// The desktop's run: `share-invite-target.stand-ins.test.tsx`.
		if (viewport.phone)
			it("offers a Share-only thing as the target of its own Invite, by name", async () => {
				const w = await pageWorld({
					as: "owner",
					viewport,
					plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
				});
				try {
					const kit = await w.thing("Kit", { workspace: w.pi, kind: ids.kind("p4-test-agent-kit.kit") });
					await w.probe("share-thing", { t: kit });
					await holder(w);
					await press(w, "[data-things-invite-open]");
					await w.page.browser.settled("[data-things-invite]");
					const to = `document.querySelector("[data-things-invite-target]")?.lastElementChild.textContent`;
					// Once the targets are in: Kit, by name (never "Not available any more").
					await w.page.browser.wait(`![undefined, "Loading…"].includes(${to})`);
					assert.equal(
						await w.page.browser.evaluate(to),
						"Kit",
						"the Share-only thing is its own target, by name",
					);
					await press(w, "[data-things-invite-target]");
					await w.shows(`${TARGETS} [data-things-pick="${kit}"]`);
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});
	});
}
