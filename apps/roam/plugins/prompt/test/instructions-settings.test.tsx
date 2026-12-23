// The instructions' Settings part (`instructions-settings.tsx`) in a page of its
// own, on real things whose saves a case holds at the call. For Anna with Edit: the editor saves
// in order, the last text the person left the field with landing last. A save under way, the edit undone back to the
// saved text, the sheet closed: the undo goes after the save, so the text stays as the person left it. The queue is the
// thing's on the page, not the editor's: closed with a save out and opened again, the editor starts from the text still
// being saved, and its new edit lands last. Empty and editable, the editor opens by itself and saves the text as she
// types ("Saved"); her draft stays with its own thing when another thing's Settings opens in place; a reader sees the
// text and no editor (the browser's `web.test.ts`, ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { gone, present, worldPage } from "../../../test/world-page.tsx";
import { type InstructionsId, InstructionsKind } from "../contract.ts";
import { InstructionsSettings } from "../instructions-settings.tsx";
import { instructed, instructionsOf } from "./prompt-case.node.ts";
import { NO_ROUTE, setsOf } from "./prompt-world.tsx";

/** The part of whichever thing `thing` names now, as a face opened in place shows it: one component, its thing changed. */
function Shown({ thing, workspace }: { readonly thing: InstructionsId; readonly workspace: WorkspaceId }) {
	const hold = useThing(InstructionsKind, workspace, thing, []);
	return hold.kind === "ready" ? (
		<InstructionsSettings
			held={hold.held}
			readOnly={false}
			kept={null}
			route={NO_ROUTE}
			thing={thing}
			workspace={workspace}
		/>
	) : null;
}

/**
 * The page with two instructions in Team, `notes` (its text `notesText`) and `rules` (`rulesText`), the part of `notes`
 * drawn, for its Editor or a Viewer.
 */
async function things(notesText: string, rulesText: string, as: "editor" | "viewer" = "editor") {
	const { page, notes, rules } = await worldPage({ as, builtIns: ["things"] }, async ({ thing }) => ({
		// The kind is the thing's.
		notes: (await thing(InstructionsKind, "Base instructions", undefined, { text: notesText })) as InstructionsId,
		rules: (await thing(InstructionsKind, "Project rules", undefined, { text: rulesText })) as InstructionsId,
	}));
	const draw = (thing: InstructionsId) => page.render(<Shown thing={thing} workspace={page.team} />);
	draw(notes);
	await present("[data-instructions-text], [data-instructions-editor]");
	await page.loaded();
	return { page, notes, rules, draw };
}

/** The part over the text "Be brief."; `next` holds the page's next save. */
async function opened() {
	const { page, notes } = await things("Be brief.", "");
	return {
		page,
		next: () => page.calls.hold(InstructionsKind.contract, "set"),
		/** The texts the page's saves sent, in order. */
		sets: () => setsOf(page).map((set) => (set as { readonly text: string }).text),
		/** The text the server holds. */
		stored: () => instructionsOf(notes),
		/** Another page's edit. */
		written: (text: string) => instructed(page.team, notes, text),
	};
}

/** Opens the editor from the text's row (showing `shown`): its field. */
async function openEditor(page: ComponentPage, shown: string): Promise<HTMLTextAreaElement> {
	await page.user.click(await page.screen.findByText(shown));
	return (await present("[data-instructions-editor]")) as HTMLTextAreaElement;
}

/** Types `text` at the end of `editor`'s text, focusing it first. */
async function append(page: ComponentPage, editor: HTMLTextAreaElement, text: string): Promise<void> {
	if (document.activeElement !== editor) await page.user.click(editor);
	editor.setSelectionRange(editor.value.length, editor.value.length);
	await page.user.keyboard(text);
}

/**
 * Shift+Tab goes straight to Close. Tab wraps through the sheet's focus guard, which can move focus to Close
 * on the next animation frame, in the middle of the next edit.
 */
async function blurEditor(page: ComponentPage, editor: HTMLTextAreaElement): Promise<void> {
	await page.user.keyboard("{Shift>}{Tab}{/Shift}");
	await waitFor(() => assert.ok(document.activeElement !== editor, "the editor left"));
}

/** Closes the editor's sheet. */
async function closeEditor(page: ComponentPage): Promise<void> {
	await page.user.click(await present("[data-sheet-close]"));
	await gone("[data-instructions-editor]");
}

/** What the editor says of its save. */
const saving = () => document.querySelector<HTMLElement>("[data-instructions-saving]")?.dataset.instructionsSaving;

describe("the instructions' editor", () => {
	it("saves in order: an edit undone while a save is out lands after it", async () => {
		const { page, next, sets, stored } = await opened();
		const editor = await openEditor(page, "Be brief.");
		const first = next();
		await append(page, editor, " Really.");
		await blurEditor(page, editor);
		await first.made;
		assert.deepEqual(sets(), ["Be brief. Really."]);
		// Undone while that save is out, back to the saved text; then the sheet closes.
		await append(page, editor, `{Backspace>${" Really.".length}/}`);
		assert.equal(editor.value, "Be brief.");
		await closeEditor(page);
		const second = next();
		first.release();
		await second.made;
		assert.deepEqual(sets(), ["Be brief. Really.", "Be brief."]);
		assert.equal(await stored(), "Be brief. Really.");
		second.release();
		await waitFor(async () => assert.equal(await stored(), "Be brief."));
	});

	it("keeps one queue across a close and a reopen: the new edit lands last", async () => {
		const { page, next, sets, stored } = await opened();
		const editor = await openEditor(page, "Be brief.");
		const first = next();
		await append(page, editor, " Really.");
		await blurEditor(page, editor);
		await first.made;
		// Typed on while that save is out, then closed: the leaving save waits in the queue.
		await append(page, editor, " More.");
		await closeEditor(page);
		// Opened again before anything landed: the text still being saved, edited on.
		const again = await openEditor(page, "Be brief.");
		assert.equal(again.value, "Be brief. Really. More.", "starts from the text still being saved");
		await append(page, again, " Last.");
		await blurEditor(page, again);
		assert.deepEqual(sets(), ["Be brief. Really."], "nothing goes while the first is out");
		first.release();
		await waitFor(async () => assert.equal(await stored(), "Be brief. Really. More. Last."));
		assert.deepEqual(sets(), ["Be brief. Really.", "Be brief. Really. More. Last."], "the latest edit lands last");
	});

	it("says a refusal of the save at the close under the row, and opens again on the refused text", async () => {
		const { page, next, sets } = await opened();
		const refused = new Error("the store refused");
		const editor = await openEditor(page, "Be brief.");
		const first = next();
		await append(page, editor, " No.");
		await closeEditor(page);
		await first.made;
		assert.deepEqual(sets(), ["Be brief. No."]);
		first.refuse(refused);
		await waitFor(() => assert.notEqual(document.querySelector("[data-error-line]")?.textContent ?? "", ""));
		// React's development check mounts the editor twice as it opens, so its leaving sends the refused text once then.
		const replayed = next();
		const again = await openEditor(page, "Be brief.");
		assert.equal(again.value, "Be brief. No.", "the refused text, not the store's");
		await replayed.made;
		replayed.refuse(refused);
		await present("[role=dialog] [data-error-line]");
		// Closed again: the text goes out once more (refused again), so nothing is left waiting.
		const last = next();
		await closeEditor(page);
		await last.made;
		assert.deepEqual(sets(), ["Be brief. No.", "Be brief. No.", "Be brief. No."]);
		last.refuse(refused);
		await waitFor(() => assert.notEqual(document.querySelector("[data-error-line]")?.textContent ?? "", ""));
	});

	it("keeps the preview and save queue untouched when a different editor changes clean text", async () => {
		const { page, sets, written, stored } = await opened();
		const editor = await openEditor(page, "Be brief.");
		await written("Be precise.");
		await waitFor(() => assert.equal(document.querySelector("[data-instructions-text]")?.textContent, "Be precise."));
		const visible = editor.value;
		await closeEditor(page);
		assert.equal(visible, "Be precise.", "a clean editor follows the store");
		await page.loaded();
		assert.deepEqual(sets(), [], "leaving an untouched editor must not restore stale text");
		assert.equal(await stored(), "Be precise.");
	});

	it("does not write a stale edit after undo and a live update", async () => {
		const { page, sets, written, stored } = await opened();
		const editor = await openEditor(page, "Be brief.");
		await append(page, editor, " A");
		await blurEditor(page, editor);
		await waitFor(() => assert.equal(saving(), "saved"));
		await append(page, editor, "B{Backspace}");
		await written("Be precise.");
		await waitFor(() => assert.equal(editor.value, "Be precise."));
		await blurEditor(page, editor);
		await closeEditor(page);
		await page.loaded();
		assert.deepEqual(sets(), ["Be brief. A"]);
		assert.equal(await stored(), "Be precise.");
	});

	it("keeps refused text and retries it explicitly without another keystroke", async () => {
		const { page, sets, stored } = await opened();
		const editor = await openEditor(page, "Be brief.");
		assert.equal(document.querySelector("[data-instructions-saving]")?.getAttribute("role"), "status");
		page.calls.refuse(InstructionsKind.contract, "set", new Error("the store refused"));
		await append(page, editor, " Check.");
		await blurEditor(page, editor);
		await present("[data-error-line]");
		assert.deepEqual(sets(), ["Be brief. Check."]);
		assert.equal(editor.value, "Be brief. Check.");
		assert.equal(await stored(), "Be brief.");
		await page.user.click(page.screen.getByRole("button", { name: "Retry" }));
		await waitFor(() => assert.deepEqual(sets(), ["Be brief. Check.", "Be brief. Check."]));
		await waitFor(() => assert.equal(saving(), "saved"));
		assert.equal(await stored(), editor.value);
		assert.ok(document.activeElement === editor, "Retry returns focus to the editor");
		assert.ok(document.querySelector("[data-error-line]") === null);
	});

	it("says Saved only for the text the store holds, not for one typed since", async () => {
		const { page, next, sets } = await opened();
		const editor = await openEditor(page, "Be brief.");
		await append(page, editor, " A.");
		await blurEditor(page, editor);
		await waitFor(() => assert.equal(saving(), "saved"));
		assert.deepEqual(sets(), ["Be brief. A."]);
		// Typed on: not saved until its own save landed.
		const second = next();
		await append(page, editor, " B.");
		assert.equal(saving(), "", "unsent text isn't saved");
		await blurEditor(page, editor);
		await second.made;
		assert.notEqual(saving(), "saved", "nor one on its way");
		second.release();
		await waitFor(() => assert.equal(saving(), "saved"));
	});
});

// The browser's `web.test.ts` keeps one run of it, the phone's, with the text stored.
describe("the instructions' part", () => {
	it("saves the text Anna writes with Edit, the editor open by itself on an empty text", async () => {
		const { page, notes } = await things("", "");
		const editor = (await present("textarea[data-instructions-editor]")) as HTMLTextAreaElement;
		await page.user.type(editor, "Use pnpm.");
		await waitFor(() => assert.equal(saving(), "saved", "Saved once it is in, no Save"));
		assert.deepEqual(setsOf(page).at(-1), { text: "Use pnpm." });
		assert.equal(await instructionsOf(notes), "Use pnpm.");
	});

	it("keeps Anna's draft to its own thing: another thing's Settings opened in place shows that thing's text", async () => {
		const { page, rules, draw } = await things("Use npm.", "Use pnpm.");
		const editor = await openEditor(page, "Use npm.");
		await append(page, editor, " Draft.");
		assert.equal(editor.value, "Use npm. Draft.");
		draw(rules);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-instructions-text]")?.textContent,
				"Use pnpm.",
				"Project rules show their own text, not the draft",
			),
		);
		const field = document.querySelector<HTMLTextAreaElement>("textarea[data-instructions-editor]")?.value ?? null;
		assert.ok(field === null || field === "Use pnpm.", `no draft of another thing: ${field}`);
		await page.loaded();
		assert.equal(await instructionsOf(rules), "Use pnpm.", "nothing saved to Project rules");
	});

	it("does not offer a reader a trip to an empty sheet", async () => {
		const { page } = await things("", "", "viewer");
		assert.equal((await present("[data-instructions-text]")).textContent, "No instructions yet.");
		assert.ok(
			document.querySelector("button[data-instructions-text]") === null,
			"empty read-only instructions have no trigger",
		);
		assert.deepEqual(setsOf(page), []);
	});

	it("shows a reader the text, and no editor", async () => {
		const { page } = await things("Use pnpm.", "", "viewer");
		await waitFor(() => assert.equal(document.querySelector("[data-instructions-text]")?.textContent, "Use pnpm."));
		await page.user.click(await present("[data-instructions-text]"));
		assert.ok(document.querySelector("textarea[data-instructions-editor]") === null, "no editor for a reader");
	});
});
