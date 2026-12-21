// A side pane's choice of the conversation it shows (`ConversationPicker`, the Files and Changes panes): Elanor's
// `Dropdown` over `usePaneConversations`, the main conversation first as "Main conversation", then each subagent not
// archived by its name. Nothing while the list loads, can't be read, or holds the main conversation alone: there is
// nothing to choose then. A conversation shown that left the list (a subagent archived) stays its item, by its key, so
// the pane still says what it shows.

import { Dropdown } from "@earendil-works/elanor-react";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import type { ConversationPickerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { usePaneConversations } from "./pane-conversations.ts";

/** The picker (see the file's head). */
export function ConversationPickerView({ session, value, onPick }: ConversationPickerProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const listed = usePaneConversations(session);
	const conversations = listed.kind === "ready" ? listed.conversations : undefined;
	const mainName = t("mainConversation");
	const items = useMemo(() => {
		if (conversations === undefined) return undefined;
		const named = conversations.map((row) => ({
			value: row.conversation,
			label: row.kind === "main" ? mainName : row.name,
		}));
		return named.some((item) => item.value === value) ? named : [...named, { value, label: value }];
	}, [conversations, mainName, value]);
	if (items === undefined || items.length < 2) return null;
	return (
		<Dropdown.Root<string>
			items={items}
			onOpenChange={popup.onOpenChange}
			onValueChange={(next) => {
				// The dropdown answers an item's value, each one a conversation's key given above.
				if (next !== null && next !== value) onPick(next as ConversationKey);
			}}
			open={popup.open}
			value={value}
		>
			<Dropdown.Trigger aria-label={t("paneConversation")} data-pane-conversation={value}>
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							{items.map((item) => (
								<Dropdown.Item data-pane-conversation-item={item.value} key={item.value} value={item.value}>
									<Dropdown.ItemText>{item.label}</Dropdown.ItemText>
									<Dropdown.ItemIndicator />
								</Dropdown.Item>
							))}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}
