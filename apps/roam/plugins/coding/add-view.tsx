// The "+" at the end of a group's tabs: side entries in plugin order, then the session's unopened things, then New…
// where the reader may make a thing in the session (its add sheet; what is made opens in the area).
// The phone's strip-picker.tsx uses the same choices and the same dot: a "+" offering a thing not open marks it in its
// corner (`UnopenedDot`), so the person knows something of the session is hidden behind it; side entries alone don't.

import { IconButton } from "@earendil-works/elanor-react";
import { AddIcon, Menu, useKindIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { PaneGroupId } from "@earendil-works/pi-roam/v1/web/layout";
import type { AddPick } from "./area-moves.ts";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import type { SessionTabs, SessionTabThings } from "./session-tabs.ts";
import styles from "./strip-picker.module.css";

/** Both menus offer the same entries, unopened things and New… as the session's tabs model. */
export type AddChoices = Pick<SessionTabs, "entries" | "things" | "make">;

/** Keep the menu available on a failed listing so it can show the error. */
export function hasAddChoices({ entries, things, make }: AddChoices): boolean {
	return entries.length > 0 || hasThings(things) || make !== undefined;
}

function hasThings(things: SessionTabThings): boolean {
	return things.kind === "failed" || hasUnopened(things);
}

/** Whether the choices hold a thing of the session that is not open: the "+" shows its dot then. */
export function hasUnopened(things: SessionTabThings): boolean {
	return things.kind === "ready" && things.rows.length > 0;
}

/** The dot in the "+"'s corner while it offers a thing not open; nothing else. */
export function UnopenedDot({ things }: Pick<AddChoices, "things">) {
	return hasUnopened(things) ? (
		<span aria-hidden="true" className={styles.unopened} data-coding-add-unopened="" />
	) : null;
}

/** Of the menu's entries (`menu`), those to offer now: each not in `open` unless it has a tab per piece. */
export function addable(menu: readonly SidePart[], open: ReadonlySet<string>): readonly SidePart[] {
	return menu.filter((entry) => entry.tabs === "each" || !open.has(entry.part));
}

/** The desktop's "+" opens a view from this group, or makes a thing that opens there (`onMake`, where `make` is). */
export function AddViewButton({
	group,
	entries,
	things,
	make,
	onAdd,
	onMake,
}: AddChoices & {
	readonly group: PaneGroupId;
	readonly onAdd: (pick: AddPick, group: PaneGroupId) => void;
	readonly onMake: (group: PaneGroupId) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t(hasUnopened(things) ? "addViewUnopened" : "addView")}
						data-coding-add={group}
						hierarchy="tertiary"
					/>
				}
			>
				<AddIcon />
				<UnopenedDot things={things} />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup className={styles.menu} data-coding-add-menu="">
						<MenuChoices
							choose={(pick) => onAdd(pick, group)}
							entries={entries}
							make={make === undefined ? undefined : () => onMake(group)}
							things={things}
						/>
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
	make,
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
			{make !== undefined && (entries.length > 0 || hasThings(things)) && (
				<Menu.Separator className={styles.separator} />
			)}
			{make !== undefined && (
				<Menu.Item data-coding-add-new="" icon={<AddIcon />} onClick={make}>
					{t("newThing")}
				</Menu.Item>
			)}
		</>
	);
}
