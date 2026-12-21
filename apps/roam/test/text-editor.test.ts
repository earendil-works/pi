// A shared text in two browsers (`TextEditor`, `useCollabText`; target §4 "A text per thing", §5): Anna and Ben open
// the same pad (the `rc-pad` recipe) and type into it at once, keystroke by keystroke; both end on the same text with
// every word each typed, and each sees the other's cursor with their name; an agent's replacement shows on both pages
// as its caret until it fades, named by its session for Anna, present in it, and "Agent" for Ben, who isn't (the
// hidden-names rule); Anna's edits made while her link is down reach Ben once it is
// back. The latency of a remote keystroke (Anna's insert to its showing on Ben's page) is
// measured and printed, on a short text and on a 1 MB one. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE, sessionOf, type ThingId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BROWSER_SKIP, Browser, DESKTOP, ids, Place } from "@earendil-works/pi-roam/v1/testing";
import { PadKind, PadView } from "../docs/recipes/rc-pad/contract.ts";
import { AGENT_CURSOR_MS } from "../src/things/text-session.ts";
import { closeChecked, type HooksWorld, hooksWorld } from "./hooks-world.ts";
import { BY } from "./things/kind-server.ts";
import { eventually } from "./until.ts";

/** A megabyte of Markdown as people write it: sections of a heading and short paragraphs. */
const MEGABYTE =
	"## A section\n\nA paragraph with **bold** words and a [link](https://example.com).\n\n- an item\n- another\n\n".repeat(
		11_000,
	);

/** The pad's editor: CodeMirror in its shadow root. */
const EDITOR = "[data-text-editor]";

/** An expression: the editable content, inside the editor's shadow root. */
const CONTENT = `document.querySelector("${EDITOR}")?.shadowRoot?.querySelector(".cm-content")`;

/** The pad's text as an editor shows it: its lines' text, joined, the others' carets (their names) left out. */
const SHOWN = `[...(${CONTENT}?.querySelectorAll(".cm-line") ?? [])].map((line) => {
	const copy = line.cloneNode(true);
	for (const caret of copy.querySelectorAll(".pi-roam-text-caret")) caret.remove();
	return copy.textContent;
}).join("\\n")`;

describe("a shared text in two browsers", { skip: BROWSER_SKIP }, () => {
	it("converges on both pages typing at once, each seeing the other's cursor", async () => {
		const w = await hooksWorld({ plugins: ["docs/recipes/rc-pad"], viewport: DESKTOP, colorScheme: "light" });
		const other = await Browser.start();
		try {
			const pad = await padIn(w);
			await bothOpen(w, other, pad);
			console.log(`a remote keystroke showed after ${(await latency(w, other, "§")).toFixed(1)} ms`);

			// Both type at once, a key at a time.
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
			// The same text on both, once both settled: no page shows a value the other moved past.
			const text = await eventually(
				async () => [await w.page.browser.evaluate<string>(SHOWN), await other.evaluate<string>(SHOWN)] as const,
				([a, b]) => a === b && a.includes(anna.trim()) && a.includes(bens.trim()),
			).then(([a]) => a);
			assert.ok(text.includes(anna.trim()) && text.includes(bens.trim()), `each one's words whole: ${text}`);
			// And each the other's cursor, named.
			await w.page.browser.wait(`${CONTENT}?.querySelector('[data-text-caret="Ben"]') != null`);
			await other.wait(`${CONTENT}?.querySelector('[data-text-caret="Anna"]') != null`);

			// An agent of session Research replaces words: both pages show its caret, by the session's name where the reader
			// is present in it (Anna), else as "Agent" (Ben), and lose it once it fades.
			await agentReplaces(w, pad, "Research", { old: "Ben too!", new: "Ben too, says Research." });
			const caret = (name: string) => `${CONTENT}?.querySelector('[data-text-caret="${name}"]') != null`;
			await Promise.all([w.page.browser.wait(caret("Research")), other.wait(caret("Agent"))]);
			const shown = Date.now();
			await Promise.all([w.page.browser.wait(`!(${caret("Research")})`), other.wait(`!(${caret("Agent")})`)]);
			assert.ok(Date.now() - shown >= AGENT_CURSOR_MS - 1_000, "it showed for about `AGENT_CURSOR_MS`");
			await other.wait(`(${SHOWN}).includes("Ben too, says Research.")`);

			// Anna's link drops while she types: her edits go once it is back.
			await w.dropLinks();
			await w.page.browser.call("Input.insertText", { text: " Back online." });
			await other.wait(`(${SHOWN}).includes("Back online.")`);
			assert.deepEqual(other.errors, []);
		} finally {
			await other.close();
			await closeChecked(w);
		}
	});

	it("shows a remote keystroke as quickly on a 1 MB text", async () => {
		const w = await hooksWorld({ plugins: ["docs/recipes/rc-pad"], viewport: DESKTOP, colorScheme: "light" });
		const other = await Browser.start();
		try {
			const pad = await padIn(w);
			// A megabyte written by the server before the pages open.
			await w.page.server.host.root(async (ctx) => {
				const ref = await ctx.get(PadKind.contract, { workspace: w.team, thing: pad });
				const { snapshot, client } = await ref.textOpen!({}, ctx);
				await ref.textEdit!(
					{
						lineage: snapshot.lineage,
						client,
						seq: 1,
						mutations: [[2, null, 0, `${client.toString(36)}.0`, 0, MEGABYTE]],
					},
					ctx,
				);
			}, context);
			await bothOpen(w, other, pad);
			console.log(`on a 1 MB text, a remote keystroke showed after ${(await latency(w, other, "¶")).toFixed(1)} ms`);
			assert.deepEqual(other.errors, []);
		} finally {
			await other.close();
			await closeChecked(w);
		}
	});
});

/** A pad made in Team by the test. */
function padIn(w: HooksWorld): Promise<ThingId> {
	return w.page.server.host.root(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					PadKind,
					{ name: "Notes", workspace: w.team, input: {}, by: BY },
					ctx,
				)
			).thing,
		context,
	);
}

/**
 * Session `name`'s agents (Participants on `pad`, their session a place in Team, where Anna is a Viewer and Ben has no
 * role) replace `edit` in `pad`, as their tool would.
 */
async function agentReplaces(
	w: HooksWorld,
	pad: ThingId,
	name: string,
	edit: { readonly old: string; readonly new: string },
): Promise<void> {
	const session = await w.store(async (store, ctx) => {
		const workspace = await store.makeWorkspace(
			{ kind: Place.name, workspace: ids.workspace(w.team), name, input: {}, by: BY },
			ctx,
		);
		const agents = { kind: "agent", session: sessionOf(workspace) } as const;
		await store.setRole({ workspace, party: agents, role: "editor", source: BY, by: BY }, ctx);
		await store.setRole(
			{ workspace, party: { kind: "person", person: w.anna }, role: "viewer", source: BY, by: BY },
			ctx,
		);
		// Given the pad, as a person shares a thing with a session.
		await store.setRole(
			{ workspace: ids.workspace(w.team), thing: pad, party: agents, role: "participant", source: BY, by: BY },
			ctx,
		);
		return agents.session;
	});
	await w.page.server.host.root(
		async (ctx) => {
			const ref = await ctx.get(PadKind.contract, { workspace: w.team, thing: pad });
			await ref.replace!({ edits: [edit] }, ctx);
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** Opens `pad` on Anna's page and, signed in as Ben (an Editor of Team), on `other`; each clicks into its start. */
async function bothOpen(w: HooksWorld, other: Browser, pad: ThingId): Promise<void> {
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
	const address = `/w/${w.team}?${new URLSearchParams({ probe: "view", w: w.team, t: pad, part: PadView })}`;
	await w.page.open(address);
	await other.open(`${w.page.origin}${address}`);
	const drawn = `${CONTENT} != null`;
	await Promise.all([w.page.browser.wait(drawn), other.wait(drawn)]);
	// Focus into the editor (its content is in a shadow root, which a click by selector can't name), then the caret to
	// the start (Ctrl+Home).
	for (const browser of [w.page.browser, other]) {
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
}

/**
 * How long Anna's `marker`, typed at her cursor, takes to show on `other` (Ben's page notes when it shows, Anna's
 * when she typed it; both on the machine's clock).
 */
async function latency(w: HooksWorld, other: Browser, marker: string): Promise<number> {
	await other.evaluate(`(() => {
		window.markerShown = undefined;
		const content = ${CONTENT};
		new MutationObserver((_, observer) => {
			if (!content.textContent.includes(${JSON.stringify(marker)})) return;
			window.markerShown = performance.timeOrigin + performance.now();
			observer.disconnect();
		}).observe(content, { subtree: true, childList: true, characterData: true });
	})()`);
	const typed = await w.page.browser.evaluate<number>("performance.timeOrigin + performance.now()");
	await w.page.browser.call("Input.insertText", { text: marker });
	await other.wait("window.markerShown !== undefined");
	return (await other.evaluate<number>("window.markerShown")) - typed;
}
