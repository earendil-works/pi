// A person's message's quotes read from its text, and quoted Markdown as the plain text a reference shows.
// A quote is a Markdown blockquote of its own paragraph, as the composer's Quote writes it. A fence right after a quote
// opens the message's own code, and a code span keeps its words verbatim.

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
	const linked = withLinkLabels(joined);
	const spans = new CodeSpans(linked);
	let plain = "";
	let at = 0;
	for (let i = 0; i < linked.length; ) {
		if (linked[i] !== "`") {
			i += 1;
			continue;
		}
		const span = spans.at(i);
		if (span === undefined) {
			i += runAt(linked, i);
			continue;
		}
		plain += unemphasized(linked.slice(at, i)) + linked.slice(i + span.ticks, span.end - span.ticks);
		i = span.end;
		at = i;
	}
	return (plain + unemphasized(linked.slice(at))).replace(/\s+/g, " ").trim();
}

// The scanners below read a person's text in linear time: a backtracking regex over the same rules (a link's label
// holding code spans, emphasis that never closes) took seconds to minutes on a few kilobytes and froze every page
// showing the message.

/**
 * `text` with each link or image (`[label](address)`, `![label](address)`) as its label; the label may hold code
 * spans, which stay as written, and a link written inside a code span stays code.
 */
function withLinkLabels(text: string): string {
	const spans = new CodeSpans(text);
	const lastParen = text.lastIndexOf(")");
	/** A link that failed from a `[` ended its scan here: every `[` before it fails the same way. */
	let failedUntil = -1;
	let out = "";
	let at = 0;
	for (let i = 0; i < text.length; ) {
		const char = text[i];
		if (char === "`") {
			i = spans.at(i)?.end ?? i + runAt(text, i);
			continue;
		}
		const open = char === "[" ? i : char === "!" && text[i + 1] === "[" ? i + 1 : -1;
		if (open < 0 || open < failedUntil) {
			i += 1;
			continue;
		}
		const link = linkAt(text, open, spans, lastParen);
		if (link.kind === "none") {
			failedUntil = link.until;
			i += 1;
			continue;
		}
		out += text.slice(at, i) + text.slice(open + 1, link.labelEnd);
		i = link.end;
		at = i;
	}
	return out + text.slice(at);
}

/** A link read from its `[`: where its label ends and where it ends, or where the scan found it is none. */
type LinkScan =
	| { readonly kind: "link"; readonly labelEnd: number; readonly end: number }
	| { readonly kind: "none"; readonly until: number };

/** The link whose `[` is at `open`: a label of characters other than `]` and backticks, or code spans, then `](…)`. */
function linkAt(text: string, open: number, spans: CodeSpans, lastParen: number): LinkScan {
	for (let i = open + 1; i < text.length; ) {
		const char = text[i];
		if (char === "`") {
			const span = spans.at(i);
			if (span === undefined) return { kind: "none", until: i };
			i = span.end;
		} else if (char === "]") {
			if (text[i + 1] !== "(" || lastParen < i + 2) return { kind: "none", until: i };
			return { kind: "link", labelEnd: i, end: text.indexOf(")", i + 2) + 1 };
		} else i += 1;
	}
	return { kind: "none", until: text.length };
}

/** The code spans of one text: a run of backticks, its words, the next run exactly as long. */
class CodeSpans {
	readonly #text: string;
	/** Where each run of backticks starts, in order, by its length: a closer is found by a search, never a scan. */
	readonly #runs = new Map<number, number[]>();

	constructor(text: string) {
		this.#text = text;
		for (let i = text.indexOf("`"); i >= 0; ) {
			const ticks = runAt(text, i);
			const starts = this.#runs.get(ticks);
			if (starts === undefined) this.#runs.set(ticks, [i]);
			else starts.push(i);
			i = text.indexOf("`", i + ticks);
		}
	}

	/** The span whose opening run starts at `start` (the start of a run): its run's length and its end, if it closes. */
	at(start: number): { readonly ticks: number; readonly end: number } | undefined {
		const ticks = runAt(this.#text, start);
		const starts = this.#runs.get(ticks) ?? [];
		let low = 0;
		let high = starts.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (starts[middle]! <= start) low = middle + 1;
			else high = middle;
		}
		const closer = starts[low];
		return closer === undefined ? undefined : { ticks, end: closer + ticks };
	}
}

/** The length of the run of backticks at `start`. */
function runAt(text: string, start: number): number {
	let end = start;
	while (text[end] === "`") end += 1;
	return end - start;
}

/** Text without the markers of emphasis: strong and strikethrough first, then emphasis. */
function unemphasized(text: string): string {
	// Linear: an opener that never closes scans to its line's end, and only the last few of each marker in a line can.
	return withoutEmphasis(text.replace(/(\*\*|__|~~)(.+?)\1/g, "$2"));
}

/** A line terminator, which no emphasis spans. */
const LINE_END = /[\n\r\u2028\u2029]/;

/**
 * `text` without single `*` and `_` emphasis: an opener at the start or after a character that is neither a word's
 * nor `*`, its words starting with no space; a closer of either character after a character that is no space, then
 * the end or a character that is neither a word's nor `*`. Each opener takes the nearest closer on its line.
 */
function withoutEmphasis(text: string): string {
	// Where each position's nearest closer is, on its line (-1: none): one pass from the end.
	const closer = new Int32Array(text.length + 1).fill(-1);
	for (let k = text.length - 1; k >= 0; k -= 1) {
		if (closesAt(text, k)) closer[k] = k;
		else if (!LINE_END.test(text[k]!)) closer[k] = closer[k + 1]!;
	}
	let out = "";
	let at = 0;
	for (let i = 0; i < text.length; ) {
		const marker = i === 0 && isMarker(text[0]) ? 0 : !/[\w*]/.test(text[i]!) && isMarker(text[i + 1]) ? i + 1 : -1;
		const first = text[marker + 1];
		const end = marker < 0 || first === undefined || /\s/.test(first) ? -1 : (closer[marker + 2] ?? -1);
		if (end < 0) {
			i += 1;
			continue;
		}
		out += text.slice(at, marker) + text.slice(marker + 1, end);
		i = end + 1;
		at = i;
	}
	return out + text.slice(at);
}

/** Whether a `*` or `_` at `k` may close emphasis. */
function closesAt(text: string, k: number): boolean {
	const after = text[k + 1];
	return isMarker(text[k]) && k > 0 && !/\s/.test(text[k - 1]!) && (after === undefined || !/[\w*]/.test(after));
}

/** Whether `char` is an emphasis marker, `*` or `_`. */
function isMarker(char: string | undefined): boolean {
	return char === "*" || char === "_";
}
