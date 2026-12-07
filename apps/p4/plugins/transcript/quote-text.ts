// A person's message's quotes, read from its text (a quote is written as a Markdown blockquote of its own paragraph,
// as the composer's Quote writes it), and quoted Markdown as the plain text a reference shows (`Message.Quote` in the
// user row; Ramiz's p3 c6fedb0e8, max-roam's `quote-text.ts`, without its selection's Markdown). p4 (Astra): a fence
// right after a quote opens the message's own code, and a code span keeps its words verbatim.

/**
 * A message's text in its parts, in order: its own words (with where they start in the text: they are a run of it),
 * and what it quotes (Markdown, without `>`), with its lines as runs of the text (each without its `>`, and where it
 * starts): a mention placed in a quote is found there.
 */
export type MessagePart =
	| { readonly kind: "text"; readonly text: string; readonly at: number }
	| { readonly kind: "quote"; readonly text: string; readonly lines: readonly QuotedLine[] };

/** A quoted line's words (without its `>`) and where they start in the message's text. */
export type QuotedLine = { readonly text: string; readonly at: number };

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
	let lines: QuotedLine[] = [];
	/** Where the lines gathered start in `text`, and where the next line starts. */
	let start = 0;
	let next = 0;
	let quoting: boolean | undefined;
	/** The open fence of the message's own code (its marker run), if any. */
	let fence: string | undefined;
	const close = () => {
		const whole = lines.map((line) => line.text).join("\n");
		const joined = whole.trim();
		if (quoting === true && joined) parts.push({ kind: "quote", text: joined, lines });
		// The message's own lines are kept as written: the trimmed run starts after its leading whitespace.
		else if (quoting === false && joined)
			parts.push({ kind: "text", text: joined, at: start + whole.length - whole.trimStart().length });
		lines = [];
		start = next;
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
		const words = quoted ? line.replace(/^ {0,3}> ?/, "") : line;
		lines.push({ text: words, at: next + line.length - words.length });
		next += line.length + 1;
	}
	close();
	return parts;
}

/** Whether `marker` on `line` closes the fence opened with `opener`: the same character, as long, nothing after it. */
function closes(marker: string, opener: string, line: string): boolean {
	return marker[0] === opener[0] && marker.length >= opener.length && line.trim() === marker;
}

/** A code span (kept whole), or a link or image whose label may hold code spans (the label is group 2). */
const LINK_OR_SPAN = /(`+)[\s\S]*?\1|!?\[((?:[^\]`]|(`+)[\s\S]*?\3)*)\]\([^)]*\)/g;

/** A code span: a run of backticks, its words, the same run. */
const CODE_SPAN = /(`+)([\s\S]*?)\1/g;

/**
 * Markdown as plain text on one line, as a reference shows it: no markers of emphasis, links (a link shows its
 * label), headings, lists, quotes (nested ones too) or fences, its lines joined by spaces. A code span keeps its words
 * verbatim, only its backticks dropped (`__init__` stays `__init__`), also in a link's label; emphasis that spans a
 * code span keeps its markers.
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
	// Links first, read past the code spans (a span in a label stays in it, a link written inside a span stays code),
	// then the line in code spans and text: only the text loses its emphasis.
	const linked = joined.replace(LINK_OR_SPAN, (whole, _ticks, label: string | undefined) => label ?? whole);
	let plain = "";
	let at = 0;
	for (const span of linked.matchAll(CODE_SPAN)) {
		plain += unemphasized(linked.slice(at, span.index)) + span[2];
		at = span.index + span[0].length;
	}
	return (plain + unemphasized(linked.slice(at))).replace(/\s+/g, " ").trim();
}

/** Text without the markers of emphasis. */
function unemphasized(text: string): string {
	return text
		.replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
		.replace(/(^|[^\w*])[*_](?!\s)(.+?)(?<!\s)[*_](?=[^\w*]|$)/g, "$1$2");
}
