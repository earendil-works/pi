// The document view (`document-view.tsx`, `live-text.ts`, `editing.ts`) on page stand-ins over a stand-in of the text's
// owner (`view-stand-in.tsx`): the live text rendered (raw HTML in it shown as text), an empty one saying so; another's
// typing showing in the rendered text as it comes; Edit only for a writer, opening the live editor, kept open when the
// view mounts again; the person's typing there going out as they type, and Done back to reading once it is the
// owner's, the rendered text showing it. In a browser: `document-view.test.ts`. Run with `node --conditions=source
// --import @earendil-works/p4/v1/testing/page --test plugins/markdown-documents/test/document-view.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { EditorView } from "@codemirror/view";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { waitFor } from "@testing-library/dom";
import { openView, Page, shownText, type ViewStandIn } from "./view-stand-in.tsx";

let view: ViewStandIn | undefined;
afterEach(async () => {
	await view?.page.close(context);
	view = undefined;
});

/** The live editor's view, once drawn. */
async function editor(): Promise<EditorView> {
	const content = await waitFor(() => {
		const found = document.querySelector("[data-text-editor]")?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
		assert.ok(found !== null && found !== undefined, "the editor is drawn");
		return found;
	});
	return EditorView.findFromDOM(content)!;
}

/** Whether Edit, the editor and Done show. */
function controls() {
	return {
		edit: document.querySelector("[data-markdown-documents-edit]") !== null,
		editing: document.querySelector("[data-text-editor]") !== null,
		done: document.querySelector("[data-markdown-documents-done]") !== null,
	};
}

describe("the document view", () => {
	it("renders the live text, raw HTML in it as text", async () => {
		view = await openView({ text: "# Plan\n\nShip <b>it</b><script>x()</script>" });
		await waitFor(() => assert.match(shownText(), /<script>x\(\)<\/script>/, "the script shown as text"));
		assert.ok(document.querySelector("[data-markdown-documents-text] script") === null, "no script element");
		assert.equal(document.querySelector("[data-markdown-documents-text] h1")?.textContent, "Plan");
		assert.deepEqual(view.page.errors, []);
	});

	it("says an empty document is empty", async () => {
		view = await openView({ text: "" });
		await waitFor(() => assert.match(shownText(), /This document is empty\./));
		assert.deepEqual(view.page.errors, []);
	});

	it("shows another's typing in the rendered text as it comes", async () => {
		view = await openView({ text: "# Plan" });
		await waitFor(() => assert.match(shownText(), /Plan/));
		view.owner.type("\n\nWritten by Ben.");
		await waitFor(() => assert.match(shownText(), /Written by Ben\./));
		assert.equal(document.querySelectorAll("[data-markdown-documents-text] p").length, 1);
		assert.deepEqual(view.page.errors, []);
	});

	it("gives a reader no Edit", async () => {
		view = await openView({ text: "# Plan", ticks: ["read"] });
		await waitFor(() => assert.match(shownText(), /Plan/));
		assert.deepEqual(controls(), { edit: false, editing: false, done: false });
		assert.deepEqual(view.page.errors, []);
	});

	it("opens the live editor on Edit, keeps it open when the view mounts again, and reads again on Done", async () => {
		view = await openView({ text: "# Plan" });
		await waitFor(() => assert.equal(controls().edit, true));
		await view.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-edit]")!);
		await waitFor(() => assert.deepEqual(controls(), { edit: false, editing: true, done: true }));
		const cm = await editor();
		assert.equal(cm.state.doc.toString(), "# Plan");
		// The person types: it goes out as they type, no Save.
		cm.dispatch({ changes: { from: 6, insert: "\n\nTyped here." } });
		await waitFor(() => assert.equal(view!.owner.state.text.text.toString(), "# Plan\n\nTyped here."));
		// Away and back: the editor is open again.
		view.page.render(<p>elsewhere</p>);
		await waitFor(() => assert.equal(controls().editing, false));
		view.page.render(<Page />);
		await waitFor(() => assert.equal(controls().editing, true));
		(await editor()).dispatch({ changes: { from: 0, insert: "> " } });
		await view.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-done]")!);
		await waitFor(() => assert.deepEqual(controls(), { edit: true, editing: false, done: false }));
		assert.equal(view.owner.state.text.text.toString(), "> # Plan\n\nTyped here.", "Done once it was the owner's");
		await waitFor(() => assert.match(shownText(), /Typed here\./));
		assert.deepEqual(view.page.errors, []);
	});
});
