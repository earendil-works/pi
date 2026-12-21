// The chips in the composer's text: mentions, long pastes, quoted answers and files while they upload.
// An upload's chip is never sent nor stored: once landed it becomes its file's mention.
// Backspace selects a paste, a quote or an upload first, as each is costly to lose. The callbacks are module-level:
// the prompt renders every chip again when one changes identity.

import { Chip, Composer, type ComposerValue } from "@earendil-works/elanor-react";
import { arr, type JsonValue, lit, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { SentMention } from "@earendil-works/pi-roam/v1/harness";
import { type MentionPart, type MentionWhere, PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { DescriptionIcon, UploadFileIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { MentionChip, type MentionParts } from "@earendil-works/pi-roam/v1/web/mentions";
import { createContext, type ReactNode, use, useSyncExternalStore } from "react";
import styles from "./composer.module.css";
import type { Quote } from "./contract.web.ts";
import { MentionChipView, WithTooltip } from "./mention-chip.tsx";
import type { Marks } from "./mention-marks.ts";
import { messages } from "./messages.ts";
import { useFailureText } from "./upload-notices.tsx";
import type { DraftUploads } from "./uploads.ts";

/** A long pasted text, sent as `text`; `label` gives its line count. */
const PasteChip = obj({ kind: lit("paste"), id: str(), label: str(), text: str() });

/**
 * A long answer quoted whole, sent as a Markdown quote of `text`. `label` is the start of `text` as plain text on one
 * line: what the chip shows; its select and remove announcements say only its start (`spokenLabel`). `id` is
 * `quote:<answer key>`, so an answer is quoted once.
 */
const QuoteChip = obj({ kind: lit("quote"), id: str(), label: str(), text: str() });

/**
 * A file from this browser while it uploads (or failed to): `label` is the file's name; how it goes is the draft's
 * uploads' (`uploads.ts`), by `id`. Never stored: a draft read back has none (spec: uploads not done are discarded).
 */
export type UploadChip = { readonly kind: "upload"; readonly id: string; readonly label: string };

const Segment = union([str(), MentionChip, PasteChip, QuoteChip]);

/** The schema of a stored message, words and chips in order, uploads left out; checks a stored draft (draft.ts). */
export const Message = arr(Segment);

/** A chip in a message: a mention, a long paste, a quoted answer or an upload. */
export type MessageChip = MentionChip | Static<typeof PasteChip> | Static<typeof QuoteChip> | UploadChip;

/** A message as the composer holds it (Elanor's `ComposerValue`). */
export type Message = ComposerValue<MessageChip>;

/** Whether `segment` is an upload's chip (`UploadChip`): a file from this browser, never stored. */
export function isUpload(segment: Message[number]): segment is UploadChip {
	return typeof segment !== "string" && segment.kind === "upload";
}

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
		} else if (segment.kind === "upload") {
			// Never sent (a send waits for its uploads to land as mentions): its name, as copied.
			text += segment.label;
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

/**
 * Mention `part` as a new chip of the composer's (dropped, pasted). Its editor's id is a key within the draft, never
 * sent nor a stored record's id; its subject came as JSON (checked against its type's schema where the chip is drawn),
 * which the part's `unknown` hides from TypeScript.
 */
export function mentionChip(part: MentionPart): MentionChip {
	return { ...part, id: crypto.randomUUID(), subject: part.subject as JsonValue };
}

/** A mention chip as a send carries it: without the editor's id. */
function mentionPart({ type, subject, label }: MentionChip): MentionPart {
	return { kind: "mention", type, subject, label };
}

/** The message as text: what is copied and what a reverted mention becomes; a mention is its `@<label>`. */
export function toText(value: Message): string {
	return saidText(toParts(value));
}

/** The said text `parts` make, as the worker makes it: words, and each mention as `@<label>`. */
export function saidText(parts: readonly SendPart[]): string {
	return parts.map((part) => (typeof part === "string" ? part : `@${part.label}`)).join("");
}

/**
 * What a sent message said as a composer value again (a queued message taken back to edit): its words, and each mention
 * whose stored place still holds its words (`@<label>`) as a new chip there; any other stays words.
 */
export function saidValue(
	text: string,
	mentions: readonly Pick<SentMention, "type" | "subject" | "label" | "at" | "end">[],
): Message {
	const value: (string | MessageChip)[] = [];
	let from = 0;
	for (const { type, subject, label, at, end } of mentions) {
		if (at < from || text.slice(at, end) !== `@${label}`) continue;
		if (at > from) value.push(text.slice(from, at));
		// The editor's id of the chip: a key within the draft, never sent nor a stored record's id. The subject was sent
		// as JSON (its type's schema checked it then), which the entry's `unknown` hides from TypeScript.
		value.push({ kind: "mention", id: crypto.randomUUID(), label, type, subject: subject as JsonValue });
		from = end;
	}
	if (from < text.length) value.push(text.slice(from));
	return value;
}

/** Backspace on a chip: a mention turns back into its text; a paste or a quote is selected first. */
export const chipDeletion = (chip: MessageChip) => (chip.kind === "mention" ? "revert" : "select");

/** The arrow keys move past a person's or an agent's mention in one press instead of selecting it. */
export const chipSelectable = (chip: MessageChip) => !(chip.kind === "mention" && chip.type === PartyMention.name);

const SPOKEN_CHARACTERS = 60;

/** A chip's name as a screen reader hears it on select and remove: a quote's label is too long to hear whole. */
export const spokenLabel = (chip: MessageChip): string =>
	chip.kind === "quote" ? cut(chip.label, SPOKEN_CHARACTERS) : chip.label;

/** A chip's content in the prompt, with its text in a tooltip. */
export const renderChip = (chip: MessageChip): ReactNode => <ChipView chip={chip} />;

/** More lines than this (more than the field shows) go in as a chip when pasted. */
const MAX_PASTED_LINES = 10;

/**
 * A pasted `text` as it goes in: a chip past `MAX_PASTED_LINES`; else a copy of sent chips (`copied`, its words and
 * mentions: `pastedMentionParts`) as its words and the chips again; else itself. Elanor does not call it for
 * Cmd/Ctrl+Shift+V, which pastes the text as text, and Undo after a chip gives the text as text (spec row).
 */
export function pastedValue(text: string, label: (lines: number) => string, copied?: MentionParts): Message {
	const lines = text.split("\n").length;
	if (lines <= MAX_PASTED_LINES)
		return copied === undefined
			? [text]
			: copied.map((part) => (typeof part === "string" ? part : mentionChip(part)));
	// The editor's id of the chip: a key within the draft, never sent nor a stored record's id.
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
 * Where the composer's chips are, which of its mentions the agent can't read (by chip id) and how its uploads go: its
 * mention and upload chips read it to draw themselves.
 */
export type ChipPlace = { readonly where: MentionWhere; readonly marks: Marks; readonly uploads: DraftUploads };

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
		case "upload":
			return place === undefined ? chip.label : <UploadChipView chip={chip} uploads={place.uploads} />;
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

/**
 * A file from this browser on its way (Max's File chip): "Upload › name", its place quieter (Elanor's chip quiets a
 * label before another), the name in the secondary colour over a bar filling at its foot while it uploads (Elanor's
 * `Chip.Progress`, its labels quieted by Elanor); held until the send, its size after the name and "Uploads when you
 * send" in its tooltip; failed, the negative hue and its failure's sentence in its tooltip. The size is no
 * `Chip.Label`: Elanor caps every label before another at half the chip, so the name would be cut there while the chip
 * kept the width of the whole name, empty after the size.
 */
function UploadChipView({ chip, uploads }: { readonly chip: UploadChip; readonly uploads: DraftUploads }) {
	const { t } = useMessages(messages);
	const failure = useFailureText();
	const state = useSyncExternalStore(uploads.subscribe, () => uploads.state(chip.id));
	const failed = state?.kind === "failed";
	return (
		<WithTooltip
			render={
				<Chip.Root
					data-chip-kind="upload"
					data-upload={state?.kind ?? "gone"}
					density="compact"
					semantic={failed ? "negative" : undefined}
					variant="soft"
				/>
			}
			tooltip={failed ? failure(state.name, state.why) : state?.kind === "pending" ? t("uploadsAtSend") : chip.label}
		>
			<Chip.Icon>
				<UploadFileIcon />
			</Chip.Icon>
			<Chip.Label>{t("upload")}</Chip.Label>
			<Chip.Separator />
			<Chip.Label>{chip.label}</Chip.Label>
			{state?.kind === "pending" ? (
				<span className={styles.uploadSize} data-upload-size="">
					{t("fileSize", state.size)}
				</span>
			) : null}
			{state?.kind === "uploading" ? (
				<Chip.Progress
					aria-label={t("uploading", chip.label)}
					value={state.size === 0 ? null : Math.round((100 * state.sent) / state.size)}
				/>
			) : null}
		</WithTooltip>
	);
}
