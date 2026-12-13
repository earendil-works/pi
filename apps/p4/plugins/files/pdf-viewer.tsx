// The PDF viewer: a PDF in the browser's own viewer, in a frame of a blob URL typed `application/pdf` (its bytes
// fetched once through a single-use download address, released when the viewer leaves); the page CSP's `frame-src
// blob:` (`server.ts`) lets it show. A browser without a viewer for PDFs in a page (`navigator.pdfViewerEnabled`:
// Chrome on Android) fetches nothing and says to download it; a PDF whose bytes the route refused says it can't be
// shown.

import type { Context } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { FileViewer, FileViewerProps, ViewedFile } from "./contract.web.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { bytesOf, type Loaded, useViewerLoad } from "./viewer-load.ts";

/** The PDF viewer. */
export const PDF_VIEWER: FileViewer = {
	viewer: "pi.files.pdf",
	title: messages.message("viewerPdf"),
	extensions: ["pdf"],
	holds: "bytes",
	component: PdfViewer,
};

/** PDF `file` (see the file's head). */
function PdfViewer(props: FileViewerProps) {
	const { t } = useMessages(messages);
	const { onStatus } = props;
	const viewable = navigator.pdfViewerEnabled;
	useEffect(() => {
		if (!viewable) onStatus({ kind: "failed", text: t("noPdfViewer") });
	}, [viewable, onStatus, t]);
	return viewable ? <PdfFrame {...props} /> : null;
}

/** PDF `file` in the browser's viewer. */
function PdfFrame({ file, place, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const url = useViewerLoad(file, pdfOf, onStatus);
	const failed = url === null;
	useEffect(() => {
		if (failed) onStatus({ kind: "failed", text: t("loadFailed") });
	}, [failed, onStatus, t]);
	if (url === undefined || url === null) return null;
	return (
		<iframe
			className={place === "pane" ? `${styles.frame} ${styles.tall}` : styles.frame}
			data-files-pdf=""
			onLoad={() => onStatus({ kind: "shown" })}
			src={url}
			title={file.name}
		/>
	);
}

/** A blob URL of PDF `file`'s bytes typed as a PDF, `null` when the route answers otherwise. */
async function pdfOf(file: ViewedFile, ctx: Context): Promise<Loaded<string | null>> {
	const bytes = await bytesOf(file, ctx);
	if (bytes === undefined) return { value: null };
	const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
	return { value: url, release: () => URL.revokeObjectURL(url) };
}
