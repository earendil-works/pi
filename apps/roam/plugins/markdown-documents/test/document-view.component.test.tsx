// The document view (`document-view.tsx`, `live-text.ts`, `editing.ts`) in a page of its own on the real server
// (`document-page.tsx`): the live text rendered (raw HTML in it shown as text), an empty one saying so; another's typing
// showing in the rendered text as it comes; Edit only for a writer, opening the live editor, kept open when the view
// mounts again; the person's typing there going out as they type, and Done back to reading once it is the owner's, the
// rendered text showing it. At both widths, and the reader's place kept: `document-view.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { textOf, types } from "../../../test/document-text.node.ts";
import { editor, openDocument, Page, press, shownText } from "./document-page.tsx";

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
		await openDocument({ text: "# Plan\n\nShip <b>it</b><script>x()</script>" });
		await waitFor(() => assert.match(shownText(), /<script>x\(\)<\/script>/, "the script shown as text"));
		assert.ok(document.querySelector("[data-markdown-documents-text] script") === null, "no script element");
		assert.equal(document.querySelector("[data-markdown-documents-text] h1")?.textContent, "Plan");
	});

	it("says an empty document is empty", async () => {
		await openDocument({ text: "" });
		await waitFor(() => assert.match(shownText(), /This document is empty\./));
	});

	it("shows another's typing in the rendered text as it comes", async () => {
		const { doc } = await openDocument({ text: "# Plan" });
		await waitFor(() => assert.match(shownText(), /Plan/));
		await types(doc, "\n\nWritten by Ben.");
		await waitFor(() => assert.match(shownText(), /Written by Ben\./));
		assert.equal(document.querySelectorAll("[data-markdown-documents-text] p").length, 1);
	});

	it("gives a reader no Edit", async () => {
		await openDocument({ text: "# Plan", role: "viewer" });
		await waitFor(() => assert.match(shownText(), /Plan/));
		assert.deepEqual(controls(), { edit: false, editing: false, done: false });
	});

	it("opens the live editor on Edit, keeps it open when the view mounts again, and reads again on Done", async () => {
		const { page, doc } = await openDocument({ text: "# Plan" });
		await press(page, "[data-markdown-documents-edit]");
		await waitFor(() => assert.deepEqual(controls(), { edit: false, editing: true, done: true }));
		const cm = await editor();
		assert.equal(cm.state.doc.toString(), "# Plan");
		// The person types: it goes out as they type, no Save.
		cm.dispatch({ changes: { from: 6, insert: "\n\nTyped here." } });
		await waitFor(async () => assert.equal(await textOf(doc), "# Plan\n\nTyped here."));
		// Away and back: the editor is open again.
		page.render(<p>elsewhere</p>);
		await waitFor(() => assert.equal(controls().editing, false));
		page.render(<Page />);
		await waitFor(() => assert.equal(controls().editing, true));
		(await editor()).dispatch({ changes: { from: 0, insert: "> " } });
		await press(page, "[data-markdown-documents-done]");
		await waitFor(() => assert.deepEqual(controls(), { edit: true, editing: false, done: false }));
		assert.equal(await textOf(doc), "> # Plan\n\nTyped here.", "Done once it was the owner's");
		await waitFor(() => assert.match(shownText(), /Typed here\./));
	});
});
