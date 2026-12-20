// A PickRow on page stand-ins: the default desktop menu over Opens with (the things probe's settings), and
// the opt-in dropdown on desktop and phone. The default phone sheet and Back run in pick-row.test.ts.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { PickRow, RowList } from "@earendil-works/p4/v1/web";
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

describe("a pick row with a dropdown", () => {
	const options = [
		{ value: "short", label: "Short" },
		{ value: "long", label: "Long" },
	] as const;
	it("picks a string value on a phone without a sheet or history entry", async () => {
		page = await pageStandIns({ builtIns: ["things"], viewport: PHONE }, context);
		const picks: string[] = [];
		page.render(
			<RowList>
				<PickRow
					label="Retention"
					description="How long to keep entries"
					presentation="dropdown"
					value="short"
					options={options}
					onPick={(value) => picks.push(value)}
				/>
			</RowList>,
		);
		const trigger = await present('[role="combobox"]');
		assert.equal(trigger.textContent, "Short", "the trigger shows the label rather than the key");
		assert.equal(
			page.screen.getByRole("combobox", { name: "Retention Short", description: "How long to keep entries" }) ===
				trigger,
			true,
		);
		const before = page.history.index;
		await page.user.click(trigger);
		await present('[data-open] [data-pick-option="short"][aria-selected="true"]');
		assert.ok(document.querySelector("[data-pick-sheet]") === null);
		assert.equal(page.history.index, before);
		await page.user.click(await present('[data-open] [data-pick-option="long"]'));
		await waitFor(() => assert.equal(trigger.getAttribute("aria-expanded"), "false"));
		assert.deepEqual(picks, ["long"]);
		assert.equal(trigger.textContent, "Short", "the saved value remains until its owner changes it");
	});
	it("accepts closed-trigger typeahead and a keyboard pick from the open list", async () => {
		page = await pageStandIns({ builtIns: ["things"], viewport: DESKTOP }, context);
		const picks: string[] = [];
		page.render(
			<RowList>
				<PickRow
					label="Retention"
					presentation="dropdown"
					value="short"
					options={options}
					onPick={(value) => picks.push(value)}
				/>
			</RowList>,
		);
		const trigger = await present('[role="combobox"]');
		trigger.focus();
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-pick-option"), "short"));
		await page.user.keyboard("{ArrowDown}");
		await waitFor(() => assert.equal(document.activeElement?.getAttribute("data-pick-option"), "long"));
		await page.user.keyboard("{Enter}");
		assert.deepEqual(picks, ["long"]);
		await waitFor(() => assert.ok(document.activeElement === trigger));
		await page.user.keyboard("l");
		assert.deepEqual(picks, ["long", "long"]);
	});

	it("shows a pending dropdown but no trigger for a read-only value", async () => {
		page = await pageStandIns({ builtIns: ["things"], viewport: DESKTOP }, context);
		const picks: string[] = [];
		page.render(
			<RowList>
				<PickRow
					label="Saving"
					presentation="dropdown"
					pending
					value="short"
					options={options}
					onPick={(value) => picks.push(value)}
				/>
				<PickRow label="Inherited" presentation="dropdown" value="long" options={options} />
			</RowList>,
		);
		const trigger = await present('[role="combobox"]');
		assert.equal(document.querySelectorAll('[role="combobox"]').length, 1);
		assert.equal(trigger.getAttribute("aria-readonly"), "true", "a pending dropdown preserves a read-only trigger");
		assert.ok(document.body.textContent?.includes("InheritedLong"));
		await page.user.click(trigger);
		assert.equal(trigger.getAttribute("aria-expanded"), "false");
		assert.deepEqual(picks, []);
	});
});
