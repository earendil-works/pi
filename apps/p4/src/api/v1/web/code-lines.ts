// Code drawn colored where it shows (target §18): `CodeText` draws code in its language, `CodeLines` draws lines with
// colors a caller gathers (a diff's two sides) and tells which lines are on screen. Lines go in blocks of
// `BLOCK_LINES`, inline spans in the caller's `<pre>` or `<code>` (which gives the font and the wrapping), so the text
// reads, selects and copies as it is; an `IntersectionObserver` tells which blocks show (the first until it does), and
// only their lines take the colors' spans (`code-colors.ts` says why). A block draws again only once its own lines'
// colors change. Written with `createElement`: `/v1/web` loads as plain modules (Node strips types but runs no JSX).

import { HighlightedCode, type HighlightedLines } from "@earendil-works/elanor-react";
import { createElement, Fragment, memo, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { BLOCK_LINES, type CodeColors, type ShownLines, useCodeColors } from "./code-colors.ts";

/** What `CodeLines` draws: `lines` with `colors`, `onShown` told the lines on screen as they change. */
export type CodeLinesProps = {
	readonly lines: readonly string[];
	readonly colors: CodeColors;
	readonly onShown: (shown: ShownLines) => void;
	/**
	 * Draws line `index` otherwise than as text among its block's (a diff's line with its sign and fill), `content` its
	 * text or its colored spans; the line's own element breaks it from the next.
	 */
	readonly line?: (index: number, content: ReactNode) => ReactNode;
};

/** `code`'s lines, colored in `language` where they show (`useCodeColors`). */
export function CodeText({ code, language }: { readonly code: string; readonly language: string | undefined }) {
	const [shown, setShown] = useState<ShownLines>();
	const colors = useCodeColors(code, language, shown);
	const lines = useMemo(() => code.split("\n"), [code]);
	return createElement(CodeLines, { lines, colors, onShown: setShown });
}

/** `lines` in blocks, each with the colors `colors` has of its lines, the blocks on screen told to `onShown`. */
export function CodeLines({ lines, colors, onShown, line }: CodeLinesProps) {
	const root = useRef<HTMLSpanElement>(null);
	const blocks = Math.ceil(lines.length / BLOCK_LINES);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another count of blocks is other blocks to watch.
	useEffect(() => {
		const element = root.current;
		if (element === null) return;
		const showing = new Set<number>();
		let told: ShownLines | undefined;
		const observer = new IntersectionObserver((entries) => {
			for (const entry of entries) {
				const block = Number((entry.target as HTMLElement).dataset.codeBlock);
				if (entry.isIntersecting) showing.add(block);
				else showing.delete(block);
			}
			// Nothing on screen: the lines shown last keep their colors.
			if (showing.size === 0) return;
			const from = Math.min(...showing) * BLOCK_LINES;
			const to = (Math.max(...showing) + 1) * BLOCK_LINES;
			if (told?.from === from && told.to === to) return;
			told = { from, to };
			onShown(told);
		});
		for (const block of element.children) observer.observe(block);
		return () => observer.disconnect();
	}, [blocks, onShown]);
	return createElement(
		"span",
		{ ref: root, "data-code-lines": "" },
		Array.from({ length: blocks }, (_, block) => createElement(Block, { key: block, lines, colors, block, line })),
	);
}

/** Block `block` of `lines`: runs of plain lines as one text each, colored lines as their spans. */
const Block = memo(
	function Block(props: {
		readonly lines: readonly string[];
		readonly colors: CodeColors;
		readonly block: number;
		readonly line: CodeLinesProps["line"];
	}) {
		const { lines, colors, block, line } = props;
		const from = block * BLOCK_LINES;
		const to = Math.min(from + BLOCK_LINES, lines.length);
		const parts: ReactNode[] = [];
		if (line !== undefined)
			for (let index = from; index < to; index++) {
				const tokens = colorOf(colors, index);
				const content = tokens === undefined ? lines[index] : createElement(HighlightedCode, { lines: [tokens] });
				parts.push(createElement(Fragment, { key: index }, line(index, content)));
			}
		else
			for (let index = from; index < to; ) {
				const colored = colorOf(colors, index) !== undefined;
				let end = index + 1;
				while (end < to && (colorOf(colors, end) !== undefined) === colored) end++;
				if (index > from) parts.push("\n");
				parts.push(
					colored
						? createElement(HighlightedCode, {
								key: index,
								lines: colors.lines.slice(index - colors.from, end - colors.from),
							})
						: lines.slice(index, end).join("\n"),
				);
				index = end;
			}
		// The line break before the next block, inside this one: the text reads as it is.
		return createElement(
			"span",
			{ "data-code-block": block },
			...parts,
			to < lines.length && line === undefined ? "\n" : null,
		);
	},
	// Its own lines' colors, by identity: a task's colors are a new array, its lines' tokens stay the same.
	(before, after) => {
		if (before.lines !== after.lines || before.block !== after.block || before.line !== after.line) return false;
		const from = after.block * BLOCK_LINES;
		const to = Math.min(from + BLOCK_LINES, after.lines.length);
		for (let index = from; index < to; index++)
			if (colorOf(before.colors, index) !== colorOf(after.colors, index)) return false;
		return true;
	},
);

/** Line `index`'s colors in `colors`, `undefined` where they have none. */
function colorOf(colors: CodeColors, index: number): HighlightedLines[number] | undefined {
	return colors.lines[index - colors.from];
}
