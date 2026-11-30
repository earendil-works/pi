// Markdown's tokens (marked's) as React elements, each through the component the map names for it. Never HTML
// injection: raw HTML stays visible as text, except a few attribute-less inline tags; links open only web and mail
// addresses; remote images are not loaded (a link instead).
import { Lexer, type Token, type Tokens } from "marked";
import { createElement, Fragment, type ReactNode } from "react";
import { lastWords } from "./last-words.ts";
import styles from "./markdown.module.css";
import type { MarkdownAlign, MarkdownColumn, MarkdownComponents, MarkdownHeadingDepth } from "./markdown.tsx";

export type MarkdownOptions = { readonly gfm: true; readonly breaks: boolean };

/** Inline tags written as raw HTML that render as elements; they carry no attributes. */
const INLINE_TAGS = new Set(["b", "strong", "i", "em", "code", "kbd", "sub", "sup", "s", "del", "u", "mark", "small"]);

/** The map's component for a raw inline tag that Markdown also has syntax for. */
const TAG_COMPONENTS: Record<string, "strong" | "emphasis" | "strikethrough" | "inlineCode"> = {
	b: "strong",
	strong: "strong",
	i: "emphasis",
	em: "emphasis",
	s: "strikethrough",
	del: "strikethrough",
	code: "inlineCode",
};

/** How many characters inline `tokens` read as: their text, a link's words (not its address), code as written. */
function readLength(tokens: readonly Token[]): number {
	let length = 0;
	for (const token of tokens) {
		const inner = (token as { tokens?: Token[] }).tokens;
		if (inner?.length) length += readLength(inner);
		else if (token.type === "br") length += 0;
		else if (typeof (token as { text?: unknown }).text === "string")
			length += (token as { text: string }).text.length;
	}
	return length;
}

const decoder = typeof document === "undefined" ? undefined : document.createElement("textarea");
const decoded = new Map<string, string>();

/**
 * Text with character references decoded, numeric and named, in one pass: a decoded `&#38;copy;` stays `&copy;`. A
 * textarea parses its content as text only, and the input is one reference, so every HTML entity is known.
 */
function entities(text: string): string {
	if (!text.includes("&")) return text;
	return text.replace(
		/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));/g,
		(reference, decimal, hex) => {
			if (decimal !== undefined || hex !== undefined) {
				const code = decimal !== undefined ? Number(decimal) : Number.parseInt(hex, 16);
				return code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)
					? "\ufffd"
					: String.fromCodePoint(code);
			}
			let value = decoded.get(reference);
			if (value === undefined && decoder) {
				decoder.innerHTML = reference;
				value = decoder.value;
				// Only references that decode are kept: their names are HTML's, so the cache stays bounded.
				if (value !== reference) decoded.set(reference, value);
			}
			return value ?? reference;
		},
	);
}

/** Links open only web and mail addresses; anything else (javascript:, relative paths) stays text. */
function safeHref(href: string, autolink?: boolean): string | undefined {
	// Autolinks are literal; written destinations may contain character references (`&amp;` in a query).
	const target = (autolink ? href : entities(href)).trim();
	return /^(https?:|mailto:)/i.test(target) ? target : undefined;
}

/**
 * A leaf text token's text. marked decodes numeric references but not named ones; decoding its source instead keeps a
 * reference from being decoded twice. Anything else marked changed keeps marked's text.
 */
function leafText(token: Tokens.Text | Tokens.Generic): string {
	const raw = String(token.raw);
	const text = String(token.text);
	return raw === text ||
		raw.replace(/&#(?:\d{1,7}|[xX][0-9a-fA-F]{1,6});/g, (reference) => entities(reference)) === text
		? entities(raw)
		: entities(text);
}

/**
 * The text that ends a line of a paragraph, with its last two words held together, so the last word does not stand
 * alone on a line of its own. As `text-wrap: pretty` does in Chromium, but the same in every browser and without
 * moving the lines before (Safari's `pretty` breaks the whole paragraph anew). The words are held by an element,
 * not by a no-break space: copied text is as written.
 */
function lastWordsTogether(text: string): ReactNode {
	const words = lastWords(text);
	if (!words) return text;
	return (
		<>
			{words.before}
			<span className={styles.together}>{words.pair}</span>
		</>
	);
}

/** A raw tag written alone: `<b>`, `</b>` or `<br/>`, without attributes. */
function rawTag(text: string): { name: string; closing: boolean; self: boolean } | undefined {
	const tag = /^<(\/?)([a-z][a-z0-9]*)\s*(\/?)>$/i.exec(text.trim());
	return tag?.[2] ? { name: tag[2].toLowerCase(), closing: tag[1] === "/", self: tag[3] === "/" } : undefined;
}

const isComment = (text: string): boolean => /^<!--[\s\S]*-->$/.test(text.trim());

/** GFM's column alignment as a logical one. */
const alignment = (align: string | null): MarkdownAlign =>
	align === "center" ? "center" : align === "right" ? "end" : "start";

/** Renders the blocks of `source` (one top-level block, with the link definitions it may reference). */
export function renderMarkdown(
	source: string,
	options: MarkdownOptions,
	components: MarkdownComponents,
	/** Paragraphs keep their last two words together (`lastWordsTogether`). Not for a text that is still growing. */
	together = true,
): ReactNode[] {
	/** `ends`: the token's text ends a line of a paragraph. */
	function inlineToken(token: Token, key: string, inLink: boolean, ends = false): ReactNode {
		switch (token.type) {
			case "text": {
				if (token.tokens) return <Fragment key={key}>{inline(token.tokens, key, inLink, ends)}</Fragment>;
				const text = token.escaped ? String(token.text) : leafText(token as Tokens.Text);
				return <Fragment key={key}>{ends ? lastWordsTogether(text) : text}</Fragment>;
			}
			case "checkbox":
				// A task item's state is its list item's (`listItem`'s `checked`).
				return null;
			case "escape":
				return <Fragment key={key}>{token.text}</Fragment>;
			case "strong":
				return createElement(components.strong, { key }, inline(token.tokens, key, inLink));
			case "em":
				return createElement(components.emphasis, { key }, inline(token.tokens, key, inLink));
			case "del":
				return createElement(components.strikethrough, { key }, inline(token.tokens, key, inLink));
			case "codespan":
				return createElement(components.inlineCode, { key }, entities(token.text));
			case "br":
				return <br key={key} />;
			case "link": {
				// Footnotes are not supported: `[^1]` stays as written instead of linking to a definition's text.
				if (/^\[\^[^\]]+\]$/.test(token.raw)) return <Fragment key={key}>{token.raw}</Fragment>;
				const href = inLink
					? undefined
					: safeHref(token.href, (token as Tokens.Link & { autolink?: boolean }).autolink);
				const children = inline(token.tokens, key, true);
				return href ? (
					createElement(components.link, { key, href, title: token.title ?? undefined }, children)
				) : (
					<Fragment key={key}>{children}</Fragment>
				);
			}
			case "image": {
				// Remote images are not loaded: a link to them, named by their description; inside a link (a badge), its
				// label.
				const href = inLink ? undefined : safeHref(token.href);
				const label = token.text || token.href;
				return href ? (
					createElement(components.link, { key, href, title: token.title ?? undefined }, label)
				) : (
					<Fragment key={key}>{label}</Fragment>
				);
			}
			default:
				return <Fragment key={key}>{token.raw}</Fragment>;
		}
	}

	/**
	 * Inline tokens. Allowed raw tags become elements only with their closing tag, nested at most eight deep; anything
	 * else stays literal text. Pairs are found first, so building is one pass with nothing moved afterwards.
	 */
	function inline(tokens: readonly Token[] | undefined, key: string, inLink = false, paragraph = false): ReactNode[] {
		const list = tokens ?? [];
		// In a paragraph, the text before a line break or at the end ends a line.
		const ends = (index: number): boolean =>
			paragraph && together && (index === list.length - 1 || list[index + 1]?.type === "br");
		const closes = new Map<number, number>();
		const unclosed: { name: string; index: number }[] = [];
		list.forEach((token, index) => {
			const tag = token.type === "html" ? rawTag(token.text) : undefined;
			if (!tag || !INLINE_TAGS.has(tag.name) || tag.self) return;
			if (!tag.closing) {
				if (unclosed.length < 8) unclosed.push({ name: tag.name, index });
			} else if (unclosed.at(-1)?.name === tag.name) {
				const open = unclosed.pop();
				if (open) closes.set(open.index, index);
			}
		});
		const root: ReactNode[] = [];
		const elements: { tag: string; id: string; close: number; children: ReactNode[] }[] = [];
		list.forEach((token, index) => {
			const id = `${key}-${index}`;
			const out = elements.at(-1)?.children ?? root;
			const close = closes.get(index);
			if (close !== undefined) {
				elements.push({ tag: rawTag(token.raw)?.name ?? "span", id, close, children: [] });
				return;
			}
			const element = elements.at(-1);
			if (element?.close === index) {
				elements.pop();
				const component = TAG_COMPONENTS[element.tag];
				(elements.at(-1)?.children ?? root).push(
					createElement(component ? components[component] : element.tag, { key: element.id }, element.children),
				);
				return;
			}
			if (token.type !== "html") out.push(inlineToken(token, id, inLink, ends(index)));
			// Comments are hidden, as on GitHub.
			else if (isComment(token.text)) return;
			else if (rawTag(token.text)?.name === "br" && !rawTag(token.text)?.closing) out.push(<br key={id} />);
			else out.push(<Fragment key={id}>{token.raw}</Fragment>);
		});
		return root;
	}

	function listItem(item: Tokens.ListItem, key: string): ReactNode {
		return createElement(
			components.listItem,
			{ key, checked: item.task ? Boolean(item.checked) : undefined },
			item.tokens.map((child, index) => {
				const id = `${key}-${index}`;
				if (child.type === "checkbox") return null;
				// A tight item's text is inline; nested blocks (lists, code, paragraphs of loose items) follow it.
				if (child.type === "text") return inlineToken(child, id, false, true);
				return block(child, id);
			}),
		);
	}

	function cells(
		row: readonly Tokens.TableCell[],
		header: boolean,
		key: string,
		columns: readonly MarkdownColumn[],
	): ReactNode[] {
		return row.map((cell, index) => {
			const id = `${key}-${index}`;
			return createElement(
				header ? components.tableHeaderCell : components.tableCell,
				{ key: id, align: alignment(cell.align), column: columns[index] ?? { index, chars: 0 } },
				inline(cell.tokens, id),
			);
		});
	}

	function block(token: Token, key: string): ReactNode {
		switch (token.type) {
			case "space":
				return null;
			case "def":
				// Definitions are hidden, except footnotes (unsupported), which stay as written.
				return String(token.tag).startsWith("^")
					? createElement(components.paragraph, { key }, token.raw.trimEnd())
					: null;
			case "heading":
				return createElement(
					components.heading,
					{ key, depth: Math.min(Math.max(token.depth, 1), 6) as MarkdownHeadingDepth },
					inline(token.tokens, key),
				);
			case "paragraph":
			case "text":
				return createElement(
					components.paragraph,
					{ key },
					token.tokens
						? inline(token.tokens, key, false, true)
						: together
							? lastWordsTogether(entities(token.text))
							: entities(token.text),
				);
			case "code":
				return createElement(components.codeBlock, {
					key,
					code: token.text,
					language: token.lang?.split(/\s/)[0] || undefined,
				});
			case "blockquote":
				return createElement(
					components.blockquote,
					{ key },
					(token as Tokens.Blockquote).tokens.map((child, index) => block(child, `${key}-${index}`)),
				);
			case "hr":
				return createElement(components.thematicBreak, { key });
			case "list": {
				const list = token as Tokens.List;
				return createElement(
					components.list,
					{
						key,
						ordered: list.ordered,
						start: list.ordered && typeof list.start === "number" && list.start !== 1 ? list.start : undefined,
					},
					list.items.map((item, index) => listItem(item, `${key}-${index}`)),
				);
			}
			case "table": {
				const table = token as Tokens.Table;
				const columns = table.header.map(
					(_, index): MarkdownColumn => ({
						index,
						chars: Math.max(...[table.header, ...table.rows].map((row) => readLength(row[index]?.tokens ?? []))),
					}),
				);
				return createElement(
					components.table,
					{ key },
					createElement(
						components.tableHead,
						null,
						createElement(components.tableRow, null, cells(table.header, true, `${key}-head`, columns)),
					),
					createElement(
						components.tableBody,
						null,
						table.rows.map((row, index) => {
							const id = `${key}-${index}`;
							return createElement(components.tableRow, { key: id }, cells(row, false, id, columns));
						}),
					),
				);
			}
			case "html": {
				// Raw HTML blocks stay visible as written, line by line; comments are hidden, as on GitHub. A lone tag
				// line that inline HTML supports (<br>, <b>…</b>) renders as it would inside a paragraph.
				const text = String(token.text).trimEnd();
				if (isComment(text)) return null;
				return createElement(
					components.paragraph,
					{ key },
					text.split("\n").map((line, index) => {
						const id = `${key}-${index}`;
						return (
							<Fragment key={id}>
								{index > 0 && <br />}
								{inline(Lexer.lexInline(line, options), id)}
							</Fragment>
						);
					}),
				);
			}
			default:
				return createElement(components.paragraph, { key }, token.raw);
		}
	}

	return Lexer.lex(source, options).map((token, index) => block(token, `b${index}`));
}

/**
 * The sources of a text's top-level blocks. Only block boundaries are found here (marked's inline pass, the costly
 * part, runs per block); link definitions are appended to blocks that may reference them. Footnote definitions stay
 * blocks of their own: footnotes are shown as written.
 */
export function splitMarkdown(text: string, options: MarkdownOptions): string[] {
	const tokens = new Lexer(options).blockTokens(text.replace(/\r\n?/g, "\n"), []);
	const references = (token: Token) => token.type === "def" && !String(token.tag).startsWith("^");
	const definitions = tokens
		.filter(references)
		.map((token) => token.raw.trimEnd())
		.join("\n");
	return tokens
		.filter((token) => token.type !== "space" && !references(token))
		.map((token) => (definitions && token.raw.includes("[") ? `${token.raw}\n\n${definitions}` : token.raw));
}
