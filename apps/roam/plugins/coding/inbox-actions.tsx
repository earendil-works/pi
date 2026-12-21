// Like the sidebar, show a menu on desktop and a history-backed row sheet on phones.

import { IconButton } from "@earendil-works/elanor-react";
import type { RequestView } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ChatBubbleIcon,
	CloseIcon,
	InboxIcon,
	Menu,
	MoreHorizIcon,
	RowList,
	RowSheet,
	useComponent,
	useMessages,
	useNarrowViewport,
} from "@earendil-works/pi-roam/v1/web";
import { TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef, useState } from "react";
import styles from "./inbox.module.css";
import { requestEntry } from "./inbox-parts.tsx";
import { messages } from "./messages.ts";
import rail from "./rail.module.css";

export function InboxActions({
	row,
	line,
	onDecline,
}: {
	readonly row: RequestView;
	readonly line: string;
	readonly onDecline: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const EntryLink = useComponent(TranscriptEntryLink);
	const entry = requestEntry(row);
	const narrow = useNarrowViewport();
	const [open, setOpen] = useState(false);
	const declining = useRef(false);
	const sheet = narrow || open;
	const openSession = entry && EntryLink && (
		<EntryLink {...entry}>
			{(href) =>
				sheet ? (
					<ActionRow Icon={ChatBubbleIcon} label={t("inboxOpenSession")} href={href} plain />
				) : (
					<Menu.LinkItem href={href} icon={<ChatBubbleIcon />} closeOnClick>
						{t("inboxOpenSession")}
					</Menu.LinkItem>
				)
			}
		</EntryLink>
	);
	if (!openSession && !onDecline) return null;
	const trigger = {
		"aria-label": t("actions", row.description),
		"data-coding-inbox-more": row.request,
		className: styles.more,
	};
	if (sheet) {
		// Let the drawer finish closing before replacing the row and moving focus to Undo.
		const ended = () => {
			setOpen(false);
			if (declining.current) onDecline?.();
			declining.current = false;
		};
		return (
			<>
				<IconButton
					{...trigger}
					density="default"
					hierarchy="tertiary"
					aria-haspopup="dialog"
					onClick={() => setOpen(true)}
				>
					<MoreHorizIcon />
				</IconButton>
				{open && (
					<RowSheet
						data={{ "data-coding-inbox-drawer": row.request }}
						Icon={InboxIcon}
						title={row.description}
						line={line}
						onClose={ended}
					>
						{({ close }) => (
							<RowList>
								{openSession}
								{onDecline && (
									<ActionRow
										Icon={CloseIcon}
										label={t("inboxDecline")}
										danger
										data={{ "data-coding-inbox-decline": row.request }}
										onChoose={() => {
											declining.current = true;
											close();
										}}
									/>
								)}
							</RowList>
						)}
					</RowSheet>
				)}
			</>
		);
	}
	return (
		<Menu.Root>
			<Menu.Trigger render={<IconButton {...trigger} density="default" hierarchy="tertiary" />}>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-coding-inbox-menu={row.request}>
						{openSession}
						{onDecline && (
							<Menu.Item
								className={rail.danger}
								icon={<CloseIcon />}
								data-coding-inbox-decline={row.request}
								onClick={onDecline}
							>
								{t("inboxDecline")}
							</Menu.Item>
						)}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
