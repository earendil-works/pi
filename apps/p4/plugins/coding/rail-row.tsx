// A rail row (ERNDL-1277): a link to the row's full path with the app kept (the rail knows every row's path, so no
// `Locate` per click; a plain pick navigates, a pick with a modifier stays the browser's), a push, so Back steps
// through the rows picked. A session row shows its status mark (`SessionMark`) beside its link and its name in bold
// while unread (`markOf`); an inert one is text.

import { SideNavigation } from "@earendil-works/elanor-react";
import type { ChildRow, WorkspaceId } from "@earendil-works/p4/v1";
import { followLink, markOf, type SessionMarkProps, targetPath } from "@earendil-works/p4/v1/web";
import { type ComponentType, type MouseEvent, memo, type ReactNode } from "react";
import styles from "./coding.module.css";
import { APP } from "./plugin.ts";

/** The link to `row` below the level at `path`; the selected one is marked current. */
export function RowLink({
	row,
	path,
	selected,
	children,
}: {
	readonly row: ChildRow;
	readonly path: readonly WorkspaceId[];
	readonly selected: boolean;
	readonly children?: ReactNode;
}) {
	const address = targetPath([...path, row.workspace], { kind: "workspace", workspace: row.workspace }, APP);
	return (
		<SideNavigation.Link
			active={selected}
			data-coding-row={row.workspace}
			href={address}
			onClick={(event: MouseEvent) => followLink(event, address)}
		>
			{children ?? row.name}
		</SideNavigation.Link>
	);
}

/** A session's row: its mark and name (bold while unread); text when inert. */
export const SessionRow = memo(function SessionRow({
	row,
	path,
	selected,
	Mark,
}: {
	readonly row: ChildRow;
	readonly path: readonly WorkspaceId[];
	readonly selected: boolean;
	/** `SessionMark`'s implementation, looked up once per list (a token per row would subscribe per row). */
	readonly Mark: ComponentType<SessionMarkProps> | undefined;
}) {
	if (row.presence.kind === "inert")
		return (
			<SideNavigation.Item>
				<span className={styles.inert} data-coding-inert={row.workspace}>
					{row.name}
				</span>
			</SideNavigation.Item>
		);
	const unread = markOf(row.presence) === "unread";
	return (
		<SideNavigation.Item data-coding-session-row={row.workspace}>
			<div className={styles.levelRow}>
				{Mark === undefined ? null : <Mark row={row.presence} />}
				<RowLink path={path} row={row} selected={selected}>
					<span className={unread ? styles.unread : styles.title} data-coding-unread={unread ? "" : undefined}>
						{row.name}
					</span>
				</RowLink>
			</div>
		</SideNavigation.Item>
	);
});
