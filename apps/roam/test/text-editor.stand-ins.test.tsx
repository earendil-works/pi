// `useCollabText` and `TextEditor` on page stand-ins (`/v1/testing/page`): the `rc-pad` recipe's view over a stand-in of
// the pad whose text is the owner's rules run in the test (`text-log.ts`: joins and batches, the log a stand-in value).
// The editor draws the text; a row the owner commits (another's typing) patches the same editor in place; the person's
// edits go out as one batch a frame and come back as the owner's text; another's cursor shows, named, and an agent's
// by its session's name where the reader is present in that session (else "Agent"), and fades; a reader's editor is
// read-only and sends nothing. Run with `cd apps/roam && npm test --
// ./test/text-editor.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { EditorView } from "@codemirror/view";
import { BACKGROUND_CONTEXT as context, invalid } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, TextEditor, useCollabText, usePageView, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { PadKind, PadText, PadView } from "../docs/recipes/rc-pad/contract.ts";
import padWeb from "../docs/recipes/rc-pad/web.tsx";
import { messages as thingsMessages } from "../src/things/messages.ts";
import { AGENT_CURSOR_MS } from "../src/things/text-session.ts";
import { TextOwnerStandIn } from "./text-stand-in.ts";
import { eventually } from "./until.ts";

const pi = ids.workspace("pi");
const pad = ids.thing("p1", PadKind);

/** The page: what its address shows, drawn by the page host. */
function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/**
 * The pad's view on stand-ins, the person granted `ticks` on it; two sessions in Pi, the person present in "Deploy fix"
 * only.
 */
async function opened(owner: TextOwnerStandIn, ticks: readonly ("read" | "write")[]): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: pad, kind: PadKind.name, name: "Notes", ticks: [...ticks] }],
				children: [
					{ workspace: ids.workspace("s1"), kind: ids.kind("pi.sessions.session"), name: "Deploy fix" },
					// A session the reader isn't present in (an inert crumb): its name never names its agents.
					{
						workspace: ids.workspace("s2"),
						kind: ids.kind("pi.sessions.session"),
						name: "Secret run",
						ticks: "inert",
					},
				],
			},
			// The view never calls `replace` (an agent's).
			serve: [
				standIn(PadKind, ({ self }) => ({ ...owner.members(self), replace: async () => owner.state.counter })),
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
		// The page's editor: the newest one drawn (a page closed before leaves no editor behind, but its element may stay
		// until the document is cleared).
		const found = [...document.querySelectorAll("[data-text-editor]")]
			.at(-1)
			?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
		assert.ok(found !== null && found !== undefined, "the editor is drawn");
		return found;
	});
	return EditorView.findFromDOM(content)!;
}

describe("the shared text's editor", () => {
	it("draws the text, and patches the editor with another's row: the person's caret stays put", async () => {
		const owner = new TextOwnerStandIn("Hello");
		await opened(owner, ["read", "write"]);
		await waitFor(async () => assert.equal((await editor()).state.doc.toString(), "Hello"));
		(await editor()).dispatch({ selection: { anchor: 2 } });
		// Another client types " world" at the end.
		owner.type(" world");
		await waitFor(async () => assert.equal((await editor()).state.doc.toString(), "Hello world"));
		// A change, not a new text: a whole text set anew would have moved the caret to the start.
		assert.equal((await editor()).state.selection.main.head, 2);
		assert.deepEqual(page!.errors, []);
	});

	it("sends the person's edits of a frame as one batch, and shows the owner's text", async () => {
		const owner = new TextOwnerStandIn("Hello");
		await opened(owner, ["read", "write"]);
		await waitFor(async () => assert.equal((await editor()).state.doc.toString(), "Hello"));
		const view = await editor();
		for (const letter of "!!!") view.dispatch({ changes: { from: view.state.doc.length, insert: letter } });
		await waitFor(() => assert.equal(owner.state.text.text.toString(), "Hello!!!"));
		assert.equal(owner.batches.length, 1, "one batch for the frame's keystrokes");
		assert.equal(view.state.doc.toString(), "Hello!!!");
		assert.deepEqual(page!.errors, []);
	});

	it("shows another's cursor with their name", async () => {
		const owner = new TextOwnerStandIn("Hello");
		await opened(owner, ["read", "write"]);
		await editor();
		const id = owner.state.text.ids.at(1);
		owner.cursors!.emit({
			kind: "person",
			client: 9,
			name: "Ben",
			selection: [id.bunchId, id.counter, id.bunchId, id.counter],
			lineage: owner.state.lineage,
		});
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-text-editor]")?.shadowRoot?.querySelector('[data-text-caret="Ben"]') != null,
				"Ben's caret",
			),
		);
		assert.deepEqual(page!.errors, []);
	});

	it("shows an agent's cursor by its session's name where the reader is present in it, else Agent, and lets it fade", async () => {
		const owner = new TextOwnerStandIn("Hello");
		await opened(owner, ["read", "write"]);
		await editor();
		const id = owner.state.text.ids.at(4);
		const agentIn = (client: number, session: string) =>
			owner.cursors!.emit({
				kind: "agent",
				client,
				session: ids.session(session),
				selection: [null, 0, id.bunchId, id.counter],
				lineage: owner.state.lineage,
			});
		agentIn(7, "s1");
		agentIn(8, "s2");
		const carets = () =>
			[
				...(document
					.querySelector("[data-text-editor]")
					?.shadowRoot?.querySelectorAll<HTMLElement>("[data-text-caret]") ?? []),
			]
				.map((caret) => caret.dataset.textCaret)
				.sort();
		await waitFor(() =>
			assert.deepEqual(carets(), ["Agent", "Deploy fix"], "named only where the reader is present"),
		);
		await waitFor(() => assert.deepEqual(carets(), [], "faded"), { timeout: AGENT_CURSOR_MS + 2_000 });
		assert.deepEqual(page!.errors, []);
	});

	it("takes a refused edit back and says why under the editor, until the person types again", async () => {
		const owner = new TextOwnerStandIn("Hello");
		const members = owner.members.bind(owner);
		let refuse = true;
		owner.members = (self) => {
			const own = members(self);
			return {
				...own,
				textEdit: async (batch) => {
					if (!refuse) return own.textEdit(batch);
					throw invalid("args", "text: too long", { message: thingsMessages.message("textTooLong") });
				},
			};
		};
		await opened(owner, ["read", "write"]);
		const words = () => document.body.textContent ?? "";
		// The editor as it is now each time: a page that suspends above it (a catalog loading) makes it anew.
		(await editor()).dispatch({ changes: { from: 5, insert: "!" } });
		await eventually(
			async () => (await editor()).state.doc.toString() === "Hello" && /longer than it may be/.test(words()),
			Boolean,
		);
		refuse = false;
		(await editor()).dispatch({ changes: { from: 5, insert: "?" } });
		await eventually(() => !/longer than it may be/.test(words()), Boolean);
		await eventually(() => owner.state.text.text.toString() === "Hello?", Boolean);
	});

	it("is read-only for a reader, and sends nothing", async () => {
		const owner = new TextOwnerStandIn("Hello");
		await opened(owner, ["read"]);
		await waitFor(async () => assert.equal((await editor()).state.readOnly, true));
		assert.deepEqual(owner.batches, []);
		assert.deepEqual(page!.errors, []);
	});
});

describe("a visit to a held reference", () => {
	it("returning to a held reference after none opens a new session, never the closed one", async () => {
		const owner = new TextOwnerStandIn("aaa");
		const left = Promise.withResolvers<void>(),
			opening = Promise.withResolvers<void>(),
			gate = Promise.withResolvers<void>();
		let opens = 0;
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: pad, kind: PadKind.name, name: "pad", ticks: ["read", "write"] }],
				},
				serve: [
					standIn(PadKind, ({ self }) => {
						const own = owner.members(self);
						return {
							...own,
							replace: async () => 0,
							textSelect: async (args) => {
								if (args.selection === null) left.resolve();
								return null;
							},
							textOpen: async () => {
								if (++opens === 2) {
									opening.resolve();
									await gate.promise;
								}
								return own.textOpen();
							},
						};
					}),
				],
				builtIns: ["things"],
			},
			context,
		);
		function View({ shown }: { shown: boolean }) {
			const a = useThing(PadKind, pi, pad, []);
			const ready = a.kind === "ready" && shown ? a.held.can : undefined;
			const text = useCollabText(PadText, ready?.read, ready?.write);
			return text.kind === "open" ? <TextEditor label="test" language="plain" text={text} /> : null;
		}
		page.render(<View shown />);
		await editor();
		page.render(<View shown={false} />);
		await left.promise;
		owner.type("new");
		page.render(<View shown />);
		try {
			await opening.promise;
			assert.equal(
				document.querySelector("[data-text-editor]") === null,
				true,
				"still loading, no writable stale editor",
			);
		} finally {
			gate.resolve();
		}
	});
});

describe("the session's reference", () => {
	it("switching between two ready pads drains the old editor through the old reference", async () => {
		const pad2 = ids.thing("p2", PadKind);
		const a = new TextOwnerStandIn("aaa"),
			b = new TextOwnerStandIn("bbb");
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [pad, pad2].map((thing) => ({
						thing,
						kind: PadKind.name,
						name: thing,
						ticks: ["read", "write"],
					})),
				},
				serve: [
					standIn(PadKind, ({ self, thing }) => ({
						...(thing === pad ? a : b).members(self),
						replace: async () => 0,
					})),
				],
				builtIns: ["things"],
			},
			context,
		);
		function View({ second }: { second: boolean }) {
			const first = useThing(PadKind, pi, pad, []);
			const next = useThing(PadKind, pi, pad2, []);
			const ready = first.kind === "ready" && next.kind === "ready" ? (second ? next : first).held.can : undefined;
			const text = useCollabText(PadText, ready?.read, ready?.write);
			return text.kind === "open" ? <TextEditor label="test" language="plain" text={text} /> : null;
		}
		page.render(<View second={false} />);
		const view = await editor();
		assert.equal(view.state.doc.toString(), "aaa");
		// Delay only the animation frame this edit would normally schedule until after a switch.
		const frame = Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame")!;
		Object.defineProperty(globalThis, "requestAnimationFrame", { value: () => 0, configurable: true });
		try {
			view.dispatch({ changes: { from: 0, insert: "!" } });
		} finally {
			Object.defineProperty(globalThis, "requestAnimationFrame", frame);
		}
		page.render(<View second />);
		await waitFor(() => assert.ok(a.batches.length + b.batches.length > 0));
		assert.deepEqual([a.batches.length, b.batches.length], [1, 0]);
	});
});
