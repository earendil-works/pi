// The text viewer: a file's text as it is, read-only in the code typeface (`Files.read`), its lines numbered in a
// gutter that stays as the text scrolls sideways, colored in the language its name says where it shows (`codeLanguage`,
// `CodeText`: plain until colored, and in a language without colors), for every file no viewer lists and after the viewers of files that
// hold text (a page's source); a file past what `read` answers as text (too large, not UTF-8) says it can't be shown
// here.

import { CodeText, codeLanguage } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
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
function TextViewer({ file, onStatus }: FileViewerProps) {
	const text = useViewerText(file, onStatus);
	return text === undefined ? null : <NumberedText language={codeLanguage(file.name)} text={text} />;
}

/**
 * `text` beside its line numbers: the numbers one text of their own in a gutter that stays at the start as the text
 * scrolls sideways (the code's lines and the numbers' share the typeface and never wrap, so they line up), the text
 * colored in `language` where it shows. The numbers are no part of the text: a selection copies the text alone.
 */
function NumberedText({ text, language }: { readonly text: string; readonly language: string | undefined }) {
	const numbers = useMemo(() => lineNumbers(text), [text]);
	return (
		<div className={styles.numbered}>
			<pre aria-hidden="true" className={styles.gutter} data-files-gutter="">
				{numbers}
			</pre>
			<pre className={styles.text} data-files-text="" data-selectable="">
				<CodeText code={text} language={language} />
			</pre>
		</div>
	);
}

/** The numbers of `text`'s lines, one a line. */
function lineNumbers(text: string): string {
	let count = 1;
	for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count++;
	return Array.from({ length: count }, (_, index) => index + 1).join("\n");
}
