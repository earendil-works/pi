// Code drawn colored where it shows (target §18): `CodeText` draws code in its language, `CodeLines` draws lines with
// colors a caller gathers (a diff's two sides) and tells which lines are on screen. Lines go in blocks of
// `BLOCK_LINES`, inline spans in the caller's `<pre>` or `<code>` (which gives the font), so the text reads, selects
// and copies as it is; an `IntersectionObserver` tells which blocks show (the first until it does), and only their lines
// take the colors' spans (`code-colors.ts` says why). A block gets only its own lines' colors (none: one empty value),
// so a block scrolled away keeps no colors of a window shown before, and draws again only once they change; a block
// holding an end of the page's selection stays as it is until the selection moves, so scrolling never drops a
// selection. Written with `createElement`: `/v1/web` loads as plain modules (Node strips types but runs no JSX).

import { HighlightedCode, type HighlightedLines } from "@earendil-works/elanor-react";
import {
	createElement,
	Fragment,
	memo,
	type ReactNode,
	useEffect,
	useEffectEvent,
	useMemo,
	useRef,
	useState,
} from "react";
import { BLOCK_LINES, type CodeColors, type ShownLines, useLineColors } from "./code-colors.ts";

/**
 * What `CodeLines` draws: `lines` with `colors`, `onShown` told the lines on screen as they change (the latest one
 * given, so an inline callback is fine).
 */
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
	const lines = useMemo(() => code.split("\n"), [code]);
	const colors = useLineColors(code, lines, language, shown);
	return createElement(CodeLines, { lines, colors, onShown: setShown });
}

/** `lines` in blocks, each with the colors `colors` has of its lines, the blocks on screen told to `onShown`. */
export const CodeLines = memo(function CodeLines({ lines, colors, onShown, line }: CodeLinesProps) {
	const root = useRef<HTMLSpanElement>(null);
	const blocks = Math.ceil(lines.length / BLOCK_LINES);
	const held = useSelectedBlocks(root);
	// The latest `onShown` at each report: a caller's inline callback, new at every render, keeps the observer (and the
	// lines it told last), so telling it renders nothing that tells it again.
	const tell = useEffectEvent((shown: ShownLines) => onShown(shown));
	// biome-ignore lint/correctness/useExhaustiveDependencies: another count of blocks is other blocks to watch.
	useEffect(() => {
		const element = root.current;
		if (element === null) return;
		const showing = new Set<number>();
		let told: ShownLines | undefined;
		let watching = true;
		const observer = new IntersectionObserver((entries) => {
			// A report a disconnected observer had queued is of blocks no longer watched this way.
			if (!watching) return;
			for (const entry of entries) {
				const block = Number(entry.target.getAttribute("data-code-block"));
				if (entry.isIntersecting) showing.add(block);
				else showing.delete(block);
			}
			// Nothing on screen: the lines shown last keep their colors.
			if (showing.size === 0) return;
			const from = Math.min(...showing) * BLOCK_LINES;
			const to = (Math.max(...showing) + 1) * BLOCK_LINES;
			if (told?.from === from && told.to === to) return;
			told = { from, to };
			tell(told);
		});
		for (const block of element.children) observer.observe(block);
		return () => {
			watching = false;
			observer.disconnect();
		};
	}, [blocks]);
	const parts: ReactNode[] = [];
	for (let block = 0; block < blocks; block++) {
		const from = block * BLOCK_LINES;
		const own = colorsOf(colors, from, Math.min(from + BLOCK_LINES, lines.length));
		// Keyed by whether it is colored: a block turning plain drops its colored part whole, React's copy of its last
		// props too (one kept for a later render would keep that window's tokens while the block stays plain).
		const look = held.get(block) ?? (own === NO_COLORS ? "plain" : "colored");
		parts.push(
			createElement(
				"span",
				{ key: block, "data-code-block": block, "data-code-look": look },
				createElement(Block, { key: look, lines, colors: own, block, line, held: held.has(block) }),
			),
		);
	}
	return createElement("span", { ref: root }, parts);
});

/** No colors: what a block without any of its lines colored gets, one value for all. */
const NO_COLORS: CodeColors = { from: 0, lines: [] };

/** The colors `colors` has of lines `from` to `to`: the same empty value when none. */
function colorsOf(colors: CodeColors, from: number, to: number): CodeColors {
	const first = Math.max(from, colors.from);
	const end = Math.min(to, colors.from + colors.lines.length);
	if (first >= end) return NO_COLORS;
	return { from: first, lines: colors.lines.slice(first - colors.from, end - colors.from) };
}

/** Block `block` of `lines`: runs of plain lines as one text each, colored lines as their spans. */
const Block = memo(
	function Block(props: {
		readonly lines: readonly string[];
		readonly colors: CodeColors;
		readonly block: number;
		readonly line: CodeLinesProps["line"];
		readonly held: boolean;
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
		return createElement(Fragment, null, ...parts, to < lines.length && line === undefined ? "\n" : null);
	},
	// Held by the selection: as it is. Else its own lines' colors, by identity: a task's colors are new arrays, its
	// lines' tokens stay the same.
	(before, after) => {
		if (before.lines !== after.lines || before.block !== after.block || before.line !== after.line) return false;
		// Its props before are those it drew last (a bail-out keeps them), so held, it stays as it was drawn.
		if (after.held) return true;
		if (before.colors === after.colors) return true;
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

/** How a block looks: its lines plain, or some colored. */
type Look = "plain" | "colored";

/**
 * The blocks under `root` holding an end of the page's selection (its anchor, its focus), with how each looked as the
 * selection came, following it: drawn again, such a block would replace the text the selection ends in, and the
 * browser would drop the selection.
 */
function useSelectedBlocks(root: { readonly current: HTMLSpanElement | null }): ReadonlyMap<number, Look> {
	const [held, setHeld] = useState<ReadonlyMap<number, Look>>(NONE);
	useEffect(() => {
		const update = () => {
			const element = root.current;
			const selection = document.getSelection();
			if (element === null || selection === null) return;
			const ends = new Map<number, Look>();
			for (const node of [selection.anchorNode, selection.focusNode]) {
				const block = blockOf(element, node);
				if (block !== undefined) ends.set(block.index, block.look);
			}
			setHeld((before) =>
				before.size === ends.size && [...ends].every(([block, look]) => before.get(block) === look) ? before : ends,
			);
		};
		document.addEventListener("selectionchange", update);
		return () => document.removeEventListener("selectionchange", update);
	}, [root]);
	return held;
}

const NONE: ReadonlyMap<number, Look> = new Map();

/** The block under `root` that `node` is in, and how it looks as drawn; `undefined` for a node outside them. */
function blockOf(root: HTMLElement, node: Node | null): { readonly index: number; readonly look: Look } | undefined {
	if (node === null || !root.contains(node)) return undefined;
	const element = node instanceof Element ? node : node.parentElement;
	const block = element?.closest("[data-code-block]");
	if (block === null || block === undefined) return undefined;
	// As drawn, never read from its spans: a line past Shiki's length limit is colored as one token without a color.
	const look = block.getAttribute("data-code-look") === "colored" ? "colored" : "plain";
	return { index: Number(block.getAttribute("data-code-block")), look };
}
