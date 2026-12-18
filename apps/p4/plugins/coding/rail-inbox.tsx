// The Inbox row and the compact sidebar's icon share the frame's Inbox and current page.

import { InboxIcon, namedContext, useMessages } from "@earendil-works/p4/v1/web";
import { useContext } from "react";
import { RailDisplay } from "./app-frame.tsx";
import shell from "./coding.module.css";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import styles from "./rail.module.css";

type RailInboxEntry = {
	readonly count: number | undefined;
	readonly open: () => void;
	readonly current: boolean;
	readonly narrow: boolean;
};

const RailInbox = namedContext<RailInboxEntry | undefined>(codingPlugin.id("rail-inbox"), undefined);
export const RailInboxProvider = RailInbox.Provider;

/** Keep the exact count in the accessible name even when the visible badge overflows. */
export function useRailInbox() {
	const inbox = useContext(RailInbox);
	const { t, locale } = useMessages(messages);
	if (inbox === undefined) return undefined;
	const { count } = inbox;
	const number = count === undefined ? undefined : new Intl.NumberFormat(locale).format(count);
	return {
		...inbox,
		name: t("inbox"),
		label: number === undefined ? t("inbox") : t("inboxCount", number, count === 1),
		badge:
			count !== undefined && count > 0 ? (
				<span aria-hidden="true" className={shell.inboxBadge} data-coding-inbox-badge={count}>
					{count > 99 ? t("inboxBadgeOverflow") : number}
				</span>
			) : null,
	};
}

/** The rail stays mounted while collapsed. Only the compact icon is needed then. */
export function InboxSection() {
	const display = useContext(RailDisplay);
	const inbox = useRailInbox();
	if (inbox === undefined || (!inbox.narrow && display === "hidden")) return null;
	return (
		<button
			aria-current={inbox.current ? "page" : undefined}
			aria-label={inbox.label}
			className={`${styles.plainRow} ${styles.inboxRow}`}
			data-coding-inbox-entry=""
			data-narrow={inbox.narrow ? "" : undefined}
			onClick={inbox.open}
			type="button"
		>
			<InboxIcon />
			<span className={styles.name}>{inbox.name}</span>
			{inbox.badge}
		</button>
	);
}
