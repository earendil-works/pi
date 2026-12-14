// The text viewer: a file's text as it is, read-only in the code typeface (`Files.read`), each line numbered in a
// gutter that stays as the text scrolls sideways (the numbers drawn by the stylesheet, so a selection copies the text
// alone), colored in the language its name says where it shows (`codeLanguage`, `useCodeColors` and `CodeLines`: plain
// until colored, and in a language without colors), for every file no viewer lists and after the viewers of files that
// hold text (a page's source); a file past what `read` answers as text (too large, not UTF-8) says it can't be shown
// here.

import { CodeLines, codeLanguage, type ShownLines, useCodeColors } from "@earendil-works/p4/v1/web";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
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

/** `text` in lines, each numbered, colored in `language` where they show. */
function NumberedText({ text, language }: { readonly text: string; readonly language: string | undefined }) {
	const [shown, setShown] = useState<ShownLines>();
	const lines = useMemo(() => text.split("\n"), [text]);
	const colors = useCodeColors(text, language, shown);
	// The gutter as wide as the last line's number.
	const digits = String(lines.length).length;
	return (
		<pre className={styles.text} data-files-text="" style={{ "--digits": digits } as CSSProperties}>
			<CodeLines colors={colors} line={numbered} lines={lines} onShown={setShown} />
		</pre>
	);
}

/** Line `index` with its number (the stylesheet draws it from `data-line`). */
function numbered(index: number, content: ReactNode): ReactNode {
	return (
		<span className={styles.line} data-line={index + 1}>
			{content}
		</span>
	);
}
