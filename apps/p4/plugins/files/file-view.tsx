// A file in the Files pane, as a file card (`FileCard`, Max's spec): its name, its size and Download in the header;
// below it the file itself in the card's media (the fade and Show more past its height). Media is read from the name
// (`file-type.ts`): a picture shows as an image, its bytes fetched once through a download address and shown from a
// blob URL released when the card leaves; a sound or a video plays in its element straight from a download address
// that lasts a day, as the element reads it in ranged requests, each seek one of its own (a page left open longer
// needs the card opened again). Any other file shows its text read-only in the code typeface, or, past what `read`
// answers as text, only the header and a line saying so. Download asks `Files.download` for its single-use address and
// lets the browser save it.

import { FileCard, IconButton, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, type Reference, withAbortSignal } from "@earendil-works/p4/v1";
import { DescriptionIcon, DownloadIcon, useAction, useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import type { FileEntry, Files } from "./contract.ts";
import { mediaOf } from "./file-type.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { formatSize } from "./size.ts";

/** File `entry` (resolved), read through `files` (see the file's head). */
export function FileView({ files, entry }: { readonly files: Reference<typeof Files>; readonly entry: FileEntry }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const loaded = useShown(files, entry);
	// A sound or video its element can't play (a format the browser lacks, its address expired), by its address.
	const [unplayable, setUnplayable] = useState<string>();
	const shown =
		(loaded.kind === "audio" || loaded.kind === "video") && loaded.url === unplayable ? UNPLAYABLE : loaded;
	const action = useAction();
	const download = () =>
		action.run(async (ctx: Context) => {
			const { url } = await files.download({ path: entry.path }, ctx);
			// An attachment: the browser saves it and stays on the page.
			window.location.assign(url);
		});
	return (
		<div className={styles.file} data-files-file={entry.path}>
			<FileCard.Root className={styles.card} status={statusOf(shown)}>
				<FileCard.Icon>
					<DescriptionIcon />
				</FileCard.Icon>
				<FileCard.Title>{entry.name}</FileCard.Title>
				<FileCard.Description>{formatSize(entry.size)}</FileCard.Description>
				<FileCard.Actions>
					<IconButton
						aria-label={t("downloadFile", entry.name)}
						data-files-download=""
						disabled={action.pending}
						onClick={download}
					>
						<DownloadIcon />
					</IconButton>
				</FileCard.Actions>
				{shown.kind === "download" ? null : (
					<FileCard.Media
						errorLabel={
							shown.kind === "failed"
								? errorText(shown.error)
								: shown.kind === "unloaded"
									? t("imageFailed")
									: shown.kind === "unplayable"
										? t("mediaFailed")
										: undefined
						}
						showLessLabel={t("showLess")}
						showMoreLabel={t("showMore")}
					>
						{shown.kind === "text" ? (
							<pre className={styles.text} data-files-text="">
								{shown.text}
							</pre>
						) : shown.kind === "image" ? (
							<img alt={entry.name} data-files-image="" src={shown.url} />
						) : shown.kind === "audio" ? (
							// biome-ignore lint/a11y/useMediaCaption: a file on a machine has no captions to give.
							<audio
								aria-label={entry.name}
								className={styles.audio}
								controls
								data-files-audio=""
								onError={() => setUnplayable(shown.url)}
								preload="metadata"
								src={shown.url}
							/>
						) : shown.kind === "video" ? (
							// biome-ignore lint/a11y/useMediaCaption: a file on a machine has no captions to give.
							<video
								aria-label={entry.name}
								className={styles.video}
								controls
								data-files-video=""
								onError={() => setUnplayable(shown.url)}
								playsInline
								preload="metadata"
								src={shown.url}
							/>
						) : null}
					</FileCard.Media>
				)}
			</FileCard.Root>
			{shown.kind === "download" ? (
				<Text className={styles.faded} data-files-too-large="">
					{t("tooLarge")}
				</Text>
			) : null}
			{action.error === undefined ? null : (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
		</div>
	);
}

/**
 * What the card shows of a file as it comes: its text, its picture (a blob URL), its sound or video (a download address
 * its element reads), only its header (`download`: a file past what `read` answers as text), a picture whose bytes the
 * route refused (`unloaded`), a sound or video its element can't play (`unplayable`), or a failed call.
 */
type Shown =
	| { readonly kind: "loading" }
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "image"; readonly url: string }
	| { readonly kind: "audio" | "video"; readonly url: string }
	| { readonly kind: "download" }
	| { readonly kind: "unloaded" }
	| { readonly kind: "unplayable" }
	| { readonly kind: "failed"; readonly error: unknown };

/** The card's status for what it shows: its placeholder while loading, its error label for a failure. */
function statusOf(shown: Shown): "loading" | "loaded" | "error" {
	if (shown.kind === "loading") return "loading";
	return shown.kind === "failed" || shown.kind === "unloaded" || shown.kind === "unplayable" ? "error" : "loaded";
}

/**
 * What the card shows of `entry` through `files`, loaded once per path (an answer for another path dropped); a picture's
 * blob URL lives until the path changes or the card leaves.
 */
function useShown(files: Reference<typeof Files>, entry: FileEntry): Shown {
	const { path, name } = entry;
	const [shown, setShown] = useState<{ readonly path: string; readonly shown: Shown }>();
	useEffect(() => {
		const aborted = new AbortController();
		const ctx = withAbortSignal(aborted.signal, BACKGROUND_CONTEXT);
		const media = mediaOf(name);
		let made: string | undefined;
		const loaded: Promise<Shown> =
			media === undefined
				? files.read({ path }, ctx).then((content) => (content.kind === "text" ? content : DOWNLOAD))
				: media.kind === "image"
					? pictureOf(files, path, ctx, aborted.signal).then((picture) => {
							// Made only while the card still wants it: a URL made after the cleanup would never be released.
							if (picture === undefined || aborted.signal.aborted) return UNLOADED;
							made = URL.createObjectURL(picture);
							return { kind: "image", url: made };
						})
					: files.download({ path, lasts: "day" }, ctx).then(({ url }) => ({ kind: media.kind, url }));
		loaded.then(
			(value) => aborted.signal.aborted || setShown({ path, shown: value }),
			(error: unknown) => aborted.signal.aborted || setShown({ path, shown: { kind: "failed", error } }),
		);
		return () => {
			aborted.abort();
			if (made !== undefined) URL.revokeObjectURL(made);
		};
	}, [files, path, name]);
	return shown?.path === path ? shown.shown : LOADING;
}

/**
 * Picture `path`'s bytes (typed by the route), through its single-use download address; `undefined` when the route
 * answers otherwise than with the file (its sign-in used up or refused, the file gone).
 */
async function pictureOf(
	files: Reference<typeof Files>,
	path: string,
	ctx: Context,
	signal: AbortSignal,
): Promise<Blob | undefined> {
	const { url } = await files.download({ path }, ctx);
	const response = await fetch(url, { signal });
	return response.ok ? await response.blob() : undefined;
}

const LOADING = { kind: "loading" } as const;

const DOWNLOAD = { kind: "download" } as const;

const UNLOADED = { kind: "unloaded" } as const;

const UNPLAYABLE = { kind: "unplayable" } as const;
