// STAND-IN for Elanor's Notice (replaced by Elanor's component once it has one; ERNDL-1475), p3's composer notice
// (Ramiz's, `apps/p3/plugins/transcript/composer.tsx` at e992b7fa3) in the one place p4 keeps its stand-ins: what a
// reader needs to understand or act on, the composer's above its field (a refused send or pick, the draft not saved)
// and the transcript's in its rows (a run that ended without an answer, a failed answer).

import { announce, Button, IconButton } from "@earendil-works/elanor-react";
import { CloseIcon, ErrorIcon, useMessages, WarningIcon } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";
import { messages } from "../messages.ts";
import styles from "./stand-ins.module.css";

/**
 * A notice (see the file's head): an event (the composer's refused send or pick) is negative, an alert, with a ×; a
 * failure (a row's: a run that ended without an answer, a failed answer) is negative with its detail and the way out
 * when there is one (`action`: Pick a model), never an alert
 * nor closed (rows mount and unmount as the reader scrolls: an alert would be announced each time); a state (the draft
 * not saved) is a warning without a ×, announced politely, and stays while the state holds.
 */
export type NoticeOf =
	| { readonly kind: "event"; readonly text: string; readonly onClose: () => void }
	| {
			readonly kind: "failure";
			readonly text: string;
			readonly detail: string | undefined;
			readonly action?: { readonly label: string; readonly onPress: () => void } | undefined;
	  }
	| { readonly kind: "state"; readonly text: string };

/** One notice (see `NoticeOf`). */
export function Notice({ notice }: { readonly notice: NoticeOf }) {
	const { t } = useMessages(messages);
	const element = useRef<HTMLDivElement>(null);
	const { kind, text } = notice;
	useEffect(() => {
		// Most screen readers skip a live region that mounts with its text, so the state is announced after it renders.
		if (kind === "state" && element.current !== null) announce(text, element.current, "polite");
	}, [kind, text]);
	return (
		<div
			className={styles.notice}
			data-notice={kind === "state" ? "warning" : "negative"}
			ref={element}
			role={kind === "event" ? "alert" : undefined}
		>
			{kind === "state" ? (
				<WarningIcon className={styles.noticeIcon} />
			) : (
				<ErrorIcon className={styles.noticeIcon} />
			)}
			<span className={styles.noticeText}>
				{text}
				{notice.kind === "failure" && notice.detail !== undefined ? (
					<span className={styles.noticeDetail}>{notice.detail}</span>
				) : null}
			</span>
			{notice.kind === "failure" && notice.action !== undefined ? (
				<Button
					className={styles.noticeAction}
					data-notice-action=""
					density="compact"
					hierarchy="secondary"
					onClick={notice.action.onPress}
				>
					{notice.action.label}
				</Button>
			) : null}
			{notice.kind === "event" ? (
				<IconButton aria-label={t("close")} className={styles.noticeClose} onClick={notice.onClose}>
					<CloseIcon />
				</IconButton>
			) : null}
		</div>
	);
}
