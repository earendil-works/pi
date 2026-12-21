// `SheetFrame` and the small sheets (`ConfirmSheet`, `RowSheet`: `row-sheet.tsx`) are modal command scopes on their
// popup's own element (`sheet-frame.tsx`; target §21, "Commands and keys"), at both widths: a handler inside runs for a
// press whose focus is in the sheet or on its popup, a press from outside it starts there while it is open (the
// topmost overlay), and once it closes nothing of it is left.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, ConfirmSheet, plugin, SheetFrame, useCommand, useSheet } from "@earendil-works/pi-roam/v1/web";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

/** A command the sheet's content handles. */
const Save: Command = {
	id: "roam-test-sheet.save",
	title: plugin("roam-test-sheet")
		.messages({ en: { save: "Save" } })
		.message("save"),
};

/** A button opening a sheet whose content saves. */
function WithSheet() {
	const sheet = useSheet();
	return (
		<>
			<button type="button" data-open-the-sheet onClick={() => sheet.open("s")}>
				open
			</button>
			{sheet.isOpen("s") ? (
				<SheetFrame title="Sheet" onClose={sheet.close}>
					<InSheet />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The sheet's content, saving. */
function InSheet() {
	useCommand(Save, () => undefined);
	return <i data-in-sheet />;
}

/** The commands handled on the walk from `selector`'s element, each `<command> @ <scope>`. */
function handledFrom(selector: string): readonly string[] {
	const element = document.querySelector(selector);
	if (element === null) assert.fail(`${selector} is not drawn`);
	return commandsAt(element).map(({ command, scope }) => `${command} @ ${scope.name}`);
}

describe("the sheet's command scope", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	for (const viewport of [DESKTOP, PHONE])
		it(`is a modal scope on its popup, the topmost overlay while open (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await pageStandIns({ builtIns: ["things"], viewport }, context);
			page.render(<WithSheet />);
			const open = await waitFor(() => {
				const button = document.querySelector<HTMLElement>("[data-open-the-sheet]");
				if (button === null) assert.fail("the button is not drawn");
				return button;
			});
			await page.user.click(open);
			await waitFor(() => assert.ok(document.querySelector("[data-in-sheet]") !== null, "the sheet drawn"));
			const inside = [`${Save.id} @ overlay`];
			assert.deepEqual(handledFrom("[data-in-sheet]"), inside);
			assert.deepEqual(handledFrom("[data-sheet-frame]"), inside, "the popup itself is the scope");
			assert.deepEqual(handledFrom("[data-open-the-sheet]"), inside, "a press from outside starts at the sheet");
			const close = document.querySelector<HTMLElement>("[data-sheet-close]")!;
			if (viewport.phone) assert.equal(close.textContent, "Close");
			await page.user.click(close);
			await waitFor(() => assert.ok(document.querySelector("[data-in-sheet]") === null, "the sheet closed"));
			assert.deepEqual(handledFrom("[data-open-the-sheet]"), [], "nothing of it is left");
			assert.deepEqual(page.errors, []);
		});

	for (const viewport of [DESKTOP, PHONE])
		it(`makes a small sheet a modal scope on its popup while open (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await pageStandIns({ builtIns: ["things"], viewport }, context);
			page.render(<WithConfirm />);
			await page.user.click(await drawn("[data-open-the-confirm]"));
			await waitFor(() => assert.ok(document.querySelector("[data-in-sheet]") !== null, "the question drawn"));
			const inside = [`${Save.id} @ overlay`];
			assert.deepEqual(handledFrom("[data-in-sheet]"), inside);
			assert.deepEqual(handledFrom("[data-the-confirm]"), inside, "the popup itself is the scope");
			assert.deepEqual(handledFrom("[data-open-the-confirm]"), inside, "a press from outside starts at the sheet");
			await page.user.click(document.querySelector<HTMLElement>("[data-things-confirm-cancel]")!);
			await waitFor(() => assert.ok(document.querySelector("[data-in-sheet]") === null, "the question closed"));
			assert.deepEqual(handledFrom("[data-open-the-confirm]"), [], "nothing of it is left");
			assert.deepEqual(page.errors, []);
		});
});

/** A button asking a question whose rows save. */
function WithConfirm() {
	const [asking, setAsking] = useState(false);
	return (
		<>
			<button type="button" data-open-the-confirm onClick={() => setAsking(true)}>
				ask
			</button>
			{asking ? (
				<ConfirmSheet
					act="Delete"
					data={{ "data-the-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async () => undefined}
					text="It goes."
					title="Delete it?"
				>
					<InSheet />
				</ConfirmSheet>
			) : null}
		</>
	);
}

/** The element `selector` matches, once drawn. */
function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		if (element === null) assert.fail(`${selector} is not drawn`);
		return element;
	});
}
