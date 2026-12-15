// `useCollabText` and `TextEditor` on page stand-ins (`/v1/testing/page`): the `rc-pad` recipe's view over a stand-in of
// the pad whose text is the owner's rules run in the test (`text-log.ts`: joins and batches, the log a stand-in value).
// The editor draws the text; a row the owner commits (another's typing) patches the same editor in place; the person's
// edits go out as one batch a frame and come back as the owner's text; another's cursor shows, named; a reader's
// editor is read-only and sends nothing. Run with `node --import @earendil-works/p4/v1/testing/page --test
// ./test/text-editor.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { EditorView } from "@codemirror/view";
import { BACKGROUND_CONTEXT as context, type EventSource } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/p4/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { PadKind, PadView } from "../docs/recipes/rc-pad/contract.ts";
import padWeb from "../docs/recipes/rc-pad/web.tsx";
import { applyBatch, joined, type LogState, snapshotOf, type TextLog, type TextRow } from "../src/things/text-log.ts";
import { stateOf } from "../src/things/text-mutations.ts";
import type { TextCursor } from "../src/things/thing-text.ts";

const pi = ids.workspace("pi");
const pad = ids.thing("p1", PadKind);

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

/** The owner as the test plays it: the owner's rules over a state, its log a stand-in value. */
class Owner {
	state: LogState = { lineage: "l1", counter: 0, clients: 0, text: stateOf("Hello", "0.0") };
	readonly rows: TextRow[] = [];
	readonly log = standInValue<TextLog>({ lineage: "l1", first: 0, rows: [] });
	/** The cursors' source of the pad's object, once held. */
	cursors: EventSource<TextCursor> | undefined;
	/** The batches the page sent, as it sent them. */
	readonly batches: unknown[] = [];

	commit(state: LogState, row: TextRow | undefined): void {
		this.state = state;
		if (row === undefined) return;
		this.rows.push(row);
		this.log.set({ lineage: "l1", first: 0, rows: [...this.rows] });
	}
}

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The pad's view on stand-ins, the person granted `ticks` on it. */
async function opened(owner: Owner, ticks: readonly ("read" | "write")[]): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: pad, kind: PadKind.name, name: "Notes", ticks: [...ticks] }],
			},
			serve: [
				standIn(PadKind, ({ self }) => {
					owner.cursors = self.events<TextCursor>();
					return {
						text: () => owner.log.watch(self),
						textCursors: () => owner.cursors!,
						textOpen: async () => {
							const join = joined(owner.state);
							owner.commit(join.state, join.row);
							return { snapshot: snapshotOf(owner.state), client: join.client };
						},
						textEdit: async (batch) => {
							owner.batches.push(batch);
							const applied = applyBatch(owner.state, batch.client, batch.seq, batch.mutations);
							owner.commit(applied.state, applied.row);
							return { kind: "applied", counter: owner.state.counter };
						},
						textSelect: async () => null,
					};
				}),
			],
			builtIns: ["things"],
			facets: [{ name: "rc-pad", facet: padWeb }],
			address: `/w/${pi}/t/${pad}?view=${PadView}`,
		},
		context,
	);
	page.render(<Page />);
	return page;
}

/** The editor's view, once drawn. */
async function editor(): Promise<EditorView> {
	const content = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-text-editor] .cm-content");
		assert.ok(found !== null, "the editor is drawn");
		return found;
	});
	return EditorView.findFromDOM(content)!;
}

describe("the shared text's editor", () => {
	it("draws the text, and patches the same editor with another's row", async () => {
		const owner = new Owner();
		await opened(owner, ["read", "write"]);
		const view = await editor();
		assert.equal(view.state.doc.toString(), "Hello");
		// Another client joins and types " world" at the end.
		const join = joined(owner.state);
		owner.commit(join.state, join.row);
		const last = owner.state.text.ids.at(4);
		const typed = applyBatch(owner.state, join.client, 1, [
			[2, last.bunchId, last.counter, `${join.client.toString(36)}.0`, 0, " world"],
		]);
		owner.commit(typed.state, typed.row);
		await waitFor(() => assert.equal(view.state.doc.toString(), "Hello world"));
		assert.ok((await editor()) === view, "the same editor, patched");
		assert.deepEqual(page!.errors, []);
	});

	it("sends the person's edits of a frame as one batch, and shows the owner's text", async () => {
		const owner = new Owner();
		await opened(owner, ["read", "write"]);
		const view = await editor();
		for (const letter of "!!!") view.dispatch({ changes: { from: view.state.doc.length, insert: letter } });
		await waitFor(() => assert.equal(owner.state.text.text.toString(), "Hello!!!"));
		assert.equal(owner.batches.length, 1, "one batch for the frame's keystrokes");
		assert.equal(view.state.doc.toString(), "Hello!!!");
		assert.deepEqual(page!.errors, []);
	});

	it("shows another's cursor with their name", async () => {
		const owner = new Owner();
		await opened(owner, ["read", "write"]);
		await editor();
		const id = owner.state.text.ids.at(1);
		owner.cursors!.emit({ client: 9, name: "Ben", selection: [id.bunchId, id.counter, id.bunchId, id.counter] });
		await waitFor(() => assert.ok(document.querySelector('[data-text-caret="Ben"]') !== null, "Ben's caret"));
		assert.deepEqual(page!.errors, []);
	});

	it("is read-only for a reader, and sends nothing", async () => {
		const owner = new Owner();
		await opened(owner, ["read"]);
		const view = await editor();
		assert.equal(view.state.readOnly, true);
		assert.deepEqual(owner.batches, []);
		assert.deepEqual(page!.errors, []);
	});
});
