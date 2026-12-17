// The "+" that adds a view to a session's area (target §20, "The session frame"): Elanor's menu of the side entries the
// person opens (`opens: "menu"`), each by its icon and title, in plugin order. An entry with one tab is offered only
// while it isn't open, so a pick never closes anything; an entry with a tab per piece always. On a desktop a "+" ends
// each tab group's tabs and its pick opens from that group by the entry's placement (`AddViewButton`); on a phone a "+"
// chip follows the strip's views and its pick is placed by the area's rule (`AddViewChip`). With nothing to offer there
// is no "+". The session's things are recalled from the button beside it on a desktop (`recall-things.tsx`). The
// menu is `/v1/web`'s: it closes when the page traverses, and keys pressed in it never reach the view under it.

import { Chip, IconButton } from "@earendil-works/elanor-react";
import { AddIcon, Menu, useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { PaneGroupId } from "@earendil-works/p4/v1/web/layout";
import type { ReactElement, ReactNode } from "react";
import type { AddPick } from "./area-moves.ts";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";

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
	if (entries.length === 0) return null;
	return (
		<AddViewMenu
			entries={entries}
			onAdd={(part) => onAdd({ kind: "part", part }, group)}
			trigger={<IconButton aria-label={t("addView")} data-coding-add={group} hierarchy="tertiary" />}
		>
			<AddIcon />
		</AddViewMenu>
	);
}

/** The phone's "+" chip after the strip's views: `entries` (at least one), a pick placed by the area's rule. */
export function AddViewChip({
	entries,
	onAdd,
}: {
	readonly entries: readonly SidePart[];
	readonly onAdd: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<AddViewMenu
			entries={entries}
			onAdd={(part) => onAdd({ kind: "part", part })}
			trigger={
				<Chip.Root
					aria-label={t("addView")}
					className={styles.addChip}
					data-coding-add=""
					render={<button type="button" />}
					variant="outline"
				/>
			}
		>
			<Chip.Icon>
				<AddIcon />
			</Chip.Icon>
		</AddViewMenu>
	);
}

/** The menu of `entries` behind `trigger` (drawing `children`), a pick handed to `onAdd` by the entry's part. */
function AddViewMenu({
	entries,
	onAdd,
	trigger,
	children,
}: {
	readonly entries: readonly SidePart[];
	readonly onAdd: (part: string) => void;
	readonly trigger: ReactElement;
	readonly children: ReactNode;
}) {
	const text = useMessageText();
	return (
		<Menu.Root>
			<Menu.Trigger render={trigger}>{children}</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup data-coding-add-menu="">
						{entries.map(({ part, title, icon: Icon }) => (
							<Menu.Item data-coding-add-item={part} icon={<Icon />} key={part} onClick={() => onAdd(part)}>
								{text(title)}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
