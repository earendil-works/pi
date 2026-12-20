// Inbox is a title bar item at the bar's start (`InboxItem`), in every host and at every width. Cmd+K's Open inbox
// opens it as it does, handled by the app's frame (`InboxCommand`) while the reader is a person and
// the Inbox isn't shown already.

import type { FacetSelf } from "@earendil-works/p4/v1";
import { type Command, command, InboxIcon, namedContext, useCommand, useMessages } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { useContext, useMemo } from "react";
import shell from "./coding.module.css";
import { InboxItem } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import { RailIconButton } from "./rail-icon-button.tsx";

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

/** Inbox's name, its label with the exact count (the button shows only a dot), and whether requests wait. */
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

/** Inbox in ⋯'s menu while folded: its icon, its button's name (with the count) and press. */
const INBOX_ENTRY = { icon: InboxIcon };

/**
 * Inbox in the title bar, on a desktop whether the sidebar shows or not; pressed while the Inbox shows, a second press
 * closes it.
 */
export function InboxTitleBarItem() {
	const inbox = useRailInbox();
	if (inbox === undefined) return null;
	return (
		<TitleBarItem id={InboxItem} menu={INBOX_ENTRY}>
			<RailIconButton
				aria-current={inbox.close ? "page" : undefined}
				aria-label={inbox.label}
				aria-pressed={inbox.close !== undefined}
				className={shell.inboxButton}
				data-coding-inbox-entry=""
				hierarchy="tertiary"
				label={inbox.name}
				onClick={inbox.close ?? inbox.open}
				side="bottom"
			>
				<InboxIcon />
				{inbox.waiting ? (
					<span aria-hidden="true" className={`${shell.unseen} ${shell.inboxDot}`} data-coding-inbox-badge="" />
				) : null}
			</RailIconButton>
		</TitleBarItem>
	);
}
