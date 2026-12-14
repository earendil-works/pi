// A file as a file card (`FileCard`, Max's spec): its name, its size, its viewers' tabs (when it has several) and
// Download in the header; below it the file itself in the card's media, drawn by the viewer chosen (`FileViewers`,
// `viewer-pick.ts`: the first at the start), whose status the card shows: its placeholder while loading, the
// viewer's text in place of the media when it fails. In the File pane (`pane`) the media starts whole; in place
// (`inline`) it is cut to the card's height with Show more. Download asks `Files.download` for its single-use address
// and lets the browser save it through a download link, only while the card that asked still shows: a card gone
// meanwhile saves nothing, and an address that fails (the file gone since) never navigates Pi away.

import { FileCard, IconButton, SegmentedControl, Text } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import {
	DescriptionIcon,
	DownloadIcon,
	useAction,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry } from "./contract.ts";
import { type FilePlace, FileViewers, type ViewedFile, type ViewerStatus } from "./contract.web.ts";
import styles from "./files.module.css";
import type { FilesAccess } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { useSizeText } from "./size.ts";
import { TEXT_VIEWER } from "./text-viewer.tsx";
import { viewersOf } from "./viewer-pick.ts";

/** File `entry` (resolved), read through `files`, shown at `place` (see the file's head). */
export function FileView({
	files,
	entry,
	place,
}: {
	readonly files: FilesAccess;
	readonly entry: FileEntry;
	readonly place: FilePlace;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const registered = useRegistry(FileViewers);
	const viewers = useMemo(() => viewersOf(entry.name, registered, TEXT_VIEWER), [entry.name, registered]);
	const [chosen, setChosen] = useState<string>();
	// `viewersOf` never answers none: the viewers listing the name, else the text viewer.
	const viewer = viewers.find((each) => each.viewer === chosen) ?? viewers[0]!;
	const file = useMemo(() => viewedFile(files, entry), [files, entry]);
	// The status of what is shown now: one reported for another viewer or file is no longer this one's.
	const shown = `${viewer.viewer}\n${entry.path}`;
	const [reported, setReported] = useState<{ readonly shown: string; readonly status: ViewerStatus }>();
	const status = reported?.shown === shown ? reported.status : LOADING;
	const onStatus = useCallback((next: ViewerStatus) => setReported({ shown, status: next }), [shown]);
	const formatSize = useSizeText();
	const action = useAction(files);
	// Whether the card still shows: a Download answered after it went saves nothing.
	const shownNow = useRef(true);
	useEffect(() => {
		shownNow.current = true;
		return () => {
			shownNow.current = false;
		};
	}, []);
	const download = () =>
		action.run(async (ctx: Context) => {
			const { url } = await files.download({ path: entry.path }, ctx);
			if (!shownNow.current) return;
			// A download link: the browser saves the answer and the page stays, whatever the address answers.
			const link = document.createElement("a");
			link.href = url;
			link.download = entry.name;
			link.click();
		});
	const { component: Viewer } = viewer;
	return (
		<div className={styles.file} data-files-file={entry.path} data-files-place={place}>
			<FileCard.Root
				className={styles.card}
				defaultExpanded={place === "pane"}
				status={status.kind === "shown" ? "loaded" : status.kind === "failed" ? "error" : "loading"}
			>
				<FileCard.Icon>
					<DescriptionIcon />
				</FileCard.Icon>
				<FileCard.Title>{entry.name}</FileCard.Title>
				<FileCard.Description>{formatSize(entry.size)}</FileCard.Description>
				<FileCard.Actions>
					{viewers.length < 2 ? null : (
						<SegmentedControl.Root
							aria-label={t("viewers")}
							density="compact"
							onValueChange={(picked) => {
								const [next] = picked;
								if (next !== undefined) setChosen(next);
							}}
							value={[viewer.viewer]}
						>
							{viewers.map((each) => (
								<SegmentedControl.Item data-files-viewer={each.viewer} key={each.viewer} value={each.viewer}>
									{text(each.title)}
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					)}
					<IconButton
						aria-label={t("downloadFile", entry.name)}
						data-files-download=""
						disabled={action.pending}
						onClick={download}
					>
						<DownloadIcon />
					</IconButton>
				</FileCard.Actions>
				<FileCard.Media
					data-files-shown={viewer.viewer}
					errorLabel={status.kind === "failed" ? status.text : undefined}
					showLessLabel={t("showLess")}
					showMoreLabel={t("showMore")}
				>
					<Viewer file={file} key={shown} onStatus={onStatus} place={place} />
				</FileCard.Media>
			</FileCard.Root>
			{action.error === undefined ? null : (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
		</div>
	);
}

const LOADING: ViewerStatus = { kind: "loading" };

/** File `entry` as its viewers read it, through `files`. */
function viewedFile(files: FilesAccess, entry: FileEntry): ViewedFile {
	const { name, path, size } = entry;
	return {
		name,
		path,
		size,
		text: async (ctx) => {
			const content = await files.read({ path }, ctx);
			return content.kind === "text" ? content.text : undefined;
		},
		url: async (lasts, ctx) => (await files.download({ path, lasts }, ctx)).url,
		page: async (ctx) => (await files.page({ path }, ctx)).url,
	};
}
