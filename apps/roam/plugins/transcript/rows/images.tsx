// A message's or a result's images in Elanor's `ImageGrid` (Max's spec), by reference: the feed sends no bytes.
// The transcript's store holds every picture's bytes while the grid is drawn, also those counted on the last cell,
// which the viewer steps through. Each is laid out at its size from the start. A result's images that are a file's (a
// read of a picture, `ToolCard.file`) carry its path, so the viewer opens the file too and saves it under its name.

import { Button, ImageGrid, ImageViewer } from "@earendil-works/elanor-react";
import { lastName } from "@earendil-works/pi-roam/v1";
import type { ImageReference } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useEffectEvent, useMemo, useSyncExternalStore } from "react";
import { messages } from "../messages.ts";
import type { PictureItem } from "../picture-viewer.tsx";
import { useTranscript } from "../transcript-context.ts";
import styles from "./images.module.css";

/** The cells a grid shows (Elanor's `ImageGrid`: four, the rest counted on the last). */
const CELLS = 4;

/** `images` in a grid (nothing for none); `file`: the file they are, as the tool was given it (a read's path). */
export function Images({ images, file }: { readonly images: readonly ImageReference[]; readonly file?: string }) {
	return images.length === 0 ? null : <Grid images={images} file={file} />;
}

/** The grid of `images` (`file`'s), each opening the viewer once the whole gallery settled. */
function Grid({ images, file }: { readonly images: readonly ImageReference[]; readonly file: string | undefined }) {
	const { t } = useMessages(messages);
	const { pictures: viewer, pictureUrls: urls, feed } = useTranscript();
	const action = useAction(feed);
	// The run of the language now (a language change loads nothing again); the pictures load together (`overlap`).
	const run = useEffectEvent(action.overlap);
	useEffect(() => urls.hold(images, run), [urls, images]);
	const states = useSyncExternalStore(urls.subscribe, () => urls.statesOf(images));
	// One object per loaded picture while its state is the same: the viewer finds a picture's thumbnail by it.
	const pictures = useMemo(
		() =>
			states.map((state, index): PictureItem | undefined =>
				state.kind === "loaded"
					? {
							src: state.src,
							width: state.width,
							height: state.height,
							alt: t("imageOf", index + 1, images.length),
							// What Download saves it as: its file's name, else its place in the gallery and its type's extension.
							filename:
								(file === undefined ? "" : lastName(file)) ||
								`image-${index + 1}.${extensionOf(images[index]!.mimeType)}`,
							file,
						}
					: undefined,
			),
		[states, images, file, t],
	);
	// The gallery the viewer steps through: whole once no picture is still loading (a failed one is left out).
	const settled = states.every((state) => state.kind !== "loading");
	const gallery = useMemo(() => pictures.filter((picture) => picture !== undefined), [pictures]);
	const opening = useCallback(() => urls.showing(images, action.overlap), [urls, images, action.overlap]);
	const shown = images.slice(0, CELLS);
	const more = images.length - shown.length;
	// Several pictures are squares sized by the grid; only a lone one shows its own shape and needs its size.
	const lone = images.length === 1;
	return (
		<ImageGrid.Root className={styles.grid} data-transcript-images="">
			{shown.map((image, index) => {
				const picture = pictures[index];
				return (
					<ImageGrid.Item
						// biome-ignore lint/suspicious/noArrayIndexKey: a message's images never change once written.
						key={index}
						render={
							picture === undefined || !settled ? (
								<div />
							) : (
								<ImageViewer.Trigger
									handle={viewer}
									pictures={gallery}
									index={gallery.indexOf(picture)}
									onClick={opening}
								/>
							)
						}
					>
						<ImageGrid.Image
							alt={t("imageOf", index + 1, images.length)}
							data-transcript-image={states[index]?.kind}
							loading="lazy"
							src={picture?.src}
							width={lone ? (image.width ?? undefined) : undefined}
							height={lone ? (image.height ?? undefined) : undefined}
						/>
						{states[index]?.kind === "failed" ? (
							<ImageGrid.Overlay data-transcript-image-failed="">
								{t("pictureFailed")}
								<Button
									data-transcript-retry=""
									density="compact"
									hierarchy="secondary"
									onClick={() => urls.retry(image, action.overlap)}
								>
									{t("retry")}
								</Button>
							</ImageGrid.Overlay>
						) : index === shown.length - 1 && more > 0 ? (
							<ImageGrid.Overlay>{t("morePictures", more)}</ImageGrid.Overlay>
						) : null}
					</ImageGrid.Item>
				);
			})}
		</ImageGrid.Root>
	);
}

/** A picture type's file extension: its subtype without a structured suffix (`image/svg+xml`: `svg`). */
function extensionOf(mimeType: string): string {
	return (mimeType.split("/")[1] ?? "").split("+")[0] ?? "";
}
