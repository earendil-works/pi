// A session row's status mark (target §20; its token `SessionMark` in `/v1/web`): `markOf`'s answer drawn as a dot,
// failed red with the summary's reason as its hint (on hover, keyboard focus and tap), unread blue, working as three
// pulsing dots, idle as an empty slot of the same width, so names line up. Each drawn mark is named by its status (a
// failure's by its reason too): an image, or a button where a reason shows.
// A stand-in until the design's status mark (ERNDL-1445): Elanor has no status dot, so the dots are drawn here with its
// tokens.

import { Popover } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { markOf, type SessionMarkProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./session-mark.module.css";

/** How long a pointer rests on a failed mark before its reason shows (Base UI's tooltip delay). */
const HINT_DELAY_MS = 600;

/** The mark: see the file's head (the component behind `SessionMark`'s token). */
export function SessionMarkView({ row }: SessionMarkProps) {
	const { t } = useMessages(messages);
	const status = markOf(row);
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
			// The summary's reason as the worker gave it (a short code or line, never a failure's detail).
			const reason = row.summary?.reason;
			return typeof reason === "string" ? (
				<FailedWhy reason={reason} label={t("markFailedWhy", reason)} />
			) : (
				<span aria-label={t("markFailed")} className={styles.slot} data-session-mark={status} role="img">
					<span className={`${styles.dot} ${styles.failed}`} />
				</span>
			);
		}
	}
}

/**
 * A failed mark with its reason: a button named by the status and the reason, showing the reason on hover, keyboard
 * focus and tap (an Elanor Popover, since a Tooltip ignores touch and a phone has no hover).
 */
function FailedWhy({ reason, label }: { readonly reason: string; readonly label: string }) {
	const [open, setOpen] = useState(false);
	return (
		<Popover.Root open={open} onOpenChange={setOpen}>
			<Popover.Trigger
				aria-label={label}
				className={`${styles.slot} ${styles.button}`}
				data-session-mark="failed"
				delay={HINT_DELAY_MS}
				// A hint opens on keyboard focus, not on the focus a press gives (the press toggles it).
				onBlur={() => setOpen(false)}
				// A tap shows the reason; it doesn't open the row the mark sits in.
				onClick={(event) => event.stopPropagation()}
				onFocus={(event) => {
					if (event.currentTarget.matches(":focus-visible")) setOpen(true);
				}}
				openOnHover
			>
				<span className={`${styles.dot} ${styles.failed}`} />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner side="top" sideOffset={4}>
					<Popover.Popup data-session-mark-reason finalFocus={false} initialFocus={false}>
						{reason}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
