// A file in the Files pane, as a file card (`FileCard`, Max's spec): its name, its size and Download in the header;
// below it the text read-only in the code typeface (the card's media: the fade and Show more past its height), or,
// for a file past what `read` answers as text, only the header and a line saying so. Download asks `Files.download`
// for its single-use address and lets the browser save it.

import { FileCard, IconButton, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, type Reference, withAbortSignal } from "@earendil-works/p4/v1";
import { DescriptionIcon, DownloadIcon, useAction, useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import type { FileContent, FileEntry, Files } from "./contract.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import { formatSize } from "./size.ts";

/** File `entry` (resolved), read through `files` (see the file's head). */
export function FileView({ files, entry }: { readonly files: Reference<typeof Files>; readonly entry: FileEntry }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const content = useContent(files, entry.path);
	const action = useAction();
	const download = () =>
		action.run(async (ctx: Context) => {
			const { url } = await files.download({ path: entry.path }, ctx);
			// An attachment: the browser saves it and stays on the page.
			window.location.assign(url);
		});
	const text = content.kind === "done" && content.value.kind === "text" ? content.value.text : undefined;
	return (
		<div className={styles.file} data-files-file={entry.path}>
			<FileCard.Root
				className={styles.card}
				status={content.kind === "loading" ? "loading" : content.kind === "failed" ? "error" : "loaded"}
			>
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
				{text !== undefined || content.kind !== "done" ? (
					<FileCard.Media
						errorLabel={content.kind === "failed" ? errorText(content.error) : undefined}
						showLessLabel={t("showLess")}
						showMoreLabel={t("showMore")}
					>
						{text === undefined ? null : (
							<pre className={styles.text} data-files-text="">
								{text}
							</pre>
						)}
					</FileCard.Media>
				) : null}
			</FileCard.Root>
			{content.kind === "done" && content.value.kind === "download" ? (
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

/** A file's content as the view waits for it. */
type Content =
	| { readonly kind: "loading" }
	| { readonly kind: "done"; readonly value: FileContent }
	| { readonly kind: "failed"; readonly error: unknown };

/** File `path`'s content through `files`, read once per path (an answer for another path dropped). */
function useContent(files: Reference<typeof Files>, path: string): Content {
	const [content, setContent] = useState<{ readonly path: string; readonly content: Content }>();
	useEffect(() => {
		const aborted = new AbortController();
		files.read({ path }, withAbortSignal(aborted.signal, BACKGROUND_CONTEXT)).then(
			(value) => aborted.signal.aborted || setContent({ path, content: { kind: "done", value } }),
			(error: unknown) => aborted.signal.aborted || setContent({ path, content: { kind: "failed", error } }),
		);
		return () => aborted.abort();
	}, [files, path]);
	return content?.path === path ? content.content : LOADING;
}

const LOADING = { kind: "loading" } as const;
