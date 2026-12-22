// A person's comments in the document view (`comments.tsx`, `comment-drafts.ts`, `placed-comments.ts`,
// `source-range.ts`, `rendered-text.ts`, `highlights.ts`) on page stand-ins over a stand-in of the text's owner
// (`view-stand-in.tsx`): no Comment without a selection; a selection inside one block gets Comment, its form quotes the
// words, Add lists the comment, and Send sends its anchor in the live text (just the words, the bold the reader doesn't
// see included; the blocks whole where the words can't be found), then clears them; the anchor follows another's typing
// before it and inside it, and across a fold the page saw; a comment whose words another deleted says so, goes without
// an anchor, and stays deleted across later folds whatever words the text has, while one deleted only by the person's
// own edit that the owner refuses keeps its anchor; one made on ids this page never saw folded (stored before a reload)
// is found again by its words; one on the second of overlapping matches is anchored on its own characters; a text with
// `\r\n` line breaks anchors the words selected; while their send is out they can't change; Send places the comments
// the slot keeps for its request after its flush (a deletion committed meanwhile stays one; gone from the slot, the
// comments go as clicked); a refused send keeps them to change and says why, and only a `textMoved` refusal is sent
// again; one out when the page was loaded again is sent again with the same id; a comment that can't be added any more
// keeps its form and words; Remove and Clear; comments not sent are still there when the view mounts again; their
// highlights are the view's own, on the copy of the words the comment is on, never past its anchor. In a browser:
// `documents.test.ts`. Run with `npm test -- ./plugins/markdown-documents/test/comments.stand-ins.test.tsx` (in
// `apps/roam`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { EditorView } from "@codemirror/view";
import { BACKGROUND_CONTEXT as context, invalid, thingsMessages } from "@earendil-works/pi-roam/v1";
import { slotOf } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { CommentDrafts, type DraftComment, draftsOf } from "../comment-drafts.ts";
import {
	comment,
	DOCUMENT,
	listed,
	openView,
	Page,
	quoted,
	select,
	shownText,
	type ViewOptions,
	type ViewStandIn,
} from "./view-stand-in.tsx";

let view: ViewStandIn | undefined;
afterEach(async () => {
	await view?.page.close(context);
	view = undefined;
});

/** A document of two paragraphs, the first with bold the reader doesn't see. */
const PLAN = "Ship the **first** step.\n\nThen the [rest](https://example.com) of it.";

/** A comment on `PLAN`'s first word, as the owner's first ids name it. */
const SHIP = {
	anchor: { lineage: "l1", start: ["0.0", 0], end: ["0.0", 3] },
	selected: "Ship",
	text: "Theirs",
} satisfies DraftComment;

/** Opens the view over `PLAN` (or `options.text`), its two paragraphs drawn. */
async function opened(options: Partial<ViewOptions> = {}): Promise<ViewStandIn> {
	view = await openView({ text: PLAN, ...options });
	await waitFor(() => assert.equal(document.querySelectorAll("[data-markdown-documents-text] p").length, 2));
	return view;
}

/** Clicks Send on the comments. */
async function send(v: ViewStandIn): Promise<void> {
	await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comments-send]")!);
}

/** What each comment sent names in the owner's text now, and what it says. */
function sentWords(v: ViewStandIn, index = 0): { words: string; text: string }[] {
	return (v.sent[index]?.comments ?? []).map(({ anchor, text }) => ({ words: quoted(v.owner, anchor), text }));
}

describe("a comment", () => {
	it("is offered only for a selection in the document", async () => {
		await opened();
		assert.ok(document.querySelector("[data-markdown-documents-comment]") === null, "nothing selected: no Comment");
		select(0, 9, 14);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null));
		document.getSelection()!.removeAllRanges();
		document.dispatchEvent(new window.Event("selectionchange"));
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") === null));
	});

	it("quotes the words, is listed, and is sent anchored on them in the live text, bold included; then cleared", async () => {
		const v = await opened();
		// "the first step": its bold is in the Markdown, not in what the reader selected.
		select(0, 5, 19);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null));
		await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment]")!);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-markdown-documents-quote]")?.textContent, "the first step"),
		);
		const field = document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")!;
		fireEvent.change(field, { target: { value: "Which step first?" } });
		await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment-add]")!);
		await waitFor(() => assert.equal(listed(), 1));
		await send(v);
		await waitFor(() => assert.equal(listed(), 0, "cleared once sent"));
		assert.equal(v.sent.length, 1);
		assert.deepEqual(sentWords(v), [{ words: "the **first** step", text: "Which step first?" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("covers its block whole where the words can't be found in the Markdown (across a link's address)", async () => {
		const v = await opened();
		select(1, 0, 16);
		await comment(v.page, "Which rest?");
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.deepEqual(sentWords(v), [{ words: "Then the [rest](https://example.com) of it.", text: "Which rest?" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("follows another's typing before it and inside it, and across a fold this page saw", async () => {
		const v = await opened();
		select(0, 9, 14);
		await comment(v.page, "Why first?");
		// Ben types above the comment's words, then inside them; the owner then folds the text's ids.
		v.owner.replace(0, 0, "Now: ");
		const inside = v.owner.state.text.text.toString().indexOf("first") + 2;
		v.owner.replace(inside, inside, "-");
		await waitFor(() => assert.match(shownText(), /Now: Ship the fi-rst step\./));
		v.owner.fold("l2");
		await waitFor(() =>
			assert.equal(slotOf(v.page.host, CommentDrafts, DOCUMENT).read()?.comments[0]?.anchor?.lineage, "l2"),
		);
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.deepEqual(sentWords(v), [{ words: "fi-rst", text: "Why first?" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("whose words another deleted says so, and is sent without an anchor", async () => {
		const v = await opened();
		select(0, 9, 14);
		await comment(v.page, "Why first?");
		const at = v.owner.state.text.text.toString().indexOf("**first** ");
		v.owner.replace(at, at + "**first** ".length, "");
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-markdown-documents-draft-deleted]")?.textContent ?? "",
				/This text was deleted from the document\./,
			),
		);
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.deepEqual(v.sent[0]?.comments, [{ text: "Why first?" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("seen deleted stays deleted across later folds, though its words are elsewhere in the text", async () => {
		const v = await opened({ text: "one first\n\ntwo first" });
		select(1, 4, 9);
		await comment(v.page, "Only the second one");
		const at = v.owner.state.text.text.toString().lastIndexOf("first");
		v.owner.replace(at, at + "first".length, "");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-markdown-documents-draft-deleted]") !== null, "said deleted"),
		);
		// Two folds: an anchor kept would be lost after the second, and found again on the first paragraph's word.
		v.owner.fold("l2");
		v.owner.type("X");
		await waitFor(() => assert.match(shownText(), /X/));
		v.owner.fold("l3");
		v.owner.type("Y");
		await waitFor(() => assert.match(shownText(), /Y/));
		assert.ok(document.querySelector("[data-markdown-documents-draft-deleted]") !== null, "still deleted");
		await send(v);
		await waitFor(() => assert.equal(listed(), 0));
		assert.deepEqual(v.sent[0]?.comments, [{ text: "Only the second one" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("made on ids folded before this page opened is found again by its words, and anchored anew", async () => {
		const v = await opened({
			before: (page) =>
				slotOf(page.host, CommentDrafts, DOCUMENT).set(
					draftsOf([
						{
							anchor: { lineage: "gone", start: ["9.0", 0], end: ["9.0", 3] },
							selected: "step",
							text: "Which step?",
						},
					]),
				),
		});
		await waitFor(() =>
			assert.equal(slotOf(v.page.host, CommentDrafts, DOCUMENT).read()?.comments[0]?.anchor?.lineage, "l1"),
		);
		assert.ok(document.querySelector("[data-markdown-documents-draft-deleted]") === null, "not deleted");
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.deepEqual(sentWords(v), [{ words: "step", text: "Which step?" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("anchors the words selected in a text with `\\r\\n` line breaks", async () => {
		const v = await opened({ text: "Ship the first step.\r\n\r\nThen the rest of it." });
		select(1, 9, 13);
		await comment(v.page, "Which rest?");
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.deepEqual(sentWords(v), [{ words: "rest", text: "Which rest?" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("can't change while their send is out: no Comment, no Remove, no Clear", async () => {
		const answer = Promise.withResolvers<null>();
		const v = await opened({ answer: () => answer.promise });
		select(0, 0, 4);
		await comment(v.page, "First");
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		select(0, 9, 14);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-selected]") !== null));
		assert.ok(document.querySelector("[data-markdown-documents-comment]") === null, "no Comment while it is out");
		assert.ok(document.querySelector<HTMLButtonElement>("[data-markdown-documents-draft-remove]")?.disabled);
		assert.ok(document.querySelector<HTMLButtonElement>("[data-markdown-documents-comments-clear]")?.disabled);
		answer.resolve(null);
		await waitFor(() => assert.equal(listed(), 0, "placed: they go"));
		assert.deepEqual(v.page.errors, []);
	});

	it("are kept to change when their send is refused, and say why", async () => {
		const v = await opened({
			answer: async () => {
				throw new Error("markdown-documents: you may not send to this session's agent");
			},
		});
		select(0, 0, 4);
		await comment(v.page, "First");
		await send(v);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-markdown-documents-comments] [data-error-line]")?.textContent ?? "",
				/may not send/,
			),
		);
		assert.equal(listed(), 1, "kept");
		assert.equal(
			document.querySelector<HTMLButtonElement>("[data-markdown-documents-draft-remove]")?.disabled,
			false,
		);
		assert.deepEqual(v.page.errors, []);
	});

	it('made on the second of overlapping matches (the last "ana" of "banana") is anchored on its own characters', async () => {
		const v = await opened({ text: "banana\n\ntwo words" });
		select(0, 3, 6);
		await comment(v.page, "The second ana");
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.equal(v.sent[0]?.comments[0]?.anchor?.start[1], 3, "the seed's id of the fourth character");
		assert.deepEqual(v.page.errors, []);
	});

	it("deleted only by the person's own edit, which the owner refuses, keeps its anchor: shown deleted meanwhile, sent on its words", async () => {
		const gate = Promise.withResolvers<never>(),
			start = Promise.withResolvers<void>();
		const v = await opened({
			editAnswer: () => {
				start.resolve();
				return gate.promise;
			},
		});
		select(0, 0, 4);
		await comment(v.page, "This word");
		await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-edit]")!);
		const cm = await waitFor(() => {
			const element = document
				.querySelector("[data-text-editor]")
				?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
			assert.ok(element !== null && element !== undefined, "the editor is drawn");
			return EditorView.findFromDOM(element)!;
		});
		cm.dispatch({ changes: { from: 0, to: 4, insert: "replacement" } });
		await start.promise;
		await waitFor(() =>
			assert.ok(document.querySelector("[data-markdown-documents-draft-deleted]") !== null, "shown deleted"),
		);
		gate.reject(invalid("args", "too long", { message: thingsMessages.message("textTooLong") }));
		await waitFor(() => assert.equal(cm.state.doc.toString(), PLAN));
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.deepEqual(sentWords(v), [{ words: "Ship", text: "This word" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("sent after a flush that waited go as the slot keeps them then: a deletion committed meanwhile stays one across two folds", async () => {
		const gate = Promise.withResolvers<void>(),
			start = Promise.withResolvers<void>();
		const v = await opened({
			text: "one first\n\ntwo first",
			holdBatch: () => {
				start.resolve();
				return gate.promise;
			},
		});
		select(1, 4, 9);
		await comment(v.page, "Only the second one");
		const drafts = slotOf(v.page.host, CommentDrafts, DOCUMENT);
		await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-edit]")!);
		const cm = await waitFor(() => {
			const element = document
				.querySelector("[data-text-editor]")
				?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
			assert.ok(element !== null && element !== undefined, "the editor is drawn");
			return EditorView.findFromDOM(element)!;
		});
		try {
			cm.dispatch({ changes: { from: 0, insert: "!" } });
			await start.promise;
			await send(v);
			await waitFor(() => assert.ok(drafts.read()?.sending));
			v.owner.replace(15, 20, "");
			await waitFor(() => assert.equal(drafts.read()?.comments[0]?.anchor, null));
			v.owner.fold("l2");
			v.owner.type("X");
			await waitFor(() => assert.match(cm.state.doc.toString(), /X/));
			v.owner.fold("l3");
			v.owner.type("Y");
			await waitFor(() => assert.match(cm.state.doc.toString(), /Y/));
			assert.equal(drafts.read()?.comments[0]?.anchor, null);
			assert.equal(v.sent.length, 0);
		} finally {
			gate.resolve();
		}
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.deepEqual(sentWords(v), [{ words: "deleted", text: "Only the second one" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("sent after a flush that waited go as clicked when the slot holds their request no more", async () => {
		const gate = Promise.withResolvers<void>();
		const start = Promise.withResolvers<void>();
		const v = await opened({
			holdBatch: () => {
				start.resolve();
				return gate.promise;
			},
		});
		select(0, 0, 4);
		await comment(v.page, "Mine");
		const drafts = slotOf(v.page.host, CommentDrafts, DOCUMENT);
		const clicked = drafts.read()!.requestId;
		await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-edit]")!);
		const cm = await waitFor(() => {
			const element = document
				.querySelector("[data-text-editor]")
				?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
			assert.ok(element !== null && element !== undefined, "the editor is drawn");
			return EditorView.findFromDOM(element)!;
		});
		try {
			cm.dispatch({ changes: { from: PLAN.length, insert: "!" } });
			await start.promise;
			await send(v);
			await waitFor(() => assert.equal(drafts.read()?.sending, true));
			// Another pane replaces the comments with its own while the flush waits.
			drafts.set({ requestId: "theirs", sending: false, comments: [SHIP] });
		} finally {
			gate.resolve();
		}
		await waitFor(() => assert.equal(v.sent.length, 1));
		assert.equal(v.sent[0]?.requestId, clicked, "the clicked request, placed once");
		assert.deepEqual(sentWords(v), [{ words: "Ship", text: "Mine" }]);
		assert.equal(drafts.read()?.requestId, "theirs", "the other pane's comments stay");
		assert.deepEqual(v.page.errors, []);
	});

	it("refused `textMoved` (a fold this page hadn't seen) are sent again once, anchored as the text names them now", async () => {
		let calls = 0;
		const v = await opened({
			answer: async () => {
				if (++calls > 1) return null;
				// The owner folded before the send reached it: the fold's row is out before the refusal.
				view!.owner.fold("l2");
				throw invalid("args", "text: an anchor of a lineage the text has left", {
					message: thingsMessages.message("textMoved"),
				});
			},
		});
		select(0, 0, 4);
		await comment(v.page, "Why");
		await send(v);
		await waitFor(() => assert.equal(listed(), 0, "placed the second time"));
		assert.deepEqual(
			v.sent.map(({ comments }) => comments[0]?.anchor?.lineage),
			["l1", "l2"],
		);
		assert.deepEqual(sentWords(v, 1), [{ words: "Ship", text: "Why" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("are sent again only when refused `textMoved`, never for another refusal after a fold", async () => {
		const answer = Promise.withResolvers<null>();
		const v = await opened({ answer: () => answer.promise });
		select(0, 0, 4);
		await comment(v.page, "Why");
		await send(v);
		await waitFor(() => assert.equal(v.sent.length, 1));
		// A fold while the send is out names the anchor anew; the send is then refused for another reason.
		v.owner.fold("l2");
		await waitFor(() =>
			assert.equal(slotOf(v.page.host, CommentDrafts, DOCUMENT).read()?.comments[0]?.anchor?.lineage, "l2"),
		);
		answer.reject(new Error("markdown-documents: the comments are too long"));
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-markdown-documents-comments] [data-error-line]")?.textContent ?? "",
				/too long/,
			),
		);
		assert.equal(v.sent.length, 1, "sent once");
		assert.deepEqual(v.page.errors, []);
	});

	it("whose send was out when the page was loaded again are sent again with the same id, and can't change meanwhile", async () => {
		// What a reload finds: the comments kept as being sent, no call of this page out.
		const v = await opened({
			before: (page) =>
				slotOf(page.host, CommentDrafts, DOCUMENT).set({
					requestId: "kept",
					sending: true,
					comments: [{ ...SHIP, text: "Once" }],
				}),
		});
		await waitFor(() => assert.equal(listed(), 1));
		assert.ok(document.querySelector<HTMLButtonElement>("[data-markdown-documents-draft-remove]")?.disabled);
		await send(v);
		await waitFor(() => assert.equal(listed(), 0));
		assert.deepEqual(
			v.sent.map(({ requestId }) => requestId),
			["kept"],
			"the same id: the server places a send it placed before once",
		);
		assert.deepEqual(sentWords(v), [{ words: "Ship", text: "Once" }]);
		assert.deepEqual(v.page.errors, []);
	});

	it("that can't be added any more keeps its form and words, and says why", async () => {
		const v = await opened();
		select(0, 0, 4);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null));
		await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment]")!);
		const field = await waitFor(
			() => document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")!,
		);
		fireEvent.change(field, { target: { value: "Mine" } });
		// Another pane sent its comments meanwhile: they are out, and take no new one.
		slotOf(v.page.host, CommentDrafts, DOCUMENT).set({ requestId: "theirs", sending: true, comments: [SHIP] });
		await v.page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment-add]")!);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-markdown-documents-comment-form] [data-error-line]")?.textContent ?? "",
				/can't be added/,
			),
		);
		assert.equal(
			document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")?.value,
			"Mine",
		);
		assert.equal(slotOf(v.page.host, CommentDrafts, DOCUMENT).read()?.comments[0]?.text, "Theirs", "theirs kept");
		assert.deepEqual(v.page.errors, []);
	});

	it("is removed one by one, or all with Clear all", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "One");
		select(0, 9, 14);
		await comment(v.page, "Two");
		await waitFor(() => assert.equal(listed(), 2));
		await v.page.user.click(document.querySelector<HTMLElement>('[data-markdown-documents-draft-remove="0"]')!);
		await waitFor(() => assert.equal(listed(), 1));
		assert.match(document.querySelector("[data-markdown-documents-draft]")?.textContent ?? "", /Two/);
		const clear = document.querySelector<HTMLButtonElement>("[data-markdown-documents-comments-clear]")!;
		assert.equal(clear.textContent, "Clear all");
		await v.page.user.click(clear);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comments]") === null));
		assert.deepEqual(v.page.errors, []);
	});

	it("not sent is still there when the view mounts again", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "Kept");
		v.page.render(<p>elsewhere</p>);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comments]") === null));
		v.page.render(<Page />);
		await waitFor(() => assert.equal(listed(), 1));
		assert.match(document.querySelector("[data-markdown-documents-draft]")?.textContent ?? "", /Kept/);
		assert.deepEqual(v.page.errors, []);
	});
});

describe("the highlights of comments not sent", () => {
	it("are each view's own in the page's one highlight: a view gone takes back only its ranges", async () => {
		const highlights = new Map<string, Set<Range>>();
		try {
			// jsdom's `CSS` has no custom highlights: on this page's window, a registry and a highlight that keep ranges as
			// the browser's do, taken back after (stand-in files share their process).
			const v = await opened();
			Object.defineProperty(globalThis.CSS, "highlights", { value: highlights, configurable: true });
			Object.defineProperty(globalThis, "Highlight", { value: Set, configurable: true, writable: true });
			// Another view's range, there before this one's.
			const theirs = document.createRange();
			highlights.set("pi-markdown-documents-comments", new Set([theirs]));
			select(0, 0, 4);
			await comment(v.page, "Mine");
			const ranges = () => highlights.get("pi-markdown-documents-comments")?.size ?? 0;
			await waitFor(() => assert.equal(ranges(), 2, "both views' words"));
			v.page.render(<p>elsewhere</p>);
			await waitFor(() => assert.equal(ranges(), 1, "the other view's words stay"));
			assert.ok(highlights.get("pi-markdown-documents-comments")?.has(theirs));
			assert.deepEqual(v.page.errors, []);
		} finally {
			Reflect.deleteProperty(globalThis.CSS, "highlights");
			Reflect.deleteProperty(globalThis, "Highlight");
		}
	});

	it("stay on the copy of the words the comment is on when the same words are written before it", async () => {
		const highlights = new Map<string, Set<Range>>();
		try {
			const v = await opened({ text: "one first\n\ntwo words" });
			Object.defineProperty(globalThis.CSS, "highlights", { value: highlights, configurable: true });
			Object.defineProperty(globalThis, "Highlight", { value: Set, configurable: true, writable: true });
			select(0, 4, 9);
			await comment(v.page, "Only this word");
			const painted = () => [...(highlights.get("pi-markdown-documents-comments") ?? [])][0];
			await waitFor(() => assert.equal(painted()?.toString(), "first"));
			v.owner.replace(0, 0, "first ");
			await waitFor(() => assert.match(shownText(), /first one first/));
			// The words before the painted range: the copy written before the comment's is not it.
			const before = () => {
				const p = document.querySelector("[data-markdown-documents-text] p")!;
				const range = document.createRange();
				range.setStart(p, 0);
				range.setEnd(painted()!.startContainer, painted()!.startOffset);
				return range.toString();
			};
			await waitFor(() => assert.equal(before(), "first one "));
			assert.equal(painted()?.toString(), "first");
			assert.deepEqual(v.page.errors, []);
		} finally {
			Reflect.deleteProperty(globalThis.CSS, "highlights");
			Reflect.deleteProperty(globalThis, "Highlight");
		}
	});

	it("never extend past the comment's anchor onto other words once part of its words was deleted", async () => {
		const v = await opened({ text: "one firstst\n\ntwo words" });
		const highlights = new Map<string, Set<Range>>();
		try {
			Object.defineProperty(globalThis.CSS, "highlights", { value: highlights, configurable: true });
			Object.defineProperty(globalThis, "Highlight", { value: Set, configurable: true, writable: true });
			select(0, 4, 9);
			await comment(v.page, "Only the first");
			const painted = () => [...(highlights.get("pi-markdown-documents-comments") ?? [])][0];
			await waitFor(() => assert.equal(painted()?.toString(), "first"));
			v.owner.replace(7, 9, "");
			await waitFor(() =>
				assert.equal(document.querySelector("[data-markdown-documents-text] p")?.textContent, "one first"),
			);
			const word = painted()?.toString();
			await send(v);
			await waitFor(() => assert.equal(v.sent.length, 1));
			assert.deepEqual({ word, quoted: sentWords(v)[0]?.words }, { word: undefined, quoted: "fir" });
			assert.deepEqual(v.page.errors, []);
		} finally {
			Reflect.deleteProperty(globalThis.CSS, "highlights");
			Reflect.deleteProperty(globalThis, "Highlight");
		}
	});
});
