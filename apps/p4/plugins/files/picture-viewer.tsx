// The picture viewer: a picture as an image, its bytes fetched once through a single-use download address, its size
// read as they decode (the quick look lays a picture out before it shows it). They show from a blob URL released when
// the viewer leaves; the page CSP's `img-src blob:` lets it show. A press on the picture opens it full screen
// (Elanor's `ImageViewer`, the transcript's look) as a sheet of the page, Back closing it, with Download; a picture
// shown in place (a tool card's, `FilePreview`) also with Open in tab, the File pane's pending tab at its file, as its
// chip opens it: a quick look first, the file's tab a press away. The tab opens once the sheet closed (its `ended`): on
// a phone the view under the picture leaves as the File pane shows, and its sheet closing with it would take the page
// back over a move made while it was open.

import { IconButton, ImageViewer, type ImageViewerItem } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { DockToRightIcon, DownloadIcon, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilePane, type FilePlace, type FileViewer, type FileViewerProps, type ViewedFile } from "./contract.web.ts";
import { PreviewedSpot } from "./file-preview.tsx";
import { mediaExtensions } from "./file-type.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { bytesOf, type Loaded, useViewerLoad } from "./viewer-load.ts";

/** The picture viewer. */
export const PICTURE_VIEWER: FileViewer = {
	viewer: "pi.files.picture",
	title: messages.message("viewerPicture"),
	extensions: mediaExtensions("image"),
	holds: "bytes",
	previews: true,
	component: PictureViewer,
};

/** A picture's bytes as the viewer shows them: a blob URL and the size they decode to. */
type Picture = { readonly src: string; readonly width: number; readonly height: number };

/** Picture `file` (see the file's head). */
function PictureViewer({ file, place, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const picture = useViewerLoad(file, pictureOf, onStatus);
	const failed = picture === null;
	useEffect(() => {
		if (failed) onStatus({ kind: "failed", text: t("imageFailed") });
	}, [failed, onStatus, t]);
	if (picture === undefined || picture === null) return null;
	return <Shown file={file} place={place} picture={picture} onStatus={onStatus} />;
}

/** The sheet the quick look is open as. */
const SHEET = "picture";

/** The picture loaded: a press on it opens it full screen. */
function Shown(props: {
	readonly file: ViewedFile;
	readonly place: FilePlace;
	readonly picture: Picture;
	readonly onStatus: FileViewerProps["onStatus"];
}) {
	const { file, place, picture, onStatus } = props;
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [handle] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	// What to open once the sheet closed (Open in tab), run by its `ended`.
	const then = useRef<(() => void) | undefined>(undefined);
	const ended = useCallback(() => {
		const run = then.current;
		then.current = undefined;
		run?.();
	}, []);
	const { close } = sheet;
	const leave = useCallback(
		(next: () => void) => {
			then.current = next;
			close();
		},
		[close],
	);
	const { src, width, height } = picture;
	// One gallery per picture: the viewer finds its thumbnail by the item.
	const pictures = useMemo(
		() => [{ src, width, height, alt: file.name, filename: file.name }],
		[src, width, height, file.name],
	);
	return (
		<>
			<ImageViewer.Trigger
				aria-label={t("pictureShow", file.name)}
				className={styles.pictureOpen}
				data-files-picture-open=""
				handle={handle}
				index={0}
				pictures={pictures}
			>
				<img
					alt={file.name}
					data-files-image=""
					onError={() => onStatus({ kind: "failed", text: t("imageFailed") })}
					onLoad={() => onStatus({ kind: "shown" })}
					src={src}
				/>
			</ImageViewer.Trigger>
			<ImageViewer.Root
				handle={handle}
				open={sheet.isOpen(SHEET)}
				onOpenChange={(next) => (next ? sheet.open(SHEET, { ended }) : sheet.close())}
			>
				<ImageViewer.Popup data-files-viewer="" label={() => file.name}>
					<ImageViewer.Picture />
					<ImageViewer.Actions aria-label={t("pictureActions")}>
						{place === "inline" ? <OpenInTab leave={leave} /> : null}
						<SavePicture />
					</ImageViewer.Actions>
					<ImageViewer.Close aria-label={t("pictureClose")} />
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</>
	);
}

/**
 * Open in tab: the picture shown in place's file in the File pane's pending tab of the session's area, as its chip
 * opens it, once the quick look closed (`leave`), so Back returns to what showed under it; none outside an area.
 */
function OpenInTab({ leave }: { readonly leave: (next: () => void) => void }) {
	const { t } = useMessages(messages);
	const spot = use(PreviewedSpot);
	const side = useSessionSide();
	if (spot === undefined || side === undefined) return null;
	return (
		<IconButton
			aria-label={t("pictureOpen")}
			data-files-viewer-open=""
			onClick={() => leave(() => side.open(FilePane, spot, PENDING))}
		>
			<DockToRightIcon />
		</IconButton>
	);
}

/** A file opens as the area's pending tab. */
const PENDING = { pending: true } as const;

/** Download: saves the picture from its loaded URL, under its file's name. */
function SavePicture() {
	const { t } = useMessages(messages);
	const { picture } = ImageViewer.usePicture<ImageViewerItem>();
	const save = () => {
		// A link resolves its blob URL as it is clicked: the save has the bytes even if the viewer closes right after.
		const link = document.createElement("a");
		link.href = picture.src;
		link.download = picture.filename ?? "";
		link.click();
	};
	return (
		<IconButton aria-label={t("download")} data-files-viewer-save="" onClick={save}>
			<DownloadIcon />
		</IconButton>
	);
}

/**
 * A blob URL of picture `file`'s bytes with the size they decode to, `null` when the route answers otherwise (its
 * sign-in refused, the file gone) or the bytes are no picture the browser decodes.
 */
async function pictureOf(file: ViewedFile, ctx: Context): Promise<Loaded<Picture | null>> {
	const bytes = await bytesOf(file, ctx);
	if (bytes === undefined) return { value: null };
	const src = URL.createObjectURL(bytes);
	const decoded = new Image();
	decoded.src = src;
	try {
		await decoded.decode();
	} catch {
		URL.revokeObjectURL(src);
		return { value: null };
	}
	return {
		value: { src, width: decoded.naturalWidth, height: decoded.naturalHeight },
		release: () => URL.revokeObjectURL(src),
	};
}
