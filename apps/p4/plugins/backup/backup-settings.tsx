// The backup thing's Settings part (target §5, §20 "Flat settings screens"): what the owner reads and sets about the
// Pi's backup, embeddable in any app's settings screen (`<ThingPart workspace={pi} thing={backup} part="Settings" />`).
// As rows: the switch "Back up this Pi"; where backups go, its value the folder picker (`LocationPicker`: a folder on
// one of the machines the owner may use in Pi, This device's home, a recent folder or one browsed to; a pick is the
// target at once, the folder checked and opened, a refusal saying why), or the owner's Radius account (a row choosing
// it, the organization the Pi is signed in to completed on the server; refused while signed out), with Clear (nowhere)
// while one is chosen and a note that another place is a new backup; then Sessions, how many are in each state, each opening the sessions in it
// in a sheet (the longest in it first, a page at a time, named by one names hold per page of them, `useTargetNames`: a
// session the reader may not hold keeps the generic label). How the server's own store
// stands is the thing's status line (`BackupStatusLine`). One column on a phone and a desktop alike. Nothing without
// Manage. Read only (shown from above), the same rows with nothing to change: the switch drawn disabled, where backups
// go as words, no Use Radius or Clear.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { FolderPath, WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import {
	ActionRow,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	SheetFrame,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	useScreenId,
	useSheet,
	useTargetNames,
	useWatch,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { LocationPicker } from "@earendil-works/p4/v1/web/sessions";
import { memo, useMemo, useState } from "react";
import styles from "./backup.module.css";
import type { BackupId, BackupKind, BackupState, BackupStatus, ChosenTarget } from "./contract.ts";
import { messages } from "./messages.ts";
import { BackupsList, type SessionBackupRow, type StateKind } from "./own.ts";

/** The states, in the order the part lists them. */
const STATES: readonly StateKind[] = ["synced", "retrying", "paused", "stopped"];

/** The Settings part (see the file's head). */
export function BackupSettings({ workspace, thing, held, readOnly }: ThingSettingsProps<typeof BackupKind>) {
	const manage = held.can.manage;
	const enabled = useWatch(manage?.enabled);
	const target = useWatch(manage?.target);
	const counts = useWatch(manage?.counts);
	const action = useAction(held);
	const sheet = useSheet();
	const [state, setState] = useState<StateKind>("synced");
	const { t } = useMessages(messages);
	if (manage === undefined || enabled === undefined || target === undefined || counts === undefined) return null;
	const folder = folderOf(target);
	const choose = (location: Location) =>
		action.run((ctx) =>
			manage.setTarget({ type: "folder", settings: { machine: location.machine, path: location.folder } }, ctx),
		);
	return (
		<div className={styles.part} data-backup-settings="">
			<RowList>
				<SwitchRow
					checked={enabled}
					data={{ "data-backup-enabled": "" }}
					disabled={action.pending}
					label={t("enabled")}
					onChange={readOnly ? undefined : (on) => action.run((ctx) => manage.setEnabled(on, ctx))}
				/>
				<ValueRow
					control={
						<LocationPicker
							empty={
								target === null
									? messages.message("chooseTarget")
									: target.type === "radius"
										? messages.message("radius")
										: messages.message("otherTarget", target.type)
							}
							look="row"
							onChange={readOnly ? undefined : choose}
							value={folder ?? null}
							workspace={workspace}
						/>
					}
					data={{ "data-backup-target": "" }}
					label={t("where")}
				/>
				{readOnly || target?.type === "radius" ? null : (
					<ActionRow
						data={{ "data-backup-radius": "" }}
						disabled={action.pending}
						label={t("useRadius")}
						onChoose={() => action.run((ctx) => manage.setTarget({ type: "radius", settings: {} }, ctx))}
					/>
				)}
				{readOnly || target === null ? null : (
					<ActionRow
						data={{ "data-backup-clear": "" }}
						disabled={action.pending}
						label={t("clear")}
						onChoose={() => action.run((ctx) => manage.setTarget(null, ctx))}
					/>
				)}
			</RowList>
			{readOnly ? null : <RowNote>{t("newPlace")}</RowNote>}
			<ErrorLine text={action.error} />
			<RowHeading>{t("sessions")}</RowHeading>
			<RowList>
				{STATES.map((each) => (
					<ValueRow
						// Only a row that opens its sheet is an open: a zero count's row is plain.
						data={
							counts[each] === 0 ? { "data-backup-state": each } : { ...PANE_OPENS, "data-backup-state": each }
						}
						key={each}
						label={t(each)}
						onChoose={
							counts[each] === 0
								? undefined
								: () => {
										setState(each);
										sheet.open(SESSIONS);
									}
						}
						value={<span data-backup-count={each}>{counts[each]}</span>}
					/>
				))}
			</RowList>
			{sheet.isOpen(SESSIONS) ? (
				<SheetFrame onClose={sheet.close} title={t(state)}>
					<SessionsIn backup={thing} state={state} workspace={workspace} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The status line under the backup's name: how this Pi's own data stands. */
export function BackupStatusLine({ held }: ThingSettingsProps<typeof BackupKind>) {
	const { t } = useMessages(messages);
	const server = useWatch(held.can.manage?.server);
	return <Text data-backup-server="">{server == null ? t("notYet") : <StatusText status={server} />}</Text>;
}

/** The sheet of the sessions in one state. */
const SESSIONS = "sessions";

/** A folder target's place, as the part reads it from the chosen target (another type's: none). */
function folderOf(target: ChosenTarget | null): Location | undefined {
	if (target?.type !== "folder") return undefined;
	// The store checked them against the folder type's schema when they were chosen (a full path).
	const { machine, path } = target.settings as { machine: MachineId; path: FolderPath };
	return { machine, folder: path };
}

/** Where the backup thing is: the Settings part's workspace and thing. */
type Place = { readonly workspace: WorkspaceId; readonly backup: BackupId };

/**
 * The sessions in `state`, the longest in it first, a page at a time (`BackupsList`, one per screen and state), named
 * by one names hold per page of them (`useTargetNames` over the loaded rows' sessions). Memoized, as its lines: the
 * Settings part's changes (its counts, a call pending) don't draw the open sheet again, and a change of one row, or of
 * one session's name, draws that row's line alone (a list keeps an unchanged row's object; a line takes its name as
 * text).
 */
const SessionsIn = memo(function SessionsIn({ state, workspace, backup }: Place & { readonly state: StateKind }) {
	const { t } = useMessages(messages);
	const screen = useScreenId();
	// The hold reads the list it shows: its first answer carries the rows.
	const hold = useHeld(BackupsList, { workspace, backup, screen, state }, LIST);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const rows = held?.data.list.rows;
	const sessions = useMemo(() => rows?.map((row) => row.session), [rows]);
	const names = useTargetNames({ workspaces: sessions });
	if (held === undefined || rows === undefined) return null;
	const { list } = held.data;
	return (
		<Stack gap="xSmall">
			<ul className={styles.rows}>
				{rows.map((row) => (
					<SessionLine key={row.session} name={names.workspaces.get(row.session)?.name} row={row} />
				))}
			</ul>
			{list.moreAfter ? (
				<Button
					data-backup-more={state}
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => action.run((ctx) => held.plain.more(ctx))}
				>
					{t("more")}
				</Button>
			) : null}
		</Stack>
	);
});

/** What `SessionsIn` reads of its list: the rows. */
const LIST = ["list"] as const;

/** One session in a state: its name (none: the generic label), why when it has a reason, and since when. */
const SessionLine = memo(function SessionLine({
	row,
	name,
}: {
	readonly row: SessionBackupRow;
	readonly name: string | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.row} data-backup-session={row.session}>
			<Text>{name ?? t("aSession")}</Text>
			<Text className={styles.detail}>
				<StateText state={row.state} />
			</Text>
			<Text className={styles.detail}>{t("since", row.changedAt)}</Text>
		</li>
	);
});

/** A status's text: `uploading`, or its state's. */
function StatusText({ status }: { readonly status: BackupStatus }) {
	const { t } = useMessages(messages);
	return status.state.kind === "uploading" ? t("uploading") : <StateText state={status.state} />;
}

/** A state's text: its kind, with its reason or error where it has one. */
function StateText({ state }: { readonly state: BackupState }) {
	const { t } = useMessages(messages);
	switch (state.kind) {
		case "synced":
			return t("synced");
		case "retrying":
			return t("retryingWhy", state.error);
		case "paused":
			return t(state.reason === "off" ? "pausedOff" : "pausedNoTarget");
		case "stopped":
			return t("stoppedWhy", state.error);
	}
}
