// The sound and video viewers: a sound or a video (`file-type.ts`) plays in its element straight from a download
// address that lasts a day, as the element reads it in ranged requests, each seek one of its own (a page left open
// longer needs the file opened again); the page CSP's `media-src 'self'` (`server.ts`) lets it load. Its player shows
// once the address is known (a phone may read nothing before a press). One the element can't play (a format the
// browser lacks, its address expired) says so.

import type { Context } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { FileViewer, FileViewerProps, ViewedFile } from "./contract.web.ts";
import { mediaExtensions } from "./file-type.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { type Loaded, useViewerLoad } from "./viewer-load.ts";

/** The sound viewer. */
export const SOUND_VIEWER: FileViewer = {
	viewer: "pi.files.sound",
	title: messages.message("viewerSound"),
	extensions: mediaExtensions("audio"),
	holds: "bytes",
	component: SoundViewer,
};

/** The video viewer. */
export const VIDEO_VIEWER: FileViewer = {
	viewer: "pi.files.video",
	title: messages.message("viewerVideo"),
	extensions: mediaExtensions("video"),
	holds: "bytes",
	component: VideoViewer,
};

/** Sound `file` in its player. */
function SoundViewer({ file, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const url = usePlayable(file, onStatus);
	if (url === undefined) return null;
	return (
		// biome-ignore lint/a11y/useMediaCaption: a file on a machine has no captions to give.
		<audio
			aria-label={file.name}
			className={styles.audio}
			controls
			data-files-audio=""
			onError={() => onStatus({ kind: "failed", text: t("mediaFailed") })}
			preload="metadata"
			src={url}
		/>
	);
}

/** Video `file` in its player. */
function VideoViewer({ file, onStatus }: FileViewerProps) {
	const { t } = useMessages(messages);
	const url = usePlayable(file, onStatus);
	if (url === undefined) return null;
	return (
		// biome-ignore lint/a11y/useMediaCaption: a file on a machine has no captions to give.
		<video
			aria-label={file.name}
			className={styles.video}
			controls
			data-files-video=""
			onError={() => onStatus({ kind: "failed", text: t("mediaFailed") })}
			playsInline
			preload="metadata"
			src={url}
		/>
	);
}

/** The address `file` plays from once known, its player shown then. */
function usePlayable(file: ViewedFile, onStatus: FileViewerProps["onStatus"]): string | undefined {
	const url = useViewerLoad(file, addressOf, onStatus);
	useEffect(() => {
		if (url !== undefined) onStatus({ kind: "shown" });
	}, [url, onStatus]);
	return url;
}

/** The address `file` plays from: every request within a day. */
async function addressOf(file: ViewedFile, ctx: Context): Promise<Loaded<string>> {
	return { value: await file.url("day", ctx) };
}
