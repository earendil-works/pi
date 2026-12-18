// A file's diff drawn (`DiffLines`): its rows unified (one column, old and new numbers in the gutter) or split (the old
// side left, the new side right, removed and added lines paired), each side colored as one text with the page's Shiki
// where it shows (`useCodeColors`, the same colors as the File pane's text) and the words a changed line changed marked
// (`word-diff.ts`). The rows go through `CodeLines`, so only the blocks on screen take colors. A line number is a
// button: it selects that line of its side for a comment, Shift extends the selection. The review's threads and the
// comment being written show under the row they belong to.

import type { CodeToken } from "@earendil-works/elanor-react";
import { CodeLines, type ShownLines, useCodeColors, useMessages } from "@earendil-works/p4/v1/web";
import { memo, type ReactNode, useCallback, useMemo, useState } from "react";
import type { Side } from "./contract.ts";
import { messages } from "./messages.ts";
import type { DiffRow, ParsedPatch } from "./patch.ts";
import styles from "./vcs.module.css";
import { type Marks, wordChanges } from "./word-diff.ts";

/** How a diff is laid out. */
export type Layout = "unified" | "split";

/** Lines of one side selected for a comment: `from` to `to` (1-based, both included). */
export type Selection = { readonly side: Side; readonly from: number; readonly to: number };

/** What `DiffLines` draws (see the file's head). */
export type DiffLinesProps = {
	readonly parsed: ParsedPatch;
	readonly language: string | undefined;
	readonly layout: Layout;
	readonly selection: Selection | undefined;
	readonly onSelect: (selection: Selection, extend: boolean) => void;
	/** What shows under patch row `row` (its threads, the comment being written): `null` for nothing. */
	readonly under: (row: number) => ReactNode;
	/** The rows something shows under: a row's look changes when this changes. */
	readonly underRows: ReadonlySet<number>;
};

/** A row as the split layout draws it: a hunk's head, or a pair of lines (either side may be empty). */
type SplitRow =
	| { readonly kind: "hunk"; readonly row: number }
	| { readonly kind: "pair"; readonly left: number | undefined; readonly right: number | undefined };

/** A file's diff (see the file's head). */
export const DiffLines = memo(function DiffLines(props: DiffLinesProps) {
	const { parsed, language, layout } = props;
	const { rows } = parsed;
	const marks = useMemo(() => wordChanges(rows), [rows]);
	const display = useMemo(() => (layout === "split" ? splitRows(rows) : undefined), [rows, layout]);
	const count = display?.length ?? rows.length;
	// `CodeLines` draws by index: one entry per row it draws (their text is ours to draw).
	const lines = useMemo(() => new Array<string>(count).fill(""), [count]);
	const [shown, setShown] = useState<ShownLines>();
	const oldCode = useMemo(() => parsed.old.join("\n"), [parsed]);
	const newCode = useMemo(() => parsed.new.join("\n"), [parsed]);
	const oldColors = useCodeColors(oldCode, language, sideShown(rows, display, "oldIndex", shown));
	const newColors = useCodeColors(newCode, language, sideShown(rows, display, "newIndex", shown));
	const tokensOf = useCallback(
		(row: DiffRow, side: Side): readonly CodeToken[] | undefined => {
			if (row.kind !== "line") return undefined;
			const colors = side === "old" ? oldColors : newColors;
			const index = side === "old" ? row.oldIndex : row.newIndex;
			return index === undefined ? undefined : colors.lines[index - colors.from];
		},
		[oldColors, newColors],
	);
	const line = useCallback(
		(index: number) =>
			display === undefined ? (
				<UnifiedRow index={index} marks={marks} props={props} tokensOf={tokensOf} />
			) : (
				<SplitLine marks={marks} props={props} split={display[index]!} tokensOf={tokensOf} />
			),
		[display, marks, props, tokensOf],
	);
	return (
		<div className={styles.diff} data-vcs-diff={layout} data-selectable="">
			<CodeLines colors={NO_COLORS} line={line} lines={lines} onShown={setShown} />
		</div>
	);
});

/** No colors for `CodeLines` itself: the rows draw their own from each side's. */
const NO_COLORS = { from: 0, lines: [] };

/** A row's tokens on a side, once colored. */
type TokensOf = (row: DiffRow, side: Side) => readonly CodeToken[] | undefined;

/** Patch row `index` in the unified layout, and what shows under it. */
function UnifiedRow({
	index,
	props,
	marks,
	tokensOf,
}: {
	readonly index: number;
	readonly props: DiffLinesProps;
	readonly marks: ReadonlyMap<number, Marks>;
	readonly tokensOf: TokensOf;
}) {
	const row = props.parsed.rows[index]!;
	if (row.kind === "hunk") return <HunkRow row={row} />;
	const side: Side = row.change === "remove" ? "old" : "new";
	return (
		<>
			<div
				className={styles.row}
				data-change={row.change}
				data-selected={selected(props.selection, row) || undefined}
			>
				<LineNumber number={row.old} onSelect={props.onSelect} side="old" />
				<LineNumber number={row.new} onSelect={props.onSelect} side="new" />
				<span aria-hidden="true" className={styles.sign}>
					{SIGNS[row.change]}
				</span>
				<Code marks={marks.get(index)} row={row} tokens={tokensOf(row, side)} />
			</div>
			{props.underRows.has(index) ? <div className={styles.under}>{props.under(index)}</div> : null}
		</>
	);
}

/** A pair of rows in the split layout, and what shows under either. */
function SplitLine({
	split,
	props,
	marks,
	tokensOf,
}: {
	readonly split: SplitRow;
	readonly props: DiffLinesProps;
	readonly marks: ReadonlyMap<number, Marks>;
	readonly tokensOf: TokensOf;
}) {
	const { rows } = props.parsed;
	if (split.kind === "hunk") {
		const row = rows[split.row]!;
		return row.kind === "hunk" ? <HunkRow row={row} /> : null;
	}
	const half = (index: number | undefined, side: Side) => {
		const row = index === undefined ? undefined : rows[index];
		if (row === undefined || row.kind !== "line") return <div className={styles.half} data-change="empty" />;
		return (
			<div
				className={styles.half}
				data-change={row.change}
				data-selected={(selected(props.selection, row) && props.selection?.side === side) || undefined}
			>
				<LineNumber number={row[side]} onSelect={props.onSelect} side={side} />
				<span aria-hidden="true" className={styles.sign}>
					{SIGNS[row.change]}
				</span>
				<Code marks={index === undefined ? undefined : marks.get(index)} row={row} tokens={tokensOf(row, side)} />
			</div>
		);
	};
	const under = [split.left, split.right].filter(
		(index, at, all): index is number =>
			index !== undefined && props.underRows.has(index) && all.indexOf(index) === at,
	);
	return (
		<>
			<div className={styles.pair}>
				{half(split.left, "old")}
				{half(split.right, "new")}
			</div>
			{under.map((index) => (
				<div className={styles.under} key={index}>
					{props.under(index)}
				</div>
			))}
		</>
	);
}

/** The signs of the changes, as a diff writes them. */
const SIGNS = { same: " ", add: "+", remove: "-" } as const;

/** A hunk's head: where it starts on each side, and its section (a function's name, as the diff found it). */
function HunkRow({ row }: { readonly row: Extract<DiffRow, { kind: "hunk" }> }) {
	return (
		<div className={styles.hunk} data-vcs-hunk="">
			<span className={styles.hunkHead}>{`@@ -${row.oldStart} +${row.newStart} @@`}</span>
			{row.section === "" ? null : <span className={styles.hunkSection}>{row.section}</span>}
		</div>
	);
}

/** A line's number on `side`, a button that selects it for a comment (Shift: extends the selection). */
function LineNumber({
	number,
	side,
	onSelect,
}: {
	readonly number: number | undefined;
	readonly side: Side;
	readonly onSelect: DiffLinesProps["onSelect"];
}) {
	const { t } = useMessages(messages);
	if (number === undefined) return <span aria-hidden="true" className={styles.number} />;
	return (
		<button
			aria-label={t("commentOn", t("lineOne", number))}
			className={styles.number}
			data-vcs-line={`${side}:${number}`}
			onClick={(event) => onSelect({ side, from: number, to: number }, event.shiftKey)}
			type="button"
		>
			{number}
		</button>
	);
}

/** A line's code: its tokens' colors once they came (plain before), the changed words marked. */
function Code({
	row,
	tokens,
	marks,
}: {
	readonly row: Extract<DiffRow, { kind: "line" }>;
	readonly tokens: readonly CodeToken[] | undefined;
	readonly marks: Marks | undefined;
}) {
	const parts = useMemo(() => pieces(row.text, tokens, marks), [row.text, tokens, marks]);
	return (
		<span className={styles.code}>
			{parts.map((part) => {
				const Tag = part.marked ? "mark" : "span";
				const style = part.color === undefined ? undefined : { color: part.color };
				return (
					<Tag className={part.marked ? styles.word : undefined} key={part.at} style={style}>
						{part.text}
					</Tag>
				);
			})}
			{row.noNewline ? <span className={styles.noNewline} title="No newline at end of file" /> : null}
		</span>
	);
}

/** A run of a line's text in one color, marked or not, starting at character `at` of the line (its key). */
type Piece = {
	readonly at: number;
	readonly text: string;
	readonly color: string | undefined;
	readonly marked: boolean;
};

/** `text` cut at its tokens' and its marks' bounds (one plain piece without tokens and marks). */
function pieces(text: string, tokens: readonly CodeToken[] | undefined, marks: Marks | undefined): Piece[] {
	const colored = tokens ?? [{ content: text }];
	const cuts = marks ?? [];
	const found: Piece[] = [];
	let offset = 0;
	let mark = 0;
	for (const token of colored) {
		let start = 0;
		while (start < token.content.length) {
			const at = offset + start;
			while (mark < cuts.length && cuts[mark]![1] <= at) mark++;
			const range = cuts[mark];
			const inside = range !== undefined && range[0] <= at;
			const until = inside ? range[1] : range === undefined ? Number.POSITIVE_INFINITY : range[0];
			const end = Math.min(token.content.length, until - offset);
			found.push({ at, text: token.content.slice(start, end), color: token.color, marked: inside });
			start = end;
		}
		offset += token.content.length;
	}
	return found;
}

/** Whether `row` is among the selected lines. */
function selected(selection: Selection | undefined, row: Extract<DiffRow, { kind: "line" }>): boolean {
	if (selection === undefined) return false;
	const number = row[selection.side];
	return number !== undefined && number >= selection.from && number <= selection.to;
}

/** `rows` paired for the split layout: kept lines on both sides, a run of removed lines beside the added ones after it. */
function splitRows(rows: readonly DiffRow[]): SplitRow[] {
	const found: SplitRow[] = [];
	for (let at = 0; at < rows.length; ) {
		const row = rows[at]!;
		if (row.kind === "hunk") {
			found.push({ kind: "hunk", row: at++ });
			continue;
		}
		if (row.change === "same") {
			found.push({ kind: "pair", left: at, right: at });
			at++;
			continue;
		}
		const removed: number[] = [];
		const added: number[] = [];
		while (at < rows.length) {
			const next = rows[at]!;
			if (next.kind !== "line" || next.change === "same") break;
			// A removal after additions starts a new run.
			if (next.change === "remove" && added.length > 0) break;
			(next.change === "remove" ? removed : added).push(at++);
		}
		for (let pair = 0; pair < Math.max(removed.length, added.length); pair++)
			found.push({ kind: "pair", left: removed[pair], right: added[pair] });
	}
	return found;
}

/** The lines of a side's code that the drawn rows `shown` hold (the first block's while `undefined`). */
function sideShown(
	rows: readonly DiffRow[],
	display: readonly SplitRow[] | undefined,
	index: "oldIndex" | "newIndex",
	shown: ShownLines | undefined,
): ShownLines | undefined {
	if (shown === undefined) return undefined;
	let from: number | undefined;
	let to = 0;
	const take = (row: DiffRow | undefined) => {
		if (row?.kind !== "line") return;
		const at = row[index];
		if (at === undefined) return;
		from = from === undefined ? at : Math.min(from, at);
		to = Math.max(to, at + 1);
	};
	const end = Math.min(shown.to, display?.length ?? rows.length);
	for (let drawn = shown.from; drawn < end; drawn++) {
		if (display === undefined) take(rows[drawn]);
		else {
			const split = display[drawn]!;
			if (split.kind === "pair") {
				take(split.left === undefined ? undefined : rows[split.left]);
				take(split.right === undefined ? undefined : rows[split.right]);
			}
		}
	}
	return from === undefined ? { from: 0, to: 0 } : { from, to };
}
