// The page viewer: an HTML file as the static page it draws, in a sandboxed frame (`sandbox=""`: an origin of its own,
// no scripts, forms or popups) of the page route (`Files.page`), whose own CSP shows only its inline styles and `data:`
// pictures and fonts (a page's files beside it don't load); the page CSP's `frame-src 'self'` (`server.ts`) lets it
// show. Its source is the text viewer's tab after it.

import type { Context } from "@earendil-works/p4/v1";
import type { FileViewer, FileViewerProps, ViewedFile } from "./contract.web.ts";
import { PAGE_EXTENSIONS } from "./file-type.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { type Loaded, useViewerLoad } from "./viewer-load.ts";

/** The page viewer. */
export const PAGE_VIEWER: FileViewer = {
	viewer: "pi.files.page",
	title: messages.message("viewerPage"),
	extensions: PAGE_EXTENSIONS,
	holds: "text",
	component: PageViewer,
};

/** HTML file `file` as its page (see the file's head). */
function PageViewer({ file, place, onStatus }: FileViewerProps) {
	const url = useViewerLoad(file, pageOf, onStatus);
	if (url === undefined) return null;
	return (
		<iframe
			className={place === "pane" ? `${styles.frame} ${styles.tall}` : styles.frame}
			data-files-page=""
			onLoad={() => onStatus({ kind: "shown" })}
			referrerPolicy="no-referrer"
			sandbox=""
			src={url}
			title={file.name}
		/>
	);
}

/** The address page `file` shows from. */
async function pageOf(file: ViewedFile, ctx: Context): Promise<Loaded<string>> {
	return { value: await file.page(ctx) };
}
