// A document in two browsers (`document-view.tsx` over the shared text; skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`): Anna and Ben open the same document, both Edit and type at once, keystroke by keystroke, and both
// end on the same text with every word each typed, each seeing the other's named cursor; an agent's edit shows on both
// editors as its caret, named by its session for Anna, present in it, and "Agent" for Ben; back to reading, Anna
// comments on the second of two alike words, and the comment stays on them (its highlight in that paragraph, not the
// first) while Ben types before it and the owner folds the text's ids; once the agent deletes its words, Anna's comment
// says so.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	SIGN_IN_STORAGE,
	sessionOf,
	until,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BROWSER_SKIP, Browser, DESKTOP, ids, Place, within } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { type DocumentId, DocumentKind, DocumentView } from "../contract.ts";

/** The document: the word "first" in both paragraphs. */
const PLAN = "# Plan\n\nShip the first step.\n\nThen the first rest.\n";

/** The live editor's editable content, inside its shadow root. */
const CONTENT = `document.querySelector("[data-text-editor]")?.shadowRoot?.querySelector(".cm-content")`;

/** The text as an editor shows it: its lines' text, joined, the others' carets (their names) left out. */
const SHOWN = `[...(${CONTENT}?.querySelectorAll(".cm-line") ?? [])].map((line) => {
	const copy = line.cloneNode(true);
	for (const caret of copy.querySelectorAll(".pi-roam-text-caret")) caret.remove();
	return copy.textContent;
}).join("\\n")`;

/** The page's comment highlights: each range's words and the text of the rendered paragraph it starts in. */
const HIGHLIGHTED = `(() => {
	const highlight = CSS.highlights.get("pi-markdown-documents-comments");
	return highlight === undefined ? [] : [...highlight].map((range) => [range.toString(), range.startContainer.parentElement.closest("p").textContent]);
})()`;

/** The second paragraph's text, which the comment is on (Ben's typing goes before the first). */
const SECOND = "Then the first rest.";

describe("a document in two browsers", { skip: BROWSER_SKIP }, () => {
	it("is edited by both at once, shows an agent's caret, and keeps a comment on its words across edits and a fold", async () => {
		const w = await hooksWorld({ viewport: DESKTOP, colorScheme: "light" });
		const other = await Browser.start();
		try {
			const document = await documentIn(w);
			await bothOpen(w, other, document);
			const browsers = [w.page.browser, other];

			// Both edit, and type at once from the start of the text, a key at a time.
			for (const browser of browsers) {
				await browser.click("[data-markdown-documents-edit]");
				await browser.wait(`${CONTENT} != null`);
				await caretToStart(browser);
			}
			const anna = "Anna was here. ";
			const bens = "Ben too! ";
			await Promise.all([
				(async () => {
					for (const letter of anna) await w.page.browser.call("Input.insertText", { text: letter });
				})(),
				(async () => {
					for (const letter of bens) await other.call("Input.insertText", { text: letter });
				})(),
			]);
			const text = await eventually(
				async () => [await w.page.browser.evaluate<string>(SHOWN), await other.evaluate<string>(SHOWN)] as const,
				([a, b]) => a === b && a.includes(anna.trim()) && a.includes(bens.trim()),
			).then(([a]) => a);
			assert.ok(text.includes(anna.trim()) && text.includes(bens.trim()), `each one's words whole: ${text}`);
			await w.page.browser.wait(`${CONTENT}?.querySelector('[data-text-caret="Ben"]') != null`);
			await other.wait(`${CONTENT}?.querySelector('[data-text-caret="Anna"]') != null`);

			// An agent of session Research edits: both editors show its caret, by the session's name where the reader is
			// present in it (Anna), else as "Agent" (Ben).
			const research = await agentsOf(w, document, "Research");
			await agentEdits(w, document, research, [{ old: "Ship the", new: "Ship, says Research, the" }]);
			const caret = (name: string) => `${CONTENT}?.querySelector('[data-text-caret="${name}"]') != null`;
			await Promise.all([w.page.browser.wait(caret("Research")), other.wait(caret("Agent"))]);

			// Anna reads again and comments on the second paragraph's "first".
			await w.page.browser.click("[data-markdown-documents-done]");
			await w.shows("[data-markdown-documents-text] p");
			await w.page.browser.evaluate(`(() => {
				const p = [...document.querySelectorAll("[data-markdown-documents-text] p")].find((p) => p.textContent === ${JSON.stringify(SECOND)});
				// The text node holding the word: the renderer may split a paragraph's text into several.
				const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
				let node = walker.nextNode();
				while (node !== null && !node.nodeValue.includes("first")) node = walker.nextNode();
				const at = node.nodeValue.indexOf("first");
				const range = document.createRange();
				range.setStart(node, at);
				range.setEnd(node, at + "first".length);
				const selection = document.getSelection();
				selection.removeAllRanges();
				selection.addRange(range);
			})()`);
			await w.shows("[data-markdown-documents-comment]");
			await w.page.browser.click("[data-markdown-documents-comment]");
			await w.shows("[data-markdown-documents-comment-text]");
			await w.page.browser.type("[data-markdown-documents-comment-text]", "Which first?");
			await w.page.browser.click("[data-markdown-documents-comment-add]");
			await w.shows('[data-markdown-documents-comments="1"]');
			assert.deepEqual(await w.value(HIGHLIGHTED), [["first", SECOND]]);

			// Ben types above it; then the owner folds the text's ids (the agent's run of edits makes a fold due).
			await other.call("Input.insertText", { text: "Now: " });
			await w.page.browser.wait(
				`document.querySelector("[data-markdown-documents-text]").textContent.includes("Now: ")`,
			);
			await foldedBy(w, document, research);
			await other.call("Input.insertText", { text: "after the fold " });
			await w.page.browser.wait(
				`document.querySelector("[data-markdown-documents-text]").textContent.includes("after the fold")`,
			);
			// Still on the second paragraph's words: an anchor lost would be found again on the first's.
			await eventually(
				() => w.value<[string, string][]>(HIGHLIGHTED),
				(ranges) => ranges.length === 1 && ranges[0]![0] === "first" && ranges[0]![1] === SECOND,
			);
			assert.equal(await w.gone("[data-markdown-documents-draft-deleted]"), true);

			// The agent deletes the commented words: the comment says so.
			await agentEdits(w, document, research, [{ old: SECOND, new: "Then the rest." }]);
			await w.shows("[data-markdown-documents-draft-deleted]");
			assert.deepEqual(await w.value(HIGHLIGHTED), []);
			assert.deepEqual(other.errors, []);
		} finally {
			await other.close();
			await closeChecked(w);
		}
	});
});

/** A document made in Team by the test, its text `PLAN`. */
function documentIn(w: HooksWorld): Promise<DocumentId> {
	return w.page.server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					DocumentKind,
					{ name: "Plan", workspace: w.team, input: { markdown: PLAN }, by: BY },
					ctx,
				)
			).thing,
		context,
	);
}

/** Session `name`'s agents, Participants on `document` (their session a place in Team), as a person shares it. */
async function agentsOf(w: HooksWorld, document: DocumentId, name: string): Promise<SessionId> {
	return w.store(async (store, ctx) => {
		const workspace = await store.makeWorkspace(
			{ kind: Place.name, workspace: ids.workspace(w.team), name, input: {}, by: BY },
			ctx,
		);
		const agents = { kind: "agent", session: sessionOf(workspace) } as const;
		await store.setRole({ workspace, party: agents, role: "editor", source: BY, by: BY }, ctx);
		// Anna is present in the session (she reads its agent by its name); Ben is not.
		await store.setRole(
			{ workspace, party: { kind: "person", person: w.anna }, role: "viewer", source: BY, by: BY },
			ctx,
		);
		await store.setRole(
			{ workspace: ids.workspace(w.team), thing: document, party: agents, role: "participant", source: BY, by: BY },
			ctx,
		);
		return agents.session;
	});
}

/** Session `session`'s agents apply `edits` to `document`, as their `edit` tool does. */
function agentEdits(
	w: HooksWorld,
	document: DocumentId,
	session: SessionId,
	edits: { readonly old: string; readonly new: string }[],
): Promise<unknown> {
	return w.page.server.host.root(
		async (ctx) =>
			(await ctx.get(DocumentKind.contract, { workspace: w.team, thing: document })).edit!({ edits }, ctx),
		context,
		{ principal: { kind: "worker", session } },
	);
}

/**
 * Session `session`'s agents rewrite a word of their own back and forth until the owner folds the text's ids: every
 * rewrite leaves deleted runs, and a fold is due once they outnumber the present ones.
 */
async function foldedBy(w: HooksWorld, document: DocumentId, session: SessionId): Promise<void> {
	await agentEdits(w, document, session, [{ old: "says Research", new: "says Research x" }]);
	const lineage = () =>
		w.page.server.host.root(async (ctx) => {
			const ref = await ctx.get(DocumentKind.contract, { workspace: w.team, thing: document });
			return (await until(ref.text!, () => true, within("the text's log", ctx))).lineage;
		}, context);
	const before = await lineage();
	const flip = Array.from({ length: 64 }, (_, i) =>
		i % 2 === 0 ? { old: "Research x", new: "Research y" } : { old: "Research y", new: "Research x" },
	);
	// A fold is measured at most every 256 mutations: each call is 128 (a delete and an insert per replacement).
	for (let call = 0; call < 32 && (await lineage()) === before; call++) await agentEdits(w, document, session, flip);
	assert.notEqual(await lineage(), before, "the owner folded");
}

/** Focuses `browser`'s editor and puts its caret at the start of the text (Ctrl+Home). */
async function caretToStart(browser: Browser): Promise<void> {
	await browser.evaluate(`${CONTENT}.focus()`);
	for (const type of ["keyDown", "keyUp"])
		await browser.call("Input.dispatchKeyEvent", {
			type,
			key: "Home",
			code: "Home",
			windowsVirtualKeyCode: 36,
			modifiers: 2,
		});
}

/** Opens `document` on Anna's page and, signed in as Ben (an Editor of Team), on `other`. */
async function bothOpen(w: HooksWorld, other: Browser, document: DocumentId): Promise<void> {
	const ben = await w.store(async (store, ctx) => {
		const person = await store.createPerson({ name: "Ben", madeBy: BY }, ctx);
		await store.setRole(
			{ workspace: ids.workspace(w.team), party: { kind: "person", person }, role: "editor", source: BY, by: BY },
			ctx,
		);
		return person;
	});
	const { token } = await w.page.server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{ person: ben, name: "Ben", provider: "test", subject: ben, label: "browser test", kind: "browser" },
				ctx,
			),
		context,
	);
	await other.size(DESKTOP);
	await other.open(`${w.page.origin}/_pi-roam/signed-in`);
	await other.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(token)})`);
	const address = `/w/${w.team}?${new URLSearchParams({ probe: "view", w: w.team, t: document, part: DocumentView })}`;
	await w.page.open(address);
	await other.open(`${w.page.origin}${address}`);
	await Promise.all(
		[w.page.browser, other].map((browser) =>
			browser.wait(`document.querySelector("[data-markdown-documents-text]") != null`),
		),
	);
}
