// The Files pane's folder on a phone: one folder at a time as rows, in the pickers' look (`ChoiceRow`): "Upload here…"
// first (the device's file picker), the uploads into this folder as cards, then its entries (a folder with its ›, a
// link, a file), a tap opening each where it leads (`onOpen`: a folder a step, a file in the File pane), More while a
// page follows; loading, an empty folder and a failure (with Retry) as notes.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	DescriptionIcon,
	FolderIcon,
	LinkIcon,
	UploadFileIcon,
	useErrorText,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { FileEntry } from "./contract.ts";
import styles from "./files.module.css";
import type { Folders } from "./folders.ts";
import { messages } from "./messages.ts";
import { UploadCard } from "./upload-card.tsx";
import type { Uploads } from "./uploads.ts";

/** Folder `folder`'s rows (see the file's head). */
export function FilesRows({
	folder,
	folders,
	uploads,
	onOpen,
	onUpload,
}: {
	readonly folder: string;
	readonly folders: Folders;
	readonly uploads: Uploads;
	readonly onOpen: (entry: FileEntry) => void;
	readonly onUpload: (folder: string) => void;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const { listings, open, more, reload } = folders;
	useEffect(() => open(folder), [open, folder]);
	const listing = listings.get(folder);
	const sending = uploads.uploads.filter((upload) => upload.folder === folder);
	return (
		<Stack align="stretch" data-files-rows="" gap="xxSmall">
			<ChoiceList>
				<ChoiceRow
					data={{ "data-files-upload-here": folder }}
					Icon={UploadFileIcon}
					name={t("uploadHere")}
					onChoose={() => onUpload(folder)}
				/>
			</ChoiceList>
			{sending.length === 0 ? null : (
				<Stack align="stretch" data-files-uploads="" gap="xxSmall">
					{sending.map((upload) => {
						const state = uploads.states.get(upload.id);
						return state === undefined ? null : (
							<UploadCard
								key={upload.id}
								onCancel={uploads.cancel}
								onReplace={uploads.replace}
								onRetry={uploads.retry}
								state={state}
								upload={upload}
							/>
						);
					})}
				</Stack>
			)}
			{listing === undefined || listing.kind === "loading" ? (
				<Text className={styles.faded} data-files-loading="">
					{t("loading")}
				</Text>
			) : listing.kind === "failed" ? (
				<Stack className={styles.note} data-files-failed="" gap="xxSmall">
					<Text role="alert">{errorText(listing.error)}</Text>
					<div>
						<Button data-files-retry="" density="compact" hierarchy="secondary" onClick={() => reload(folder)}>
							{t("retry")}
						</Button>
					</div>
				</Stack>
			) : listing.entries.length === 0 ? (
				<Text className={styles.faded}>{t("empty")}</Text>
			) : (
				<ChoiceList>
					{listing.entries.map((entry) => (
						<ChoiceRow
							data={{ "data-files-entry": entry.name, "data-files-entry-kind": entry.kind }}
							end={entry.kind === "directory" ? <ChevronRightIcon /> : undefined}
							Icon={
								entry.kind === "directory" ? FolderIcon : entry.kind === "symlink" ? LinkIcon : DescriptionIcon
							}
							key={entry.path}
							name={entry.name}
							onChoose={() => onOpen(entry)}
						/>
					))}
					{listing.next === undefined ? null : (
						<ChoiceRow
							data={{ "data-files-more": folder }}
							disabled={listing.more}
							Icon={undefined}
							name={t(listing.more ? "loading" : "more")}
							onChoose={() => more(folder)}
						/>
					)}
				</ChoiceList>
			)}
		</Stack>
	);
}
