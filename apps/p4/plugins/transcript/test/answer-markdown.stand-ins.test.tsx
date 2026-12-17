// An answer's Markdown (`answer-markdown.tsx`) on page stand-ins (`transcript-stand-ins.tsx`: the probe's page, its
// answer written through Durable; the answer paths probe's path reader beside it, `test/plugins/answer-paths`): every
// part holding text reads its paths (a heading, a paragraph and its emphasis, the inline tags, a tight list's item, a
// table's cell, a quote), an unknown path and a link's words stay as written; a person's label reads past the name the
// Markdown reads, also into a paragraph's last two words; a link to a `file://` path is the path's chip, never a link
// (in HTML too); GitHub's HTML drawn as Elanor's parts, a tag outside its allowlist as written; no picture loads, a
// picture in HTML neither; an answer keeps its elements as it finishes (an open `<details>`, its code block), and
// Elanor's Markdown warns of nothing. In a browser (`answer-markdown.test.ts`): a wide table's words kept whole as it
// scrolls under its fade, the answer's Copy giving its text as written, and a code block's scroll kept as it finishes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { waitFor } from "@testing-library/dom";
import { KnownPath } from "../../../test/plugins/answer-paths/contract.ts";
import answerPaths from "../../../test/plugins/answer-paths/web.tsx";
import { party, type TranscriptWorld, transcriptWorld } from "./transcript-stand-ins.tsx";

const ANSWERS = ids.workspace("answers");

/** The finished answer's path chips. */
const PATHS = `[data-transcript-answer="final"] [data-mention-type="${KnownPath.name}"]`;

/** The finished answer. */
const FINAL = '[data-transcript-answer="final"]';

/** The answer still being written. */
const NOTE = '[data-transcript-answer="note"]';

/** The finished answer's people chips. */
const PEOPLE = '[data-transcript-answer="final"] [data-mention-type="pi.mentions.party"]';

let w: TranscriptWorld | undefined;

afterEach(async () => {
	const opened = w;
	w = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.page.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The session "Answers" with Mia Rose among its people, its answer `text` written, the probe's page drawn. */
async function answered(text: string): Promise<void> {
	await opened();
	await probe().stream({ text, deltas: 1 }, context);
	w!.show();
	await waitFor(() => assert.ok(document.querySelector(FINAL) !== null, "answered"));
}

/** The writes into "Answers". */
const probe = () => w!.conversations.get(ANSWERS)!.probe;

/** The probe's page on the session "Answers", Mia Rose among its people, the answer paths probe beside it. */
async function opened(): Promise<void> {
	w = await transcriptWorld(
		{
			sessions: [{ session: ANSWERS, name: "Answers", people: [party(ids.person("mia"), "Mia Rose")] }],
			query: `?session=${ANSWERS}`,
			facets: [{ name: "answer-paths", facet: answerPaths }],
		},
		context,
	);
}

/** Runs `act`, answering every line Elanor's Markdown warned meanwhile (`MarkdownRoot: …`, `MarkdownBlock: …`). */
async function markdownWarnings(act: () => Promise<void>): Promise<string[]> {
	const warned: string[] = [];
	const before = console.warn;
	console.warn = (...args: unknown[]) => {
		const line = String(args[0]);
		if (line.startsWith("Markdown")) warned.push(line);
		before(...args);
	};
	try {
		await act();
	} finally {
		console.warn = before;
	}
	return warned;
}

/** The text of every element `selector` matches, in order. */
const texts = (selector: string) =>
	[...document.querySelectorAll(selector)].map((element) => element.textContent ?? "");

/**
 * The text of every element `selector` matches, in order, as it shows: each chip read by its drawn label, without the
 * words a screen reader hears after it (", person").
 */
const shownTexts = (selector: string) =>
	[...document.querySelectorAll(selector)].map((element) => {
		const copy = element.cloneNode(true) as Element;
		for (const chip of copy.querySelectorAll("[data-mention-open]"))
			chip.replaceWith(chip.querySelector("[data-mention-type]")?.textContent ?? "");
		return copy.textContent ?? "";
	});

/** The finished answer's text. */
const answerText = () => document.querySelector('[data-transcript-answer="final"]')?.textContent ?? "";

/** The finished answer's links, each its words and its address. */
const links = () =>
	[...document.querySelectorAll(`${FINAL} a`)].map((a) => `${a.textContent} ${a.getAttribute("href") ?? ""}`);

describe("an answer's Markdown on stand-ins", () => {
	it("reads the paths in every part holding text; an unknown one, a link's words stay as written", async () => {
		const parts = {
			heading: "# See /known/heading.md",
			paragraph: "In /known/paragraph.md, **/known/strong.md** *~/known/emphasis.md* ~~/known/struck.md~~",
			tags: ["sub", "sup", "u", "mark", "small"].map((tag) => `<${tag}>/known/${tag}.md</${tag}>`).join(" "),
			tight: "- /known/item.md\n- two",
			table: "| Path |\n| --- |\n| /known/cell.md |",
			quote: "> /known/quote.md",
			others: "Not /other/x.md, nor [the /known/link-words.md](https://example.com/a).",
		};
		await answered(Object.values(parts).join("\n\n"));
		const expected = [
			"heading",
			"paragraph",
			"strong",
			"emphasis",
			"struck",
			"sub",
			"sup",
			"u",
			"mark",
			"small",
			"item",
			"cell",
			"quote",
		].map((name) => `@${name === "emphasis" ? "~" : ""}/known/${name}.md`);
		await waitFor(() => assert.equal(texts(PATHS).length, expected.length, "every known path a chip"));
		assert.deepEqual(texts(PATHS), expected, "the paths in every part");
		assert.match(answerText(), /Not \/other\/x\.md, nor the \/known\/link-words\.md\./, "the others as written");
	});

	it("reads a label past the name the Markdown reads, also into a paragraph's last two words", async () => {
		await answered("Ask @Mia Rose first.\n\nThen ask @Mia Rose today.");
		await waitFor(() => assert.equal(texts(PEOPLE).length, 2, "both chips"));
		assert.deepEqual(texts(PEOPLE), ["@Mia Rose", "@Mia Rose"], "the whole label");
		assert.deepEqual(
			shownTexts('[data-transcript-answer="final"] p'),
			["Ask @Mia Rose first.", "Then ask @Mia Rose today."],
			"the words around them",
		);
	});

	it("draws a link to a file:// path as the path's chip, never as a link", async () => {
		await answered(
			'See [the notes](file:///known/notes.md), [![Map](https://pictures.test/m.png)](file:///known/map.md), <a href="file:///known/plan.md">the plan</a> and [that](file:///other/x.md).',
		);
		await waitFor(() => assert.equal(texts(PATHS).length, 3, "the known paths' chips"));
		assert.deepEqual(
			texts(PATHS),
			["@the notes", "@Map", "@the plan"],
			"named by the link's words, a picture's description",
		);
		assert.equal(document.querySelectorAll('[data-transcript-answer="final"] a').length, 0, "no link");
		assert.match(texts('[data-transcript-answer="final"] p').join(""), /and that\.$/, "the unknown one's words");
	});

	it("draws GitHub's HTML as Elanor's parts; a tag outside its allowlist as written", async () => {
		await answered(
			[
				"<details>",
				"<summary>Steps</summary>",
				"",
				"Press <kbd>Ctrl</kbd>+<kbd>C</kbd> at x<sup>2</sup>.",
				"",
				"</details>",
				"",
				"<table><tr><th>Key</th></tr><tr><td>Esc</td></tr></table>",
				"",
				"<script>alert(1)</script>",
			].join("\n"),
		);
		const details = document.querySelector(`${FINAL} details`);
		assert.equal(details?.querySelector("summary")?.textContent, "Steps", "the details' summary");
		assert.deepEqual(
			[...(details?.querySelectorAll("kbd[class]") ?? [])].map((key) => key.textContent),
			["Ctrl", "C"],
			"Elanor's keys, inside the details",
		);
		assert.equal(details?.querySelector("sup")?.textContent, "2", "a superscript");
		assert.deepEqual(
			[...document.querySelectorAll(`${FINAL} [data-fade] table :is(th, td)[data-align]`)].map(
				(cell) => cell.textContent,
			),
			["Key", "Esc"],
			"Elanor's table, in its scrolling container",
		);
		assert.ok(document.querySelector(`${FINAL} script`) === null, "no script element");
		assert.match(answerText(), /<script>alert\(1\)<\/script>/, "the script as written");
	});

	it("loads no picture: each a link to it, in a link its description, also in HTML", async () => {
		await answered(
			[
				"![A](https://pictures.test/a.png) and [![B](https://pictures.test/b.png)](https://example.com/b)",
				"",
				'<img src="https://pictures.test/c.png" alt="C"> and <a href="https://example.com/d"><img src="https://pictures.test/d.png" alt="D"></a>',
				"",
				'<picture><source srcset="https://pictures.test/e-dark.png" media="(prefers-color-scheme: dark)"><img src="https://pictures.test/e.png" alt="E"></picture>',
			].join("\n"),
		);
		assert.equal(document.querySelectorAll(`${FINAL} :is(img, picture, source)`).length, 0, "no picture element");
		assert.deepEqual(
			links(),
			[
				"A https://pictures.test/a.png",
				"B https://example.com/b",
				"C https://pictures.test/c.png",
				"D https://example.com/d",
				"E https://pictures.test/e.png",
			],
			"links to the pictures, a linked one its link",
		);
	});

	it("keeps its elements as it finishes: an open <details> and its code block; Elanor's Markdown warns of nothing", async () => {
		const code = Array.from({ length: 40 }, (_, n) => `const line${n} = "${"x".repeat(120)}";`).join("\n");
		const answer = {
			text: [
				"<details>",
				"<summary>The code</summary>",
				"",
				"```ts",
				code,
				"```",
				"",
				"</details>",
				"",
				"Done.",
			].join("\n"),
			startedAt: ids.epochMs(777),
		};
		const warned = await markdownWarnings(async () => {
			await opened();
			w!.show();
			await probe().stream({ ...answer, deltas: 4, commit: false }, context);
			await waitFor(() => assert.ok(document.querySelector(`${NOTE} details pre`) !== null, "the details' code"));
			const article = document.querySelector(NOTE)!;
			const details = article.querySelector("details")!;
			const pre = article.querySelector("pre")!;
			// The reader opens it while the answer is written.
			details.open = true;
			await probe().stream({ ...answer, deltas: 1 }, context);
			await waitFor(() => assert.ok(document.querySelector(FINAL) !== null, "finished"));
			assert.ok(document.querySelector(FINAL) === article, "the same article");
			assert.ok(article.querySelector("details") === details && details.open, "the same details, still open");
			assert.ok(article.querySelector("pre") === pre, "the same code block");
		});
		assert.deepEqual(warned, [], "Elanor's Markdown warned");
	});
});
