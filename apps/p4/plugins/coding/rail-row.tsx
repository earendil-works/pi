// A rail row (ERNDL-1277): a link to the row's full path with the app kept (the rail knows every row's path, so no
// `Locate` per click; a plain pick navigates, a pick with a modifier stays the browser's), a push, so Back steps
// through the rows picked. A session row shows its status mark (`SessionMark`) beside its link and its name in bold
// while unread (`markOf`); an inert one is text.

import { SideNavigation } from "@earendil-works/elanor-react";
import type { ChildRow } from "@earendil-works/p4/v1";
import { followLink, markOf, type SessionMarkProps, targetPath } from "@earendil-works/p4/v1/web";
import { type ComponentType, type MouseEvent, memo, type ReactNode } from "react";
import { APP } from "./app-id.ts";
import styles from "./coding.module.css";

/** A row of a level's `children`. */
export type Child = ChildRow;

/** The link to `row` below the level at `ids`; the selected one is marked current. */
export function RowLink({
	row,
	ids,
	selected,
	children,
}: {
	readonly row: Child;
	readonly ids: readonly string[];
	readonly selected: boolean;
	readonly children?: ReactNode;
}) {
	const path = targetPath([...ids, row.id], { kind: "workspace", workspace: row.id }, APP);
	return (
		<SideNavigation.Link
			active={selected}
			data-coding-row={row.id}
			href={path}
			onClick={(event: MouseEvent) => followLink(event, path)}
		>
			{children ?? row.name}
		</SideNavigation.Link>
	);
}

/** A session's row: its mark and name (bold while unread); text when inert. */
export const SessionRow = memo(function SessionRow({
	row,
	ids,
	selected,
	Mark,
}: {
	readonly row: Child;
	readonly ids: readonly string[];
	readonly selected: boolean;
	/** `SessionMark`'s implementation, looked up once per list (a token per row would subscribe per row). */
	readonly Mark: ComponentType<SessionMarkProps> | undefined;
}) {
	if (row.presence.kind === "inert")
		return (
			<SideNavigation.Item>
				<span className={styles.inert} data-coding-inert={row.id}>
					{row.name}
				</span>
			</SideNavigation.Item>
		);
	const unread = markOf(row.presence) === "unread";
	return (
		<SideNavigation.Item data-coding-session-row={row.id}>
			<div className={styles.levelRow}>
				{Mark === undefined ? null : <Mark row={row.presence} />}
				<RowLink ids={ids} row={row} selected={selected}>
					<span className={unread ? styles.unread : styles.title} data-coding-unread={unread ? "" : undefined}>
						{row.name}
					</span>
				</RowLink>
			</div>
		</SideNavigation.Item>
	);
});
