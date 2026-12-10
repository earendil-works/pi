// The coding plugin's own rail section (target §20, "The rail"), a contribution to `CodingRailSections` like any
// plugin's: Places (order 50, no title), the tree from the rail's root: per level its sessions newest first (past the
// model's first few, "N older" opens the rest in place, open by itself while the selected session is among them), then
// its places by name, each with its level below while expanded; then with things on its things (living here; those from
// above behind one fold, "▸ 3 from above", opening them in place, greyed; the hidden ones folded for a Hide holder,
// "▸ 2 hidden"; with things on a session folds, its things below it); at the end the root's Archive, a fold opening in
// place every archived place and session below the root that a restore brings back, the newest archived first, each
// "in <place>" where it isn't right below the root and with Restore and Delete for a Move holder at its place (through
// that place's own hold: one per distinct place among the loaded rows, shared by the rows and with the tree), read only
// while open. Rows draw through `RailRowView`, so a replaced row look applies here too.

import { Button, IconButton, SideNavigation, Text } from "@earendil-works/elanor-react";
import { type ArchivedRow, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ArchiveIcon,
	ChevronRightIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	UnarchiveIcon,
	useAction,
	useArchived,
	useErrorText,
	useMessages,
	useNames,
	useNarrowViewport,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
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
			<ArchiveFold root={root} />
		</nav>
	);
}

/** The root's Archive: a fold that opens the archived places and sessions below it in place, read only while open. */
function ArchiveFold({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [open, setOpen] = useState(false);
	return (
		<div data-coding-archive={open ? "open" : "folded"}>
			<button
				aria-expanded={open}
				className={styles.plainRow}
				data-coding-archive-fold=""
				data-narrow={narrow ? "" : undefined}
				onClick={() => setOpen(!open)}
				type="button"
			>
				<ArchiveIcon />
				<span className={styles.name}>{t("archive")}</span>
				{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
			</button>
			{open ? <ArchivedRows root={root} /> : null}
		</div>
	);
}

/** The archived workspaces below the root, the newest archived first, a page at a time (see the file's head). */
function ArchivedRows({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const archived = useArchived(root);
	if (archived.kind !== "ready") return null;
	if (archived.rows.length === 0) return <Text className={styles.quiet}>{t("nothingArchived")}</Text>;
	return (
		<SideNavigation.Root data-coding-archived={root}>
			<SideNavigation.List>
				{archived.rows.map((row) => (
					<ArchivedItem key={row.workspace} root={root} row={row} />
				))}
				{archived.moreAfter ? (
					<SideNavigation.Item>
						<Button
							className={styles.foldButton}
							hierarchy="tertiary"
							onClick={() => action.run((ctx) => archived.more(ctx))}
						>
							{t("moreArchived")}
						</Button>
					</SideNavigation.Item>
				) : null}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/**
 * An archived row: its name, "in <place>" below the root, and Restore and Delete (the one question, `ConfirmSheet`)
 * where its place gives Move.
 */
function ArchivedItem({ row, root }: { readonly row: ArchivedRow; readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const narrow = useNarrowViewport();
	const action = useAction();
	const place = useWorkspace(row.parent);
	const ref = place.kind === "ready" ? place.ref : undefined;
	const info = useWatch(ref?.info);
	const move = withTicks(ref, "move");
	const [deleting, setDeleting] = useState(false);
	return (
		<SideNavigation.Item data-coding-archived-row={row.workspace}>
			<div className={styles.line}>
				<span className={styles.archived}>
					<span className={styles.archivedName} data-coding-archived-name="">
						{row.name}
					</span>
					{row.parent === root || info === undefined ? null : (
						<span className={styles.archivedPlace} data-coding-archived-in={row.parent}>
							{t("archivedIn", names.place(info.kind, info.name))}
						</span>
					)}
				</span>
				{move === undefined ? null : (
					<>
						<IconButton
							aria-label={t("restore", row.name)}
							className={narrow ? styles.touch : undefined}
							data-coding-restore={row.workspace}
							density="compact"
							hierarchy="tertiary"
							onClick={() =>
								action.run((ctx) => move.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx))
							}
						>
							<UnarchiveIcon />
						</IconButton>
						<IconButton
							aria-label={t("deleteArchived", row.name)}
							className={`${styles.danger}${narrow ? ` ${styles.touch}` : ""}`}
							data-coding-delete-archived={row.workspace}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setDeleting(true)}
						>
							<DeleteIcon />
						</IconButton>
					</>
				)}
			</div>
			<ErrorLine text={action.error} />
			{deleting && move !== undefined ? (
				<ConfirmSheet
					act={t("removeHere")}
					data={{ "data-coding-confirm": "" }}
					onClose={() => setDeleting(false)}
					onConfirm={(ctx) => move.removeWorkspace({ workspace: row.workspace }, ctx)}
					text={t("removeWorkspace")}
					title={t("removeTitle", row.name)}
				/>
			) : null}
		</SideNavigation.Item>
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
				{/* One list, so a session crossing into or out of the newest few keeps its row (no remount). */}
				{(older ? [...level.sessions, ...level.older] : level.sessions).map((row) => (
					<WorkspaceItem key={rowKey(row)} model={model} row={row} />
				))}
				{level.older.length === 0 || older ? null : (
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

/** A level's things: here, then those from above and the hidden ones, each folded; a line while they load or failed. */
function ThingRows({ things, model }: { readonly things: LevelThings; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	if (things.kind === "loading")
		return (
			<SideNavigation.Item>
				<Text className={styles.quiet}>{t("loadingThings")}</Text>
			</SideNavigation.Item>
		);
	if (things.kind === "failed")
		return (
			<SideNavigation.Item>
				<ErrorLine text={`${t("thingsFailed")} ${errorText(things.error)}`} />
			</SideNavigation.Item>
		);
	return (
		<>
			{things.here.map((row) => (
				<SideNavigation.Item data-coding-item={rowKey(row)} key={rowKey(row)}>
					<RailRowView model={model} row={row} />
				</SideNavigation.Item>
			))}
			<FoldedRows fold="above" label={t("fromAboveCount", things.above.length)} model={model} rows={things.above} />
			<FoldedRows fold="hidden" label={t("hiddenCount", things.hidden.length)} model={model} rows={things.hidden} />
		</>
	);
}

/** Rows behind one fold, "▸ label", opening them in place below it; nothing without rows. */
function FoldedRows({
	fold,
	label,
	rows,
	model,
}: {
	readonly fold: "above" | "hidden";
	readonly label: string;
	readonly rows: readonly RailRow[];
	readonly model: RailModel;
}) {
	const narrow = useNarrowViewport();
	const [open, setOpen] = useState(false);
	if (rows.length === 0) return null;
	return (
		<>
			<SideNavigation.Item>
				<button
					aria-expanded={open}
					className={styles.plainRow}
					data-coding-things-fold={fold}
					data-narrow={narrow ? "" : undefined}
					onClick={() => setOpen(!open)}
					type="button"
				>
					{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
					<span className={styles.name}>{label}</span>
				</button>
			</SideNavigation.Item>
			{open
				? rows.map((row) => (
						<SideNavigation.Item data-coding-folded={fold} data-coding-item={rowKey(row)} key={rowKey(row)}>
							<RailRowView model={model} row={row} />
						</SideNavigation.Item>
					))
				: null}
		</>
	);
}
