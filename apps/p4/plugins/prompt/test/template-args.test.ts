// A prompt template's arguments filled in by pi's rules (`template-args.ts`). Pins: positional arguments, all of them
// (`$@`, `$ARGUMENTS`), defaults for one or all, slices from a position with or without a length; nothing filled in is
// read again; arguments split as a shell would: quotes start only at an argument's start, an unclosed quote is text, a
// backslash keeps the enclosing quote character and is text anywhere else, a quoted empty argument counts. Beyond pi:
// the arguments no placeholder uses follow on a line of their own, in the order typed; a chip's words are one piece of
// an argument, and the fill says where each chip landed: at its argument's first appearance, or in the unused line.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: `${…}` here is a template's placeholder, not JavaScript's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fillTemplate, type Span } from "../template-args.ts";

/** `body` filled in from `args`, with no chips. */
const filled = (body: string, args: string): string => fillTemplate(body, args, []).text;

/** The arguments `args` splits into, each in brackets (up to five). */
const split = (args: string): string => filled("[$1][$2][$3][$4][$5]", args).replaceAll("[]", "");

/** The chip spans of `args`: each `@` word, to the next space. */
const chips = (args: string): Span[] =>
	[...args.matchAll(/@\S+/g)].map((match) => ({ at: match.index, end: match.index + match[0].length }));

/** What `body` filled from `args` reads, with each chip's landed words marked `[…]` (each must read `@…`). */
function marked(body: string, args: string): string {
	const spans = chips(args);
	const fill = fillTemplate(body, args, spans);
	let text = fill.text;
	// Marked from the last, so earlier places keep their offsets.
	const landed = spans.map((span, index) => ({ at: fill.spans[index]!, length: span.end - span.at }));
	for (const { at, length } of [...landed].sort((a, b) => b.at - a.at)) {
		assert.equal(text[at], "@", `a chip lands on its words: ${text}`);
		text = `${text.slice(0, at)}[${text.slice(at, at + length)}]${text.slice(at + length)}`;
	}
	return text;
}

describe("placeholders", () => {
	it("$1, $2 take one argument each, and one past the last is empty", () => {
		assert.equal(filled("Fix $1 in $2 ($3)", "bug parser"), "Fix bug in parser ()");
	});

	it("$@ and $ARGUMENTS take every argument, joined by spaces", () => {
		assert.equal(filled("$@ / $ARGUMENTS", "a  b\tc"), "a b c / a b c");
	});

	it("with no arguments every placeholder is empty", () => {
		assert.equal(filled("<$1><$@><$ARGUMENTS><${@:2}>", ""), "<><><><>");
	});

	it("$0 is filled in with nothing", () => {
		assert.equal(filled("<$0>", "a"), "<>\na");
	});

	it("$10 is the tenth argument, not the first followed by a 0", () => {
		assert.equal(filled("<$10>", "1 2 3 4 5 6 7 8 9 ten"), "<ten>\n1 2 3 4 5 6 7 8 9");
	});

	it("a placeholder inside a word is filled in, and other names are left as written", () => {
		assert.equal(filled("pre$@post $arguments $X", "a"), "preapost $arguments $X");
	});

	it("${N:-default} takes the default when the argument is missing or empty", () => {
		assert.equal(filled("Focus on ${1:-correctness}.", ""), "Focus on correctness.");
		assert.equal(filled("Focus on ${1:-correctness}.", '""'), "Focus on correctness.");
		assert.equal(filled("Focus on ${1:-correctness}.", "concurrency"), "Focus on concurrency.");
		assert.equal(filled("${2:-the rest, all of it}", "one"), "the rest, all of it\none");
	});

	it("${@:-default} and ${ARGUMENTS:-default} take the default only when there are no arguments", () => {
		assert.equal(filled("${@:-everything} ${ARGUMENTS:-all}", ""), "everything all");
		assert.equal(filled("${@:-everything}", "a b"), "a b");
	});

	it("${@:N} takes the arguments from position N, ${@:0} all of them", () => {
		assert.equal(filled("${@:2} $1", "a b c"), "b c a");
		assert.equal(filled("${@:0}", "a b c"), "a b c");
		assert.equal(filled("<${@:9}>", "a b c"), "<>\na b c");
	});

	it("${@:N:L} takes L arguments from position N", () => {
		assert.equal(filled("${@:2:2}", "a b c d"), "b c\na d");
		assert.equal(filled("<${@:2:0}>", "a b c"), "<>\na b c");
		assert.equal(filled("${@:2:99} $1", "a b c"), "b c a");
	});

	it("an argument or a default holding a placeholder is not filled in again", () => {
		assert.equal(filled("$1 $2", "$2 x"), "$2 x");
		assert.equal(filled("${1:-$ARGUMENTS}", ""), "$ARGUMENTS");
		assert.equal(filled("${@:1}", "${@:2} b"), "${@:2} b");
	});
});

describe("splitting the arguments", () => {
	it("splits on any whitespace, newlines included, outside quotes", () => {
		assert.equal(split("  a\n\n\tb  c  "), "[a][b][c]");
	});

	it("keeps quoted spaces and newlines in one argument, single or double quotes", () => {
		assert.equal(split(`"first arg" 'second arg' "line1\nline2"`), "[first arg][second arg][line1\nline2]");
	});

	it("keeps a quoted empty argument in its place", () => {
		assert.equal(filled("[$1][$2][$3]", "a '' c"), "[a][][c]");
	});

	it("keeps apostrophes inside words as text", () => {
		assert.equal(split("why doesn't the user's cache"), "[why][doesn't][the][user's][cache]");
	});

	it("keeps a quote with no closing match as text", () => {
		assert.equal(split(`say "hello world`), `[say]["hello][world]`);
		assert.equal(split("'tis the"), "['tis][the]");
		assert.equal(split(`"it's" 'x`), "[it's]['x]");
	});

	it("keeps the enclosing quote character after a backslash inside quotes, other backslashes as typed", () => {
		assert.equal(split(`"quoted \\"text\\"" 'it\\'s here'`), `[quoted "text"][it's here]`);
		assert.equal(split(`"C:\\dir\\file" 'a\\"b'`), `[C:\\dir\\file][a\\"b]`);
		assert.equal(split(`say \\"hi`), `[say][\\"hi]`);
	});

	it("keeps unicode and special characters", () => {
		assert.equal(split("日本語 🎉 $100 @user"), "[日本語][🎉][$100][@user]");
	});
});

describe("the arguments no placeholder uses", () => {
	it("follow the filled text on a new line, in the order typed, joined by spaces", () => {
		assert.equal(filled("Review $2.", "and auth.ts be brief"), "Review auth.ts.\nand be brief");
	});

	it("add nothing when every argument is used", () => {
		assert.equal(filled("Review $1 for ${2:-correctness}.", "auth.ts security"), "Review auth.ts for security.");
	});

	it("are every argument for a template with no placeholder", () => {
		assert.equal(filled("Explain the build.", "in short"), "Explain the build.\nin short");
	});

	it("never include an argument a default, a slice or $@ used", () => {
		assert.equal(filled("${1:-x} ${@:2:1}", "a b c"), "a b\nc");
		assert.equal(filled("$ARGUMENTS", "a b"), "a b");
		assert.equal(filled("${@:-none}", "a b"), "a b");
	});

	it("keep their quoted text as one argument", () => {
		assert.equal(filled("Hi.", `'one two' three`), "Hi.\none two three");
	});
});

describe("where chips land", () => {
	it("a chip moves with its argument to the placeholder", () => {
		assert.equal(marked("Review $1 for ${2:-correctness}.", "@auth.ts security"), "Review [@auth.ts] for security.");
	});

	it("a chip in an unused argument lands in the line after the filled text", () => {
		assert.equal(
			marked("Review $1 for ${2:-correctness}.", "@auth.ts security @notes.md"),
			"Review [@auth.ts] for security.\n[@notes.md]",
		);
	});

	it("a chip lands once, where its argument first appears; a later copy is plain text", () => {
		const fill = fillTemplate("$1 and $1", "@a", [{ at: 0, end: 2 }]);
		assert.deepEqual(fill, { text: "@a and @a", spans: [0] });
	});

	it("a chip inside a longer argument keeps its offset in it", () => {
		assert.equal(marked("Fix: $1", `"see @a now"`), "Fix: see [@a] now");
		assert.equal(marked("$2 $1", "x@a y"), "y x[@a]");
	});

	it("chips in $@ and slices land at their arguments' places", () => {
		assert.equal(marked("[$@] [${@:2}]", "@a b @c"), "[[@a] b [@c]] [b @c]");
		assert.equal(marked("${@:2}: $1", "@a b @c"), "b [@c]: [@a]");
	});

	it("a chip's words are never split or read for quotes", () => {
		const args = `@Anna Smith's 'x`;
		const fill = fillTemplate("[$1][$2]", args, [{ at: 0, end: 13 }]);
		assert.deepEqual(fill, { text: "[@Anna Smith's]['x]", spans: [1] });
	});

	it("a chip inside an unclosed quote lands where the quote's text is read again", () => {
		const fill = fillTemplate("[$1][$2]", `"@a b`, [{ at: 1, end: 3 }]);
		assert.deepEqual(fill, { text: `["@a][b]`, spans: [2] });
	});
});
