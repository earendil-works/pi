// `AttachDrop` (contract.web.ts): a conversation's view as a drop zone for files and mentions, Max's Composer spec
// "Files dragged over the view". While files (not text, not a tab) are dragged over it and its composer can attach
// (its handle's `attach`), a scrim covers it with a dashed outline in the information colour, an upload icon and "Drop
// files to attach", fading in and out; a drop hands the files to the composer, at its caret. A drop of files on the
// composer's field is Elanor's own (it takes it first and marks it taken). Mentions dragged from a part of this page's
// origin (`dragMentions`: a file's row in the Files pane, of any mention type) show "Drop to mention" the same way and
// go in as chips at the composer's caret (`ComposerHandle.insert`), also when dropped on the field: the zone takes
// their drop while it is captured, before Elanor's field would insert the drag's text there. Mentions it can't read at
// the drop (dragged from another origin: another Pi's) are left to what is under the pointer: the field inserts the
// drag's text. The scrim takes no pointer: the drag's events reach what is under it, and leaving the view is a leave
// whose next element is outside it.

import type { JsonValue } from "@earendil-works/p4/v1";
import type { MentionPart } from "@earendil-works/p4/v1/mentions";
import { LinkIcon, UploadFileIcon, useMessages } from "@earendil-works/p4/v1/web";
import { carriesMentions, droppedMentions, type MentionChip } from "@earendil-works/p4/v1/web/mentions";
import { type DragEvent, useState } from "react";
import styles from "./attach-drop.module.css";
import type { AttachDropProps, ComposerHandle, ComposerSegment } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** What is dragged over the zone that it takes: files to attach, or mentions to insert. */
type Taken = "files" | "mentions";

/** The drop zone (see the file's head). */
export function AttachDropZone({ to, children }: AttachDropProps) {
	const { t } = useMessages(messages);
	// What is dragged over the zone (`undefined`: nothing it takes).
	const [over, setOver] = useState<Taken>();
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a drop zone for the pointer; Attach and `@` are the keyboard's ways.
		<div
			className={styles.zone}
			data-attach-drop=""
			onDragLeave={(event) => {
				// Leaving the zone itself, not crossing its children.
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(undefined);
			}}
			onDragOver={(event) => {
				// The composer no longer attaching mid-drag (its attach part gone, or no composer): the scrim goes too.
				const taken = takes(event, to.current);
				setOver(taken);
				if (taken === undefined) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = "copy";
			}}
			onDropCapture={(event) => {
				const composer = to.current;
				const mentions = composer === null ? undefined : droppedMentions(event.dataTransfer)?.mentions;
				if (mentions === undefined) return;
				// Taken before Elanor's field, whose own drop would insert the drag's text.
				event.preventDefault();
				event.stopPropagation();
				setOver(undefined);
				composer?.insert(chipsOf(mentions));
			}}
			onDrop={(event) => {
				setOver(undefined);
				if (event.defaultPrevented || takes(event, to.current) !== "files") return;
				event.preventDefault();
				to.current?.attach?.([...event.dataTransfer.files]);
			}}
		>
			{children}
			<div
				aria-hidden="true"
				className={styles.scrim}
				data-attach-drop-scrim={over ?? ""}
				data-shown={over === undefined ? undefined : ""}
			>
				<div className={styles.outline}>
					{over === "mentions" ? <LinkIcon /> : <UploadFileIcon />}
					<span>{t(over === "mentions" ? "dropMentions" : "dropFiles")}</span>
				</div>
			</div>
		</div>
	);
}

/** What the zone takes of the drag `event` for composer `composer`: mentions first, then files the composer attaches. */
function takes(event: DragEvent, composer: ComposerHandle | null): Taken | undefined {
	if (composer === null) return undefined;
	if (carriesMentions(event.dataTransfer)) return "mentions";
	return event.dataTransfer.types.includes("Files") && composer.attach !== undefined ? "files" : undefined;
}

/** Dropped mentions as the composer's chips, in their order, a space between them. */
function chipsOf(mentions: readonly MentionPart[]): readonly ComposerSegment[] {
	return mentions.flatMap((mention, at) => {
		// A dropped mention was parsed from JSON text (`droppedMentions`), so its subject is a JSON value; the wire's part says
		// `unknown` (a stored schema left as it is).
		const chip: MentionChip = { ...mention, subject: mention.subject as JsonValue, id: crypto.randomUUID() };
		return at === 0 ? [chip] : [" ", chip];
	});
}
