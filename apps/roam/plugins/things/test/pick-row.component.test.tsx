// A PickRow in a page: the default menu and sheet, and the opt-in dropdown on desktop and phone.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PickRow, RowList } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";

let page: ComponentPage | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	assert.deepEqual(opened.errors, []);
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

describe("a pick row's default presentation", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`picks from a ${viewport.phone ? "sheet" : "menu"} and closes`, async () => {
			page = await componentPage({ builtIns: ["things"], viewport });
			const picks: string[] = [];
			page.render(
				<RowList>
					<PickRow
						label="Role"
						options={[
							{ value: "viewer", label: "Viewer" },
							{ value: "editor", label: "Editor" },
						]}
						value="viewer"
						onPick={(value) => picks.push(value)}
					/>
				</RowList>,
			);
			const before = navigation.currentEntry!.index;
			await page.user.click(await present("li button"));
			const option = await present('[data-pick-option="editor"]');
			if (viewport.phone) {
				assert.ok(option.closest("[data-pick-sheet]") !== null);
				assert.equal(navigation.currentEntry!.index, before + 1);
				history.back();
				await waitFor(() => assert.ok(document.querySelector("[data-pick-sheet]") === null));
				assert.deepEqual(picks, []);
				await page.user.click(await present("li button"));
			} else {
				assert.equal(option.getAttribute("role"), "menuitemradio");
				assert.equal(navigation.currentEntry!.index, before);
			}
			await page.user.click(await present('[data-pick-option="editor"]'));
			await waitFor(() => assert.ok(document.querySelector("[data-pick-option]") === null));
			assert.deepEqual(picks, ["editor"]);
		});
	}
});

describe("a pick row with a dropdown", () => {
	const options = [
		{ value: "short", label: "Short" },
		{ value: "long", label: "Long" },
	] as const;
	it("picks a string value on a phone without a sheet or history entry", async () => {
		page = await componentPage({ builtIns: ["things"], viewport: PHONE });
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
		const before = navigation.currentEntry!.index;
		await page.user.click(trigger);
		await present('[data-open] [data-pick-option="short"][aria-selected="true"]');
		assert.ok(document.querySelector("[data-pick-sheet]") === null);
		assert.equal(navigation.currentEntry!.index, before);
		await page.user.click(await present('[data-open] [data-pick-option="long"]'));
		await waitFor(() => assert.equal(trigger.getAttribute("aria-expanded"), "false"));
		assert.deepEqual(picks, ["long"]);
		assert.equal(trigger.textContent, "Short", "the saved value remains until its owner changes it");
	});
	it("accepts closed-trigger typeahead and a keyboard pick from the open list", async () => {
		page = await componentPage({ builtIns: ["things"], viewport: DESKTOP });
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
		// A letter on the closed trigger is matched against the hidden options, which come back a moment after the focus.
		await present('[data-pick-option="long"]');
		await page.user.keyboard("l");
		assert.deepEqual(picks, ["long", "long"]);
	});

	it("shows a pending dropdown but no trigger for a read-only value", async () => {
		page = await componentPage({ builtIns: ["things"], viewport: DESKTOP });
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
