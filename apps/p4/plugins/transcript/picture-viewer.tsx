// A picture shown full screen (Max's ImageViewer spec, Elanor's `ImageViewer`): one viewer per transcript and per steps
// view, outside its rows (a row the list unmounts takes no viewer with it), opened by a press on a picture of a message
// or a call's result and stepping through that message's or result's pictures. It opens as a sheet of the page
// (`useSheet`): its own history entry, so Back closes it, and every way out (Close, Escape, a swipe, a press beside the
// picture) closes the sheet. Its words are the transcript's.

import { ImageViewer, type ImageViewerHandle, type ImageViewerItem } from "@earendil-works/elanor-react";
import { useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** A picture the viewer shows: its URL (the bytes loaded on the page), its words and its size. */
export type Picture = ImageViewerItem;

/** The handle pictures open the viewer through, one per viewer. */
export type PictureViewerHandle = ImageViewerHandle<Picture>;

/** A new viewer's handle. */
export const pictureViewerHandle: () => PictureViewerHandle = ImageViewer.createHandle;

/** The sheet the viewer is open as. */
const SHEET = "pictures";

/** The viewer `handle` opens: rendered once, beside the rows. */
export function PictureViewer({ handle }: { readonly handle: PictureViewerHandle }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<ImageViewer.Root
			handle={handle}
			open={sheet.isOpen(SHEET)}
			onOpenChange={(open) => (open ? sheet.open(SHEET) : sheet.close())}
		>
			<ImageViewer.Popup label={(index, count) => t("imageOf", index + 1, count)} data-transcript-viewer="">
				<ImageViewer.Picture />
				<ImageViewer.Count>{(index, count) => t("pictureCount", index + 1, count)}</ImageViewer.Count>
				<ImageViewer.Actions aria-label={t("pictureActions")}>
					<ImageViewer.Download aria-label={t("pictureDownload")} errorLabel={t("pictureDownloadFailed")} />
				</ImageViewer.Actions>
				<ImageViewer.Close aria-label={t("pictureClose")} />
				<ImageViewer.Previous aria-label={t("picturePrevious")} />
				<ImageViewer.Next aria-label={t("pictureNext")} />
			</ImageViewer.Popup>
		</ImageViewer.Root>
	);
}
