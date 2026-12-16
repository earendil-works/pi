// The text viewer: a file's text as it is, read-only in the code typeface (`Files.read`), its lines numbered in a
// gutter that stays as the text scrolls sideways, colored in the language its name says where it shows (`codeLanguage`,
// `CodeText`: plain until colored, and in a language without colors), for every file no viewer lists and after the viewers of files that
// hold text (a page's source); a file past what `read` answers as text (too large, not UTF-8) says it can't be shown
// here. A line asked for (`FileViewerProps.line`) is marked by a band behind it in the gutter and the text, under their
// words (the last line for one past the file's end).

import { CodeText, codeLanguage } from "@earendil-works/p4/v1/web";
import { type CSSProperties, useMemo } from "react";
import type { FileViewer, FileViewerProps } from "./contract.web.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { useViewerText } from "./viewer-load.ts";

/** The text viewer: the one every file without a viewer of its own shows by. */
export const TEXT_VIEWER: FileViewer = {
	viewer: "pi.files.text",
	title: messages.message("viewerText"),
	extensions: [],
	holds: "text",
	previews: false,
	component: TextViewer,
};

/** File `file`'s text (see the file's head). */
function TextViewer({ file, onStatus, line }: FileViewerProps) {
	const text = useViewerText(file, onStatus);
	return text === undefined ? null : <NumberedText language={codeLanguage(file.name)} line={line} text={text} />;
}

/**
 * `text` beside its line numbers: the numbers one text of their own in a gutter that stays at the start as the text
 * scrolls sideways (the code's lines and the numbers' share the typeface and never wrap, so they line up), the text
 * colored in `language` where it shows, `line` marked in both. The numbers are no part of the text: a selection copies
 * the text alone.
 */
function NumberedText(props: {
	readonly text: string;
	readonly language: string | undefined;
	readonly line: number | undefined;
}) {
	const { text, language, line } = props;
	const count = useMemo(() => lineCount(text), [text]);
	const numbers = useMemo(() => Array.from({ length: count }, (_, index) => index + 1).join("\n"), [count]);
	const marked = line === undefined ? undefined : Math.min(Math.max(line, 1), count);
	return (
		<div className={styles.numbered} data-files-numbered="">
			<pre aria-hidden="true" className={styles.gutter} data-files-gutter="">
				{marked === undefined ? null : <LineMark line={marked} />}
				{numbers}
			</pre>
			<pre className={styles.text} data-files-text="" data-selectable="">
				{marked === undefined ? null : <LineMark line={marked} />}
				<CodeText code={text} language={language} />
			</pre>
		</div>
	);
}

/** The band behind line `line` (1-based) of the text it is in: no text of its own, so the text reads and copies as it is. */
function LineMark({ line }: { readonly line: number }) {
	return (
		<span className={styles.lineMark} data-files-line-mark={line} style={{ "--files-line": line } as CSSProperties} />
	);
}

/** How many lines `text` has (a final line break starts an empty last line, as the text shows it). */
function lineCount(text: string): number {
	let count = 1;
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count++;
	return count;
}
