// A message's or a result's images, by reference (the feed sends no bytes): their bytes asked of the feed while the
// grid is drawn (`PictureUrls`: every picture's, also those counted on the last cell, which the viewer steps through)
// and shown from blob URLs, each laid out at its size from the start; the calls cancelled and the URLs released when
// the grid leaves. They sit in Elanor's `ImageGrid` (Max's ImageGrid spec): cropped, at most four cells, the rest
// counted on the fourth; a lone picture at its own shape (its size from its header, an EXIF turn applied), several as
// squares the grid sizes; each named "Image N of M", loaded lazily. A loaded picture is a button that opens the
// transcript's viewer on it (`PictureViewer`, Max's ImageViewer spec), stepping through the grid's loaded pictures.

import { ImageGrid, ImageViewer } from "@earendil-works/elanor-react";
import type { ImageReference } from "@earendil-works/p4/v1/sessions";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { messages } from "../messages.ts";
import { PictureUrls } from "../picture-urls.ts";
import type { Picture } from "../picture-viewer.tsx";
import { useTranscript } from "../transcript-context.ts";

/** The cells a grid shows (Elanor's `ImageGrid`: four, the rest counted on the last). */
const CELLS = 4;

/** `images` in a grid (nothing for none). */
export function Images({ images }: { readonly images: readonly ImageReference[] }) {
	return images.length === 0 ? null : <Grid images={images} />;
}

/** The grid of `images`, each opening the viewer once loaded. */
function Grid({ images }: { readonly images: readonly ImageReference[] }) {
	const { t } = useMessages(messages);
	const { model, pictures: viewer } = useTranscript();
	const { feed } = model;
	const urls = useMemo(() => new PictureUrls(feed), [feed]);
	useEffect(() => () => urls.close(), [urls]);
	useEffect(() => urls.want(images), [urls, images]);
	const loaded = useSyncExternalStore(urls.subscribe, urls.loaded);
	// One object per loaded picture while nothing changed: the viewer finds a picture's thumbnail by it.
	const pictures = useMemo(
		() =>
			images.map((image, index): Picture | undefined => {
				const picture = loaded.get(image);
				return picture === undefined ? undefined : { ...picture, alt: t("imageOf", index + 1, images.length) };
			}),
		[images, loaded, t],
	);
	const shown = images.slice(0, CELLS);
	const more = images.length - shown.length;
	// The viewer steps through the pictures loaded: all of them once the grid is drawn for a moment.
	const steps = useMemo(() => pictures.filter((picture) => picture !== undefined), [pictures]);
	// Several pictures are squares sized by the grid; only a lone one shows its own shape and needs its size.
	const lone = images.length === 1;
	return (
		<ImageGrid.Root data-transcript-images="">
			{shown.map((image, index) => {
				const picture = pictures[index];
				return (
					<ImageGrid.Item
						// biome-ignore lint/suspicious/noArrayIndexKey: a message's images never change once written.
						key={index}
						render={
							picture === undefined ? (
								<div />
							) : (
								<ImageViewer.Trigger handle={viewer} pictures={steps} index={steps.indexOf(picture)} />
							)
						}
					>
						<ImageGrid.Image
							alt={t("imageOf", index + 1, images.length)}
							data-transcript-image={picture === undefined ? "loading" : "loaded"}
							loading="lazy"
							src={picture?.src}
							width={lone ? (image.width ?? undefined) : undefined}
							height={lone ? (image.height ?? undefined) : undefined}
						/>
						{index === shown.length - 1 && more > 0 ? (
							<ImageGrid.Overlay>{t("morePictures", more)}</ImageGrid.Overlay>
						) : null}
					</ImageGrid.Item>
				);
			})}
		</ImageGrid.Root>
	);
}
