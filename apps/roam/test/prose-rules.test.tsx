// Prose's spacing without its `@scope` (`src/web/prose-rules.ts`), in Chromium, which rewrites nothing by itself: on
// blocks nested at random the same margin above every one as by Elanor's own rules, a Prose inside another's list items,
// quotations and UI parts too.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prose } from "@earendil-works/elanor-react";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { unscopeProse } from "../src/web/prose-rules.ts";

const LEAVES = ["p", "p", "pre", "h2", "h3", "h4", "h6", "hr", "figure", "img", "table", "span", "code"];
const HOLDERS = ["ul", "ol", "blockquote", "blockquote", "div", "div", "div", "details", "section"];

/** Blocks as Markdown and its HTML nest them, up to `depth` deep, the same for the same `random`. */
function blocks(random: (most: number) => number, root: string, depth: number): DocumentFragment {
	const all = document.createDocumentFragment();
	for (let count = 1 + random(4); count > 0; count--) {
		const tags = depth === 0 || random(2) === 0 ? LEAVES : HOLDERS;
		const element = document.createElement(tags[random(tags.length)]!);
		all.append(element);
		if (element.matches("hr, img")) continue;
		if (random(10) === 0) element.dataset.textContext = "ui";
		if (element.matches("div")) {
			if (random(8) === 0) element.dataset.codeSnippet = "";
			if (random(8) === 0) element.setAttribute("role", "separator");
			if (random(3) === 0) element.className = root;
		}
		if (tags === LEAVES) element.append("x");
		else if (!element.matches("ul, ol")) element.append(blocks(random, root, depth - 1));
		else
			for (let items = 1 + random(3); items > 0; items--) {
				const item = element.appendChild(document.createElement("li"));
				item.append(blocks(random, root, depth - 1));
			}
	}
	return all;
}

/** `element` and where it stands, for a failure's words. */
function pathOf(element: Element): string {
	const parts: string[] = [];
	for (let at: Element | null = element; at !== null && at !== document.body; at = at.parentElement)
		parts.push(
			at.localName + (at.className === "" ? "" : ".prose") + (at.hasAttribute("data-text-context") ? "[ui]" : ""),
		);
	return parts.toReversed().join(" > ");
}

describe("Prose's spacing without a scope", () => {
	it("gives every block the margin Elanor's rules give it, and is WebKit's alone", async (t) => {
		const page = await componentPage({ builtIns: [] });
		page.render(<Prose data-case="">Text</Prose>);
		// The tests' stylesheet comes from another origin, whose rules no page may read: the same text as a sheet of ours.
		const sheet = new CSSStyleSheet();
		let rules = "";
		for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
			if (new URL(link.href).origin === location.origin) continue;
			rules += await (await fetch(link.href)).text();
			link.remove();
		}
		sheet.replaceSync(rules);
		document.adoptedStyleSheets = [sheet];
		const root = await waitFor(() => {
			const prose = document.querySelector("[data-case]");
			assert.ok(prose !== null);
			return prose.className;
		});
		let seed = 7;
		const random = (most: number) => {
			seed = (seed * 48_271) % 2_147_483_647;
			return seed % most;
		};
		const drawn = document.createElement("div");
		for (let count = 0; count < 200; count++) {
			const prose = document.createElement("div");
			prose.className = root;
			if (random(12) === 0) prose.dataset.textContext = "ui";
			prose.append(blocks(random, root, 4));
			drawn.append(prose);
		}
		document.body.append(drawn);
		// As the transcript marks them; a quote that holds one is known without.
		for (const heading of drawn.querySelectorAll<HTMLElement>("h2, h3, h4, h6")) {
			const holder = heading.parentElement!;
			if (holder.matches("blockquote") && random(2) === 0) continue;
			holder.dataset.heads = `${holder.dataset.heads ?? ""} ${heading.localName}`;
		}
		// A margin above shows on no inline element.
		const elements = [...drawn.querySelectorAll("*")].filter(
			(element) => element.matches("span") || getComputedStyle(element).display !== "inline",
		);
		const margins = () => elements.map((element) => getComputedStyle(element).marginBlockStart);
		const before = margins();
		assert.ok(elements.length > 5000 && new Set(before).size > 5, `${elements.length} blocks`);
		assert.equal(unscopeProse([sheet]), 0, "Chromium is faster with Elanor's own");
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		assert.equal(unscopeProse([sheet]), 11, "Elanor's rules, read as expected");
		const after = margins();
		const differ = elements.flatMap((element, at) =>
			before[at] === after[at] ? [] : [`${before[at]} became ${after[at]}: ${pathOf(element)}`],
		);
		assert.deepEqual(differ.slice(0, 5), []);
		assert.equal(unscopeProse([sheet]), 0, "no scope is left");
		drawn.remove();
	});
});
