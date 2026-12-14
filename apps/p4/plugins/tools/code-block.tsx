// A labelled block of code in a coding tool's step (a command's terminal, an edit's changes, a write's content, an
// error), with the steps view's look: its label with a copy button at the row's end, the code's lines whole (a long one
// scrolls sideways inside the block, as an answer's code block does: wrapped code is unreadable on a phone), a
// failure's error on the negative fill, a diff's added and removed lines on the positive and negative fills across the
// widest line (`diff-lines.tsx`), code in a language colored where it shows. Longer code is cut to its first lines
// (`keep: "start"`) or its last (`keep: "end"`, a command's output, its prompt line above them) until "Show all N lines"
// opens the rest in place; a closed block draws only those lines (a 2,000-line diff draws 12). Copy copies the code as
// given.

import { Button, CodeSnippet, CopyButton } from "@earendil-works/elanor-react";
import { CodeText, useMessages } from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import styles from "./code-block.module.css";
import { type DiffForm, DiffLines } from "./diff-lines.tsx";
import { messages } from "./messages.ts";

/** What a block shows: its label and code, and how it is cut. */
export type CodeBlockProps = {
	readonly label: string;
	readonly code: string;
	/** The language the code is in (a diff's: its file's), colored where it shows; left out: plain. */
	readonly language?: string;
	/** A diff, its lines in this form: each marked as added, removed, a hunk's head or context. */
	readonly diff?: DiffForm;
	/** A failure's error: marked in the negative colour. */
	readonly error?: boolean;
	/** Which end of the code a cut keeps. */
	readonly keep: "start" | "end";
	/** A command's prompt line, above the code and never cut (`$ npm test`). */
	readonly prompt?: string;
	/** What Copy copies, when not the code (a command and its output). */
	readonly copy?: string;
};

/** The lines a closed block shows at most: a command's last ten, else the first twelve. */
const SHOWN = { start: 12, end: 10 } as const;

/** `props`' block. */
export function CodeBlock(props: CodeBlockProps) {
	const { label, code, language, diff, error, keep, prompt, copy } = props;
	const { t } = useMessages(messages);
	const lines = useMemo(() => linesOf(code), [code]);
	const [open, setOpen] = useState(false);
	const shown = SHOWN[keep];
	const cut = lines.length > shown;
	const drawn = useMemo(
		() => (open || !cut ? lines : keep === "start" ? lines.slice(0, shown) : lines.slice(-shown)),
		[open, cut, lines, keep, shown],
	);
	const drawnCode = useMemo(() => drawn.join("\n"), [drawn]);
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
			<CodeSnippet
				className={styles.snippet}
				data-language={diff === undefined ? language : "diff"}
				data-keep={keep}
				data-tools-code-state={open ? "open" : cut ? "cut" : "whole"}
				fade
			>
				{prompt === undefined ? null : (
					<span className={styles.prompt} data-tools-code-prompt="">
						<span className={styles.sign} aria-hidden="true">
							{"$ "}
						</span>
						{prompt}
					</span>
				)}
				<span className={styles.lines} data-tools-code-lines="">
					{diff === undefined ? (
						<CodeText code={drawnCode} language={language} />
					) : (
						<DiffLines lines={drawn} form={diff} language={language} />
					)}
				</span>
			</CodeSnippet>
			{cut ? (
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
