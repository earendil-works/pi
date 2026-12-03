// One level of the rail (ERNDL-1277): a held workspace's `children`, whole and live: the workspaces that aren't
// sessions as level rows by name, then its sessions by newest activity (`touchedAt`), both sorted on the page (whole
// lists carry no sort key). A level row holds its workspace: inert (on the reader's path, not theirs) it is text,
// expanded by itself; present, it has its fold, a link to its own screen and "+" where its `makes` offers a session,
// its `children` followed only while expanded.

import { IconButton, SideNavigation } from "@earendil-works/elanor-react";
import type { Workspace } from "@earendil-works/p4/v1";
import { mayMake, SessionWorkspace } from "@earendil-works/p4/v1";
import {
	AddIcon,
	compareNames,
	ExpandLessIcon,
	ExpandMoreIcon,
	type ThingHold,
	useMessages,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { memo, useState } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { NewSession } from "./new-session.tsx";
import { type Child, RowLink, SessionRow } from "./rail-row.tsx";

/** Which levels are expanded, how to fold or expand one, and the selected row (the address's workspace). */
export type Expansion = {
	readonly expanded: (id: string) => boolean;
	readonly toggle: (id: string, open: boolean) => void;
	readonly selected: string | undefined;
};

/** The rows of `workspace` (held), whose path from Pi is `ids`. */
export function RailLevel({
	workspace,
	ids,
	expansion,
}: {
	readonly workspace: ThingHold<typeof Workspace>;
	readonly ids: readonly string[];
	readonly expansion: Expansion;
}) {
	const children = useWatch(workspace.kind === "ready" ? workspace.ref.children : undefined);
	if (children === undefined) return null;
	const levels = children.rows.filter((row) => row.kind !== SessionWorkspace.name).sort(compareNames);
	const sessions = children.rows.filter((row) => row.kind === SessionWorkspace.name).sort(byTouchedAtDesc);
	return (
		<SideNavigation.Root data-coding-level={ids.at(-1)}>
			<SideNavigation.List>
				{levels.map((row) => (
					<LevelRow expansion={expansion} ids={ids} key={row.id} row={row} />
				))}
				{sessions.map((row) => (
					<SessionRow ids={ids} key={row.id} row={row} selected={row.id === expansion.selected} />
				))}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/** Sessions newest first: an inert one (no facts) last. */
function byTouchedAtDesc(a: Child, b: Child): number {
	return touchedAt(b) - touchedAt(a);
}

/** A row's last activity: its fact when present, else none. */
function touchedAt(row: Child): number {
	return row.presence.kind === "present" ? row.presence.touchedAt : 0;
}

/**
 * A level row: its workspace held (its `makes` for "+"; its `children` followed only while expanded); text when inert
 * (always expanded), else its fold, a link to its screen and "+"; its rows below when expanded.
 */
const LevelRow = memo(function LevelRow({
	row,
	ids,
	expansion,
}: {
	readonly row: Child;
	readonly ids: readonly string[];
	readonly expansion: Expansion;
}) {
	const { t } = useMessages(messages);
	const held = useWorkspace(row.id);
	const makes = useWatch(held.kind === "ready" ? held.ref.makes : undefined);
	const [making, setMaking] = useState(false);
	const inert = row.presence.kind === "inert";
	const open = inert || expansion.expanded(row.id);
	const here = [...ids, row.id];
	return (
		<SideNavigation.Item data-coding-level-row={row.id}>
			{inert ? (
				<span className={styles.inert} data-coding-inert={row.id}>
					{row.name}
				</span>
			) : (
				<div className={styles.levelRow}>
					<IconButton
						aria-expanded={open}
						aria-label={row.name}
						data-coding-fold={row.id}
						hierarchy="tertiary"
						onClick={() => expansion.toggle(row.id, !open)}
					>
						{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					</IconButton>
					<RowLink ids={ids} row={row} selected={row.id === expansion.selected} />
					{makes !== undefined && mayMake(makes, SessionWorkspace) ? (
						<IconButton
							aria-label={t("newSessionIn", row.name)}
							data-coding-plus={row.id}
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
					<RailLevel expansion={expansion} ids={here} workspace={held} />
				</div>
			) : null}
			{making ? <NewSession level={row.id} levelPath={here} onClose={() => setMaking(false)} /> : null}
		</SideNavigation.Item>
	);
});
