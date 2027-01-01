// `useCollabText` and `TextEditor` in a page: the `rc-pad` recipe's view over a real pad. The editor draws the text; what
// another writes patches the same editor in place; the person's edits go out as one batch a frame and come back as the
// owner's text; another's cursor shows, named, and an agent's by its session's name where the reader is present in that
// session (else "Agent"), and fades; a reader's editor is read-only and sends nothing. In two browsers:
// `text-editor.test.ts`.
// roam-test: plugins docs/recipes/rc-pad

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EditorView } from "@codemirror/view";
import { invalid, sessionOf, type ThingId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { TextEditor, useCollabText, useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { PadKind, PadText, PadView } from "../docs/recipes/rc-pad/contract.ts";
import padWeb from "../docs/recipes/rc-pad/web.tsx";
import { messages as thingsMessages } from "../src/things/messages.ts";
import { benSelects, replaces, textOf } from "./text-editor.node.ts";
import { BY } from "./world-page.tsx";

/** The page of a Participant of Team, or a Viewer, and a pad there saying `text`; the pad's view drawn. */
async function opened(text: string, as: "participant" | "viewer" = "participant") {
	const page = await componentPage({
		as,
		// The layout plugin serves the registry the recipe's item in a tab's menu goes to.
		builtIns: ["things", "layout"],
		facets: [{ name: "rc-pad", facet: padWeb }],
	});
	const pad = { workspace: page.team, thing: await padSaying(page, text) };
	page.show(pad.thing, PadView);
	// A page that still loads something above the editor makes it anew.
	await editor();
	await page.loaded();
	return { page, pad };
}

/** A pad in Team saying `text`. */
async function padSaying(page: ComponentPage, text: string): Promise<ThingId> {
	const thing = await page.make(PadKind, { name: "Notes" });
	await replaces({ workspace: page.team, thing }, "", text);
	return thing;
}

/** The batches the page sent, each with the pad it was for. */
const batches = (page: ComponentPage) =>
	page.calls.log
		.filter(({ method }) => method === "textEdit")
		.map(({ params }) => (params as { readonly thing: ThingId }).thing);

/** The editor's view, once drawn. */
async function editor(): Promise<EditorView> {
	const content = await waitFor(() => {
		// The page's editor.
		const found = [...document.querySelectorAll("[data-text-editor]")]
			.at(-1)
			?.shadowRoot?.querySelector<HTMLElement>(".cm-content");
		assert.ok(found !== null && found !== undefined, "the editor is drawn");
		return found;
	});
	return EditorView.findFromDOM(content)!;
}

/** What the editor says. */
const words = async () => (await editor()).state.doc.toString();

/** The carets drawn in the editor, by whose they are. */
const carets = () =>
	[
		...(document
			.querySelector("[data-text-editor]")
			?.shadowRoot?.querySelectorAll<HTMLElement>("[data-text-caret]") ?? []),
	]
		.map((caret) => caret.dataset.textCaret)
		.sort();

describe("the shared text's editor", () => {
	it("draws the text, and patches the editor with another's row: the person's caret stays put", async () => {
		const { pad } = await opened("Hello");
		await waitFor(async () => assert.equal(await words(), "Hello"));
		(await editor()).dispatch({ selection: { anchor: 2 } });
		await replaces(pad, "o", "o world");
		await waitFor(async () => assert.equal(await words(), "Hello world"));
		// A change, not a new text: a whole text set anew would have moved the caret to the start.
		assert.equal((await editor()).state.selection.main.head, 2);
	});

	it("sends the person's edits of a frame as one batch, and shows the owner's text", async () => {
		const { page, pad } = await opened("Hello");
		await waitFor(async () => assert.equal(await words(), "Hello"));
		const view = await editor();
		for (const letter of "!!!") view.dispatch({ changes: { from: view.state.doc.length, insert: letter } });
		await waitFor(async () => assert.equal(await textOf(pad), "Hello!!!"));
		assert.equal(batches(page).length, 1, "one batch for the frame's keystrokes");
		assert.equal(view.state.doc.toString(), "Hello!!!");
	});

	it("shows another's cursor with their name", async () => {
		const { page, pad } = await opened("Hello");
		await waitFor(async () => assert.equal(await words(), "Hello"));
		const person = await page.things.createPerson({ name: "Ben", madeBy: BY });
		await page.things.setRole({
			workspace: page.team,
			party: { kind: "person", person },
			role: "participant",
			source: BY,
			by: BY,
		});
		await benSelects(pad, person, 1);
		await waitFor(() => assert.deepEqual(carets(), ["Ben"], "Ben's caret"));
	});

	it("shows an agent's cursor by its session's name where the reader is present in it, else Agent, and lets it fade", async () => {
		const { page, pad } = await opened("Hello, both");
		await waitFor(async () => assert.equal(await words(), "Hello, both"));
		const { things, team, pi } = page;
		// The reader is in Deploy fix, not in Secret run. Both sessions' agents have the pad.
		const sessionIn = async (workspace: typeof team, name: string) => {
			const session = sessionOf(
				await things.makeWorkspace({ kind: SessionWorkspace.name, workspace, name, input: {}, by: BY }),
			);
			await things.setRole({
				workspace: team,
				thing: pad.thing,
				party: { kind: "agent", session },
				role: "participant",
				source: BY,
				by: BY,
			});
			return session;
		};
		const [near, far] = [await sessionIn(team, "Deploy fix"), await sessionIn(pi, "Secret run")];
		const reader = { kind: "person", person: page.person } as const;
		await things.setRole({ workspace: near, party: reader, role: "viewer", source: BY, by: BY });
		await replaces(pad, "Hello", "Hi", near);
		await replaces(pad, "both", "all", far);
		await waitFor(() =>
			assert.deepEqual(carets(), ["Agent", "Deploy fix"], "named only where the reader is present"),
		);
		await waitFor(() => assert.deepEqual(carets(), [], "faded"));
	});

	it("takes a refused edit back and says why under the editor, until the person types again", async () => {
		const { page, pad } = await opened("Hello");
		await waitFor(async () => assert.equal(await words(), "Hello"));
		const said = () => /longer than it may be/.test(document.body.textContent ?? "");
		// As a text with a limit refuses it: the pad has none.
		const tooLong = invalid("args", "text: too long", { message: thingsMessages.message("textTooLong") });
		page.calls.refuse(PadKind, "textEdit", tooLong);
		(await editor()).dispatch({ changes: { from: 5, insert: "!" } });
		await waitFor(async () => assert.ok((await words()) === "Hello" && said(), "taken back, and why"));
		(await editor()).dispatch({ changes: { from: 5, insert: "?" } });
		await waitFor(() => assert.ok(!said(), "the words gone"));
		await waitFor(async () => assert.equal(await textOf(pad), "Hello?"));
	});

	it("is read-only for a reader, and sends nothing", async () => {
		const { page } = await opened("Hello", "viewer");
		await waitFor(async () => assert.equal(await words(), "Hello"));
		await page.loaded();
		assert.equal((await editor()).state.readOnly, true);
		assert.deepEqual(batches(page), []);
	});
});

describe("a visit to a held reference", () => {
	it("returning to a held reference after none opens a new session, never the closed one", async () => {
		const page = await componentPage({ as: "participant", builtIns: ["things"] });
		const { team } = page;
		const pad = await padSaying(page, "aaa");
		function View({ shown }: { shown: boolean }) {
			const a = useThing(PadKind, team, pad as never, NOTHING);
			const ready = a.kind === "ready" && shown ? a.held.can : undefined;
			const text = useCollabText(PadText, ready?.read, ready?.write);
			return text.kind === "open" ? <TextEditor label="test" language="plain" text={text} /> : null;
		}
		page.render(<View shown />);
		await editor();
		page.render(<View shown={false} />);
		// The closed session's client left the text.
		await waitFor(() =>
			assert.ok(
				page.calls.log.some(
					({ method, args }) =>
						method === "textSelect" && (args[0] as { readonly selection: unknown }).selection === null,
				),
			),
		);
		await replaces({ workspace: team, thing: pad }, "aaa", "aaanew");
		const open = page.calls.hold(PadKind, "textOpen");
		page.render(<View shown />);
		await open.made;
		assert.ok(document.querySelector("[data-text-editor]") === null, "still loading, no writable stale editor");
		open.release();
		await waitFor(async () => assert.equal(await words(), "aaanew"));
	});
});

describe("the session's reference", () => {
	it("switching between two ready pads drains the old editor through the old reference", async () => {
		const page = await componentPage({ as: "participant", builtIns: ["things"] });
		const { team } = page;
		const [one, two] = [await padSaying(page, "aaa"), await padSaying(page, "bbb")];
		function View({ second }: { second: boolean }) {
			const first = useThing(PadKind, team, one as never, NOTHING);
			const next = useThing(PadKind, team, two as never, NOTHING);
			const ready = first.kind === "ready" && next.kind === "ready" ? (second ? next : first).held.can : undefined;
			const text = useCollabText(PadText, ready?.read, ready?.write);
			return text.kind === "open" ? <TextEditor label="test" language="plain" text={text} /> : null;
		}
		page.render(<View second={false} />);
		const view = await editor();
		await waitFor(() => assert.equal(view.state.doc.toString(), "aaa"));
		// Delay only the animation frame this edit would normally schedule until after a switch.
		const frame = Object.getOwnPropertyDescriptor(window, "requestAnimationFrame")!;
		Object.defineProperty(window, "requestAnimationFrame", { value: () => 0, configurable: true });
		try {
			view.dispatch({ changes: { from: 0, insert: "!" } });
		} finally {
			Object.defineProperty(window, "requestAnimationFrame", frame);
		}
		page.render(<View second />);
		await waitFor(() => assert.ok(batches(page).length > 0));
		assert.deepEqual(batches(page), [one]);
	});
});

/** A hold reading no member. */
const NOTHING = [] as const;
