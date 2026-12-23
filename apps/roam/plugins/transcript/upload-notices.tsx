// The composer's notices about a draft's files (Max's Composer spec, "Files"): failed uploads and files left out.
// Each × closes its notice; the failed chips stay negative.
// While a send waits on its files, an active information notice says so with how far they went.

import { Notice } from "@earendil-works/elanor-react";
import { useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useSyncExternalStore } from "react";
import type { UploadFailure } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { ATTACH_MAX, type DraftUploads } from "./uploads.ts";

/** The limit as people read it; asked for as it is shown: `uploads.ts` and this file import each other. */
const limit = () => `${ATTACH_MAX / (1024 * 1024)} MB`;

const NONE: readonly string[] = [];

/**
 * The notices about `uploads`; `focus` puts the focus back in the field after a ×; `retry` is the failures' Retry
 * (every failed upload again, or for held files a send again).
 */
export function UploadNotices({
	uploads,
	focus,
	retry,
}: {
	readonly uploads: DraftUploads;
	readonly focus: () => void;
	readonly retry: () => void;
}) {
	const { t } = useMessages(messages);
	const failure = useFailureText();
	const { failed, leftOut, stranded = NONE, unheld = NONE } = useSyncExternalStore(uploads.subscribe, uploads.notices);
	const waiting = useSyncExternalStore(uploads.subscribe, uploads.waiting);
	return (
		<>
			{waiting === undefined ? null : (
				<Notice.Root active data-upload-waiting="" live semantic="information">
					<Notice.Icon />
					<Notice.Title>{t("sendingOnce", waiting.files)}</Notice.Title>
					<Notice.Count>{t("share", waiting.size === 0 ? 0 : waiting.sent / waiting.size)}</Notice.Count>
				</Notice.Root>
			)}
			{unheld.length === 0 ? null : (
				<Notice.Root
					data-notice="warning"
					data-upload-unheld=""
					live
					onClose={() => {
						uploads.dismissUnheld();
						focus();
					}}
					semantic="warning"
				>
					<Notice.Icon />
					<Notice.Title>{t("uploadUnheld", unheld)}</Notice.Title>
					<Notice.Close aria-label={t("close")} />
				</Notice.Root>
			)}
			{stranded.length === 0 ? null : (
				<Notice.Root
					data-notice="warning"
					data-upload-stranded=""
					live
					onClose={() => {
						uploads.dismissStranded();
						focus();
					}}
					semantic="warning"
				>
					<Notice.Icon />
					<Notice.Title>{t("uploadStranded", stranded)}</Notice.Title>
					<Notice.Close aria-label={t("close")} />
				</Notice.Root>
			)}
			{leftOut.length === 0 ? null : (
				<Notice.Root
					data-notice="warning"
					data-upload-left-out=""
					live
					onClose={() => {
						uploads.dismissLeftOut();
						focus();
					}}
					semantic="warning"
				>
					<Notice.Icon />
					<Notice.Title>{t("leftOut", leftOut, limit())}</Notice.Title>
					<Notice.Close aria-label={t("close")} />
				</Notice.Root>
			)}
			{failed.length === 0 ? null : (
				<Notice.Root
					data-notice="negative"
					data-upload-failed=""
					live
					onClose={() => {
						uploads.dismissFailed();
						focus();
					}}
					semantic="negative"
				>
					<Notice.Icon />
					<Notice.Title>
						{t(
							"uploadsFailed",
							failed.map(({ name, why }) => failure(name, why)),
						)}
					</Notice.Title>
					<Notice.Actions>
						<Notice.Action data-upload-retry="" onClick={retry}>
							{t("retry")}
						</Notice.Action>
					</Notice.Actions>
					<Notice.Close aria-label={t("close")} />
				</Notice.Root>
			)}
		</>
	);
}

/**
 * A failed upload as one sentence (`UploadFailure`): its attaching plugin's message whole, else its text inside the
 * composer's own (`didntUpload`). One function per language, as `useMessageText`'s.
 */
export function useFailureText(): (name: string, why: UploadFailure) => string {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return useCallback(
		(name: string, why: UploadFailure) => (typeof why === "string" ? t("didntUpload", name, why) : text(why)),
		[t, text],
	);
}
