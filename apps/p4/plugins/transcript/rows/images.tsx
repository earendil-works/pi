// A message's or a result's images, by reference (the feed sends no bytes): each laid out at its size from the start,
// its bytes asked of the feed (`image`) when its row is drawn and shown from a blob URL; the call cancelled and the URL
// released when the row leaves.
// They sit in Elanor's `ImageGrid` (Ramiz's 0aadb2233 in p3, `message-pictures.tsx`): cropped, at most four cells, the
// rest counted on the fourth; a lone picture at its own shape (its size from its header, an EXIF turn applied), several
// as squares the grid sizes; each named "Image N of M", loaded lazily. Not pressable: the full-screen viewer is
// Elanor's ImageViewer, not built yet (ERNDL-1237).

import { ImageGrid } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import type { ImageReference } from "@earendil-works/p4/v1/sessions";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { messages } from "../messages.ts";
import { useTranscript } from "../transcript-context.ts";

/** The cells a grid shows (Elanor's `ImageGrid`: four, the rest counted on the last). */
const CELLS = 4;

/** `images` in a grid (nothing for none). */
export function Images({ images }: { readonly images: readonly ImageReference[] }) {
	const { t } = useMessages(messages);
	if (images.length === 0) return null;
	const shown = images.slice(0, CELLS);
	const more = images.length - shown.length;
	// Several pictures are squares sized by the grid; only a lone one shows its own shape and needs its size.
	const lone = images.length === 1;
	return (
		<ImageGrid.Root data-transcript-images="">
			{shown.map((image, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a message's images never change once written.
				<ImageGrid.Item key={index} render={<div />}>
					<ImageView image={image} alt={t("imageOf", index + 1, images.length)} sized={lone} />
					{index === shown.length - 1 && more > 0 ? (
						<ImageGrid.Overlay>{t("morePictures", more)}</ImageGrid.Overlay>
					) : null}
				</ImageGrid.Item>
			))}
		</ImageGrid.Root>
	);
}

/** One image (`sized`: at its own size): its bytes loaded while drawn, its URL released when it leaves. */
function ImageView({
	image,
	alt,
	sized,
}: {
	readonly image: ImageReference;
	readonly alt: string;
	readonly sized: boolean;
}) {
	const { feed } = useTranscript().model;
	const [url, setUrl] = useState<string | undefined>(undefined);
	useEffect(() => {
		const abort = new AbortController();
		let made: string | undefined;
		// The call ends with the row: a row scrolled past before its bytes came cancels them.
		feed.image(image.ref, withAbortSignal(abort.signal, BACKGROUND_CONTEXT)).then(
			(bytes) => {
				if (abort.signal.aborted) return;
				made = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: image.mimeType }));
				setUrl(made);
			},
			(error: unknown) => {
				if (!abort.signal.aborted) reportError("transcript: an image's bytes", error, BACKGROUND_CONTEXT);
			},
		);
		return () => {
			abort.abort();
			if (made !== undefined) URL.revokeObjectURL(made);
		};
	}, [feed, image]);
	return (
		<ImageGrid.Image
			alt={alt}
			data-transcript-image={url === undefined ? "loading" : "loaded"}
			loading="lazy"
			src={url}
			width={sized ? (image.width ?? undefined) : undefined}
			height={sized ? (image.height ?? undefined) : undefined}
		/>
	);
}
