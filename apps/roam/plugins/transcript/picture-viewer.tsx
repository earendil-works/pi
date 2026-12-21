// A picture shown full screen (Elanor's `ImageViewer`, Max's spec), one viewer per transcript and per steps view.
// It lives outside the rows: a row the list unmounts takes no viewer with it. It opens as a sheet of the page, its own
// history entry, so Back closes it. Download saves the loaded bytes through a link: the page's policy lets it fetch no
// blob URL, and a new window is no download (the Mac app opens none). A picture that is a file (a read's,
// `ToolCard.file`) offers its file where it opens as a chip's would (`PathChip`: the File pane's tab in the session's
// area), once the conversation's path reader found the file: a quick look first, the file's tab a press away. A picture
// without a file (one a message or another tool carried) has no tab to open. The file opens once the viewer's sheet
// closed (its `ended`): on a phone the view under the viewer (the steps view) leaves as the File pane shows, and its
// sheet closing with it would take the page back over a move made while it was open.

import { IconButton, ImageViewer, type ImageViewerHandle, type ImageViewerItem } from "@earendil-works/elanor-react";
import { DockToRightIcon, DownloadIcon, useLinks, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { use, useCallback, useEffect, useRef } from "react";
import { KnownMentionsContext } from "./answer-chips.tsx";
import { useSessionSide } from "./contract.web.ts";
import { useMentionTypes } from "./mention-chip.tsx";
import { messages } from "./messages.ts";
import { usePathFound } from "./path-mentions.ts";
import type { PictureUrls } from "./picture-urls.ts";

/** A picture as the viewer shows it: Elanor's item, and the file it is (as the tool was given it), when it is one. */
export type PictureItem = ImageViewerItem & { readonly file?: string | undefined };

/** The sheet the viewer is open as. */
const SHEET = "pictures";

/**
 * The viewer `handle` opens, its gallery kept in `urls` while open; rendered once, beside the rows. `finalFocus`: where
 * the focus goes on close when the picture's thumbnail left the page (a row the list let go).
 */
export function PictureViewer(props: {
	readonly handle: ImageViewerHandle<PictureItem>;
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
	return (
		<ImageViewer.Root
			handle={handle}
			open={open}
			onOpenChange={(next) => (next ? sheet.open(SHEET, { ended }) : sheet.close())}
			finalFocus={finalFocus}
		>
			<ImageViewer.Popup label={(index, count) => t("imageOf", index + 1, count)} data-transcript-viewer="">
				<ImageViewer.Picture />
				<ImageViewer.Count>{(index, count) => t("pictureCount", index + 1, count)}</ImageViewer.Count>
				<ImageViewer.Actions aria-label={t("pictureActions")}>
					<OpenPictureFile leave={leave} />
					<SavePicture />
				</ImageViewer.Actions>
				<ImageViewer.Close aria-label={t("pictureClose")} />
				<ImageViewer.Previous aria-label={t("picturePrevious")} />
				<ImageViewer.Next aria-label={t("pictureNext")} />
			</ImageViewer.Popup>
		</ImageViewer.Root>
	);
}

/** Closes the viewer, then runs `next` (see the file's head). */
type Leave = (next: () => void) => void;

/** Open in tab, for a picture that is a file: none for any other. */
function OpenPictureFile({ leave }: { readonly leave: Leave }) {
	const { picture } = ImageViewer.usePicture<PictureItem>();
	return picture.file === undefined ? null : <OpenFile path={picture.file} leave={leave} />;
}

/**
 * Open in tab: the file `path` names where its mention type opens it (the files plugin's: the File pane's pending tab,
 * as a press on its chip), once the conversation's path reader found it names one; after the viewer closed (`leave`),
 * so Back returns to what showed under it.
 */
function OpenFile({ path, leave }: { readonly path: string; readonly leave: Leave }) {
	const { t } = useMessages(messages);
	const found = usePathFound(path);
	const mentions = use(KnownMentionsContext);
	const types = useMentionTypes();
	const side = useSessionSide();
	const links = useLinks();
	const entry = found === undefined ? undefined : types?.get(found.type)?.value;
	if (found === undefined || entry === undefined || mentions === undefined) return null;
	const at = entry.page.open?.(found.subject, found.label(path), mentions.where);
	// A side entry opens only where the session shows with an area, as a chip's.
	if (at === undefined || (at.kind === "side" && side === undefined)) return null;
	const show = () => (at.kind === "target" ? links.open(at.target, at.to) : side !== undefined && at.show(side));
	return (
		<IconButton aria-label={t("pictureOpen")} data-transcript-viewer-open="" onClick={() => leave(show)}>
			<DockToRightIcon />
		</IconButton>
	);
}

/** Download: saves the picture shown from its loaded URL, under its file name. */
function SavePicture() {
	const { t } = useMessages(messages);
	const { picture } = ImageViewer.usePicture<PictureItem>();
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
