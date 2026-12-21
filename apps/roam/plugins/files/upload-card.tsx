// One upload as a file card (`FileCard`, Max's spec) under the folder it goes to.

import { Button, FileCard, IconButton, Meter } from "@earendil-works/elanor-react";
import { CloseIcon, RefreshIcon, UploadFileIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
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
	const { id, name, size } = upload;
	const sent = state.kind === "sending" ? Math.min(state.sent, size) : 0;
	return (
		<FileCard.Root className={styles.card} data-files-upload-row={name} data-files-upload-state={state.kind}>
			<FileCard.Icon>
				<UploadFileIcon />
			</FileCard.Icon>
			<FileCard.Title className={styles.title}>{name}</FileCard.Title>
			<FileCard.Description
				className={state.kind === "failed" ? styles.error : state.kind === "asking" ? styles.question : undefined}
				role={state.kind === "failed" ? "alert" : undefined}
			>
				{state.kind === "failed"
					? state.error
					: state.kind === "asking"
						? t("replaceShort")
						: state.kind === "sending"
							? t("sentOf", sent, size)
							: t("size", size)}
			</FileCard.Description>
			<FileCard.Actions className={styles.actions}>
				{state.kind === "asking" ? (
					<Button
						aria-label={t("replaceFile", name)}
						className={styles.replace}
						data-files-replace=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => onReplace(id)}
					>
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
