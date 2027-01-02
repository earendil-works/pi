// `?answerRows=blocks`: an answer as one row per Markdown block, so the growing answer is no longer the one tall row at the
// chat's end. A block's key follows its answer's (`a:<time>#3`), the same while it is written and after. The room between two blocks is what
// Elanor's Prose leaves between them, whatever padding the list gives its rows (as long as it is the app's).

import { CopyButton, TextReveal } from "@earendil-works/elanor-react";
import { marked, type Token } from "marked";
import { memo, type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { AnswerMarkdown } from "../plugins/transcript/answer-markdown.tsx";
import { answerOf } from "../plugins/transcript/content.ts";
import type { AnyRow } from "../plugins/transcript/rows.ts";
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
};

type Gap = "x-small" | "small" | "medium" | "large" | "x-large";
type Piece = { readonly text: string; readonly type: string };

/** `rows` with each answer's row exchanged for its blocks', a block that didn't change the same object as before. */
export function useBlockRows(rows: readonly AnyRow[]): readonly (AnyRow | BlockRow)[] {
	const { live } = useTranscript().model;
	const writing = useSyncExternalStore(useSliceSubscribe(live, "answer"), () => live.get("answer"));
	const [blocks] = useState(() => new Blocks());
	return useMemo(() => {
		const text = writing === undefined ? "" : answerOf(writing as Parameters<typeof answerOf>[0]).text;
		const all = rows.flatMap((row): readonly (AnyRow | BlockRow)[] => {
			if (row.kind === "answer") return blocks.of(row.key, answerOf(row.entry.model![0] as Parameters<typeof answerOf>[0]).text, row.entry.id / 3, false, row.final);
			if (row.kind === "streaming") return blocks.of(row.key, text, undefined, true, false);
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
	readonly #held = new Map<string, { readonly text: string; readonly pieces: readonly Piece[]; readonly rows: readonly BlockRow[] }>();

	of(key: string, text: string, entry: number | undefined, open: boolean, final: boolean): readonly BlockRow[] {
		const held = this.#held.get(key);
		const pieces = held?.text === text ? held.pieces : cut(text, held);
		const rows = pieces.map((piece, n): BlockRow => {
			const last = n === pieces.length - 1;
			const before = held?.rows[n];
			const row: BlockRow = {
				kind: "block",
				key: `${key}#${n}`,
				entry,
				n,
				text: piece.text,
				open: open && last,
				foot: final && last ? text : undefined,
				gap: n === 0 ? undefined : gapBetween(pieces[n - 1]!.type, piece.type),
				arrives: before?.arrives ?? (this.opened && open),
			};
			return before !== undefined && same(before, row) ? before : row;
		});
		this.#held.set(key, { text, pieces, rows });
		return rows;
	}
}

function same(a: BlockRow, b: BlockRow): boolean {
	return a.text === b.text && a.open === b.open && a.foot === b.foot && a.gap === b.gap && a.entry === b.entry;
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
				<AnswerFootImpl
					answer={{ key: row.key, markdown: row.foot }}
					arrived={reveal !== undefined}
					BuiltIn={AnswerFootImpl}
					copy={<CopyButton aria-label="Copy" copiedLabel="Copied" value={row.foot} />}
					quote={null}
					quoteButton={null}
					time={null}
					timeNode={null}
				/>
			)}
		</article>
	);
});
