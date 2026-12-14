// `AttachDrop` (contract.web.ts): a conversation's view as a drop zone for files, Max's Composer spec "Files dragged
// over the view". While files (not text, not a tab) are dragged over it and its composer can attach (its handle's
// `attach`), a scrim covers it with a dashed outline in the information colour, an upload icon and "Drop files to
// attach", fading in and out; a drop hands the files to the composer, at its caret. A drop on the composer's field is
// Elanor's own (it takes it first and marks it taken). The scrim takes no pointer: the drag's events reach what is
// under it, and leaving the view is a leave whose next element is outside it.

import { UploadFileIcon, useMessages } from "@earendil-works/p4/v1/web";
import { type DragEvent, useState } from "react";
import styles from "./attach-drop.module.css";
import type { AttachDropProps } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** The drop zone (see the file's head). */
export function AttachDropZone({ to, children }: AttachDropProps) {
	const { t } = useMessages(messages);
	const [over, setOver] = useState(false);
	const takes = (event: DragEvent) => event.dataTransfer.types.includes("Files") && to.current?.attach !== undefined;
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a drop zone for the pointer; Attach is the keyboard's way.
		<div
			className={styles.zone}
			data-attach-drop=""
			onDragLeave={(event) => {
				// Leaving the zone itself, not crossing its children.
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
			}}
			onDragOver={(event) => {
				// The composer no longer attaching mid-drag (its attach part gone): the scrim goes too.
				if (!takes(event)) {
					setOver(false);
					return;
				}
				event.preventDefault();
				event.dataTransfer.dropEffect = "copy";
				setOver(true);
			}}
			onDrop={(event) => {
				setOver(false);
				if (event.defaultPrevented || !takes(event)) return;
				event.preventDefault();
				to.current?.attach?.([...event.dataTransfer.files]);
			}}
		>
			{children}
			<div aria-hidden="true" className={styles.scrim} data-attach-drop-scrim="" data-shown={over ? "" : undefined}>
				<div className={styles.outline}>
					<UploadFileIcon />
					<span>{t("dropFiles")}</span>
				</div>
			</div>
		</div>
	);
}
