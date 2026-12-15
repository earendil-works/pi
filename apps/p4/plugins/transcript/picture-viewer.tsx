// A picture shown full screen (Elanor's `ImageViewer`, Max's spec), one viewer per transcript and per steps view.
// It lives outside the rows: a row the list unmounts takes no viewer with it. It opens as a sheet of the page, its own
// history entry, so Back closes it. Download saves the loaded bytes through a link: the page's policy lets it fetch no
// blob URL, and a new window is no download (the Mac app opens none).

import { IconButton, ImageViewer, type ImageViewerHandle, type ImageViewerItem } from "@earendil-works/elanor-react";
import { DownloadIcon, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import { messages } from "./messages.ts";
import type { PictureUrls } from "./picture-urls.ts";

/** The sheet the viewer is open as. */
const SHEET = "pictures";

/**
 * The viewer `handle` opens, its gallery kept in `urls` while open; rendered once, beside the rows. `finalFocus`: where
 * the focus goes on close when the picture's thumbnail left the page (a row the list let go).
 */
export function PictureViewer(props: {
	readonly handle: ImageViewerHandle<ImageViewerItem>;
	readonly urls: PictureUrls;
	readonly finalFocus?: () => HTMLElement | null;
}) {
	const { handle, urls, finalFocus } = props;
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const open = sheet.isOpen(SHEET);
	// Closed by any way out, Back among them (which tells no `onOpenChange`): the gallery is let go.
	useEffect(() => {
		if (!open) urls.closeGallery();
	}, [open, urls]);
	return (
		<ImageViewer.Root
			handle={handle}
			open={open}
			onOpenChange={(next) => (next ? sheet.open(SHEET) : sheet.close())}
			finalFocus={finalFocus}
		>
			<ImageViewer.Popup label={(index, count) => t("imageOf", index + 1, count)} data-transcript-viewer="">
				<ImageViewer.Picture />
				<ImageViewer.Count>{(index, count) => t("pictureCount", index + 1, count)}</ImageViewer.Count>
				<ImageViewer.Actions aria-label={t("pictureActions")}>
					<SavePicture />
				</ImageViewer.Actions>
				<ImageViewer.Close aria-label={t("pictureClose")} />
				<ImageViewer.Previous aria-label={t("picturePrevious")} />
				<ImageViewer.Next aria-label={t("pictureNext")} />
			</ImageViewer.Popup>
		</ImageViewer.Root>
	);
}

/** Download: saves the picture shown from its loaded URL, under its file name. */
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
		<IconButton aria-label={t("pictureDownload")} data-transcript-viewer-save="" onClick={save}>
			<DownloadIcon />
		</IconButton>
	);
}
