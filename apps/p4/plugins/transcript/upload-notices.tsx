// The composer's notices about a draft's files (Max's Composer spec, "Files"): uploads that failed, a negative notice
// with Retry (every failed one again) and a ×, "crash.log didn't upload: connection lost."; files left out (over
// `ATTACH_MAX`), one warning for all of them with a ×, "2 files weren't attached: big.zip is larger than 25 MB, and …".
// After a send that couldn't go, uploads still under way that the code before a reload of the plugin started, a
// warning with a ×: send once they landed, or remove them. Each × closes its notice; the failed chips stay negative.

import { Notice } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useSyncExternalStore } from "react";
import { messages } from "./messages.ts";
import { ATTACH_MAX, type DraftUploads } from "./uploads.ts";

/** The limit as people read it. */
const LIMIT = `${ATTACH_MAX / (1024 * 1024)} MB`;

const NONE: readonly string[] = [];

/** The notices about `uploads`; `focus` puts the focus back in the field after a ×. */
export function UploadNotices({ uploads, focus }: { readonly uploads: DraftUploads; readonly focus: () => void }) {
	const { t } = useMessages(messages);
	const { failed, leftOut, stranded = NONE } = useSyncExternalStore(uploads.subscribe, uploads.notices);
	return (
		<>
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
					<Notice.Title>{t("leftOut", leftOut, LIMIT)}</Notice.Title>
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
					<Notice.Title>{t("didntUpload", failed)}</Notice.Title>
					<Notice.Actions>
						<Notice.Action data-upload-retry="" onClick={uploads.retry}>
							{t("retry")}
						</Notice.Action>
					</Notice.Actions>
					<Notice.Close aria-label={t("close")} />
				</Notice.Root>
			)}
		</>
	);
}
