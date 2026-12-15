// A person's comments in the document view (`comments.tsx`, `comment-drafts.ts`, `source-range.ts`) on page stand-ins:
// no Comment without a selection; a selection inside one block gets Comment, its form quotes the words, Add lists the
// comment, and Send sends the version and each comment's place in the Markdown (just the words, the bold the reader
// doesn't see included; the blocks whole where the words can't be found), then clears them; while their send is out
// they can't change; a refused send keeps them to change and says why; one out when the page was loaded again is sent
// again with the same id; a comment that can't be added any more keeps its form and words; Remove and Clear; comments on another
// version than the one shown take no new one and say so; comments not sent are still there when the view mounts again. In a browser:
// `comments.test.ts`. Run with `node --conditions=source --import @earendil-works/p4/v1/testing/page --test
// plugins/markdown-documents/test/comments.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { slotOf } from "@earendil-works/p4/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { CommentDrafts, draftsOf } from "../comment-drafts.ts";
import { type DocumentId, DocumentKind, type SendArgs } from "../contract.ts";
import type { ShownVersion } from "../document-route.ts";
import { DocumentScreen } from "../document-view.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The document in every case. */
const DOCUMENT = ids.thing("d1", DocumentKind);

/** A document of two paragraphs, the first with bold the reader doesn't see. */
const PLAN = "Ship the **first** step.\n\nThen the [rest](https://example.com) of it.";

/** A Read over `versions`, its sends recorded in `sent` and answered by `answer`. */
function readOf(versions: readonly string[], sent: SendArgs[], answer: () => Promise<null> = async () => null) {
	return {
		readVersion: async ({ version }: { readonly version?: number }) => {
			const number = version ?? versions.length;
			return { version: number, writtenAt: 0, markdown: versions[number - 1] ?? "" };
		},
		send: async (args: SendArgs) => {
			sent.push(args);
			return answer();
		},
	};
}

/** The view at `shown` over a document whose newest version is `newest` (the view's props as a host gives them). */
function View({
	newest,
	shown,
	read,
	thing = DOCUMENT,
}: {
	readonly newest: number;
	readonly shown: ShownVersion;
	readonly read: ReturnType<typeof readOf>;
	readonly thing?: DocumentId;
}) {
	const props = {
		workspace: ids.workspace("w1"),
		thing,
		held: { data: { newest: { version: newest, writtenAt: 0 } }, can: { read } },
		route: { value: shown, go: () => {}, replace: () => {} },
	} as unknown as Parameters<typeof DocumentScreen>[0];
	return <DocumentScreen {...props} />;
}

/**
 * Selects `words` in the drawn document's paragraph `paragraph` (from `from` to `to` of its text), as a person's drag.
 */
function select(paragraph: number, from: number, to: number): void {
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
async function comment(opened: PageStandIns, text: string): Promise<void> {
	await waitFor(() =>
		assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null, "Comment offered"),
	);
	await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment]")!);
	const field = await waitFor(
		() => document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")!,
	);
	fireEvent.change(field, { target: { value: text } });
	await opened.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment-add]")!);
	await waitFor(() =>
		assert.ok(document.querySelector("[data-markdown-documents-comment-form]") === null, "the form closed"),
	);
}

/** The comments listed to send, as their count. */
const listed = () =>
	Number(
		document.querySelector("[data-markdown-documents-comments]")?.getAttribute("data-markdown-documents-comments") ??
			0,
	);

/** Opens the view over `PLAN` with `read`, drawn. */
async function opened(read: ReturnType<typeof readOf>): Promise<PageStandIns> {
	page = await pageStandIns({ builtIns: ["things"] }, context);
	page.render(<View newest={1} read={read} shown="newest" />);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-markdown-documents-text] p").length, 2));
	return page;
}

describe("a comment", () => {
	it("is offered only for a selection in the document", async () => {
		await opened(readOf([PLAN], []));
		assert.ok(document.querySelector("[data-markdown-documents-comment]") === null, "nothing selected: no Comment");
		select(0, 9, 14);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null));
		document.getSelection()!.removeAllRanges();
		document.dispatchEvent(new window.Event("selectionchange"));
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") === null));
	});

	it("quotes the words, is listed, and is sent with its place in the Markdown, bold included; then cleared", async () => {
		const sent: SendArgs[] = [];
		const view = await opened(readOf([PLAN], sent));
		// "the first step": its bold is in the Markdown, not in what the reader selected.
		select(0, 5, 19);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null));
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment]")!);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-markdown-documents-quote]")?.textContent, "the first step"),
		);
		const field = document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")!;
		fireEvent.change(field, { target: { value: "Which step first?" } });
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment-add]")!);
		await waitFor(() => assert.equal(listed(), 1));
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comments-send]")!);
		await waitFor(() => assert.equal(listed(), 0, "cleared once sent"));
		const start = PLAN.indexOf("the **first**");
		const end = PLAN.indexOf(" step.") + " step".length;
		assert.equal(sent.length, 1);
		assert.deepEqual(
			{ version: sent[0]?.version, comments: sent[0]?.comments },
			{
				version: 1,
				comments: [{ start, end, text: "Which step first?" }],
			},
		);
		assert.deepEqual(view.errors, []);
	});

	it("covers its block whole where the words can't be found in the Markdown (across a link's address)", async () => {
		const sent: SendArgs[] = [];
		const view = await opened(readOf([PLAN], sent));
		select(1, 0, 16);
		await comment(view, "Which rest?");
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comments-send]")!);
		await waitFor(() => assert.equal(sent.length, 1));
		const start = PLAN.indexOf("Then");
		assert.deepEqual(sent[0]?.comments, [{ start, end: PLAN.length, text: "Which rest?" }]);
		assert.deepEqual(view.errors, []);
	});

	it("can't change while their send is out: no Comment, no Remove, no Clear", async () => {
		const sent: SendArgs[] = [];
		const answer = Promise.withResolvers<null>();
		const view = await opened(readOf([PLAN], sent, () => answer.promise));
		select(0, 0, 4);
		await comment(view, "First");
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comments-send]")!);
		await waitFor(() => assert.equal(sent.length, 1));
		select(0, 9, 14);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-selected]") !== null));
		assert.ok(document.querySelector("[data-markdown-documents-comment]") === null, "no Comment while it is out");
		assert.ok(document.querySelector<HTMLButtonElement>("[data-markdown-documents-draft-remove]")?.disabled);
		assert.ok(document.querySelector<HTMLButtonElement>("[data-markdown-documents-comments-clear]")?.disabled);
		answer.resolve(null);
		await waitFor(() => assert.equal(listed(), 0, "placed: they go"));
		assert.deepEqual(view.errors, []);
	});

	it("are kept to change when their send is refused, and say why", async () => {
		const view = await opened(
			readOf([PLAN], [], async () => {
				throw new Error("markdown-documents: you may not send to this session's agent");
			}),
		);
		select(0, 0, 4);
		await comment(view, "First");
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comments-send]")!);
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
		assert.deepEqual(view.errors, []);
	});

	it("whose send was out when the page was loaded again are sent again with the same id, and can't change meanwhile", async () => {
		const sent: SendArgs[] = [];
		const read = readOf([PLAN], sent);
		page = await pageStandIns({ builtIns: ["things"] }, context);
		// What a reload finds: the comments kept as being sent, no call of this page out.
		slotOf(page.host, CommentDrafts, DOCUMENT).set({
			version: 1,
			requestId: "kept",
			sending: true,
			comments: [{ start: 0, end: 4, selected: "Ship", occurrence: 0, text: "Once" }],
		});
		page.render(<View newest={1} read={read} shown="newest" />);
		await waitFor(() => assert.equal(listed(), 1));
		assert.ok(document.querySelector<HTMLButtonElement>("[data-markdown-documents-draft-remove]")?.disabled);
		await page.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comments-send]")!);
		await waitFor(() => assert.equal(listed(), 0));
		assert.deepEqual(
			sent.map(({ requestId }) => requestId),
			["kept"],
			"the same id: the server places a send it placed before once",
		);
		assert.deepEqual(page.errors, []);
	});

	it("that can't be added any more keeps its form and words, and says why", async () => {
		const view = await opened(readOf([PLAN], []));
		select(0, 0, 4);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comment]") !== null));
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment]")!);
		const field = await waitFor(
			() => document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")!,
		);
		fireEvent.change(field, { target: { value: "Mine" } });
		// Another pane put comments on another version meanwhile.
		slotOf(view.host, CommentDrafts, DOCUMENT).set(
			draftsOf(7, [{ start: 0, end: 4, selected: "Ship", occurrence: 0, text: "Theirs" }]),
		);
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comment-add]")!);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-markdown-documents-comment-form] [data-error-line]")?.textContent ?? "",
				/can't be added now/,
			),
		);
		assert.equal(
			document.querySelector<HTMLTextAreaElement>("[data-markdown-documents-comment-text]")?.value,
			"Mine",
		);
		assert.equal(slotOf(view.host, CommentDrafts, DOCUMENT).read()?.comments[0]?.text, "Theirs", "theirs kept");
		assert.deepEqual(view.errors, []);
	});

	it("is removed one by one, or all with Clear", async () => {
		const view = await opened(readOf([PLAN], []));
		select(0, 0, 4);
		await comment(view, "One");
		select(0, 9, 14);
		await comment(view, "Two");
		await waitFor(() => assert.equal(listed(), 2));
		await view.user.click(document.querySelector<HTMLElement>('[data-markdown-documents-draft-remove="0"]')!);
		await waitFor(() => assert.equal(listed(), 1));
		assert.match(document.querySelector("[data-markdown-documents-draft]")?.textContent ?? "", /Two/);
		await view.user.click(document.querySelector<HTMLElement>("[data-markdown-documents-comments-clear]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comments]") === null));
		assert.deepEqual(view.errors, []);
	});

	it("on another version than the one shown takes no new one, and says so", async () => {
		const read = readOf([PLAN, `${PLAN}\n\nMore.`], []);
		page = await pageStandIns({ builtIns: ["things"] }, context);
		page.render(<View newest={2} read={read} shown={1} />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-markdown-documents-text] p").length, 2));
		select(0, 0, 4);
		await comment(page, "On version 1");
		page.render(<View newest={2} read={read} shown="newest" />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-markdown-documents-text] p").length, 3));
		assert.match(
			document.querySelector("[data-markdown-documents-comments]")?.textContent ?? "",
			/on version 1: send or clear/,
		);
		select(0, 0, 4);
		// The selection is followed, but no Comment: the comments to send are on version 1.
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-selected]") !== null));
		assert.ok(document.querySelector("[data-markdown-documents-comment]") === null);
		assert.deepEqual(page.errors, []);
	});

	it("not sent is still there when the view mounts again", async () => {
		const read = readOf([PLAN], []);
		const view = await opened(read);
		select(0, 0, 4);
		await comment(view, "Kept");
		view.render(<p>elsewhere</p>);
		await waitFor(() => assert.ok(document.querySelector("[data-markdown-documents-comments]") === null));
		view.render(<View newest={1} read={read} shown="newest" />);
		await waitFor(() => assert.equal(listed(), 1));
		assert.match(document.querySelector("[data-markdown-documents-draft]")?.textContent ?? "", /Kept/);
		assert.deepEqual(view.errors, []);
	});
});

describe("the highlights of comments not sent", () => {
	it("are each view's own in the page's one highlight: a view gone takes back only its ranges", async () => {
		const highlights = new Map<string, Set<Range>>();
		try {
			page = await pageStandIns({ builtIns: ["things"] }, context);
			// jsdom's `CSS` has no custom highlights: on this page's window, a registry and a highlight that keep ranges as
			// the browser's do, taken back after (stand-in files share their process).
			Object.defineProperty(globalThis.CSS, "highlights", { value: highlights, configurable: true });
			Object.defineProperty(globalThis, "Highlight", { value: Set, configurable: true, writable: true });
			const [one, two] = [ids.thing("d1", DocumentKind), ids.thing("d2", DocumentKind)];
			const ship = { start: 0, end: 4, selected: "Ship", occurrence: 0, text: "Mine" };
			for (const thing of [one, two]) slotOf(page.host, CommentDrafts, thing).set(draftsOf(1, [ship]));
			const read = readOf([PLAN], []);
			const Both = ({ second }: { readonly second: boolean }) => (
				<>
					<View newest={1} read={read} shown="newest" thing={one} />
					{second ? <View newest={1} read={read} shown="newest" thing={two} /> : null}
				</>
			);
			page.render(<Both second />);
			const ranges = () => highlights.get("pi-markdown-documents-comments")?.size ?? 0;
			await waitFor(() => assert.equal(ranges(), 2, "both views' words"));
			page.render(<Both second={false} />);
			await waitFor(() => assert.equal(ranges(), 1, "the first view's words stay"));
			assert.deepEqual(page.errors, []);
		} finally {
			await page?.close(context);
			page = undefined;
			Reflect.deleteProperty(globalThis.CSS, "highlights");
			Reflect.deleteProperty(globalThis, "Highlight");
		}
	});
});
