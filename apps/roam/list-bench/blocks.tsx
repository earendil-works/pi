// `?answerRows=blocks`: an answer as one row per Markdown block, so the growing answer is no longer the one tall row at the
// chat's end. A block's key follows its answer's (`a:<time>#3`), the same while it is written and after. The room between two blocks is what
// Elanor's Prose leaves between them, whatever padding the list gives its rows (as long as it is the app's).

import { CopyButton, TextReveal } from "@earendil-works/elanor-react";
import { marked, type Token } from "marked";
import { memo, type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { AnswerMarkdown } from "../plugins/transcript/answer-markdown.tsx";
import { answerOf } from "../plugins/transcript/content.ts";
import { type AnyRow, scrollAnchor } from "../plugins/transcript/rows.ts";
import { AnswerFootImpl } from "../plugins/transcript/rows/answer-foot.tsx";
import styles from "../plugins/transcript/rows/rows.module.css";
import { useSliceSubscribe, useTranscript } from "../plugins/transcript/transcript-context.ts";
import { WrittenIn } from "../plugins/transcript/written-in.tsx";

/** One block of an answer. */
export type BlockRow = {
	readonly kind: "block";
	readonly key: string;
	/** The answer's entry number where it has one. */
	readonly entry: number | undefined;
	readonly n: number;
	readonly text: string;
	/** Still being written: nothing follows it yet. */
	readonly open: boolean;
	/** The answer is over and this is its last block: its foot is here. */
	readonly foot: string | undefined;
	/** The room above it, as a token's name; none above an answer's first. */
	readonly gap: Gap | undefined;
	/** Written while the page shows it, letter by letter. */
	readonly arrives: boolean;
	/** `answerRows=inside`: the answer's row it lies in, whose element holds all its blocks; its foot is a block of its own then. */
	readonly inside: AnswerBox | undefined;
};

/** An answer's row element, around its blocks. */
export type AnswerBox = { readonly key: string; readonly anchor: string; readonly final: boolean };

type Gap = "x-small" | "small" | "medium" | "large" | "x-large";
/** A block, or several in one part: `type` is the first one's, `end` the last one's. */
type Piece = { readonly text: string; readonly type: string; readonly end?: string };

/** How answers are cut (`PARAMS.answerRows`). */
type Cut = "blocks" | "inside" | "parts";

/** From this many lines of a phone's width on a part is full, and an answer long (light-rows' `answer-parts.ts`, a89205f790). */
const FULL = 30;
const LINE = 45;

function linesOf(text: string): number {
	let lines = 0;
	for (const line of text.split("\n")) lines += Math.ceil(line.length / LINE);
	return lines;
}

/** `pieces` put together until each part is full: by what stands in it, never by what comes, so text to come moves no block. */
function inParts(pieces: readonly Piece[]): readonly Piece[] {
	const parts: Piece[] = [];
	let lines = FULL;
	for (const piece of pieces) {
		const last = parts.at(-1);
		if (last === undefined || lines >= FULL) {
			parts.push(piece);
			lines = 0;
		} else parts[parts.length - 1] = { text: last.text + piece.text, type: last.type, end: piece.type };
		lines += linesOf(piece.text);
	}
	return parts;
}

/** `rows` with each answer's row exchanged for its blocks', a block that didn't change the same object as before. */
export function useBlockRows(rows: readonly AnyRow[], cut: Cut): readonly (AnyRow | BlockRow)[] {
	const { live } = useTranscript().model;
	const writing = useSyncExternalStore(useSliceSubscribe(live, "answer"), () => live.get("answer"));
	const [blocks] = useState(() => new Blocks(cut));
	return useMemo(() => {
		const text = writing === undefined ? "" : answerOf(writing as Parameters<typeof answerOf>[0]).text;
		const all = rows.flatMap((row): readonly (AnyRow | BlockRow)[] => {
			if (row.kind === "answer" && blocks.cuts(answerOf(row.entry.model![0] as Parameters<typeof answerOf>[0]).text)) return blocks.of(row.key, answerOf(row.entry.model![0] as Parameters<typeof answerOf>[0]).text, row.entry.id / 3, false, row.final, scrollAnchor(row));
			if (row.kind === "streaming" && blocks.cuts(text)) return blocks.of(row.key, text, undefined, true, false, scrollAnchor(row));
			return [row];
		});
		blocks.opened = true;
		return all;
	}, [rows, writing, blocks]);
}

/** The answers' blocks as last cut, by answer. */
class Blocks {
	/** The first rows are there: what comes now is written while the reader watches. */
	opened = false;
	readonly #cut: Cut;
	readonly #boxes = new Map<string, AnswerBox>();
	readonly #held = new Map<string, { readonly text: string; readonly pieces: readonly Piece[]; readonly rows: readonly BlockRow[] }>();

	constructor(cut: Cut) {
		this.#cut = cut;
	}

	/** Whether an answer of `text` is cut at all. */
	cuts(text: string): boolean {
		return this.#cut !== "parts" || linesOf(text) >= FULL;
	}

	of(key: string, text: string, entry: number | undefined, open: boolean, final: boolean, anchor: string): readonly BlockRow[] {
		const box = this.#cut === "blocks" ? undefined : this.#box(key, anchor, final);
		const held = this.#held.get(key);
		const pieces = held?.text === text ? held.pieces : cut(text, held);
		const drawn = this.#cut === "parts" ? inParts(pieces) : pieces;
		const rows = drawn.map((piece, n): BlockRow => {
			const last = n === drawn.length - 1;
			const before = held?.rows[n];
			const row: BlockRow = {
				kind: "block",
				key: `${key}#${n}`,
				entry,
				n,
				text: piece.text,
				open: open && last,
				foot: final && last && box === undefined ? text : undefined,
				gap: n === 0 ? undefined : gapBetween(drawn[n - 1]!.end ?? drawn[n - 1]!.type, piece.type),
				arrives: before?.arrives ?? (this.opened && open),
				inside: box,
			};
			return before !== undefined && same(before, row) ? before : row;
		});
		this.#held.set(key, { text, pieces, rows });
		if (box === undefined || !final) return rows;
		const last = rows.at(-1);
		const foot: BlockRow = { kind: "block", key: `${key}#foot`, entry, n: rows.length, text: "", open: false, foot: text, gap: undefined, arrives: last?.arrives ?? false, inside: box };
		const before = this.#feet.get(key);
		if (before === undefined || !same(before, foot)) this.#feet.set(key, foot);
		return [...rows, this.#feet.get(key)!];
	}

	readonly #feet = new Map<string, BlockRow>();

	/** An answer's box, the same object while nothing of it changes. */
	#box(key: string, anchor: string, final: boolean): AnswerBox {
		const before = this.#boxes.get(key);
		if (before?.anchor === anchor && before.final === final) return before;
		const box = { key, anchor, final };
		this.#boxes.set(key, box);
		return box;
	}
}

function same(a: BlockRow, b: BlockRow): boolean {
	return a.text === b.text && a.open === b.open && a.foot === b.foot && a.gap === b.gap && a.entry === b.entry && a.inside === b.inside;
}

/** `text`'s blocks; all but the last two of an earlier cut of its start stand, whatever is written after them. */
function cut(text: string, held: { readonly text: string; readonly pieces: readonly Piece[] } | undefined): readonly Piece[] {
	const kept = held !== undefined && text.startsWith(held.text) ? held.pieces.slice(0, -2) : [];
	const from = kept.reduce((length, piece) => length + piece.text.length, 0);
	const pieces: Piece[] = [...kept];
	for (const token of marked.lexer(text.slice(from)) as Token[]) {
		const last = pieces.at(-1);
		// Blank lines stay with the block before them, so the pieces put together are the text.
		if ((token.type === "space" || token.type === "def") && last !== undefined) pieces[pieces.length - 1] = { ...last, text: last.text + token.raw };
		else pieces.push({ text: token.raw, type: token.type === "heading" ? `h${Math.min(6, token.depth + 1)}` : token.type });
	}
	return pieces;
}

/** The room Elanor's Prose leaves between a block of type `before` and one of `type` (its rules in their order: the last one that fits). */
function gapBetween(before: string, type: string): Gap {
	if (before === "h2") return "medium";
	if (before === "h3") return "small";
	if (/^h[456]$/.test(before)) return "x-small";
	if (type === "h2") return "x-large";
	if (type === "h3") return "large";
	if (/^h[456]$/.test(type)) return "medium";
	if (before === "hr" || type === "hr") return "x-large";
	if (before === "blockquote" || type === "blockquote") return "large";
	if (before === "code" || type === "code") return "medium";
	return "small";
}

/** A block's row: the app's Markdown of it, its foot below the last. */
export const Block = memo(function Block({ row }: { readonly row: BlockRow }): ReactNode {
	const { reveals } = useTranscript();
	const [reveal] = useState(() => (row.arrives ? reveals.of(row.key) : undefined));
	const revealing = TextReveal.useRevealing(reveal?.handle ?? reveals.whole);
	const markdown = <AnswerMarkdown text={row.text} writing={row.open} />;
	if (row.inside !== undefined)
		return (
			<div className="bench-block" data-gap={row.foot === undefined ? row.gap : "none"} ref={withinAnswer}>
				{row.foot !== undefined ? (
					<Foot arrived={reveal !== undefined} id={row.key} text={row.foot} />
				) : reveal === undefined ? (
					markdown
				) : (
					<WrittenIn complete={!row.open} id={row.key} reveal={reveal}>
						{markdown}
					</WrittenIn>
				)}
			</div>
		);
	return (
		<article className={`${styles.answer} bench-block`} data-gap={row.gap}>
			{reveal === undefined ? (
				markdown
			) : (
				<WrittenIn complete={!row.open} id={row.key} reveal={reveal}>
					{markdown}
				</WrittenIn>
			)}
			{row.foot === undefined || revealing ? null : (
				<Foot arrived={reveal !== undefined} id={row.key} text={row.foot} />
			)}
		</article>
	);
});

function Foot({ id, text, arrived }: { readonly id: string; readonly text: string; readonly arrived: boolean }) {
	return (
		<AnswerFootImpl
			answer={{ key: id, markdown: text }}
			arrived={arrived}
			BuiltIn={AnswerFootImpl}
			copy={<CopyButton aria-label="Copy" copiedLabel="Copied" value={text} />}
			quote={null}
			quoteButton={null}
			time={null}
			timeNode={null}
		/>
	);
}

/** The answer's Markdown element is the one around all its blocks (`AnswerElement`): a block's own gives up the name. */
function withinAnswer(element: HTMLElement | null): void {
	element?.querySelector("[data-transcript-markdown]")?.removeAttribute("data-transcript-markdown");
}

/** An answer's one row element, as the app has it and plugins know it, around what the list makes of its blocks (`body`) and its foot. */
export function AnswerElement(props: { readonly box: AnswerBox; readonly body: ReactNode; readonly foot: ReactNode }) {
	const { box } = props;
	return (
		<div data-blocks="" data-row-key={box.key} data-scroll-anchor={box.anchor}>
			<article className={styles.answer} data-transcript-answer={box.final ? "final" : "note"}>
				<div data-transcript-markdown="">{props.body}</div>
				{props.foot}
			</article>
		</div>
	);
}
