// The picture viewer: a picture (`file-type.ts`'s raster formats) as an image, its bytes fetched once through a
// single-use download address (typed by the route) and shown from a blob URL released when the viewer leaves; the page
// CSP's `img-src blob:` (`server.ts`) lets it show. A picture whose bytes the route refused, or that doesn't decode,
// says it can't be shown.

import type { Context } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { FileViewer, FileViewerProps, ViewedFile } from "./contract.web.ts";
import { mediaExtensions } from "./file-type.ts";
import { messages } from "./messages.ts";
import { bytesOf, type Loaded, useViewerLoad } from "./viewer-load.ts";

/** The picture viewer. */
export const PICTURE_VIEWER: FileViewer = {
	viewer: "pi.files.picture",
	title: messages.message("viewerPicture"),
	extensions: mediaExtensions("image"),
	holds: "bytes",
	component: PictureViewer,
};

/** Picture `file` (see the file's head). */
function PictureViewer({ file, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const url = useViewerLoad(file, pictureOf, onStatus);
	const failed = url === null;
	useEffect(() => {
		if (failed) onStatus({ kind: "failed", text: t("imageFailed") });
	}, [failed, onStatus, t]);
	if (url === undefined || url === null) return null;
	return (
		<img
			alt={file.name}
			data-files-image=""
			onError={() => onStatus({ kind: "failed", text: t("imageFailed") })}
			onLoad={() => onStatus({ kind: "shown" })}
			src={url}
		/>
	);
}

/** A blob URL of picture `file`'s bytes, `null` when the route answers otherwise (its sign-in refused, the file gone). */
async function pictureOf(file: ViewedFile, ctx: Context): Promise<Loaded<string | null>> {
	const bytes = await bytesOf(file, ctx);
	if (bytes === undefined) return { value: null };
	const url = URL.createObjectURL(bytes);
	return { value: url, release: () => URL.revokeObjectURL(url) };
}
