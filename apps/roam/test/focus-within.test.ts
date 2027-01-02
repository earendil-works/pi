// No rule of the page has a `:focus-within` in an `:is()` or `:not()` without a name beside it there, with more steps
// down after it (`.item:not(:hover, :focus-within) .more`). WebKit files such a rule under "any element" and checks the
// whole page against it each time the focus moves: a menu, a Tab, a press on a text. With the name inside
// (`.item:focus-within`) it looks at those elements alone. This reads Pi Roam's stylesheets, not WebKit: no browser that
// runs the tests pays for such a rule.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

describe("the page's :focus-within rules", () => {
	it("refuses one without a name in its brackets before a step down; the others pass", () => {
		const refused = [
			".item:not(:hover, :focus-within) .more",
			".item:is(:focus-within, :has([data-active])) .time",
			".screen:not(:focus-within) .cursor",
			".a .line:is(:hover, :focus-within) :is(.b, .c)",
			".ok, .item:where(:focus-within) .more",
		];
		const passed = [
			".item:focus-within .more",
			":is(.item:hover, .item:focus-within) .more",
			".item:not(:where(.item:hover, .item:focus-within)) .more",
			".field:is(:hover, :focus-within)",
			".head:not(:hover, :focus-within) > .button",
			".panel:has([data-field]:focus-within) .foot",
			"[data-row]:is([data-row]:focus-within) .more",
		];
		assert.deepEqual(
			refused.filter((selector) => unnamed(selector).length !== 1),
			[],
		);
		assert.deepEqual(
			passed.filter((selector) => unnamed(selector).length !== 0),
			[],
		);
	});

	it("none of Pi Roam's stylesheets has one", () => {
		const sheets = globSync(["src/**/*.css", "plugins/**/*.css"], { cwd: APP });
		assert.ok(sheets.length > 90, `${sheets.length} stylesheets`);
		const offences = sheets.flatMap((file) =>
			preludes(readFileSync(join(APP, file), "utf8")).flatMap((text) =>
				unnamed(text).map((selector) => `${file}: ${selector}`),
			),
		);
		assert.deepEqual(
			offences,
			[],
			"write the element's own name inside the brackets too: .item:not(.item:focus-within)",
		);
	});
});

/** What stands before each `{` of `css`, its comments gone. */
function preludes(css: string): string[] {
	return [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]*)\{/g)].map((match) => match[1]!.trim());
}

/** The selectors of `list` with a bare `:focus-within` in the brackets of a part that has a descendant after it. */
function unnamed(list: string): string[] {
	return split(list).filter((selector) => {
		for (const { inside, after } of brackets(selector)) {
			// A step down right after this part, not a child, a sibling or its end.
			if (!/^(?:[.#:[][^\s>+~]*)*\s+(?![>+~\s])/.test(flat(after))) continue;
			if ([...inside.matchAll(/:focus-within/g)].some(({ index }) => !/[.#[]|^[a-z]/.test(around(inside, index))))
				return true;
		}
		return false;
	});
}

/** Every `:is()`, `:not()` and `:where()` of `selector` at its top level: what is in it and what comes after. */
function brackets(selector: string): { readonly inside: string; readonly after: string }[] {
	return [...selector.matchAll(/:(?:is|not|where)\(/g)].map((match) => {
		const from = match.index + match[0].length;
		let depth = 1;
		let at = from;
		for (; at < selector.length && depth > 0; at++) depth += selector[at] === "(" ? 1 : selector[at] === ")" ? -1 : 0;
		return { inside: selector.slice(from, at - 1), after: selector.slice(at) };
	});
}

/** The one part of a selector that position `at` of `text` lies in, without what is in brackets. */
function around(text: string, at: number): string {
	let from = at;
	for (let depth = 0; from > 0; from--) {
		const before = text[from - 1]!;
		if (before === ")") depth++;
		else if (before === "(" && depth > 0) depth--;
		else if (depth === 0 && /[(,\s>+~]/.test(before)) break;
	}
	let to = at;
	for (let depth = 0; to < text.length; to++) {
		if (text[to] === "(") depth++;
		else if (text[to] === ")" && depth > 0) depth--;
		else if (depth === 0 && /[),\s>+~]/.test(text[to]!)) break;
	}
	return flat(text.slice(from, to));
}

/** `selector` with what stands in round brackets left out. */
function flat(selector: string): string {
	let text = selector;
	for (let before = ""; before !== text; ) {
		before = text;
		text = text.replace(/\([^()]*\)/g, "");
	}
	return text;
}

/** `list` at its own commas, not those in brackets. */
function split(list: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let from = 0;
	for (let at = 0; at <= list.length; at++) {
		if (list[at] === "(") depth++;
		else if (list[at] === ")") depth--;
		if (at < list.length && (list[at] !== "," || depth > 0)) continue;
		parts.push(list.slice(from, at).trim());
		from = at + 1;
	}
	return parts.filter((part) => part !== "");
}
