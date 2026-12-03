// A message's or a result's images, by reference (the feed sends no bytes): each laid out at its size from the start,
// its bytes asked of the feed (`image`) when its row is drawn and shown from a blob URL; the call cancelled and the URL
// released when the row leaves.
// They sit in Elanor's `ImageGrid`: at most four cells, the rest counted on the fourth (Elanor's rule for the grid).

import { ImageGrid } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import { useEffect, useState } from "react";
import type { ImageReference } from "../contract.ts";
import { useTranscript } from "../transcript-context.ts";

/** The cells a grid shows (Elanor's `ImageGrid`: four, the rest counted on the last). */
const CELLS = 4;

/** `images` in a grid (nothing for none). */
export function Images({ images }: { readonly images: readonly ImageReference[] }) {
	if (images.length === 0) return null;
	const shown = images.slice(0, CELLS);
	const more = images.length - shown.length;
	return (
		<ImageGrid.Root data-transcript-images="">
			{shown.map((image, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a message's images never change once written.
				<ImageGrid.Item key={index} render={<div />}>
					<ImageView image={image} />
					{index === shown.length - 1 && more > 0 ? <ImageGrid.Overlay>+{more}</ImageGrid.Overlay> : null}
				</ImageGrid.Item>
			))}
		</ImageGrid.Root>
	);
}

/** One image: its bytes loaded while drawn, its URL released when it leaves. */
function ImageView({ image }: { readonly image: ImageReference }) {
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
			alt=""
			data-transcript-image={url === undefined ? "loading" : "loaded"}
			src={url}
			width={image.width ?? undefined}
			height={image.height ?? undefined}
		/>
	);
}
