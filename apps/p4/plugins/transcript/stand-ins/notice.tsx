// STAND-IN for Elanor's Notice (replaced by Elanor's component once it has one). What a reader needs to understand or
// act on: a refused send's reason above the composer's field, a run that ended without an answer. Elanor's text with a
// warning icon, and a close button where it can be dismissed.

import { IconButton } from "@earendil-works/elanor-react";
import { CloseIcon, ErrorIcon } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import styles from "./stand-ins.module.css";

/** A notice: its text and detail, and `onClose` (with its label) where it can be dismissed. */
export function Notice(props: {
	readonly children: ReactNode;
	readonly detail?: string;
	readonly onClose?: () => void;
	readonly closeLabel?: string;
}) {
	return (
		<output className={styles.notice} data-transcript-notice="">
			<span className={styles.noticeIcon} aria-hidden="true">
				<ErrorIcon />
			</span>
			<span className={styles.noticeText}>
				{props.children}
				{props.detail === undefined ? null : <span className={styles.noticeDetail}>{props.detail}</span>}
			</span>
			{props.onClose === undefined ? null : (
				<IconButton aria-label={props.closeLabel} hierarchy="tertiary" density="compact" onClick={props.onClose}>
					<CloseIcon />
				</IconButton>
			)}
		</output>
	);
}
