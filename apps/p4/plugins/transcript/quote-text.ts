// A person's message's quotes, read from its text (a quote is written as a Markdown blockquote of its own paragraph,
// as the composer's Quote writes it), and quoted Markdown as the plain text a reference shows (`Message.Quote` in the
// user row; Ramiz's p3 c6fedb0e8, max-roam's `quote-text.ts`, without its selection's Markdown).

/** A message's text in its parts, in order: its own words, and what it quotes (Markdown, without `>`). */
export type MessagePart = { readonly kind: "text" | "quote"; readonly text: string };

/**
 * `text` in its parts: each run of lines that start with `>` is a quote; the rest is the message's own (a `>` inside
 * its own fenced code is code, not a quote).
 */
export function messageParts(text: string): MessagePart[] {
	const parts: MessagePart[] = [];
	let lines: string[] = [];
	let quoting: boolean | undefined;
	let fenced = false;
	const close = () => {
		const joined = lines.join("\n").trim();
		if (quoting !== undefined && joined) parts.push({ kind: quoting ? "quote" : "text", text: joined });
		lines = [];
	};
	for (const line of text.split("\n")) {
		if (!quoting && /^ {0,3}(```|~~~)/.test(line)) fenced = !fenced;
		const quoted = !fenced && /^ {0,3}>/.test(line);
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

/**
 * Markdown as plain text on one line, as a reference shows it: no markers of emphasis, code, links, headings, lists or
 * fences, its lines joined by spaces.
 */
export function plainText(markdown: string): string {
	return markdown
		.split("\n")
		.filter((line) => !/^\s*(```|~~~)/.test(line))
		.map((line) =>
			line
				.replace(/^\s{0,3}#{1,6}\s+/, "")
				.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, "")
				.replace(/^\s*>\s?/, ""),
		)
		.join(" ")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
		.replace(/(^|[^\w*])[*_](?!\s)(.+?)(?<!\s)[*_](?=[^\w*]|$)/g, "$1$2")
		.replace(/`+([^`]*)`+/g, "$1")
		.replace(/\s+/g, " ")
		.trim();
}
