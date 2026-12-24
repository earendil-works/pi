// A status mark (target §20; its token `SessionMark` in `/v1/web/sessions`): a session row's status drawn as a dot.
// Idle is an empty slot of the same width, so names line up. Nothing in it is interactive, so a row may be one button
// or link with the mark inside: a phone, which has no hover, reads a failure's reason in the session itself.
// A stand-in until the design's status mark: Elanor has no status dot, so the dots are drawn here with its tokens.

import { Tooltip } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SessionMarkProps } from "./contract.web.ts";
import { useFailureWords } from "./failure-words.ts";
import { messages } from "./messages.ts";
import styles from "./session-mark.module.css";

/** How long a pointer rests on a failed mark before its reason shows. */
const HINT_DELAY_MS = 300;

/** The mark: see the file's head (the component behind `SessionMark`'s token). */
export function SessionMarkView({ status, reason }: SessionMarkProps) {
	const { t } = useMessages(messages);
	const why = useFailureWords(reason === undefined ? undefined : { reason }) ?? reason;
	switch (status) {
		case "idle":
			return <span aria-hidden className={styles.slot} data-session-mark={status} />;
		case "unread":
			return (
				<span aria-label={t("markUnread")} className={styles.slot} data-session-mark={status} role="img">
					<span className={`${styles.dot} ${styles.unread}`} />
				</span>
			);
		case "working":
			return (
				<span aria-label={t("markWorking")} className={styles.slot} data-session-mark={status} role="img">
					<span className={styles.working}>
						<span className={styles.pulse} />
						<span className={styles.pulse} />
						<span className={styles.pulse} />
					</span>
				</span>
			);
		case "failed": {
			const mark = (
				<span
					aria-label={why === undefined ? t("markFailed") : t("markFailedWhy", why)}
					className={styles.slot}
					data-session-mark={status}
					role="img"
				>
					<span className={`${styles.dot} ${styles.failed}`} />
				</span>
			);
			return why === undefined ? (
				mark
			) : (
				<Tooltip.Root>
					<Tooltip.Trigger delay={HINT_DELAY_MS} render={mark} />
					<Tooltip.Portal>
						<Tooltip.Positioner side="top">
							<Tooltip.Popup data-session-mark-reason>{why}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			);
		}
	}
}
