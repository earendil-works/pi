// A person's message's quotes, read from its text (a quote is written as a Markdown blockquote of its own paragraph,
// as the composer's Quote writes it), and quoted Markdown as the plain text a reference shows (`Message.Quote` in the
// user row; Ramiz's p3 c6fedb0e8, max-roam's `quote-text.ts`, without its selection's Markdown). p4 (Astra): a fence
// right after a quote opens the message's own code, and a code span keeps its words verbatim.

/** A message's text in its parts, in order: its own words, and what it quotes (Markdown, without `>`). */
export type MessagePart = { readonly kind: "text" | "quote"; readonly text: string };

/** A code fence's line: up to three spaces, then a run of three or more backticks or tildes. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * `text` in its parts: each run of lines that start with `>` is a quote; the rest is the message's own. A code fence
 * of the message's own (an unquoted line opening with three or more backticks or tildes, also right after a quote)
 * keeps everything up to its closing fence as the message's own code, `>` lines included; a fence left open runs to
 * the end.
 */
export function messageParts(text: string): MessagePart[] {
	const parts: MessagePart[] = [];
	let lines: string[] = [];
	let quoting: boolean | undefined;
	/** The open fence of the message's own code (its marker run), if any. */
	let fence: string | undefined;
	const close = () => {
		const joined = lines.join("\n").trim();
		if (quoting !== undefined && joined) parts.push({ kind: quoting ? "quote" : "text", text: joined });
		lines = [];
	};
	for (const line of text.split("\n")) {
		const marker = FENCE.exec(line)?.[1];
		if (fence === undefined && marker !== undefined) fence = marker;
		else if (fence !== undefined && marker !== undefined && closes(marker, fence, line)) fence = undefined;
		const quoted = fence === undefined && marker === undefined && /^ {0,3}>/.test(line);
		// A blank line after a quote ends it; inside the message's own words it is theirs.
		if (quoted !== quoting && (line.trim() !== "" || quoting)) {
			close();
			quoting = quoted;
		}
		lines.push(quoted ? line.replace(/^ {0,3}> ?/, "") : line);
	}
	close();
	return parts;
}

/** Whether `marker` on `line` closes the fence opened with `opener`: the same character, as long, nothing after it. */
function closes(marker: string, opener: string, line: string): boolean {
	return marker[0] === opener[0] && marker.length >= opener.length && line.trim() === marker;
}

/** A code span: a run of backticks, its words, the same run. */
const CODE_SPAN = /(`+)([\s\S]*?)\1/g;

/**
 * Markdown as plain text on one line, as a reference shows it: no markers of emphasis, links (a link shows its
 * label), headings, lists, quotes (nested ones too) or fences, its lines joined by spaces. A code span keeps its words
 * verbatim, only its backticks dropped (`__init__` stays `__init__`), also in a link's label.
 */
export function plainText(markdown: string): string {
	const joined = markdown
		.split("\n")
		.filter((line) => !FENCE.test(line))
		.map((line) =>
			line
				.replace(/^\s{0,3}#{1,6}\s+/, "")
				.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
				.replace(/^\s*(?:>\s?)+/, ""),
		)
		.join(" ");
	// The code spans stand aside as marks while the prose loses its markup (a link around a span and emphasis across one
	// still match), then come back verbatim.
	const spans: string[] = [];
	const masked = joined.replace(CODE_SPAN, (_span, _ticks, words: string) => mark(spans.push(words) - 1));
	return prose(masked)
		.replace(MARK, (_mark, digits: string) => spans[markIndex(digits)]!)
		.replace(/\s+/g, " ")
		.trim();
}

/** Prose without the markers of links, images and emphasis. */
function prose(text: string): string {
	return text
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
		.replace(/(^|[^\w*])[*_](?!\s)(.+?)(?<!\s)[*_](?=[^\w*]|$)/g, "$1$2");
}

// A code span's mark: U+FDD0, then its index in base 31 written with U+FDD1 to U+FDEF. These are noncharacters, which
// Unicode keeps for a program's internal use: no message text holds them, and none of prose's patterns touch them.
const MARK = /\uFDD0([\uFDD1-\uFDEF]+)/g;
const DIGITS = 31;

/** The mark of code span `index`. */
function mark(index: number): string {
	let digits = "";
	do {
		digits = String.fromCharCode(0xfdd1 + (index % DIGITS)) + digits;
		index = Math.floor(index / DIGITS);
	} while (index > 0);
	return `\uFDD0${digits}`;
}

/** The index a mark's digits write. */
function markIndex(digits: string): number {
	let index = 0;
	for (const digit of digits) index = index * DIGITS + (digit.charCodeAt(0) - 0xfdd1);
	return index;
}
