// The "+" at the end of a group's tabs: side entries in plugin order, then the session's unopened things.
// The phone's strip-picker.tsx uses the same choices.

import { IconButton } from "@earendil-works/elanor-react";
import { AddIcon, Menu, useKindIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { PaneGroupId } from "@earendil-works/p4/v1/web/layout";
import type { AddPick } from "./area-moves.ts";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import type { SessionTabs, SessionTabThings } from "./session-tabs.ts";
import styles from "./strip-picker.module.css";

/** Both menus offer the same entries and unopened things as the session's tabs model. */
export type AddChoices = Pick<SessionTabs, "entries" | "things">;

/** Keep the menu available on a failed listing so it can show the error. */
export function hasAddChoices({ entries, things }: AddChoices): boolean {
	return entries.length > 0 || hasThings(things);
}

function hasThings(things: SessionTabThings): boolean {
	return things.kind === "failed" || (things.kind === "ready" && things.rows.length > 0);
}

/** Of the menu's entries (`menu`), those to offer now: each not in `open` unless it has a tab per piece. */
export function addable(menu: readonly SidePart[], open: ReadonlySet<string>): readonly SidePart[] {
	return menu.filter((entry) => entry.tabs === "each" || !open.has(entry.part));
}

/** The desktop's "+" opens a view from this group. */
export function AddViewButton({
	group,
	entries,
	things,
	onAdd,
}: AddChoices & {
	readonly group: PaneGroupId;
	readonly onAdd: (pick: AddPick, group: PaneGroupId) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Menu.Root>
			<Menu.Trigger render={<IconButton aria-label={t("addView")} data-coding-add={group} hierarchy="tertiary" />}>
				<AddIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup className={styles.menu} data-coding-add-menu="">
						<MenuChoices entries={entries} things={things} choose={(pick) => onAdd(pick, group)} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Build the list only while the menu is open. */
function MenuChoices({
	entries,
	things,
	choose,
}: AddChoices & {
	readonly choose: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	return (
		<>
			{entries.map(({ part, title, icon: Icon }) => (
				<Menu.Item
					data-coding-add-item={part}
					icon={<Icon />}
					key={part}
					onClick={() => choose({ kind: "part", part })}
				>
					{title}
				</Menu.Item>
			))}
			{entries.length > 0 && hasThings(things) && <Menu.Separator className={styles.separator} />}
			{things.kind === "failed" && <Menu.Item disabled>{`${t("thingsFailed")} ${things.error}`}</Menu.Item>}
			{things.kind === "ready" &&
				things.rows.map(({ thing, kind, name }) => {
					const Icon = iconOf(kind);
					return (
						<Menu.Item
							data-coding-add-thing={thing}
							icon={<Icon />}
							key={thing}
							onClick={() => choose({ kind: "thing", thing })}
							title={name}
						>
							{name}
						</Menu.Item>
					);
				})}
		</>
	);
}
