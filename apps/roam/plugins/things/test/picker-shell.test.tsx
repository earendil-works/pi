// `PickerShell` (`picker-shell.tsx`) in a page (page audit round 2, things-b P7): a popover open on a wide
// viewport closes when the viewport narrows to the phone's form, so widening again doesn't open it unasked; the popover
// is a modal command scope while open (a press from outside it starts there), its choices afresh at each opening.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type Command, PickerShell, plugin, useCommand } from "@earendil-works/pi-roam/v1/web";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";

/** Whether the choices show. */
function shows(): boolean {
	return document.querySelector("[data-test-choices]") !== null;
}

describe("PickerShell", () => {
	let page: ComponentPage;

	beforeEach(async () => {
		page = await componentPage({ builtIns: ["things"], viewport: DESKTOP });
	});

	it("closes its popover when the viewport narrows; widening again opens nothing", async () => {
		page.render(
			<PickerShell
				data={{ "data-test-choices": "" }}
				title="Where"
				trigger={
					<button data-test-trigger="" type="button">
						Where
					</button>
				}
			>
				{() => <p>a choice</p>}
			</PickerShell>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-test-trigger]") !== null));
		await page.user.click(document.querySelector("[data-test-trigger]")!);
		await waitFor(() => assert.ok(shows(), "the popover opens"));
		await page.setViewport(PHONE);
		await waitFor(() => assert.ok(!shows(), "gone on the phone's form"));
		await page.setViewport(DESKTOP);
		await waitFor(() => assert.ok(document.querySelector("[data-test-trigger]") !== null));
		assert.ok(!shows(), "no popover opened unasked");
		assert.deepEqual(page.errors, []);
	});

	it("is a modal command scope while its popover is open", async () => {
		page.render(
			<PickerShell
				data={{ "data-test-choices": "" }}
				title="Where"
				trigger={
					<button data-test-trigger="" type="button">
						Where
					</button>
				}
			>
				{() => <Choice />}
			</PickerShell>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-test-trigger]") !== null));
		await page.user.click(document.querySelector("[data-test-trigger]")!);
		await waitFor(() => assert.ok(shows(), "the popover opens"));
		const handled = () => commandsAt(document.querySelector("[data-test-trigger]")).map(({ scope }) => scope.name);
		assert.deepEqual(handled(), ["overlay"], "a press from outside starts at the popover");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(!shows(), "closed"));
		assert.deepEqual(handled(), [], "nothing of it is left");
		assert.deepEqual(page.errors, []);
	});
});

/** A command a choice handles. */
const Pick: Command = {
	id: "roam-test-picker.pick",
	title: plugin("roam-test-picker")
		.messages({ en: { pick: "Pick" } })
		.message("pick"),
};

/** A choice, handling `Pick`. */
function Choice() {
	useCommand(Pick, () => undefined);
	return <p>a choice</p>;
}
