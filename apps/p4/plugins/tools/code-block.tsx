// A labelled block of code in a coding tool's step (a command's terminal, an edit's changes, a write's content, an
// error), with the steps view's look: its label with a copy button at the row's end, the code with its long lines
// wrapped (nothing scrolls sideways), a failure's error with an edge in the negative colour, a diff's added and removed
// lines on the positive and negative fills. Longer code is cut to its first lines (`keep: "start"`) or its last
// (`keep: "end"`, a command's output, its prompt line above them) until "Show all N lines" opens the rest in place: cut
// by lines and by the box's height alike (one long line wraps to many), and only the lines the closed box can show are
// drawn (a 50 KB line or a 2,000-line diff draws no more than fits). Copy copies the code as given.

import { Button, CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./code-block.module.css";
import { messages } from "./messages.ts";

/** What a block shows: its label and code, and how it is cut. */
export type CodeBlockProps = {
	readonly label: string;
	readonly code: string;
	/** `diff`: its lines marked by their first character. */
	readonly language?: string;
	/** A failure's error: marked in the negative colour. */
	readonly error?: boolean;
	/** Which end of the code a cut keeps. */
	readonly keep: "start" | "end";
	/** A command's prompt line, above the code and never cut (`$ npm test`). */
	readonly prompt?: string;
	/** What Copy copies, when not the code (a command and its output). */
	readonly copy?: string;
};

/** The lines a closed block shows at most: a command's last ten, else the first twelve (the CSS's heights agree). */
const SHOWN = { start: 12, end: 10 } as const;

/**
 * The characters a closed block draws at most: more than its lines fill at any pane's width (12 rows of about 200
 * columns of code), so a closed block of one huge line draws no more than it can show.
 */
const DRAWN = 4096;

/** `props`' block. */
export function CodeBlock(props: CodeBlockProps) {
	const { label, code, language, error, keep, prompt, copy } = props;
	const { t } = useMessages(messages);
	const lines = useMemo(() => linesOf(code), [code]);
	const [open, setOpen] = useState(false);
	const [tall, setTall] = useState(false);
	const box = useRef<HTMLSpanElement>(null);
	const inner = useRef<HTMLSpanElement>(null);
	const shown = SHOWN[keep];
	const drawn = useMemo(() => (open ? { lines, cut: false } : preview(lines, keep)), [open, lines, keep]);
	// Measured, not counted: a long line wraps to many. Watched while closed, as live output grows it and a narrower
	// pane wraps it to more rows.
	useLayoutEffect(() => {
		const outer = box.current;
		const content = inner.current;
		if (open || outer === null || content === null) return;
		const measure = () => setTall(content.offsetHeight > outer.clientHeight);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(content);
		observer.observe(outer);
		return () => observer.disconnect();
	}, [open]);
	const cut = !open && (tall || drawn.cut);
	return (
		<section
			className={styles.section}
			data-tools-code={keep}
			data-tools-code-error={error === true ? "" : undefined}
		>
			<span className={styles.head}>
				<span className={styles.label}>{label}</span>
				<CopyButton value={copy ?? code} aria-label={t("copy")} density="compact" />
			</span>
			<CodeSnippet className={styles.snippet} data-language={language}>
				{prompt === undefined ? null : (
					<span className={styles.prompt} data-tools-code-prompt="">
						<span className={styles.sign} aria-hidden="true">
							{"$ "}
						</span>
						{prompt}
					</span>
				)}
				<span
					ref={box}
					className={styles.box}
					data-keep={keep}
					data-tools-code-state={open ? "open" : cut ? "cut" : "whole"}
				>
					<span ref={inner} className={styles.lines} data-tools-code-lines="">
						{language === "diff" ? <DiffLines lines={drawn.lines} /> : drawn.lines.join("\n")}
					</span>
				</span>
			</CodeSnippet>
			{cut || open ? (
				<Button
					className={styles.toggle}
					hierarchy="tertiary"
					density="compact"
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					{open ? t(keep === "end" ? "showLastLines" : "showFirstLines", shown) : t("showAllLines", lines.length)}
				</Button>
			) : null}
		</section>
	);
}

/**
 * A text's lines: a final line break ends the last line and starts none, every other one is kept (empty lines, a
 * line's trailing spaces); no lines for no text.
 */
export function linesOf(text: string): readonly string[] {
	if (text === "") return [];
	return (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
}

/** The lines a closed block draws, from the end it keeps, at most `DRAWN` characters; `cut` when that left some out. */
function preview(lines: readonly string[], keep: "start" | "end"): { lines: readonly string[]; cut: boolean } {
	const taken = keep === "start" ? lines.slice(0, SHOWN.start) : lines.slice(-SHOWN.end);
	let left = DRAWN;
	const kept: string[] = [];
	let cut = taken.length < lines.length;
	const order = keep === "start" ? taken : [...taken].reverse();
	for (const line of order) {
		if (left <= 0) {
			cut = true;
			break;
		}
		const part = line.length <= left ? line : keep === "start" ? line.slice(0, left) : line.slice(-left);
		if (part.length < line.length) cut = true;
		kept.push(part);
		left -= part.length;
	}
	return { lines: keep === "start" ? kept : kept.reverse(), cut };
}

/** A diff's lines, each marked as added (`+`), removed (`-`), a hunk's head (`@@`) or context. */
function DiffLines({ lines }: { readonly lines: readonly string[] }) {
	return lines.map((line, index) => (
		// biome-ignore lint/suspicious/noArrayIndexKey: a diff's lines never move.
		<span key={index} className={styles.diffLine} data-diff={diffKind(line)}>
			{line}
		</span>
	));
}

/** How a diff's line changed the file, by its first character. */
function diffKind(line: string): "add" | "remove" | "hunk" | "same" {
	if (line.startsWith("@@")) return "hunk";
	if (line.startsWith("+")) return "add";
	if (line.startsWith("-")) return "remove";
	return "same";
}
