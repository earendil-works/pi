// The document view on page stand-ins, for the view's and the comments' stand-in tests: the plugin's page facet over a
// stand-in of the document kind whose text is a shared text's owner played by the test (`TextOwnerStandIn`: the
// owner's rules run in the test), its sends recorded and answered as the test says. Helpers to select words in the
// rendered text, write a comment, and read what an anchor sent names in the owner's text.

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type TextAnchor } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { TextOwnerStandIn } from "../../../test/text-stand-in.ts";
import { DocumentKind, DocumentView, type SendArgs } from "../contract.ts";
import documentsWeb from "../web.tsx";

/** Pi, where the documents are. */
export const PI = ids.workspace("pi");

/** The document in every case. */
export const DOCUMENT = ids.thing("d1", DocumentKind);

/** A document view on stand-ins: the page, the text's owner, the sends the page made. */
export type ViewStandIn = {
	readonly page: PageStandIns;
	readonly owner: TextOwnerStandIn;
	readonly sent: SendArgs[];
};

/**
 * What a case opens: the text, the person's ticks, how a send is answered (and the person's batches, where a case
 * holds or refuses them), slots set before the view draws.
 */
export type ViewOptions = {
	readonly text: string;
	readonly ticks?: readonly ("read" | "write")[];
	readonly answer?: (args: SendArgs) => Promise<null>;
	/** How the person's batches are answered instead of the owner's rules (a batch held, then refused). */
	readonly editAnswer?: () => Promise<never>;
	/**
	 * Holds each of the person's batches until it settles; the owner's rules then answer it (`resync` for a batch made on
	 * a lineage the text has left, as the owner answers it).
	 */
	readonly holdBatch?: (lineage: string) => Promise<void>;
	readonly before?: (page: PageStandIns) => void;
};

/** The page: what its address shows, drawn by the page host. */
export function Page() {
	return <PageView current page={usePageView()} />;
}

/** Opens `DOCUMENT`'s view (see `ViewOptions`), its text drawn. */
export async function openView({
	text,
	ticks = ["read", "write"],
	answer = async () => null,
	editAnswer,
	holdBatch,
	before,
}: ViewOptions): Promise<ViewStandIn> {
	const owner = new TextOwnerStandIn(text);
	const sent: SendArgs[] = [];
	const page = await pageStandIns(
		{
			tree: {
				workspace: PI,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: DOCUMENT, kind: DocumentKind.name, name: "Plan", ticks: [...ticks] }],
			},
			serve: [
				standIn(DocumentKind, ({ self }) => {
					const members = owner.members(self);
					return {
						...members,
						textEdit: async (batch) => {
							if (editAnswer) return editAnswer();
							await holdBatch?.(batch.lineage);
							if (batch.lineage !== owner.state.lineage) return { kind: "resync" };
							return members.textEdit(batch);
						},
						readText: async () => ({ markdown: owner.state.text.text.toString() }),
						// The view never writes a whole text or replaces words: the agents' tools do.
						writeText: async () => null,
						edit: async () => null,
						send: async (args: SendArgs) => {
							sent.push(args);
							return answer(args);
						},
					};
				}),
			],
			// The plugin's page facet contributes a mention type and an entry renderer: their registries' plugins load.
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "pi.markdown-documents", facet: documentsWeb }],
			address: `/w/${PI}/t/${DOCUMENT}?view=${DocumentView}`,
		},
		context,
	);
	before?.(page);
	page.render(<Page />);
	await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-text], [data-text-editor]")));
	return { page, owner, sent };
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
	const range = document.createRange();
	range.setStart(start.text, start.offset);
	range.setEnd(end.text, end.offset);
	const selection = document.getSelection()!;
	selection.removeAllRanges();
	selection.addRange(range);
	document.dispatchEvent(new window.Event("selectionchange"));
}

/** Writes `text` as a comment on what is selected, and adds it. */
export async function comment(page: PageStandIns, text: string): Promise<void> {
	await waitFor(() =>
		assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null, "Comment offered"),
	);
	await page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment]")!);
	const field = await waitFor(
		() => document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")!,
	);
	fireEvent.change(field, { target: { value: text } });
	await page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment-add]")!);
	await waitFor(() =>
		assert.ok(document.querySelector("[data-markdown-documents-comment-form]") === null, "the form closed"),
	);
}

/** The comments listed to send, as their count. */
export function listed(): number {
	return Number(
		document.querySelector("[data-markdown-documents-comments]")?.getAttribute("data-markdown-documents-comments") ??
			0,
	);
}

/** The words `anchor` names in `owner`'s text now (`deleted` once all of them went), as the server's quote reads them. */
export function quoted(owner: TextOwnerStandIn, anchor: TextAnchor | undefined): string {
	if (anchor === undefined) return "deleted";
	assert.equal(anchor.lineage, owner.state.lineage, "an anchor of the text's lineage now");
	const { ids, text } = owner.state.text;
	const from = ids.indexOf({ bunchId: anchor.start[0], counter: anchor.start[1] }, "right");
	const to = ids.indexOf({ bunchId: anchor.end[0], counter: anchor.end[1] }, "left") + 1;
	return to > from ? text.sliceString(from, to) : "deleted";
}
