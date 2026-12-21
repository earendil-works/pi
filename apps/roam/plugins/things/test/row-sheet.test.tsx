// `ConfirmSheet` (`row-sheet.tsx`) on page stand-ins (page audit round 2, things-b P1): while its act is out, Cancel,
// Escape and a tap outside don't close it (a Delete cancelled then went ahead anyway); Back still ends it, and then
// the act's context is aborted, so the code after its call sees it and acts on nothing off-screen. A row's sheet
// (`RowSheetView`): Escape in its name's field ends the edit alone (the field takes the key), the next closes it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { ConfirmSheet, RowSheetView } from "../row-sheet.tsx";

/** What the act saw once its call answered: whether its context was aborted by then. */
let after: boolean | undefined;
/** The act's call: answers once the test opens it. */
let answer = () => {};

/** A question over an act that waits for the test, until it closes. */
function Asking() {
	const [open, setOpen] = useState(true);
	const act = async (ctx: Context) => {
		await new Promise<void>((resolve) => {
			answer = resolve;
		});
		after = ctx.abortSignal?.aborted === true;
	};
	return open ? (
		<ConfirmSheet act="Delete" onClose={() => setOpen(false)} onConfirm={act} text="It goes." title="Delete Plan?" />
	) : (
		<p>closed</p>
	);
}

/** Whether `selector` matches something. */
function shows(selector: string): boolean {
	return document.querySelector(selector) !== null;
}

describe("ConfirmSheet", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		after = undefined;
		page = await pageStandIns({ builtIns: ["things"] }, context);
	});

	afterEach(() => page.close(context));

	it("while its act is out, Cancel and Escape wait; Back ends it and aborts the act's context", async () => {
		page.render(<Asking />);
		await waitFor(() => assert.ok(shows("[data-things-confirm-go]")));
		await page.user.click(document.querySelector("[data-things-confirm-go]")!);
		const cancel = document.querySelector("[data-things-confirm-cancel]");
		await waitFor(() => assert.ok(cancel?.hasAttribute("disabled") === true, "Cancel waits for the act"));
		await page.user.keyboard("{Escape}");
		assert.ok(shows("[data-things-confirm]"), "Escape doesn't close it while the act is out");
		page.back();
		await page.screen.findByText("closed");
		answer();
		await waitFor(() => assert.equal(after, true, "the act sees its question ended"));
		assert.deepEqual(page.errors, []);
	});

	it("its act done, it closes; the act's context was never aborted", async () => {
		page.render(<Asking />);
		await waitFor(() => assert.ok(shows("[data-things-confirm-go]")));
		await page.user.click(document.querySelector("[data-things-confirm-go]")!);
		answer();
		await page.screen.findByText("closed");
		assert.equal(after, false);
		assert.deepEqual(page.errors, []);
	});
});

/** A row's sheet with Rename, until it closes. */
function Renaming() {
	const [open, setOpen] = useState(true);
	return open ? (
		<RowSheetView Icon={() => null} line={null} onClose={() => setOpen(false)} onRename={async () => {}} title="Plan">
			{({ rename }) => (
				<button data-rename="" onClick={rename} type="button">
					Rename
				</button>
			)}
		</RowSheetView>
	) : (
		<p>closed</p>
	);
}

// Review round 2 (A.7): Escape in a field closed the sheet with the edit.
describe("a row's sheet's rename", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
	});

	afterEach(() => page.close(context));

	it("ends at Escape in its field, the sheet open; the next Escape closes the sheet", async () => {
		page.render(<Renaming />);
		await waitFor(() => assert.ok(shows("[data-rename]")));
		await page.user.click(document.querySelector("[data-rename]")!);
		await waitFor(() =>
			assert.ok(document.activeElement?.hasAttribute("data-things-row-rename") === true, "the field focused"),
		);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(!shows("[data-things-row-rename]"), "the edit ended"));
		assert.ok(shows("[data-things-row-sheet]"), "the sheet stays");
		await page.user.keyboard("{Escape}");
		await page.screen.findByText("closed");
		assert.deepEqual(page.errors, []);
	});
});
