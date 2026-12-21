// The row of a `generate_images` call (target §18, "Tool cards"): each image it wrote as an item card (Elanor's
// `FileCard`, as a shown thing's): an image's icon, its file as the transcript's path chip (a press opens it beside the
// conversation, as an answer's path does) and "Generated". The images are its subject's (a settled script's call keeps
// only that), else its answer's (the call's output: `Generated` as JSON, its images' data left out).

import { FileCard, Stack } from "@earendil-works/elanor-react";
import { type JsonValue, lastName } from "@earendil-works/pi-roam/v1";
import { ImageIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ItemCall, PathChip } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./images-card.module.css";
import { messages } from "./messages.ts";

/** A generation's row: its images' cards, one below the other; nothing for one that wrote none. */
export function GeneratedImages({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	const images = imagesOf(call);
	if (images.length === 0) return null;
	return (
		<Stack align="stretch" gap="xxSmall">
			{images.map((path) => (
				<FileCard.Root className={styles.card} data-model-tools-image={path} key={path}>
					<FileCard.Icon>
						<ImageIcon />
					</FileCard.Icon>
					<FileCard.Title>
						<PathChip label={lastName(path)} path={path} />
					</FileCard.Title>
					<FileCard.Description>{t("itemGenerated")}</FileCard.Description>
				</FileCard.Root>
			))}
		</Stack>
	);
}

/** The paths of the images a call wrote: its subject's, else its answer's (see the file's head). */
function imagesOf(call: ItemCall): readonly string[] {
	const kept = call.subject?.images;
	if (kept !== undefined) return pathsOf(kept);
	if (call.output === undefined || call.output === "") return [];
	try {
		// The call's own answer as text: data, checked.
		const answer: unknown = JSON.parse(call.output);
		return answer !== null && typeof answer === "object" && "images" in answer
			? pathsOf(answer.images as JsonValue)
			: [];
	} catch {
		return [];
	}
}

/** The `path` of each `{ path }` in `images` (stored data: checked). */
function pathsOf(images: JsonValue | undefined): readonly string[] {
	if (!Array.isArray(images)) return [];
	return images.flatMap((image) =>
		image !== null && typeof image === "object" && !Array.isArray(image) && typeof image.path === "string"
			? [image.path]
			: [],
	);
}
