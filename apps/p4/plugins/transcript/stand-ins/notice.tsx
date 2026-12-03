// STAND-IN for Elanor's Notice (replaced by Elanor's component once it has one; ERNDL-1475), p3's composer notice
// (Ramiz's, `apps/p3/plugins/transcript/composer.tsx` at e992b7fa3) in the one place p4 keeps its stand-ins: what a
// reader needs to understand or act on, the composer's above its field (a refused send or pick, the draft not saved)
// and the transcript's in its rows (a run that ended without an answer, a failed answer).

import { announce, IconButton } from "@earendil-works/elanor-react";
import { CloseIcon, ErrorIcon, useMessages, WarningIcon } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";
import { messages } from "../messages.ts";
import styles from "./stand-ins.module.css";

/**
 * A notice (see the file's head): an event (a refused send, a run that ended without an answer) is negative, with a ×
 * where it can be dismissed (`onClose`) and a `detail` line where it has one; a state (the draft not saved) is a
 * warning without a × and stays while the state holds.
 */
export type NoticeOf =
	| {
			readonly kind: "event";
			readonly text: string;
			readonly detail?: string | undefined;
			readonly onClose?: (() => void) | undefined;
	  }
	| { readonly kind: "state"; readonly text: string };

/** One notice: an event is an alert, announced at once; a state is announced politely after it renders. */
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
			data-notice={notice.kind === "event" ? "negative" : "warning"}
			ref={element}
			role={notice.kind === "event" ? "alert" : undefined}
		>
			{notice.kind === "event" ? (
				<ErrorIcon className={styles.noticeIcon} />
			) : (
				<WarningIcon className={styles.noticeIcon} />
			)}
			<span className={styles.noticeText}>
				{text}
				{notice.kind === "event" && notice.detail !== undefined ? (
					<span className={styles.noticeDetail}>{notice.detail}</span>
				) : null}
			</span>
			{notice.kind === "event" && notice.onClose !== undefined ? (
				<IconButton aria-label={t("close")} className={styles.noticeClose} onClick={notice.onClose}>
					<CloseIcon />
				</IconButton>
			) : null}
		</div>
	);
}
