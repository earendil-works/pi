// A diff's lines in an edit's Changes, marked by their sign and colored in the edited file's language.
// The two sides tokenize apart, the old (context and removed lines) and the new (context and added), so a line opening
// a string or a comment on one side never colors the other's lines. A numbered diff's line numbers link to the file's
// lines as it is now (`FileLinks`, asked of the machine when pressed): Durable numbers context and removed lines
// on the old side, so each is moved by the lines added and removed before it (a removed line to where it was).

import type { HighlightedLines } from "@earendil-works/elanor-react";
import {
	type CodeColors,
	CodeLines,
	type ShownLines,
	useCodeColors,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useFileLink } from "@earendil-works/pi-roam/v1/web/files";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import styles from "./code-block.module.css";
import { messages } from "./messages.ts";

/**
 * How a diff writes its lines: `numbered`, Durable's display diff (`+12 text`, `-12 text`, ` 12 text`, a gap as
 * ` ...`); `signed`, the replacements an edit asked for (`@@`, then `-text` and `+text`).
 */
export type DiffForm = "numbered" | "signed";

/** `lines` of a diff in `form`, their code colored in `language`; `file`: the file it changed (its numbers link). */
export function DiffLines(props: {
	readonly lines: readonly string[];
	readonly form: DiffForm;
	readonly language: string | undefined;
	readonly file?: string | undefined;
}) {
	const { lines, form, language, file } = props;
	const diff = useMemo(() => diffOf(lines, form), [lines, form]);
	const [shown, setShown] = useState<ShownLines>();
	const old = useCodeColors(diff.old, language, sideShown(diff, "old", shown));
	const added = useCodeColors(diff.new, language, sideShown(diff, "new", shown));
	const colors = useMemo(() => {
		const from = shown?.from ?? 0;
		const merged: HighlightedLines[number][] = [];
		for (let index = from; index < diff.lines.length; index++) {
			const tokens = tokensOf(diff.lines[index], old, added);
			if (tokens === undefined) break;
			merged.push(tokens);
		}
		return { from, lines: merged };
	}, [diff, shown, old, added]);
	const line = useCallback(
		(index: number, content: ReactNode) => {
			const each = diff.lines[index];
			return (
				<span className={styles.diffLine} data-diff={each?.kind}>
					{file === undefined || each?.at === undefined ? (
						each?.head
					) : (
						<LinkedHead head={each.head} at={each.at} file={file} />
					)}
					{content}
				</span>
			);
		},
		[diff, file],
	);
	return <CodeLines lines={diff.contents} colors={colors} onShown={setShown} line={line} />;
}

/**
 * A numbered line's `head` with its number a link to line `at` of `file`, once the file links; its words as written
 * until then.
 */
function LinkedHead(props: { readonly head: string; readonly at: number; readonly file: string }) {
	const { head, at, file } = props;
	const { t } = useMessages(messages);
	const open = useFileLink(file);
	const parts = HEAD.exec(head);
	if (open === undefined || parts === null) return head;
	const [, before, number, after] = parts;
	return (
		<>
			{before}
			<button
				aria-label={t("openLine", at)}
				className={styles.lineLink}
				data-tools-line={at}
				onClick={(event) => open(at, event.currentTarget)}
				type="button"
			>
				{number}
			</button>
			{after}
		</>
	);
}

/** A numbered head: its sign and padding, its number, the space after it. */
const HEAD = /^([+\- ] *)(\d+)( )$/;

/** A diff's line: how it changed the file, its head (sign and number), and where its code is on each side. */
type DiffLine = {
	readonly kind: "add" | "remove" | "hunk" | "same";
	readonly head: string;
	/** A numbered line's place in the file as the diff left it (1-based); none for a gap, a hunk's head, a replacement. */
	readonly at?: number;
	/** Its line on the old side, the new side, or neither (a hunk's head, a gap): its code in `contents`. */
	readonly old?: number;
	readonly new?: number;
	/** A line on neither side: its one plain token, so its colors stay the same object. */
	readonly plain?: HighlightedLines[number];
};

/** A diff read: its lines, each line's code (what `CodeLines` draws after its head), and each side's code. */
type Diff = {
	readonly lines: readonly DiffLine[];
	readonly contents: readonly string[];
	readonly old: string;
	readonly new: string;
};

/** Durable's display diff's line: its sign, its number right-aligned, a space, the code. */
const NUMBERED = /^([+\- ])( *\d+ )(.*)$/s;

/** `lines` read as a diff in `form`. */
function diffOf(lines: readonly string[], form: DiffForm): Diff {
	const read: DiffLine[] = [];
	const contents: string[] = [];
	const old: string[] = [];
	const added: string[] = [];
	// Lines added less lines removed so far: an old line's number plus it is its place in the file now.
	let moved = 0;
	for (const text of lines) {
		const parts = form === "numbered" ? NUMBERED.exec(text) : SIGNED.exec(text);
		const sign = parts?.[1];
		const code = parts?.[3] ?? text;
		const head = parts === null ? "" : `${parts[1]}${parts[2]}`;
		const number = form === "numbered" && parts !== null ? Number(parts[2]) : undefined;
		contents.push(code);
		if (sign === "-") {
			read.push({
				kind: "remove",
				head,
				at: number === undefined ? undefined : number + moved,
				old: old.push(code) - 1,
			});
			moved--;
		} else if (sign === "+") {
			read.push({ kind: "add", head, at: number, new: added.push(code) - 1 });
			moved++;
		} else if (sign === " ")
			read.push({
				kind: "same",
				head,
				at: number === undefined ? undefined : number + moved,
				old: old.push(code) - 1,
				new: added.push(code) - 1,
			});
		else read.push({ kind: text.startsWith("@@") ? "hunk" : "same", head, plain: [{ content: code }] });
	}
	return { lines: read, contents, old: old.join("\n"), new: added.join("\n") };
}

/** A replacement's line: its sign and the code (nothing between them). */
const SIGNED = /^([+-])()(.*)$/s;

/** The lines of side `side` that the diff's lines `shown` hold (the first block's while `undefined`). */
function sideShown(diff: Diff, side: "old" | "new", shown: ShownLines | undefined): ShownLines | undefined {
	if (shown === undefined) return undefined;
	let from: number | undefined;
	let to = 0;
	for (let index = shown.from; index < Math.min(shown.to, diff.lines.length); index++) {
		const at = diff.lines[index]?.[side];
		if (at === undefined) continue;
		from ??= at;
		to = at + 1;
	}
	return from === undefined ? { from: 0, to: 0 } : { from, to };
}

/** A diff line's colors from its side's colors (the new side's for context), `undefined` while they haven't come. */
function tokensOf(
	line: DiffLine | undefined,
	old: CodeColors,
	added: CodeColors,
): HighlightedLines[number] | undefined {
	if (line === undefined) return undefined;
	if (line.plain !== undefined) return line.plain;
	if (line.new !== undefined) return added.lines[line.new - added.from];
	return line.old === undefined ? undefined : old.lines[line.old - old.from];
}
