// The chips in the composer's text: a mention (of any mention type: a person, an agent, a thing), sent as a mention
// part whose words are `@<label>`; a pasted text of more than ten lines, sent as that text; and a long answer quoted
// whole, sent as its Markdown quote in place. Backspace turns a person's or an agent's mention back into its text (the
// suggestions open on it) and selects any other chip first (a paste, a quote, or a mention whose pick took a search),
// as each is costly to lose. The callbacks are module-level: the prompt renders every chip again when one changes
// identity. Ported from p3's transcript plugin (its composer on Elanor's Composer).

import { Chip, Composer, type ComposerValue } from "@earendil-works/elanor-react";
import {
	arr,
	lit,
	type MentionPart,
	type MentionWhere,
	obj,
	PartyMention,
	type SendPart,
	type SentMention,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { DescriptionIcon, MentionChip, useMessages } from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, use } from "react";
import styles from "./composer.module.css";
import type { Quote } from "./contract.web.ts";
import { MentionChipView, WithTooltip } from "./mention-chip.tsx";
import type { Marks } from "./mention-marks.ts";
import { messages } from "./messages.ts";

/** A long pasted text, sent as `text`; `label` gives its line count. */
const PasteChip = obj({ kind: lit("paste"), id: str(), label: str(), text: str() });

/**
 * A long answer quoted whole, sent as a Markdown quote of `text`. `label` is the start of `text` as plain text on one
 * line: what the chip shows; its select and remove announcements say only its start (`spokenLabel`). `id` is
 * `quote:<answer key>`, so an answer is quoted once.
 */
const QuoteChip = obj({ kind: lit("quote"), id: str(), label: str(), text: str() });

const Segment = union([str(), MentionChip, PasteChip, QuoteChip]);

/** The schema of a message, words and chips in order; checks a stored draft (draft.ts). */
export const Message = arr(Segment);

/** A chip in a message: a mention, a long paste or a quoted answer. */
export type MessageChip = MentionChip | Static<typeof PasteChip> | Static<typeof QuoteChip>;

/** A message as the composer holds it (Elanor's `ComposerValue`). */
export type Message = ComposerValue<MessageChip>;

/**
 * The message as parts: words and mentions, in order, what is sent. A paste is its text; a quote chip becomes a
 * blockquote in its own paragraph, also when placed mid-sentence (Markdown has no inline quote); the whitespace around
 * it is dropped, as the paragraph breaks replace it. Adjacent words are one part.
 */
export function toParts(value: Message): SendPart[] {
	const parts: SendPart[] = [];
	let text = "";
	let afterQuote = false;
	for (const segment of value) {
		if (!Composer.isChip(segment)) {
			text += afterQuote ? segment.trimStart() : segment;
			afterQuote &&= segment.trim() === "";
		} else if (segment.kind === "quote") {
			const before = text.trimEnd();
			const paragraph = before !== "" || parts.length > 0;
			text = `${before}${paragraph ? "\n\n" : ""}${blockquote(segment.text)}\n\n`;
			afterQuote = true;
		} else if (segment.kind === "paste") {
			text += segment.text;
			afterQuote = false;
		} else {
			if (text !== "") parts.push(text);
			text = "";
			parts.push(mentionPart(segment));
			afterQuote = false;
		}
	}
	if (text !== "") parts.push(text);
	return parts;
}

/** A mention chip as a send carries it: without the editor's id. */
function mentionPart({ type, subject, label }: MentionChip): MentionPart {
	return { kind: "mention", type, subject, label };
}

/** The message as text: what is copied and what a reverted mention becomes; a mention is its `@<label>`. */
export function toText(value: Message): string {
	return toParts(value)
		.map((part) => (typeof part === "string" ? part : `@${part.label}`))
		.join("");
}

/** `parts` as a composer value again: words, and each mention as a new chip (a refused send's, put back). */
export function partsValue(parts: readonly SendPart[]): Message {
	return parts.map((part) =>
		typeof part === "string"
			? part
			: { kind: "mention", id: crypto.randomUUID(), label: part.label, type: part.type, subject: part.subject },
	);
}

/**
 * What a sent message said as a composer value again (a queued message taken back to edit): its words, and each mention
 * whose stored place still holds its words (`@<label>`) as a new chip there; any other stays words.
 */
export function saidValue(text: string, mentions: readonly SentMention[]): Message {
	const value: (string | MessageChip)[] = [];
	let from = 0;
	for (const { type, subject, label, at, end } of mentions) {
		if (at < from || text.slice(at, end) !== `@${label}`) continue;
		if (at > from) value.push(text.slice(from, at));
		value.push({ kind: "mention", id: crypto.randomUUID(), label, type, subject });
		from = end;
	}
	if (from < text.length) value.push(text.slice(from));
	return value;
}

/** Whether `chip` is a person's or an agent's mention: quick to type again. */
const typedAgain = (chip: MessageChip): boolean => chip.kind === "mention" && chip.type === PartyMention.name;

/**
 * Backspace on a chip: a person's or an agent's mention turns back into its text; any other chip is selected first.
 */
export const chipDeletion = (chip: MessageChip) => (typedAgain(chip) ? "revert" : "select");

/** The arrow keys move past a person's or an agent's mention in one press instead of selecting it. */
export const chipSelectable = (chip: MessageChip) => !typedAgain(chip);

const SPOKEN_CHARACTERS = 60;

/** A chip's name as a screen reader hears it on select and remove: a quote's label is too long to hear whole. */
export const spokenLabel = (chip: MessageChip): string =>
	chip.kind === "quote" ? cut(chip.label, SPOKEN_CHARACTERS) : chip.label;

/** A chip's content in the prompt, with its text in a tooltip. */
export const renderChip = (chip: MessageChip): ReactNode => <ChipView chip={chip} />;

/** More lines than this (more than the field shows) go in as a chip when pasted. */
const MAX_PASTED_LINES = 10;

/**
 * A pasted `text` as it goes in: itself, or a chip past `MAX_PASTED_LINES`. Elanor does not call it for
 * Cmd/Ctrl+Shift+V, which pastes the text as text, and Undo after a chip gives the text as text (spec row).
 */
export function pastedValue(text: string, label: (lines: number) => string): Message {
	const lines = text.split("\n").length;
	if (lines <= MAX_PASTED_LINES) return [text];
	return [{ kind: "paste", id: crypto.randomUUID(), label: label(lines), text }];
}

/** A quote chip's label is the start of its text, up to this many characters (as many as Max's chip shows). */
const LABEL_CHARACTERS = 200;

/**
 * What `quote` inserts into `draft`: its Markdown quote, then a new paragraph; a long answer as its chip, then a line
 * break; nothing when that answer's chip is there already (spec, "Chips and quotes": once per answer).
 */
export function quotedValue(quote: Quote, draft: Message): Message {
	if (quote.kind === "text" || quotedInText(quote.markdown)) return [`${blockquote(quote.markdown)}\n\n`];
	const id = `quote:${quote.key}`;
	if (draft.some((segment) => Composer.isChip(segment) && segment.id === id)) return [];
	const text = quote.markdown.trim();
	// The label needs only the start: stripping a whole long answer is costly (a 130 KB line of JSON took 160 ms).
	// Drops a lone high surrogate the cut may leave at the end.
	const head = text.slice(0, 4 * LABEL_CHARACTERS).replace(/[\uD800-\uDBFF]$/, "");
	// An answer of only an image without alt text or a rule has no plain text: show its Markdown instead.
	const plain = plainLine(head) || head.replace(/\s+/g, " ");
	return [{ kind: "quote", id, label: cut(plain, LABEL_CHARACTERS), text }, "\n"];
}

/**
 * An answer at most this long goes into the text itself, as Markdown, where it is short enough to read and edit; a
 * longer one is a chip (spec, "Chips and quotes"). Three lines leave room in the field's ten for the reply.
 */
const QUOTED_IN_TEXT = { characters: 200, lines: 3 } as const;

function quotedInText(markdown: string): boolean {
	const text = markdown.trim();
	return text.length <= QUOTED_IN_TEXT.characters && text.split("\n").length <= QUOTED_IN_TEXT.lines;
}

const FENCE = /^\s*(```|~~~)/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * `markdown` as plain text on one line, for a preview. Code (fenced or a span) stays as written; outside code, fences,
 * rules, a table's pipes and delimiter row, block marks, link targets, emphasis and escapes are dropped. A `*` or `_`
 * that does not open or close emphasis stays (`1 * 2`, `snake_case`).
 */
function plainLine(markdown: string): string {
	const parts: string[] = [];
	let fenced = false;
	for (const line of markdown.split("\n")) {
		if (FENCE.test(line)) fenced = !fenced;
		else if (fenced) parts.push(line);
		else if (!RULE.test(line) && !TABLE_DELIMITER.test(line)) parts.push(plainProse(line));
	}
	return parts.join(" ").replace(/\s+/g, " ").trim();
}

const BLOCK_MARKS = /^\s*(?:>\s*|(?:#{1,6}|[-*+]|\d+[.)])\s+)+/;
/** With `split`, yields a line's text, a span's backticks and the span's content, repeating (two capture groups). */
const CODE_SPAN = /(?<!`)(`+)(?!`)(.*?[^`])\1(?!`)/;

function plainProse(line: string): string {
	const unmarked = line.replace(BLOCK_MARKS, "");
	const cells = unmarked.trimStart().startsWith("|") ? unmarked.replaceAll("|", " ") : unmarked;
	return cells
		.split(CODE_SPAN)
		.map((part, index) => (index % 3 === 0 ? plainInline(part) : index % 3 === 2 ? part : ""))
		.join("");
}

/** A link's text; the target may hold parentheses one level deep (`[a](x_(y))`). */
const LINK = /!?\[([^\]]*)\]\((?:[^()\s]|\([^()]*\))*(?:\s+"[^"]*")?\)/g;

function plainInline(text: string): string {
	return text
		.replace(LINK, "$1")
		.replace(/(?<!\\)(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
		.replace(/(?<![\w*\\])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\w*])/g, "$1")
		.replace(/(?<![\w\\])_(?=[^\s_])(.+?)(?<=[^\s_])_(?!\w)/g, "$1")
		.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

/** `text` cut after `max` code points, with "…": never inside a surrogate pair, and without walking the rest. */
function cut(text: string, max: number): string {
	let end = 0;
	let count = 0;
	for (const point of text) {
		if (count === max) return `${text.slice(0, end)}…`;
		end += point.length;
		count += 1;
	}
	return text;
}

function blockquote(markdown: string): string {
	return markdown
		.trim()
		.split("\n")
		.map((line) => (line === "" ? ">" : `> ${line}`))
		.join("\n");
}

/** A chip's tooltip shows the first lines of its text, cut short: a long first paragraph would fill the screen. */
const TOOLTIP_LINES = 4;
const TOOLTIP_CHARACTERS = 300;

function tooltipText(text: string): string {
	const lines = text.split("\n", TOOLTIP_LINES + 1);
	const shown = lines.slice(0, TOOLTIP_LINES).join("\n").trimEnd();
	const short = cut(shown, TOOLTIP_CHARACTERS);
	return short === shown && lines.length > TOOLTIP_LINES ? `${shown}…` : short;
}

/**
 * Where the composer's chips are and which of its mentions the agent can't read (by chip id): its mention chips read it
 * to draw themselves.
 */
export type ChipPlace = { readonly where: MentionWhere; readonly marks: Marks };

/** The composer's `ChipPlace`, provided around its prompt. */
export const ChipPlaceContext = createContext<ChipPlace | undefined>(undefined);

function ChipView(props: { readonly chip: MessageChip }) {
	const { chip } = props;
	const { t } = useMessages(messages);
	const place = use(ChipPlaceContext);
	switch (chip.kind) {
		case "mention":
			return place === undefined ? (
				`@${chip.label}`
			) : (
				<MentionChipView
					label={chip.label}
					outcome={place.marks.unavailable.has(chip.id) ? "unavailable" : undefined}
					place="composer"
					subject={chip.subject}
					type={chip.type}
					where={place.where}
				/>
			);
		case "paste":
			return (
				<WithTooltip
					render={<Chip.Root data-chip-kind="paste" density="compact" variant="soft" />}
					tooltip={tooltipText(chip.text)}
				>
					<Chip.Icon>
						<DescriptionIcon />
					</Chip.Icon>
					<Chip.Label>{t("pasted")}</Chip.Label>
					<Chip.Separator />
					<Chip.Label>{chip.label}</Chip.Label>
				</WithTooltip>
			);
		case "quote":
			return (
				<WithTooltip
					render={<Chip.Root data-chip-kind="quote" density="compact" variant="soft" />}
					tooltip={tooltipText(chip.text)}
				>
					<Chip.Icon>
						<DescriptionIcon />
					</Chip.Icon>
					<Chip.Label>
						<span className={styles.quoteLead}>{t("quoted")}</span>
						<span aria-hidden="true" className={styles.quoteLeadShort}>
							{t("quotedShort")}
						</span>
					</Chip.Label>
					<Chip.Label render={<q />}>{chip.label}</Chip.Label>
				</WithTooltip>
			);
	}
}
