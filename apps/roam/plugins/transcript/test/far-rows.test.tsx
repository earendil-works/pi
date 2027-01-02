// What the list lets go of far from the reader in WebKit (`list/layered-rows.ts`; its path forced in Chromium, as
// `row-effects.test.tsx` does): our own words, and a long answer's part by part, whose element then holds the same text to
// the letter. Nothing a plugin drew, in a row of its own or in one of ours, wherever it comes in: it stays as it stands.

// roam-test: plugins test/plugins/transcript-probe test/plugins/transcript-answer test/plugins/mention-kind

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { thingMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { DESKTOP, ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { written } from "../../../test/coding-page.tsx";
import { CardKind } from "../../../test/plugins/mention-kind/contract.ts";
import mentionKind from "../../../test/plugins/mention-kind/web.tsx";
import { transcriptProbePlugin } from "../../../test/plugins/transcript-probe/plugin.ts";
import type { Tree } from "../../../test/world-page.tsx";
import { isLong } from "../answer-parts.ts";
import { AnswerFoot, MessageFoot, RunLine, SenderLine } from "../contract.web.ts";
import { sent, transcriptPage } from "./transcript-page.tsx";

const WORDS = "the list lets go of what stands far above the reader, and gives it back before it shows";

/** An answer of several parts, one of them code. */
const LONG = Array.from({ length: 24 }, (_, at) =>
	at === 10 ? "```ts\nexport const answer = 42;\n```" : `Paragraph ${at}: ${WORDS}.`,
).join("\n\n");

/** More than the list keeps drawn above its end, at the height of these pages. */
const TAIL = Array.from({ length: 70 }, (_, at) => `Tail ${at}: ${WORDS}, ${WORDS}.`).join("\n\n");

type World = Awaited<ReturnType<typeof transcriptPage<object>>>;

/** A page in WebKit's way, at the end of a conversation `write` began: `LONG` after it, then `TAIL`; all at rest. */
async function farAbove(
	t: TestContext,
	write: (world: World) => Promise<void>,
	options: Pick<ComponentPageOptions, "components" | "facets"> = {},
	tree: (world: Tree) => Promise<object> = async () => ({}),
) {
	const supports = CSS.supports.bind(CSS);
	t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
	const world = await transcriptPage({ name: "Far rows", viewport: { ...DESKTOP, height: 360 }, ...options }, tree);
	await write(world);
	await below(world);
	world.show();
	await world.page.loaded();
	// The list goes from the top down: once the long answer after them went, the rows `write` made had their turn.
	await waitFor(() => assert.ok(parts().every(asleep), "the long answer's parts let go"), { timeout: 20_000 });
	return world;
}

/** What stands under the rows a case looks at: the last three rows stay drawn, wherever the reader is. */
async function below({ probe, reader }: World) {
	const writer = await probe();
	await writer.stream({ text: LONG, deltas: 1, startedAt: ids.epochMs(5_000) }, context);
	await writer.say({ from: reader, text: "One more" }, context);
	await writer.say({ from: reader, text: "And another" }, context);
	await writer.stream({ text: TAIL, deltas: 1, startedAt: ids.epochMs(6_000) }, context);
}

const scroller = () => document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
const row = (key: string) => scroller().querySelector<HTMLElement>(`[data-row-key="${key}"]`)!;
const longAnswer = () => row("a:5000").querySelector<HTMLElement>("[data-transcript-markdown]")!;
const parts = () => [...longAnswer().children];
const asleep = (element: Element) => element.hasAttribute("data-spare");

describe("a row far above the reader, in WebKit", () => {
	it("gives up its elements where all of it is ours: a message, a short answer, a run's line", async (t) => {
		await farAbove(t, async ({ probe, reader }) => {
			const writer = await probe();
			await writer.say({ from: reader, text: "A message of mine" }, context);
			await writer.call({ tool: "lookup", what: "ls", result: "a b" }, context);
			await writer.stream({ text: "A *short* answer.", deltas: 1, startedAt: ids.epochMs(1_000) }, context);
		});
		const rows = [...scroller().querySelectorAll<HTMLElement>("[data-row-key]")];
		const before = rows.slice(1, rows.indexOf(row("a:5000")));
		assert.equal(before.length, 3);
		assert.deepEqual(before.map(asleep), [true, true, true]);
		assert.match(row("a:1000").textContent!, /^A short answer\./, "the words, for Find");
		assert.equal(row("a:1000").childElementCount, 0);
	});

	it("a long answer keeps one element with its whole text, its foot, and its height; near, all its parts", async (t) => {
		await farAbove(t, async () => {});
		const answer = longAnswer();
		assert.ok(isLong(LONG) && parts().length > 2, `${parts().length} parts`);
		assert.ok(!asleep(row("a:5000")) && row("a:5000").querySelector("time") !== null, "the foot stays");
		const [text, height] = [answer.textContent, row("a:5000").offsetHeight];
		row("a:5000").scrollIntoView();
		await waitFor(() => assert.ok(!parts().some(asleep), "drawn again"));
		assert.equal(answer.textContent, text, "the same letters asleep as awake: a plugin's note counts them");
		assert.equal(row("a:5000").offsetHeight, height);
		assert.ok(text!.startsWith("Paragraph 0") && text!.includes("export const answer = 42;"));
	});

	it("keeps what Find brought up where Find put it, as the part it is in is drawn again", async (t) => {
		await farAbove(t, async () => {});
		const hit = () => getSelection()!.getRangeAt(0).getBoundingClientRect().top;
		for (const word of ["Paragraph 9", "Paragraph 23"]) {
			const part = parts().find((part) => part.textContent!.includes(word))!;
			assert.ok(asleep(part));
			// As Find does in WebKit, all in one go.
			const at = part.textContent!.indexOf(word);
			getSelection()!.setBaseAndExtent(part.firstChild!, at, part.firstChild!, at + word.length);
			scroller().scrollTop += hit() - scroller().getBoundingClientRect().top - 60;
			const before = hit();
			await waitFor(() => assert.ok(!asleep(part), "drawn again"));
			assert.equal(getSelection()!.toString(), word);
			assert.ok(Math.abs(hit() - before) <= 1, `${word} moved ${hit() - before} px`);
		}
	});

	it("measures anew as the text gets bigger and the list no narrower", async (t) => {
		await farAbove(t, async () => {});
		const root = document.documentElement;
		t.after(() => root.style.removeProperty("font-size"));
		const [width, height] = [scroller().clientWidth, longAnswer().offsetHeight];
		root.style.fontSize = "150%";
		await waitFor(() => assert.ok(!parts().some(asleep), "drawn again"));
		assert.equal(scroller().clientWidth, width);
		assert.ok(longAnswer().offsetHeight > height * 1.2, "taller");
		for (const part of parts()) assert.ok(part.scrollHeight - part.clientHeight <= 1, "no words over the next part");
	});

	it("gives Tab the next button its way, and draws nothing else for it", async (t) => {
		await farAbove(t, async () => {});
		const code = parts().find((part) => part.textContent!.includes("export const answer"))!;
		const press = (on: HTMLElement, shiftKey: boolean) => {
			on.focus();
			assert.ok(document.activeElement === on, "the focus stands where Tab starts");
			on.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true }));
			return parts().filter((part) => !asleep(part));
		};
		const [before, after] = [document.createElement("button"), document.createElement("button")];
		t.after(() => {
			before.remove();
			after.remove();
		});
		scroller().before(before);
		scroller().after(after);
		assert.deepEqual(press(after, false), [], "the way out of the list");
		assert.deepEqual(press(before, false), [code], "the first button from above");
		await waitFor(() => assert.ok(asleep(code), "let go again"), { timeout: 5_000 });
		assert.deepEqual(press(after, true), [code], "and from below");
	});

	it("prose beside a tall code has a picture of its own, never one as tall as the code; far away they go together", async (t) => {
		const code = Array.from({ length: 60 }, (_, at) => `line(${at});`).join("\n");
		await farAbove(t, async ({ probe }) => {
			const text = `Look:\n\n\`\`\`ts\n${code}\n\`\`\``;
			await (await probe()).stream({ text, deltas: 1, startedAt: ids.epochMs(1_000) }, context);
		});
		const [part, ...others] = row("a:1000").querySelector("[data-transcript-markdown]")!.children;
		assert.equal(others.length, 0, "one part");
		assert.ok(asleep(part!) && !asleep(row("a:1000")), "the part went, its row stays");
		const text = part!.textContent;
		row("a:1000").scrollIntoView();
		await waitFor(() => assert.ok(!asleep(part!), "drawn again"));
		assert.equal(part!.textContent, text);
		const own = (element: Element) => getComputedStyle(element).willChange !== "auto";
		assert.ok(!own(part!), "the part itself has none");
		assert.deepEqual([...part!.children].map(own), [true, true], "the words and the code");
		assert.ok(own(row("a:1000").querySelector("[data-transcript-answer-foot]")!.parentElement!), "the foot");
	});

	it("keeps a plugin's entry and the card of a plugin's tool", async (t) => {
		await farAbove(t, async ({ probe }) => {
			const writer = await probe();
			await writer.note({ from: "Ann", text: "Drawn by a renderer" }, context);
			await writer.call({ tool: "probe_tool", what: "x", result: "Drawn by a card" }, context);
		});
		for (const drawn of ["[data-probe-note]", "[data-probe-result]"])
			assert.ok(document.querySelector(drawn) !== null, drawn);
	});

	/** A part with a state of its own, which would be gone were it drawn anew. */
	function Kept() {
		const [id] = useState(() => Math.random());
		return <b data-test-kept={id}>kept</b>;
	}
	const replaced = [
		{ name: "an answer's foot", token: AnswerFoot, key: "a:1000" },
		{ name: "what stands under a message", token: MessageFoot, key: "message" },
		{ name: "the line that names a sender", token: SenderLine, key: "message" },
		{ name: "a run's line", token: RunLine, key: "run" },
	] as const;
	for (const { name, token, key } of replaced)
		it(`keeps a row where a plugin draws ${name}`, async (t) => {
			await farAbove(
				t,
				async ({ probe }) => {
					const writer = await probe();
					await writer.say(
						{ from: { kind: "plugin", plugin: transcriptProbePlugin.name, name: "Probe" }, text: "A message" },
						context,
					);
					await writer.call({ tool: "lookup", what: "ls", result: "a b" }, context);
					await writer.stream({ text: "A short answer.", deltas: 1, startedAt: ids.epochMs(1_000) }, context);
				},
				{ components: [componentOf(token as typeof MessageFoot, Kept, { replaces: true })] },
			);
			const rows = [...scroller().querySelectorAll<HTMLElement>("[data-row-key]")].slice(1, 4);
			const at = { message: 0, run: 1, "a:1000": 2 }[key];
			assert.deepEqual(
				rows.map(asleep),
				rows.map((_, index) => index !== at),
			);
			assert.ok(rows[at]!.querySelector("[data-test-kept]") !== null);
		});

	it("keeps what holds the chip of a plugin's own mention type: a message, an answer, a long one's part", async (t) => {
		const type = thingMentionType(CardKind).name;
		let subject: { readonly workspace: WorkspaceId; readonly thing: ThingId };
		const chips = () => [...document.querySelectorAll(`[data-mention-type="${type}"]`)];
		await farAbove(
			t,
			async ({ page, session, reader, probe }) => {
				const card = { kind: "mention", type, subject, label: "Card" } as const;
				const writes = await written(page, session);
				await writes.input({ author: reader, ...sent(["see ", card]) }, context);
				const writer = await probe();
				await writer.stream({ text: "`@Card` is done.", deltas: 1, startedAt: ids.epochMs(1_000) }, context);
				const long = LONG.replace("Paragraph 3:", "`@Card` 3:");
				await writer.stream({ text: long, deltas: 1, startedAt: ids.epochMs(2_000) }, context);
			},
			{ facets: [{ name: "mention-kind", facet: mentionKind }] },
			async ({ team, thing }) => {
				subject = { workspace: team, thing: await thing(CardKind, "Card") };
				return {};
			},
		);
		assert.equal(chips().length, 3, "one in each");
		const long = [...row("a:2000").querySelector("[data-transcript-markdown]")!.children];
		assert.deepEqual(
			long.map(asleep),
			long.map((part) => !part.contains(chips()[2]!)),
		);
	});

	it("keeps what a plugin put into it: pictures under a message, a button by a code block's own", async (t) => {
		// As @apoapostolov's inline images and @firstpick's message actions do: an element of their own, once the row is there.
		const put = (into: Element | null | undefined) => {
			if (into === null || into === undefined || into.querySelector(":scope > [data-test-put]") !== null) return;
			const host = document.createElement("span");
			host.dataset.testPut = "";
			into.append(host);
		};
		const watching = new MutationObserver(() => {
			put(document.querySelector("[data-transcript-user]")?.closest("[data-row-key]"));
			put(document.querySelector("[data-code-snippet]"));
		});
		watching.observe(document.body, { childList: true, subtree: true });
		t.after(() => watching.disconnect());
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const world = await transcriptPage({ name: "Far rows", viewport: { ...DESKTOP, height: 360 } }, async () => ({}));
		const probe = await world.probe();
		await probe.say({ from: world.reader, text: "A message of mine" }, context);
		await below(world);
		world.show();
		await world.page.loaded();
		const code = () => parts().filter((part) => part.querySelector("[data-code-snippet]") !== null);
		await waitFor(
			() =>
				assert.ok(
					parts().every((part) => asleep(part) || code().includes(part)),
					"the other parts let go",
				),
			{ timeout: 20_000 },
		);
		assert.equal(code().length, 1, "the part with the code stays");
		assert.equal(document.querySelectorAll("[data-test-put]").length, 2, "and the message with its pictures");
		assert.ok(!asleep(document.querySelector("[data-transcript-user]")!.closest("[data-row-key]")!));
	});
});
