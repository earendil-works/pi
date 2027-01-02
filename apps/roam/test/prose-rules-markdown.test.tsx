// Prose's spacing without a scope (`src/web/prose-rules.ts`) on what Elanor's Markdown and the transcript's answers
// draw: the same margins as by Elanor's own rules, also outside the transcript and at each letter of a growing answer.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { flushSync } from "react-dom";
import { AnswerMarkdown } from "../plugins/transcript/answer-markdown.tsx";
import { unscopeProse } from "../src/web/prose-rules.ts";

const BLOCKS = {
	paragraph: "Words.",
	heading: "### Head",
	quote: "> Words.\n>\n> ### Head in it\n>\n> More.",
	quoteTitle: "> ## Title\n>\n> More.",
	list: "- a\n\n  #### Head in an item\n\n  b",
	code: "```ts\nconst a = 1;\n```",
	rule: "---",
	table: "| a |\n| --- |\n| 1 |",
	picture: "![A picture](/a.png)",
};
const PAIRS = Object.values(BLOCKS).flatMap((a) => Object.values(BLOCKS).map((b) => `${a}\n\n${b}`));

/** The page's rules twice, Elanor's own and rewritten as in WebKit; `differ` names the margins that aren't the same. */
async function bothRules(t: TestContext) {
	const page = await componentPage({ builtIns: [] });
	page.render(<p>Empty</p>);
	await page.loaded();
	let rules = "";
	for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
		rules += await (await fetch(link.href)).text();
		link.remove();
	}
	const own = new CSSStyleSheet();
	const rewritten = new CSSStyleSheet();
	own.replaceSync(rules);
	rewritten.replaceSync(rules);
	const supports = CSS.supports.bind(CSS);
	const mock = t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
	assert.equal(unscopeProse([rewritten]), 11);
	mock.mock.restore();
	const margins = (sheet: CSSStyleSheet, elements: readonly Element[]) => {
		document.adoptedStyleSheets = [sheet];
		return elements.map((element) => getComputedStyle(element).marginBlockStart);
	};
	const differ = (): string[] => {
		const elements = [...document.body.querySelectorAll("*")].filter(
			(element) => getComputedStyle(element).display !== "inline",
		);
		const before = margins(own, elements);
		const after = margins(rewritten, elements);
		return elements.flatMap((element, at) =>
			before[at] === after[at]
				? []
				: [
						`${before[at]} became ${after[at]}: ${element.previousElementSibling?.localName} + ${element.localName}`,
					],
		);
	};
	return { page, differ };
}

describe("Prose's spacing without a scope, in drawn Markdown", () => {
	for (const [where, Drawn] of [
		["outside the transcript", Markdown],
		["in an answer", AnswerMarkdown],
	] as const)
		it(`is Elanor's ${where}`, async (t) => {
			const { page, differ } = await bothRules(t);
			flushSync(() => page.render(PAIRS.map((text) => <Drawn key={text} text={text} />)));
			assert.deepEqual([...new Set(differ())], []);
		});

	it("is Elanor's at each letter of a growing answer", async (t) => {
		const { page, differ } = await bothRules(t);
		const text = "Words.\n\n> Words\n> - one\n> - two\n\nAfter.\n\n> a\n> # b\n\nEnd.\n\n> x\n> ---\n\nLast.";
		const wrong: string[] = [];
		for (let end = 1; end <= text.length; end++) {
			flushSync(() => page.render(<AnswerMarkdown text={text.slice(0, end)} />));
			for (const one of differ()) wrong.push(`${JSON.stringify(text.slice(0, end).slice(-14))}: ${one}`);
		}
		assert.deepEqual(wrong.slice(0, 6), []);
	});
});
