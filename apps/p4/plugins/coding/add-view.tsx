// The "+" at the end of a group's tabs: side entries in plugin order, then Things here. A second page in the
// same Elanor menu keeps a long list out of the first. The phone's strip-picker.tsx uses the same choices.

import { IconButton } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import {
	AddIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	LayersIcon,
	Menu,
	useKindIcon,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { PaneGroupId } from "@earendil-works/p4/v1/web/layout";
import { createContext, useContext, useState } from "react";
import type { AddPick } from "./area-moves.ts";
import coding from "./coding.module.css";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import type { SessionTabEntry, SessionTabThings } from "./session-tabs.ts";
import styles from "./strip-picker.module.css";

/** The session listing shared by the built-in desktop and phone menus, absent while empty or loading. */
export type Inventory = Exclude<SessionTabThings, { kind: "loading" }> & { readonly open: ReadonlySet<ThingId> };
export const ThingsHere = createContext<Inventory | undefined>(undefined);

/** Keep the kind icon in both menus. Announce the check like the strip's unseen indicator. */
export function useThingChoices(list: Inventory | undefined) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	if (list?.kind !== "ready") return [];
	return list.rows.map(({ thing, kind, name }) => ({
		thing,
		name,
		Icon: iconOf(kind),
		check: list.open.has(thing) ? (
			<>
				<CheckIcon className={styles.openCheck} data-coding-open-thing="" />
				<span className={coding.unseenLabel}>, {t("openInTab")}</span>
			</>
		) : undefined,
	}));
}

/** Of the menu's entries (`menu`), those to offer now: each not in `open` unless it has a tab per piece. */
export function addable(menu: readonly SidePart[], open: ReadonlySet<string>): readonly SidePart[] {
	return menu.filter((entry) => entry.tabs === "each" || !open.has(entry.part));
}

/** The desktop's "+" opens from this group, or focuses a thing where it is already open. */
export function AddViewButton({
	group,
	entries,
	onAdd,
}: {
	readonly group: PaneGroupId;
	readonly entries: readonly SessionTabEntry[];
	readonly onAdd: (pick: AddPick, group: PaneGroupId) => void;
}) {
	const { t } = useMessages(messages);
	const things = useContext(ThingsHere);
	if (entries.length === 0 && !things) return null;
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

/** Mounted with the popup, so each open starts at the top. Keep the same item focused as it becomes Back. */
function MenuChoices({
	entries,
	things,
	choose,
}: {
	readonly entries: readonly SessionTabEntry[];
	readonly things: Inventory | undefined;
	readonly choose: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	const [listing, setListing] = useState(false);
	const list = listing ? things : undefined;
	const choices = useThingChoices(list);
	return (
		<>
			{!list &&
				entries.map(({ part, title, icon: Icon }) => (
					<Menu.Item
						data-coding-add-item={part}
						icon={<Icon />}
						key={part}
						onClick={() => choose({ kind: "part", part })}
					>
						{title}
					</Menu.Item>
				))}
			{!list && things && entries.length > 0 && <Menu.Separator className={styles.separator} />}
			{things && (
				<Menu.Item
					aria-label={list ? t("backToAddView") : undefined}
					closeOnClick={false}
					data-coding-things-here=""
					endAdornment={list ? undefined : <ChevronRightIcon />}
					icon={list ? <ChevronLeftIcon /> : <LayersIcon />}
					onClick={() => setListing(!list)}
				>
					{t("thingsHere")}
				</Menu.Item>
			)}
			{list && <Menu.Separator className={styles.separator} />}
			{list?.kind === "failed" && <Menu.Item disabled>{`${t("thingsFailed")} ${list.error}`}</Menu.Item>}
			{choices.map(({ thing, name, Icon, check }) => (
				<Menu.Item
					data-coding-add-thing={thing}
					endAdornment={check}
					icon={<Icon />}
					key={thing}
					onClick={() => choose({ kind: "thing", thing })}
					title={name}
				>
					{name}
				</Menu.Item>
			))}
		</>
	);
}
