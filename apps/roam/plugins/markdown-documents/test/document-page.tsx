// A document's view in a page of its own on the real server, for its component tests: a document living in a session, in
// Pi's session Planning, drawn at its address as the page root draws it, for the session's Editor unless said. Helpers
// select words in the rendered text, write a comment, and read what the page sent.

import assert from "node:assert/strict";
import { EditorView } from "@codemirror/view";
import type { SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, type SlotHandle, slotOf, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { Doc } from "../../../test/document-text.node.ts";
import { gone, present, worldPage } from "../../../test/world-page.tsx";
import { CommentDrafts, type DraftComments } from "../comment-drafts.ts";
import { type DocumentId, DocumentKind, DocumentView, type SendArgs } from "../contract.ts";

/** An open document: its page, where it is, and its comments not sent, as the page keeps them. */
export type Opened = {
	readonly page: ComponentPage;
	readonly doc: Doc;
	readonly drafts: SlotHandle<DraftComments | null>;
};

/** What a case opens (see the file's head). */
export type DocumentOptions = {
	readonly text: string;
	/** The reader's role in the session. */
	readonly role?: "viewer" | "participant" | "editor";
	/** Whether it lives in Pi itself, in no session. */
	readonly inNoSession?: boolean;
	/** What the page finds before its view draws. */
	readonly before?: (opened: Opened) => Promise<void> | void;
};

/** The page: what its address shows, drawn by the page host. */
export function Page() {
	return <PageView current page={usePageView()} />;
}

/** Opens the document's view (see `DocumentOptions`), its text drawn. */
export async function openDocument({
	text,
	role = "editor",
	inNoSession = false,
	before,
}: DocumentOptions): Promise<Opened> {
	const { page, doc } = await worldPage(
		{
			as: "outsider",
			// Its page facet contributes a mention type and an entry renderer: their registries' plugins load.
			builtIns: ["things", "transcript", "mentions", "preferences", "markdown-documents"],
		},
		async ({ pi, place, thing, role: gives }) => {
			const session = inNoSession
				? undefined
				: ((await place("Planning", pi, SessionWorkspace)) as SessionId & typeof pi);
			const workspace = session ?? pi;
			await gives(workspace, role);
			const plan: ThingId = await thing(DocumentKind, "Plan", workspace, { markdown: text });
			const path = session === undefined ? pi : `${pi}/${session}`;
			return { doc: { workspace, thing: plan }, address: `/w/${path}/t/${plan}?view=${DocumentView}` };
		},
	);
	const opened = { page, doc, drafts: slotOf(page.host, CommentDrafts, doc.thing as DocumentId) };
	await before?.(opened);
	page.render(<Page />);
	await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-text], [data-text-editor]")));
	await page.loaded();
	return opened;
}

/** The rendered text's words, as the reader sees them. */
export function shownText(): string {
	return document.querySelector("[data-markdown-documents-text]")?.textContent ?? "";
}

/** Selects from `from` to `to` of the text of the drawn document's paragraph `paragraph`, as a person's drag. */
export function select(paragraph: number, from: number, to: number): void {
	const p = document.querySelectorAll("[data-markdown-documents-text] p")[paragraph]!;
	const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
	const texts: Text[] = [];
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) texts.push(node as Text);
	const at = (offset: number) => {
		let left = offset;
		for (const text of texts) {
			if (left <= text.length) return { text, offset: left };
			left -= text.length;
		}
		throw new Error("past the paragraph's text");
	};
	const start = at(from);
	const end = at(to);
	document.getSelection()!.setBaseAndExtent(start.text, start.offset, end.text, end.offset);
}

/** Presses what `selector` finds, once there and enabled. */
export async function press(page: ComponentPage, selector: string): Promise<void> {
	await waitFor(async () => assert.ok(!(await present(selector)).matches(":disabled"), `${selector} can be pressed`));
	await page.user.click(await present(selector));
}

/** Opens the form of a comment on what is selected, and writes `text` in it. */
export async function writeComment(page: ComponentPage, text: string): Promise<void> {
	await press(page, "[data-markdown-documents-comment]");
	await page.user.type(await present("[data-markdown-documents-comment-text]"), text);
}

/** Writes `text` as a comment on what is selected, and adds it. */
export async function comment(page: ComponentPage, text: string): Promise<void> {
	await writeComment(page, text);
	await press(page, "[data-markdown-documents-comment-add]");
	await gone("[data-markdown-documents-comment-form]");
}

/** Presses Send on the comments. */
export const send = (page: ComponentPage) => press(page, "[data-markdown-documents-comments-send]");

/** The comments listed to send, as their count. */
export function listed(): number {
	const panel = document.querySelector<HTMLElement>("[data-markdown-documents-comments]");
	return Number(panel?.dataset.markdownDocumentsComments ?? 0);
}

/** What the page sent, in order. */
export const sent = (page: ComponentPage): readonly SendArgs[] =>
	page.calls.log.flatMap(({ contract, method, args }) =>
		contract === DocumentKind.contract.name && method === "send" ? [args[0] as SendArgs] : [],
	);

/** The live editor's view, once drawn. */
export async function editor(): Promise<EditorView> {
	const content = await waitFor(() => {
		const found = document.querySelector("[data-text-editor]")?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
		assert.ok(found !== null && found !== undefined, "the editor is drawn");
		return found;
	});
	return EditorView.findFromDOM(content)!;
}
