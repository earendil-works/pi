// Inbox sits in the rail header or, in the shared phone bar, in the host's right menu. Cmd+K's Open inbox opens it as
// they do, handled by the app's frame (`InboxCommand`) while the reader is a person and the Inbox isn't shown already.

import { Button } from "@earendil-works/elanor-react";
import type { FacetSelf } from "@earendil-works/p4/v1";
import { type Command, command, InboxIcon, namedContext, useCommand, useMessages } from "@earendil-works/p4/v1/web";
import { usePhoneNavigation, useSharedPhoneBar } from "@earendil-works/p4/v1/web/chrome";
import { type ReactNode, useContext, useMemo } from "react";
import { RailDisplay } from "./app-frame.tsx";
import shell from "./coding.module.css";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";
import styles from "./rail.module.css";

type RailInboxEntry = {
	readonly count: number | undefined;
	readonly open: () => void;
	readonly close: (() => void) | undefined;
	readonly narrow: boolean;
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

/** Both entries announce the exact count, including when the menu shows 99+ or the rail shows a dot. */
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
			badge: count !== undefined && count > 0 ? (count > 99 ? t("inboxBadgeOverflow") : number) : undefined,
		};
	}, [inbox, locale, t]);
}

/** In the shared phone bar only, put the rail button before the host's switcher and Inbox in the menu. */
export function SharedNavigation({ rail }: { readonly rail: ReactNode }) {
	const inbox = useRailInbox();
	const row = useMemo(() => inbox && <li className={styles.menuInbox}>{inboxRow(inbox)}</li>, [inbox]);
	usePhoneNavigation({ rail, row, notice: inbox?.badge ? inbox.label : undefined });
	return null;
}

/** The Inbox row and its dot disappear together when the sidebar collapses. */
export function InboxSection() {
	const display = useContext(RailDisplay);
	const inbox = useRailInbox();
	const shared = useSharedPhoneBar();
	if (inbox === undefined || (inbox.narrow ? shared : display.kind === "hidden")) return null;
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
					{inbox.badge !== undefined ? (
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

/** A ChoiceRow truncates its end first. The shared menu keeps the count whole, even on another line. */
function inboxRow(inbox: NonNullable<ReturnType<typeof useRailInbox>>) {
	return (
		<button
			aria-current={inbox.close ? "page" : undefined}
			aria-label={inbox.label}
			className={styles.inboxRow}
			data-coding-inbox-entry=""
			onClick={inbox.open}
			type="button"
		>
			<InboxIcon />
			<span className={styles.inboxText}>
				<span className={styles.name}>{inbox.name}</span>
				{inbox.badge !== undefined ? (
					<span aria-hidden="true" className={shell.inboxBadge} data-coding-inbox-badge={inbox.count}>
						{inbox.badge}
					</span>
				) : null}
			</span>
		</button>
	);
}
