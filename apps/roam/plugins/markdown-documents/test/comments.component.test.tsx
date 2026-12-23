// A person's comments in the document view (`comments.tsx`, `comment-drafts.ts`, `placed-comments.ts`,
// `source-range.ts`, `rendered-text.ts`, `highlights.ts`) in a page of its own on the real server (`document-page.tsx`),
// the document living in a session, whose agent a send reaches: no Comment without a selection; a selection inside one block gets Comment, its form quotes the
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
// highlights are the view's own, on the copy of the words the comment is on, never past its anchor. At both widths:
// `comments.test.ts`; what the agent reads: `send.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { invalid, thingsMessages } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { type Doc, folds, lineageOf, quoted, replaces, textOf, types } from "../../../test/document-text.node.ts";
import { gone, present } from "../../../test/world-page.tsx";
import { type DraftComment, draftsOf } from "../comment-drafts.ts";
import { DocumentKind } from "../contract.ts";
import {
	comment,
	type DocumentOptions,
	editor,
	listed,
	type Opened,
	openDocument,
	Page,
	press,
	select,
	send,
	sent,
	shownText,
	writeComment,
} from "./document-page.tsx";

/** A document of two paragraphs, the first with bold the reader doesn't see. */
const PLAN = "Ship the **first** step.\n\nThen the [rest](https://example.com) of it.";

/** A comment on `PLAN`'s first word in `doc`, as its first ids name it. */
const onShip = async (doc: Doc, text: string): Promise<DraftComment> => ({
	anchor: { lineage: await lineageOf(doc), start: ["0.0", 0], end: ["0.0", 3] },
	selected: "Ship",
	text,
});

const COMMENT = "[data-markdown-documents-comment]";
const DELETED = "[data-markdown-documents-draft-deleted]";
const REFUSED = "[data-markdown-documents-comments] [data-error-line]";

/** Opens the view over `PLAN` (or `options.text`), its two paragraphs drawn. */
async function opened(options: Partial<DocumentOptions> = {}): Promise<Opened> {
	const at = await openDocument({ text: PLAN, ...options });
	await waitFor(() => assert.equal(document.querySelectorAll("[data-markdown-documents-text] p").length, 2));
	return at;
}

/** The lineage the page keeps the first comment's anchor on. */
const keptOn = ({ drafts }: Opened) => drafts.read()?.comments[0]?.anchor?.lineage;

/** Whether the first comment can be removed. */
const removable = async () => !(await present("[data-markdown-documents-draft-remove]")).matches(":disabled");

/** What each comment of the page's send `index` names in the text now, and what it says. */
const sentWords = ({ page, doc }: Opened, index = 0) =>
	Promise.all(
		(sent(page)[index]?.comments ?? []).map(async ({ anchor, text }) => ({
			words: await quoted(doc, anchor ?? null),
			text,
		})),
	);

/** Waits until the page sent `count` times. */
const sends = (at: Opened, count = 1) => waitFor(() => assert.equal(sent(at.page).length, count));

describe("a comment", () => {
	it("is offered only for a selection in the document", async () => {
		await opened();
		assert.ok(document.querySelector(COMMENT) === null, "nothing selected: no Comment");
		select(0, 9, 14);
		await present(COMMENT);
		document.getSelection()!.removeAllRanges();
		await gone(COMMENT);
	});

	it("quotes the words, is listed, and is sent anchored on them in the live text, bold included; then cleared", async () => {
		const v = await opened();
		// "the first step": its bold is in the Markdown, not in what the reader selected.
		select(0, 5, 19);
		await writeComment(v.page, "Which step first?");
		assert.equal((await present("[data-markdown-documents-quote]")).textContent, "the first step");
		await press(v.page, "[data-markdown-documents-comment-add]");
		await waitFor(() => assert.equal(listed(), 1));
		await send(v.page);
		await waitFor(() => assert.equal(listed(), 0, "cleared once sent"));
		assert.equal(sent(v.page).length, 1);
		assert.deepEqual(await sentWords(v), [{ words: "the **first** step", text: "Which step first?" }]);
	});

	it("covers its block whole where the words can't be found in the Markdown (across a link's address)", async () => {
		const v = await opened();
		select(1, 0, 16);
		await comment(v.page, "Which rest?");
		await send(v.page);
		await sends(v);
		assert.deepEqual(await sentWords(v), [
			{ words: "Then the [rest](https://example.com) of it.", text: "Which rest?" },
		]);
	});

	it("follows another's typing before it and inside it, and across a fold this page saw", async () => {
		const v = await opened();
		select(0, 9, 14);
		await comment(v.page, "Why first?");
		// Ben types above the comment's words, then inside them; the owner then folds the text's ids.
		await replaces(v.doc, 0, 0, "Now: ");
		const inside = (await textOf(v.doc)).indexOf("first") + 2;
		await replaces(v.doc, inside, inside, "-");
		await waitFor(() => assert.match(shownText(), /Now: Ship the fi-rst step\./));
		const folded = await folds(v.doc);
		await waitFor(() => assert.equal(keptOn(v), folded));
		await send(v.page);
		await sends(v);
		assert.deepEqual(await sentWords(v), [{ words: "fi-rst", text: "Why first?" }]);
	});

	it("whose words another deleted says so, and is sent without an anchor", async () => {
		const v = await opened();
		select(0, 9, 14);
		await comment(v.page, "Why first?");
		const at = (await textOf(v.doc)).indexOf("**first** ");
		await replaces(v.doc, at, at + "**first** ".length, "");
		assert.match((await present(DELETED)).textContent ?? "", /Its text was deleted\./);
		await send(v.page);
		await sends(v);
		assert.deepEqual(sent(v.page)[0]?.comments, [{ text: "Why first?" }]);
	});

	it("seen deleted stays deleted across later folds, though its words are elsewhere in the text", async () => {
		const v = await opened({ text: "one first\n\ntwo first" });
		select(1, 4, 9);
		await comment(v.page, "Only the second one");
		const at = (await textOf(v.doc)).lastIndexOf("first");
		await replaces(v.doc, at, at + "first".length, "");
		await present(DELETED);
		// Two folds: an anchor kept would be lost after the second, and found again on the first paragraph's word.
		await folds(v.doc);
		await types(v.doc, "X");
		await waitFor(() => assert.match(shownText(), /X/));
		await folds(v.doc);
		await types(v.doc, "Y");
		await waitFor(() => assert.match(shownText(), /Y/));
		assert.ok(document.querySelector(DELETED) !== null, "still deleted");
		await send(v.page);
		await waitFor(() => assert.equal(listed(), 0));
		assert.deepEqual(sent(v.page)[0]?.comments, [{ text: "Only the second one" }]);
	});

	it("made on ids folded before this page opened is found again by its words, and anchored anew", async () => {
		const v = await opened({
			before: ({ drafts }) =>
				void drafts.set(
					draftsOf([
						{
							anchor: { lineage: "gone", start: ["9.0", 0], end: ["9.0", 3] },
							selected: "step",
							text: "Which step?",
						},
					]),
				),
		});
		const now = await lineageOf(v.doc);
		await waitFor(() => assert.equal(keptOn(v), now));
		assert.ok(document.querySelector(DELETED) === null, "not deleted");
		await send(v.page);
		await sends(v);
		assert.deepEqual(await sentWords(v), [{ words: "step", text: "Which step?" }]);
	});

	it("anchors the words selected in a text with `\\r\\n` line breaks", async () => {
		const v = await opened({ text: "Ship the first step.\r\n\r\nThen the rest of it." });
		select(1, 9, 13);
		await comment(v.page, "Which rest?");
		await send(v.page);
		await sends(v);
		assert.deepEqual(await sentWords(v), [{ words: "rest", text: "Which rest?" }]);
	});

	it("can't change while their send is out: no Comment, no Remove, no Clear", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "First");
		const out = v.page.calls.hold(DocumentKind.contract, "send");
		await send(v.page);
		await out.made;
		select(0, 9, 14);
		await present("[data-markdown-documents-selected]");
		assert.ok(document.querySelector(COMMENT) === null, "no Comment while it is out");
		assert.equal(await removable(), false);
		assert.ok((await present("[data-markdown-documents-comments-clear]")).matches(":disabled"));
		out.release();
		await waitFor(() => assert.equal(listed(), 0, "placed: they go"));
	});

	it("are kept to change when their send is refused, and say why", async () => {
		// A reader of the session who may not send to its agent.
		const v = await opened({ role: "viewer" });
		select(0, 0, 4);
		await comment(v.page, "First");
		await send(v.page);
		assert.match((await present(REFUSED)).textContent ?? "", /You may not send messages to this session's agent\./);
		assert.equal(listed(), 1, "kept");
		assert.equal(await removable(), true);
	});

	it('made on the second of overlapping matches (the last "ana" of "banana") is anchored on its own characters', async () => {
		const v = await opened({ text: "banana\n\ntwo words" });
		select(0, 3, 6);
		await comment(v.page, "The second ana");
		await send(v.page);
		await sends(v);
		assert.equal(sent(v.page)[0]?.comments[0]?.anchor?.start[1], 3, "the seed's id of the fourth character");
	});

	it("deleted only by the person's own edit, which the owner refuses, keeps its anchor: shown deleted meanwhile, sent on its words", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "This word");
		await press(v.page, "[data-markdown-documents-edit]");
		const cm = await editor();
		const batch = v.page.calls.hold(DocumentKind.contract, "textEdit");
		cm.dispatch({ changes: { from: 0, to: 4, insert: "replacement" } });
		await batch.made;
		await present(DELETED);
		batch.refuse(invalid("args", "too long", { message: thingsMessages.message("textTooLong") }));
		await waitFor(() => assert.equal(cm.state.doc.toString(), PLAN));
		await send(v.page);
		await sends(v);
		assert.deepEqual(await sentWords(v), [{ words: "Ship", text: "This word" }]);
	});

	it("sent after a flush that waited go as the slot keeps them then: a deletion committed meanwhile stays one across two folds", async () => {
		const v = await opened({ text: "one first\n\ntwo first" });
		select(1, 4, 9);
		await comment(v.page, "Only the second one");
		await press(v.page, "[data-markdown-documents-edit]");
		const cm = await editor();
		// The person's typing waits: its batch, and the one made of it anew after each fold.
		const waiting = [v.page.calls.hold(DocumentKind.contract, "textEdit")];
		cm.dispatch({ changes: { from: 0, insert: "!" } });
		await waiting[0]!.made;
		await send(v.page);
		await waitFor(() => assert.ok(v.drafts.read()?.sending));
		await replaces(v.doc, 15, 20, "");
		await waitFor(() => assert.equal(v.drafts.read()?.comments[0]?.anchor, null));
		for (const typed of ["X", "Y"]) {
			const again = v.page.calls.hold(DocumentKind.contract, "textEdit");
			waiting.push(again);
			await folds(v.doc);
			await types(v.doc, typed);
			await waitFor(() => assert.ok(cm.state.doc.toString().includes(typed)));
			await again.made;
		}
		assert.equal(v.drafts.read()?.comments[0]?.anchor, null);
		assert.equal(sent(v.page).length, 0);
		for (const batch of waiting) batch.release();
		await sends(v);
		assert.deepEqual(await sentWords(v), [{ words: "deleted", text: "Only the second one" }]);
		await waitFor(async () => assert.match(await textOf(v.doc), /^!one first/, "the edit that waited is kept"));
	});

	it("sent after a flush that waited go as clicked when the slot holds their request no more", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "Mine");
		const clicked = v.drafts.read()!.requestId;
		await press(v.page, "[data-markdown-documents-edit]");
		const cm = await editor();
		const batch = v.page.calls.hold(DocumentKind.contract, "textEdit");
		cm.dispatch({ changes: { from: PLAN.length, insert: "!" } });
		await batch.made;
		await send(v.page);
		await waitFor(() => assert.equal(v.drafts.read()?.sending, true));
		// Another pane replaces the comments with its own while the flush waits.
		v.drafts.set({ requestId: "theirs", sending: false, comments: [await onShip(v.doc, "Theirs")] });
		batch.release();
		await sends(v);
		assert.equal(sent(v.page)[0]?.requestId, clicked, "the clicked request, placed once");
		assert.deepEqual(await sentWords(v), [{ words: "Ship", text: "Mine" }]);
		assert.equal(v.drafts.read()?.requestId, "theirs", "the other pane's comments stay");
	});

	it("refused `textMoved` (a fold this page hadn't seen) are sent again once, anchored as the text names them now", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "Why");
		const before = await lineageOf(v.doc);
		const first = v.page.calls.hold(DocumentKind.contract, "send");
		await send(v.page);
		await first.made;
		// The owner folds before the send reaches it, which then refuses it.
		const folded = await folds(v.doc);
		first.release();
		await waitFor(() => assert.equal(listed(), 0, "placed the second time"));
		assert.deepEqual(
			sent(v.page).map(({ comments }) => comments[0]?.anchor?.lineage),
			[before, folded],
		);
		assert.deepEqual(await sentWords(v, 1), [{ words: "Ship", text: "Why" }]);
	});

	it("are sent again only when refused `textMoved`, never for another refusal after a fold", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "Why");
		const first = v.page.calls.hold(DocumentKind.contract, "send");
		await send(v.page);
		await first.made;
		// A fold while the send is out names the anchor anew; the send is then refused for another reason.
		const folded = await folds(v.doc);
		await waitFor(() => assert.equal(keptOn(v), folded));
		first.refuse(new Error("markdown-documents: the comments are too long"));
		assert.match((await present(REFUSED)).textContent ?? "", /too long/);
		await v.page.loaded();
		assert.equal(sent(v.page).length, 1, "sent once");
	});

	it("whose send was out when the page was loaded again are sent again with the same id, and can't change meanwhile", async () => {
		// What a reload finds: the comments kept as being sent, no call of this page out.
		const v = await opened({
			before: async ({ drafts, doc }) =>
				void drafts.set({ requestId: "kept", sending: true, comments: [await onShip(doc, "Once")] }),
		});
		await waitFor(() => assert.equal(listed(), 1));
		assert.equal(await removable(), false);
		await send(v.page);
		await waitFor(() => assert.equal(listed(), 0));
		assert.deepEqual(
			sent(v.page).map(({ requestId }) => requestId),
			["kept"],
			"the same id: the server places a send it placed before once",
		);
		assert.deepEqual(await sentWords(v), [{ words: "Ship", text: "Once" }]);
	});

	it("that can't be added any more keeps its form and words, and says why", async () => {
		const v = await opened();
		select(0, 0, 4);
		await writeComment(v.page, "Mine");
		// Another pane sent its comments meanwhile: they are out, and take no new one.
		v.drafts.set({ requestId: "theirs", sending: true, comments: [await onShip(v.doc, "Theirs")] });
		await press(v.page, "[data-markdown-documents-comment-add]");
		assert.match(
			(await present("[data-markdown-documents-comment-form] [data-error-line]")).textContent ?? "",
			/can't be added now/,
		);
		const field = (await present("[data-markdown-documents-comment-text]")) as HTMLTextAreaElement;
		assert.equal(field.value, "Mine");
		assert.equal(v.drafts.read()?.comments[0]?.text, "Theirs", "theirs kept");
	});

	it("is removed one by one, or all with Clear all", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "One");
		select(0, 9, 14);
		await comment(v.page, "Two");
		await waitFor(() => assert.equal(listed(), 2));
		await press(v.page, '[data-markdown-documents-draft-remove="0"]');
		await waitFor(() => assert.equal(listed(), 1));
		assert.match((await present("[data-markdown-documents-draft]")).textContent ?? "", /Two/);
		const clear = "[data-markdown-documents-comments-clear]";
		assert.equal((await present(clear)).textContent, "Clear all");
		await press(v.page, clear);
		await gone("[data-markdown-documents-comments]");
	});

	it("not sent is still there when the view mounts again", async () => {
		const v = await opened();
		select(0, 0, 4);
		await comment(v.page, "Kept");
		v.page.render(<p>elsewhere</p>);
		await gone("[data-markdown-documents-comments]");
		v.page.render(<Page />);
		await waitFor(() => assert.equal(listed(), 1));
		assert.match((await present("[data-markdown-documents-draft]")).textContent ?? "", /Kept/);
	});
});

/** The page's one highlight of comments not sent. */
const HIGHLIGHT = "pi-markdown-documents-comments";

/** The first range highlighted: of the one view there is. */
const painted = () => [...(CSS.highlights.get(HIGHLIGHT) ?? [])][0] as Range | undefined;

describe("the highlights of comments not sent", () => {
	it("are each view's own in the page's one highlight: a view gone takes back only its ranges", async () => {
		const v = await opened();
		// Another view's range, there before this one's.
		const theirs = document.createRange();
		CSS.highlights.set(HIGHLIGHT, new Highlight(theirs));
		select(0, 0, 4);
		await comment(v.page, "Mine");
		const ranges = () => CSS.highlights.get(HIGHLIGHT)?.size ?? 0;
		await waitFor(() => assert.equal(ranges(), 2, "both views' words"));
		v.page.render(<p>elsewhere</p>);
		await waitFor(() => assert.equal(ranges(), 1, "the other view's words stay"));
		assert.ok(CSS.highlights.get(HIGHLIGHT)?.has(theirs));
	});

	it("stay on the copy of the words the comment is on when the same words are written before it", async () => {
		const v = await opened({ text: "one first\n\ntwo words" });
		select(0, 4, 9);
		await comment(v.page, "Only this word");
		await waitFor(() => assert.equal(painted()?.toString(), "first"));
		await replaces(v.doc, 0, 0, "first ");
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
	});

	it("never extend past the comment's anchor onto other words once part of its words was deleted", async () => {
		const v = await opened({ text: "one firstst\n\ntwo words" });
		select(0, 4, 9);
		await comment(v.page, "Only the first");
		await waitFor(() => assert.equal(painted()?.toString(), "first"));
		await replaces(v.doc, 7, 9, "");
		await waitFor(() =>
			assert.equal(document.querySelector("[data-markdown-documents-text] p")?.textContent, "one first"),
		);
		const word = painted()?.toString();
		await send(v.page);
		await sends(v);
		assert.deepEqual({ word, quoted: (await sentWords(v))[0]?.words }, { word: undefined, quoted: "fir" });
	});
});
