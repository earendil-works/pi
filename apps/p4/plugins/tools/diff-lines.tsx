// A diff's lines in an edit's Changes (`code-block.tsx`): each marked as added, removed, a hunk's head or context by its
// sign, on the positive and negative fills; the code after the sign (and Durable's line number) colored in the edited
// file's language where it shows. The file's two sides tokenize apart, the old (context and removed lines) and the new
// (context and added), so a line opening a string or a comment on one side never colors the other's lines.

import type { HighlightedLines } from "@earendil-works/elanor-react";
import { CodeLines, type ShownLines, useCodeColors } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useMemo, useState } from "react";
import styles from "./code-block.module.css";

/**
 * How a diff writes its lines: `numbered`, Durable's display diff (`+12 text`, `-12 text`, ` 12 text`, a gap as
 * ` ...`); `signed`, the replacements an edit asked for (`@@`, then `-text` and `+text`).
 */
export type DiffForm = "numbered" | "signed";

/** `lines` of a diff in `form`, their code colored in `language`. */
export function DiffLines(props: {
	readonly lines: readonly string[];
	readonly form: DiffForm;
	readonly language: string | undefined;
}) {
	const { lines, form, language } = props;
	const diff = useMemo(() => diffOf(lines, form), [lines, form]);
	const [shown, setShown] = useState<ShownLines>();
	const old = useCodeColors(diff.old.code, language, sideShown(diff, "old", shown));
	const added = useCodeColors(diff.new.code, language, sideShown(diff, "new", shown));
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
					{each?.head}
					{content}
				</span>
			);
		},
		[diff],
	);
	return <CodeLines lines={diff.contents} colors={colors} onShown={setShown} line={line} />;
}

/** A diff's line: how it changed the file, its head (sign and number), and where its code is on each side. */
type DiffLine = {
	readonly kind: "add" | "remove" | "hunk" | "same";
	readonly head: string;
	/** Its line on the old side, the new side, or neither (a hunk's head, a gap): its code in `contents`. */
	readonly old?: number;
	readonly new?: number;
	/** A line on neither side: its one plain token, so its colors stay the same object. */
	readonly plain?: HighlightedLines[number];
};

/** A side of the file: its lines' code, joined. */
type Side = { readonly code: string };

/** A diff read: its lines, each line's code (what `CodeLines` draws after its head), and the two sides. */
type Diff = {
	readonly lines: readonly DiffLine[];
	readonly contents: readonly string[];
	readonly old: Side;
	readonly new: Side;
};

/** Durable's display diff's line: its sign, its number right-aligned, a space, the code. */
const NUMBERED = /^([+\- ])( *\d+ )(.*)$/s;

/** `lines` read as a diff in `form`. */
function diffOf(lines: readonly string[], form: DiffForm): Diff {
	const read: DiffLine[] = [];
	const contents: string[] = [];
	const old: string[] = [];
	const added: string[] = [];
	for (const text of lines) {
		const parts = form === "numbered" ? NUMBERED.exec(text) : SIGNED.exec(text);
		const sign = parts?.[1];
		const code = parts?.[3] ?? text;
		const head = parts === null ? "" : `${parts[1]}${parts[2]}`;
		contents.push(code);
		if (sign === "-") read.push({ kind: "remove", head, old: old.push(code) - 1 });
		else if (sign === "+") read.push({ kind: "add", head, new: added.push(code) - 1 });
		else if (sign === " ") read.push({ kind: "same", head, old: old.push(code) - 1, new: added.push(code) - 1 });
		else read.push({ kind: text.startsWith("@@") ? "hunk" : "same", head, plain: [{ content: code }] });
	}
	return { lines: read, contents, old: { code: old.join("\n") }, new: { code: added.join("\n") } };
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
	old: { readonly from: number; readonly lines: HighlightedLines },
	added: { readonly from: number; readonly lines: HighlightedLines },
): HighlightedLines[number] | undefined {
	if (line === undefined) return undefined;
	if (line.plain !== undefined) return line.plain;
	if (line.new !== undefined) return added.lines[line.new - added.from];
	return line.old === undefined ? undefined : old.lines[line.old - old.from];
}
