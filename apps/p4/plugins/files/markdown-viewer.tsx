// The Markdown viewer: a Markdown file rendered (Elanor's `Markdown`, the page's engines drawing its formulas, diagrams
// and code), the first of its tabs, its source the text viewer's after it. Raw HTML in it shows as text and only web
// and mail addresses become links (Elanor's rule for text from anyone). A file past what `Files.read` answers as text
// (too large, not UTF-8) says it can't be shown here.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import type { FileViewer, FileViewerProps } from "./contract.web.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { useViewerText } from "./viewer-load.ts";

/** The Markdown viewer. */
export const MARKDOWN_VIEWER: FileViewer = {
	viewer: "pi.files.markdown",
	title: messages.message("viewerMarkdown"),
	extensions: ["md", "markdown", "mdown", "mkd"],
	holds: "text",
	previews: false,
	component: MarkdownViewer,
};

/** Markdown file `file` rendered (see the file's head). */
function MarkdownViewer({ file, onStatus }: FileViewerProps) {
	const text = useViewerText(file, onStatus);
	return text === undefined ? null : (
		<div className={styles.markdown} data-files-markdown="">
			<Markdown text={text} />
		</div>
	);
}
