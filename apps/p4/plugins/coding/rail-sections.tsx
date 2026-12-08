// The coding plugin's own rail sections (target §20, "The rail"), contributions to `CodingRailSections` like any
// plugin's: Active (order 10), the sessions below the rail's root that are working, failed or unread for the reader,
// from the app's Selection, newest activity first, a page at a time, each opening through the view host (a Selection's
// row names only its parent, so its address isn't known: one `Locate` per click), nothing (no heading either) while
// there are none; and
// Places (order 50), the tree from the rail's root: per level its things first with things on (living here, then from
// above, greyed; the hidden ones folded for a Hide holder, "2 hidden"), then its places by name, each with its level
// below while expanded, then its sessions newest first (with things on a session folds, its things below it). Rows
// draw through `RailRowView`, so a replaced row look applies here too.

import { Button, Heading, SideNavigation, Text } from "@earendil-works/elanor-react";
import { type SelectionRow, SessionWorkspace, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	markOf,
	type SessionMarkProps,
	useAction,
	useErrorText,
	useMessages,
	useViewHost,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, memo, useContext, useState } from "react";
import { type RailRow, RailRowView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { LevelThings, RailModel } from "./rail-model.ts";
import { SessionMarks } from "./session-rows.tsx";

/** The Active section, or nothing. */
export function ActiveSection({ model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const action = useAction();
	// The mark the frame took once for the rail (as the session rows' icons).
	const Mark = useContext(SessionMarks);
	const { active, selected } = model;
	if (active.kind !== "ready" || active.rows.length === 0) return null;
	return (
		<SideNavigation.Root data-coding-active="">
			<Heading className={styles.sectionTitle} level={3} size={6}>
				{t("active")}
			</Heading>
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
		</SideNavigation.Root>
	);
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
			<div className={styles.line}>
				{Mark === undefined ? null : <Mark row={row} />}
				<Button
					aria-current={selected ? "page" : undefined}
					className={styles.rowButton}
					data-coding-active-open=""
					hierarchy="tertiary"
					// The Selection's one kind is the session workspace kind: a row is a session, keyed by its workspace.
					onClick={() => host.openTarget({ kind: "workspace", workspace: row.row as WorkspaceId })}
				>
					<span className={unread ? styles.unread : styles.name}>{row.name}</span>
				</Button>
			</div>
		</SideNavigation.Item>
	);
});

/** The Places section: the tree from the rail's root. */
export function PlacesSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	return (
		<nav data-coding-places={root}>
			<LevelView model={model} workspace={root} />
		</nav>
	);
}

/** The rows of level `workspace`, once it is held (see the file's head). */
function LevelView({ workspace, model }: { readonly workspace: WorkspaceId; readonly model: RailModel }) {
	const level = model.level(workspace);
	if (level === undefined) return null;
	return (
		<SideNavigation.Root data-coding-level={workspace}>
			<SideNavigation.List>
				{level.things === undefined ? null : <ThingRows model={model} things={level.things} />}
				{level.places.map((row) => (
					<WorkspaceItem key={rowKey(row)} model={model} row={row} />
				))}
				{level.sessions.map((row) => (
					<WorkspaceItem key={rowKey(row)} model={model} row={row} />
				))}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/** A row's key: its workspace's or its thing's id. */
function rowKey(row: RailRow): string {
	return row.kind === "workspace" ? row.workspace : row.thing;
}

/** A workspace's item: its row, and below it while expanded its level (an inert place always). */
function WorkspaceItem({ row, model }: { readonly row: RailRow; readonly model: RailModel }) {
	const open =
		row.kind === "workspace" &&
		(row.presence.kind === "inert" || (model.folds(row) && model.expanded(row.workspace)));
	return (
		<SideNavigation.Item
			data-coding-item={rowKey(row)}
			data-coding-item-of={
				row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name ? "session" : "place"
			}
		>
			<RailRowView model={model} row={row} />
			{open && row.kind === "workspace" ? (
				<div className={styles.nested}>
					<LevelView model={model} workspace={row.workspace} />
				</div>
			) : null}
		</SideNavigation.Item>
	);
}

/** A level's things: here, from above, the hidden ones folded; a line while they load or failed. */
function ThingRows({ things, model }: { readonly things: LevelThings; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const [unfolded, setUnfolded] = useState(false);
	if (things.kind === "loading")
		return (
			<SideNavigation.Item>
				<Text className={styles.quiet}>{t("loadingThings")}</Text>
			</SideNavigation.Item>
		);
	if (things.kind === "failed")
		return (
			<SideNavigation.Item>
				<Text className={styles.quiet} role="alert">
					{`${t("thingsFailed")} ${errorText(things.error)}`}
				</Text>
			</SideNavigation.Item>
		);
	return (
		<>
			{[...things.here, ...things.above].map((row) => (
				<SideNavigation.Item data-coding-item={rowKey(row)} key={rowKey(row)}>
					<RailRowView model={model} row={row} />
				</SideNavigation.Item>
			))}
			{things.hidden.length === 0 ? null : (
				<SideNavigation.Item>
					<Button
						aria-expanded={unfolded}
						className={styles.foldButton}
						data-coding-hidden-fold=""
						hierarchy="tertiary"
						onClick={() => setUnfolded(!unfolded)}
					>
						{t("hiddenCount", things.hidden.length)}
					</Button>
				</SideNavigation.Item>
			)}
			{unfolded
				? things.hidden.map((row) => (
						<SideNavigation.Item data-coding-hidden={rowKey(row)} key={rowKey(row)}>
							<RailRowView model={model} row={row} />
						</SideNavigation.Item>
					))
				: null}
		</>
	);
}
