// The instructions' Settings part (`instructions-settings.tsx`) on page stand-ins. For Anna with Edit: the editor saves
// in order, the last text the person left the field with landing last. A save under way, the edit undone back to the
// saved text, the sheet closed: the undo goes after the save, so the text stays as the person left it. The queue is the
// thing's on the page, not the editor's: closed with a save out and opened again, the editor starts from the text still
// being saved, and its new edit lands last. Empty and editable, the editor opens by itself and saves the text as she
// types ("Saved"); her draft stays with its own thing when another thing's Settings opens in place; a reader sees the
// text and no editor (the browser's `web.test.ts`, ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { InstructionsKind } from "../contract.ts";
import { InstructionsSettings } from "../instructions-settings.tsx";

const pi = ids.workspace("pi");
const notes = ids.thing("notes", InstructionsKind);

/** The part, held as its host holds it. */
function Settings() {
	const hold = useThing(InstructionsKind, pi, notes, []);
	return hold.kind === "ready" ? (
		<InstructionsSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={notes}
			workspace={pi}
		/>
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * The part on a page, its text "Be brief."; each save waits until the test lets it land (`landing`); one of a text
 * `refused` takes is refused.
 */
async function opened(refused: (next: string) => boolean = () => false): Promise<{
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
						if (refused(next)) throw new Error("the store refused");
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

/**
 * Shift+Tab goes straight to Close. Tab wraps through the sheet's focus guard, which can move focus to Close
 * on the next animation frame, in the middle of the next edit.
 */
function blurEditor(on: PageStandIns): Promise<void> {
	return on.user.tab({ shift: true });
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
		await blurEditor(on);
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
		await blurEditor(on);
		await waitFor(() => assert.deepEqual(sets, ["Be brief. Really."]));
		// Typed on while that save is out, then closed: the leaving save waits in the queue.
		await on.user.click(editor);
		await on.user.type(editor, " More.");
		await closeEditor(on);
		// Opened again before anything landed: the text still being saved, edited on.
		const again = await openEditor(on, "Be brief.");
		assert.equal(again.value, "Be brief. Really. More.", "starts from the text still being saved");
		await on.user.type(again, " Last.");
		await blurEditor(on);
		landing.shift()!();
		await waitFor(() => assert.equal(sets.length, 2));
		landing.shift()!();
		await waitFor(() => assert.equal(text.value, "Be brief. Really. More. Last."));
		assert.deepEqual(sets, ["Be brief. Really.", "Be brief. Really. More. Last."], "the latest edit lands last");
		assert.deepEqual(on.errors, []);
	});

	it("says a refusal of the save at the close under the row, and opens again on the refused text", async () => {
		const { on, sets, landing } = await opened((next) => next.endsWith("No."));
		const editor = await openEditor(on, "Be brief.");
		await on.user.type(editor, " No.");
		await closeEditor(on);
		await waitFor(() => assert.deepEqual(sets, ["Be brief. No."]));
		landing.shift()!();
		await waitFor(() =>
			assert.ok(
				(document.querySelector("[data-error-line]")?.textContent ?? "") !== "",
				document.body.textContent ?? "",
			),
		);
		const again = await openEditor(on, "Be brief.");
		assert.equal(again.value, "Be brief. No.", "the refused text, not the store's");
		// Closed again: the text goes out once more (refused again), so nothing is left waiting.
		await closeEditor(on);
		await waitFor(() => assert.equal(sets.length, 2));
		landing.shift()!();
		assert.deepEqual(on.errors, []);
	});

	it("keeps the preview and save queue untouched when a different editor changes clean text", async () => {
		const { on, sets, text, landing } = await opened();
		const editor = await openEditor(on, "Be brief.");
		text.set("Be precise.");
		await waitFor(() => assert.equal(document.querySelector("[data-instructions-text]")?.textContent, "Be precise."));
		const visible = editor.value;
		await closeEditor(on);
		for (const finish of landing) finish();
		assert.equal(visible, "Be precise.", "a clean editor follows the store");
		assert.deepEqual(sets, [], "leaving an untouched editor must not restore stale text");
		assert.deepEqual(on.errors, []);
	});

	it("does not write a stale edit after undo and a live update", async () => {
		const { on, sets, text, landing } = await opened();
		const editor = await openEditor(on, "Be brief.");
		await on.user.type(editor, " A");
		await blurEditor(on);
		await waitFor(() => assert.equal(sets.length, 1));
		landing.shift()!();
		await waitFor(() => assert.ok(document.querySelector('[data-instructions-saving="saved"]')));
		await on.user.type(editor, "B{Backspace}");
		text.set("Be precise.");
		await waitFor(() => assert.equal(editor.value, "Be precise."));
		await blurEditor(on);
		await closeEditor(on);
		for (const finish of landing) finish();
		assert.deepEqual(sets, ["Be brief. A"]);
		assert.deepEqual(on.errors, []);
	});

	it("keeps refused text and retries it explicitly without another keystroke", async () => {
		let refuse = true;
		const { on, sets, landing, text } = await opened(() => refuse);
		const editor = await openEditor(on, "Be brief.");
		assert.equal(document.querySelector("[data-instructions-saving]")?.getAttribute("role"), "status");
		await on.user.type(editor, " Check.");
		await blurEditor(on);
		await waitFor(() => assert.equal(sets.length, 1));
		landing.shift()!();
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]")));
		assert.equal(editor.value, "Be brief. Check.");
		assert.equal(text.value, "Be brief.");
		refuse = false;
		await on.user.click(on.screen.getByRole("button", { name: "Retry" }));
		await waitFor(() => assert.equal(sets.length, 2));
		assert.deepEqual(sets, ["Be brief. Check.", "Be brief. Check."]);
		landing.shift()!();
		await waitFor(() => assert.ok(document.querySelector('[data-instructions-saving="saved"]')));
		assert.equal(text.value, editor.value);
		assert.ok(document.activeElement === editor, "Retry returns focus to the editor");
		assert.ok(document.querySelector("[data-error-line]") === null);
		assert.deepEqual(on.errors, []);
	});

	it("says Saved only for the text the store holds, not for one typed since", async () => {
		const { on, sets, landing } = await opened();
		const editor = await openEditor(on, "Be brief.");
		await on.user.type(editor, " A.");
		await blurEditor(on);
		await waitFor(() => assert.deepEqual(sets, ["Be brief. A."]));
		landing.shift()!();
		const saving = () =>
			document.querySelector<HTMLElement>("[data-instructions-saving]")?.dataset.instructionsSaving;
		await waitFor(() => assert.equal(saving(), "saved"));
		// Typed on: not sent yet (the save waits for a pause), so not saved.
		await on.user.click(editor);
		await on.user.type(editor, " B.");
		assert.equal(saving(), "", "unsent text isn't saved");
		await blurEditor(on);
		await waitFor(() => assert.equal(sets.length, 2));
		landing.shift()!();
		await waitFor(() => assert.equal(saving(), "saved"));
		assert.deepEqual(on.errors, []);
	});
});

/** A second instructions thing, at Pi too. */
const rules = ids.thing("rules", InstructionsKind);

/** The part of whichever thing `shown` names now, as a face opened in place shows it: one component, its thing changed. */
function Shown({ thing }: { readonly thing: typeof notes }) {
	const hold = useThing(InstructionsKind, pi, thing, []);
	return hold.kind === "ready" ? (
		<InstructionsSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={thing}
			workspace={pi}
		/>
	) : null;
}

/**
 * A page with `notes` (its text `notesText`) and `rules` (`rulesText`), Anna's ticks on each `ticks`; each save lands at
 * once, recorded in `sets` as `thing: text`.
 */
async function things(
	notesText: string,
	rulesText: string,
	ticks: readonly string[],
): Promise<{ readonly on: PageStandIns; readonly sets: string[] }> {
	const texts = new Map([
		[notes as string, standInValue<string>(notesText)],
		[rules as string, standInValue<string>(rulesText)],
	]);
	const sets: string[] = [];
	const on = await pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					{ thing: notes, kind: InstructionsKind.name, name: "Base instructions", ticks },
					{ thing: rules, kind: InstructionsKind.name, name: "Project rules", ticks },
				],
			},
			serve: [
				standIn(InstructionsKind, ({ self, thing }) => ({
					text: () => texts.get(thing)!.watch(self),
					set: async ({ text: next }) => {
						sets.push(`${thing}: ${next}`);
						texts.get(thing)!.set(next);
						return null;
					},
				})),
			],
		},
		context,
	);
	page = on;
	return { on, sets };
}

// The browser's `web.test.ts` keeps one run of it, the phone's, with the text stored on the real server.
describe("the instructions' part on stand-ins", () => {
	it("saves the text Anna writes with Edit, the editor open by itself on an empty text", async () => {
		const { on, sets } = await things("", "", ["read", "edit"]);
		on.render(<Shown thing={notes} />);
		const editor = await waitFor(() => {
			const found = document.querySelector<HTMLTextAreaElement>("textarea[data-instructions-editor]");
			assert.ok(found !== null, "the editor opens by itself on an empty text");
			return found;
		});
		await on.user.type(editor, "Use pnpm.");
		await waitFor(() => assert.deepEqual(sets, [`${notes}: Use pnpm.`], "saved as she types, no Save"));
		await waitFor(() =>
			assert.ok(document.querySelector('[data-instructions-saving="saved"]') !== null, "Saved once it is in"),
		);
		assert.deepEqual(on.errors, []);
	});

	it("keeps Anna's draft to its own thing: another thing's Settings opened in place shows that thing's text", async () => {
		const { on, sets } = await things("Use npm.", "Use pnpm.", ["read", "edit"]);
		on.render(<Shown thing={notes} />);
		const editor = await openEditor(on, "Use npm.");
		await on.user.type(editor, " Draft.");
		assert.equal(editor.value, "Use npm. Draft.");
		on.render(<Shown thing={rules} />);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-instructions-text]")?.textContent,
				"Use pnpm.",
				"Project rules show their own text, not the draft",
			),
		);
		const field = document.querySelector<HTMLTextAreaElement>("textarea[data-instructions-editor]")?.value ?? null;
		assert.ok(field === null || field === "Use pnpm.", `no draft of another thing: ${field}`);
		assert.ok(!sets.some((set) => set.startsWith(`${rules}:`)), "nothing saved to Project rules");
		assert.deepEqual(on.errors, []);
	});

	it("does not offer a reader a trip to an empty sheet", async () => {
		const { on, sets } = await things("", "", ["read"]);
		on.render(<Shown thing={notes} />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-instructions-text]")?.textContent, "No instructions yet."),
		);
		assert.ok(
			document.querySelector("button[data-instructions-text]") === null,
			"empty read-only instructions have no trigger",
		);
		assert.deepEqual(sets, []);
		assert.deepEqual(on.errors, []);
	});

	it("shows a reader the text, and no editor", async () => {
		const { on } = await things("Use pnpm.", "", ["read"]);
		on.render(<Shown thing={notes} />);
		await waitFor(() => assert.equal(document.querySelector("[data-instructions-text]")?.textContent, "Use pnpm."));
		await on.user.click(document.querySelector<HTMLElement>("[data-instructions-text]")!);
		assert.ok(document.querySelector("textarea[data-instructions-editor]") === null, "no editor for a reader");
		assert.deepEqual(on.errors, []);
	});
});
