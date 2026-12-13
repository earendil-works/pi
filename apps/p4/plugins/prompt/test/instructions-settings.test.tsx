// The instructions' Settings part (`instructions-settings.tsx`) on page stand-ins, for Anna with Edit: the editor saves
// in order, the last text the person left the field with landing last. A save under way, the edit undone back to the
// saved text, the sheet closed: the undo goes after the save, so the text stays as the person left it.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { InstructionsKind } from "../contract.ts";
import { InstructionsSettings } from "../instructions-settings.tsx";

const pi = ids.workspace("pi");
const notes = ids.thing("notes", InstructionsKind);

/** The part, held as its host holds it. */
function Settings() {
	const hold = useThing(InstructionsKind, pi, notes, []);
	return hold.kind === "ready" ? (
		<InstructionsSettings held={hold.held} readOnly={false} route={NO_ROUTE} thing={notes} workspace={pi} />
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

describe("the instructions' editor", () => {
	it("saves in order: an edit undone while a save is out lands after it", async () => {
		const text = standInValue<string>("Be brief.");
		// Each save waits until the test lets it land.
		const landing: (() => void)[] = [];
		const sets: string[] = [];
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: notes, kind: InstructionsKind.name, name: "Instructions", ticks: ["read", "edit"] }],
				},
				serve: [
					standIn(InstructionsKind, ({ self }) => ({
						text: () => text.watch(self),
						set: async ({ text: next }) => {
							sets.push(next);
							await new Promise<void>((resolve) => landing.push(resolve));
							text.set(next);
							return null;
						},
					})),
				],
			},
			context,
		);
		const on = page;
		on.render(<Settings />);
		await on.user.click(await on.screen.findByText("Be brief."));
		const editor = await waitFor(() => {
			const found = document.querySelector<HTMLTextAreaElement>("[data-instructions-editor]");
			assert.ok(found !== null, "the editor shows");
			return found;
		});
		await on.user.type(editor, " Really.");
		await on.user.tab();
		await waitFor(() => assert.deepEqual(sets, ["Be brief. Really."]));
		// Undone while that save is out, back to the saved text; then the sheet closes.
		await on.user.click(editor);
		await on.user.type(editor, "{Backspace}".repeat(" Really.".length));
		assert.equal(editor.value, "Be brief.");
		await on.user.click(document.querySelector<HTMLButtonElement>("[data-sheet-close]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-instructions-editor]") === null));
		landing.shift()!();
		await waitFor(() => assert.deepEqual(sets, ["Be brief. Really.", "Be brief."]));
		landing.shift()!();
		await waitFor(() => assert.equal(text.value, "Be brief."));
		assert.deepEqual(on.errors, []);
	});
});
