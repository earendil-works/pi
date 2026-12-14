// The text viewer: a file's text as it is, read-only in the code typeface (`Files.read`), colored in the language its
// name says where it shows (`codeLanguage`, `CodeText`: plain until colored, and in a language without colors), for
// every file no viewer lists and after the viewers of files that hold text (a page's source); a file past what `read`
// answers as text (too large, not UTF-8) says it can't be shown here.

import type { Context } from "@earendil-works/p4/v1";
import { CodeText, codeLanguage, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { FileViewer, FileViewerProps, ViewedFile } from "./contract.web.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { type Loaded, useViewerLoad } from "./viewer-load.ts";

/** The text viewer: the one every file without a viewer of its own shows by. */
export const TEXT_VIEWER: FileViewer = {
	viewer: "pi.files.text",
	title: messages.message("viewerText"),
	extensions: [],
	holds: "text",
	component: TextViewer,
};

/** File `file`'s text (see the file's head). */
function TextViewer({ file, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const text = useViewerLoad(file, textOf, onStatus);
	const status = text === undefined ? undefined : text === null ? "tooLarge" : "shown";
	useEffect(() => {
		if (status === "shown") onStatus({ kind: "shown" });
		else if (status === "tooLarge") onStatus({ kind: "failed", text: t("tooLarge") });
	}, [status, onStatus, t]);
	return text === undefined || text === null ? null : (
		<pre className={styles.text} data-files-text="">
			<CodeText code={text} language={codeLanguage(file.name)} />
		</pre>
	);
}

/** `file`'s text, `null` when `read` answers none. */
async function textOf(file: ViewedFile, ctx: Context): Promise<Loaded<string | null>> {
	return { value: (await file.text(ctx)) ?? null };
}
