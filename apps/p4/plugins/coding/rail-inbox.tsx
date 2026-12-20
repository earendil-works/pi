// Inbox sits below Search in the rail. Open inbox in Cmd+K opens it while the Inbox isn't shown already.

import { Button } from "@earendil-works/elanor-react";
import type { FacetSelf } from "@earendil-works/p4/v1";
import { type Command, command, InboxIcon, namedContext, useCommand, useMessages } from "@earendil-works/p4/v1/web";
import { useContext, useMemo } from "react";
import { RailDisplay } from "./app-frame.tsx";
import shell from "./coding.module.css";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import styles from "./rail.module.css";

type RailInboxEntry = {
	readonly count: number | undefined;
	readonly open: () => void;
	readonly close: (() => void) | undefined;
};

const RailInbox = namedContext<RailInboxEntry | undefined>(codingPlugin.id("rail-inbox"), undefined);
export const RailInboxProvider = RailInbox.Provider;

/** Open inbox: the Inbox in the main area. */
export const OpenInbox: Command = {
	id: codingPlugin.id("open-inbox"),
	title: messages.message("openInbox"),
	icon: InboxIcon,
};

/** Declares Open inbox from the coding plugin's web facet. */
export function inboxCommand(self: FacetSelf): void {
	command(self, OpenInbox);
}

/** The app frame's Open inbox, while there is an Inbox to open and it isn't shown. */
export function InboxCommand() {
	const inbox = useContext(RailInbox);
	useCommand(OpenInbox, inbox !== undefined && inbox.close === undefined ? inbox.open : undefined);
	return null;
}

/** Announce the exact count while the row shows only a dot. */
function useRailInbox() {
	const inbox = useContext(RailInbox);
	const { t, locale } = useMessages(messages);
	return useMemo(() => {
		if (inbox === undefined) return undefined;
		const { count } = inbox;
		const number = count?.toLocaleString(locale);
		return {
			...inbox,
			name: t("inbox"),
			label: number === undefined ? t("inbox") : t("inboxCount", number, count === 1),
			waiting: count !== undefined && count > 0,
		};
	}, [inbox, locale, t]);
}

/** The Inbox row and its dot disappear together when the sidebar collapses. */
export function InboxSection() {
	const display = useContext(RailDisplay);
	const inbox = useRailInbox();
	if (inbox === undefined || display.kind === "hidden") return null;
	return (
		<Button
			aria-current={inbox.close ? "page" : undefined}
			aria-label={inbox.label}
			aria-pressed={inbox.close !== undefined}
			data-coding-inbox-entry=""
			hierarchy="tertiary"
			iconStart={
				<span className={styles.lead}>
					<InboxIcon />
					{inbox.waiting ? (
						<span aria-hidden="true" className={`${shell.unseen} ${shell.inboxDot}`} data-coding-inbox-badge="" />
					) : null}
				</span>
			}
			onClick={() => {
				if (inbox.close === undefined) return inbox.open();
				if (display.kind === "drawer") display.close();
				inbox.close();
			}}
		>
			<span className={styles.name}>{inbox.name}</span>
		</Button>
	);
}
