// The instructions' Settings part (`instructions-settings.tsx`) on page stand-ins, for Anna with Edit: the editor saves
// in order, the last text the person left the field with landing last. A save under way, the edit undone back to the
// saved text, the sheet closed: the undo goes after the save, so the text stays as the person left it. The queue is the
// thing's on the page, not the editor's: closed with a save out and opened again, the editor starts from the text still
// being saved, and its new edit lands last.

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

/** The part on a page, its text "Be brief."; each save waits until the test lets it land (`landing`). */
async function opened(): Promise<{
	readonly on: PageStandIns;
	readonly text: ReturnType<typeof standInValue<string>>;
	readonly sets: string[];
	readonly landing: (() => void)[];
}> {
	const text = standInValue<string>("Be brief.");
	const landing: (() => void)[] = [];
	const sets: string[] = [];
	const on = await pageStandIns(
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
	page = on;
	on.render(<Settings />);
	return { on, text, sets, landing };
}

/** Opens the editor from the text's row (showing `shown`): its field. */
async function openEditor(on: PageStandIns, shown: string): Promise<HTMLTextAreaElement> {
	await on.user.click(await on.screen.findByText(shown));
	return waitFor(() => {
		const found = document.querySelector<HTMLTextAreaElement>("[data-instructions-editor]");
		assert.ok(found !== null, "the editor shows");
		return found;
	});
}

/** Closes the editor's sheet. */
async function closeEditor(on: PageStandIns): Promise<void> {
	await on.user.click(document.querySelector<HTMLButtonElement>("[data-sheet-close]")!);
	await waitFor(() => assert.ok(document.querySelector("[data-instructions-editor]") === null));
}

describe("the instructions' editor", () => {
	it("saves in order: an edit undone while a save is out lands after it", async () => {
		const { on, text, sets, landing } = await opened();
		const editor = await openEditor(on, "Be brief.");
		await on.user.type(editor, " Really.");
		await on.user.tab();
		await waitFor(() => assert.deepEqual(sets, ["Be brief. Really."]));
		// Undone while that save is out, back to the saved text; then the sheet closes.
		await on.user.click(editor);
		await on.user.type(editor, "{Backspace}".repeat(" Really.".length));
		assert.equal(editor.value, "Be brief.");
		await closeEditor(on);
		landing.shift()!();
		await waitFor(() => assert.deepEqual(sets, ["Be brief. Really.", "Be brief."]));
		landing.shift()!();
		await waitFor(() => assert.equal(text.value, "Be brief."));
		assert.deepEqual(on.errors, []);
	});

	it("keeps one queue across a close and a reopen: the new edit lands last", async () => {
		const { on, text, sets, landing } = await opened();
		const editor = await openEditor(on, "Be brief.");
		await on.user.type(editor, " Really.");
		await on.user.tab();
		await waitFor(() => assert.deepEqual(sets, ["Be brief. Really."]));
		// Typed on while that save is out, then closed: the leaving save waits in the queue.
		await on.user.click(editor);
		await on.user.type(editor, " More.");
		await closeEditor(on);
		// Opened again before anything landed: the text still being saved, edited on.
		const again = await openEditor(on, "Be brief.");
		assert.equal(again.value, "Be brief. Really. More.", "starts from the text still being saved");
		await on.user.type(again, " Last.");
		await on.user.tab();
		landing.shift()!();
		await waitFor(() => assert.equal(sets.length, 2));
		landing.shift()!();
		await waitFor(() => assert.equal(text.value, "Be brief. Really. More. Last."));
		assert.deepEqual(sets, ["Be brief. Really.", "Be brief. Really. More. Last."], "the latest edit lands last");
		assert.deepEqual(on.errors, []);
	});
});
