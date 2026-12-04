// The pictures sent with a message, above its text, as every transcript shows them (Elanor's `ImageGrid`): offered to
// other plugins as the `MessagePictures` component of `contract.web.tsx`.

import { ImageGrid } from "@earendil-works/elanor-react";
import type { UserMessage } from "@earendil-works/p3/v1/web";
import { useMessages } from "@earendil-works/p3/v1/web";
import { imageSize } from "./image-size.ts";
import { messages } from "./messages.ts";

/** A picture sent with a message (pi-ai's `ImageContent`: inline base64 data and its type). */
export type MessageImage = Extract<Exclude<UserMessage["content"], string>[number], { readonly type: "image" }>;

/** How many pictures the grid shows; the last of them says how many more there are. */
const SHOWN = 4;

/** What `MessagePictures` is placed with: the pictures, in the order they were sent. */
export type MessagePicturesProps = { readonly images: readonly MessageImage[] };

/**
 * A message's pictures above its text, as cropped thumbnails (Elanor's `ImageGrid`; owner, D1): one at its own shape,
 * several as squares, at most four. Not pressable: the full-screen viewer a press opens is Elanor's ImageViewer, not
 * built yet (ERNDL-1237; owner, D2).
 */
export function PictureGrid(props: MessagePicturesProps) {
	const { t } = useMessages(messages);
	const { images } = props;
	const rest = images.length - SHOWN;
	// Several pictures are squares sized by the grid; only a lone one shows its own shape and needs its size.
	const size = images.length === 1 && images[0] !== undefined ? imageSize(images[0]) : undefined;
	return (
		<ImageGrid.Root>
			{images.slice(0, SHOWN).map((image, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a message's pictures never move; their places are their keys.
				<ImageGrid.Item key={index} render={<div />}>
					<ImageGrid.Image
						alt={t("imageOf", index + 1, images.length)}
						height={size?.height}
						loading="lazy"
						src={`data:${image.mimeType};base64,${image.data}`}
						width={size?.width}
					/>
					{index === SHOWN - 1 && rest > 0 ? (
						<ImageGrid.Overlay>{t("morePictures", rest)}</ImageGrid.Overlay>
					) : null}
				</ImageGrid.Item>
			))}
		</ImageGrid.Root>
	);
}
