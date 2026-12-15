// A `PickRow` (`rows.tsx`) on page stand-ins (`things-stand-ins.tsx`: the things probe's `settings`) at the desktop's
// width, over a place's Opens with: a menu of the values, the test app's apps among them; a pick sends its value at once
// (`setOpensWith`) and closes the menu. In a browser (`pick-row.test.ts`): the phone's small sheet, its history entry,
// and the row reading the value stored (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const ROW = "[data-things-opens-with]";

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

describe("a pick row on stand-ins (desktop)", () => {
	it("picks a value from its menu, sent at once", async () => {
		page = await thingsProbe(
			"settings",
			{},
			{
				tree: {
					workspace: PI,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					children: [{ workspace: TEAM, kind: PLACE, name: "Team", ticks: ["move", "rename", "hide"] }],
				},
				facets: [{ name: "test-app", facet: testApp }],
				answers: ({ method }) => (method === "setOpensWith" ? null : undefined),
				viewport: DESKTOP,
			},
		);
		// Words alone until the Rename tick is known: pressed once it is a button.
		const row = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(ROW);
			assert.equal(found?.tagName, "BUTTON", "a button");
			return found!;
		});
		await page.user.click(row);
		const option = await present('[data-pick-option="app p4-test-app.global"]');
		assert.ok(document.querySelector("[data-pick-sheet]") === null, "a menu, no sheet");
		await page.user.click(option);
		await waitFor(() => assert.ok(document.querySelector("[data-pick-option]") === null, "the menu closed"));
		assert.deepEqual(
			page.log.calls.map(({ method, params, args }) => ({ method, params, args })),
			[
				{
					method: "setOpensWith",
					params: { workspace: TEAM },
					args: { opensWith: { kind: "app", app: "p4-test-app.global" } },
				},
			],
			"the pick sent at once",
		);
	});
});
