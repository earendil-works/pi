// The rail's Active section: the sessions below Coding that are working, failed or unread for the reader, from the
// app's Selection the frame holds (`rail-tree.tsx`), newest activity first, a page at a time; each with its status mark
// and its name (bold while unread), opening the session in the app. A Selection's row names only its parent, so its
// address isn't known: a row is a button that opens through the view host, which finds the path (one `Locate` per
// click). Nothing while there are none.

import { Button, SideNavigation } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/p4/v1";
import {
	markOf,
	SessionMark,
	type SessionMarkProps,
	useAction,
	useComponent,
	useMessages,
	useViewHost,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, memo } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { useRailTree } from "./rail-tree.tsx";

/** The Active section, or nothing. */
export function RailActive() {
	const { t } = useMessages(messages);
	const { active, selected } = useRailTree();
	const action = useAction();
	const Mark = useComponent(SessionMark);
	if (active.kind !== "ready" || active.rows.length === 0) return null;
	return (
		<SideNavigation.Root data-coding-active="">
			<SideNavigation.Group>
				<SideNavigation.GroupLabel>{t("active")}</SideNavigation.GroupLabel>
				<SideNavigation.List>
					{active.rows.map((row) => (
						<ActiveRow key={row.row} Mark={Mark} row={row} selected={row.row === selected} />
					))}
				</SideNavigation.List>
				{active.moreAfter ? (
					<Button hierarchy="tertiary" onClick={() => action.run((ctx) => active.more(ctx))}>
						{t("more")}
					</Button>
				) : null}
			</SideNavigation.Group>
		</SideNavigation.Root>
	);
}

/**
 * An Active row's session: the Selection's one kind is the session workspace kind, so every row is a session's line,
 * keyed by its workspace's id (never a thing's link key).
 */
function sessionRow(row: SelectionRow): WorkspaceId {
	return row.row as WorkspaceId;
}

/** An active session: its mark beside a button opening it in the app; rendered again only when its row changes. */
const ActiveRow = memo(function ActiveRow({
	row,
	selected,
	Mark,
}: {
	readonly row: SelectionRow;
	readonly selected: boolean;
	readonly Mark: ComponentType<SessionMarkProps> | undefined;
}) {
	const host = useViewHost();
	const unread = markOf(row) === "unread";
	return (
		<SideNavigation.Item data-coding-active-row={row.row}>
			<div className={styles.levelRow}>
				{Mark === undefined ? null : <Mark row={row} />}
				<Button
					aria-current={selected ? "page" : undefined}
					className={styles.rowButton}
					data-coding-active-open=""
					hierarchy="tertiary"
					onClick={() => host.openTarget({ kind: "workspace", workspace: sessionRow(row) })}
				>
					<span className={unread ? styles.unread : styles.title}>{row.name}</span>
				</Button>
			</div>
		</SideNavigation.Item>
	);
});
