// An answer's code block. Each colored word is an element, and an hour's answers hold tens of thousands of them:
// whatever makes the browser style the whole page anew (Safari does when memory runs short) then took over a second. So
// React draws the code plain, and `code-ahead.ts` colors what the reader can get to, before it shows. Colors change no
// size: nothing moves as they come and go.

import { type MarkdownCodeBlockProps, useMarkdownBlockOpen } from "@earendil-works/elanor-markdown/react";
import { CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { use, useLayoutEffect, useMemo, useRef } from "react";
import styles from "./answer-code.module.css";
import { CodeTokenizerContext, colorAhead, PIECE_LINES } from "./code-ahead.ts";

/**
 * Elanor's `CodeBlock`, colored ahead of the reader. One still being written stays plain: coloring whole lines of it
 * would repeat the work with each word.
 */
export function AnswerCodeBlock({ code, language }: MarkdownCodeBlockProps) {
	const growing = useMarkdownBlockOpen();
	const tokenizer = use(CodeTokenizerContext);
	const root = useRef<HTMLDivElement>(null);
	const pieces = useMemo(() => piecesOf(code), [code]);
	// A layout effect: a block that settles in view is colored in the frame that settles it.
	useLayoutEffect(
		() =>
			growing || language === null || tokenizer === undefined
				? undefined
				: colorAhead(root.current!, pieces, language.toLowerCase(), tokenizer),
		[growing, pieces, language, tokenizer],
	);
	return (
		<CodeSnippet
			actions={<CopyButton value={code} />}
			className={styles.block}
			data-reveal="with-next"
			fade
			ref={root}
		>
			{pieces.map((text, index) => (
				// Its text is React's, its colors aren't: React writes a changed text over whatever is in there.
				// biome-ignore lint/suspicious/noArrayIndexKey: lines never move.
				<span className={styles.piece} data-code-piece="" key={index}>
					{text}
				</span>
			))}
		</CodeSnippet>
	);
}

/** `code` in pieces of `PIECE_LINES` lines, each with the line break after it: together they read as the code. */
function piecesOf(code: string): string[] {
	const pieces: string[] = [];
	let from = 0;
	let lines = 0;
	for (let at = code.indexOf("\n"); at !== -1; at = code.indexOf("\n", at + 1)) {
		lines++;
		if (lines % PIECE_LINES !== 0) continue;
		pieces.push(code.slice(from, at + 1));
		from = at + 1;
	}
	pieces.push(code.slice(from));
	return pieces;
}
