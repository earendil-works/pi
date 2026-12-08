// The coding plugin's own rail section (target §20, "The rail"), a contribution to `CodingRailSections` like any
// plugin's: Places (order 50, no title), the tree from the rail's root: per level its sessions newest first (past the
// model's first few, "N older" opens the rest in place, open by itself while the selected session is among them), then
// its places by name, each with its level below while expanded; then with things on its things (living here, then from
// above, greyed; the hidden ones folded for a Hide holder, "2 hidden"; with things on a session folds, its things below
// it). Rows draw through `RailRowView`, so a replaced row look applies here too.

import { Button, SideNavigation, Text } from "@earendil-works/elanor-react";
import { SessionWorkspace, type WorkspaceId } from "@earendil-works/p4/v1";
import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { type RailRow, RailRowView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { LevelThings, RailModel } from "./rail-model.ts";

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
	const { t } = useMessages(messages);
	const [olderShown, setOlderShown] = useState(false);
	const level = model.level(workspace);
	if (level === undefined) return null;
	const older = olderShown || level.older.some((row) => rowKey(row) === model.selected);
	return (
		<SideNavigation.Root data-coding-level={workspace}>
			<SideNavigation.List>
				{level.sessions.map((row) => (
					<WorkspaceItem key={rowKey(row)} model={model} row={row} />
				))}
				{level.older.length === 0 ? null : older ? (
					level.older.map((row) => <WorkspaceItem key={rowKey(row)} model={model} row={row} />)
				) : (
					<SideNavigation.Item>
						<Button
							className={styles.foldButton}
							data-coding-older={level.older.length}
							hierarchy="tertiary"
							onClick={() => setOlderShown(true)}
						>
							{t("older", level.older.length)}
						</Button>
					</SideNavigation.Item>
				)}
				{level.places.map((row) => (
					<WorkspaceItem key={rowKey(row)} model={model} row={row} />
				))}
				{level.things === undefined ? null : <ThingRows model={model} things={level.things} />}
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
