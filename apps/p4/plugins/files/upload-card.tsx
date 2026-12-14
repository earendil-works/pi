// One upload as a file card (`FileCard`, Max's spec) under the folder it goes to: its name, its size, and a progress bar
// while it is sent; asking first when the name is there already ("Replace?", Replace or ×); its failure in place of
// the size with Retry and ×. × cancels it at any step (a failed one: dismisses it).

import { Button, FileCard, IconButton, Meter } from "@earendil-works/elanor-react";
import { CloseIcon, RefreshIcon, UploadFileIcon, useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import { useSizeText } from "./size.ts";
import styles from "./upload-card.module.css";
import type { Upload, UploadState } from "./uploads.ts";

/** What an upload's card does. */
export type UploadActions = {
	readonly onReplace: (id: number) => void;
	readonly onRetry: (id: number) => void;
	readonly onCancel: (id: number) => void;
};

/** One upload's card (see the file's head). */
export function UploadCard({
	upload,
	state,
	onReplace,
	onRetry,
	onCancel,
}: { readonly upload: Upload; readonly state: UploadState } & UploadActions) {
	const { t } = useMessages(messages);
	const formatSize = useSizeText();
	const { id, name, size } = upload;
	const sent = state.kind === "sending" ? Math.min(state.sent, size) : 0;
	return (
		<FileCard.Root className={styles.card} data-files-upload-row={name} data-files-upload-state={state.kind}>
			<FileCard.Icon>
				<UploadFileIcon />
			</FileCard.Icon>
			<FileCard.Title>{name}</FileCard.Title>
			<FileCard.Description
				className={state.kind === "failed" ? styles.error : undefined}
				role={state.kind === "failed" ? "alert" : undefined}
			>
				{state.kind === "failed"
					? state.error
					: state.kind === "asking"
						? t("replaceShort")
						: state.kind === "sending"
							? t("sentOf", formatSize(sent), formatSize(size))
							: formatSize(size)}
			</FileCard.Description>
			<FileCard.Actions>
				{state.kind === "asking" ? (
					<Button data-files-replace="" density="compact" hierarchy="secondary" onClick={() => onReplace(id)}>
						{t("replaceYes")}
					</Button>
				) : null}
				{state.kind === "failed" ? (
					<IconButton aria-label={t("retryUpload", name)} data-files-retry="" onClick={() => onRetry(id)}>
						<RefreshIcon />
					</IconButton>
				) : null}
				<IconButton
					aria-label={t(state.kind === "failed" ? "dismissUpload" : "cancelUpload", name)}
					data-files-cancel=""
					onClick={() => onCancel(id)}
				>
					<CloseIcon />
				</IconButton>
			</FileCard.Actions>
			{state.kind === "sending" ? (
				<Meter.Root
					aria-label={t("uploadProgress", name)}
					className={styles.progress}
					max={Math.max(size, 1)}
					value={sent}
				>
					<Meter.Track>
						<Meter.Indicator />
					</Meter.Track>
				</Meter.Root>
			) : null}
		</FileCard.Root>
	);
}
