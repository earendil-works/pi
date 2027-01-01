// A name renamed in place (`title-in-place.tsx`) in a page, inside a dialog (as the person's own modal route or
// a sheet holds one): Escape in its field ends the edit alone, the innermost active thing taking the key, the dialog
// open; the next Escape closes the dialog.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Modal } from "@earendil-works/elanor-react";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";
import { TitleInPlace } from "../title-in-place.tsx";

/** A dialog holding a renamable name, until it closes. */
function Dialog() {
	const [open, setOpen] = useState(true);
	return open ? (
		<Modal.Root onOpenChange={(next) => setOpen(next)} open>
			<Modal.Portal>
				<Modal.Viewport>
					<Modal.Popup data-dialog="">
						<TitleInPlace name="Plan" onRename={async () => {}} />
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	) : (
		<p>closed</p>
	);
}

// Review round 2 (A.7): Escape in the field closed the dialog with the edit.
describe("a name renamed in place, in a dialog", () => {
	let page: ComponentPage;

	beforeEach(async () => {
		page = await componentPage({ builtIns: ["things"] });
	});

	it("ends the edit at Escape in its field, the dialog open; the next Escape closes the dialog", async () => {
		page.render(<Dialog />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-rename-open]") !== null));
		await page.user.click(document.querySelector("[data-things-rename-open]")!);
		await waitFor(() =>
			assert.ok(document.activeElement?.hasAttribute("data-things-rename") === true, "the field focused"),
		);
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-things-rename]") === null, "the edit ended"));
		assert.ok(document.querySelector("[data-dialog]") !== null, "the dialog stays");
		await page.user.keyboard("{Escape}");
		await page.screen.findByText("closed");
		assert.deepEqual(page.errors, []);
	});

	it("leaves input-method Enter and Escape to the input method (including WebKit's keyCode 229)", async () => {
		page.render(<Dialog />);
		await waitFor(() => assert.ok(document.querySelector("[data-things-rename-open]") !== null));
		await page.user.click(document.querySelector("[data-things-rename-open]")!);
		const input = await waitFor(() => {
			const el = document.querySelector<HTMLInputElement>("[data-things-rename]");
			assert.ok(el !== null);
			return el;
		});
		for (const key of ["Enter", "Escape"]) {
			fireEvent.keyDown(input, { key, isComposing: true });
			fireEvent.keyDown(input, { key, keyCode: 229 });
		}
		assert.ok(document.activeElement === input, "input stays focused during composition");
		assert.ok(document.querySelector("[data-things-rename]") !== null, "edit stays open");
		assert.deepEqual(page.errors, []);
	});
});
