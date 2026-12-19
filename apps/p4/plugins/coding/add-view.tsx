// The "+" after a session's tabs offers side entries in plugin order. On a desktop a menu pick opens from that
// group; on a phone a sheet pick opens by the area's rule.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { AddIcon, Menu, useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { PaneGroupId } from "@earendil-works/p4/v1/web/layout";
import type { AddPick } from "./area-moves.ts";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import type { SessionTabEntry } from "./session-tabs.ts";
import styles from "./strip-picker.module.css";
import { StripPicker } from "./strip-picker.tsx";

/** Of the menu's entries (`menu`), those to offer now: one with a tab per piece always, else while not `open`. */
export function addable(menu: readonly SidePart[], open: ReadonlySet<string>): readonly SidePart[] {
	return menu.filter((entry) => entry.tabs === "each" || !open.has(entry.part));
}

/** The desktop's "+" at the end of group `group`'s tabs: `entries` (none: no "+"), a pick placed from that group. */
export function AddViewButton({
	group,
	entries,
	onAdd,
}: {
	readonly group: PaneGroupId;
	readonly entries: readonly SidePart[];
	readonly onAdd: (pick: AddPick, group: PaneGroupId) => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	if (entries.length === 0) return null;
	return (
		<Menu.Root>
			<Menu.Trigger render={<IconButton aria-label={t("addView")} data-coding-add={group} hierarchy="tertiary" />}>
				<AddIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup data-coding-add-menu="">
						{entries.map(({ part, title, icon: Icon }) => (
							<Menu.Item
								data-coding-add-item={part}
								icon={<Icon />}
								key={part}
								onClick={() => onAdd({ kind: "part", part }, group)}
							>
								{text(title)}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The phone's "+" while there are entries to add. */
export function AddViewPicker({
	entries,
	onAdd,
}: {
	readonly entries: readonly SessionTabEntry[];
	readonly onAdd: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<StripPicker
			title={t("addView")}
			trigger={
				<IconButton data-coding-add="">
					<AddIcon />
				</IconButton>
			}
			onAdd={onAdd}
		>
			{(choose) => (
				<div data-coding-add-menu="">
					{entries.map(({ part, title, icon: Icon }) => (
						<Button
							className={styles.item}
							data-coding-add-item={part}
							hierarchy="tertiary"
							iconStart={<Icon />}
							key={part}
							onClick={() => choose({ kind: "part", part })}
						>
							{title}
						</Button>
					))}
				</div>
			)}
		</StripPicker>
	);
}
