// No rule of the page has a `+` or `~` before an element it doesn't name, with more steps down from there
// (`.working + * svg`). To match one, WebKit on Linux looks at what stands before every element above each `svg` and marks
// all of those as depending on it: it then styles every row of a conversation anew for each row drawn above them (390 ms at
// 300 rows there, without the rule 11). Safari on iOS 27.2 doesn't (1 to 2 ms either way). It reads every stylesheet of Pi
// Roam and Elanor's, not WebKit: no browser that runs the tests pays for such a rule.

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

describe("the page's selectors", () => {
	it("refuses a + or ~ before an element without a name that is not the last one; the others pass", () => {
		const refused = [
			".working + * svg",
			".working + * :where([data-semantic]) > svg",
			".a ~ span > .b",
			".a + :not(.b) .c",
			".a + :has(.b) .c",
			".x :is(.a + *) .b",
			".ok, .a + * .b",
			".outer { .a ~ * { } .a + * > .b { } }",
			"@media (hover: hover) { .a + * .b { } }",
		];
		const passed = [
			".a + *",
			".a > * + *",
			".a + .b .c",
			".a + [data-b] > svg",
			".a .b + .c",
			".a:has(+ .b) > .c",
			".outer { & + & .c { } }",
			".a { margin: calc(1px + 2px) } /* .a + * .b */ .c { content: '+ * {' }",
		];
		const found = (css: string) => unnamedSteps(css.includes("{") ? css : `${css} { }`).length;
		assert.deepEqual(
			refused.filter((css) => found(css) !== 1),
			[],
		);
		assert.deepEqual(
			passed.filter((css) => found(css) !== 0),
			[],
		);
	});

	it("none of Pi Roam's own or Elanor's stylesheets has one", () => {
		const sheets = [
			...globSync(["src/**/*.css", "plugins/**/*.css"], { cwd: APP }).map((file) => join(APP, file)),
			fileURLToPath(import.meta.resolve("@earendil-works/elanor-react/elanor.min.css")),
		];
		assert.ok(sheets.length > 100, `${sheets.length} stylesheets`);
		const offences = sheets.flatMap((file) =>
			unnamedSteps(readFileSync(file, "utf8")).map((selector) => `${relative(APP, file)}: ${selector}`),
		);
		assert.deepEqual(offences, [], "give the element after the + or ~ a class of its own, or the rule to its parent");
	});
});

/** The selectors of `css` with a `+` or `~` before an element without a name that is not their last one. */
function unnamedSteps(css: string): string[] {
	// No braces or separators left in comments and strings.
	const plain = css.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""');
	const preludes = [...plain.matchAll(/([^;{}]*)\{/g)].map((match) => match[1]!.trim());
	return preludes
		.filter((prelude) => prelude !== "" && !prelude.startsWith("@"))
		.flatMap((prelude) => split(prelude, ","))
		.filter((selector) => steps(selector, false));
}

/** Whether `selector` has such a `+` or `~`, itself or in an `:is()` of it; `further`: more steps come after it. */
function steps(selector: string, further: boolean): boolean {
	// `a + b > c` as a, +, b, >, c.
	const parts = split(selector.trim().replace(/\s*([+~>])\s*(?![^([]*[)\]])/g, " $1 "), " ").filter(
		(part) => part !== "",
	);
	return parts.some((part, at) => {
		const more = further || at < parts.length - 1;
		if (part === "+" || part === "~") {
			const next = parts[at + 1] ?? "";
			return (further || at + 2 < parts.length) && !/[.#[&]/.test(next.replace(/:(?:not|has)\(.*\)/g, ""));
		}
		return [...part.matchAll(/:(?:is|where|not|has)\((.*)\)/g)].some((inner) =>
			split(inner[1]!, ",").some((each) => steps(each, more)),
		);
	});
}

/** `text` split at each `separator` outside parentheses and brackets. */
function split(text: string, separator: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let from = 0;
	for (let at = 0; at < text.length; at++) {
		const char = text[at]!;
		if (char === "(" || char === "[") depth += 1;
		else if (char === ")" || char === "]") depth -= 1;
		else if (char === separator && depth === 0) {
			parts.push(text.slice(from, at));
			from = at + 1;
		}
	}
	parts.push(text.slice(from));
	return parts;
}
