// One level of the rail (ERNDL-1277): a level's `children` as the app's frame holds them (`rail-tree.tsx`): the
// workspaces that aren't sessions as level rows by name, then its sessions by newest activity (`touchedAt`), both
// sorted on the page (whole lists carry no sort key). A level row inert for the reader (on their path, not theirs) is
// text, expanded by itself; a present one has its fold, a link to its own screen and "+" where its `makes` offers a
// session, its rows below while expanded.

import { IconButton, SideNavigation } from "@earendil-works/elanor-react";
import { type ChildRow, mayMake, SessionWorkspace, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	AddIcon,
	compareNames,
	ExpandLessIcon,
	ExpandMoreIcon,
	SessionMark,
	useComponent,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo, useState } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { NewSession } from "./new-session.tsx";
import { RowLink, SessionRow } from "./rail-row.tsx";
import { type Level, useRailTree } from "./rail-tree.tsx";

/** The rows of level `workspace`, whose path from Pi is `path`. */
export function RailLevel({
	workspace,
	path,
}: {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
}) {
	const { levels, expanded, toggle, selected } = useRailTree();
	const Mark = useComponent(SessionMark);
	const children = levels.get(workspace)?.children;
	// Split and sorted once per change of this level's own rows: another level's report re-renders it, costing it
	// nothing.
	const sorted = useMemo(() => children && sortedOf(children), [children]);
	if (sorted === undefined) return null;
	const { rows, sessions } = sorted;
	return (
		<SideNavigation.Root data-coding-level={workspace}>
			<SideNavigation.List>
				{rows.map((row) => (
					<LevelRow
						key={row.workspace}
						level={levels.get(row.workspace)}
						open={row.presence.kind === "inert" || expanded(row.workspace)}
						path={path}
						row={row}
						selected={row.workspace === selected}
						toggle={toggle}
					/>
				))}
				{sessions.map((row) => (
					<SessionRow
						Mark={Mark}
						key={row.workspace}
						path={path}
						row={row}
						selected={row.workspace === selected}
					/>
				))}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/** A level's rows: its workspaces by name, then its sessions newest first. */
function sortedOf(children: readonly ChildRow[]) {
	return {
		rows: children.filter((row) => row.kind !== SessionWorkspace.name).sort(compareNames),
		sessions: children.filter((row) => row.kind === SessionWorkspace.name).sort(byTouchedAtDesc),
	};
}

/** Sessions newest first: an inert one (no facts) last. */
function byTouchedAtDesc(a: ChildRow, b: ChildRow): number {
	return touchedAt(b) - touchedAt(a);
}

/** A row's last activity: its fact when present, else none. */
function touchedAt(row: ChildRow): number {
	return row.presence.kind === "present" ? row.presence.touchedAt : 0;
}

/** A level row: text when inert, else its fold, a link to its screen and "+"; its rows below while open. */
const LevelRow = memo(function LevelRow({
	row,
	path,
	level,
	open,
	selected,
	toggle,
}: {
	readonly row: ChildRow;
	readonly path: readonly WorkspaceId[];
	readonly level: Level | undefined;
	readonly open: boolean;
	readonly selected: boolean;
	readonly toggle: (workspace: WorkspaceId, open: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const [making, setMaking] = useState(false);
	const here = useMemo(() => [...path, row.workspace], [path, row.workspace]);
	const makes = level?.makes;
	return (
		<SideNavigation.Item data-coding-level-row={row.workspace}>
			{row.presence.kind === "inert" ? (
				<span className={styles.inert} data-coding-inert={row.workspace}>
					{row.name}
				</span>
			) : (
				<div className={styles.levelRow}>
					<IconButton
						aria-expanded={open}
						aria-label={row.name}
						data-coding-fold={row.workspace}
						hierarchy="tertiary"
						onClick={() => toggle(row.workspace, !open)}
					>
						{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					</IconButton>
					<RowLink path={path} row={row} selected={selected} />
					{makes !== undefined && mayMake(makes, SessionWorkspace) ? (
						<IconButton
							aria-label={t("newSessionIn", row.name)}
							data-coding-plus={row.workspace}
							hierarchy="tertiary"
							onClick={() => setMaking(true)}
						>
							<AddIcon />
						</IconButton>
					) : null}
				</div>
			)}
			{open ? (
				<div className={styles.nested}>
					<RailLevel path={here} workspace={row.workspace} />
				</div>
			) : null}
			{making ? <NewSession level={row.workspace} levelPath={here} onClose={() => setMaking(false)} /> : null}
		</SideNavigation.Item>
	);
});
