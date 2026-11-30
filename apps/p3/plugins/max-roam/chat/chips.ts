// The composer's message as the prompt editor holds it: text with chips in it (quoted answers, files, commands), each
// with its own fields; how each is read out and deleted; the message as text (copied, sent); and a message as the
// device keeps it (drafts.ts, delivery.ts). Plain TypeScript, so tests import it.
import type { PromptEditor, SelectionMenu } from "../ui/index.ts";

/** An answer quoted whole; its id names the answer, so an answer is quoted once. */
export type QuoteChip = { readonly kind: "quote"; readonly id: string; readonly label: string; readonly text: string };
/** A file of the session's directory, sent as `@path`. */
export type FileChip = { readonly kind: "file"; readonly id: string; readonly label: string; readonly path: string };
/** A prompt template (`/name`) or a skill (`/skill:name`), sent as its command. */
export type CommandChip = {
	readonly kind: "command";
	readonly id: string;
	readonly label: string;
	readonly name: string;
};

/**
 * A file from this browser (picked, dropped, pasted), uploaded to the session: its name, and the key of its file in
 * the draft (`PickedFile.key`). Two chips of the same file have the same key: the file is uploaded once.
 */
export type UploadChip = {
	readonly kind: "upload";
	readonly id: string;
	readonly label: string;
	readonly file: string;
};
/** A long pasted text, kept short in the field: its label says how long (“142 lines”); sent as the text. */
export type PasteChip = { readonly kind: "paste"; readonly id: string; readonly label: string; readonly text: string };

export type ComposerChip = QuoteChip | FileChip | CommandChip | UploadChip | PasteChip;
type Segment = string | ComposerChip;

/** The composer's message: text and chips in order (adjacent texts are one, and there is no empty text). */
export type ComposerPrompt = PromptEditor.PromptValue<ComposerChip>;

/** An answer to quote: its row's key (which names it) and its text. */
export type QuotedAnswer = { readonly key: string; readonly text: string };

/** The chip quoting `text`, under `id` (`quote:` and what it quotes). */
export const quoteChip = (id: string, text: string): QuoteChip => ({
	kind: "quote",
	id,
	label: "Quoted response",
	text,
});

/**
 * Text selected in the agent's prose, as Markdown to quote: its prose as it reads, and each piece of code in a fenced
 * block with its language, so its lines, indentation and blank lines stay as they are (a fence longer than any run of
 * backticks in it).
 */
export function selectedMarkdown(parts: readonly SelectionMenu.SelectedPart[]): string {
	return parts
		.map(({ text, code }) => {
			if (!code) return text;
			const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
			const fence = "`".repeat(Math.max(3, longest + 1));
			return `${fence}${code.language ?? ""}\n${text}\n${fence}`;
		})
		.join("\n\n");
}

/** `text` as a Markdown blockquote. */
export const blockquote = (text: string): string =>
	text
		.trim()
		.split("\n")
		.map((line) => (line ? `> ${line}` : ">"))
		.join("\n");

/**
 * A response at most this long is quoted in the text itself, as Markdown, where it is short enough to read and edit;
 * a longer one is a chip. 200 characters in at most 3 lines: about three lines in the widest composer and five on a
 * phone, which leaves room in the composer's ten lines for the reply; a list or code block of more lines would fill
 * it however few characters it has.
 */
const QUOTED_IN_TEXT = { characters: 200, lines: 3 } as const;

/** Whether a response is short enough to be quoted in the text as Markdown (`QUOTED_IN_TEXT`). */
export const quotedInText = (response: string): boolean => {
	const text = response.trim();
	return text.length <= QUOTED_IN_TEXT.characters && text.split("\n").length <= QUOTED_IN_TEXT.lines;
};

/** A file's path as pi reads a reference to it: `@path`, quoted when it has spaces. */
const fileReference = (path: string): string => (/\s/.test(path) ? `@"${path}"` : `@${path}`);

/** An uploaded file as the message names it: `@uploads:name`, a place of its own, as scp writes a machine's path. */
export const uploadReference = (name: string): string => fileReference(`uploads:${name}`);

/** The upload chip of file `key` named `name`, a chip of its own (`id`) each time it is placed. */
export const uploadChip = (key: string, name: string): UploadChip => ({
	kind: "upload",
	id: crypto.randomUUID(),
	label: name,
	file: key,
});

/** A pasted text of more lines than this goes in as a chip: more than the composer shows before it scrolls. */
export const PASTED_LINES = 10;

/** The chip a pasted `text` goes in as, if it is long (more than `PASTED_LINES` lines): “142 lines”. */
export function pasteChip(text: string): PasteChip | undefined {
	const lines = text.replace(/\n+$/, "").split("\n").length;
	if (lines <= PASTED_LINES) return undefined;
	return { kind: "paste", id: crypto.randomUUID(), label: `${lines} lines`, text };
}

/** How many of a pasted text's lines its chip's tooltip shows. */
const PREVIEW_LINES = 6;

/** The first lines of a pasted text, for its chip's tooltip. */
export const pastePreview = (text: string): string => {
	const lines = text.split("\n");
	return lines.length > PREVIEW_LINES ? `${lines.slice(0, PREVIEW_LINES).join("\n")}\n…` : text;
};

/** The keys of the files a prompt's upload chips stand for, each once, in their order. */
export const uploadKeys = (prompt: ComposerPrompt): readonly string[] => [
	...new Set(
		prompt.flatMap((segment) => (typeof segment !== "string" && segment.kind === "upload" ? [segment.file] : [])),
	),
];

/**
 * A prompt, or a part of it, as text: what is copied, what a chip turns back into, and (trimmed: `messageText`) what
 * is sent. A file is `@path`, an upload `@uploads:name`, a pasted text itself, a command `/name`, and each quote a
 * Markdown blockquote of its own paragraph, also one
 * placed in the middle of a sentence (a blockquote cannot stand in a line). Spaces and line breaks that met a quote
 * go: the quote's paragraph has its own.
 */
export function promptText(prompt: ComposerPrompt): string {
	let text = "";
	let afterQuote = false;
	for (const segment of prompt) {
		if (typeof segment === "string") {
			text += afterQuote ? segment.trimStart() : segment;
			afterQuote &&= segment.trim() === "";
			continue;
		}
		if (segment.kind === "quote") {
			const before = text.trimEnd();
			text = `${before}${before ? "\n\n" : ""}${blockquote(segment.text)}\n\n`;
		} else
			text +=
				segment.kind === "file"
					? fileReference(segment.path)
					: segment.kind === "upload"
						? uploadReference(segment.label)
						: segment.kind === "paste"
							? segment.text
							: `/${segment.name}`;
		afterQuote = segment.kind === "quote";
	}
	return text;
}

/**
 * The message a prompt sends: its text (`promptText`) without the spaces around it. To the server and the model it
 * is one ordinary message, and the transcript shows the quotes as quotes.
 */
export const messageText = (prompt: ComposerPrompt): string => promptText(prompt).trim();

/** What a chip is, read after its label. */
export const chipDescription = (chip: ComposerChip): string =>
	chip.kind === "quote"
		? "quoted response"
		: chip.kind === "upload"
			? "uploaded file"
			: chip.kind === "paste"
				? "pasted text"
				: chip.kind;

/**
 * Backspace beside a quote, an upload or a pasted text selects it first: each is a whole thing, removed by one key
 * otherwise, and has no text to go back to (an upload's would name a file the message no longer sends). A file or a
 * command goes back to its text, so its suggestions open again to pick another.
 */
export const chipDeletion = (chip: ComposerChip): PromptEditor.ChipDeletion =>
	chip.kind === "file" || chip.kind === "command" ? "revert" : "select";

/**
 * `segments` as a prompt: adjacent texts joined, empty ones dropped, a chip whose id came before dropped. The prompt
 * editor's `normalize`, here because the node tests load this file and the editor's model is only reachable through
 * the web barrel, which pulls in CSS.
 */
export function normalized(segments: readonly Segment[]): ComposerPrompt {
	const result: Segment[] = [];
	const ids = new Set<string>();
	for (const segment of segments) {
		const last = result.at(-1);
		if (typeof segment !== "string") {
			if (!ids.has(segment.id)) result.push(segment);
			ids.add(segment.id);
		} else if (typeof last === "string") result[result.length - 1] = last + segment;
		else if (segment) result.push(segment);
	}
	return result;
}

// PORT: `keptPrompt` (a prompt as the device kept it) is not ported: it depended on `storedPrompt` from the old
// app's contract.ts, which belongs to the drafts/delivery data wiring left behind.
